/**
 * Design system layer for the AI design pipeline.
 *
 * Turns an approved brief (category, format, style, palette, copy) into a
 * reusable, category-aware system: semantic colour roles, font pairings,
 * spacing scales, layout preferences and written design guidelines. Layouts
 * and quality checks both read from this single source of truth so generated
 * layers stay coordinated and editable.
 */

import { TEXT_FONT_OPTIONS } from "@/lib/editor/text";
import type { DesignKind, DesignStyle } from "./brief";
import {
  contrastRatio,
  ensureContrast,
  isDarkHex,
  labelColorOn,
  mixColors,
  readableInk,
  softSurface,
} from "./color-intelligence";

export type LayoutArchetype =
  | "centered"
  | "grid"
  | "asymmetrical"
  | "split"
  | "image-led"
  | "editorial"
  | "product-focused"
  | "multi-column"
  | "decorative-border";

export type PaletteSeed = { background: string; accent: string };

export type DesignPalette = {
  background: string;
  surface: string;
  panel: string;
  text: string;
  mutedText: string;
  accent: string;
  /** Accent adjusted for small text/borders over the page background. */
  accentInk: string;
  /** Readable label colour on an accent-filled button. */
  onAccent: string;
  accentSoft: string;
  highlight: string;
  border: string;
  dark: boolean;
  /** Whether a brand colour had to be adjusted to meet contrast. */
  adjustedForContrast: boolean;
};

export type TypographySystem = {
  headingFont: string;
  bodyFont: string;
  headingWeight: number;
  bodyWeight: number;
  displaySize: number;
  headingSize: number;
  subheadingSize: number;
  bodySize: number;
  captionSize: number;
  titleLineHeight: number;
  bodyLineHeight: number;
  /** Modular scale shown for reference/debugging: display → caption. */
  scale: number[];
};

export type SpacingSystem = {
  unit: number;
  xs: number;
  sm: number;
  md: number;
  lg: number;
  xl: number;
  margin: number;
  gap: number;
  radius: number;
  borderWidth: number;
};

export type DesignSystem = {
  kind: DesignKind;
  style: DesignStyle;
  palette: DesignPalette;
  typography: TypographySystem;
  spacing: SpacingSystem;
  decorationDensity: "low" | "medium" | "high";
  layoutOrder: LayoutArchetype[];
  guidance: string[];
  tamilFallback: boolean;
};

type StyleProfile = {
  fonts: { heading: string; body: string };
  weights: { heading: number; body: number };
  palette: PaletteSeed;
  marginRatio: number;
  titleScale: number;
  density: "low" | "medium" | "high";
  radiusFactor: number;
  decoration: string;
};

