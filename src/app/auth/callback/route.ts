import { NextResponse } from "next/server";
import {
  oauthErrorCodeFromCallback,
  oauthErrorCodeFromExchange,
  type OAuthErrorCode,
} from "@/lib/auth/oauth";
import { getRequestOrigin, safeNextPath } from "@/lib/auth/redirect";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function loginRedirect(
  origin: string,
  nextPath: string,
  errorCode?: OAuthErrorCode,
) {
  const url = new URL("/login", origin);
  url.searchParams.set("next", nextPath);
  if (errorCode) url.searchParams.set("oauthError", errorCode);
  return NextResponse.redirect(url, { headers: NO_STORE_HEADERS });
}

/**
 * Google OAuth callback. Exchanges the PKCE authorization code for a Supabase
 * session (writing the session cookies) and redirects to the safe `next` path.
 */
export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const origin = getRequestOrigin(request);
  const nextPath = safeNextPath(requestUrl.searchParams.get("next"));

  if (!isSupabaseConfigured()) {
    return loginRedirect(origin, nextPath, "unconfigured");
  }

  const callbackError = oauthErrorCodeFromCallback(requestUrl.searchParams);
  if (callbackError) {
    return loginRedirect(origin, nextPath, callbackError);
  }

  const code = requestUrl.searchParams.get("code");
  if (!code) {
    return loginRedirect(origin, nextPath, "exchange_failed");
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (error || !data.session) {
      console.error("Google OAuth code exchange failed", {
        code: error?.code,
        status: error?.status,
        message: error?.message,
      });
      return loginRedirect(
        origin,
        nextPath,
        oauthErrorCodeFromExchange(error),
      );
    }

    return NextResponse.redirect(new URL(nextPath, origin), {
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    console.error("Google OAuth callback failed", error);
    return loginRedirect(origin, nextPath, "exchange_failed");
  }
}
