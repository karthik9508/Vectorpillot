/**
 * Shared Free / Pro plan definitions for VectorPilot.
 *
 * Browser-safe: keep secrets and network calls out of this module. The server
 * enforces plan limits and records usage through the billing API routes.
 */

export type BillingPlan = "free" | "pro";
export type BillingInterval = "monthly" | "yearly";

export const FREE_MONTHLY_DESIGN_LIMIT = 3;

export const BILLING_PRICING = {
  currency: "INR",
  monthly: 399,
  yearly: 2999,
} as const;

export const BILLING_INTERVALS: BillingInterval[] = ["monthly", "yearly"];

export type BillingUsage = {
  /** Distinct designs exported in the current month. */
  used: number;
  /** Null on Pro (unlimited). */
  limit: number | null;
  /** Null on Pro (unlimited). */
  remaining: number | null;
  /** Month key in Asia/Kolkata, e.g. "2026-12". */
  period: string;
};

export type CouponPlanQuote = {
  /** Plan price in paise before the coupon discount. */
  originalAmount: number;
  /** Discount in paise. */
  discountAmount: number;
  /** Final payable amount in paise. */
  amount: number;
};

export type CouponQuote = {
  couponPercent: number;
  pricing: {
    monthly: CouponPlanQuote;
    yearly: CouponPlanQuote;
  };
};

export type BillingStatus = {
  plan: BillingPlan;
  interval: BillingInterval | null;
  expiresAt: string | null;
  usage: BillingUsage;
  pricing: {
    currency: "INR";
    monthly: number;
    yearly: number;
  };
  /** True when Razorpay keys and the service-role key are configured. */
  paymentsConfigured: boolean;
  /** False when the billing migration has not been applied yet. */
  billingReady: boolean;
};

export type ExportDecision = {
  allowed: boolean;
  status: BillingStatus | null;
  code?: "export_limit_reached" | "billing_unavailable" | "request_failed";
  error?: string;
};

export function isBillingInterval(value: unknown): value is BillingInterval {
  return value === "monthly" || value === "yearly";
}

export function priceForInterval(interval: BillingInterval): number {
  return BILLING_PRICING[interval];
}

export function priceInPaise(interval: BillingInterval): number {
  return priceForInterval(interval) * 100;
}

export function formatInr(amount: number): string {
  return `₹${new Intl.NumberFormat("en-IN").format(amount)}`;
}

/** Calendar month key for plan usage (IST, matching the SQL RPC). */
export function currentBillingPeriod(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  if (year && month) return `${year}-${month}`;
  return now.toISOString().slice(0, 7);
}

export function formatBillingDate(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

export const EXPORT_LIMIT_REACHED_MESSAGE =
  "You've exported 3 designs this month on the Free plan. Upgrade to Pro for unlimited exports.";

export const BILLING_UNAVAILABLE_MESSAGE =
  "Upgrades are temporarily unavailable. Please try again shortly.";

export const DESIGN_KEY_PATTERN = /^[A-Za-z0-9:_-]{1,120}$/;

export function isValidDesignKey(value: unknown): value is string {
  if (typeof value !== "string") return false;
  return DESIGN_KEY_PATTERN.test(value.trim());
}

export function sanitizeDesignKey(value: unknown): string | null {
  if (!isValidDesignKey(value)) return null;
  return value.trim();
}