/** Style direction table — limited, tested font pairings and palettes. */
export const STYLE_PROFILES: Record<DesignStyle, StyleProfile> = {
  minimal: {
    fonts: { heading: "manrope", body: "sans" },
    weights: { heading: 700, body: 400 },
    palette: { background: "#f7f6f2", accent: "#1f2937" },
    marginRatio: 0.085,
    titleScale: 0.86,
    density: "low",
    radiusFactor: 8,
    decoration: "thin rules, a single soft panel and generous negative space",
  },
  modern: {
    fonts: { heading: "outfit", body: "dm-sans" },
    weights: { heading: 700, body: 400 },
    palette: { background: "#0f172a", accent: "#ff6b57" },
    marginRatio: 0.075,
    titleScale: 1,
    density: "medium",
    radiusFactor: 24,
    decoration: "soft gradient-like orbs, rounded cards and crisp accent bars",
  },
  bold: {
    fonts: { heading: "anton", body: "barlow" },
    weights: { heading: 700, body: 500 },
    palette: { background: "#111827", accent: "#facc15" },
    marginRatio: 0.065,
    titleScale: 1.12,
    density: "high",
    radiusFactor: 18,
    decoration: "oversized geometric fields, high-contrast blocks and angled shards",
  },
  elegant: {
    fonts: { heading: "cormorant-garamond", body: "mulish" },
    weights: { heading: 700, body: 400 },
    palette: { background: "#fffbeb", accent: "#9a6b2f" },
    marginRatio: 0.09,
    titleScale: 0.96,
    density: "medium",
    radiusFactor: 4,
    decoration: "fine frames, delicate sprigs, centred rules and airy spacing",
  },
  playful: {
    fonts: { heading: "righteous", body: "nunito" },
    weights: { heading: 700, body: 400 },
    palette: { background: "#fff7ed", accent: "#f43f5e" },
    marginRatio: 0.07,
    titleScale: 1.04,
    density: "high",
    radiusFactor: 32,
    decoration: "confetti dots, stars, rounded blobs and cheerful geometric shapes",
  },
  corporate: {
    fonts: { heading: "ibm-plex-sans", body: "source-sans-3" },
    weights: { heading: 700, body: 400 },
    palette: { background: "#f8fafc", accent: "#1d4ed8" },
    marginRatio: 0.08,
    titleScale: 0.9,
    density: "low",
    radiusFactor: 8,
    decoration: "structured grid lines, restrained accent blocks and clean cards",
  },
  luxury: {
    fonts: { heading: "cinzel", body: "cormorant-garamond" },
    weights: { heading: 700, body: 400 },
    palette: { background: "#0b0b0d", accent: "#d4af37" },
    marginRatio: 0.1,
    titleScale: 0.92,
    density: "medium",
    radiusFactor: 2,
    decoration: "double hairline frames, gold rules, corner flourishes and dark vignette panels",
  },
  vintage: {
    fonts: { heading: "abril-fatface", body: "bitter" },
    weights: { heading: 700, body: 400 },
    palette: { background: "#f3e7d3", accent: "#8b3a2b" },
    marginRatio: 0.085,
    titleScale: 0.98,
    density: "medium",
    radiusFactor: 6,
    decoration: "double rules, badge-like seals, textured dots and classic label panels",
  },
  festival: {
    fonts: { heading: "fraunces", body: "hind" },
    weights: { heading: 700, body: 400 },
    palette: { background: "#1a0f2e", accent: "#f59e0b" },
    marginRatio: 0.07,
    titleScale: 1.02,
    density: "high",
    radiusFactor: 20,
    decoration: "diyas/star motifs, marigold-inspired dots, arches and festive borders",
  },
  editorial: {
    fonts: { heading: "instrument-serif", body: "source-sans-3" },
    weights: { heading: 700, body: 400 },
    palette: { background: "#f5f2ea", accent: "#111827" },
    marginRatio: 0.07,
    titleScale: 1.05,
    density: "low",
    radiusFactor: 0,
    decoration: "masthead rules, column dividers, oversized numerals and asymmetric whitespace",
  },
};

type CategoryGuideline = {
  label: string;
  marginRatio?: number;
  titleScale?: number;
  density?: "low" | "medium" | "high";
  layouts: LayoutArchetype[];
  guidance: string[];
  defaultDetailPlaceholder: string;
  needsContact?: boolean;
};

