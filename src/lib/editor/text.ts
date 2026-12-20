/**
 * Text layout helpers shared by the canvas, SVG export and PDF export.
 *
 * Text layers store their text plus typography. Artistic text (Corel-style
 * point text) breaks lines only at newlines and measures its own width, while
 * paragraph text wraps at the stored box width; height is always derived from
 * the lines. Measurement uses the 2D canvas when available so the canvas
 * preview and exports line up; a deterministic character estimate keeps
 * server-side or test environments working.
 */

import { ADDITIONAL_FONTS, type FontVariantKey } from "./font-catalog";
import type { Bounds, TextShape } from "./types";

export type FontCategory = "sans" | "serif" | "mono" | "display" | "script";

export type BuiltInFontFile = {
  weight: number;
  style: "normal" | "italic";
  url: string;
  format: "woff";
};

export type TextFontOption = {
  id: string;
  label: string;
  stack: string;
  category: FontCategory;
  /** CSS family name used by the bundled @font-face rules, if any. */
  family: string | null;
  files: BuiltInFontFile[];
};

function fontFiles(
  slug: string,
  variants: Array<[weight: number, style: "normal" | "italic"]>,
): BuiltInFontFile[] {
  return variants.map(([weight, style]) => ({
    weight,
    style,
    url: `/fonts/${slug}-latin-${weight}-${style}.woff`,
    format: "woff",
  }));
}

const STANDARD_VARIANTS: Array<[number, "normal" | "italic"]> = [
  [400, "normal"],
  [500, "normal"],
  [600, "normal"],
  [700, "normal"],
  [400, "italic"],
  [700, "italic"],
];

const REGULAR_BOLD_VARIANTS: Array<[number, "normal" | "italic"]> = [
  [400, "normal"],
  [700, "normal"],
  [400, "italic"],
  [700, "italic"],
];

const NORMAL_VARIANTS: Array<[number, "normal" | "italic"]> = [
  [400, "normal"],
];

const CATALOG_VARIANTS: Record<
  FontVariantKey,
  [number, "normal" | "italic"]
> = {
  "400": [400, "normal"],
  "400i": [400, "italic"],
  "700": [700, "normal"],
  "700i": [700, "italic"],
};

function catalogFontStack(label: string, category: FontCategory): string {
  const family = /\s/.test(label) ? `'${label}'` : label;
  if (category === "serif") return `${family}, Georgia, serif`;
  if (category === "mono") return `${family}, ui-monospace, Consolas, monospace`;
  if (category === "script") return `${family}, 'Segoe Script', cursive`;
  return `${family}, Inter, ui-sans-serif, sans-serif`;
}

function additionalFontOption(
  entry: (typeof ADDITIONAL_FONTS)[number],
): TextFontOption {
  return {
    id: entry.slug,
    label: entry.label,
    stack: catalogFontStack(entry.label, entry.category),
    category: entry.category,
    family: entry.label,
    files: fontFiles(
      entry.slug,
      entry.variants.map((variant) => CATALOG_VARIANTS[variant]),
    ),
  };
}

