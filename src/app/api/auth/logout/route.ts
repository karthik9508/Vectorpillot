import { cookies } from "next/headers";
import {
  isSupabaseAuthCookieName,
  isSupabaseConfigured,
} from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Revokes the Supabase session and clears its cookies locally. */
export async function POST() {
  if (isSupabaseConfigured()) {
    try {
      const supabase = await createSupabaseServerClient();
      await supabase.auth.signOut();
    } catch (error) {
      // Local cookies are still cleared below so the browser is signed out.
      console.error("Failed to revoke Supabase session", error);
    }
  }

  try {
    const cookieStore = await cookies();
    for (const cookie of cookieStore.getAll()) {
      if (isSupabaseAuthCookieName(cookie.name)) {
        cookieStore.delete(cookie.name);
      }
    }
  } catch (error) {
    console.error("Failed to clear auth cookies", error);
  }

  return Response.json(
    { ok: true },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
