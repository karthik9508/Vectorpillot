import {
  activateVerifiedPayment,
  NO_STORE_HEADERS,
} from "@/lib/billing/server";
import {
  readRazorpayWebhookSecret,
  verifyOrderPayment,
  verifyWebhookSignature,
} from "@/lib/billing/razorpay";

type WebhookEvent = {
  event?: unknown;
  payload?: {
    payment?: {
      entity?: {
        id?: unknown;
        order_id?: unknown;
      };
    };
  };
};

/**
 * Optional Razorpay webhook endpoint. Configure the URL
 * `https://your-domain/api/billing/webhook` with the `payment.captured` event
 * and set RAZORPAY_WEBHOOK_SECRET to activate Pro even if the buyer closes the
 * browser before the checkout handler runs. Activation is idempotent.
 */
export async function POST(request: Request) {
  const secret = readRazorpayWebhookSecret();
  if (!secret) {
    return Response.json(
      { error: "Webhook is not configured." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  const rawBody = await request.text();
  const signature = request.headers.get("x-razorpay-signature")?.trim() ?? "";
  if (!signature || !verifyWebhookSignature(rawBody, signature, secret)) {
    return Response.json(
      { error: "Invalid webhook signature." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  let event: WebhookEvent;
  try {
    event = JSON.parse(rawBody) as WebhookEvent;
  } catch {
    return Response.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  if (event.event !== "payment.captured" && event.event !== "order.paid") {
    return Response.json(
      { ok: true, ignored: true },
      { headers: NO_STORE_HEADERS },
    );
  }

  const entity = event.payload?.payment?.entity;
  const orderId = typeof entity?.order_id === "string" ? entity.order_id : "";
  const paymentId = typeof entity?.id === "string" ? entity.id : "";
  if (!orderId || !paymentId) {
    return Response.json(
      { ok: true, ignored: true },
      { headers: NO_STORE_HEADERS },
    );
  }

  try {
    const verified = await verifyOrderPayment(orderId, paymentId);
    if (!verified) {
      return Response.json(
        { error: "Payment could not be verified." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    const outcome = await activateVerifiedPayment(verified);
    if (!outcome.ok) {
      console.error("Webhook activation failed", outcome.reason);
      return Response.json(
        { error: "Plan activation failed." },
        { status: 500, headers: NO_STORE_HEADERS },
      );
    }
    return Response.json(
      { ok: true, status: outcome.status },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error("Razorpay webhook processing failed", error);
    return Response.json(
      { error: "Webhook processing failed." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
