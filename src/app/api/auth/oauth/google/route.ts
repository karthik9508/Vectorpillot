import { NextResponse } from "next/server";
import { getRequestOrigin, safeNextPath } from "@/lib/auth/redirect";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function loginRedirect(origin: string, nextPath: string, errorCode: string) {
  const url = new URL("/login", origin);
  url.searchParams.set("next", nextPath);
  url.searchParams.set("oauthError", errorCode);
  return NextResponse.redirect(url, { headers: NO_STORE_HEADERS });
}

/**
 * Starts Google OAuth through Supabase Auth (PKCE). The PKCE verifier cookie is
 * written by the server client and exchanged for a session at /auth/callback.
 */
export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const origin = getRequestOrigin(request);
  const nextPath = safeNextPath(requestUrl.searchParams.get("next"));

  if (!isSupabaseConfigured()) {
    return loginRedirect(origin, nextPath, "unconfigured");
  }

  try {
    const supabase = await createSupabaseServerClient();
    const redirectTo = new URL("/auth/callback", origin);
    redirectTo.searchParams.set("next", nextPath);

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: redirectTo.toString(),
        skipBrowserRedirect: true,
        queryParams: { prompt: "select_account" },
      },
    });

    if (error || !data.url) {
      console.error("Failed to start Google sign-in", {
        code: error?.code,
        status: error?.status,
        message: error?.message,
      });
      return loginRedirect(origin, nextPath, "start_failed");
    }

    return NextResponse.redirect(data.url, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error("Failed to start Google sign-in", error);
    return loginRedirect(origin, nextPath, "start_failed");
  }
}
