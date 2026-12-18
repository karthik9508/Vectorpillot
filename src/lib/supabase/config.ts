/**
 * Supabase project configuration shared by the browser-safe helpers, server
 * clients and the proxy. Values come from NEXT_PUBLIC_* variables so the same
 * project is used for Auth and the Postgres database.
 */

export type SupabaseConfig = {
  url: string;
  anonKey: string;
};

const SUPABASE_AUTH_COOKIE_PREFIX = "sb-";
const SUPABASE_AUTH_COOKIE_SUFFIX = "-auth-token";

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/** Returns null when the environment does not have a usable project config. */
export function readSupabaseConfig(): SupabaseConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!url || !anonKey || !isValidHttpUrl(url)) return null;
  return { url, anonKey };
}

export function isSupabaseConfigured(): boolean {
  return readSupabaseConfig() !== null;
}

export function getSupabaseConfig(): SupabaseConfig {
  const config = readSupabaseConfig();
  if (!config) {
    throw new Error(
      "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) in .env.local.",
    );
  }
  return config;
}

/**
 * Supabase SSR stores the session in `sb-<project-ref>-auth-token` cookies,
 * optionally split across numbered chunks. Code-verifier cookies share the
 * same prefix/suffix pattern.
 */
export function isSupabaseAuthCookieName(name: string): boolean {
  return (
    name.startsWith(SUPABASE_AUTH_COOKIE_PREFIX) &&
    name.includes(SUPABASE_AUTH_COOKIE_SUFFIX)
  );
}
