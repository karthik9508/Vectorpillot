/**
 * Action validation and colour helpers for the AI design agent.
 *
 * Model output and local plans both pass through these sanitizers before the
 * editor sees an action, so only known operations and bounded values can ever
 * reach the deterministic executor.
 */

import type { AlignMode, DistributeAxis } from "@/lib/editor/arrange";
import {
  isBarcodeFormat,
  isQrErrorCorrection,
  isQrModuleShape,
} from "@/lib/editor/codes";
import type { CanvasTheme } from "@/lib/editor/canvas-theme";
import {
  isUnit,
  MAX_PAGE_SIZE,
  MIN_PAGE_SIZE,
} from "@/lib/editor/page-presets";
import { TEXT_FONT_OPTIONS } from "@/lib/editor/text";
import type {
  FontSlant,
  PathNode,
  ShapeType,
  TextAlign,
  TextMode,
} from "@/lib/editor/types";
import {
  MAX_AGENT_TASKS,
  type AgentAction,
  type AgentPatch,
  type AgentPlan,
  type AgentPlanSource,
  type AgentTarget,
  type AgentTask,
} from "./types";

export const MAX_COORDINATE = 1_000_000;
export const MAX_TEXT_LENGTH = 2000;
export const MAX_DATA_LENGTH = 4000;
export const MAX_IMAGE_PROMPT_LENGTH = 1200;
export const MAX_AGENT_PATH_NODES = 1000;
export const MAX_BULK_DATA_LENGTH = 20_000;
export const MAX_BULK_TEMPLATE_LENGTH = 300;

const MAX_IMAGE_DATA_URL = 32 * 1024 * 1024;
const IMAGE_DATA_URL =
  /^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[a-z0-9+/=\s]+$/i;

/** Friendly named colours accepted in prompts and model output. */
export const COLOR_NAMES: Record<string, string> = {
  coral: "#ff6b57",
  red: "#ef4444",
  crimson: "#dc2626",
  orange: "#f97316",
  amber: "#f59e0b",
  yellow: "#eab308",
  lime: "#84cc16",
  green: "#22c55e",
  emerald: "#10b981",
  teal: "#14b8a6",
  cyan: "#06b6d4",
  sky: "#0ea5e9",
  blue: "#3b82f6",
  indigo: "#6366f1",
  violet: "#8b5cf6",
  purple: "#a855f7",
  fuchsia: "#d946ef",
  pink: "#ec4899",
  rose: "#f43f5e",
  white: "#ffffff",
  black: "#000000",
  gray: "#6b7280",
  grey: "#6b7280",
  slate: "#64748b",
  navy: "#1e3a8a",
  gold: "#d4af37",
  cream: "#fef3c7",
  mint: "#6ee7b7",
  charcoal: "#1f2937",
  ivory: "#fffbeb",
};

const SHAPE_TYPES: ShapeType[] = [
  "rect",
  "ellipse",
  "line",
  "path",
  "image",
  "text",
  "barcode",
  "qr",
];

const ALIGN_MODES: AlignMode[] = [
  "left",
  "hcenter",
  "right",
  "top",
  "vcenter",
  "bottom",
];

const TEXT_ALIGNS: TextAlign[] = ["left", "center", "right"];
const TEXT_MODES: TextMode[] = ["artistic", "paragraph"];
const FONT_SLANT: FontSlant[] = ["normal", "italic"];
const CANVAS_THEMES: CanvasTheme[] = ["dark", "grey", "light"];
const TRACE_MODES = ["color", "silhouette"] as const;
const TRACE_DETAILS = ["low", "medium", "high", "ultra"] as const;
const TRACE_SMOOTHINGS = ["sharp", "balanced", "smooth"] as const;
const BULK_KINDS = ["qr", "barcode"] as const;
const BULK_DELIMITERS = [",", "\t", ";"] as const;

export function normalizeHexColor(input: string): string | null {
  const trimmed = input.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(trimmed)) {
    const expanded = trimmed
      .split("")
      .map((char) => char + char)
      .join("");
    return `#${expanded.toLowerCase()}`;
  }
  if (/^[0-9a-f]{6}$/i.test(trimmed)) return `#${trimmed.toLowerCase()}`;
  return null;
}

/** Parses a hex or named colour into a normalized value. */
export function parseColor(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed === "transparent" || trimmed === "none") return "transparent";
  if (trimmed.startsWith("#")) return normalizeHexColor(trimmed);
  return COLOR_NAMES[trimmed] ?? null;
}

/** Finds the first hex or named colour in free-form text. */
export function findColorInText(
  text: string,
): { color: string; word: string } | null {
  const hex = /#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/i.exec(text);
  if (hex) {
    const color = normalizeHexColor(hex[0]);
    if (color) return { color, word: hex[0] };
  }

  let best: { index: number; color: string; word: string } | null = null;
  for (const [name, color] of Object.entries(COLOR_NAMES)) {
    const match = new RegExp(`\\b${name}\\b`, "i").exec(text);
    if (!match) continue;
    if (!best || match.index < best.index) {
      best = { index: match.index, color, word: name };
    }
  }
  return best ? { color: best.color, word: best.word } : null;
}

