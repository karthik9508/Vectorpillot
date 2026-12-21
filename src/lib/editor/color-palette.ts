/**
 * One-click default colours shown wherever a colour is chosen.
 *
 * These are editor UI presets only; selected values are stored as ordinary
 * hex colours in the document, so they stay compatible with exports and
 * earlier files.
 */

export type DefaultColor = {
  name: string;
  hex: string;
};

/** Regular neutral, brand and spectrum colours for direct selection. */
export const DEFAULT_COLOR_PALETTE: readonly DefaultColor[] = [
  { name: "White", hex: "#ffffff" },
  { name: "Light gray", hex: "#f1f5f9" },
  { name: "Gray", hex: "#cbd5e1" },
  { name: "Slate", hex: "#64748b" },
  { name: "Charcoal", hex: "#334155" },
  { name: "Navy", hex: "#0f172a" },
  { name: "Black", hex: "#000000" },
  { name: "Cream", hex: "#fffbeb" },
  { name: "Brown", hex: "#92400e" },
  { name: "Coral", hex: "#ff6b57" },
  { name: "Red", hex: "#ef4444" },
  { name: "Orange", hex: "#f97316" },
  { name: "Amber", hex: "#f59e0b" },
  { name: "Yellow", hex: "#facc15" },
  { name: "Lime", hex: "#84cc16" },
  { name: "Green", hex: "#22c55e" },
  { name: "Teal", hex: "#14b8a6" },
  { name: "Cyan", hex: "#06b6d4" },
  { name: "Blue", hex: "#3b82f6" },
  { name: "Indigo", hex: "#6366f1" },
  { name: "Violet", hex: "#8b5cf6" },
  { name: "Pink", hex: "#ec4899" },
];

/** Expands #rgb/#rrggbb to lowercase #rrggbb, or null for non-hex values. */
export function normalizeSwatchHex(value: string): string | null {
  const trimmed = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-f]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
  }
  return null;
}
