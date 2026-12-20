/**
 * User-approved design needs for the AI agent.
 *
 * The dialog infers a short brief from the prompt before any model call so the
 * person can confirm or edit the format, size, style, palette and copy. The
 * same shape is validated on the server and passed to the planner, which keeps
 * the approved needs authoritative over conflicting prompt details.
 */

import { MAX_PAGE_SIZE, MIN_PAGE_SIZE } from "@/lib/editor/page-presets";
import { normalizeHexColor } from "./actions";

export const DESIGN_KIND_OPTIONS = [
  { value: "poster", label: "Poster" },
  { value: "flyer", label: "Flyer" },
  { value: "social", label: "Social post" },
  { value: "story", label: "Story" },
  { value: "banner", label: "Banner" },
  { value: "invitation", label: "Invitation" },
  { value: "card", label: "Greeting card" },
  { value: "business", label: "Business card" },
] as const;

export type DesignKind = (typeof DESIGN_KIND_OPTIONS)[number]["value"];

export const DESIGN_STYLE_OPTIONS = [
  { value: "minimal", label: "Minimalist" },
  { value: "modern", label: "Modern" },
  { value: "bold", label: "Bold & vibrant" },
  { value: "elegant", label: "Elegant" },
  { value: "playful", label: "Playful" },
  { value: "corporate", label: "Corporate" },
  { value: "luxury", label: "Luxury" },
] as const;

export type DesignStyle = (typeof DESIGN_STYLE_OPTIONS)[number]["value"];

export const DESIGN_BRIEF_LIMITS = {
  title: 120,
  subtitle: 240,
  cta: 80,
} as const;

export type DesignBrief = {
  kind: DesignKind;
  width: number;
  height: number;
  style: DesignStyle;
  background: string;
  accent: string;
  title: string;
  subtitle: string;
  cta: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function isDesignKind(value: unknown): value is DesignKind {
  return DESIGN_KIND_OPTIONS.some((option) => option.value === value);
}

export function isDesignStyle(value: unknown): value is DesignStyle {
  return DESIGN_STYLE_OPTIONS.some((option) => option.value === value);
}

function cleanText(
  value: unknown,
  maxLength: number,
  required = false,
): string | null {
  if (typeof value !== "string") return required ? null : "";
  const cleaned = value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .trim()
    .slice(0, maxLength);
  if (required && !cleaned) return null;
  return cleaned;
}

function cleanSize(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const size = Math.round(value);
  if (size < MIN_PAGE_SIZE || size > MAX_PAGE_SIZE) return null;
  return size;
}

/** Re-validates an inferred or user-edited design brief. */
export function sanitizeDesignBrief(raw: unknown): DesignBrief | null {
  const record = asRecord(raw);
  if (!record) return null;
  if (!isDesignKind(record.kind) || !isDesignStyle(record.style)) return null;

  const width = cleanSize(record.width);
  const height = cleanSize(record.height);
  if (width === null || height === null) return null;

  const background =
    typeof record.background === "string"
      ? normalizeHexColor(record.background)
      : null;
  const accent =
    typeof record.accent === "string" ? normalizeHexColor(record.accent) : null;
  if (!background || !accent) return null;

  const title = cleanText(record.title, DESIGN_BRIEF_LIMITS.title, true);
  if (!title) return null;
  const subtitle = cleanText(record.subtitle, DESIGN_BRIEF_LIMITS.subtitle);
  const cta = cleanText(record.cta, DESIGN_BRIEF_LIMITS.cta);
  if (subtitle === null || cta === null) return null;

  return {
    kind: record.kind,
    width,
    height,
    style: record.style,
    background,
    accent,
    title,
    subtitle,
    cta,
  };
}
