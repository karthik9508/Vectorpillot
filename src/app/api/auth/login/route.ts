import { isValidEmail, mapSupabaseUser, normalizeEmail } from "@/lib/auth/types";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE_HEADERS });
}

/** Signs in with Supabase Auth (email + password) and sets the session cookies. */
export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }

  const record =
    typeof payload === "object" && payload !== null
      ? (payload as Record<string, unknown>)
      : null;
  const rawEmail = typeof record?.email === "string" ? record.email : "";
  const password = typeof record?.password === "string" ? record.password : "";

  if (!rawEmail.trim() || !password) {
    return json({ error: "Enter your email and password." }, 400);
  }

  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) {
    return json({ error: "Incorrect email or password." }, 401);
  }

  if (!isSupabaseConfigured()) {
    return json(
      { error: "Sign-in is not configured yet. Add your Supabase project keys to the environment." },
      503,
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user) {
      const code = error?.code ?? "";
      if (code === "email_not_confirmed") {
        return json(
          { error: "Confirm your email address before signing in." },
          403,
        );
      }
      if (code === "over_request_rate_limit" || error?.status === 429) {
        return json(
          { error: "Too many attempts. Wait a minute and try again." },
          429,
        );
      }
      return json({ error: "Incorrect email or password." }, 401);
    }

    return json({ user: mapSupabaseUser(data.user) });
  } catch (error) {
    console.error("Failed to sign in", error);
    return json({ error: "Sign in failed. Try again." }, 500);
  }
}
