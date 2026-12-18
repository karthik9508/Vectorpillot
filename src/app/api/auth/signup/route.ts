import {
  cleanDisplayName,
  isValidEmail,
  mapSupabaseUser,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  normalizeEmail,
} from "@/lib/auth/types";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE_HEADERS });
}

function mapSignUpError(error: {
  code?: string;
  status?: number;
  message?: string;
}): { error: string; status: number } {
  const code = error.code ?? "";

  if (code === "user_already_exists" || code === "email_exists") {
    return {
      error: "An account with this email already exists. Sign in instead.",
      status: 409,
    };
  }
  if (code === "weak_password") {
    return {
      error: `Choose a stronger password (at least ${MIN_PASSWORD_LENGTH} characters).`,
      status: 400,
    };
  }
  if (code === "email_address_invalid" || code === "validation_failed") {
    return { error: "Enter a valid email address and password.", status: 400 };
  }
  if (code === "over_request_rate_limit" || error.status === 429) {
    return {
      error: "Too many attempts. Wait a minute and try again.",
      status: 429,
    };
  }
  if (code === "signup_disabled") {
    return {
      error: "New account sign-up is currently disabled.",
      status: 403,
    };
  }

  console.error("Supabase sign-up failed", {
    code,
    status: error.status,
    message: error.message,
  });
  return { error: "The account could not be created. Try again.", status: 500 };
}

/** Creates a new Supabase Auth account and signs the user in when possible. */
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
  const rawName = typeof record?.name === "string" ? record.name : "";
  const rawEmail = typeof record?.email === "string" ? record.email : "";
  const password = typeof record?.password === "string" ? record.password : "";

  const email = normalizeEmail(rawEmail);
  const name = cleanDisplayName(rawName, email);

  if (!isValidEmail(email)) {
    return json({ error: "Enter a valid email address." }, 400);
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return json(
      { error: `Use at least ${MIN_PASSWORD_LENGTH} characters for your password.` },
      400,
    );
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return json(
      { error: `Keep your password under ${MAX_PASSWORD_LENGTH} characters.` },
      400,
    );
  }
  if (!isSupabaseConfigured()) {
    return json(
      { error: "Sign-in is not configured yet. Add your Supabase project keys to the environment." },
      503,
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: name } },
    });

    if (error) {
      const mapped = mapSignUpError(error);
      return json({ error: mapped.error }, mapped.status);
    }
    if (!data.user) {
      return json({ error: "The account could not be created. Try again." }, 500);
    }

    // With email confirmation enabled Supabase may return an existing user
    // without identities to avoid leaking which emails have accounts.
    if (!data.session && (data.user.identities?.length ?? 0) === 0) {
      return json(
        { error: "An account with this email already exists. Sign in instead." },
        409,
      );
    }

    const user = mapSupabaseUser(data.user);

    if (!data.session) {
      // The project requires email confirmation before a session can start.
      return json({ user, requiresEmailConfirmation: true }, 201);
    }

    return json({ user }, 201);
  } catch (error) {
    console.error("Failed to create account", error);
    return json({ error: "The account could not be created. Try again." }, 500);
  }
}