/** Category-specific layout order, spacing and content rules. */
export const CATEGORY_GUIDELINES: Record<DesignKind, CategoryGuideline> = {
  poster: {
    label: "marketing poster",
    layouts: ["asymmetrical", "editorial", "split", "centered"],
    guidance: [
      "Lead with one dominant headline and a clear reading path.",
      "Keep the offer or call to action short and high contrast.",
    ],
    defaultDetailPlaceholder: "[Add key details]",
  },
  flyer: {
    label: "flyer",
    layouts: ["split", "editorial", "centered", "grid"],
    guidance: [
      "Group event facts together so they are easy to scan.",
      "Leave a strong margin and avoid crowding the edges.",
    ],
    defaultDetailPlaceholder: "[Add date, time and venue]",
  },
  social: {
    label: "social post",
    layouts: ["grid", "centered", "split", "asymmetrical"],
    guidance: [
      "Use a thumb-stopping focal point and keep copy concise.",
      "Keep the headline readable at small feed sizes and preserve safe margins.",
    ],
    defaultDetailPlaceholder: "[Add supporting details]",
  },
  story: {
    label: "story",
    layouts: ["centered", "image-led", "asymmetrical"],
    guidance: [
      "Keep key copy away from the top and bottom UI-safe zones.",
      "Use one focal message and a compact call to action.",
    ],
    defaultDetailPlaceholder: "[Add supporting details]",
  },
  banner: {
    label: "banner",
    marginRatio: 0.06,
    titleScale: 0.92,
    layouts: ["split", "editorial", "centered"],
    guidance: [
      "Keep the headline in the left/centre safe area for wide crops.",
      "Use a compact single-row structure with generous horizontal padding.",
    ],
    defaultDetailPlaceholder: "[Add supporting details]",
  },
  wedding: {
    label: "wedding invitation",
    layouts: ["decorative-border", "centered", "editorial"],
    guidance: [
      "Use a centred, formal hierarchy with a decorative frame.",
      "Keep names and date/venue lines intact; never invent missing event facts.",
    ],
    defaultDetailPlaceholder: "[Add date, time and venue]",
  },
  birthday: {
    label: "birthday invitation",
    layouts: ["decorative-border", "centered", "split"],
    guidance: [
      "Use playful motifs and a clear name/age hierarchy.",
      "Keep date, time and venue as separate editable details.",
    ],
    defaultDetailPlaceholder: "[Add date, time and venue]",
  },
  invitation: {
    label: "invitation",
    layouts: ["decorative-border", "centered", "editorial"],
    guidance: [
      "Use a centred composition with a fine frame or ornament.",
      "Keep date, time and venue truthful — use placeholders when absent.",
    ],
    defaultDetailPlaceholder: "[Add date, time and venue]",
  },
  event: {
    label: "event poster",
    layouts: ["editorial", "image-led", "asymmetrical", "split"],
    guidance: [
      "Make the event title dominant and group date/time/venue together.",
      "Use a strong visual motif; keep a clear CTA if a ticket/RSVP action is given.",
    ],
    defaultDetailPlaceholder: "[Add date, time and venue]",
  },
  product: {
    label: "product advertisement",
    layouts: ["product-focused", "split", "grid", "image-led"],
    guidance: [
      "Give the product a clear visual stage and keep claims factual.",
      "Show prices and offers only when supplied; keep the CTA prominent.",
    ],
    defaultDetailPlaceholder: "[Add product benefit or offer]",
  },
  label: {
    label: "product label",
    marginRatio: 0.085,
    layouts: ["centered", "decorative-border", "split"],
    guidance: [
      "Keep the brand/product name legible at small print sizes.",
      "Reserve space for weight/quantity/contact facts without inventing values.",
    ],
    defaultDetailPlaceholder: "[Add product details]",
  },
  packaging: {
    label: "packaging design",
    layouts: ["product-focused", "editorial", "centered", "split"],
    guidance: [
      "Create a clear front-of-pack hierarchy: brand, product, variant/benefit.",
      "Use a generous safe area for folds and die-cut tolerances.",
    ],
    defaultDetailPlaceholder: "[Add variant or pack details]",
  },
  business: {
    label: "business card",
    marginRatio: 0.075,
    titleScale: 0.9,
    layouts: ["split", "editorial", "centered"],
    guidance: [
      "Keep the name largest, role secondary and contact details compact.",
      "Use editable placeholders for missing email, phone or website details.",
    ],
    defaultDetailPlaceholder: "[Add role or company]",
    needsContact: true,
  },
  menu: {
    label: "restaurant menu",
    marginRatio: 0.075,
    layouts: ["multi-column", "editorial", "decorative-border"],
    guidance: [
      "Use aligned columns for item names and prices with generous line spacing.",
      "Never invent dish names or prices — use clearly editable placeholders.",
    ],
    defaultDetailPlaceholder: "[Add menu items]",
  },
  certificate: {
    label: "certificate",
    marginRatio: 0.08,
    layouts: ["decorative-border", "centered", "editorial"],
    guidance: [
      "Use a formal centred hierarchy with a frame and seal.",
      "Keep recipient, course/award and signatory facts exact; use placeholders when absent.",
    ],
    defaultDetailPlaceholder: "[Add course or award details]",
  },
  announcement: {
    label: "corporate announcement",
    layouts: ["grid", "editorial", "split", "centered"],
    guidance: [
      "Lead with the announcement headline and group supporting facts in a clean grid.",
      "Maintain a trustworthy, restrained colour hierarchy with accessible contrast.",
    ],
    defaultDetailPlaceholder: "[Add announcement details]",
  },
  card: {
    label: "greeting card",
    layouts: ["decorative-border", "centered", "split"],
    guidance: [
      "Keep the greeting warm and centred with a small decorative motif.",
      "Avoid adding personal names or dates that the user did not provide.",
    ],
    defaultDetailPlaceholder: "[Add a personal message]",
  },
  custom: {
    label: "custom design",
    layouts: ["centered", "editorial", "split", "grid"],
    guidance: [
      "Follow the user's requested content and style closely.",
      "Use a clear hierarchy and keep all generated elements editable.",
    ],
    defaultDetailPlaceholder: "[Add details]",
  },
};

