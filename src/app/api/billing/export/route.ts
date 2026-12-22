import { getApiContext, unauthorizedResponse } from "@/lib/auth/server";
import { consumeDesignExport, NO_STORE_HEADERS } from "@/lib/billing/server";
import {
  EXPORT_LIMIT_REACHED_MESSAGE,
  sanitizeDesignKey,
} from "@/lib/billing/plans";

/**
 * Called by the client right before generating a download. Free accounts can
 * export 3 distinct designs per calendar month; Pro accounts are unlimited.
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
  const designKey = sanitizeDesignKey(record.designKey);
  if (!designKey) {
    return Response.json(
      { error: "A valid design key is required." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const decision = await consumeDesignExport(context.supabase, designKey);
    if (!decision.allowed) {
      return Response.json(
        {
          allowed: false,
          code: "export_limit_reached",
          error: EXPORT_LIMIT_REACHED_MESSAGE,
          status: decision.status,
        },
        { status: 402, headers: NO_STORE_HEADERS },
      );
    }

    return Response.json(
      { allowed: true, status: decision.status },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error("Failed to record design export", error);
    return Response.json(
      { error: "Your export limit could not be checked. Please try again." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