/** Font stacks offered in the inspector. */
export const TEXT_FONT_OPTIONS: TextFontOption[] = [
  {
    id: "sans",
    label: "Sans",
    stack:
      "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
    category: "sans",
    family: "Inter",
    files: fontFiles("inter", STANDARD_VARIANTS),
  },
  {
    id: "serif",
    label: "Serif",
    stack: "Georgia, 'Times New Roman', Times, serif",
    category: "serif",
    family: null,
    files: [],
  },
  {
    id: "mono",
    label: "Mono",
    stack: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    category: "mono",
    family: null,
    files: [],
  },
  {
    id: "roboto",
    label: "Roboto",
    stack: "Roboto, Inter, ui-sans-serif, sans-serif",
    category: "sans",
    family: "Roboto",
    files: fontFiles("roboto", STANDARD_VARIANTS),
  },
  {
    id: "open-sans",
    label: "Open Sans",
    stack: "'Open Sans', Inter, ui-sans-serif, sans-serif",
    category: "sans",
    family: "Open Sans",
    files: fontFiles("open-sans", STANDARD_VARIANTS),
  },
  {
    id: "montserrat",
    label: "Montserrat",
    stack: "Montserrat, Inter, ui-sans-serif, sans-serif",
    category: "sans",
    family: "Montserrat",
    files: fontFiles("montserrat", STANDARD_VARIANTS),
  },
  {
    id: "poppins",
    label: "Poppins",
    stack: "Poppins, Inter, ui-sans-serif, sans-serif",
    category: "sans",
    family: "Poppins",
    files: fontFiles("poppins", STANDARD_VARIANTS),
  },
  {
    id: "lato",
    label: "Lato",
    stack: "Lato, Inter, ui-sans-serif, sans-serif",
    category: "sans",
    family: "Lato",
    files: fontFiles("lato", REGULAR_BOLD_VARIANTS),
  },
  {
    id: "oswald",
    label: "Oswald",
    stack: "Oswald, 'Arial Narrow', ui-sans-serif, sans-serif",
    category: "display",
    family: "Oswald",
    files: fontFiles("oswald", STANDARD_VARIANTS.slice(0, 4)),
  },
  {
    id: "bebas-neue",
    label: "Bebas Neue",
    stack: "'Bebas Neue', Oswald, 'Arial Narrow', sans-serif",
    category: "display",
    family: "Bebas Neue",
    files: fontFiles("bebas-neue", NORMAL_VARIANTS),
  },
  {
    id: "playfair-display",
    label: "Playfair Display",
    stack: "'Playfair Display', Georgia, serif",
    category: "serif",
    family: "Playfair Display",
    files: fontFiles("playfair-display", STANDARD_VARIANTS),
  },
  {
    id: "merriweather",
    label: "Merriweather",
    stack: "Merriweather, Georgia, serif",
    category: "serif",
    family: "Merriweather",
    files: fontFiles("merriweather", STANDARD_VARIANTS),
  },
  {
    id: "lora",
    label: "Lora",
    stack: "Lora, Georgia, serif",
    category: "serif",
    family: "Lora",
    files: fontFiles("lora", STANDARD_VARIANTS),
  },
  {
    id: "libre-baskerville",
    label: "Libre Baskerville",
    stack: "'Libre Baskerville', Georgia, serif",
    category: "serif",
    family: "Libre Baskerville",
    files: fontFiles("libre-baskerville", STANDARD_VARIANTS),
  },
  {
    id: "jetbrains-mono",
    label: "JetBrains Mono",
    stack: "'JetBrains Mono', ui-monospace, Consolas, monospace",
    category: "mono",
    family: "JetBrains Mono",
    files: fontFiles("jetbrains-mono", STANDARD_VARIANTS),
  },
  {
    id: "space-mono",
    label: "Space Mono",
    stack: "'Space Mono', ui-monospace, Consolas, monospace",
    category: "mono",
    family: "Space Mono",
    files: fontFiles("space-mono", REGULAR_BOLD_VARIANTS),
  },
  {
    id: "dancing-script",
    label: "Dancing Script",
    stack: "'Dancing Script', 'Segoe Script', cursive",
    category: "script",
    family: "Dancing Script",
    files: fontFiles("dancing-script", STANDARD_VARIANTS.slice(0, 4)),
  },
  {
    id: "pacifico",
    label: "Pacifico",
    stack: "Pacifico, 'Segoe Script', cursive",
    category: "script",
    family: "Pacifico",
    files: fontFiles("pacifico", NORMAL_VARIANTS),
  },
  {
    id: "lobster",
    label: "Lobster",
    stack: "Lobster, 'Segoe Script', cursive",
    category: "script",
    family: "Lobster",
    files: fontFiles("lobster", NORMAL_VARIANTS),
  },
  ...ADDITIONAL_FONTS.map(additionalFontOption),
];

export const BUNDLED_FONT_COUNT = TEXT_FONT_OPTIONS.filter(
  (option) => option.family !== null,
).length;

export const DEFAULT_TEXT_FONT = TEXT_FONT_OPTIONS[0].stack;

export const FONT_CATEGORY_LABELS: Record<FontCategory, string> = {
  sans: "Sans-serif",
  serif: "Serif",
  mono: "Monospace",
  display: "Display",
  script: "Script",
};

/** Finds the bundled font entry that matches a stored layer stack. */
export function findTextFontOption(
  stack: string,
): TextFontOption | undefined {
  return TEXT_FONT_OPTIONS.find((option) => option.stack === stack);
}

/** Picks the closest bundled weight/style file for a text layer. */
export function pickFontFile(
  option: TextFontOption,
  weight: number,
  style: "normal" | "italic",
): BuiltInFontFile | null {
  if (option.files.length === 0) return null;

  const matchingStyle = option.files.filter((file) => file.style === style);
  const candidates =
    matchingStyle.length > 0 ? matchingStyle : option.files.filter((file) => file.style === "normal");
  if (candidates.length === 0) return null;

  return candidates.reduce((best, file) => {
    const bestDistance = Math.abs(best.weight - weight);
    const fileDistance = Math.abs(file.weight - weight);
    if (fileDistance !== bestDistance) {
      return fileDistance < bestDistance ? file : best;
    }
    return file.weight <= weight && best.weight > weight ? file : best;
  });
}

export type TextLayout = {
  lines: string[];
  lineWidths: number[];
  lineHeightPx: number;
  width: number;
  height: number;
  /** Distance from the box top to the first baseline. */
  baselineOffset: number;
};

const MEASURE_CACHE_LIMIT = 4000;

let measureContext: CanvasRenderingContext2D | null | undefined;
const widthCache = new Map<string, number>();

/** Drops cached glyph widths after a font finishes loading or is installed. */
export function clearTextMeasureCache(): void {
  widthCache.clear();
}

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureContext !== undefined) return measureContext;

  measureContext =
    typeof document !== "undefined"
      ? document.createElement("canvas").getContext("2d")
      : null;
  return measureContext;
}