/** Rough relative luminance, used to pick readable text on a page colour. */
export function isDarkColor(hex: string): boolean {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return true;
  const r = parseInt(normalized.slice(1, 3), 16) / 255;
  const g = parseInt(normalized.slice(3, 5), 16) / 255;
  const b = parseInt(normalized.slice(5, 7), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance < 0.5;
}

export function normalizeFontFamily(value: string): string | null {
  const lower = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (!lower) return null;
  const aliases: Record<string, string> = {
    "sans-serif": "sans",
    "georgia": "serif",
    "times": "serif",
    "times new roman": "serif",
    "monospace": "mono",
    "code": "mono",
    "courier": "mono",
    "courier new": "mono",
  };
  const key = aliases[lower] ?? lower;
  const match = TEXT_FONT_OPTIONS.find(
    (option) =>
      option.id === key ||
      option.label.toLowerCase() === key ||
      (option.family !== null && option.family.toLowerCase() === key) ||
      option.stack === value.trim(),
  );
  return match ? match.stack : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function finiteNumber(
  value: unknown,
  min: number,
  max: number,
): number | undefined {
  let numeric: number;
  if (typeof value === "number") numeric = value;
  else if (
    typeof value === "string" &&
    /^-?\d+(?:\.\d+)?$/.test(value.trim())
  ) {
    numeric = Number(value);
  } else return undefined;

  if (!Number.isFinite(numeric)) return undefined;
  return clamp(numeric, min, max);
}

function trimmedString(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

function valueString(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  return value.slice(0, max);
}

function sanitizePathNodes(
  raw: unknown,
  minNodes = 2,
  maxNodes = MAX_AGENT_PATH_NODES,
): PathNode[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const nodes: PathNode[] = [];
  for (const item of raw.slice(0, maxNodes)) {
    const node = asRecord(item);
    if (!node) continue;
    const x = finiteNumber(node.x, -MAX_COORDINATE, MAX_COORDINATE);
    const y = finiteNumber(node.y, -MAX_COORDINATE, MAX_COORDINATE);
    if (x === undefined || y === undefined) continue;
    const clean: PathNode = { x, y };
    const inX = finiteNumber(node.inX, -MAX_COORDINATE, MAX_COORDINATE);
    const inY = finiteNumber(node.inY, -MAX_COORDINATE, MAX_COORDINATE);
    if (inX !== undefined && inY !== undefined) {
      clean.inX = inX;
      clean.inY = inY;
    }
    const outX = finiteNumber(node.outX, -MAX_COORDINATE, MAX_COORDINATE);
    const outY = finiteNumber(node.outY, -MAX_COORDINATE, MAX_COORDINATE);
    if (outX !== undefined && outY !== undefined) {
      clean.outX = outX;
      clean.outY = outY;
    }
    nodes.push(clean);
  }
  return nodes.length >= minNodes ? nodes : undefined;
}

function sanitizePathHoles(raw: unknown): PathNode[][] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const holes: PathNode[][] = [];
  let remaining = MAX_AGENT_PATH_NODES;
  for (const item of raw.slice(0, 24)) {
    if (remaining < 2) break;
    const loop = sanitizePathNodes(item, 2, remaining);
    if (!loop) continue;
    holes.push(loop);
    remaining -= loop.length;
  }
  return holes.length > 0 ? holes : undefined;
}

function sanitizeZoom(raw: unknown): number | undefined {
  const value = finiteNumber(raw, 0.05, 1600);
  if (value === undefined) return undefined;
  // Accept either a factor (1.5 = 150%) or a percentage (150 = 150%).
  const factor = value > 16 ? value / 100 : value;
  return clamp(factor, 0.05, 16);
}

function sanitizeTarget(raw: unknown): AgentTarget | undefined {
  const record = asRecord(raw);
  if (!record) return undefined;

  if (record.kind === "selection") return { kind: "selection" };
  if (record.kind === "last") return { kind: "last" };
  if (record.kind === "all") return { kind: "all" };
  if (record.kind === "created") return { kind: "created" };

  if (record.kind === "name") {
    const value = trimmedString(record.value, 120);
    return value ? { kind: "name", value } : undefined;
  }

  if (record.kind === "names") {
    if (!Array.isArray(record.values)) return undefined;
    const values = record.values
      .slice(0, 20)
      .map((value) => trimmedString(value, 120))
      .filter((value): value is string => Boolean(value));
    return values.length > 0 ? { kind: "names", values } : undefined;
  }

  if (record.kind === "type") {
    if (
      typeof record.value === "string" &&
      (SHAPE_TYPES as string[]).includes(record.value)
    ) {
      return { kind: "type", value: record.value as ShapeType };
    }
  }

  return undefined;
}

function sanitizePatch(raw: unknown): AgentPatch | null {
  const record = asRecord(raw);
  if (!record) return null;
  const patch: AgentPatch = {};

  const name = trimmedString(record.name, 120);
  if (name) patch.name = name;

  if (record.fill !== undefined) {
    const color = parseColor(record.fill);
    if (color) patch.fill = color;
  }
  if (record.stroke !== undefined) {
    const color = parseColor(record.stroke);
    if (color) patch.stroke = color;
  }
  if (record.background !== undefined) {
    const color = parseColor(record.background);
    if (color && color !== "transparent") patch.background = color;
  }

  const strokeWidth = finiteNumber(record.strokeWidth, 0, 1000);
  if (strokeWidth !== undefined) patch.strokeWidth = strokeWidth;

  const opacity = finiteNumber(record.opacity, 0, 1);
  if (opacity !== undefined) patch.opacity = opacity;

  if (typeof record.visible === "boolean") patch.visible = record.visible;

  const radius = finiteNumber(record.radius, 0, 10_000);
  if (radius !== undefined) patch.radius = radius;

  const x = finiteNumber(record.x, -MAX_COORDINATE, MAX_COORDINATE);
  if (x !== undefined) patch.x = x;
  const y = finiteNumber(record.y, -MAX_COORDINATE, MAX_COORDINATE);
  if (y !== undefined) patch.y = y;

  const width = finiteNumber(record.width, 1, 100_000);
  if (width !== undefined) patch.width = width;
  const height = finiteNumber(record.height, 1, 100_000);
  if (height !== undefined) patch.height = height;

  const x1 = finiteNumber(record.x1, -MAX_COORDINATE, MAX_COORDINATE);
  if (x1 !== undefined) patch.x1 = x1;
  const y1 = finiteNumber(record.y1, -MAX_COORDINATE, MAX_COORDINATE);
  if (y1 !== undefined) patch.y1 = y1;
  const x2 = finiteNumber(record.x2, -MAX_COORDINATE, MAX_COORDINATE);
  if (x2 !== undefined) patch.x2 = x2;
  const y2 = finiteNumber(record.y2, -MAX_COORDINATE, MAX_COORDINATE);
  if (y2 !== undefined) patch.y2 = y2;

  if (record.nodes !== undefined) {
    const nodes = sanitizePathNodes(record.nodes);
    if (nodes) patch.nodes = nodes;
  }
  if (record.holes !== undefined) {
    const holes = sanitizePathHoles(record.holes);
    if (holes) patch.holes = holes;
  }
  if (typeof record.closed === "boolean") patch.closed = record.closed;
  if (
    typeof record.mode === "string" &&
    (TEXT_MODES as string[]).includes(record.mode)
  ) {
    patch.mode = record.mode as TextMode;
  }

  const text = valueString(record.text, MAX_TEXT_LENGTH);
  if (text !== undefined) patch.text = text;

  const data = trimmedString(record.data, MAX_DATA_LENGTH);
  if (data !== undefined) patch.data = data;

  const fontSize = finiteNumber(record.fontSize, 4, 500);
  if (fontSize !== undefined) patch.fontSize = fontSize;

  if (typeof record.fontFamily === "string") {
    const fontFamily = normalizeFontFamily(record.fontFamily);
    if (fontFamily) patch.fontFamily = fontFamily;
  }

  if (record.fontWeight !== undefined) {
    if (typeof record.fontWeight === "string") {
      const lower = record.fontWeight.toLowerCase();
      if (lower === "bold") patch.fontWeight = 700;
      else if (lower === "normal") patch.fontWeight = 400;
    } else {
      const weight = finiteNumber(record.fontWeight, 100, 900);
      if (weight !== undefined) patch.fontWeight = Math.round(weight);
    }
  }

  if (
    typeof record.fontStyle === "string" &&
    (FONT_SLANT as string[]).includes(record.fontStyle)
  ) {
    patch.fontStyle = record.fontStyle as FontSlant;
  }

  if (
    typeof record.align === "string" &&
    (TEXT_ALIGNS as string[]).includes(record.align)
  ) {
    patch.align = record.align as TextAlign;
  }

  const lineHeight = finiteNumber(record.lineHeight, 0.5, 4);
  if (lineHeight !== undefined) patch.lineHeight = lineHeight;

  if (isBarcodeFormat(record.format)) patch.format = record.format;
  if (isQrErrorCorrection(record.errorCorrection)) {
    patch.errorCorrection = record.errorCorrection;
  }
  if (isQrModuleShape(record.moduleShape)) {
    patch.moduleShape = record.moduleShape;
  }
  if (typeof record.showText === "boolean") patch.showText = record.showText;

  const quietZone = finiteNumber(record.quietZone, 0, 64);
  if (quietZone !== undefined) patch.quietZone = Math.round(quietZone);

  return Object.keys(patch).length > 0 ? patch : null;
}

/** Validates and normalizes one action from local or model output. */
export function sanitizeAgentAction(raw: unknown): AgentAction | null {
  const record = asRecord(raw);
  if (!record || typeof record.type !== "string") return null;
  const type = record.type;

  if (type === "create-rect" || type === "create-ellipse") {
    const action: AgentAction =
      type === "create-rect"
        ? { type: "create-rect" }
        : { type: "create-ellipse" };

    const x = finiteNumber(record.x, -MAX_COORDINATE, MAX_COORDINATE);
    const y = finiteNumber(record.y, -MAX_COORDINATE, MAX_COORDINATE);
    const width = finiteNumber(record.width, 1, 100_000);
    const height = finiteNumber(record.height, 1, 100_000);
    const fill = parseColor(record.fill);
    const opacity = finiteNumber(record.opacity, 0, 1);
    const name = trimmedString(record.name, 120);

    if (x !== undefined) action.x = x;
    if (y !== undefined) action.y = y;
    if (width !== undefined) action.width = width;
    if (height !== undefined) action.height = height;
    if (fill && fill !== "transparent") action.fill = fill;
    if (opacity !== undefined) action.opacity = opacity;
    if (name) action.name = name;

    if (action.type === "create-rect") {
      const radius = finiteNumber(record.radius, 0, 10_000);
      if (radius !== undefined) action.radius = radius;
    }
    return action;
  }

  if (type === "create-line") {
    const action: AgentAction = { type: "create-line" };
    const x1 = finiteNumber(record.x1, -MAX_COORDINATE, MAX_COORDINATE);
    const y1 = finiteNumber(record.y1, -MAX_COORDINATE, MAX_COORDINATE);
    const x2 = finiteNumber(record.x2, -MAX_COORDINATE, MAX_COORDINATE);
    const y2 = finiteNumber(record.y2, -MAX_COORDINATE, MAX_COORDINATE);
    const stroke = parseColor(record.stroke);
    const strokeWidth = finiteNumber(record.strokeWidth, 0, 1000);
    const name = trimmedString(record.name, 120);
    if (x1 !== undefined) action.x1 = x1;
    if (y1 !== undefined) action.y1 = y1;
    if (x2 !== undefined) action.x2 = x2;
    if (y2 !== undefined) action.y2 = y2;
    if (stroke && stroke !== "transparent") action.stroke = stroke;
    if (strokeWidth !== undefined) action.strokeWidth = strokeWidth;
    if (name) action.name = name;
    return action;
  }

  if (type === "create-polygon" || type === "create-star") {
    const action: AgentAction =
      type === "create-polygon"
        ? { type: "create-polygon" }
        : { type: "create-star" };
    const x = finiteNumber(record.x, -MAX_COORDINATE, MAX_COORDINATE);
    const y = finiteNumber(record.y, -MAX_COORDINATE, MAX_COORDINATE);
    const width = finiteNumber(record.width, 1, 100_000);
    const height = finiteNumber(record.height, 1, 100_000);
    const fill = parseColor(record.fill);
    const stroke = parseColor(record.stroke);
    const strokeWidth = finiteNumber(record.strokeWidth, 0, 1000);
    const opacity = finiteNumber(record.opacity, 0, 1);
    const name = trimmedString(record.name, 120);

    if (x !== undefined) action.x = x;
    if (y !== undefined) action.y = y;
    if (width !== undefined) action.width = width;
    if (height !== undefined) action.height = height;
    if (fill && fill !== "transparent") action.fill = fill;
    if (stroke) action.stroke = stroke;
    if (strokeWidth !== undefined) action.strokeWidth = strokeWidth;
    if (opacity !== undefined) action.opacity = opacity;
    if (name) action.name = name;

    if (action.type === "create-polygon") {
      const sides = finiteNumber(record.sides, 3, 24);
      if (sides !== undefined) action.sides = Math.round(sides);
    } else {
      const points = finiteNumber(record.points, 3, 24);
      if (points !== undefined) action.points = Math.round(points);
      const innerRatio = finiteNumber(record.innerRatio, 0.1, 0.9);
      if (innerRatio !== undefined) action.innerRatio = innerRatio;
    }
    return action;
  }

  if (type === "create-path") {
    const nodes = sanitizePathNodes(record.nodes);
    if (!nodes) return null;
    const action: AgentAction = { type: "create-path", nodes };
    const closed = typeof record.closed === "boolean" ? record.closed : undefined;
    if (closed !== undefined) action.closed = closed;
    const fill = parseColor(record.fill);
    const stroke = parseColor(record.stroke);
    const strokeWidth = finiteNumber(record.strokeWidth, 0, 1000);
    const opacity = finiteNumber(record.opacity, 0, 1);
    const name = trimmedString(record.name, 120);
    if (fill && fill !== "transparent") action.fill = fill;
    if (stroke) action.stroke = stroke;
    if (strokeWidth !== undefined) action.strokeWidth = strokeWidth;
    if (opacity !== undefined) action.opacity = opacity;
    if (name) action.name = name;
    return action;
  }

  if (type === "create-text") {
    const text = trimmedString(record.text, MAX_TEXT_LENGTH);
    if (!text) return null;
    const action: AgentAction = { type: "create-text", text };
    const x = finiteNumber(record.x, -MAX_COORDINATE, MAX_COORDINATE);
    const y = finiteNumber(record.y, -MAX_COORDINATE, MAX_COORDINATE);
    const width = finiteNumber(record.width, 24, 100_000);
    if (
      typeof record.mode === "string" &&
      (TEXT_MODES as string[]).includes(record.mode)
    ) {
      action.mode = record.mode as TextMode;
    }
    const fontSize = finiteNumber(record.fontSize, 4, 500);
    const fontWeight = finiteNumber(record.fontWeight, 100, 900);
    const lineHeight = finiteNumber(record.lineHeight, 0.5, 4);
    const fill = parseColor(record.fill);
    const opacity = finiteNumber(record.opacity, 0, 1);
    const name = trimmedString(record.name, 120);

    if (x !== undefined) action.x = x;
    if (y !== undefined) action.y = y;
    if (width !== undefined) action.width = width;
    if (fontSize !== undefined) action.fontSize = fontSize;
    if (typeof record.fontFamily === "string") {
      const fontFamily = normalizeFontFamily(record.fontFamily);
      if (fontFamily) action.fontFamily = fontFamily;
    }
    if (fontWeight !== undefined) action.fontWeight = Math.round(fontWeight);
    if (
      typeof record.fontStyle === "string" &&
      (FONT_SLANT as string[]).includes(record.fontStyle)
    ) {
      action.fontStyle = record.fontStyle as FontSlant;
    }
    if (
      typeof record.align === "string" &&
      (TEXT_ALIGNS as string[]).includes(record.align)
    ) {
      action.align = record.align as TextAlign;
    }
    if (lineHeight !== undefined) action.lineHeight = lineHeight;
    if (fill && fill !== "transparent") action.fill = fill;
    if (opacity !== undefined) action.opacity = opacity;
    if (name) action.name = name;
    return action;
  }

  if (type === "create-qr") {
    const data = trimmedString(record.data, MAX_DATA_LENGTH);
    if (!data) return null;
    const action: AgentAction = { type: "create-qr", data };
    const x = finiteNumber(record.x, -MAX_COORDINATE, MAX_COORDINATE);
    const y = finiteNumber(record.y, -MAX_COORDINATE, MAX_COORDINATE);
    const size = finiteNumber(record.size, 64, 4000);
    const fill = parseColor(record.fill);
    const background = parseColor(record.background);
    const quietZone = finiteNumber(record.quietZone, 0, 64);
    const name = trimmedString(record.name, 120);
    if (x !== undefined) action.x = x;
    if (y !== undefined) action.y = y;
    if (size !== undefined) action.size = size;
    if (fill && fill !== "transparent") action.fill = fill;
    if (background && background !== "transparent") {
      action.background = background;
    }
    if (quietZone !== undefined) action.quietZone = Math.round(quietZone);
    if (isQrErrorCorrection(record.errorCorrection)) {
      action.errorCorrection = record.errorCorrection;
    }
    if (isQrModuleShape(record.moduleShape)) {
      action.moduleShape = record.moduleShape;
    }
    if (name) action.name = name;
    return action;
  }

  if (type === "create-barcode") {
    const data = trimmedString(record.data, MAX_DATA_LENGTH);
    if (!data) return null;
    const action: AgentAction = { type: "create-barcode", data };
    const x = finiteNumber(record.x, -MAX_COORDINATE, MAX_COORDINATE);
    const y = finiteNumber(record.y, -MAX_COORDINATE, MAX_COORDINATE);
    const width = finiteNumber(record.width, 80, 4000);
    const height = finiteNumber(record.height, 48, 4000);
    const fontSize = finiteNumber(record.fontSize, 6, 96);
    const fill = parseColor(record.fill);
    const background = parseColor(record.background);
    const quietZone = finiteNumber(record.quietZone, 0, 64);
    const name = trimmedString(record.name, 120);
    if (x !== undefined) action.x = x;
    if (y !== undefined) action.y = y;
    if (width !== undefined) action.width = width;
    if (height !== undefined) action.height = height;
    if (isBarcodeFormat(record.format)) action.format = record.format;
    if (typeof record.showText === "boolean") action.showText = record.showText;
    if (fontSize !== undefined) action.fontSize = fontSize;
    if (fill && fill !== "transparent") action.fill = fill;
    if (background && background !== "transparent") {
      action.background = background;
    }
    if (quietZone !== undefined) action.quietZone = Math.round(quietZone);
    if (name) action.name = name;
    return action;
  }

  if (type === "create-image") {
    const prompt = trimmedString(record.prompt, MAX_IMAGE_PROMPT_LENGTH);
    if (!prompt) return null;
    const action: AgentAction = { type: "create-image", prompt };
    const x = finiteNumber(record.x, -MAX_COORDINATE, MAX_COORDINATE);
    const y = finiteNumber(record.y, -MAX_COORDINATE, MAX_COORDINATE);
    const width = finiteNumber(record.width, 1, 100_000);
    const height = finiteNumber(record.height, 1, 100_000);
    const opacity = finiteNumber(record.opacity, 0, 1);
    const name = trimmedString(record.name, 120);
    if (x !== undefined) action.x = x;
    if (y !== undefined) action.y = y;
    if (width !== undefined) action.width = width;
    if (height !== undefined) action.height = height;
    if (opacity !== undefined) action.opacity = opacity;
    if (name) action.name = name;
    if (
      typeof record.src === "string" &&
      record.src.length > 0 &&
      record.src.length <= MAX_IMAGE_DATA_URL &&
      IMAGE_DATA_URL.test(record.src)
    ) {
      action.src = record.src;
    }
    return action;
  }

  if (type === "create-bulk-codes") {
    const kind =
      typeof record.kind === "string" &&
      (BULK_KINDS as readonly string[]).includes(record.kind)
        ? (record.kind as "qr" | "barcode")
        : null;
    if (!kind) return null;
    // Keep line breaks and CSV cells intact; only require visible content.
    if (typeof record.data !== "string" || !record.data.trim()) return null;
    const data = record.data.replace(/^\uFEFF/, "").slice(0, MAX_BULK_DATA_LENGTH);
    if (!data.trim()) return null;
    const action: AgentAction = { type: "create-bulk-codes", kind, data };
    const template = trimmedString(record.template, MAX_BULK_TEMPLATE_LENGTH);
    if (template) action.template = template;
    if (typeof record.hasHeader === "boolean") {
      action.hasHeader = record.hasHeader;
    }
    if (
      typeof record.delimiter === "string" &&
      (BULK_DELIMITERS as readonly string[]).includes(record.delimiter)
    ) {
      action.delimiter = record.delimiter as "," | "\t" | ";";
    }
    if (typeof record.autoGrid === "boolean") action.autoGrid = record.autoGrid;
    const columns = finiteNumber(record.columns, 1, 50);
    if (columns !== undefined) action.columns = Math.round(columns);
    const rows = finiteNumber(record.rows, 1, 50);
    if (rows !== undefined) action.rows = Math.round(rows);
    const margin = finiteNumber(record.margin, 0, 1000);
    if (margin !== undefined) action.margin = margin;
    const gapX = finiteNumber(record.gapX, 0, 1000);
    if (gapX !== undefined) action.gapX = gapX;
    const gapY = finiteNumber(record.gapY, 0, 1000);
    if (gapY !== undefined) action.gapY = gapY;
    const page = finiteNumber(record.page, 1, 100);
    if (page !== undefined) action.page = Math.round(page);
    const width = finiteNumber(
      record.width,
      kind === "qr" ? 64 : 80,
      4000,
    );
    if (width !== undefined) action.width = width;
    const height = finiteNumber(
      record.height,
      kind === "qr" ? 64 : 48,
      4000,
    );
    if (height !== undefined) action.height = height;
    const fill = parseColor(record.fill);
    if (fill && fill !== "transparent") action.fill = fill;
    const background = parseColor(record.background);
    if (background && background !== "transparent") {
      action.background = background;
    }
    const quietZone = finiteNumber(record.quietZone, 0, 64);
    if (quietZone !== undefined) action.quietZone = Math.round(quietZone);
    if (isBarcodeFormat(record.format)) action.format = record.format;
    if (typeof record.showText === "boolean") action.showText = record.showText;
    const fontSize = finiteNumber(record.fontSize, 6, 96);
    if (fontSize !== undefined) action.fontSize = fontSize;
    if (isQrErrorCorrection(record.errorCorrection)) {
      action.errorCorrection = record.errorCorrection;
    }
    if (isQrModuleShape(record.moduleShape)) {
      action.moduleShape = record.moduleShape;
    }
    return action;
  }

  if (type === "trace-image") {
    const action: AgentAction = { type: "trace-image" };
    const target = sanitizeTarget(record.target);
    if (target) action.target = target;
    if (
      typeof record.mode === "string" &&
      (TRACE_MODES as readonly string[]).includes(record.mode)
    ) {
      action.mode = record.mode as (typeof TRACE_MODES)[number];
    }
    const colors = finiteNumber(record.colors, 2, 24);
    if (colors !== undefined) action.colors = Math.round(colors);
    if (
      typeof record.detail === "string" &&
      (TRACE_DETAILS as readonly string[]).includes(record.detail)
    ) {
      action.detail = record.detail as (typeof TRACE_DETAILS)[number];
    }
    if (
      typeof record.smoothing === "string" &&
      (TRACE_SMOOTHINGS as readonly string[]).includes(record.smoothing)
    ) {
      action.smoothing = record.smoothing as (typeof TRACE_SMOOTHINGS)[number];
    }
    if (typeof record.removeBackground === "boolean") {
      action.removeBackground = record.removeBackground;
    }
    if (typeof record.hideOriginal === "boolean") {
      action.hideOriginal = record.hideOriginal;
    }
    return action;
  }

  if (type === "update-target") {
    const patch = sanitizePatch(record.patch);
    if (!patch) return null;
    const target = sanitizeTarget(record.target);
    return {
      type: "update-target",
      ...(target ? { target } : {}),
      patch,
    };
  }

  if (type === "delete-target") {
    const target = sanitizeTarget(record.target);
    return { type: "delete-target", ...(target ? { target } : {}) };
  }

  if (type === "duplicate-target") {
    const target = sanitizeTarget(record.target);
    const dx = finiteNumber(record.dx, -MAX_COORDINATE, MAX_COORDINATE);
    const dy = finiteNumber(record.dy, -MAX_COORDINATE, MAX_COORDINATE);
    const count = finiteNumber(record.count, 1, 20);
    return {
      type: "duplicate-target",
      ...(target ? { target } : {}),
      ...(dx !== undefined ? { dx } : {}),
      ...(dy !== undefined ? { dy } : {}),
      ...(count !== undefined ? { count: Math.round(count) } : {}),
    };
  }

  if (type === "move-target") {
    const target = sanitizeTarget(record.target);
    const dx = finiteNumber(record.dx, -MAX_COORDINATE, MAX_COORDINATE);
    const dy = finiteNumber(record.dy, -MAX_COORDINATE, MAX_COORDINATE);
    const x = finiteNumber(record.x, -MAX_COORDINATE, MAX_COORDINATE);
    const y = finiteNumber(record.y, -MAX_COORDINATE, MAX_COORDINATE);
    if (
      dx === undefined &&
      dy === undefined &&
      x === undefined &&
      y === undefined
    ) {
      return null;
    }
    return {
      type: "move-target",
      ...(target ? { target } : {}),
      ...(dx !== undefined ? { dx } : {}),
      ...(dy !== undefined ? { dy } : {}),
      ...(x !== undefined ? { x } : {}),
      ...(y !== undefined ? { y } : {}),
    };
  }

  if (type === "align") {
    if (
      typeof record.mode !== "string" ||
      !(ALIGN_MODES as string[]).includes(record.mode)
    ) {
      return null;
    }
    const target = sanitizeTarget(record.target);
    return {
      type: "align",
      mode: record.mode as AlignMode,
      ...(target ? { target } : {}),
      ...(record.toPage === true ? { toPage: true } : {}),
    };
  }

  if (type === "reorder-target") {
    if (
      record.position !== "front" &&
      record.position !== "back" &&
      record.position !== "forward" &&
      record.position !== "backward"
    ) {
      return null;
    }
    const target = sanitizeTarget(record.target);
    return {
      type: "reorder-target",
      position: record.position,
      ...(target ? { target } : {}),
    };
  }

  if (type === "distribute") {
    const axis = record.axis === "vertical" ? "vertical" : "horizontal";
    const target = sanitizeTarget(record.target);
    return {
      type: "distribute",
      axis: axis as DistributeAxis,
      ...(target ? { target } : {}),
    };
  }

  if (type === "group") {
    const target = sanitizeTarget(record.target);
    return { type: "group", ...(target ? { target } : {}) };
  }

  if (type === "ungroup") {
    const target = sanitizeTarget(record.target);
    return { type: "ungroup", ...(target ? { target } : {}) };
  }

  if (type === "select") {
    const target = sanitizeTarget(record.target);
    if (!target) return null;
    return { type: "select", target };
  }

  if (type === "rename-document") {
    const name = trimmedString(record.name, 120);
    return name ? { type: "rename-document", name } : null;
  }

  if (type === "rename-page") {
    const name = trimmedString(record.name, 80);
    if (!name) return null;
    const page = finiteNumber(record.page, 1, 100);
    return {
      type: "rename-page",
      name,
      ...(page !== undefined ? { page: Math.round(page) } : {}),
    };
  }

  if (type === "add-page") return { type: "add-page" };
  if (type === "duplicate-page") {
    const page = finiteNumber(record.page, 1, 100);
    return {
      type: "duplicate-page",
      ...(page !== undefined ? { page: Math.round(page) } : {}),
    };
  }
  if (type === "delete-page") {
    const page = finiteNumber(record.page, 1, 100);
    return {
      type: "delete-page",
      ...(page !== undefined ? { page: Math.round(page) } : {}),
    };
  }

  if (type === "move-page") {
    const direction =
      record.direction === "up" || record.direction === "earlier"
        ? "up"
        : record.direction === "down" || record.direction === "later"
          ? "down"
          : null;
    if (!direction) return null;
    const page = finiteNumber(record.page, 1, 100);
    const steps = finiteNumber(record.steps, 1, 99);
    return {
      type: "move-page",
      direction,
      ...(page !== undefined ? { page: Math.round(page) } : {}),
      ...(steps !== undefined ? { steps: Math.round(steps) } : {}),
    };
  }

  if (type === "viewport") {
    if (
      record.mode !== "fit" &&
      record.mode !== "actual" &&
      record.mode !== "zoom-in" &&
      record.mode !== "zoom-out" &&
      record.mode !== "zoom"
    ) {
      return null;
    }
    if (record.mode === "zoom") {
      const zoom = sanitizeZoom(record.zoom);
      if (zoom === undefined) return null;
      return { type: "viewport", mode: "zoom", zoom };
    }
    return { type: "viewport", mode: record.mode };
  }

  if (type === "pan-viewport") {
    const dx = finiteNumber(record.dx, -MAX_COORDINATE, MAX_COORDINATE);
    const dy = finiteNumber(record.dy, -MAX_COORDINATE, MAX_COORDINATE);
    if (dx === undefined && dy === undefined) return null;
    return {
      type: "pan-viewport",
      ...(dx !== undefined ? { dx } : {}),
      ...(dy !== undefined ? { dy } : {}),
    };
  }

  if (type === "select-all") return { type: "select-all" };
  if (type === "deselect") return { type: "deselect" };

  if (type === "copy-selection") {
    const target = sanitizeTarget(record.target);
    return {
      type: "copy-selection",
      ...(target ? { target } : {}),
    };
  }

  if (type === "cut-selection") {
    const target = sanitizeTarget(record.target);
    return {
      type: "cut-selection",
      ...(target ? { target } : {}),
    };
  }

  if (type === "paste-clipboard") return { type: "paste-clipboard" };

  if (type === "set-preferences") {
    const action: Extract<AgentAction, { type: "set-preferences" }> = {
      type: "set-preferences",
    };
    if (typeof record.snapping === "boolean") action.snapping = record.snapping;
    if (
      typeof record.theme === "string" &&
      (CANVAS_THEMES as string[]).includes(record.theme)
    ) {
      action.theme = record.theme as CanvasTheme;
    }
    if (isUnit(record.unit)) action.unit = record.unit;
    if (
      action.snapping === undefined &&
      action.theme === undefined &&
      action.unit === undefined
    ) {
      return null;
    }
    return action;
  }

  if (type === "select-page") {
    const page = finiteNumber(record.page, 1, 100);
    if (page === undefined) return null;
    return { type: "select-page", page: Math.round(page) };
  }

  if (type === "set-page") {
    const width = finiteNumber(record.width, MIN_PAGE_SIZE, MAX_PAGE_SIZE);
    const height = finiteNumber(record.height, MIN_PAGE_SIZE, MAX_PAGE_SIZE);
    const background = parseColor(record.background);
    if (
      width === undefined &&
      height === undefined &&
      (!background || background === "transparent")
    ) {
      return null;
    }
    return {
      type: "set-page",
      ...(width !== undefined ? { width: Math.round(width) } : {}),
      ...(height !== undefined ? { height: Math.round(height) } : {}),
      ...(background && background !== "transparent"
        ? { background }
        : {}),
    };
  }

  return null;
}

/** Turns untrusted/model plan JSON into a safe, bounded AgentPlan. */
export function sanitizeAgentPlan(
  raw: unknown,
  source: AgentPlanSource,
): AgentPlan {
  const record = asRecord(raw);
  if (!record) {
    return {
      summary: "The planner returned an empty response.",
      tasks: [],
      notes: ["Try rephrasing your request using the example prompts."],
      source,
    };
  }

  const rawTasks = Array.isArray(record.tasks)
    ? record.tasks.slice(0, MAX_AGENT_TASKS)
    : [];
  const tasks: AgentTask[] = [];

  for (const item of rawTasks) {
    const task = asRecord(item);
    if (!task) continue;
    const action = sanitizeAgentAction(task.action);
    if (!action) continue;

    const title =
      trimmedString(task.title, 100) ?? defaultTaskTitle(action);
    const detail = trimmedString(task.detail, 240) ?? "";
    tasks.push({
      id: `task-${tasks.length + 1}`,
      title,
      detail,
      action,
    });
  }

  const summary =
    trimmedString(record.summary, 240) ??
    (tasks.length > 0
      ? `${tasks.length} ${tasks.length === 1 ? "task" : "tasks"} planned`
      : "No tasks planned.");

  const notes = Array.isArray(record.notes)
    ? record.notes
        .map((note) => trimmedString(note, 240))
        .filter((note): note is string => Boolean(note))
        .slice(0, 5)
    : undefined;

  return {
    summary,
    tasks,
    ...(notes && notes.length > 0 ? { notes } : {}),
    source,
  };
}

function defaultTaskTitle(action: AgentAction): string {
  switch (action.type) {
    case "create-rect":
      return "Add rectangle";
    case "create-ellipse":
      return "Add ellipse";
    case "create-line":
      return "Add line";
    case "create-polygon":
      return "Add polygon";
    case "create-star":
      return "Add star";
    case "create-path":
      return "Add path";
    case "create-text":
      return "Add text layer";
    case "create-qr":
      return "Add QR code";
    case "create-barcode":
      return "Add barcode";
    case "create-image":
      return "Add AI image";
    case "create-bulk-codes":
      return "Add bulk codes";
    case "trace-image":
      return "Trace image";
    case "update-target":
      return "Update layers";
    case "delete-target":
      return "Delete layers";
    case "duplicate-target":
      return "Duplicate layers";
    case "move-target":
      return "Move layers";
    case "align":
      return "Align layers";
    case "distribute":
      return "Distribute layers";
    case "reorder-target":
      return "Reorder layers";
    case "group":
      return "Group layers";
    case "ungroup":
      return "Ungroup layers";
    case "select":
      return "Select layers";
    case "set-page":
      return "Update page";
    case "rename-document":
      return "Rename document";
    case "add-page":
      return "Add page";
    case "duplicate-page":
      return "Duplicate page";
    case "delete-page":
      return "Delete page";
    case "rename-page":
      return "Rename page";
    case "move-page":
      return "Move page";
    case "select-page":
      return "Switch page";
    case "viewport":
    case "pan-viewport":
      return "Viewport";
    case "select-all":
      return "Select all";
    case "deselect":
      return "Clear selection";
    case "copy-selection":
      return "Copy layers";
    case "cut-selection":
      return "Cut layers";
    case "paste-clipboard":
      return "Paste layers";
    case "set-preferences":
      return "Update workspace";
  }
}
