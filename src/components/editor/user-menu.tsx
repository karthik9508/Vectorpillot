"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Crown, LogOut, Sparkles } from "lucide-react";
import type { AuthUser } from "@/lib/auth/types";
import { formatBillingDate } from "@/lib/billing/plans";
import { useBillingStore } from "@/lib/billing/store";
import { useUiStore } from "@/lib/ui/store";

function initialsFor(user: AuthUser): string {
  const parts = user.name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return (parts[0] ?? user.email).slice(0, 2).toUpperCase();
}

/** Account menu in the editor toolbar with a sign-out action. */
export function UserMenu({ user }: { user: AuthUser }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const billing = useBillingStore((state) => state.status);
  const openUpgrade = useUiStore((state) => state.openUpgrade);

  useEffect(() => {
    if (open) void useBillingStore.getState().refresh();
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.replace("/");
      router.refresh();
    }
  };

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        title={`Signed in as ${user.email}`}
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex h-8 items-center gap-1.5 rounded-lg border border-white/5 bg-white/[0.03] pl-1 pr-2 text-[11px] font-medium text-zinc-300 transition-colors hover:border-white/10 hover:bg-white/[0.07] hover:text-white"
      >
        <span className="grid size-6 shrink-0 place-items-center rounded-md bg-gradient-to-br from-[#ff8a76] to-[#ef4b34] text-[10px] font-bold text-white">
          {initialsFor(user)}
        </span>
        <span className="hidden max-w-24 truncate xl:inline">{user.name}</span>
        {billing && (
          <span
            className={`hidden items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide sm:inline-flex ${
              billing.plan === "pro"
                ? "bg-gradient-to-r from-[#ff8a76] to-[#ef4b34] text-white"
                : "border border-white/10 bg-white/[0.04] text-zinc-400"
            }`}
          >
            {billing.plan === "pro" && (
              <Crown className="size-2.5" strokeWidth={2} />
            )}
            {billing.plan}
          </span>
        )}
        <ChevronDown
          className={`size-3 text-zinc-500 transition-transform ${open ? "rotate-180" : ""}`}
          strokeWidth={2}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Account"
          className="absolute right-0 top-full z-50 mt-1.5 w-64 overflow-hidden rounded-xl border border-white/10 bg-[#151821] p-1 shadow-2xl shadow-black/60"
        >
          <div className="border-b border-white/5 px-3 py-2.5">
            <p className="truncate text-xs font-medium text-zinc-100">
              {user.name}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-zinc-500">
              {user.email}
            </p>
          </div>

          <div className="mx-1 mt-1 rounded-lg border border-white/5 bg-white/[0.02] p-2.5">
            {billing ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                      billing.plan === "pro"
                        ? "bg-gradient-to-r from-[#ff8a76] to-[#ef4b34] text-white"
                        : "border border-white/10 bg-white/[0.04] text-zinc-300"
                    }`}
                  >
                    {billing.plan === "pro" && (
                      <Crown className="size-2.5" strokeWidth={2} />
                    )}
                    {billing.plan === "pro" ? "Pro plan" : "Free plan"}
                  </span>
                  {billing.plan === "pro" ? (
                    <span className="text-[10px] text-zinc-400">
                      Unlimited exports
                    </span>
                  ) : (
                    <span className="text-[10px] tabular-nums text-zinc-400">
                      {billing.usage.remaining ?? 0} of{" "}
                      {billing.usage.limit ?? 3} left
                    </span>
                  )}
                </div>
                {billing.plan === "pro" ? (
                  <p className="mt-1.5 text-[10px] text-zinc-500">
                    Active until{" "}
                    {formatBillingDate(billing.expiresAt) || "renewal"}
                  </p>
                ) : (
                  <p className="mt-1.5 text-[10px] leading-relaxed text-zinc-500">
                    {billing.usage.used} distinct design
                    {billing.usage.used === 1 ? "" : "s"} exported this month.
                  </p>
                )}
              </>
            ) : (
              <p className="text-[10px] text-zinc-500">Loading plan…</p>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                openUpgrade("plans");
              }}
              className={`mt-2 inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-lg text-[10px] font-semibold transition-colors ${
                billing?.plan === "pro"
                  ? "border border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08] hover:text-white"
                  : "border border-[#ff6b57]/25 bg-[#ff6b57]/10 text-[#ff9a8c] hover:border-[#ff6b57]/40 hover:bg-[#ff6b57]/15 hover:text-white"
              }`}
            >
              {billing?.plan === "pro" ? (
                <>
                  <Crown className="size-3" strokeWidth={1.75} />
                  Plan details
                </>
              ) : (
                <>
                  <Sparkles className="size-3" strokeWidth={1.75} />
                  Upgrade to Pro
                </>
              )}
            </button>
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => void signOut()}
            disabled={signingOut}
            className="mt-1 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-white disabled:opacity-50"
          >
            <LogOut className="size-3.5 text-zinc-500" strokeWidth={1.75} />
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      )}
    </div>
  );
}
