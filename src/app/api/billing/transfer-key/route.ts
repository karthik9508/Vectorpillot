import { getApiContext, unauthorizedResponse } from "@/lib/auth/server";
import { NO_STORE_HEADERS, transferDesignExportKey } from "@/lib/billing/server";
import { sanitizeDesignKey } from "@/lib/billing/plans";

/**
 * Renames a draft's monthly export usage to the saved document key after the
 * first save, so saving and re-exporting a design does not count it twice.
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
  const fromKey = sanitizeDesignKey(record.fromKey);
  const toKey = sanitizeDesignKey(record.toKey);
  if (!fromKey || !toKey) {
    return Response.json(
      { error: "Valid design keys are required." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  await transferDesignExportKey(context.supabase, fromKey, toKey);
  return Response.json({ ok: true }, { headers: NO_STORE_HEADERS });
}
