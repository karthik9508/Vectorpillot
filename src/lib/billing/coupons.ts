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

function loadCoupons(): { hash: Buffer; percent: number }[] {
  const raw = process.env.BILLING_COUPONS?.trim() ?? "";
  if (!raw) return [];

  const coupons: { hash: Buffer; percent: number }[] = [];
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

    coupons.push({ hash: hashCode(code), percent });
    if (coupons.length >= MAX_COUPONS) break;
  }
  return coupons;
}

export function hasCouponInput(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  return true;
}

/** Returns the configured discount percentage for a code, or null if invalid. */
export function resolveCouponPercent(value: unknown): number | null {
  const code = normalizeCouponCode(value);
  if (!code) return null;

  const candidateHash = hashCode(code);
  let match: number | null = null;
  for (const coupon of loadCoupons()) {
    if (timingSafeEqual(coupon.hash, candidateHash) && match === null) {
      match = coupon.percent;
    }
  }
  return match;
}

export function quoteWithCouponPercent(
  interval: BillingInterval,
  couponPercent: number,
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
    return quoteWithCouponPercent(interval, 0);
  }
  const percent = resolveCouponPercent(rawCoupon);
  if (percent === null) return null;
  return quoteWithCouponPercent(interval, percent);
}

/**
 * Recomputes the expected amount for a stored Razorpay order from its interval
 * and optional `coupon_percent` note. Returns null for malformed values.
 */
export function expectedOrderAmount(
  interval: BillingInterval,
  rawCouponPercent: unknown,
): number | null {
  if (
    rawCouponPercent === undefined ||
    rawCouponPercent === null ||
    rawCouponPercent === ""
  ) {
    return priceInPaise(interval);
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