const KIND_PALETTES: Partial<Record<DesignKind, PaletteSeed>> = {
  wedding: { background: "#fffaf0", accent: "#b76e79" },
  birthday: { background: "#fff7ed", accent: "#f43f5e" },
  invitation: { background: "#fffbeb", accent: "#b76e79" },
  event: { background: "#111827", accent: "#f59e0b" },
  product: { background: "#f8fafc", accent: "#ff6b57" },
  label: { background: "#ffffff", accent: "#0f766e" },
  packaging: { background: "#f5f0e6", accent: "#1f2937" },
  menu: { background: "#fffdf7", accent: "#7c2d12" },
  certificate: { background: "#fffdf5", accent: "#1e3a8a" },
  announcement: { background: "#f8fafc", accent: "#1d4ed8" },
  business: { background: "#ffffff", accent: "#ff6b57" },
};

const LUXURY_CATEGORY_PALETTES: Partial<Record<DesignKind, PaletteSeed>> = {
  wedding: { background: "#fff9ee", accent: "#b08d57" },
  invitation: { background: "#fff9ee", accent: "#b08d57" },
  certificate: { background: "#fff9ee", accent: "#b08d57" },
  menu: { background: "#120f0c", accent: "#d4af37" },
  business: { background: "#0b0b0d", accent: "#d4af37" },
};

/** Picks a coordinated starting palette for a category + style. */
export function suggestPalette(kind: DesignKind, style: DesignStyle): PaletteSeed {
  const stylePalette = STYLE_PROFILES[style].palette;
  if (style === "luxury") {
    return LUXURY_CATEGORY_PALETTES[kind] ?? stylePalette;
  }
  if (style === "festival" || style === "bold" || style === "editorial") {
    return stylePalette;
  }
  return KIND_PALETTES[kind] ?? stylePalette;
}

const FONT_BY_ID = new Map(
  TEXT_FONT_OPTIONS.map((option) => [option.id, option.stack]),
);

function fontStack(id: string): string {
  return (
    FONT_BY_ID.get(id) ??
    FONT_BY_ID.get("sans") ??
    TEXT_FONT_OPTIONS[0]?.stack ??
    "Inter, sans-serif"
  );
}

/** Resolves semantic colour roles and guarantees readable text contrast. */
export function createDesignPalette(seed: PaletteSeed): DesignPalette {
  const background = seed.background.toLowerCase();
  const accent = seed.accent.toLowerCase();
  const dark = isDarkHex(background);
  const surface = softSurface(background, accent, dark ? 0.12 : 0.07);
  const panel = dark
    ? mixColors(background, "#ffffff", 0.07)
    : mixColors(background, "#ffffff", 0.62);
  const preferredText = dark ? "#f8fafc" : "#0f172a";
  const text = ensureContrast(readableInk(background, preferredText, 7), background, 7);
  const mutedRaw = mixColors(text, background, dark ? 0.32 : 0.36);
  const mutedText = ensureContrast(mutedRaw, background, 4.5);
  const accentInk = ensureContrast(accent, background, 3);
  const onAccent = ensureContrast(labelColorOn(accent), accent, 4.5);
  const accentSoft = softSurface(background, accent, dark ? 0.2 : 0.13);
  const highlightRaw = mixColors(accent, dark ? "#ffffff" : "#000000", 0.3);
  const highlight = contrastRatio(highlightRaw, background) >= 1.8
    ? highlightRaw
    : mixColors(accent, background, 0.35);
  const border = mixColors(accent, background, dark ? 0.55 : 0.6);

  return {
    background,
    surface,
    panel,
    text,
    mutedText,
    accent,
    accentInk,
    onAccent,
    accentSoft,
    highlight,
    border,
    dark,
    adjustedForContrast: accentInk !== accent || text !== preferredText,
  };
}

