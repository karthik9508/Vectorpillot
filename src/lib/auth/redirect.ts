/** Default destination after a successful sign-in. */
export const DEFAULT_NEXT_PATH = "/editor";

const PLACEHOLDER_ORIGIN = "https://vectorpilot.invalid";

/**
 * Only allows internal destinations after signing in. Rejects protocol-relative
 * URLs, backslashes, control characters and auth/API routes that would loop.
 */
export function safeNextPath(value: string | null | undefined): string {
  if (!value || value.length > 512) return DEFAULT_NEXT_PATH;
  if (
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  ) {
    return DEFAULT_NEXT_PATH;
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) return DEFAULT_NEXT_PATH;

  try {
    const parsed = new URL(value, PLACEHOLDER_ORIGIN);
    if (parsed.origin !== PLACEHOLDER_ORIGIN) return DEFAULT_NEXT_PATH;

    const pathname = parsed.pathname;
    if (
      pathname === "/login" ||
      pathname.startsWith("/login/") ||
      pathname === "/auth" ||
      pathname.startsWith("/auth/") ||
      pathname === "/api" ||
      pathname.startsWith("/api/")
    ) {
      return DEFAULT_NEXT_PATH;
    }

    return `${pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return DEFAULT_NEXT_PATH;
  }
}

/**
 * Resolves the public origin for OAuth callback URLs. Prefers reverse-proxy
 * forwarding headers when present and otherwise falls back to the request URL.
 */
export function getRequestOrigin(request: Request): string {
  const requestUrl = new URL(request.url);
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();

  if (forwardedHost) {
    const protocol =
      forwardedProto === "http" || forwardedProto === "https"
        ? forwardedProto
        : requestUrl.protocol.replace(/:$/, "");
    try {
      const parsed = new URL(`${protocol}://${forwardedHost}`);
      if (
        parsed.pathname === "/" &&
        !parsed.search &&
        !parsed.hash &&
        !parsed.username &&
        !parsed.password
      ) {
        return parsed.origin;
      }
    } catch {
      // Fall back to the request URL origin below.
    }
  }

  return requestUrl.origin;
}
