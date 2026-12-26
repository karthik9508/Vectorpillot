/**
 * Server-side coupon redemption ledger backed by migration 0004.
 *
 * Reservations are made atomically per coupon when a discounted Razorpay order
 * is created, confirmed when a verified payment activates Pro, and released if
 * checkout is dismissed or fails. These helpers never accept client-provided
 * counts or limits.
 */

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isMissingBillingSchema } from "./schema";

export const MAX_COUPON_REDEMPTIONS = 50;

type RpcFailureReason = "not_configured" | "schema_missing" | "failed";

export type CouponAvailabilityOutcome =
  | {
      ok: true;
      available: boolean;
      reason: "available" | "already_redeemed" | "limit_reached";
      remaining: number;
    }
  | { ok: false; reason: RpcFailureReason };

export type ReserveCouponOutcome =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "already_redeemed"
        | "limit_reached"
        | RpcFailureReason;
    };

export type ConfirmCouponOutcome =
  | { ok: true }
  | { ok: false; reason: "rejected" | RpcFailureReason };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export async function getCouponAvailability(
  couponKey: string,
  userId: string,
): Promise<CouponAvailabilityOutcome> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, reason: "not_configured" };

  const { data, error } = await admin.rpc("coupon_redemption_status", {
    p_coupon_hash: couponKey,
    p_user_id: userId,
    p_max_users: MAX_COUPON_REDEMPTIONS,
  });
  if (error) {
    if (isMissingBillingSchema(error)) {
      return { ok: false, reason: "schema_missing" };
    }
    console.error("Failed to check coupon redemption status", error);
    return { ok: false, reason: "failed" };
  }

  const result = asRecord(data);
  if (!result || typeof result.available !== "boolean") {
    return { ok: false, reason: "failed" };
  }

  const reason =
    result.reason === "already_redeemed"
      ? "already_redeemed"
      : result.reason === "limit_reached"
        ? "limit_reached"
        : "available";
  const remaining =
    typeof result.remaining === "number" && Number.isFinite(result.remaining)
      ? Math.max(0, Math.round(result.remaining))
      : 0;

  return {
    ok: true,
    available: result.available,
    reason: result.available
      ? "available"
      : reason === "already_redeemed"
        ? "already_redeemed"
        : "limit_reached",
    remaining,
  };
}

export async function reserveCouponRedemption(
  couponKey: string,
  userId: string,
  orderId: string,
): Promise<ReserveCouponOutcome> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, reason: "not_configured" };

  const { data, error } = await admin.rpc("reserve_coupon_redemption", {
    p_coupon_hash: couponKey,
    p_user_id: userId,
    p_order_id: orderId,
    p_max_users: MAX_COUPON_REDEMPTIONS,
  });
  if (error) {
    if (isMissingBillingSchema(error)) {
      return { ok: false, reason: "schema_missing" };
    }
    console.error("Failed to reserve coupon redemption", error);
    return { ok: false, reason: "failed" };
  }

  const status = asRecord(data)?.status;
  if (status === "reserved") return { ok: true };
  if (status === "already_redeemed") {
    return { ok: false, reason: "already_redeemed" };
  }
  if (status === "limit_reached") {
    return { ok: false, reason: "limit_reached" };
  }
  return { ok: false, reason: "failed" };
}

export async function confirmCouponRedemption(
  orderId: string,
  userId: string,
  paymentId: string,
): Promise<ConfirmCouponOutcome> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, reason: "not_configured" };

  const { data, error } = await admin.rpc("confirm_coupon_redemption", {
    p_order_id: orderId,
    p_user_id: userId,
    p_payment_id: paymentId,
  });
  if (error) {
    if (isMissingBillingSchema(error)) {
      return { ok: false, reason: "schema_missing" };
    }
    console.error("Failed to confirm coupon redemption", error);
    return { ok: false, reason: "failed" };
  }

  const status = asRecord(data)?.status;
  if (status === "redeemed" || status === "already_redeemed") {
    return { ok: true };
  }
  if (status === "missing" || status === "mismatch" || status === "already_redeemed_other") {
    return { ok: false, reason: "rejected" };
  }
  return { ok: false, reason: "failed" };
}

export async function releaseCouponRedemption(
  orderId: string,
  userId: string,
): Promise<{ ok: true } | { ok: false; reason: RpcFailureReason }> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, reason: "not_configured" };

  const { error } = await admin.rpc("release_coupon_redemption", {
    p_order_id: orderId,
    p_user_id: userId,
  });
  if (error) {
    if (isMissingBillingSchema(error)) {
      return { ok: false, reason: "schema_missing" };
    }
    console.error("Failed to release coupon redemption", error);
    return { ok: false, reason: "failed" };
  }
  return { ok: true };
}
