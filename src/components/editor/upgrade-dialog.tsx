"use client";

import { useEffect, useState } from "react";
import {
  Check,
  Crown,
  Loader2,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import {
  BILLING_PRICING,
  EXPORT_LIMIT_REACHED_MESSAGE,
  formatBillingDate,
  formatInr,
  type BillingInterval,
  type BillingStatus,
  type CouponPlanQuote,
  type CouponQuote,
} from "@/lib/billing/plans";
import {
  loadRazorpayCheckout,
  type RazorpayCheckoutResponse,
} from "@/lib/billing/checkout";
import { useBillingStore } from "@/lib/billing/store";
import { useToastStore } from "@/lib/ui/toast";
import { useUiStore } from "@/lib/ui/store";

const PRO_FEATURES = [
  "Unlimited design exports every month",
  "SVG, PNG, PDF and .vectorpilot downloads",
  "Every drawing, text, QR and bulk-code tool",
  "AI design agent and occasional AI images",
];

type AppliedCoupon = CouponQuote & { code: string };

type CouponQuoteResponse = {
  couponPercent?: number;
  pricing?: Partial<Record<BillingInterval, CouponPlanQuote>>;
  error?: string;
  code?: string;
};

export function UpgradeDialog() {
  const open = useUiStore((state) => state.upgradeOpen);
  if (!open) return null;

  return <UpgradeDialogBody />;
}

function UpgradeDialogBody() {
  const close = useUiStore((state) => state.closeUpgrade);
  const reason = useUiStore((state) => state.upgradeReason);
  const preferredInterval = useUiStore((state) => state.upgradeInterval);
  const status = useBillingStore((state) => state.status);
  const pushToast = useToastStore((state) => state.push);

  const [interval, setInterval] = useState<BillingInterval>(
    preferredInterval ?? "yearly",
  );
  const [phase, setPhase] = useState<"idle" | "opening" | "verifying">("idle");
  const [couponInput, setCouponInput] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);

  useEffect(() => {
    void useBillingStore.getState().refresh();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && phase !== "verifying") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close, phase]);

  const busy = phase !== "idle" || couponBusy;
  const isPro = status?.plan === "pro";
  const paymentsConfigured = Boolean(
    status?.paymentsConfigured && status?.billingReady,
  );
  const couponQuote = appliedCoupon?.pricing[interval] ?? null;
  const payableAmount = couponQuote
    ? couponQuote.amount / 100
    : BILLING_PRICING[interval];
  const priceUnit = interval === "yearly" ? "/year" : "/month";

  const applyCoupon = async () => {
    const code = couponInput.trim();
    if (!code || couponBusy || phase !== "idle") return;

    setCouponBusy(true);
    setCouponError(null);
    try {
      const response = await fetch("/api/billing/coupon", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ couponCode: code }),
      });
      const payload = (await response.json().catch(() => null)) as
        | CouponQuoteResponse
        | null;
      const monthly = payload?.pricing?.monthly;
      const yearly = payload?.pricing?.yearly;

      if (
        !response.ok ||
        typeof payload?.couponPercent !== "number" ||
        !monthly ||
        !yearly
      ) {
        setCouponError(payload?.error ?? "That coupon code isn't valid.");
        return;
      }

      setAppliedCoupon({
        code,
        couponPercent: payload.couponPercent,
        pricing: { monthly, yearly },
      });
      setCouponInput("");
    } catch {
      setCouponError("Could not check the coupon. Please try again.");
    } finally {
      setCouponBusy(false);
    }
  };

  const removeCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput("");
    setCouponError(null);
  };

  const verifyPayment = async (
    response: RazorpayCheckoutResponse,
    chosen: BillingInterval,
  ) => {
    setPhase("verifying");
    try {
      const verifyResponse = await fetch("/api/billing/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          orderId: response.razorpay_order_id,
          paymentId: response.razorpay_payment_id,
          signature: response.razorpay_signature,
          interval: chosen,
        }),
      });
      const payload = (await verifyResponse.json().catch(() => null)) as
        | { status?: BillingStatus; error?: string }
        | null;
      if (!verifyResponse.ok || !payload?.status) {
        throw new Error(
          payload?.error ??
            "Payment verification failed. If money was deducted, contact support with your payment id.",
        );
      }
      useBillingStore.getState().setStatus(payload.status);
      pushToast(
        "Pro activated — unlimited design exports are now available",
        "success",
      );
      close();
    } catch (error) {
      pushToast(
        error instanceof Error
          ? error.message
          : "Payment verification failed. Please contact support.",
        "error",
      );
      setPhase("idle");
      void useBillingStore.getState().refresh();
    }
  };

  const startCheckout = async () => {
    if (busy || isPro || !paymentsConfigured) return;
    setPhase("opening");
    const chosen = interval;
    const chosenUnit = chosen === "yearly" ? "/year" : "/month";
    try {
      const orderResponse = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          interval: chosen,
          ...(appliedCoupon ? { couponCode: appliedCoupon.code } : {}),
        }),
      });
      const order = (await orderResponse.json().catch(() => null)) as
        | {
            orderId?: string;
            amount?: number;
            currency?: string;
            keyId?: string;
            name?: string;
            email?: string;
            couponPercent?: number | null;
            error?: string;
            code?: string;
          }
        | null;
      if (
        !orderResponse.ok ||
        !order?.orderId ||
        !order.keyId ||
        typeof order.amount !== "number"
      ) {
        if (
          order?.code === "invalid_coupon" ||
          order?.code === "coupon_limit_reached" ||
          order?.code === "coupon_already_redeemed" ||
          order?.code === "coupon_unavailable"
        ) {
          setAppliedCoupon(null);
          setCouponError(
            order.error ?? "That coupon code could not be applied.",
          );
        }
        throw new Error(order?.error ?? "Checkout could not be started.");
      }

      const couponPercent =
        typeof order.couponPercent === "number" && order.couponPercent > 0
          ? order.couponPercent
          : null;
      const orderId = order.orderId;
      const releaseCouponReservation = () => {
        if (!couponPercent) return;
        void fetch("/api/billing/coupon/release", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ orderId }),
        }).catch(() => {});
      };

      const loaded = await loadRazorpayCheckout();
      if (!loaded || !window.Razorpay) {
        releaseCouponReservation();
        throw new Error(
          "The payment checkout could not be loaded. Check your connection and try again.",
        );
      }

      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency ?? "INR",
        name: "VectorPilot Pro",
        description: `Pro ${chosen} · ${formatInr(order.amount / 100)}${chosenUnit}${
          couponPercent ? ` (${couponPercent}% off)` : ""
        }`,
        order_id: orderId,
        prefill: {
          name: order.name ?? "",
          email: order.email ?? "",
        },
        notes: { interval: chosen },
        theme: { color: "#FF6B57" },
        handler: (response) => {
          void verifyPayment(response, chosen);
        },
        modal: {
          ondismiss: () => {
            releaseCouponReservation();
            setPhase((current) => (current === "opening" ? "idle" : current));
          },
        },
      });
      checkout.on("payment.failed", () => {
        releaseCouponReservation();
        setPhase("idle");
        pushToast(
          "Payment failed. No charge was made — you can try again.",
          "error",
        );
      });
      checkout.open();
      setPhase("idle");
    } catch (error) {
      setPhase("idle");
      pushToast(
        error instanceof Error ? error.message : "Checkout could not be started.",
        "error",
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onPointerDown={() => {
        if (!busy) close();
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="upgrade-title"
        onPointerDown={(event) => event.stopPropagation()}
        className="flex max-h-[min(760px,calc(100dvh-2rem))] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#14161c] shadow-2xl shadow-black/60"
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-white/5 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#ff6b57]/10 text-[#ff8f7f]">
              <Crown className="size-4" strokeWidth={1.75} />
            </div>
            <div>
              <h2
                id="upgrade-title"
                className="text-sm font-semibold text-zinc-100"
              >
                {isPro ? "VectorPilot Pro" : "Upgrade to VectorPilot Pro"}
              </h2>
              <p className="mt-0.5 text-[11px] text-zinc-500">
                Free accounts export 3 distinct designs each month. Pro removes
                the monthly limit.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            disabled={phase === "verifying"}
            aria-label="Close upgrade dialog"
            className="grid size-7 shrink-0 place-items-center rounded-lg text-zinc-500 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"
          >
            <X className="size-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {reason === "limit" && !isPro && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[#ff6b57]/25 bg-[#ff6b57]/10 px-3.5 py-3 text-xs leading-relaxed text-[#ffb4a8]">
              <Zap className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
              <p>{EXPORT_LIMIT_REACHED_MESSAGE}</p>
            </div>
          )}

          <PlanStatusCard status={status} />

          {isPro ? (
            <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.06] p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-emerald-200">
                <Check className="size-4" strokeWidth={2.2} />
                Unlimited exports are active
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                Your Pro plan runs until{" "}
                <span className="font-medium text-zinc-200">
                  {formatBillingDate(status?.expiresAt ?? null) || "your renewal date"}
                </span>
                . Every format, including bulk-code PDF exports, is unlimited.
              </p>
            </div>
          ) : (
            <>
              <section>
                <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                  Choose your plan
                </h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  <IntervalOption
                    interval="monthly"
                    price={BILLING_PRICING.monthly}
                    unit="/month"
                    caption="Billed monthly"
                    selected={interval === "monthly"}
                    quote={appliedCoupon?.pricing.monthly}
                    couponPercent={appliedCoupon?.couponPercent}
                    onSelect={() => setInterval("monthly")}
                  />
                  <IntervalOption
                    interval="yearly"
                    price={BILLING_PRICING.yearly}
                    unit="/year"
                    caption="Billed once a year"
                    badge="Save 37%"
                    selected={interval === "yearly"}
                    quote={appliedCoupon?.pricing.yearly}
                    couponPercent={appliedCoupon?.couponPercent}
                    onSelect={() => setInterval("yearly")}
                  />
                </div>
              </section>

              <div className="rounded-xl border border-white/5 bg-white/[0.02] p-4">
                {appliedCoupon ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-emerald-400/15 text-emerald-400">
                        <Check className="size-2.5" strokeWidth={2.5} />
                      </span>
                      <div>
                        <p className="text-xs font-medium text-zinc-100">
                          Coupon applied · {appliedCoupon.couponPercent}% off
                        </p>
                        <p className="mt-0.5 text-[10px] leading-relaxed text-zinc-500">
                          You pay{" "}
                          <span className="font-medium text-zinc-300">
                            {formatInr(payableAmount)}
                            {priceUnit}
                          </span>{" "}
                          instead of {formatInr(BILLING_PRICING[interval])}
                          {priceUnit} on the {interval} plan.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={removeCoupon}
                      disabled={busy}
                      className="inline-flex h-7 items-center rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[10px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      void applyCoupon();
                    }}
                  >
                    <label
                      htmlFor="upgrade-coupon"
                      className="text-[11px] font-medium text-zinc-300"
                    >
                      Coupon code
                    </label>
                    <div className="mt-1.5 flex gap-2">
                      <input
                        id="upgrade-coupon"
                        type="text"
                        value={couponInput}
                        onChange={(event) => {
                          setCouponInput(event.target.value);
                          if (couponError) setCouponError(null);
                        }}
                        disabled={busy}
                        maxLength={64}
                        autoComplete="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        placeholder="Enter code"
                        className="h-8 min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0d0f14] px-2.5 text-[11px] text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-[#ff6b57]/60 disabled:opacity-40"
                      />
                      <button
                        type="submit"
                        disabled={busy || !couponInput.trim()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] px-3 text-[11px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.1] hover:text-white disabled:pointer-events-none disabled:opacity-40"
                      >
                        {couponBusy && (
                          <Loader2
                            className="size-3.5 animate-spin"
                            strokeWidth={1.75}
                          />
                        )}
                        Apply
                      </button>
                    </div>
                    {couponError && (
                      <p
                        role="alert"
                        className="mt-1.5 text-[10px] text-red-400"
                      >
                        {couponError}
                      </p>
                    )}
                  </form>
                )}
              </div>

              <div className="rounded-xl border border-white/5 bg-white/[0.02] p-4">
                <div className="flex items-center gap-2">
                  <span className="grid size-6 place-items-center rounded-lg bg-[#ff6b57]/15 text-[#ff9a8c]">
                    <Sparkles className="size-3.5" strokeWidth={1.75} />
                  </span>
                  <h3 className="text-xs font-medium text-zinc-100">
                    Everything in Pro
                  </h3>
                </div>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {PRO_FEATURES.map((feature) => (
                    <li
                      key={feature}
                      className="flex items-start gap-2 text-xs text-zinc-300"
                    >
                      <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-emerald-400/15 text-emerald-400">
                        <Check className="size-2.5" strokeWidth={2.5} />
                      </span>
                      {feature}
                    </li>
                  ))}
                </ul>
              </div>

              {status && !paymentsConfigured && (
                <p className="rounded-xl border border-amber-400/20 bg-amber-400/[0.06] px-3.5 py-3 text-xs leading-relaxed text-amber-200">
                  {status.billingReady
                    ? "Online payments are not configured yet. Add your Razorpay keys on the server to enable checkout."
                    : "Billing is not enabled yet. Apply the billing migration to start upgrading accounts."}
                </p>
              )}
            </>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-white/5 px-5 py-4">
          <p className="text-[10px] text-zinc-500">
            {isPro
              ? "Thanks for supporting VectorPilot."
              : "Secure payment via Razorpay · INR · Manual renewal"}
          </p>
          <div className="flex items-center gap-2">
            {isPro ? (
              <button
                type="button"
                onClick={close}
                className="inline-flex h-8 items-center rounded-lg bg-gradient-to-b from-[#ff7d69] to-[#f25843] px-4 text-[11px] font-semibold text-white shadow-lg shadow-[#ff6b57]/20 transition-opacity hover:opacity-90"
              >
                Done
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={close}
                  disabled={phase === "verifying"}
                  className="inline-flex h-8 items-center rounded-lg border border-white/10 bg-white/[0.04] px-3 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
                >
                  Not now
                </button>
                <button
                  type="button"
                  onClick={() => void startCheckout()}
                  disabled={busy || !paymentsConfigured}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-b from-[#ff7d69] to-[#f25843] px-4 text-[11px] font-semibold text-white shadow-lg shadow-[#ff6b57]/20 transition-opacity hover:opacity-90 disabled:pointer-events-none disabled:opacity-40"
                >
                  {busy && (
                    <Loader2
                      className="size-3.5 animate-spin"
                      strokeWidth={1.75}
                    />
                  )}
                  {phase === "opening"
                    ? "Opening checkout…"
                    : phase === "verifying"
                      ? "Verifying payment…"
                      : `Upgrade — ${formatInr(payableAmount)}${priceUnit}`}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function PlanStatusCard({ status }: { status: BillingStatus | null }) {
  if (!status) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-white/5 bg-white/[0.02] px-3.5 py-3 text-xs text-zinc-400">
        <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} />
        Loading your plan details…
      </div>
    );
  }

  const isPro = status.plan === "pro";
  const limit = status.usage.limit ?? 3;
  const remaining = status.usage.remaining ?? 0;

  return (
    <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
              isPro
                ? "bg-gradient-to-r from-[#ff8a76] to-[#ef4b34] text-white"
                : "border border-white/10 bg-white/[0.04] text-zinc-300"
            }`}
          >
            {isPro && <Crown className="size-2.5" strokeWidth={2} />}
            {isPro ? "Pro" : "Free"} plan
          </span>
          {isPro && status.interval && (
            <span className="text-[11px] text-zinc-500">
              {status.interval === "yearly" ? "Yearly billing" : "Monthly billing"}
            </span>
          )}
        </div>
        {isPro ? (
          <span className="text-[11px] text-zinc-400">
            Renews / expires {formatBillingDate(status.expiresAt) || "—"}
          </span>
        ) : (
          <span className="text-[11px] text-zinc-400">
            {status.usage.used} of {limit} designs exported this month
          </span>
        )}
      </div>
      {isPro ? (
        <p className="mt-2 text-[11px] text-zinc-500">
          Unlimited exports · {status.usage.used} design
          {status.usage.used === 1 ? "" : "s"} exported this month
        </p>
      ) : (
        <div className="mt-2.5">
          <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#ff8a76] to-[#ef4b34]"
              style={{
                width: `${Math.min(100, Math.round((status.usage.used / limit) * 100))}%`,
              }}
            />
          </div>
          <p className="mt-1.5 text-[10px] text-zinc-500">
            {remaining > 0
              ? `${remaining} free design export${remaining === 1 ? "" : "s"} left this month. Exporting the same design again is free.`
              : "Monthly free limit reached. Already-exported designs can still be downloaded again."}
          </p>
        </div>
      )}
    </div>
  );
}

function IntervalOption({
  interval,
  price,
  unit,
  caption,
  badge,
  selected,
  quote,
  couponPercent,
  onSelect,
}: {
  interval: BillingInterval;
  price: number;
  unit: string;
  caption: string;
  badge?: string;
  selected: boolean;
  quote?: CouponPlanQuote;
  couponPercent?: number;
  onSelect: () => void;
}) {
  const payable = quote ? quote.amount / 100 : price;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`relative rounded-xl border p-3.5 text-left transition-colors ${
        selected
          ? "border-[#ff6b57]/60 bg-[#ff6b57]/10"
          : "border-white/8 bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium capitalize text-zinc-300">
          {interval}
        </span>
        {couponPercent ? (
          <span className="rounded-full bg-emerald-400/15 px-2 py-0.5 text-[9px] font-semibold text-emerald-300">
            {couponPercent}% off
          </span>
        ) : (
          badge && (
            <span className="rounded-full bg-emerald-400/15 px-2 py-0.5 text-[9px] font-semibold text-emerald-300">
              {badge}
            </span>
          )
        )}
      </div>
      <p className="mt-2 text-xl font-semibold tracking-tight text-white">
        {formatInr(payable)}
        <span className="ml-1 text-[11px] font-normal text-zinc-500">
          {unit}
        </span>
      </p>
      <p className="mt-1 text-[10px] text-zinc-500">
        {quote && (
          <span className="mr-1 text-zinc-400 line-through">
            {formatInr(quote.originalAmount / 100)}
          </span>
        )}
        {caption}
      </p>
    </button>
  );
}
