/**
 * Request-scoped Supabase client for Server Components, route handlers and
 * server actions. Auth tokens live in HttpOnly cookies managed by @supabase/ssr.
 *
 * Always create a new client per request; never cache it across requests.
 */

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabaseConfig } from "./config";

export async function createSupabaseServerClient() {
  const { url, anonKey } = getSupabaseConfig();
  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot write cookies. The proxy refreshes the
          // Supabase session before protected pages render.
        }
      },
    },
  });
}
