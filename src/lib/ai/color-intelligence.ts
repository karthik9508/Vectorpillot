/**
 * Colour intelligence for generated designs.
 *
 * Semantic colour roles are checked with WCAG 2.1 contrast maths and adjusted
 * only when needed, so a user's brand colour stays recognisable while text and
 * labels remain readable.
 */

import { normalizeHexColor } from "./actions";

export type Rgb = { r: number; g: number; b: number };

export function hexToRgb(hex: string): Rgb {
  const normalized = normalizeHexColor(hex) ?? "#000000";
  return {
    r: parseInt(normalized.slice(1, 3), 16),
    g: parseInt(normalized.slice(3, 5), 16),
    b: parseInt(normalized.slice(5, 7), 16),
  };
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const clampChannel = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, "0");
  return `#${clampChannel(r)}${clampChannel(g)}${clampChannel(b)}`;
}

/** Blends two hex colours; amount 0 returns a, 1 returns b. */
export function mixColors(a: string, b: string, amount: number): string {
  const first = hexToRgb(a);
  const second = hexToRgb(b);
  const weight = Math.max(0, Math.min(1, amount));
  return rgbToHex({
    r: first.r * (1 - weight) + second.r * weight,
    g: first.g * (1 - weight) + second.g * weight,
    b: first.b * (1 - weight) + second.b * weight,
  });
}

function channelLuminance(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045
    ? value / 12.92
    : ((value + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return (
    0.2126 * channelLuminance(r) +
    0.7152 * channelLuminance(g) +
    0.0722 * channelLuminance(b)
  );
}

/** WCAG contrast ratio between two opaque hex colours (1–21). */
export function contrastRatio(a: string, b: string): number {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

export function isDarkHex(hex: string): boolean {
  return relativeLuminance(hex) < 0.42;
}

/** Minimum contrast for body copy vs large display text. */
export function minimumContrast(fontSize: number, fontWeight = 400): number {
  const large = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
  return large ? 3 : 4.5;
}

function colorDistance(a: string, b: string): number {
  const first = hexToRgb(a);
  const second = hexToRgb(b);
  return Math.sqrt(
    (first.r - second.r) ** 2 +
      (first.g - second.g) ** 2 +
      (first.b - second.b) ** 2,
  );
}

/**
 * Returns a readable variant of `foreground` on `background`. If the original
 * already passes, it is returned untouched; otherwise the closest passing mix
 * toward white or black is chosen so hue character is mostly preserved.
 */
export function ensureContrast(
  foreground: string,
  background: string,
  minimumRatio = 4.5,
): string {
  const fg = normalizeHexColor(foreground);
  const bg = normalizeHexColor(background);
  if (!fg || !bg) return foreground;
  if (contrastRatio(fg, bg) >= minimumRatio) return fg;

  let best: { color: string; distance: number; ratio: number } | null = null;
  for (const target of ["#ffffff", "#000000"]) {
    for (let step = 1; step <= 20; step += 1) {
      const candidate = mixColors(fg, target, step / 20);
      const ratio = contrastRatio(candidate, bg);
      if (ratio >= minimumRatio) {
        const distance = colorDistance(fg, candidate);
        if (!best || distance < best.distance) {
          best = { color: candidate, distance, ratio };
        }
        break;
      }
    }
  }

  if (best) return best.color;
  // Even pure white/black do not reach the target (rare for mid-grey pairs):
  // return whichever extreme contrasts more.
  const white = contrastRatio("#ffffff", bg);
  const black = contrastRatio("#000000", bg);
  return white >= black ? "#ffffff" : "#000000";
}

/** Picks the most readable ink colour on a background, preferring `preferred`. */
export function readableInk(
  background: string,
  preferred?: string,
  minimumRatio = 4.5,
): string {
  const bg = normalizeHexColor(background) ?? "#ffffff";
  const light = "#f8fafc";
  const dark = "#0f172a";
  const preferredHex = preferred ? normalizeHexColor(preferred) : null;
  if (preferredHex && contrastRatio(preferredHex, bg) >= minimumRatio) {
    return preferredHex;
  }
  const base =
    preferredHex ??
    (contrastRatio(light, bg) >= contrastRatio(dark, bg) ? light : dark);
  return ensureContrast(base, bg, minimumRatio);
}

/** High-contrast label colour for text sitting on an accent button. */
export function labelColorOn(fill: string): string {
  const bg = normalizeHexColor(fill) ?? "#000000";
  return contrastRatio("#ffffff", bg) >= contrastRatio("#0f172a", bg)
    ? "#ffffff"
    : "#0f172a";
}

/** Blends a colour toward the page background for subtle surfaces. */
export function softSurface(
  background: string,
  tint: string,
  amount = 0.1,
): string {
  const bg = normalizeHexColor(background) ?? "#ffffff";
  const accent = normalizeHexColor(tint) ?? "#ff6b57";
  return mixColors(bg, accent, amount);
}
