/**
 * Small deterministic parsing helpers shared by the local AI planner and its
 * composite design layouts. Everything here is synchronous and works in the
 * browser and on the server without any external service.
 */

import { COLOR_NAMES, normalizeHexColor } from "./actions";
import type { AgentAction } from "./types";

export type AgentDraft = {
  title: string;
  detail: string;
  action: AgentAction;
};

export type ColorMatch = {
  color: string;
  word: string;
  index: number;
  length: number;
};

const NAMED_COLORS = Object.keys(COLOR_NAMES).sort(
  (a, b) => b.length - a.length,
);

let namedColorPattern: RegExp | null = null;

function getNamedColorPattern(): RegExp {
  if (!namedColorPattern) {
    namedColorPattern = new RegExp(
      `\\b(?:${NAMED_COLORS.join("|")})\\b`,
      "gi",
    );
  }
  return namedColorPattern;
}

/** Lists every colour mentioned in text, in order of appearance. */
export function listColors(text: string): ColorMatch[] {
  const found: ColorMatch[] = [];

  const hexPattern = /#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi;
  let match: RegExpExecArray | null;
  while ((match = hexPattern.exec(text))) {
    const color = normalizeHexColor(match[0]);
    if (color) {
      found.push({
        color,
        word: match[0],
        index: match.index,
        length: match[0].length,
      });
    }
  }

  const namePattern = getNamedColorPattern();
  namePattern.lastIndex = 0;
  while ((match = namePattern.exec(text))) {
    const color = COLOR_NAMES[match[0].toLowerCase()];
    if (color) {
      found.push({
        color,
        word: match[0],
        index: match.index,
        length: match[0].length,
      });
    }
  }

  found.sort((a, b) => a.index - b.index);
  const result: ColorMatch[] = [];
  for (const item of found) {
    const previous = result[result.length - 1];
    if (previous && item.index < previous.index + previous.length) continue;
    result.push(item);
  }
  return result;
}

export function firstColor(text: string): ColorMatch | null {
  return listColors(text)[0] ?? null;
}

/**
 * Removes URLs, email addresses and quoted content before looking for style
 * words, so "vectorpilot.app" or a quoted headline doesn't become a paint colour.
 */
export function stripColorNoise(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, " ")
    .replace(/"[^"\n]*"/g, " ")
    .replace(/“[^”\n]*”/g, " ")
    .replace(/(?:^|\s)'[^'\n]{2,}'(?=$|[\s.,;:!?])/g, " ");
}

/** Finds a colour introduced by "in/on/against" as a style colour. */
export function colorAfterStylePreposition(text: string): ColorMatch | null {
  for (const match of listColors(text)) {
    const prefix = text.slice(0, match.index);
    if (/\b(?:in|on|against|over)\s+(?:a\s+|an\s+|the\s+)?$/i.test(prefix)) {
      return match;
    }
  }
  return null;
}

/** Finds a colour adjacent to a keyword such as "background" or "fill". */
export function colorNearKeyword(
  text: string,
  keyword: RegExp,
): ColorMatch | null {
  const match = keyword.exec(text);
  if (!match) return null;
  const position = match.index;
  const colors = listColors(text);
  if (colors.length === 0) return null;

  const after = colors.find(
    (color) => color.index >= position && color.index - position <= 42,
  );
  if (after) return after;

  const before = [...colors]
    .reverse()
    .find(
      (color) =>
        color.index < position && position - (color.index + color.length) <= 36,
    );
  return before ?? null;
}

/** Pulls the background colour out of phrases like "on a navy background". */
export function extractBackgroundColor(text: string): ColorMatch | null {
  return colorNearKeyword(text, /\b(?:background|backdrop)\b/i);
}

export function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Blends two #rrggbb colours; amount 0 returns a, 1 returns b. */
export function mixHex(a: string, b: string, amount: number): string {
  const first = normalizeHexColor(a) ?? "#000000";
  const second = normalizeHexColor(b) ?? "#ffffff";
  const weight = clamp(amount, 0, 1);
  const channel = (hex: string, offset: number) =>
    parseInt(hex.slice(offset, offset + 2), 16);

  const parts = [1, 3, 5].map((offset) => {
    const value = Math.round(
      channel(first, offset) * (1 - weight) +
        channel(second, offset) * weight,
    );
    return value.toString(16).padStart(2, "0");
  });
  return `#${parts.join("")}`;
}

