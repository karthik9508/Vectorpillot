/**
 * Server-side billing helpers: plan status, export quota enforcement and
 * verified payment activation. Used only by the `/api/billing/*` routes.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { confirmCouponRedemption } from "./coupon-redemptions";
import {
  BILLING_PRICING,
  FREE_MONTHLY_DESIGN_LIMIT,
  currentBillingPeriod,
  type BillingInterval,
  type BillingStatus,
} from "./plans";
import { readRazorpayKeys, type VerifiedPayment } from "./razorpay";
import { isMissingBillingSchema } from "./schema";

export { NO_STORE_HEADERS } from "./schema";

export function arePaymentsConfigured(): boolean {
  return Boolean(readRazorpayKeys() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

function pricing() {
  return {
    currency: BILLING_PRICING.currency,
    monthly: BILLING_PRICING.monthly,
    yearly: BILLING_PRICING.yearly,
  } as const;
}

/** Status returned when migration 0003 has not been applied yet. */
export function unavailableBillingStatus(): BillingStatus {
  const period = currentBillingPeriod();
  return {
    plan: "free",
    interval: null,
    expiresAt: null,
    usage: {
      used: 0,
      limit: FREE_MONTHLY_DESIGN_LIMIT,
      remaining: FREE_MONTHLY_DESIGN_LIMIT,
      period,
    },
    pricing: pricing(),
    paymentsConfigured: arePaymentsConfigured(),
    billingReady: false,
  };
}

export async function getBillingStatus(
  supabase: SupabaseClient,
  userId: string,
): Promise<BillingStatus> {
  const period = currentBillingPeriod();
  try {
    const [subscriptionResult, usageResult] = await Promise.all([
      supabase
        .from("subscriptions")
        .select("plan, billing_interval, expires_at")
        .eq("user_id", userId)
        .maybeSingle(),
      supabase
        .from("design_exports")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", userId)
        .eq("period", period),
    ]);

    if (subscriptionResult.error) {
      if (isMissingBillingSchema(subscriptionResult.error)) {
        return unavailableBillingStatus();
      }
      throw subscriptionResult.error;
    }
    if (usageResult.error) {
      if (isMissingBillingSchema(usageResult.error)) {
        return unavailableBillingStatus();
      }
      throw usageResult.error;
    }

    const subscription = subscriptionResult.data as {
      plan?: string | null;
      billing_interval?: string | null;
      expires_at?: string | null;
    } | null;
    const used = Math.max(0, usageResult.count ?? 0);
    const activePro =
      subscription?.plan === "pro" &&
      typeof subscription.expires_at === "string" &&
      new Date(subscription.expires_at).getTime() > Date.now();

    if (activePro) {
      return {
        plan: "pro",
        interval: subscription.billing_interval === "yearly" ? "yearly" : "monthly",
        expiresAt: subscription.expires_at ?? null,
        usage: { used, limit: null, remaining: null, period },
        pricing: pricing(),
        paymentsConfigured: arePaymentsConfigured(),
        billingReady: true,
      };
    }

    return {
      plan: "free",
      interval: null,
      expiresAt: null,
      usage: {
        used,
        limit: FREE_MONTHLY_DESIGN_LIMIT,
        remaining: Math.max(0, FREE_MONTHLY_DESIGN_LIMIT - used),
        period,
      },
      pricing: pricing(),
      paymentsConfigured: arePaymentsConfigured(),
      billingReady: true,
    };
  } catch (error) {
    if (isMissingBillingSchema(error)) return unavailableBillingStatus();
    throw error;
  }
}

export async function consumeDesignExport(
  supabase: SupabaseClient,
  designKey: string,
): Promise<{ allowed: boolean; status: BillingStatus }> {
  const { data, error } = await supabase.rpc("consume_design_export", {
    p_design_key: designKey,
  });

  if (error) {
    if (isMissingBillingSchema(error)) {
      console.warn(
        "Billing schema is not applied; allowing export without quota enforcement.",
      );
      return { allowed: true, status: unavailableBillingStatus() };
    }
    throw error;
  }

  const result =
    data && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null;
  if (!result || typeof result.allowed !== "boolean") {
    throw new Error("Unexpected billing response.");
  }

  const isPro = result.plan === "pro";
  const used =
    typeof result.used === "number" && Number.isFinite(result.used)
      ? Math.max(0, Math.round(result.used))
      : 0;
  const period =
    typeof result.period === "string" && /^\d{4}-\d{2}$/.test(result.period)
      ? result.period
      : currentBillingPeriod();
  const interval =
    isPro && (result.interval === "yearly" || result.interval === "monthly")
      ? (result.interval as BillingInterval)
      : isPro
        ? "monthly"
        : null;

  const status: BillingStatus = {
    plan: isPro ? "pro" : "free",
    interval,
    expiresAt:
      isPro && typeof result.expiresAt === "string" ? result.expiresAt : null,
    usage: isPro
      ? { used, limit: null, remaining: null, period }
      : {
          used,
          limit: FREE_MONTHLY_DESIGN_LIMIT,
          remaining: Math.max(0, FREE_MONTHLY_DESIGN_LIMIT - used),
          period,
        },
    pricing: pricing(),
    paymentsConfigured: arePaymentsConfigured(),
    billingReady: true,
  };

  return { allowed: result.allowed, status };
}

export async function transferDesignExportKey(
  supabase: SupabaseClient,
  fromKey: string,
  toKey: string,
): Promise<void> {
  const { error } = await supabase.rpc("transfer_design_export_key", {
    p_old_key: fromKey,
    p_new_key: toKey,
  });
  if (error && !isMissingBillingSchema(error)) {
    console.error("Failed to transfer design export key", error);
  }
}

export type ActivationOutcome =
  | { ok: true; status: "activated" | "already_processed"; expiresAt: string | null }
  | {
      ok: false;
      reason:
        | "not_configured"
        | "schema_missing"
        | "coupon_rejected"
        | "failed";
    };

/**
 * Activates or extends Pro for a payment that has already been verified with
 * Razorpay. Uses the service-role RPC so it is idempotent per payment id.
 * Coupon orders must also have a confirmed reservation in migration 0004.
 */
export async function activateVerifiedPayment(
  payment: VerifiedPayment,
): Promise<ActivationOutcome> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, reason: "not_configured" };

  if (payment.couponPercent > 0) {
    const confirmed = await confirmCouponRedemption(
      payment.orderId,
      payment.userId,
      payment.paymentId,
    );
    if (!confirmed.ok) {
      if (confirmed.reason === "rejected") {
        return { ok: false, reason: "coupon_rejected" };
      }
      return { ok: false, reason: confirmed.reason };
    }
  }

  const { data, error } = await admin.rpc("activate_pro_subscription", {
    p_user_id: payment.userId,
    p_interval: payment.interval,
    p_payment_id: payment.paymentId,
    p_order_id: payment.orderId,
    p_amount: payment.amount,
    p_currency: payment.currency,
  });

  if (error) {
    if (isMissingBillingSchema(error)) {
      return { ok: false, reason: "schema_missing" };
    }
    console.error("Failed to activate Pro subscription", error);
    return { ok: false, reason: "failed" };
  }

  const result =
    data && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null;
  const status =
    result?.status === "already_processed" ? "already_processed" : "activated";
  const expiresAt =
    typeof result?.expiresAt === "string" ? result.expiresAt : null;
  return { ok: true, status, expiresAt };
}
