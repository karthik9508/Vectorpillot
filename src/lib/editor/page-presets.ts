/**
 * Page size presets and limits for the artboard.
 *
 * Dimensions are stored internally in pixels at 96 DPI.
 * Users can enter custom sizes in pixels, inches, centimeters or millimetres.
 * Presets are defined in their native units and converted to pixels on import.
 */

export type Unit = "px" | "in" | "cm" | "mm";

export const UNIT_OPTIONS: Unit[] = ["px", "mm", "cm", "in"];

export const UNIT_STORAGE_KEY = "vectorpilot:size-unit";

export const UNIT_CONVERSIONS: Record<Unit, number> = {
  px: 1,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
};

export function isUnit(value: unknown): value is Unit {
  return value === "px" || value === "mm" || value === "cm" || value === "in";
}

export type PagePreset = {
  id: string;
  label: string;
  detail: string;
  group: "Print" | "Screen & social";
  width: number; // pixels at 96 DPI
  height: number; // pixels at 96 DPI
  detailUnit: Unit;
};

export const MIN_PAGE_SIZE = 16;
export const MAX_PAGE_SIZE = 10000;

/** Page size presets and limits for the artboard. */
export const PAGE_PRESETS: PagePreset[] = [
  {
    id: "a4",
    label: "A4",
    detail: "210 × 297 mm",
    group: "Print",
    detailUnit: "mm",
    width: 794,
    height: 1123,
  },
  {
    id: "a3",
    label: "A3",
    detail: "297 × 420 mm",
    group: "Print",
    detailUnit: "mm",
    width: 1123,
    height: 1587,
  },
  {
    id: "letter",
    label: "US Letter",
    detail: "8.5 × 11 in",
    group: "Print",
    detailUnit: "in",
    width: 816,
    height: 1056,
  },
  {
    id: "legal",
    label: "US Legal",
    detail: "8.5 × 14 in",
    group: "Print",
    detailUnit: "in",
    width: 816,
    height: 1344,
  },
  {
    id: "poster",
    label: "Poster",
    detail: "Default artboard",
    group: "Print",
    detailUnit: "px",
    width: 1200,
    height: 800,
  },
  {
    id: "square",
    label: "Square",
    detail: "Instagram post",
    group: "Screen & social",
    detailUnit: "px",
    width: 1080,
    height: 1080,
  },
  {
    id: "story",
    label: "Story",
    detail: "Instagram, TikTok",
    group: "Screen & social",
    detailUnit: "px",
    width: 1080,
    height: 1920,
  },
  {
    id: "hd",
    label: "HD",
    detail: "1920 × 1080",
    group: "Screen & social",
    detailUnit: "px",
    width: 1920,
    height: 1080,
  },
  {
    id: "4k",
    label: "4K",
    detail: "3840 × 2160",
    group: "Screen & social",
    detailUnit: "px",
    width: 3840,
    height: 2160,
  },
];

/** Converts a value from the given unit to pixels at 96 DPI. */
export function toPixels(value: number, unit: Unit): number {
  return Math.round(value * UNIT_CONVERSIONS[unit]);
}

/**
 * Formats a pixel value as a plain number in the given unit, without a suffix.
 * Used for the width/height inputs where the unit is chosen separately.
 */
export function formatUnitValue(pixels: number, unit: Unit): string {
  const value = pixels / UNIT_CONVERSIONS[unit];
  if (unit === "px") return String(Math.round(value));

  const decimals = unit === "mm" ? 1 : 2;
  return Number.isInteger(value)
    ? String(value)
    : value.toFixed(decimals).replace(/\.?0+$/, "");
}

/** Converts a value typed in the given unit back to pixels at 96 DPI. */
export function fromUnitValue(value: number, unit: Unit): number {
  return value * UNIT_CONVERSIONS[unit];
}

/** Formats a pixel length with its unit suffix, e.g. `12.7 mm`. */
export function formatLength(pixels: number, unit: Unit): string {
  return `${formatUnitValue(pixels, unit)} ${unit}`;
}

/** Formats a width × height pair in the given unit, e.g. `1200 × 800 px`. */
export function formatSizeLabel(
  width: number,
  height: number,
  unit: Unit,
): string {
  return `${formatUnitValue(width, unit)} × ${formatUnitValue(height, unit)} ${unit}`;
}

/** Finds the preset that matches a size, ignoring portrait/landscape. */
export function findPagePreset(
  width: number,
  height: number,
): PagePreset | null {
  return (
    PAGE_PRESETS.find(
      (preset) =>
        (preset.width === width && preset.height === height) ||
        (preset.width === height && preset.height === width),
    ) ?? null
  );
}
