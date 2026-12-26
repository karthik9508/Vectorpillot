import { getApiContext, unauthorizedResponse } from "@/lib/auth/server";
import { releaseCouponRedemption } from "@/lib/billing/coupon-redemptions";
import { NO_STORE_HEADERS } from "@/lib/billing/server";

const ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

/** Best-effort release of an unpaid coupon reservation after checkout closes. */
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
  const orderId =
    typeof record.orderId === "string" && ID_PATTERN.test(record.orderId.trim())
      ? record.orderId.trim()
      : null;
  if (!orderId) {
    return Response.json(
      { error: "Missing order id." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const result = await releaseCouponRedemption(orderId, context.user.id);
  if (!result.ok && result.reason === "failed") {
    return Response.json(
      { error: "Could not release the coupon reservation." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
  return Response.json({ ok: true }, { headers: NO_STORE_HEADERS });
}
