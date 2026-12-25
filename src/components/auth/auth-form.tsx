"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { AppIcon } from "@/components/brand/app-icon";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";

export type AuthMode = "signin" | "signup";

type AuthFormProps = {
  nextPath: string;
  initialMode: AuthMode;
  configured: boolean;
  initialError?: string | null;
};

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.56c2.08-1.92 3.28-4.74 3.28-8.09Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.76c-.98.66-2.24 1.06-3.72 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.05H2.18a11 11 0 0 0 0 9.9l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.05l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z"
      />
    </svg>
  );
}

const PERKS = [
  {
    icon: Layers,
    title: "Vectors, codes and typography",
    copy: "Draw, group, align and export SVG, PNG and PDF from one infinite canvas.",
  },
  {
    icon: Sparkles,
    title: "AI design agent built in",
    copy: "Describe a poster or an edit and review the plan before it touches your canvas.",
  },
  {
    icon: ShieldCheck,
    title: "Your work stays yours",
    copy: "Documents are saved to your account and only visible after you sign in.",
  },
];

export function AuthForm({
  nextPath,
  initialMode,
  configured,
  initialError = null,
}: AuthFormProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [notice, setNotice] = useState<string | null>(null);

  // Clear the redirect spinner if the visitor returns from Google via bfcache.
  useEffect(() => {
    const resetOAuthLoading = () => setOauthLoading(false);
    window.addEventListener("pageshow", resetOAuthLoading);
    return () => window.removeEventListener("pageshow", resetOAuthLoading);
  }, []);

  const switching = (nextMode: AuthMode) => {
    if (nextMode === mode || submitting || oauthLoading) return;
    setMode(nextMode);
    setError(null);
    setNotice(null);
  };

  const handleGoogleSignIn = () => {
    if (!configured || submitting || oauthLoading) return;
    setError(null);
    setNotice(null);
    setOauthLoading(true);
    const oauthUrl = new URL(
      "/api/auth/oauth/google",
      window.location.origin,
    );
    oauthUrl.searchParams.set("next", nextPath);
    window.location.assign(oauthUrl.toString());
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || !configured) return;

    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      const endpoint =
        mode === "signup" ? "/api/auth/signup" : "/api/auth/login";
      const body =
        mode === "signup"
          ? { name, email, password }
          : { email, password };

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });

      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        requiresEmailConfirmation?: boolean;
      } | null;

      if (!response.ok) {
        setError(
          payload?.error ??
            (mode === "signup"
              ? "The account could not be created."
              : "Sign in failed. Try again."),
        );
        setSubmitting(false);
        return;
      }

      if (payload?.requiresEmailConfirmation) {
        setMode("signin");
        setPassword("");
        setNotice(
          `We sent a confirmation link to ${email.trim()}. Confirm your email address, then sign in.`,
        );
        setSubmitting(false);
        return;
      }

      window.location.assign(nextPath);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
      setSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-dvh bg-[#080a0e] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] text-zinc-200">
      <aside className="relative hidden w-[46%] max-w-[640px] shrink-0 overflow-hidden border-r border-white/5 bg-[#0c0f15] p-10 pt-[max(2.5rem,env(safe-area-inset-top))] lg:flex lg:flex-col xl:p-14 xl:pt-[max(3.5rem,env(safe-area-inset-top))]">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_15%,rgba(255,107,87,0.18),transparent_35%),radial-gradient(circle_at_80%_85%,rgba(56,189,248,0.10),transparent_30%)]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.35] [background-image:radial-gradient(rgba(255,255,255,0.14)_1px,transparent_1px)] [background-size:24px_24px] [mask-image:linear-gradient(to_bottom,black,transparent_85%)]"
        />

        <Link
          href="/"
          className="relative flex w-fit items-center gap-3 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ff6b57]/60"
        >
          <span className="grid size-9 place-items-center">
            <AppIcon className="size-9 drop-shadow-[0_6px_12px_rgba(255,107,87,0.28)]" />
          </span>
          <span>
            <span className="block text-sm font-semibold tracking-tight text-white">
              VectorPilot
            </span>
            <span className="block text-[10px] uppercase tracking-[0.2em] text-zinc-500">
              Vector studio
            </span>
          </span>
        </Link>

        <div className="relative my-auto py-14">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#ff6b57]/20 bg-[#ff6b57]/10 px-3 py-1 text-[11px] font-medium text-[#ff9a8c]">
            <Sparkles className="size-3" strokeWidth={2} />
            Design at the speed of thought
          </span>
          <h1 className="mt-5 max-w-md text-4xl font-semibold leading-[1.08] tracking-tight text-white xl:text-5xl">
            Your studio is waiting.
          </h1>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-zinc-400">
            Sign in to pick up your saved designs, generate print-ready codes
            and turn plain-language ideas into editable vector artwork.
          </p>

          <ul className="mt-10 space-y-5">
            {PERKS.map((perk) => {
              const Icon = perk.icon;
              return (
                <li key={perk.title} className="flex gap-3.5">
                  <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[0.04] text-[#ff9a8c]">
                    <Icon className="size-4" strokeWidth={1.75} />
                  </span>
                  <span>
                    <span className="block text-sm font-medium text-zinc-100">
                      {perk.title}
                    </span>
                    <span className="mt-0.5 block max-w-sm text-xs leading-relaxed text-zinc-500">
                      {perk.copy}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="relative flex items-center gap-2 text-[11px] text-zinc-600">
          <span className="size-1.5 rounded-full bg-emerald-400" />
          Secure sessions. Documents are private to your account.
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between px-5 pb-5 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-8 lg:hidden">
          <Link href="/" className="flex items-center gap-2.5">
            <AppIcon className="size-8" />
            <span className="text-sm font-semibold text-white">VectorPilot</span>
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-zinc-400 transition-colors hover:text-white"
          >
            <ArrowLeft className="size-3.5" strokeWidth={1.75} />
            Home
          </Link>
        </header>

        <div className="flex flex-1 items-center justify-center px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-8 sm:px-8">
          <div className="w-full max-w-[420px]">
            <div className="mb-7">
              <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-[#ff8f7f]">
                {mode === "signup" ? "Create your account" : "Welcome back"}
              </p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-[28px]">
                {mode === "signup"
                  ? "Start creating with VectorPilot"
                  : "Sign in to your studio"}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-zinc-500">
                {mode === "signup"
                  ? "One account unlocks the canvas, cloud document list and AI design agent."
                  : "Enter your details to open your saved documents and continue designing."}
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Authentication mode"
              className="mb-6 grid grid-cols-2 rounded-xl border border-white/5 bg-white/[0.03] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "signin"}
                onClick={() => switching("signin")}
                className={`h-9 rounded-lg text-xs font-medium transition-all ${
                  mode === "signin"
                    ? "bg-[#1b1f29] text-white shadow-sm shadow-black/30"
                    : "text-zinc-500 hover:text-zinc-200"
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "signup"}
                onClick={() => switching("signup")}
                className={`h-9 rounded-lg text-xs font-medium transition-all ${
                  mode === "signup"
                    ? "bg-[#1b1f29] text-white shadow-sm shadow-black/30"
                    : "text-zinc-500 hover:text-zinc-200"
                }`}
              >
                Create account
              </button>
            </div>

            {(!configured || notice || error) && (
              <div className="mb-4 space-y-3">
                {!configured && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-amber-400/20 bg-amber-400/[0.07] px-3.5 py-3 text-xs leading-relaxed text-amber-200"
                  >
                    <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-300" strokeWidth={1.75} />
                    <span>
                      Sign-in is not configured yet. Add your Supabase project URL
                      and anon key to{" "}
                      <code className="rounded bg-black/20 px-1 py-0.5 text-[11px] text-amber-100">
                        .env.local
                      </code>{" "}
                      and restart the server.
                    </span>
                  </div>
                )}

                {notice && (
                  <div
                    role="status"
                    className="flex items-start gap-2.5 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.07] px-3.5 py-3 text-xs leading-relaxed text-emerald-200"
                  >
                    <Check className="mt-0.5 size-4 shrink-0 text-emerald-300" strokeWidth={2} />
                    <span>{notice}</span>
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-red-400/20 bg-red-400/[0.07] px-3.5 py-3 text-xs leading-relaxed text-red-200"
                  >
                    <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-300" strokeWidth={1.75} />
                    <span>{error}</span>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={!configured || submitting || oauthLoading}
              className="flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.04] text-sm font-medium text-zinc-100 transition-colors hover:border-white/20 hover:bg-white/[0.07] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {oauthLoading ? (
                <Loader2 className="size-4 animate-spin" strokeWidth={2} />
              ) : (
                <GoogleIcon className="size-[18px]" />
              )}
              {oauthLoading
                ? "Redirecting to Google…"
                : mode === "signup"
                  ? "Sign up with Google"
                  : "Continue with Google"}
            </button>

            <div className="my-5 flex items-center gap-3 text-[11px] uppercase tracking-[0.14em] text-zinc-600">
              <span className="h-px flex-1 bg-white/8" />
              <span>
                {mode === "signup"
                  ? "or sign up with email"
                  : "or continue with email"}
              </span>
              <span className="h-px flex-1 bg-white/8" />
            </div>

            <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
              {mode === "signup" && (
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-zinc-300">
                    Full name
                  </span>
                  <span className="relative block">
                    <UserRound
                      aria-hidden
                      className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-600"
                      strokeWidth={1.75}
                    />
                    <input
                      type="text"
                      name="name"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      required
                      maxLength={80}
                      autoComplete="name"
                      placeholder="Alex Rivera"
                      className="h-11 w-full rounded-xl border border-white/8 bg-white/[0.03] pl-10 pr-3.5 text-sm text-zinc-100 outline-none transition-colors placeholder:text-zinc-600 focus:border-[#ff6b57]/60 focus:bg-white/[0.05] focus:ring-2 focus:ring-[#ff6b57]/15"
                    />
                  </span>
                </label>
              )}

              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Email address
                </span>
                <span className="relative block">
                  <Mail
                    aria-hidden
                    className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-600"
                    strokeWidth={1.75}
                  />
                  <input
                    type="email"
                    name="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    maxLength={254}
                    autoComplete="email"
                    placeholder="you@example.com"
                    className="h-11 w-full rounded-xl border border-white/8 bg-white/[0.03] pl-10 pr-3.5 text-sm text-zinc-100 outline-none transition-colors placeholder:text-zinc-600 focus:border-[#ff6b57]/60 focus:bg-white/[0.05] focus:ring-2 focus:ring-[#ff6b57]/15"
                  />
                </span>
              </label>

              <label className="block">
                <span className="mb-1.5 flex items-center justify-between text-xs font-medium text-zinc-300">
                  Password
                  {mode === "signup" && (
                    <span className="font-normal text-zinc-600">8+ characters</span>
                  )}
                </span>
                <span className="relative block">
                  <LockKeyhole
                    aria-hidden
                    className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-600"
                    strokeWidth={1.75}
                  />
                  <input
                    type={showPassword ? "text" : "password"}
                    name="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                    minLength={mode === "signup" ? 8 : undefined}
                    maxLength={200}
                    autoComplete={
                      mode === "signup" ? "new-password" : "current-password"
                    }
                    placeholder={
                      mode === "signup" ? "Create a strong password" : "Your password"
                    }
                    className="h-11 w-full rounded-xl border border-white/8 bg-white/[0.03] pl-10 pr-11 text-sm text-zinc-100 outline-none transition-colors placeholder:text-zinc-600 focus:border-[#ff6b57]/60 focus:bg-white/[0.05] focus:ring-2 focus:ring-[#ff6b57]/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    title={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-zinc-500 transition-colors hover:bg-white/5 hover:text-zinc-200"
                  >
                    {showPassword ? (
                      <EyeOff className="size-4" strokeWidth={1.75} />
                    ) : (
                      <Eye className="size-4" strokeWidth={1.75} />
                    )}
                  </button>
                </span>
              </label>

              <button
                type="submit"
                disabled={submitting || !configured}
                className="group flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-[#ff7d69] to-[#f25843] text-sm font-semibold text-white shadow-lg shadow-[#ff6b57]/20 transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={2} />
                    {mode === "signup" ? "Creating account…" : "Signing in…"}
                  </>
                ) : (
                  <>
                    {mode === "signup" ? "Create account" : "Sign in"}
                    <ArrowRight
                      className="size-4 transition-transform group-hover:translate-x-0.5"
                      strokeWidth={2}
                    />
                  </>
                )}
              </button>
            </form>

            <p className="mt-6 text-center text-xs text-zinc-500">
              {mode === "signup" ? (
                <>
                  Already have an account?{" "}
                  <button
                    type="button"
                    onClick={() => switching("signin")}
                    className="font-medium text-[#ff9a8c] transition-colors hover:text-white"
                  >
                    Sign in
                  </button>
                </>
              ) : (
                <>
                  New to VectorPilot?{" "}
                  <button
                    type="button"
                    onClick={() => switching("signup")}
                    className="font-medium text-[#ff9a8c] transition-colors hover:text-white"
                  >
                    Create an account
                  </button>
                </>
              )}
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-white/5 pt-6 text-[11px] text-zinc-600">
              <span className="inline-flex items-center gap-1.5">
                <Check className="size-3 text-emerald-400/80" strokeWidth={2} />
                No credit card
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="size-3 text-emerald-400/80" strokeWidth={2} />
                Works offline in the editor
              </span>
              <Link
                href="/"
                className="text-zinc-500 underline-offset-4 transition-colors hover:text-zinc-200 hover:underline"
              >
                Back to landing page
              </Link>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
