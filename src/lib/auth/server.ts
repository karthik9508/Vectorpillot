import { io } from "next/cache";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { mapSupabaseUser, type AuthUser } from "./types";

export type AuthContext = {
  user: AuthUser;
  supabase: SupabaseClient;
};

/**
 * Validates the Supabase session with the Auth server and returns both the
 * public user and a request-scoped Supabase client carrying that session.
 * Returns null when Supabase is unconfigured or the visitor is signed out.
 */
export async function getAuthContext(): Promise<AuthContext | null> {
  if (!isSupabaseConfigured()) return null;

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    return { user: mapSupabaseUser(data.user), supabase };
  } catch (error) {
    console.error("Failed to verify Supabase session", error);
    return null;
  }
}

/** Resolves the signed-in account for the current request, if any. */
export async function getCurrentUser(): Promise<AuthUser | null> {
  // Auth verification reads request cookies and the clock; keep that work out of prerenders.
  await io();
  const context = await getAuthContext();
  return context?.user ?? null;
}

/**
 * Guards protected pages that also need the request-scoped Supabase client,
 * such as the editor's billing status lookup.
 */
export async function requireAuthContext(
  nextPath = "/editor",
): Promise<AuthContext> {
  await io();
  const context = await getAuthContext();
  if (!context) {
    const next = encodeURIComponent(nextPath);
    redirect(`/login?next=${next}`);
  }
  return context;
}

/**
 * Guards protected pages. Redirects unauthenticated visitors to the login page
 * and preserves where they were heading.
 */
export async function requireUser(nextPath = "/editor"): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) {
    const next = encodeURIComponent(nextPath);
    redirect(`/login?next=${next}`);
  }
  return user;
}

/** Reads the signed-in account for a route handler without redirecting. */
export async function getApiUser(): Promise<AuthUser | null> {
  const context = await getAuthContext();
  return context?.user ?? null;
}

/** Reads the signed-in account plus an authenticated Supabase client. */
export async function getApiContext(): Promise<AuthContext | null> {
  return getAuthContext();
}

/** Standard JSON response for protected API routes. */
export function unauthorizedResponse(): Response {
  return Response.json(
    { error: "Sign in to continue." },
    { status: 401, headers: { "Cache-Control": "private, no-store" } },
  );
}
