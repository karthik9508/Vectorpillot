import { getApiContext, unauthorizedResponse } from "@/lib/auth/server";
import {
  clearCouponAttempts,
  hasCouponInput,
  isCouponAttemptBlocked,
  quoteProOrder,
  recordFailedCouponAttempt,
} from "@/lib/billing/coupons";
import {
  getCouponAvailability,
  reserveCouponRedemption,
} from "@/lib/billing/coupon-redemptions";
import {
  arePaymentsConfigured,
  NO_STORE_HEADERS,
} from "@/lib/billing/server";
import { isBillingInterval } from "@/lib/billing/plans";
import {
  createRazorpayOrder,
  RazorpayError,
  readRazorpayKeys,
} from "@/lib/billing/razorpay";

/** Creates a Razorpay order for a Pro monthly or yearly upgrade. */
export async function POST(request: Request) {
  const context = await getApiContext();
  if (!context) return unauthorizedResponse();

  const keys = readRazorpayKeys();
  if (!keys || !arePaymentsConfigured()) {
    return Response.json(
      {
        error: "Online payments are not configured yet.",
        code: "billing_unavailable",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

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
  if (!isBillingInterval(record.interval)) {
    return Response.json(
      { error: "Choose a monthly or yearly plan." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }
  const interval = record.interval;
  const couponSubmitted = hasCouponInput(record.couponCode);

  if (couponSubmitted && isCouponAttemptBlocked(context.user.id)) {
    return Response.json(
      {
        error: "Too many coupon attempts. Please try again in a few minutes.",
        code: "rate_limited",
      },
      { status: 429, headers: NO_STORE_HEADERS },
    );
  }

  const quote = quoteProOrder(interval, record.couponCode);
  if (!quote) {
    if (couponSubmitted) recordFailedCouponAttempt(context.user.id);
    return Response.json(
      { error: "That coupon code isn't valid.", code: "invalid_coupon" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }
  if (couponSubmitted) clearCouponAttempts(context.user.id);

  const couponKey = quote.couponPercent > 0 ? quote.couponKey : null;
  if (quote.couponPercent > 0 && !couponKey) {
    return Response.json(
      {
        error: "Coupon redemptions are temporarily unavailable. Please try again shortly.",
        code: "coupon_unavailable",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  if (couponKey) {
    const availability = await getCouponAvailability(couponKey, context.user.id);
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
  }

  try {
    const order = await createRazorpayOrder({
      userId: context.user.id,
      userEmail: context.user.email,
      interval,
      couponPercent: quote.couponPercent > 0 ? quote.couponPercent : undefined,
    });

    if (couponKey) {
      const reserved = await reserveCouponRedemption(
        couponKey,
        context.user.id,
        order.id,
      );
      if (!reserved.ok) {
        if (reserved.reason === "already_redeemed") {
          return Response.json(
            {
              error: "You've already claimed this coupon.",
              code: "coupon_already_redeemed",
            },
            { status: 409, headers: NO_STORE_HEADERS },
          );
        }
        if (reserved.reason === "limit_reached") {
          return Response.json(
            {
              error: "This coupon has reached its 50-user limit.",
              code: "coupon_limit_reached",
            },
            { status: 409, headers: NO_STORE_HEADERS },
          );
        }
        const unavailable =
          reserved.reason === "not_configured" ||
          reserved.reason === "schema_missing";
        return Response.json(
          {
            error: unavailable
              ? "Coupon redemptions are temporarily unavailable. Please try again shortly."
              : "Could not reserve this coupon right now. Please try again.",
            code: "coupon_unavailable",
          },
          { status: unavailable ? 503 : 500, headers: NO_STORE_HEADERS },
        );
      }
    }

    return Response.json(
      {
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        originalAmount: quote.originalAmount,
        discountAmount: quote.discountAmount,
        couponPercent: quote.couponPercent > 0 ? quote.couponPercent : null,
        keyId: keys.keyId,
        interval,
        name: context.user.name,
        email: context.user.email,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error("Failed to create Razorpay order", error);
    const status = error instanceof RazorpayError && error.status === 400 ? 400 : 502;
    const message =
      error instanceof RazorpayError && error.status === 400
        ? "Checkout could not be started. Please try again."
        : "The payment provider is unavailable. Please try again shortly.";
    return Response.json(
      { error: message },
      { status, headers: NO_STORE_HEADERS },
    );
  }
}
