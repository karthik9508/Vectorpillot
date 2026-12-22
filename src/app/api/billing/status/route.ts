import { connection } from "next/server";
import { getApiContext, unauthorizedResponse } from "@/lib/auth/server";
import { getBillingStatus, NO_STORE_HEADERS } from "@/lib/billing/server";

/** Returns the signed-in account's plan, expiry and monthly export usage. */
export async function GET() {
  await connection();

  const context = await getApiContext();
  if (!context) return unauthorizedResponse();

  try {
    const status = await getBillingStatus(context.supabase, context.user.id);
    return Response.json(status, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error("Failed to load billing status", error);
    return Response.json(
      { error: "Your plan details could not be loaded." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
