import { getApiContext, unauthorizedResponse } from "@/lib/auth/server";
import {
  clearCouponAttempts,
  hasCouponInput,
  isCouponAttemptBlocked,
  recordFailedCouponAttempt,
  resolveCouponPercent,
  quoteWithCouponPercent,
} from "@/lib/billing/coupons";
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

  const couponPercent = resolveCouponPercent(record.couponCode);
  if (couponPercent === null) {
    recordFailedCouponAttempt(context.user.id);
    return Response.json(
      { error: "That coupon code isn't valid.", code: "invalid_coupon" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  clearCouponAttempts(context.user.id);
  const monthly = quoteWithCouponPercent("monthly", couponPercent);
  const yearly = quoteWithCouponPercent("yearly", couponPercent);
  const body: CouponQuote = {
    couponPercent,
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
