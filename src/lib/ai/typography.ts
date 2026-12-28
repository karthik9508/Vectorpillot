/**
 * Deterministic typography measurement and fitting for server/local layouts.
 *
 * The browser canvas uses real font metrics, while plans are also built on the
 * server where no canvas exists. These estimates are deliberately slightly
 * conservative (wider characters, extra line breaks) so layouts reserve enough
 * room for the real renderer and avoid overlapping or clipped text.
 */

import type { TextAlign, TextMode } from "@/lib/editor/types";

export type MeasureOptions = {
  fontSize: number;
  fontWeight?: number;
  fontFamily?: string;
  lineHeight?: number;
  letterSpacing?: number;
  uppercase?: boolean;
};

export type TextMeasurement = {
  lines: string[];
  lineCount: number;
  width: number;
  height: number;
  maxLineWidth: number;
  lineHeightPx: number;
};

export type FitTextOptions = Omit<MeasureOptions, "fontSize"> & {
  fontSize?: number;
  text: string;
  width: number;
  maxHeight: number;
  baseSize: number;
  minSize?: number;
  absoluteMinSize?: number;
  maxLines?: number;
};

function isCombiningMark(char: string): boolean {
  return /[\u0300-\u036f\u0b80-\u0b82\u0bbe-\u0bcd]/.test(char);
}

function fontWidthMultiplier(fontFamily: string): number {
  const lower = fontFamily.toLowerCase();
  if (/mono|courier|consolas|code/.test(lower)) return 1.08;
  if (
    /anton|bebas|oswald|bungee|cinzel|abril|alfa|righteous|russo|teko|orbitron|monoton|racing|audiowide|press-start/.test(
      lower,
    )
  ) {
    return 1.1;
  }
  if (/script|cursive|allura|great vibes|dancing|pacifico|lobster|caveat|kalam|satisfy/.test(lower)) {
    return 0.98;
  }
  if (/serif|georgia|playfair|merriweather|lora|garamond|caslon|cinzel|fraunces|newsreader|slab/.test(lower)) {
    return 1.03;
  }
  return 1;
}

