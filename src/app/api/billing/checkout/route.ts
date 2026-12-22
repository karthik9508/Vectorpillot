import { getApiContext, unauthorizedResponse } from "@/lib/auth/server";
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

  try {
    const order = await createRazorpayOrder({
      userId: context.user.id,
      userEmail: context.user.email,
      interval,
    });

    return Response.json(
      {
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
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