/** CSS font shorthand for a text layer (used for canvas measurement). */
export function fontCss(shape: TextShape): string {
  return `${shape.fontStyle} ${shape.fontWeight} ${shape.fontSize}px ${shape.fontFamily}`;
}

/**
 * Measures a string in the text layer's font. Falls back to a rough character
 * estimate when a canvas is unavailable (for example during static rendering).
 */
export function measureTextWidth(
  value: string,
  font: string,
  fontSize: number,
): number {
  if (!value) return 0;

  const context = getMeasureContext();
  if (!context) return value.length * fontSize * 0.55;

  const key = `${font}\u0000${value}`;
  const cached = widthCache.get(key);
  if (cached !== undefined) return cached;

  context.font = font;
  const width = context.measureText(value).width;

  if (widthCache.size >= MEASURE_CACHE_LIMIT) widthCache.clear();
  widthCache.set(key, width);
  return width;
}

/** Splits a word that is wider than the wrap width into character chunks. */
function breakLongWord(
  word: string,
  maxWidth: number,
  font: string,
  fontSize: number,
): string[] {
  const chunks: string[] = [];
  let current = "";

  for (const char of word) {
    const candidate = current + char;
    if (current && measureTextWidth(candidate, font, fontSize) > maxWidth) {
      chunks.push(current);
      current = char;
    } else {
      current = candidate;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

/** Wraps text at word boundaries, honouring explicit newlines. */
export function wrapText(
  text: string,
  maxWidth: number,
  font: string,
  fontSize: number,
): string[] {
  const paragraphs = text.replace(/\r\n?/g, "\n").split("\n");
  const lines: string[] = [];
  const limit = Math.max(maxWidth, fontSize);

  for (const paragraph of paragraphs) {
    if (paragraph === "") {
      lines.push("");
      continue;
    }

    let current = "";

    for (const word of paragraph.split(" ")) {
      const candidate = current ? `${current} ${word}` : word;

      if (measureTextWidth(candidate, font, fontSize) <= limit) {
        current = candidate;
        continue;
      }

      if (current) {
        lines.push(current);
        current = "";
      }

      if (measureTextWidth(word, font, fontSize) > limit) {
        const pieces = breakLongWord(word, limit, font, fontSize);
        lines.push(...pieces.slice(0, -1));
        current = pieces[pieces.length - 1] ?? "";
      } else {
        current = word;
      }
    }

    lines.push(current);
  }

  return lines;
}

/** Splits artistic text into explicit lines only (no soft wrapping). */
export function splitArtisticLines(text: string): string[] {
  return text.replace(/\r\n?/g, "\n").split("\n");
}

/** True when the layer is Corel-style artistic text that hugs its content. */
export function isArtisticText(shape: TextShape): boolean {
  return shape.mode === "artistic";
}

/**
 * Lays out a text layer into lines and derived metrics. Artistic text keeps
 * one line per newline and its width is the widest measured line; paragraph
 * text wraps at `shape.width`.
 */
export function layoutText(shape: TextShape): TextLayout {
  const font = fontCss(shape);
  const artistic = isArtisticText(shape);
  const lines = artistic
    ? splitArtisticLines(shape.text)
    : wrapText(shape.text, shape.width, font, shape.fontSize);
  const lineWidths = lines.map((line) =>
    measureTextWidth(line, font, shape.fontSize),
  );
  const width = artistic
    ? lineWidths.reduce((widest, value) => Math.max(widest, value), 1)
    : shape.width;
  // Extra breathing room above/below caps is already baked into line height.
  const lineHeightPx = shape.fontSize * shape.lineHeight;
  // Centre the glyphs in each line box so the textarea overlay matches.
  const baselineOffset =
    (lineHeightPx - shape.fontSize) / 2 + shape.fontSize * 0.8;

  return {
    lines,
    lineWidths,
    lineHeightPx,
    width,
    height: Math.max(1, lines.length) * lineHeightPx,
    baselineOffset,
  };
}

/** The box bounds of a text layer (height is derived from the content). */
export function textBounds(shape: TextShape): Bounds {
  const layout = layoutText(shape);

  return {
    x: shape.x,
    y: shape.y,
    width: layout.width,
    height: layout.height,
  };
}

/** World-space x for the start of a laid-out line, honouring alignment. */
export function textLineX(
  shape: TextShape,
  layout: TextLayout,
  index: number,
): number {
  const lineWidth = layout.lineWidths[index] ?? 0;

  if (shape.align === "center") {
    return shape.x + (layout.width - lineWidth) / 2;
  }
  if (shape.align === "right") {
    return shape.x + layout.width - lineWidth;
  }
  return shape.x;
}

/** World-space baseline y for a laid-out line. */
export function textLineY(
  shape: TextShape,
  layout: TextLayout,
  index: number,
): number {
  return shape.y + layout.baselineOffset + index * layout.lineHeightPx;
}
