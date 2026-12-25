/** Short OAuth error codes passed from auth routes back to `/login`. */
export type OAuthErrorCode =
  | "canceled"
  | "provider_disabled"
  | "account_conflict"
  | "rate_limit"
  | "unconfigured"
  | "start_failed"
  | "exchange_failed"
  | "failed";

const OAUTH_ERROR_MESSAGES: Record<OAuthErrorCode, string> = {
  canceled:
    "Google sign-in was canceled. Try again when you're ready, or use email and password.",
  provider_disabled:
    "Google sign-in isn't enabled for this app yet. Use email and password to continue.",
  account_conflict:
    "That Google account can't be linked to this VectorPilot account. Sign in with email and password, or try a different Google account.",
  rate_limit: "Too many attempts. Wait a minute and try again.",
  unconfigured:
    "Google sign-in is not configured yet. Add your Supabase project keys to the environment.",
  start_failed:
    "Couldn't start Google sign-in. Check your connection and try again.",
  exchange_failed: "Google sign-in could not be completed. Try again.",
  failed: "Google sign-in could not be completed. Try again.",
};

const OAUTH_ERROR_CODES = new Set<string>(Object.keys(OAUTH_ERROR_MESSAGES));

export function parseOAuthErrorCode(
  value: string | null | undefined,
): OAuthErrorCode | null {
  if (!value) return null;
  const code = value.trim();
  return OAUTH_ERROR_CODES.has(code) ? (code as OAuthErrorCode) : null;
}

/** Returns a friendly, safe message for a known OAuth error code. */
export function oauthErrorMessage(
  value: string | null | undefined,
): string | null {
  const code = parseOAuthErrorCode(value);
  return code ? OAUTH_ERROR_MESSAGES[code] : null;
}

/**
 * Maps error params on the OAuth callback URL (for example when the visitor
 * cancels Google consent) to a short code shown on the login page.
 */
export function oauthErrorCodeFromCallback(
  params: URLSearchParams,
): OAuthErrorCode | null {
  const error = params.get("error")?.trim().toLowerCase() ?? "";
  const errorCode = params.get("error_code")?.trim().toLowerCase() ?? "";
  const description =
    params.get("error_description")?.trim().toLowerCase() ?? "";

  if (!error && !errorCode) return null;

  if (
    errorCode === "access_denied" ||
    error === "access_denied" ||
    errorCode === "canceled" ||
    errorCode === "cancelled" ||
    /user (denied|cancelled|canceled)|canceled the sign|cancelled the sign/.test(
      description,
    )
  ) {
    return "canceled";
  }
  if (
    errorCode === "identity_already_exists" ||
    errorCode === "email_exists" ||
    errorCode === "user_already_exists" ||
    errorCode === "identity_linking_failed"
  ) {
    return "account_conflict";
  }
  if (
    errorCode === "over_request_rate_limit" ||
    error === "over_request_rate_limit" ||
    errorCode.includes("rate_limit")
  ) {
    return "rate_limit";
  }
  if (
    errorCode === "provider_disabled" ||
    errorCode === "oauth_provider_disabled" ||
    (errorCode.includes("provider") && errorCode.includes("disabled")) ||
    (description.includes("provider") &&
      (description.includes("disabled") || description.includes("not enabled")))
  ) {
    return "provider_disabled";
  }
  return "failed";
}

/** Maps a Supabase code-exchange failure to a friendly login error code. */
export function oauthErrorCodeFromExchange(failure: {
  code?: string | null;
  status?: number | null;
} | null): OAuthErrorCode {
  const code = failure?.code?.trim().toLowerCase() ?? "";
  if (
    code === "over_request_rate_limit" ||
    code === "rate_limit_exceeded" ||
    failure?.status === 429
  ) {
    return "rate_limit";
  }
  if (
    code === "identity_already_exists" ||
    code === "email_exists" ||
    code === "user_already_exists" ||
    code === "identity_linking_failed"
  ) {
    return "account_conflict";
  }
  if (code.includes("provider") && code.includes("disabled")) {
    return "provider_disabled";
  }
  return "exchange_failed";
}
