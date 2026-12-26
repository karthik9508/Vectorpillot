/**
 * Server-only promotional coupons for Pro upgrades.
 *
 * Coupon codes are read from the private `BILLING_COUPONS` environment variable
 * (comma-separated `CODE:PERCENT` entries) so they never appear in source,
 * client bundles or public pages. Discounts are always computed and validated
 * on the server; Razorpay orders record the applied percentage in their notes so
 * verification and webhooks can re-check the discounted amount.
 */

import { createHash, timingSafeEqual } from "node:crypto";
import { priceInPaise, type BillingInterval } from "./plans";

const MAX_COUPONS = 50;
const MAX_FAILED_ATTEMPTS = 12;
const FAILED_ATTEMPT_WINDOW_MS = 10 * 60 * 1000;
const MAX_TRACKED_USERS = 2000;

const failedAttempts = new Map<
  string,
  { count: number; resetAt: number }
>();

export type CouponPriceQuote = {
  interval: BillingInterval;
  /** Plan price in paise before the coupon discount. */
  originalAmount: number;
  /** Discount in paise. */
  discountAmount: number;
  /** Final payable amount in paise. */
  amount: number;
  /** Applied percentage, or 0 when no coupon is used. */
  couponPercent: number;
  /** Stable SHA-256 identifier for the applied coupon, or null without one. */
  couponKey: string | null;
};

export type ResolvedCoupon = {
  key: string;
  percent: number;
};

function normalizeCouponCode(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim().toUpperCase();
  if (!trimmed || trimmed.length > 64) return "";
  return /^[A-Z0-9%_.+-]+$/.test(trimmed) ? trimmed : "";
}

function hashCode(code: string): Buffer {
  return createHash("sha256").update(code, "utf8").digest();
}

function loadCoupons(): { hash: Buffer; key: string; percent: number }[] {
  const raw = process.env.BILLING_COUPONS?.trim() ?? "";
  if (!raw) return [];

  const coupons: { hash: Buffer; key: string; percent: number }[] = [];
  for (const part of raw.split(/[,;\n]+/)) {
    const entry = part.trim();
    if (!entry) continue;
    const separator = entry.lastIndexOf(":");
    if (separator <= 0) continue;

    const code = normalizeCouponCode(entry.slice(0, separator));
    const percentText = entry.slice(separator + 1).trim();
    if (!code || !/^\d{1,2}$/.test(percentText)) continue;

    const percent = Number.parseInt(percentText, 10);
    if (!Number.isInteger(percent) || percent < 1 || percent > 99) continue;

    const hash = hashCode(code);
    coupons.push({ hash, key: hash.toString("hex"), percent });
    if (coupons.length >= MAX_COUPONS) break;
  }
  return coupons;
}

export function hasCouponInput(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  return true;
}

/** Resolves a valid coupon code to its config percentage and stable key. */
export function resolveCoupon(value: unknown): ResolvedCoupon | null {
  const code = normalizeCouponCode(value);
  if (!code) return null;

  const candidateHash = hashCode(code);
  let match: ResolvedCoupon | null = null;
  for (const coupon of loadCoupons()) {
    if (timingSafeEqual(coupon.hash, candidateHash) && match === null) {
      match = { key: coupon.key, percent: coupon.percent };
    }
  }
  return match;
}

export function quoteWithCouponPercent(
  interval: BillingInterval,
  couponPercent: number,
  couponKey: string | null = null,
): CouponPriceQuote {
  const originalAmount = priceInPaise(interval);
  const percent =
    Number.isInteger(couponPercent) && couponPercent > 0 && couponPercent < 100
      ? couponPercent
      : 0;
  const discountAmount =
    percent > 0 ? Math.round((originalAmount * percent) / 100) : 0;
  const amount = originalAmount - discountAmount;

  return {
    interval,
    originalAmount,
    discountAmount,
    amount: Math.max(1, amount),
    couponPercent: percent,
    couponKey: percent > 0 ? couponKey : null,
  };
}

/**
 * Resolves the coupon (if one was supplied) and returns the final price quote.
 * Returns null when a coupon code was supplied but is not valid.
 */
export function quoteProOrder(
  interval: BillingInterval,
  rawCoupon: unknown,
): CouponPriceQuote | null {
  if (!hasCouponInput(rawCoupon)) {
    return quoteWithCouponPercent(interval, 0, null);
  }
  const resolved = resolveCoupon(rawCoupon);
  if (!resolved) return null;
  return quoteWithCouponPercent(interval, resolved.percent, resolved.key);
}

/** Parses the `coupon_percent` note stored on a Razorpay order. */
export function parseStoredCouponPercent(rawCouponPercent: unknown): number | null {
  if (
    rawCouponPercent === undefined ||
    rawCouponPercent === null ||
    rawCouponPercent === ""
  ) {
    return 0;
  }

  let percent: number;
  if (typeof rawCouponPercent === "number") {
    percent = rawCouponPercent;
  } else if (
    typeof rawCouponPercent === "string" &&
    /^\d{1,2}$/.test(rawCouponPercent.trim())
  ) {
    percent = Number.parseInt(rawCouponPercent.trim(), 10);
  } else {
    return null;
  }

  if (!Number.isInteger(percent) || percent < 1 || percent > 99) return null;
  return percent;
}

/**
 * Recomputes the expected amount for a stored Razorpay order from its interval
 * and optional `coupon_percent` note. Returns null for malformed values.
 */
export function expectedOrderAmount(
  interval: BillingInterval,
  rawCouponPercent: unknown,
): number | null {
  const percent = parseStoredCouponPercent(rawCouponPercent);
  if (percent === null) return null;
  return quoteWithCouponPercent(interval, percent).amount;
}

export function isCouponAttemptBlocked(userId: string): boolean {
  const now = Date.now();
  const entry = failedAttempts.get(userId);
  if (!entry) return false;
  if (entry.resetAt <= now) {
    failedAttempts.delete(userId);
    return false;
  }
  return entry.count >= MAX_FAILED_ATTEMPTS;
}

export function recordFailedCouponAttempt(userId: string): void {
  const now = Date.now();
  if (failedAttempts.size >= MAX_TRACKED_USERS) {
    for (const [key, entry] of failedAttempts) {
      if (entry.resetAt <= now) failedAttempts.delete(key);
    }
    if (failedAttempts.size >= MAX_TRACKED_USERS) failedAttempts.clear();
  }

  const entry = failedAttempts.get(userId);
  if (!entry || entry.resetAt <= now) {
    failedAttempts.set(userId, {
      count: 1,
      resetAt: now + FAILED_ATTEMPT_WINDOW_MS,
    });
  } else {
    entry.count += 1;
  }
}

export function clearCouponAttempts(userId: string): void {
  failedAttempts.delete(userId);
}
