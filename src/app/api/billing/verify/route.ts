import { getApiContext, unauthorizedResponse } from "@/lib/auth/server";
import {
  activateVerifiedPayment,
  getBillingStatus,
  NO_STORE_HEADERS,
} from "@/lib/billing/server";
import {
  BILLING_UNAVAILABLE_MESSAGE,
  isBillingInterval,
} from "@/lib/billing/plans";
import {
  readRazorpayKeys,
  verifyCheckoutSignature,
  verifyOrderPayment,
} from "@/lib/billing/razorpay";

const ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

function readId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return ID_PATTERN.test(trimmed) ? trimmed : null;
}

/**
 * Confirms a Razorpay Checkout success response, re-checks the order/payment
 * with Razorpay and activates or extends Pro. Idempotent per payment id.
 */
export async function POST(request: Request) {
  const context = await getApiContext();
  if (!context) return unauthorizedResponse();

  const keys = readRazorpayKeys();
  if (!keys) {
    return Response.json(
      { error: BILLING_UNAVAILABLE_MESSAGE, code: "billing_unavailable" },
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
  const orderId = readId(record.orderId);
  const paymentId = readId(record.paymentId);
  const signature =
    typeof record.signature === "string" ? record.signature.trim() : "";
  const interval = isBillingInterval(record.interval) ? record.interval : null;

  if (!orderId || !paymentId || !signature || !interval) {
    return Response.json(
      { error: "Missing payment confirmation details." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  if (!verifyCheckoutSignature(orderId, paymentId, signature, keys.keySecret)) {
    return Response.json(
      { error: "Payment signature could not be verified." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const verified = await verifyOrderPayment(orderId, paymentId);
    if (
      !verified ||
      verified.userId !== context.user.id ||
      verified.interval !== interval
    ) {
      return Response.json(
        { error: "Payment details do not match this account." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const outcome = await activateVerifiedPayment(verified);
    if (!outcome.ok) {
      if (outcome.reason === "not_configured") {
        return Response.json(
          { error: "Plan activation is not configured yet.", code: "billing_unavailable" },
          { status: 503, headers: NO_STORE_HEADERS },
        );
      }
      if (outcome.reason === "schema_missing") {
        return Response.json(
          { error: BILLING_UNAVAILABLE_MESSAGE, code: "billing_unavailable" },
          { status: 503, headers: NO_STORE_HEADERS },
        );
      }
      if (outcome.reason === "coupon_rejected") {
        return Response.json(
          {
            error:
              "This coupon payment could not be matched to an available coupon reservation. Contact support with your payment id.",
          },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }
      return Response.json(
        {
          error:
            "Pro could not be activated right now. If money was deducted, contact support with your payment id.",
        },
        { status: 500, headers: NO_STORE_HEADERS },
      );
    }

    const status = await getBillingStatus(context.supabase, context.user.id);
    return Response.json(
      { status, activation: outcome.status },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error("Failed to verify Razorpay payment", error);
    return Response.json(
      {
        error:
          "Payment verification failed. If money was deducted, contact support with your payment id.",
      },
      { status: 502, headers: NO_STORE_HEADERS },
    );
  }
}