/** Removes paired quotes/ellipses and normalizes whitespace. */
export function cleanPhrase(value: string): string {
  return value
    .replace(/^[\s,;:.!?—–-]+|[\s,;:.!?—–-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Extracts quoted strings from a prompt, preserving their order. */
export function extractQuoted(text: string): string[] {
  const results: { index: number; value: string }[] = [];
  const pattern =
    /"([^"\n]+)"|“([^”\n]+)”|(?:^|[\s(])'([^'\n]{2,})'(?=$|[\s.,;:!?)])/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const value = cleanPhrase(match[1] ?? match[2] ?? match[3] ?? "");
    if (value) results.push({ index: match.index, value });
  }
  return results.sort((a, b) => a.index - b.index).map((item) => item.value);
}

/** Capitalizes words without touching short joining words in the middle. */
export function titleCaseWords(value: string): string {
  const small = new Set([
    "a",
    "an",
    "and",
    "as",
    "at",
    "but",
    "by",
    "for",
    "in",
    "of",
    "on",
    "or",
    "the",
    "to",
    "with",
  ]);
  const words = value.split(/\s+/).filter(Boolean);
  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index > 0 && small.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

/**
 * Rough wrapped-text height in world units. The canvas measures text exactly;
 * this estimate is only used to stack layout blocks without overlapping.
 */
export function estimateTextHeight(
  text: string,
  width: number,
  fontSize: number,
  lineHeight: number,
  charFactor = 0.56,
): number {
  const perLine = Math.max(4, Math.floor(width / Math.max(1, fontSize * charFactor)));
  const lines = text.split(/\n/).reduce((total, line) => {
    const length = Math.max(1, line.length);
    return total + Math.ceil(length / perLine);
  }, 0);
  return Math.ceil(lines * fontSize * lineHeight);
}

/** Shrinks a display font size until the headline fits the available width. */
export function fitFontSize(
  text: string,
  width: number,
  baseSize: number,
  maxHeight: number,
  lineHeight: number,
  minSize = 28,
): number {
  let size = Math.round(baseSize);
  while (
    size > minSize &&
    estimateTextHeight(text, width, size, lineHeight, 0.6) > maxHeight
  ) {
    size -= 4;
  }
  return Math.max(minSize, size);
}

/** Splits a prompt into commands at newlines, semicolons and command "and"s. */
export function splitClauses(prompt: string): string[] {
  const commandVerb =
    "(?:then\\s+)?(?:add|create|draw|insert|place|put|make|turn|set|change|move|shift|nudge|resize|scale|duplicate|copy|clone|replicate|delete|remove|clear|erase|align|center|centre|distribute|space|group|ungroup|select|pick|rename|retitle|name|bring|send|hide|show|fill|round|update|edit|write|zoom|pan|fit|trace|vectori[sz]e|cut|paste|deselect|unselect|switch|jump|go)";
  const nounPhrase =
    "(?:a|an|\\d+|some)\\s+(?:[a-z0-9-]+\\s+){0,2}(?:qr(?:\\s*code)?|barcode|rectangle|square|circle|ellipse|line|text|title|label|stars?|polygons?|hexagons?|pentagons?|octagons?|triangles?|paths?|images?)\\b";
  const pattern = new RegExp(
    `(?:\\r?\\n|;|,\\s*|\\s+then\\s+|\\s+and\\s+)(?=${commandVerb}\\b|${nounPhrase})`,
    "i",
  );
  return prompt
    .split(pattern)
    .map((clause) => clause.replace(/^[\s,;–—-]+|[\s,;.]+$/g, "").trim())
    .filter(Boolean);
}

/** Matches "1200x800", "1200 × 800", "1200 by 800". */
export function parseDimensions(
  text: string,
): { width: number; height: number } | null {
  const match = /\b(\d{2,5})\s*(?:x|×|by)\s*(\d{2,5})\b/i.exec(text);
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  return { width, height };
}

/** Matches an "at x, y" or "at x y" position in text. */
export function parsePosition(
  text: string,
): { x: number; y: number } | null {
  const match =
    /\b(?:at|position(?:ed)?|to)\s+(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\b/i.exec(
      text,
    );
  if (!match) return null;
  return { x: Number(match[1]), y: Number(match[2]) };
}

/** Returns a sensible high-contrast ink colour for a background. */
export function inkFor(background: string): string {
  const normalized = normalizeHexColor(background) ?? "#ffffff";
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance < 0.5 ? "#f8fafc" : "#0f172a";
}
