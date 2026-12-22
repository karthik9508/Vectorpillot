import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm, type AuthMode } from "@/components/auth/auth-form";
import { getCurrentUser } from "@/lib/auth/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = {
  title: "Sign in",
  description:
    "Sign in or create a VectorPilot account to open your online graphic design studio.",
  robots: { index: false, follow: true },
};

// Auth state lives in cookies, so this page is rendered per request.
export const instant = false;

type LoginSearchParams = {
  next?: string | string[];
  mode?: string | string[];
};

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Only allows internal destinations after signing in. */
function safeNextPath(value: string | undefined): string {
  if (
    value &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.startsWith("/login") &&
    !value.startsWith("/api/") &&
    value.length <= 512
  ) {
    return value;
  }
  return "/editor";
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<LoginSearchParams>;
}) {
  const params = await searchParams;
  const nextPath = safeNextPath(firstValue(params.next));
  const mode: AuthMode =
    firstValue(params.mode) === "signup" ? "signup" : "signin";

  const user = await getCurrentUser();
  if (user) redirect(nextPath);

  return (
    <AuthForm
      nextPath={nextPath}
      initialMode={mode}
      configured={isSupabaseConfigured()}
    />
  );
}
