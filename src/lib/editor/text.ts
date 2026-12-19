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

import type { Bounds, TextShape } from "./types";

export type TextFontOption = {
  id: "sans" | "serif" | "mono";
  label: string;
  stack: string;
};

/** Font stacks offered in the inspector. */
export const TEXT_FONT_OPTIONS: TextFontOption[] = [
  {
    id: "sans",
    label: "Sans",
    stack:
      "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
  },
  {
    id: "serif",
    label: "Serif",
    stack: "Georgia, 'Times New Roman', Times, serif",
  },
  {
    id: "mono",
    label: "Mono",
    stack: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  },
];

export const DEFAULT_TEXT_FONT = TEXT_FONT_OPTIONS[0].stack;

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
