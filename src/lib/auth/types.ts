/** Public account shape shared by the auth API and the editor UI. */
export type AuthUser = {
  id: string;
  name: string;
  email: string;
  createdAt: string;
};

export type AuthSuccess = {
  ok: true;
  user: AuthUser;
};

export type AuthFailure = {
  ok: false;
  error: string;
  status: number;
};

export type AuthResult = AuthSuccess | AuthFailure;

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 200;

/** Trims and lower-cases an email so accounts are matched consistently. */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Basic address validation that keeps obvious typos out of account creation. */
export function isValidEmail(value: string): boolean {
  return (
    value.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
  );
}

/** Ensures a display name is present and safe to render. */
export function cleanDisplayName(value: string, email: string): string {
  const name = value.trim().replace(/\s+/g, " ").slice(0, 80);
  if (name) return name;

  const localPart = email.split("@")[0]?.trim() || "Designer";
  return localPart.slice(0, 80);
}

/**
 * Maps a Supabase Auth user into the public VectorPilot account shape.
 * Display names are stored in user metadata (`full_name`) at sign-up.
 */
export function mapSupabaseUser(user: {
  id: string;
  email?: string | null;
  created_at?: string | null;
  user_metadata?: Record<string, unknown> | null;
}): AuthUser {
  const email = user.email ?? "";
  const metadata = user.user_metadata ?? {};
  const metadataName =
    typeof metadata.full_name === "string"
      ? metadata.full_name
      : typeof metadata.name === "string"
        ? metadata.name
        : "";

  return {
    id: user.id,
    name: cleanDisplayName(metadataName, email),
    email,
    createdAt: user.created_at || new Date().toISOString(),
  };
}
