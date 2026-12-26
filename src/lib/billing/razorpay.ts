/**
 * Minimal server-side Razorpay Orders client (INR checkout) and signature
 * verification helpers. Never import this module from client code.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import {
  expectedOrderAmount,
  parseStoredCouponPercent,
  quoteWithCouponPercent,
} from "./coupons";
import { type BillingInterval } from "./plans";

const RAZORPAY_API_BASE = "https://api.razorpay.com/v1";

export type RazorpayKeys = {
  keyId: string;
  keySecret: string;
};

export type RazorpayOrder = {
  id: string;
  amount: number;
  currency: string;
  status: string;
  receipt?: string | null;
  notes?: Record<string, unknown> | null;
};

export type RazorpayPayment = {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  status: string;
  notes?: Record<string, unknown> | null;
};

export class RazorpayError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "RazorpayError";
    this.status = status;
  }
}

export function readRazorpayKeys(): RazorpayKeys | null {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) return null;
  return { keyId, keySecret };
}

export function readRazorpayWebhookSecret(): string {
  return process.env.RAZORPAY_WEBHOOK_SECRET?.trim() ?? "";
}

async function razorpayRequest<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const keys = readRazorpayKeys();
  if (!keys) {
    throw new RazorpayError("Razorpay keys are not configured.", 503);
  }
  const auth = Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString("base64");

  let response: Response;
  try {
    response = await fetch(`${RAZORPAY_API_BASE}${path}`, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
  } catch {
    throw new RazorpayError("Could not reach the payment provider.", 502);
  }

  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const message =
      payload &&
      typeof payload === "object" &&
      "error" in payload &&
      payload.error &&
      typeof payload.error === "object" &&
      "description" in payload.error &&
      typeof payload.error.description === "string"
        ? payload.error.description
        : `Razorpay request failed (${response.status}).`;
    throw new RazorpayError(message, response.status >= 500 ? 502 : 400);
  }

  return payload as T;
}

export async function createRazorpayOrder(input: {
  userId: string;
  userEmail: string;
  interval: BillingInterval;
  couponPercent?: number;
}): Promise<RazorpayOrder> {
  const couponPercent =
    typeof input.couponPercent === "number" &&
    Number.isInteger(input.couponPercent) &&
    input.couponPercent > 0 &&
    input.couponPercent < 100
      ? input.couponPercent
      : 0;
  const amount = quoteWithCouponPercent(input.interval, couponPercent).amount;
  const receipt = `vp_${input.userId.replace(/-/g, "").slice(0, 16)}_${Date.now().toString(36)}`.slice(
    0,
    40,
  );

  return razorpayRequest<RazorpayOrder>("/orders", {
    method: "POST",
    body: {
      amount,
      currency: "INR",
      receipt,
      notes: {
        user_id: input.userId,
        interval: input.interval,
        email: input.userEmail,
        ...(couponPercent > 0
          ? { coupon_percent: String(couponPercent) }
          : {}),
      },
    },
  });
}

export function fetchRazorpayOrder(orderId: string): Promise<RazorpayOrder> {
  return razorpayRequest<RazorpayOrder>(`/orders/${encodeURIComponent(orderId)}`);
}

export function fetchRazorpayPayment(
  paymentId: string,
): Promise<RazorpayPayment> {
  return razorpayRequest<RazorpayPayment>(
    `/payments/${encodeURIComponent(paymentId)}`,
  );
}

function safeEqualHex(expected: string, received: string): boolean {
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(received, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Verifies the Razorpay Checkout signature for `order_id|payment_id`. */
export function verifyCheckoutSignature(
  orderId: string,
  paymentId: string,
  signature: string,
  keySecret: string,
): boolean {
  const expected = createHmac("sha256", keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
  return safeEqualHex(expected, signature);
}

/** Verifies the `X-Razorpay-Signature` header against the raw webhook body. */
export function verifyWebhookSignature(
  rawBody: string,
  signature: string,
  webhookSecret: string,
): boolean {
  const expected = createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");
  return safeEqualHex(expected, signature);
}

export type VerifiedPayment = {
  orderId: string;
  paymentId: string;
  userId: string;
  interval: BillingInterval;
  amount: number;
  currency: string;
  /** Applied coupon percentage from the order notes, or 0 without a coupon. */
  couponPercent: number;
};

function isBillingIntervalValue(value: unknown): value is BillingInterval {
  return value === "monthly" || value === "yearly";
}

/**
 * Cross-checks a Razorpay order + payment pair against the expected amount,
 * account and interval before activating Pro. Returns null when anything does
 * not match.
 */
export async function verifyOrderPayment(
  orderId: string,
  paymentId: string,
): Promise<VerifiedPayment | null> {
  const [order, payment] = await Promise.all([
    fetchRazorpayOrder(orderId),
    fetchRazorpayPayment(paymentId),
  ]);

  if (!order || !payment) return null;
  if (payment.order_id !== order.id) return null;
  if (payment.currency !== "INR" || order.currency !== "INR") return null;
  if (payment.status !== "captured" && payment.status !== "authorized") {
    return null;
  }

  const notes = order.notes ?? {};
  const userId =
    typeof notes.user_id === "string" ? notes.user_id.trim() : "";
  const interval = isBillingIntervalValue(notes.interval)
    ? notes.interval
    : null;
  if (!userId || !interval) return null;

  const couponPercent = parseStoredCouponPercent(notes.coupon_percent);
  const expectedAmount = expectedOrderAmount(interval, notes.coupon_percent);
  if (
    couponPercent === null ||
    expectedAmount === null ||
    order.amount !== expectedAmount ||
    payment.amount !== expectedAmount
  ) {
    return null;
  }

  return {
    orderId: order.id,
    paymentId: payment.id,
    userId,
    interval,
    amount: payment.amount,
    currency: payment.currency,
    couponPercent,
  };
}