/** Conservative width of one character in em units. */
export function estimatedCharWidth(
  char: string,
  options: Pick<MeasureOptions, "fontWeight" | "fontFamily" | "uppercase"> = {},
): number {
  if (!char || char === "\n" || char === "\r") return 0;
  if (isCombiningMark(char)) return 0;
  if (char === " ") return 0.3;
  if (char === "\t") return 1.2;

  const code = char.codePointAt(0) ?? 0;
  if (code >= 0x0b80 && code <= 0x0bff) return 0.64; // Tamil
  if (code >= 0x0900 && code <= 0x0dff) return 0.62; // Indic scripts
  if (code >= 0x2e80) return 0.95; // CJK and emoji

  let width = 0.55;
  if (/[ilI1!|.,:;'`]/.test(char)) width = 0.3;
  else if (/[mwMW@#%&]/.test(char)) width = 0.86;
  else if (/[A-Z]/.test(char)) width = 0.68;
  else if (/[0-9]/.test(char)) width = 0.58;
  else if (/[a-z]/.test(char)) width = 0.53;
  else if (/[()[\]{}<>/\\-]/.test(char)) width = 0.38;
  else if (char === char.toUpperCase() && char !== char.toLowerCase()) width = 0.66;
  else width = 0.56;

  const weight = options.fontWeight ?? 400;
  const weightMultiplier = 1 + Math.max(0, Math.min(400, weight - 400)) * 0.00014;
  const upperMultiplier = options.uppercase ? 1.06 : 1;
  const familyMultiplier = fontWidthMultiplier(options.fontFamily ?? "");
  return width * weightMultiplier * upperMultiplier * familyMultiplier;
}

export function measureLineWidth(
  line: string,
  options: Pick<MeasureOptions, "fontSize"> & Partial<MeasureOptions>,
): number {
  let em = 0;
  for (const char of line) em += estimatedCharWidth(char, options);
  return em * options.fontSize;
}

function breakLongWord(
  word: string,
  maxWidth: number,
  options: MeasureOptions,
): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const char of word) {
    const candidate = current + char;
    if (
      current &&
      measureLineWidth(candidate, options) > maxWidth
    ) {
      chunks.push(current);
      current = char;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function wrapMeasuredText(
  text: string,
  width: number,
  options: MeasureOptions,
): string[] {
  const limit = Math.max(options.fontSize, width);
  const paragraphs = text.replace(/\r\n?/g, "\n").split("\n");
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    if (!paragraph.trim()) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureLineWidth(candidate, options) <= limit) {
        current = candidate;
        continue;
      }
      if (current) {
        lines.push(current);
        current = "";
      }
      if (measureLineWidth(word, options) > limit) {
        const pieces = breakLongWord(word, limit, options);
        lines.push(...pieces.slice(0, -1));
        current = pieces[pieces.length - 1] ?? "";
      } else {
        current = word;
      }
    }
    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : [""];
}

export function measureTextBlock(
  text: string,
  width: number,
  options: MeasureOptions,
): TextMeasurement {
  const normalized = options.uppercase ? text.toLocaleUpperCase() : text;
  const lines = wrapMeasuredText(normalized, width, options);
  const lineHeightPx = options.fontSize * (options.lineHeight ?? 1.25);
  const maxLineWidth = lines.reduce(
    (widest, line) => Math.max(widest, measureLineWidth(line, options)),
    0,
  );
  return {
    lines,
    lineCount: lines.length,
    width: Math.min(width, Math.max(maxLineWidth, 1)),
    height: Math.max(1, lines.length) * lineHeightPx,
    maxLineWidth,
    lineHeightPx,
  };
}

/**
 * Shrinks a text block until it fits the given width/height/maxLines budget.
 * The result includes the chosen size and measured height so callers can stack
 * following blocks without overlap.
 */
export function fitTextBlock(input: FitTextOptions): TextMeasurement & {
  fontSize: number;
  fits: boolean;
} {
  const base = Math.max(8, Math.round(input.baseSize));
  const minSize = Math.max(8, Math.round(input.minSize ?? Math.min(20, base)));
  const absoluteMin = Math.max(8, Math.round(input.absoluteMinSize ?? 8));
  const options: MeasureOptions = {
    fontSize: base,
    fontWeight: input.fontWeight,
    fontFamily: input.fontFamily,
    lineHeight: input.lineHeight,
    letterSpacing: input.letterSpacing,
    uppercase: input.uppercase,
  };

  let size = base;
  let measurement = measureTextBlock(input.text, input.width, {
    ...options,
    fontSize: size,
  });
  let floor = minSize;
  for (;;) {
    const fitsHeight = measurement.height <= input.maxHeight + 0.5;
    const fitsLines =
      input.maxLines === undefined || measurement.lineCount <= input.maxLines;
    if (fitsHeight && (fitsLines || size <= floor)) {
      if (fitsHeight || size <= absoluteMin) {
        return { ...measurement, fontSize: size, fits: fitsHeight && fitsLines };
      }
    }
    if (size <= absoluteMin) {
      return {
        ...measurement,
        fontSize: size,
        fits: measurement.height <= input.maxHeight + 0.5 &&
          (input.maxLines === undefined || measurement.lineCount <= input.maxLines),
      };
    }
    // Drop faster while far above the target, then finer near the minimum.
    const overflow = measurement.height / Math.max(1, input.maxHeight);
    const step = overflow > 2 ? Math.max(2, Math.round(size * 0.12)) : 2;
    size = Math.max(absoluteMin, size - step);
    if (size < floor) floor = absoluteMin;
    measurement = measureTextBlock(input.text, input.width, {
      ...options,
      fontSize: size,
    });
  }
}

export type TextActionOptions = {
  name: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  fontFamily: string;
  fontWeight: number;
  fontStyle?: "normal" | "italic";
  fill: string;
  align?: TextAlign;
  lineHeight: number;
  mode?: TextMode;
  opacity?: number;
  text: string;
};

/** Creates a paragraph text action; all generated copy stays editable. */
export function makeTextAction(
  options: TextActionOptions,
): Extract<import("./types").AgentAction, { type: "create-text" }> {
  return {
    type: "create-text",
    text: options.text,
    x: Math.round(options.x * 100) / 100,
    y: Math.round(options.y * 100) / 100,
    width: Math.round(options.width * 100) / 100,
    mode: options.mode ?? "paragraph",
    fontSize: Math.max(8, Math.round(options.fontSize)),
    fontFamily: options.fontFamily,
    fontWeight: options.fontWeight,
    fontStyle: options.fontStyle ?? "normal",
    align: options.align ?? "left",
    lineHeight: options.lineHeight,
    fill: options.fill,
    ...(options.opacity !== undefined ? { opacity: options.opacity } : {}),
    name: options.name,
  };
}