export function getCategoryGuideline(kind: DesignKind): CategoryGuideline {
  return CATEGORY_GUIDELINES[kind] ?? CATEGORY_GUIDELINES.custom;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Builds the complete, cached design system for one generated concept. */
export function createDesignSystem(input: {
  kind: DesignKind;
  style: DesignStyle;
  width: number;
  height: number;
  background: string;
  accent: string;
  language?: "en" | "ta" | "mixed";
}): DesignSystem {
  const { kind, style, width, height } = input;
  const profile = STYLE_PROFILES[style];
  const guideline = getCategoryGuideline(kind);
  const tamilFallback = input.language === "ta" || input.language === "mixed";
  const minDim = Math.min(width, height);
  const palette = createDesignPalette({
    background: input.background,
    accent: input.accent,
  });

  // Tamil currently relies on the OS fallback because bundled WOFF files are
  // Latin-only. Use system-stack fonts so the fallback chain starts cleanly.
  const headingFont = tamilFallback
    ? fontStack("sans")
    : fontStack(profile.fonts.heading);
  const bodyFont = tamilFallback ? fontStack("sans") : fontStack(profile.fonts.body);

  const titleScale = (guideline.titleScale ?? 1) * profile.titleScale;
  const displayBase = clamp(Math.round(minDim * 0.1 * titleScale), 22, 176);
  const displaySize = Math.min(
    displayBase,
    Math.round(Math.min(width * 0.32, height * 0.3)),
  );
  const headingSize = clamp(Math.round(minDim * 0.055 * titleScale), 18, 92);
  const subheadingSize = clamp(Math.round(minDim * 0.029), 13, 42);
  const bodySize = clamp(Math.round(minDim * 0.023), 12, 32);
  const captionSize = clamp(Math.round(minDim * 0.0175), 10, 22);
  const marginRatio = Math.max(
    0.045,
    (guideline.marginRatio ?? profile.marginRatio),
  );
  const margin = Math.min(
    clamp(Math.round(minDim * marginRatio), 14, 150),
    Math.round(Math.min(width, height) * 0.18),
  );
  const unit = clamp(Math.round(minDim * 0.009), 4, 16);
  const radius = Math.round((profile.radiusFactor * minDim) / 1000);

  const spacing: SpacingSystem = {
    unit,
    xs: Math.max(3, Math.round(unit * 0.5)),
    sm: unit,
    md: Math.round(unit * 1.5),
    lg: Math.round(unit * 2.5),
    xl: Math.round(unit * 4),
    margin,
    gap: Math.round(unit * 1.6),
    radius,
    borderWidth: clamp(Math.round(minDim * 0.0025), 1, 4),
  };

  const typography: TypographySystem = {
    headingFont,
    bodyFont,
    headingWeight: profile.weights.heading,
    bodyWeight: profile.weights.body,
    displaySize,
    headingSize,
    subheadingSize,
    bodySize,
    captionSize,
    titleLineHeight: style === "editorial" || style === "elegant" || style === "luxury"
      ? 1.08
      : 1.04,
    bodyLineHeight: 1.42,
    scale: [
      displaySize,
      headingSize,
      subheadingSize,
      bodySize,
      captionSize,
    ],
  };

  return {
    kind,
    style,
    palette,
    typography,
    spacing,
    decorationDensity: guideline.density ?? profile.density,
    layoutOrder: guideline.layouts,
    guidance: [
      ...guideline.guidance,
      `Decoration direction: ${profile.decoration}.`,
      tamilFallback
        ? "Tamil copy uses the system fallback font; install a Tamil font in the Fonts dialog for consistent exports."
        : "Use the paired heading/body fonts and keep type sizes within the modular scale.",
    ],
    tamilFallback,
  };
}

/** Picks the layout archetype for a variation without repeating layouts. */
export function archetypeFor(
  system: DesignSystem,
  variation: number,
): LayoutArchetype {
  const order = system.layoutOrder.length > 0
    ? system.layoutOrder
    : (["centered", "editorial", "split"] as LayoutArchetype[]);
  return order[((variation % order.length) + order.length) % order.length];
}
