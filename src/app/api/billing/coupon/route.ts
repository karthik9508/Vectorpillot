import { getApiContext, unauthorizedResponse } from "@/lib/auth/server";
import {
  clearCouponAttempts,
  hasCouponInput,
  isCouponAttemptBlocked,
  quoteWithCouponPercent,
  recordFailedCouponAttempt,
  resolveCoupon,
} from "@/lib/billing/coupons";
import { getCouponAvailability } from "@/lib/billing/coupon-redemptions";
import { NO_STORE_HEADERS } from "@/lib/billing/server";
import type { CouponQuote } from "@/lib/billing/plans";

/**
 * Validates a private promotional coupon for the signed-in user and returns
 * discounted quotes for both Pro intervals. The code itself is never returned.
 */
export async function POST(request: Request) {
  const context = await getApiContext();
  if (!context) return unauthorizedResponse();

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const record =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {};

  if (!hasCouponInput(record.couponCode)) {
    return Response.json(
      { error: "Enter a coupon code.", code: "missing_coupon" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  if (isCouponAttemptBlocked(context.user.id)) {
    return Response.json(
      {
        error: "Too many coupon attempts. Please try again in a few minutes.",
        code: "rate_limited",
      },
      { status: 429, headers: NO_STORE_HEADERS },
    );
  }

  const resolved = resolveCoupon(record.couponCode);
  if (!resolved) {
    recordFailedCouponAttempt(context.user.id);
    return Response.json(
      { error: "That coupon code isn't valid.", code: "invalid_coupon" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }
  clearCouponAttempts(context.user.id);

  const availability = await getCouponAvailability(
    resolved.key,
    context.user.id,
  );
  if (!availability.ok) {
    const unavailable =
      availability.reason === "not_configured" ||
      availability.reason === "schema_missing";
    return Response.json(
      {
        error: unavailable
          ? "Coupon redemptions are temporarily unavailable. Please try again shortly."
          : "Could not check this coupon right now. Please try again.",
        code: "coupon_unavailable",
      },
      { status: unavailable ? 503 : 500, headers: NO_STORE_HEADERS },
    );
  }
  if (!availability.available) {
    if (availability.reason === "already_redeemed") {
      return Response.json(
        {
          error: "You've already claimed this coupon.",
          code: "coupon_already_redeemed",
        },
        { status: 409, headers: NO_STORE_HEADERS },
      );
    }
    return Response.json(
      {
        error: "This coupon has reached its 50-user limit.",
        code: "coupon_limit_reached",
      },
      { status: 409, headers: NO_STORE_HEADERS },
    );
  }

  const monthly = quoteWithCouponPercent("monthly", resolved.percent);
  const yearly = quoteWithCouponPercent("yearly", resolved.percent);
  const body: CouponQuote = {
    couponPercent: resolved.percent,
    pricing: {
      monthly: {
        originalAmount: monthly.originalAmount,
        discountAmount: monthly.discountAmount,
        amount: monthly.amount,
      },
      yearly: {
        originalAmount: yearly.originalAmount,
        discountAmount: yearly.discountAmount,
        amount: yearly.amount,
      },
    },
  };

  return Response.json(body, { headers: NO_STORE_HEADERS });
}
