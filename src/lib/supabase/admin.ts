/**
 * Server-only Supabase client authenticated with the service-role key.
 * Used exclusively by billing routes to activate verified payments. Never
 * import this module from client components.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSupabaseConfig } from "./config";

export function readServiceRoleKey(): string {
  return process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
}

/** Returns null when Supabase or the service-role key is not configured. */
export function createSupabaseAdminClient(): SupabaseClient | null {
  const config = readSupabaseConfig();
  const serviceKey = readServiceRoleKey();
  if (!config || !serviceKey) return null;

  return createClient(config.url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
