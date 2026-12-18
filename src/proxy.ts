import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  isSupabaseAuthCookieName,
  readSupabaseConfig,
} from "@/lib/supabase/config";

/**
 * Refreshes Supabase Auth cookies before /editor, /login and API routes run,
 * and fast-redirects visitors without a valid studio session to the login page.
 */
export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isEditor = pathname === "/editor" || pathname.startsWith("/editor/");

  const loginRedirect = () => {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set(
      "next",
      `${pathname}${request.nextUrl.search}`,
    );
    return NextResponse.redirect(loginUrl);
  };

  const config = readSupabaseConfig();
  if (!config) {
    return isEditor ? loginRedirect() : NextResponse.next();
  }

  const hasAuthCookie = request.cookies
    .getAll()
    .some((cookie) => isSupabaseAuthCookieName(cookie.name));
  if (!hasAuthCookie) {
    return isEditor ? loginRedirect() : NextResponse.next();
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        for (const [key, value] of Object.entries(headers ?? {})) {
          response.headers.set(key, value);
        }
      },
    },
  });

  let user = null;
  try {
    const { data } = await supabase.auth.getUser();
    user = data.user;
  } catch (error) {
    console.error("Failed to refresh Supabase session", error);
  }

  if (isEditor && !user) {
    const redirect = loginRedirect();
    // Keep cookie updates/clean-up produced while verifying the session.
    for (const cookie of response.cookies.getAll()) {
      redirect.cookies.set(cookie.name, cookie.value, cookie);
    }
    return redirect;
  }

  return response;
}

export const config = {
  matcher: ["/editor", "/editor/:path*", "/login", "/api/:path*"],
};
