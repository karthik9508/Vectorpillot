/**
 * Offline, deterministic prompt planner for VectorPilot's AI design agent.
 *
 * It turns natural-language requests into a reviewable plan of constrained
 * editor actions. Composite poster/card requests are handled by
 * `planner-design.ts`; explicit create/edit/arrange commands are parsed here.
 * The same plan shape is returned by the optional model provider route.
 */

import { PAGE_PRESETS } from "@/lib/editor/page-presets";
import { TEXT_FONT_OPTIONS } from "@/lib/editor/text";
import type {
  BarcodeFormat,
  QrErrorCorrection,
  QrModuleShape,
  ShapeType,
  TextAlign,
} from "@/lib/editor/types";
import { extractBackgroundColor, listColors, splitClauses } from "./planner-shared";
import {
  cleanPhrase,
  colorNearKeyword,
  extractQuoted,
  firstColor,
  parseDimensions,
  parsePosition,
  round,
  stripColorNoise,
  type AgentDraft,
  type ColorMatch,
} from "./planner-shared";
import { buildDesignPlan } from "./planner-design";
import type { DesignBrief } from "./brief";
import type {
  AgentAction,
  AgentContext,
  AgentPlan,
  AgentTask,
  AgentTarget,
} from "./types";
import { MAX_AGENT_TASKS, MAX_PROMPT_LENGTH } from "./types";

const SANS_FONT = TEXT_FONT_OPTIONS[0].stack;
const SERIF_FONT = TEXT_FONT_OPTIONS[1].stack;
const MONO_FONT = TEXT_FONT_OPTIONS[2].stack;

const DEFAULT_FILL = "#ff6b57";
const DEFAULT_TEXT_FILL = "#1f2430";
const DEFAULT_CODE_FILL = "#111827";

const SHAPE_NOUNS: { pattern: RegExp; type: ShapeType }[] = [
  { pattern: /\b(?:qr(?:\s*codes?)?s?|qrcodes?)\b/i, type: "qr" },
  { pattern: /\bbarcodes?\b/i, type: "barcode" },
  {
    pattern:
      /\b(?:text(?:\s+layers?)?|texts|titles?|headlines?|headings?|subtitles?|labels?|captions?)\b/i,
    type: "text",
  },
  { pattern: /\b(?:rectangles?|rects?|squares?|boxes)\b/i, type: "rect" },
  { pattern: /\b(?:ellipses?|circles?|ovals?)\b/i, type: "ellipse" },
  { pattern: /\blines?\b/i, type: "line" },
  { pattern: /\bpaths?\b/i, type: "path" },
  { pattern: /\b(?:images?|photos?|pictures?|illustrations?|artworks?)\b/i, type: "image" },
];

type PlanState = {
  context: AgentContext;
  drafts: AgentDraft[];
  notes: string[];
  hasPendingLast: boolean;
  pendingSelection: boolean;
  pendingPageRename: boolean;
  lastTarget?: AgentTarget;
  lastClauseCreated: boolean;
  createdCount: number;
};

function add(
  state: PlanState,
  title: string,
  detail: string,
  action: AgentAction,
) {
  if (state.drafts.length >= MAX_AGENT_TASKS) {
    state.notes.push(`Task limit of ${MAX_AGENT_TASKS} reached; some commands were skipped.`);
    return;
  }
  state.drafts.push({ title, detail, action });
}

function addCreated(
  state: PlanState,
  title: string,
  detail: string,
  action: AgentAction,
) {
  add(state, title, detail, action);
  state.hasPendingLast = true;
  state.pendingSelection = false;
  state.lastClauseCreated = true;
  state.createdCount += 1;
}

function pendingLastSize(state: PlanState): { width: number; height: number } | null {
  if (!state.hasPendingLast) return null;
  for (let index = state.drafts.length - 1; index >= 0; index -= 1) {
    const action = state.drafts[index].action;
    switch (action.type) {
      case "create-rect":
      case "create-ellipse":
        return { width: action.width ?? 240, height: action.height ?? (action.type === "create-ellipse" ? 200 : 160) };
      case "create-text": {
        const width = action.width ?? 520;
        const fontSize = action.fontSize ?? 48;
        const text = action.text;
        const perLine = Math.max(4, Math.floor(width / (fontSize * 0.56)));
        const lines = Math.max(1, Math.ceil(text.length / perLine));
        return { width, height: lines * fontSize * (action.lineHeight ?? 1.25) };
      }
      case "create-qr": {
        const size = action.size ?? 184;
        return { width: size, height: size };
      }
      case "create-barcode":
        return { width: action.width ?? 280, height: action.height ?? 112 };
      case "create-image":
        return { width: action.width ?? 640, height: action.height ?? 480 };
      case "create-line":
        return {
          width: Math.abs((action.x2 ?? 360) - (action.x1 ?? 0)),
          height: Math.abs((action.y2 ?? 0) - (action.y1 ?? 0)),
        };
      default:
        return null;
    }
  }
  return null;
}

function skipNote(state: PlanState, clause: string) {
  const trimmed = cleanPhrase(clause).slice(0, 90);
  if (trimmed) state.notes.push(`Couldn't interpret: “${trimmed}”.`);
}

/* -------------------------------------------------------------------------- */
/* Target parsing                                                              */
/* -------------------------------------------------------------------------- */

function explicitNamedToken(clause: string, context: AgentContext): string | null {
  const match =
    /\b(?:the|this|that|my)\s+(title|subtitle|headline|cta\s+(?:label|button)|accent\s+(?:bar|orb|edge|circle)|divider|badge\s+circle|top\s+marker|corner\s+shape|secondary\s+circle|name|role|contact)\b/i.exec(
      clause,
    );
  if (!match) return null;
  const phrase = match[1].toLowerCase().replace(/\s+/g, " ");
  const found = context.shapes.find((shape) => {
    const name = shape.name.toLowerCase();
    return name === phrase || name.startsWith(`${phrase} `) || name === phrase.replace(/\s+/g, " ");
  });
  return found ? found.name : null;
}

function quotedLayerName(clause: string): string | null {
  const patterns = [
    /\b(?:layer|shape|item|element)\s+["“']([^"”']+)["”']/i,
    /\b(?:named|called|labeled|labelled)\s+["“']([^"”']+)["”']/i,
    /\b(?:named|called|labeled|labelled)\s+([^"“”',.;]+?)(?=\s+(?:layer|shape|and|to|by|with)\b|[,.;]|$)/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(clause);
    if (match?.[1]) return cleanPhrase(match[1]);
  }
  return null;
}

function contextNamedTokens(clause: string, context: AgentContext): string[] {
  const lower = clause.toLowerCase();
  const names: string[] = [];
  for (const shape of context.shapes) {
    if (shape.name) names.push(shape.name);
  }
  for (const group of context.groups) {
    if (group.name) names.push(group.name);
  }
  const unique = Array.from(
    new Set(names.map((name) => name.trim()).filter((name) => name.length >= 2)),
  ).sort((a, b) => b.length - a.length);
  const matches: { start: number; end: number; name: string }[] = [];
  for (const name of unique) {
    const pattern = new RegExp(
      `(^|[^a-z0-9])${escapeRegExp(name.toLowerCase())}([^a-z0-9]|$)`,
      "i",
    );
    const found = pattern.exec(lower);
    if (!found) continue;
    const start = found.index + found[1].length;
    const end = start + name.length;
    if (matches.some((item) => start < item.end && end > item.start)) continue;
    matches.push({ start, end, name });
  }
  matches.sort((a, b) => a.start - b.start);
  return matches.map((item) => item.name);
}

function findTypeInClause(clause: string): ShapeType | null {
  for (const item of SHAPE_NOUNS) {
    if (item.pattern.test(clause)) return item.type;
  }
  return null;
}

function defaultTarget(
  state: PlanState,
  allowAll: boolean,
): AgentTarget | undefined {
  const { context } = state;
  if (state.hasPendingLast) return { kind: "last" };
  if (state.pendingSelection || context.selectedIds.length > 0) {
    return { kind: "selection" };
  }
  if (state.lastTarget) return state.lastTarget;
  if (allowAll && context.shapes.length > 1) return { kind: "all" };
  if (context.shapes.length > 0) return { kind: "last" };
  return undefined;
}

function parseTarget(
  clause: string,
  state: PlanState,
  allowAllDefault = false,
): { target: AgentTarget | undefined; explicit: boolean } {
  const text = clause;
  const explicitLast =
    /\b(?:last|latest|new(?:est)?)\s+(?:layer|shape|item|object|element|text|rectangle|circle|qr(?:\s*code)?|barcode)\b/i.test(
      text,
    );
  const pronoun = /\b(?:it|them|this|that)\b/i.test(text);

  if (explicitLast) return { target: { kind: "last" }, explicit: true };

  if (/\b(?:selected|selection)\b/i.test(text)) {
    return { target: { kind: "selection" }, explicit: true };
  }

  const quoted = quotedLayerName(text);
  if (quoted) return { target: { kind: "name", value: quoted }, explicit: true };

  const namedTokens = contextNamedTokens(text, state.context);
  if (namedTokens.length > 1) {
    return { target: { kind: "names", values: namedTokens }, explicit: true };
  }
  const named =
    namedTokens[0] ?? explicitNamedToken(text, state.context);
  if (named) return { target: { kind: "name", value: named }, explicit: true };

  if (/\b(?:all|every|everything)\s+(?:the\s+)?(?:layers?|shapes?|items?|objects?|elements?)\b/i.test(text) || /\beverything\b/i.test(text)) {
    return { target: { kind: "all" }, explicit: true };
  }

  if (/\b(?:all|every)\s+/i.test(text) || /\b(?:qr|barcode|text|rectangle|ellipse|circle|line|path|image)s?\b/i.test(text)) {
    const type = findTypeInClause(text);
    if (type) return { target: { kind: "type", value: type }, explicit: true };
  }

  if (/\b(?:all|every)\s+(?:layers?|shapes?)\b/i.test(text)) {
    return { target: { kind: "all" }, explicit: true };
  }

  if (pronoun) {
    if (state.hasPendingLast) return { target: { kind: "last" }, explicit: true };
    if (state.lastTarget) return { target: state.lastTarget, explicit: false };
    if (state.pendingSelection || state.context.selectedIds.length > 0) {
      return { target: { kind: "selection" }, explicit: false };
    }
    return { target: { kind: "last" }, explicit: false };
  }

  return { target: defaultTarget(state, allowAllDefault), explicit: false };
}

function targetShapes(
  target: AgentTarget,
  context: AgentContext,
): AgentContext["shapes"] {
  const all = context.shapes;
  switch (target.kind) {
    case "selection": {
      const selected = new Set(context.selectedIds);
      const groupIds = new Set(
        all
          .filter((shape) => selected.has(shape.id) && shape.groupId)
          .map((shape) => shape.groupId as string),
      );
      return all.filter(
        (shape) =>
          selected.has(shape.id) ||
          (shape.groupId !== undefined && groupIds.has(shape.groupId)),
      );
    }
    case "last": {
      if (context.selectedIds.length === 1) {
        const shape = all.find((item) => item.id === context.selectedIds[0]);
        if (shape) return [shape];
      }
      return all.length > 0 ? all.slice(-1) : [];
    }
    case "all":
      return all;
    case "type":
      return all.filter((shape) => shape.type === target.value);
    case "name": {
      const needle = target.value.toLowerCase();
      const groupIds = new Set(
        context.groups
          .filter(
            (group) =>
              group.name.toLowerCase() === needle ||
              group.name.toLowerCase().includes(needle),
          )
          .map((group) => group.id),
      );
      return all.filter(
        (shape) =>
          shape.name.toLowerCase().includes(needle) ||
          (shape.groupId !== undefined && groupIds.has(shape.groupId)),
      );
    }
    case "names": {
      const needles = target.values.map((value) => value.toLowerCase());
      const groupIds = new Set(
        context.groups
          .filter((group) => {
            const name = group.name.toLowerCase();
            return needles.some((needle) => name === needle || name.includes(needle));
          })
          .map((group) => group.id),
      );
      return all.filter(
        (shape) =>
          needles.some((needle) => shape.name.toLowerCase().includes(needle)) ||
          (shape.groupId !== undefined && groupIds.has(shape.groupId)),
      );
    }
    case "created":
      return [];
  }
}

function targetAllTypes(target: AgentTarget, context: AgentContext): ShapeType[] {
  return Array.from(new Set(targetShapes(target, context).map((shape) => shape.type)));
}

function targetUnionBounds(
  target: AgentTarget,
  state: PlanState,
): { x: number; y: number; width: number; height: number } | null {
  if (target.kind === "last" && state.hasPendingLast) {
    const size = pendingLastSize(state);
    if (size) return { x: 0, y: 0, ...size };
  }
  const shapes = targetShapes(target, state.context);
  if (shapes.length === 0) return null;
  const left = Math.min(...shapes.map((shape) => shape.x));
  const top = Math.min(...shapes.map((shape) => shape.y));
  const right = Math.max(...shapes.map((shape) => shape.x + shape.width));
  const bottom = Math.max(...shapes.map((shape) => shape.y + shape.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function describeTarget(target: AgentTarget | undefined): string {
  if (!target) return "the canvas";
  switch (target.kind) {
    case "selection":
      return "selected layers";
    case "last":
      return "the last layer";
    case "all":
      return "all layers";
    case "created":
      return "generated layers";
    case "name":
      return `“${target.value}”`;
    case "names":
      return target.values.map((value) => `“${value}”`).join(", ");
    case "type":
      return `all ${target.value} layers`;
  }
}

/* -------------------------------------------------------------------------- */
/* Shared value parsers                                                        */
/* -------------------------------------------------------------------------- */

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function detectPresetSize(clause: string): { width: number; height: number } | null {
  const lower = clause.toLowerCase();
  for (const preset of PAGE_PRESETS) {
    const label = preset.label.toLowerCase();
    const pattern =
      label === "hd" || label === "4k" || /^\d/.test(label)
        ? new RegExp(`\\b${escapeRegExp(label)}\\b`, "i")
        : new RegExp(`\\b${escapeRegExp(label)}\\b`, "i");
    if (pattern.test(lower)) return { width: preset.width, height: preset.height };
  }
  if (/\bsquare\b/i.test(lower)) return { width: 1080, height: 1080 };
  if (/\bstory\b/i.test(lower)) return { width: 1080, height: 1920 };
  return null;
}

function parseColorFromText(text: string): ColorMatch | null {
  return firstColor(stripColorNoise(text));
}

function parseOpacity(clause: string): number | undefined {
  const direct =
    /\bopacity\s*(?:to|of|at|=)?\s*(\d+(?:\.\d+)?)\s*%?/i.exec(clause);
  if (direct) {
    const value = Number(direct[1]);
    if (Number.isFinite(value)) {
      return value <= 1 && !direct[0].includes("%") ? value : Math.min(1, Math.max(0, value / 100));
    }
  }
  const percent =
    /\b(\d+(?:\.\d+)?)\s*%\s*(?:opacity|opaque|transparent)\b/i.exec(clause) ??
    /\b(?:make|set)\b.*?\b(\d+(?:\.\d+)?)\s*%\s*transparent\b/i.exec(clause);
  if (percent) {
    const value = Number(percent[1]);
    if (Number.isFinite(value)) return Math.min(1, Math.max(0, value / 100));
  }
  if (/\bfully\s+transparent\b|\binvisible\b|\btransparent\b/i.test(clause)) {
    return /\bfully\s+transparent\b|\binvisible\b/i.test(clause) ? 0 : 0.35;
  }
  if (/\bfully\s+opaque\b|\bopaque\b/i.test(clause)) return 1;
  return undefined;
}

function parseRadius(clause: string): number | undefined {
  if (/\b(?:square|sharp)\s+corners?\b|\bno\s+rounded\s+corners?\b/i.test(clause)) {
    return 0;
  }
  const match =
    /\b(?:corner\s+radius|radius|rounded(?:\s+corners?)?)\s*(?:to|of|=)?\s*(\d{1,5})\b/i.exec(
      clause,
    );
  if (match) return Number(match[1]);
  const reversed = /\b(\d{1,5})\s*px\s*radius\b/i.exec(clause);
  if (reversed) return Number(reversed[1]);
  if (/\brounded\b/i.test(clause)) return 24;
  return undefined;
}

function detectFontFamily(clause: string, defaultStack: string): string {
  if (/\b(?:serif|georgia|times)\b/i.test(clause)) return SERIF_FONT;
  if (/\b(?:mono(?:space)?|code|courier|typewriter)\b/i.test(clause)) return MONO_FONT;
  if (/\bsans(?:-serif)?\b|\binter\b/i.test(clause)) return SANS_FONT;
  return defaultStack;
}

function detectBarcodeFormat(text: string): BarcodeFormat | null {
  const lower = text.toLowerCase();
  if (/\bean[\s-]?13\b/.test(lower)) return "ean13";
  if (/\bean[\s-]?8\b/.test(lower)) return "ean8";
  if (/\bupc[\s-]?a\b/.test(lower)) return "upca";
  if (/\bcode[\s-]?39\b/.test(lower)) return "code39";
  if (/\bcode[\s-]?128\b/.test(lower)) return "code128";
  if (/\bitf\b|\binterleaved\b/.test(lower)) return "itf";
  return null;
}

function defaultBarcodeData(format: BarcodeFormat): string {
  switch (format) {
    case "ean13":
      return "590123412345";
    case "ean8":
      return "9638507";
    case "upca":
      return "03600029145";
    case "itf":
      return "12345678";
    default:
      return "VECTORPILOT-12345";
  }
}

function defaultModuleShape(clause: string): QrModuleShape | undefined {
  if (!/\b(?:qr|module|modules|dots?|rounded)\b/i.test(clause)) return undefined;
  if (/\bdots?\b|\bdotted\b/i.test(clause)) return "dots";
  if (/\brounded\b/i.test(clause) && !/\brounded\s+corners?\b/i.test(clause)) {
    return "rounded";
  }
  if (/\bsquare\s+(?:modules?|qr)\b/i.test(clause)) return "square";
  return undefined;
}

/* -------------------------------------------------------------------------- */
/* Create action parsing                                                       */
/* -------------------------------------------------------------------------- */

function placementFromWords(
  clause: string,
  width: number,
  height: number,
  context: AgentContext,
): { x: number; y: number } | null {
  const margin = 64;
  const aw = context.artboard.width;
  const ah = context.artboard.height;
  const centerX = (aw - width) / 2;
  const centerY = (ah - height) / 2;

  const top = /\btop\b/i.test(clause);
  const bottom = /\bbottom\b/i.test(clause);
  const left = /\bleft\b/i.test(clause);
  const right = /\bright\b/i.test(clause);
  const center =
    /\b(?:center|centre|centered|centred|middle)\b/i.test(clause) &&
    !/(?:text\s+align|align\s+text)/i.test(clause);

  if (top && left) return { x: margin, y: margin };
  if (top && right) return { x: aw - width - margin, y: margin };
  if (bottom && left) return { x: margin, y: ah - height - margin };
  if (bottom && right) return { x: aw - width - margin, y: ah - height - margin };
  if (center) return { x: centerX, y: centerY };
  if (top) return { x: centerX, y: margin };
  if (bottom) return { x: centerX, y: ah - height - margin };
  if (left) return { x: margin, y: centerY };
  if (right) return { x: aw - width - margin, y: centerY };
  return null;
}

function styleTailPattern(): RegExp {
  return /\s+(?=(?:at\s+-?\d|in\s+(?:#|the\b)|color\b|colour\b|size\s+\d|font\b|bold\b|semi-?bold\b|italic\b|centered?\b|centred?\b|aligned?\b|width\s+\d|stroke\b|opacity\b|rounded\b|radius\b|with\s+(?:a\s+)?(?:size|color|colour|font|stroke|radius|opacity|background)\b))/i;
}

function stripStyleTail(value: string): string {
  const colours = listColors(value);
  let cut = value.length;
  const tail = styleTailPattern().exec(value);
  if (tail) cut = Math.min(cut, tail.index);
  // Cut a trailing "in <colour>" or "on <colour>" phrase.
  for (const color of colours) {
    const prefix = value.slice(0, color.index);
    if (/\b(?:in|on)\s+$/i.test(prefix)) {
      cut = Math.min(cut, prefix.length - /\b(?:in|on)\s+$/i.exec(prefix)![0].length);
    }
  }
  return cleanPhrase(value.slice(0, cut).replace(/[.,;]$/, ""));
}

function extractCreateTextContent(clause: string): string {
  const quoted = extractQuoted(clause);
  if (quoted[0]) return quoted[0].slice(0, 300);

  const labelled =
    /\b(?:saying|that\s+says|reading|text|title|headline|heading|label|content|copy)\s*[:\-]?\s+(.+)$/i.exec(
      clause,
    );
  if (labelled) {
    const raw = labelled[1]
      .replace(/^(?:saying|that\s+says|reading)\s+/i, "")
      .replace(/^(?:a|an|the)\s+/i, "");
    const cleaned = stripStyleTail(raw);
    if (cleaned && !/^(?:at|in|on|with|color|colour|size|font|bold|italic)$/i.test(cleaned)) {
      return cleaned.slice(0, 300);
    }
  }
  return "Your text";
}

function extractCreateQrData(clause: string): string {
  const url = /https?:\/\/[^\s,"'<>]+/i.exec(clause);
  if (url) return url[0].replace(/[).,;!]+$/, "");

  const quoted = extractQuoted(clause);
  if (quoted[0]) return quoted[0].slice(0, 1000);

  const phrase =
    /\b(?:for|to|with|encoding|content|data|link|of)\s+(.+)$/i.exec(clause);
  if (phrase) {
    const candidate = cleanPhrase(
      phrase[1].split(
        /\s+(?=(?:at\s+-?\d|size\b|color\b|colour\b|in\s+#|in\s+[a-z]+\b|px\b|pixels?\b|width\b|height\b|error\b|module|quiet|background\b))/i,
      )[0],
    )
      .replace(/^(?:a|an|the)\s+/i, "")
      .replace(/[.,;]+$/, "");
    if (candidate && candidate.length <= 1500) return candidate;
  }
  return "https://vectorpilot.app";
}

function extractCreateBarcodeData(
  clause: string,
  format: BarcodeFormat,
): string {
  const quoted = extractQuoted(clause);
  if (quoted[0] && !/^(?:ean|upc|code|itf)/i.test(quoted[0])) return quoted[0];

  const digits = /\b(\d{6,14})\b/.exec(clause);
  const phrase =
    /\b(?:for|with|content|data|value|encoding|of)\s+(.+)$/i.exec(clause);
  if (phrase) {
    const candidate = cleanPhrase(
      phrase[1].split(
        /\s+(?=(?:at\s+-?\d|width\b|height\b|size\b|format\b|color\b|colour\b|in\s+#|background\b|show\b|hide\b|quiet\b|font\b|px\b|as\s+(?:ean|upc|code|itf)\b|in\s+(?:ean|upc|code|itf)\b))/i,
      )[0],
    )
      .replace(/^(?:a|an|the)\s+/i, "")
      .replace(/[.,;]+$/, "");
    if (candidate && candidate.length <= 300) return candidate;
  }
  if (digits) return digits[1];
  return defaultBarcodeData(format);
}

function extractCreateImagePrompt(clause: string): string {
  const quoted = extractQuoted(clause);
  if (quoted[0]) return quoted[0].slice(0, 1200);

  let text = clause
    .replace(
      /^\s*(?:please\s+)?(?:(?:can|could)\s+you\s+)?(?:add|create|draw|insert|place|put|make|build|generate|render|design)\s+(?:me\s+)?/i,
      "",
    )
    .replace(/^(?:a|an|the|some)\s+/i, "")
    .replace(/^\d{2,5}\s*(?:x|×|by)\s*\d{2,5}\s*(?:px|pixels?)?\s+/i, "");
  const noun =
    /^(?:(?:minimal(?:ist(?:ic)?)?|simple|clean|modern|flat|ai(?:-generated)?|small)\s+)*(?:image|photo(?:graph)?|picture|illustration|artwork|graphic)\b\s*(?:of|showing|depicting|featuring|with|for|:|-)?\s*/i;
  text = text
    .replace(noun, "")
    .replace(
      /\s+\b(?:at|position(?:ed)?|to)\s+-?\d+(?:\.\d+)?\s*[, ]\s*-?\d+(?:\.\d+)?\s*(?:px)?\b.*$/i,
      "",
    )
    .replace(
      /\s+\b(?:size|width|height|opacity)\s*(?:of|to|=)?\s*\d+(?:\.\d+)?(?:\s*(?:x|×|by)\s*\d+(?:\.\d+)?)?(?:\s*(?:px|pixels?|%))?\b.*$/i,
      "",
    )
    .replace(/\s+\b\d{1,5}\s*(?:x|×|by)\s*\d{1,5}\s*(?:px|pixels?)?\b.*$/i, "")
    .replace(/[.,;:\s]+$/, "")
    .trim();
  return (text || "minimalist abstract background, clean modern composition, no text").slice(
    0,
    1200,
  );
}

function parseCreatedCount(clause: string, type: ShapeType): number {
  if (type === "qr" || type === "barcode") return 1;
  const nouns =
    type === "rect"
      ? "(?:rectangles?|rects?|squares?|boxes)"
      : type === "ellipse"
        ? "(?:ellipses?|circles?|ovals?)"
        : type === "line"
          ? "lines?"
          : type === "text"
            ? "texts?"
            : "";
  if (!nouns) return 1;
  const match = new RegExp(
    `\\b(\\d{1,2})\\s+(?:[a-z-]+\\s+){0,3}${nouns}\\b`,
    "i",
  ).exec(clause);
  if (!match) return 1;
  const count = Number(match[1]);
  return Number.isFinite(count) ? Math.min(8, Math.max(1, count)) : 1;
}

function handleCreateClause(
  clause: string,
  state: PlanState,
): boolean {
  const type = findTypeInClause(clause);
  if (!type) return false;

  const blockedCreateStyle =
    /\b(?:add|apply|set)\s+(?:a\s+)?(?:fill|color|colour|stroke|opacity|border|corner|radius)\b/i.test(
      clause,
    );
  const createIntent =
    /\b(?:add|create|draw|insert|place|put)\b/i.test(clause) ||
    (type === "image" &&
      /\b(?:generate|render|design|make|build)\b/i.test(clause)) ||
    /\b(?:make|build)\s+(?:me\s+)?(?:a|an|\d+|some)\b/i.test(clause);
  if (!createIntent || blockedCreateStyle) return false;

  const { context } = state;
  const artboard = context.artboard;
  const offset = (state.createdCount % 6) * 24;
  const position = parsePosition(clause);
  const dims = parseDimensions(clause);
  const color = parseColorFromText(clause);
  const bgColor = extractBackgroundColor(stripColorNoise(clause));
  const count = parseCreatedCount(clause, type);

  if (type === "text") {
    const content = extractCreateTextContent(clause);
    const widthMatch = /\bwidth\s*(?:of|to|=)?\s*(\d{2,5})\b/i.exec(clause);
    const width = Math.min(4000, Math.max(80, widthMatch ? Number(widthMatch[1]) : 520));
    const sizeMatch =
      /\b(?:font\s*size|text\s*size|size)\s*(?:of|to|=)?\s*(\d{1,3})\b/i.exec(clause) ??
      /\b(\d{1,3})\s*px\b/i.exec(clause);
    const fontSize = Math.min(500, Math.max(6, sizeMatch ? Number(sizeMatch[1]) : 48));
    const weightMatch = /\b(semi-?bold|demibold|bold|medium|regular|normal)\b/i.exec(clause);
    const weightWord = weightMatch?.[1].toLowerCase() ?? "";
    const fontWeight = weightWord.includes("semi") || weightWord.includes("demi")
      ? 600
      : weightWord === "bold"
        ? 700
        : weightWord === "medium"
          ? 500
          : 400;
    const italic = /\bitalic\b/i.test(clause) && !/\bnot\s+italic\b/i.test(clause);
    const lineHeightMatch = /\bline[\s-]?height\s*(?:of|to|=)?\s*(\d+(?:\.\d+)?)/i.exec(clause);
    const lineHeight = lineHeightMatch
      ? Math.min(4, Math.max(0.5, Number(lineHeightMatch[1])))
      : 1.25;
    const align: TextAlign = /\b(?:center|centre)(?:ed)?\b/i.test(clause) &&
      /\b(?:text|align)\b/i.test(clause)
      ? "center"
      : /\btext\s+(?:align(?:ed)?\s+)?(?:center|centre)\b/i.test(clause)
        ? "center"
        : /\bright\b/i.test(clause) && /\balign\b/i.test(clause)
          ? "right"
          : "left";
    const placed = position ?? placementFromWords(clause, width, fontSize * 1.25, context);
    const baseX = placed?.x ?? (artboard.width - width) / 2 + offset;
    const baseY = placed?.y ?? (artboard.height - fontSize * 1.25) / 2 + offset;
    const family = detectFontFamily(clause, SANS_FONT);
    const fill = color?.color ?? DEFAULT_TEXT_FILL;
    const opacity = parseOpacity(clause);
    const alignedCenter = /\b(?:center|centre)(?:ed)?\b/i.test(clause);

    for (let index = 0; index < count; index += 1) {
      addCreated(state, "Add text layer", `“${content.slice(0, 60)}”`, {
        type: "create-text",
        text: content,
        x: round(baseX + index * 24),
        y: round(baseY + index * (fontSize * 1.25 + 24)),
        width,
        fontSize,
        fontFamily: family,
        fontWeight,
        fontStyle: italic ? "italic" : "normal",
        align: alignedCenter ? "center" : align,
        lineHeight,
        fill,
        ...(opacity !== undefined ? { opacity } : {}),
      });
    }
    return true;
  }

  if (type === "image") {
    const prompt = extractCreateImagePrompt(clause);
    const width = Math.min(100_000, Math.max(1, dims?.width ?? 640));
    const height = Math.min(100_000, Math.max(1, dims?.height ?? 480));
    const placed =
      position ?? placementFromWords(clause, width, height, context);
    const x = placed?.x ?? (artboard.width - width) / 2 + offset;
    const y = placed?.y ?? (artboard.height - height) / 2 + offset;
    const opacity = parseOpacity(clause);

    addCreated(state, "Add AI image", `“${prompt.slice(0, 60)}”`, {
      type: "create-image",
      prompt,
      x: round(x),
      y: round(y),
      width: round(width),
      height: round(height),
      ...(opacity !== undefined ? { opacity } : {}),
    });
    return true;
  }

  if (type === "qr") {
    const data = extractCreateQrData(clause);
    const sizeMatch =
      /\bsize\s*(?:of|to|=)?\s*(\d{2,4})\b/i.exec(clause) ??
      /\b(\d{2,4})\s*(?:px|pixels?)\b/i.exec(clause);
    const size = Math.min(
      4000,
      Math.max(64, sizeMatch ? Number(sizeMatch[1]) : dims ? Math.min(dims.width, dims.height) : 184),
    );
    const placed = position ?? placementFromWords(clause, size, size, context);
    const x = placed?.x ?? (artboard.width - size) / 2 + offset;
    const y = placed?.y ?? (artboard.height - size) / 2 + offset;
    const errorMatch =
      /\berror\s*correction(?:\s+level)?\s*(?:to|of|is|=)?\s*([lmqh])\b/i.exec(clause) ??
      /\blevel\s+([lmqh])\b/i.exec(clause);
    const errorCorrection = errorMatch
      ? (errorMatch[1].toUpperCase() as QrErrorCorrection)
      : "M";
    const moduleShape = defaultModuleShape(clause);
    const quietMatch = /\bquiet(?:\s+zone)?\s*(?:to|of|=)?\s*(\d{1,2})\b/i.exec(clause);

    addCreated(state, "Add QR code", data.slice(0, 80), {
      type: "create-qr",
      data,
      x: round(x),
      y: round(y),
      size: round(size),
      fill: color?.color ?? DEFAULT_CODE_FILL,
      background: bgColor?.color ?? "#ffffff",
      quietZone: quietMatch ? Number(quietMatch[1]) : 4,
      errorCorrection,
      ...(moduleShape ? { moduleShape } : {}),
    });
    return true;
  }

  if (type === "barcode") {
    const format = detectBarcodeFormat(clause) ?? "code128";
    const data = extractCreateBarcodeData(clause, format);
    const widthMatch = /\bwidth\s*(?:of|to|=)?\s*(\d{2,4})\b/i.exec(clause);
    const heightMatch = /\bheight\s*(?:of|to|=)?\s*(\d{2,4})\b/i.exec(clause);
    const width = Math.min(
      4000,
      Math.max(80, widthMatch ? Number(widthMatch[1]) : dims ? dims.width : 280),
    );
    const height = Math.min(
      4000,
      Math.max(48, heightMatch ? Number(heightMatch[1]) : dims ? dims.height : 112),
    );
    const placed = position ?? placementFromWords(clause, width, height, context);
    const x = placed?.x ?? (artboard.width - width) / 2 + offset;
    const y = placed?.y ?? (artboard.height - height) / 2 + offset;
    const hideText =
      /\b(?:hide|without|no)\s+(?:readable\s+)?(?:text|caption)\b|\btext\s*(?:off|hidden)\b/i.test(
        clause,
      );
    const showText = !hideText;
    const fontSizeMatch = /\b(?:font\s*size|caption\s*size|text\s*size)\s*(?:of|to|=)?\s*(\d{1,2})\b/i.exec(clause);
    const quietMatch = /\bquiet(?:\s+zone)?\s*(?:to|of|=)?\s*(\d{1,2})\b/i.exec(clause);

    addCreated(state, "Add barcode", `${format.toUpperCase()} · ${data}`, {
      type: "create-barcode",
      data,
      format,
      x: round(x),
      y: round(y),
      width: round(width),
      height: round(height),
      showText,
      ...(fontSizeMatch ? { fontSize: Math.min(96, Math.max(6, Number(fontSizeMatch[1]))) } : {}),
      fill: color?.color ?? DEFAULT_CODE_FILL,
      background: bgColor?.color ?? "#ffffff",
      quietZone: quietMatch ? Number(quietMatch[1]) : 10,
    });
    return true;
  }

  if (type === "line") {
    const endpoints =
      /(?:from\s+)?(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s+to\s+(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)/i.exec(
        clause,
      );
    const widthMatch =
      /\b(?:stroke\s*width|thickness|stroke|width)\s*(?:of|to|=)?\s*(\d{1,3})\b/i.exec(clause);
    const strokeWidth = Math.min(1000, Math.max(0.5, widthMatch ? Number(widthMatch[1]) : 4));
    const place = position;
    const x1 = endpoints ? Number(endpoints[1]) : (place?.x ?? artboard.width / 2 - 180);
    const y1 = endpoints ? Number(endpoints[2]) : (place?.y ?? artboard.height / 2);
    const x2 = endpoints ? Number(endpoints[3]) : x1 + 360;
    const y2 = endpoints ? Number(endpoints[4]) : y1;

    for (let index = 0; index < count; index += 1) {
      addCreated(state, "Add line", `(${round(x1)}, ${round(y1)}) → (${round(x2)}, ${round(y2)})`, {
        type: "create-line",
        x1: round(x1 + index * 24),
        y1: round(y1 + index * 24),
        x2: round(x2 + index * 24),
        y2: round(y2 + index * 24),
        stroke: color?.color ?? DEFAULT_FILL,
        strokeWidth,
      });
    }
    return true;
  }

  if (type === "path") return false;

  // Rectangle / ellipse
  const widthAttr =
    /\bwidth\s*(?:of|to|=)?\s*(\d{2,5})\b/i.exec(clause)?.[1] ??
    /\b(\d{2,5})\s*px\s*(?:wide|width)\b/i.exec(clause)?.[1];
  const heightAttr =
    /\bheight\s*(?:of|to|=)?\s*(\d{2,5})\b/i.exec(clause)?.[1] ??
    /\b(\d{2,5})\s*px\s*(?:tall|high|height)\b/i.exec(clause)?.[1];
  const sizeMatch =
    /\b(?:size|diameter)\s*(?:of|to|=)?\s*(\d{2,5})\b/i.exec(clause) ??
    /\bradius\s*(?:of|=)?\s*(\d{2,5})\b/i.exec(clause);
  const isCircle = type === "ellipse" && /\bcircle\b/i.test(clause);
  const singleSize = sizeMatch
    ? Number(sizeMatch[1]) * (sizeMatch[0].toLowerCase().includes("radius") ? 2 : 1)
    : null;

  let width: number;
  let height: number;
  if (dims) {
    width = dims.width;
    height = dims.height;
  } else if (isCircle) {
    width = height = singleSize ?? Number(widthAttr ?? heightAttr ?? 200);
  } else {
    width = Number(widthAttr ?? singleSize ?? 240);
    height = Number(heightAttr ?? singleSize ?? 160);
    if (/\bsquare\b/i.test(clause) && !heightAttr && !singleSize) height = width;
  }
  width = Math.min(100_000, Math.max(1, width));
  height = Math.min(100_000, Math.max(1, height));

  const placed = position ?? placementFromWords(clause, width, height, context);
  const baseX = placed?.x ?? (artboard.width - width) / 2 + offset;
  const baseY = placed?.y ?? (artboard.height - height) / 2 + offset;
  const radius = parseRadius(clause);
  const opacity = parseOpacity(clause);
  const fill = color?.color ?? DEFAULT_FILL;

  for (let index = 0; index < count; index += 1) {
    if (type === "rect") {
      addCreated(state, "Add rectangle", `${round(width)} × ${round(height)} · ${fill}`, {
        type: "create-rect",
        x: round(baseX + index * (width + 24)),
        y: round(baseY),
        width: round(width),
        height: round(height),
        radius: radius ?? 16,
        fill,
        ...(opacity !== undefined ? { opacity } : {}),
      });
    } else {
      addCreated(state, "Add ellipse", `${round(width)} × ${round(height)} · ${fill}`, {
        type: "create-ellipse",
        x: round(baseX + index * (width + 24)),
        y: round(baseY),
        width: round(width),
        height: round(height),
        fill,
        ...(opacity !== undefined ? { opacity } : {}),
      });
    }
  }
  return true;
}

/* -------------------------------------------------------------------------- */
/* Page commands                                                               */
/* -------------------------------------------------------------------------- */

function isPageBackgroundClause(clause: string, state: PlanState): boolean {
  if (!/\b(?:background|backdrop)\b/i.test(clause)) return false;
  const styleClause = stripColorNoise(clause);
  const hasColorOrMood =
    listColors(styleClause).length > 0 ||
    /\b(?:dark|light|midnight|cream|pastel|black|white)\b/i.test(clause);
  if (!hasColorOrMood) return false;
  if (/\b(?:selected|selection|qr|barcode|shape|rectangle|ellipse|circle|text|layer|title|button)\b/i.test(clause)) {
    return false;
  }
  if (
    /\b(?:page|canvas|artboard)\b/i.test(clause) &&
    listColors(styleClause).length > 0 &&
    !parseDimensions(clause) &&
    !/\b(?:size|a4|a3|letter|legal|hd|4k|portrait|landscape)\b/i.test(clause)
  ) {
    return true;
  }
  if (/\b(?:page|canvas|artboard)\b/i.test(clause)) return true;
  if (/\b(?:set|change|make|turn|update|paint|give|switch)\b/i.test(clause)) return true;
  void state;
  return /^(?:the\s+)?(?:background|backdrop)\b/i.test(clause.trim());
}

function handlePageClause(clause: string, state: PlanState): boolean {
  const backgroundRequested = isPageBackgroundClause(clause, state);
  const pageWord = /\b(?:page|artboard|canvas)\b/i.test(clause);
  const orientationWord = /\b(?:portrait|landscape)\b/i.test(clause);
  const orientationVerb =
    orientationWord &&
    (pageWord ||
      /\b(?:switch|change|make|set|turn|flip|rotate)\b/i.test(clause) ||
      /^(?:portrait|landscape)$/i.test(clause.trim()));
  if (!pageWord && !backgroundRequested && !orientationVerb) return false;

  const dims = pageWord ? parseDimensions(clause) : null;
  const sizeIntent =
    /\b(?:set|change|resize|make|switch|turn|convert|update|use|choose|select|fit|size|new)\b/i.test(
      clause,
    ) ||
    /\b(?:to|as|into)\s+(?:a\s+|an\s+|the\s+)?(?:a4|a3|letter|legal|hd|4k|poster|square|story)\b/i.test(
      clause,
    );
  const preset = pageWord && sizeIntent ? detectPresetSize(clause) : null;
  const hasSizeRequest = Boolean(dims || preset);
  const hasBackground = backgroundRequested;
  const hasOrientation = orientationVerb;

  if (!hasSizeRequest && !hasBackground && !hasOrientation) return false;

  const current = state.context.artboard;
  let width = dims?.width ?? preset?.width ?? current.width;
  let height = dims?.height ?? preset?.height ?? current.height;

  if (hasOrientation) {
    const wantsPortrait = /\bportrait\b/i.test(clause);
    const wantsLandscape = /\blandscape\b/i.test(clause);
    if (wantsPortrait && width > height) [width, height] = [height, width];
    if (wantsLandscape && height > width) [width, height] = [height, width];
  }

  const action: Extract<AgentAction, { type: "set-page" }> = { type: "set-page" };
  const parts: string[] = [];

  if (hasSizeRequest || hasOrientation) {
    if (width !== current.width || height !== current.height) {
      action.width = round(width);
      action.height = round(height);
      parts.push(`${round(width)} × ${round(height)} px`);
    } else if (hasOrientation && !hasBackground) {
      state.notes.push(`The page is already ${width > height ? "landscape" : "portrait"}.`);
      return true;
    }
  }

  if (hasBackground) {
    const styleClause = stripColorNoise(clause);
    const bgMatch = extractBackgroundColor(styleClause) ?? firstColor(styleClause);
    const colour =
      bgMatch?.color ??
      (/\bdark\b|\bmidnight\b/i.test(clause)
        ? "#0f172a"
        : /\blight\b/i.test(clause)
          ? "#f8fafc"
          : null);
    if (!colour) {
      state.notes.push("Pick a colour for the page background, for example “set background to navy”.");
      return true;
    }
    if (colour !== current.background) action.background = colour;
    parts.push(`background ${colour}`);
  }

  if (action.width === undefined && action.height === undefined && !action.background) {
    return true;
  }

  add(state, "Update page", parts.join(" · "), action);
  state.context = {
    ...state.context,
    artboard: {
      ...state.context.artboard,
      width: action.width ?? current.width,
      height: action.height ?? current.height,
      background: action.background ?? current.background,
    },
  };
  return true;
}

/* -------------------------------------------------------------------------- */
/* Document & page commands                                                    */
/* -------------------------------------------------------------------------- */

function handleDocumentClause(clause: string, state: PlanState): boolean {
  if (!/\b(?:document|file|project)\b/i.test(clause)) return false;
  const renameIntent =
    /\b(?:rename|retitle|call|name)\b/i.test(clause) &&
    /\b(?:to|as)\b/i.test(clause);
  const setIntent =
    /\b(?:document|file|project)\s+name\b.*\b(?:to|as|=|:)/i.test(clause);
  if (!renameIntent && !setIntent) return false;

  const quoted = extractQuoted(clause);
  let name: string | null = quoted[0] ?? null;
  if (!name) {
    const match = /\b(?:to|as)\b\s+(.+)$/i.exec(clause);
    if (match) {
      name = cleanPhrase(stripStyleTail(match[1]).replace(/[.,;]+$/, "")).slice(
        0,
        120,
      );
    }
  }
  if (!name) {
    state.notes.push(
      "Give the document a name, for example “rename document to Launch”.",
    );
    return true;
  }
  add(state, "Rename document", `“${name}”`, {
    type: "rename-document",
    name,
  });
  return true;
}

function extractPageName(clause: string): string | null {
  const quoted = extractQuoted(clause);
  if (quoted[0]) return quoted[0].slice(0, 80);
  const match =
    /\b(?:rename|retitle|name|call)\b.*?\b(?:to|as)\b\s+(.+)$/i.exec(clause) ??
    /\bpage\s+(?:name|title)\s*(?:to|=|:)?\s*(.+)$/i.exec(clause);
  if (!match) return null;
  const raw = cleanPhrase(stripStyleTail(match[1]).replace(/[.,;]+$/, ""));
  return raw ? raw.slice(0, 80) : null;
}

function handlePagesClause(clause: string, state: PlanState): boolean {
  if (!/\bpages?\b/i.test(clause)) {
    if (
      state.pendingPageRename &&
      /^(?:please\s+)?(?:rename|name|call|retitle|title)\b/i.test(clause.trim()) &&
      /\b(?:to|as)\b/i.test(clause)
    ) {
      const name = extractPageName(clause);
      if (name) {
        add(state, "Rename page", `“${name}”`, { type: "rename-page", name });
        state.pendingPageRename = false;
        return true;
      }
    }
    state.pendingPageRename = false;
    return false;
  }
  if (
    /\b(?:background|backdrop|portrait|landscape|preset|size|width|height|a4|a3|letter|legal|hd|4k)\b/i.test(
      clause,
    )
  ) {
    return false;
  }

  // Rename page
  if (
    /\b(?:rename|retitle|name|call)\b/i.test(clause) &&
    /\bpage\b/i.test(clause) &&
    !/\b(?:add|create|insert|duplicate|copy|clone|delete|remove|switch|go|next|previous)\b/i.test(
      clause,
    )
  ) {
    const name = extractPageName(clause);
    if (!name) {
      state.notes.push(
        "Give the page a new name, for example “rename page to Cover”.",
      );
      return true;
    }
    add(state, "Rename page", `“${name}”`, { type: "rename-page", name });
    return true;
  }

  // Add page
  if (
    /\b(?:add|create|insert|make|build)\s+(?:a\s+|an\s+|another\s+|new\s+|blank\s+)*(?:page|pages)\b(?!\s+(?:title|name|number|size|background|border|shadow|heading|text)s?\b)/i.test(
      clause,
    ) ||
    /\b(?:new|another|blank)\s+page\b/i.test(clause)
  ) {
    add(state, "Add page", "Blank page after the current page", {
      type: "add-page",
    });
    const namedMatch =
      /\b(?:named|called|titled)\s+(.+)$/i.exec(clause);
    if (namedMatch) {
      const quoted = extractQuoted(clause);
      const raw = quoted[0] ?? cleanPhrase(stripStyleTail(namedMatch[1]));
      const name = raw.slice(0, 80);
      if (name) {
        add(state, "Rename page", `“${name}”`, { type: "rename-page", name });
      }
    }
    state.hasPendingLast = false;
    state.pendingSelection = false;
    state.pendingPageRename = !namedMatch;
    state.lastTarget = undefined;
    return true;
  }

  // Duplicate page
  if (
    /\b(?:duplicate|copy|clone)\s+(?:the\s+|this\s+|current\s+|active\s+)?page\b/i.test(
      clause,
    )
  ) {
    add(state, "Duplicate page", "Copy the current page", {
      type: "duplicate-page",
    });
    state.pendingPageRename = true;
    return true;
  }

  // Delete page
  if (
    /\b(?:delete|remove)\s+(?:the\s+|this\s+|current\s+|active\s+)?page\b/i.test(
      clause,
    )
  ) {
    if ((state.context.pages?.length ?? 1) <= 1) {
      state.notes.push("A document needs at least one page, so this page can't be deleted.");
      return true;
    }
    add(state, "Delete page", "Remove the current page", {
      type: "delete-page",
    });
    return true;
  }

  // Switch page
  const pages = state.context.pages ?? [];
  const activeIndex = Math.max(
    0,
    pages.findIndex((page) => page.id === state.context.activePageId),
  );
  let targetPage: number | null = null;
  const numbered = /\bpage\s*(\d{1,3})\b/i.exec(clause);
  if (numbered && /\b(?:go|switch|jump|open|select|show|view|turn\s+to|move\s+to)\b/i.test(clause)) {
    targetPage = Number(numbered[1]);
  } else if (/\b(?:next|following)\s+page\b/i.test(clause)) {
    targetPage = activeIndex + 2;
  } else if (/\b(?:previous|prev|prior)\s+page\b/i.test(clause)) {
    targetPage = activeIndex;
  } else if (/\blast\s+page\b/i.test(clause)) {
    targetPage = pages.length > 0 ? pages.length : 1;
  } else if (/\bfirst\s+page\b/i.test(clause)) {
    targetPage = 1;
  }

  if (targetPage !== null) {
    if (!Number.isFinite(targetPage) || targetPage < 1) {
      state.notes.push("There is no previous page.");
      return true;
    }
    if (pages.length > 0 && targetPage > pages.length) {
      state.notes.push(
        `This document has ${pages.length} ${pages.length === 1 ? "page" : "pages"}.`,
      );
      return true;
    }
    add(state, "Switch page", `Page ${targetPage}`, {
      type: "select-page",
      page: targetPage,
    });
    state.hasPendingLast = false;
    state.lastTarget = undefined;
    return true;
  }

  return false;
}

/* -------------------------------------------------------------------------- */
/* Arrangement, selection & duplicate/delete commands                          */
/* -------------------------------------------------------------------------- */

function handleAlignClause(clause: string, state: PlanState): boolean {
  if (
    /\b(?:text\s+align(?:ment)?|align\s+text|text-align|alignment\s+of\s+(?:the\s+)?text)\b/i.test(
      clause,
    ) ||
    /\b(?:center|centre)\s+(?:the\s+)?text\b/i.test(clause)
  ) {
    return false;
  }
  const isAlign =
    /\balign(?:ed|ing|ment)?\b|\bcentre\b/i.test(clause) ||
    /\bcenter\b/i.test(clause) ||
    /\b(?:move|put|bring|place)\b.*\b(?:center|centre|middle)\b/i.test(clause);
  if (!isAlign) return false;

  const lower = clause.toLowerCase();
  const wantsPage = /\b(?:page|artboard|canvas)\b/i.test(lower);
  const horizontal = /\bhorizontal(?:ly)?\b/i.test(lower);
  const vertical = /\bvertical(?:ly)?\b/i.test(lower);

  // "Make the title centered" is paragraph alignment, not moving the layer.
  if (
    /\b(?:centered|centred)\b/i.test(lower) &&
    !wantsPage &&
    !horizontal &&
    !vertical &&
    !/\b(?:left|right|top|bottom|middle)\b/i.test(lower)
  ) {
    const probe = parseTarget(clause, state, false);
    if (probe.target) {
      const types = targetAllTypes(probe.target, state.context);
      if (types.length > 0 && types.every((type) => type === "text")) {
        return false;
      }
    }
  }

  const modes: ("left" | "hcenter" | "right" | "top" | "vcenter" | "bottom")[] = [];
  const bothCenter =
    /\b(?:center|centre)\s+(?:of\s+)?(?:the\s+)?(?:page|artboard|canvas)\b/i.test(lower) ||
    /\b(?:page|artboard|canvas)\s+(?:center|centre|middle)\b/i.test(lower) ||
    /\b(?:center|centre)\b.*\b(?:on|in|within)\s+(?:the\s+)?(?:page|artboard|canvas)\b/i.test(lower) ||
    /\b(?:center|centre)\s+(?:it|them|the\s+selection|selection)\b/i.test(lower) ||
    /\b(?:move|put|bring|place)\b.*\bto\s+(?:the\s+)?(?:center|centre|middle)\b/i.test(lower) ||
    (/\b(?:center|centre)\b/i.test(lower) &&
      wantsPage &&
      !horizontal &&
      !vertical &&
      /\b(?:it|them|selection|layer|layers|shape|shapes)\b/i.test(lower));

  if (bothCenter && !horizontal && !vertical) {
    modes.push("hcenter", "vcenter");
  } else {
    if (/\bleft\b|\bstart\b/i.test(lower)) modes.push("left");
    if (/\bright\b|\bend\b/i.test(lower)) modes.push("right");
    if (/\btop\b/i.test(lower)) modes.push("top");
    if (/\bbottom\b/i.test(lower)) modes.push("bottom");
    if (/\b(?:middle|hcenter|horizontal\s+center|center\s+horizontally|centre\s+horizontally)\b/i.test(lower) || (/\b(?:center|centre)\b/i.test(lower) && horizontal)) {
      modes.push("hcenter");
    }
    if (/\bvcenter\b|\bvertical\s+center\b|\bcenter\s+vertically\b|\bcentre\s+vertically\b/i.test(lower) || (/\b(?:center|centre)\b/i.test(lower) && vertical)) {
      modes.push("vcenter");
    }
    if (modes.length === 0 && /\b(?:center|centre)\b/i.test(lower)) modes.push("hcenter");
  }

  if (modes.length === 0) return false;
  const { target } = parseTarget(clause, state, true);
  if (!target) {
    state.notes.push("Add or select a layer before aligning.");
    return true;
  }

  const names: Record<string, string> = {
    left: "left",
    hcenter: "horizontal centers",
    right: "right",
    top: "top",
    vcenter: "vertical centers",
    bottom: "bottom",
  };

  for (const mode of modes) {
    add(
      state,
      "Align layers",
      `${describeTarget(target)} → ${names[mode]}${wantsPage ? " on page" : ""}`,
      { type: "align", mode, target, ...(wantsPage ? { toPage: true } : {}) },
    );
  }
  state.hasPendingLast = false;
  state.pendingSelection = true;
  state.lastTarget = target;
  return true;
}

function handleReorderClause(clause: string, state: PlanState): boolean {
  const forward =
    /\b(?:bring|move|send|put|take)\b.*\bforward\b/i.test(clause) ||
    /\b(?:one|1)\s+(?:layer\s+|step\s+)?(?:up|forward)\b/i.test(clause) ||
    /\bup\s+(?:one|1)\s+layer\b/i.test(clause);
  const backward =
    /\b(?:bring|move|send|put|take)\b.*\bbackward\b/i.test(clause) ||
    /\b(?:one|1)\s+(?:layer\s+|step\s+)?(?:down|backward)\b/i.test(clause) ||
    /\bdown\s+(?:one|1)\s+layer\b/i.test(clause);
  const front = /\b(?:to\s+(?:the\s+)?)?front\b|\bforeground\b/i.test(clause);
  const back =
    /\b(?:to\s+(?:the\s+)?)?back\b/i.test(clause) ||
    /\bbehind\s+(?:everything|all)\b/i.test(clause);
  const position: "front" | "back" | "forward" | "backward" | null = forward
    ? "forward"
    : backward
      ? "backward"
      : front
        ? "front"
        : back
          ? "back"
          : null;
  if (!position) return false;

  const { target } = parseTarget(clause, state, false);
  if (!target) {
    state.notes.push("Select a layer before changing its stacking order.");
    return true;
  }

  const labels = {
    front: "front",
    back: "back",
    forward: "forward",
    backward: "backward",
  } as const;
  add(state, "Reorder layers", `${describeTarget(target)} → ${labels[position]}`, {
    type: "reorder-target",
    position,
    target,
  });
  state.lastTarget = { kind: "selection" };
  state.hasPendingLast = false;
  state.pendingSelection = true;
  return true;
}

function handleArrangeClause(clause: string, state: PlanState): boolean {
  if (/\b(?:ungroup|un-group)\b/i.test(clause)) {
    const { target } = parseTarget(clause, state, true);
    if (!target) {
      state.notes.push("Select grouped layers before ungrouping.");
      return true;
    }
    add(state, "Ungroup layers", describeTarget(target), { type: "ungroup", target });
    state.lastTarget = target;
    return true;
  }

  if (/\bgroup\b/i.test(clause) && /\b(?:group|grouped)\b/i.test(clause)) {
    const isNounOnly = /\ba\s+group\s+of\b/i.test(clause) && !/\b(?:the|these|those|them|it|selected|selection|all|layers?)\b/i.test(clause);
    if (!isNounOnly) {
      const { target } = parseTarget(clause, state, true);
      if (!target) {
        state.notes.push("Select at least two layers before grouping.");
        return true;
      }
      add(state, "Group layers", describeTarget(target), { type: "group", target });
      state.lastTarget = target;
      return true;
    }
  }

  if (/\bdistribut(?:e|ing)\b|\bspace\b.*\bevenly\b|\beven(?:ly)?\s+spac/i.test(clause)) {
    const axis = /\bvertical(?:ly)?\b|\bstack(?:ed)?\b/i.test(clause)
      ? "vertical"
      : "horizontal";
    const { target } = parseTarget(clause, state, true);
    if (!target) {
      state.notes.push("Select at least three layers to distribute them evenly.");
      return true;
    }
    if (target.kind !== "created") {
      const shapes = targetShapes(target, state.context);
      if (shapes.length > 0 && shapes.length < 3) {
        state.notes.push("Distributing evenly needs at least three layers.");
        return true;
      }
    }
    add(state, "Distribute layers", `${describeTarget(target)} · ${axis}`, {
      type: "distribute",
      axis,
      target,
    });
    state.lastTarget = target;
    state.pendingSelection = true;
    state.hasPendingLast = false;
    return true;
  }

  return false;
}

function handleSelectClause(clause: string, state: PlanState): boolean {
  if (!/^(?:please\s+)?(?:select|pick|choose)\b/i.test(clause.trim())) return false;

  let target: AgentTarget | undefined;
  if (/\b(?:everything|all\s+(?:layers?|shapes?|items?|objects?))\b/i.test(clause)) {
    target = { kind: "all" };
  } else {
    const named = quotedLayerName(clause) ?? explicitNamedToken(clause, state.context);
    const type = findTypeInClause(clause);
    if (named) target = { kind: "name", value: named };
    else if (type) target = { kind: "type", value: type };
    else if (/\b(?:all|every)\b/i.test(clause) && /\blayers?|\bshapes?\b/i.test(clause)) {
      target = { kind: "all" };
    } else if (/\b(?:last|latest|newest)\b/i.test(clause)) {
      target = { kind: "last" };
    }
  }

  if (!target) {
    state.notes.push("Name a layer, type or “all layers” after “select”.");
    return true;
  }
  add(state, "Select layers", describeTarget(target), { type: "select", target });
  state.hasPendingLast = false;
  state.pendingSelection = true;
  state.lastTarget = target;
  return true;
}

function handleDeleteClause(clause: string, state: PlanState): boolean {
  if (!/\b(?:delete|remove|erase|clear)\b/i.test(clause)) return false;
  // Avoid stealing "remove background" style page edits handled elsewhere.
  const { target } = parseTarget(clause, state, true);
  if (!target) {
    state.notes.push("There are no layers to delete yet.");
    return true;
  }
  add(state, "Delete layers", describeTarget(target), { type: "delete-target", target });
  state.lastTarget = target;
  return true;
}

function handleDuplicateClause(clause: string, state: PlanState): boolean {
  if (!/\b(?:duplicate|copy|clone|replicate)\b/i.test(clause)) return false;
  if (/^(?:make|create|add)\s+(?:a\s+)?copy\b/i.test(clause) && !/\b(?:selected|selection|it|them|layer|shape)\b/i.test(clause)) {
    // fall through: still treated as duplicate of the default target
  }

  const { target } = parseTarget(clause, state, false);
  if (!target) {
    state.notes.push("Select a layer to duplicate first.");
    return true;
  }

  const countMatch =
    /\b(\d{1,2})\s*(?:times|copies|clones)\b/i.exec(clause) ??
    /\b(?:duplicate|copy|clone|replicate)\b(?:\s+(?:it|them|the\s+selection|selection))?\s+(\d{1,2})\b/i.exec(clause);
  const rawCount = countMatch ? Number(countMatch[1]) : 1;
  const count = Math.min(20, Math.max(1, Number.isFinite(rawCount) ? rawCount : 1));

  let dx = 24;
  let dy = 24;
  const direction =
    /\b(left|right|up|down)\s*(?:by)?\s*(\d{1,4})\s*(?:px|pixels?)?\b/i.exec(clause) ??
    /\b(\d{1,4})\s*(?:px|pixels?)?\s+(left|right|up|down)\b/i.exec(clause);
  if (direction) {
    const first = direction[1].toLowerCase();
    const second = direction[2].toLowerCase();
    const directionWord = /^\d/.test(first) ? second : first;
    const amount = Number(/^\d/.test(first) ? first : second);
    dx = directionWord === "left" ? -amount : directionWord === "right" ? amount : 0;
    dy = directionWord === "up" ? -amount : directionWord === "down" ? amount : 0;
  } else {
    const gapMatch = /\b(?:gap|spacing|offset)\s*(?:of|=)?\s*(\d{1,4})\s*(?:px|pixels?)?\b/i.exec(clause);
    const gap = gapMatch ? Number(gapMatch[1]) : 24;
    const horizontal =
      /\bhorizontal(?:ly)?\b|\bside[\s-]by[\s-]side\b|\bin\s+a\s+row\b|\bto\s+the\s+(?:right|left)\b|\bright\s+side\b/i.test(
        clause,
      );
    const vertical =
      /\bvertical(?:ly)?\b|\bstack(?:ed)?\b|\bin\s+a\s+column\b|\b(?:to\s+the\s+)?(?:below|above)\b|\bunderneath\b/i.test(
        clause,
      );
    if (horizontal || vertical) {
      const bounds = targetUnionBounds(target, state);
      if (horizontal) {
        dx = (bounds?.width ?? 80) + gap;
        dy = 0;
      } else {
        dx = 0;
        dy = (bounds?.height ?? 80) + gap;
      }
    } else if (gapMatch) {
      dx = gap;
      dy = gap;
    }
  }

  add(
    state,
    "Duplicate layers",
    `${describeTarget(target)} × ${count + 1}`,
    { type: "duplicate-target", target, dx: round(dx), dy: round(dy), count },
  );
  state.hasPendingLast = true;
  state.pendingSelection = false;
  state.lastClauseCreated = true;
  return true;
}

/* -------------------------------------------------------------------------- */
/* Update commands                                                             */
/* -------------------------------------------------------------------------- */

type MutablePatch = Extract<AgentAction, { type: "update-target" }>["patch"];

function handleUpdateClause(clause: string, state: PlanState): boolean {
  const { context } = state;
  const probe = parseTarget(clause, state, false);
  const target = probe.target;
  if (!target) return false;

  const types = targetAllTypes(target, context);
  const typeSet = new Set(types);
  const patch: MutablePatch = {};
  let touched = false;

  // Rename
  const renameMatch =
    /\brename\b.*?\bto\b\s+(.+)$/i.exec(clause) ??
    /\brename\b\s+(.+)$/i.exec(clause);
  if (renameMatch && /\brename\b/i.test(clause)) {
    const quoted = extractQuoted(clause);
    const raw = quoted[0] ?? stripStyleTail(renameMatch[1]);
    const name = cleanPhrase(raw.replace(/^["“']|["”']$/g, "")).slice(0, 80);
    if (name) {
      patch.name = name;
      touched = true;
    }
  }

  // Content changes (text / QR / barcode data)
  const contentMatch =
    /\b(?:text|content|data|value|label|url|link)\b\s*(?:to|as|=|:)\s*(.+)$/i.exec(clause) ??
    /\b(?:make|let)\s+.{0,30}?\bsay(?:s)?\s+(.+)$/i.exec(clause);
  if (contentMatch && !/\brename\b/i.test(clause) && !/\b(?:align|text\s+align)\b/i.test(clause)) {
    const quoted = extractQuoted(contentMatch[1]);
    const value = cleanPhrase(quoted[0] ?? stripStyleTail(contentMatch[1]));
    if (value) {
      const codeTarget =
        /\b(?:qr|barcode|url|link|data)\b/i.test(clause) ||
        (typeSet.size > 0 &&
          Array.from(typeSet).every((type) => type === "qr" || type === "barcode"));
      if (codeTarget) {
        patch.data = value.slice(0, 1500);
      } else {
        patch.text = value.slice(0, 1000);
      }
      touched = true;
    }
  }

  // Colours
  const styleClause = stripColorNoise(clause);
  const color = parseColorFromText(clause);
  const explicitStroke = /\b(?:stroke|outline|border)\b/i.test(clause);
  const fillOnlyLine =
    typeSet.size > 0 && Array.from(typeSet).every((type) => type === "line");
  if (color) {
    const keywordColor = colorNearKeyword(
      styleClause,
      /\b(?:fill|color|colour|text\s+color|stroke|outline|border|background)\b/i,
    );
    const chosen = keywordColor ?? color;
    const mentionsBackground = /\bbackground\b/i.test(clause);
    if (mentionsBackground && (typeSet.has("qr") || typeSet.has("barcode"))) {
      patch.background = chosen.color;
      touched = true;
    } else if (explicitStroke || fillOnlyLine) {
      patch.stroke = chosen.color;
      touched = true;
    } else {
      patch.fill = chosen.color;
      touched = true;
    }
  }

  // Opacity, radius, stroke width
  const opacity = parseOpacity(clause);
  if (opacity !== undefined) {
    patch.opacity = opacity;
    touched = true;
  }
  const radius = parseRadius(clause);
  if (radius !== undefined && (!typeSet.size || typeSet.has("rect"))) {
    patch.radius = radius;
    touched = true;
  }
  const strokeWidthMatch =
    /\b(?:stroke\s*width|border\s*width|outline\s*width)\s*(?:to|of|=)?\s*(\d{1,4})\b/i.exec(
      clause,
    );
  if (strokeWidthMatch) {
    patch.strokeWidth = Math.min(1000, Math.max(0, Number(strokeWidthMatch[1])));
    touched = true;
  }

  // Visibility and caption toggles
  if (/\b(?:hide|turn\s+off|disable)\b.*\b(?:readable\s+)?(?:text|caption)\b|\bwithout\s+(?:readable\s+)?text\b/i.test(clause)) {
    patch.showText = false;
    touched = true;
  } else if (/\bshow\b.*\b(?:readable\s+)?(?:text|caption)\b/i.test(clause) && (typeSet.has("barcode") || /\bbarcode\b/i.test(clause))) {
    patch.showText = true;
    touched = true;
  } else if (/\b(?:hide|turn\s+off)\b/i.test(clause)) {
    patch.visible = false;
    touched = true;
  } else if (/\b(?:show|reveal|unhide|turn\s+on)\b/i.test(clause) && !/\bshow\s+me\b/i.test(clause)) {
    patch.visible = true;
    touched = true;
  }

  // Typography (font size only applies to text layers)
  const textTargets =
    typeSet.size === 0 ||
    (typeSet.has("text") &&
      Array.from(typeSet).every((type) => type === "text"));
  const fontSizeMatch = textTargets
    ? /\b(?:font\s*size|text\s*size)\s*(?:to|of|=)?\s*(\d{1,3})\b/i.exec(clause) ??
      /\b(?:size)\s*(?:to|of|=)?\s*(\d{1,3})\b/i.exec(clause) ??
      /\b(\d{1,3})\s*px\b/i.exec(clause)
    : null;
  if (fontSizeMatch && !/\b(?:qr|barcode|module)\b/i.test(clause)) {
    patch.fontSize = Math.min(500, Math.max(4, Number(fontSizeMatch[1])));
    touched = true;
  }
  const weightMatch = /\b(semi-?bold|demibold|bold|medium|regular|normal)\b/i.exec(clause);
  if (weightMatch) {
    const word = weightMatch[1].toLowerCase();
    patch.fontWeight =
      word.includes("semi") || word.includes("demi")
        ? 600
        : word === "bold"
          ? 700
          : word === "medium"
            ? 500
            : 400;
    touched = true;
  }
  if (/\bitalic\b/i.test(clause) && !/\b(?:not|un)\s*-?italic\b/i.test(clause)) {
    patch.fontStyle = "italic";
    touched = true;
  }
  if (/\b(?:font\s+family|font|typeface)\b|\b(?:serif|sans|mono(?:space)?)\b/i.test(clause)) {
    if (/\b(?:serif|georgia|times)\b/i.test(clause)) {
      patch.fontFamily = SERIF_FONT;
      touched = true;
    } else if (/\b(?:mono(?:space)?|courier|code)\b/i.test(clause)) {
      patch.fontFamily = MONO_FONT;
      touched = true;
    } else if (/\b(?:sans|inter)\b/i.test(clause)) {
      patch.fontFamily = SANS_FONT;
      touched = true;
    }
  }
  const textAlignMatch =
    /\b(?:text\s+align(?:ment)?|align\s+text|text-align)\b\s*(?:(?:to|of|=|:)\s*)?(left|center|centre|right)\b/i.exec(
      clause,
    ) ??
    /\balign(?:ment)?\s+(?:of\s+)?(?:the\s+)?text\b\s*(?:to|as|=|:)?\s*(left|center|centre|right)\b/i.exec(
      clause,
    ) ??
    /\b(?:center|centre)\s+(?:the\s+)?text\b/i.exec(clause) ??
    /\b(?:right|left)[\s-]align\s+(?:the\s+)?text\b/i.exec(clause) ??
    /\b(?:centered|centred)\b/i.exec(clause);
  if (textAlignMatch) {
    const raw = (textAlignMatch[1] ?? textAlignMatch[0]).toLowerCase();
    patch.align = raw.includes("right") ? "right" : raw.includes("left") ? "left" : "center";
    touched = true;
  }
  const lineHeightMatch = /\bline[\s-]?height\s*(?:to|of|=)?\s*(\d+(?:\.\d+)?)/i.exec(clause);
  if (lineHeightMatch) {
    patch.lineHeight = Math.min(4, Math.max(0.5, Number(lineHeightMatch[1])));
    touched = true;
  }

  // Geometry resize (ignore "stroke width" when looking for box width)
  const geometryClause = clause.replace(
    /\b(?:stroke|border|outline)\s*width\b/gi,
    " ",
  );
  const dims = /\b(\d{2,5})\s*(?:x|×|by)\s*(\d{2,5})\b/i.exec(geometryClause);
  const widthMatch =
    /\bwidth\s*(?:to|of|=)?\s*(\d{1,5})\b/i.exec(geometryClause) ??
    /\b(\d{1,5})\s*px\s*(?:wide|width)\b/i.exec(geometryClause);
  const heightMatch =
    /\bheight\s*(?:to|of|=)?\s*(\d{1,5})\b/i.exec(geometryClause) ??
    /\b(\d{1,5})\s*px\s*(?:tall|high)\b/i.exec(geometryClause);
  if (dims) {
    const w = Number(dims[1]);
    const h = Number(dims[2]);
    if (Number.isFinite(w) && w > 0) {
      patch.width = w;
      touched = true;
    }
    if (Number.isFinite(h) && h > 0) {
      patch.height = h;
      touched = true;
    }
  } else {
    if (widthMatch && Number(widthMatch[1]) > 0) {
      patch.width = Number(widthMatch[1]);
      touched = true;
    }
    if (heightMatch && Number(heightMatch[1]) > 0) {
      patch.height = Number(heightMatch[1]);
      touched = true;
    }
  }

  // Code settings
  const format = detectBarcodeFormat(clause);
  if (format && /\b(?:format|as|to)\b/i.test(clause) && !/\bcreate\b/i.test(clause)) {
    patch.format = format;
    touched = true;
  }
  const errorMatch =
    /\berror\s*correction(?:\s+level)?\s*(?:to|of|is|=)?\s*([lmqh])\b/i.exec(clause) ??
    /\blevel\s+([lmqh])\b/i.exec(clause);
  if (errorMatch) {
    patch.errorCorrection = errorMatch[1].toUpperCase() as QrErrorCorrection;
    touched = true;
  }
  if (typeSet.has("qr") || /\bqr\b/i.test(clause)) {
    const moduleShape = defaultModuleShape(clause);
    if (moduleShape && (/\bmodule|\bpattern|\bdots?\b|\brounded\b/i.test(clause))) {
      patch.moduleShape = moduleShape;
      touched = true;
    }
  }
  const bgMatch = /\bbackground\b/i.test(clause)
    ? colorNearKeyword(styleClause, /\bbackground\b/i)
    : null;
  if (bgMatch && (typeSet.has("qr") || typeSet.has("barcode"))) {
    patch.background = bgMatch.color;
    touched = true;
  }
  const quietMatch = /\bquiet(?:\s+zone)?\s*(?:to|of|=)?\s*(\d{1,2})\b/i.exec(clause);
  if (quietMatch) {
    patch.quietZone = Math.min(64, Math.max(0, Number(quietMatch[1])));
    touched = true;
  }

  // Movement
  let dx = 0;
  let dy = 0;
  const directionMatches = Array.from(
    clause.matchAll(
      /\b(left|right|up|down|leftwards|rightwards|upwards|downwards)\b(?:\s+by)?\s*(\d{1,4})?\s*(?:px|pixels?)?/gi,
    ),
  );
  for (const match of directionMatches) {
    const word = match[1].toLowerCase();
    const amount = match[2] ? Number(match[2]) : 20;
    if (word.startsWith("left")) dx -= amount;
    if (word.startsWith("right")) dx += amount;
    if (word.startsWith("up")) dy -= amount;
    if (word.startsWith("down")) dy += amount;
  }
  if (dx === 0 && dy === 0) {
    const reversed = Array.from(
      clause.matchAll(/\b(\d{1,4})\s*(?:px|pixels?)?\s+(left|right|up|down)\b/gi),
    );
    for (const match of reversed) {
      const amount = Number(match[1]);
      const word = match[2].toLowerCase();
      if (word === "left") dx -= amount;
      if (word === "right") dx += amount;
      if (word === "up") dy -= amount;
      if (word === "down") dy += amount;
    }
  }

  const moveIntent = /\b(?:move|shift|nudge|push|drag|reposition)\b/i.test(clause);
  if (Object.keys(patch).length > 0) {
    add(state, "Update layers", describeTarget(target), {
      type: "update-target",
      target,
      patch,
    });
    state.lastTarget = { kind: "selection" };
    state.hasPendingLast = false;
    state.pendingSelection = true;
  } else if (!moveIntent && !/\b(?:resize|scale)\b/i.test(clause)) {
    return false;
  }

  if (moveIntent && dx === 0 && dy === 0 && /\b(?:center|centre|middle)\b/i.test(clause)) {
    add(state, "Align layers", `${describeTarget(target)} → center of page`, {
      type: "align",
      mode: "hcenter",
      target,
      toPage: true,
    });
    add(state, "Align layers", `${describeTarget(target)} → vertical center of page`, {
      type: "align",
      mode: "vcenter",
      target,
      toPage: true,
    });
    state.lastTarget = { kind: "selection" };
    state.hasPendingLast = false;
    state.pendingSelection = true;
    return true;
  }

  if (moveIntent) {
    const absPos = parsePosition(clause);
    if (dx !== 0 || dy !== 0) {
      add(state, "Move layers", `${describeTarget(target)} · Δ ${round(dx)}, ${round(dy)} px`, {
        type: "move-target",
        target,
        dx: round(dx),
        dy: round(dy),
      });
      state.lastTarget = { kind: "selection" };
      state.hasPendingLast = false;
      state.pendingSelection = true;
    } else if (absPos) {
      add(state, "Move layers", `${describeTarget(target)} → ${round(absPos.x)}, ${round(absPos.y)}`, {
        type: "move-target",
        target,
        x: round(absPos.x),
        y: round(absPos.y),
      });
      state.lastTarget = { kind: "selection" };
      state.hasPendingLast = false;
      state.pendingSelection = true;
    } else if (!touched) {
      state.notes.push("Say how far or where to move, for example “move right 40” or “move to 100, 200”.");
    }
    return true;
  }

  if (/\b(?:resize|scale)\b/i.test(clause) && !touched) {
    state.notes.push("Give a size like “resize to 320x180” or “width 320”.");
    return true;
  }

  return touched;
}

/* -------------------------------------------------------------------------- */
/* Public planner                                                              */
/* -------------------------------------------------------------------------- */

function finalizePlan(
  drafts: AgentDraft[],
  summary: string,
  notes: string[],
  source: AgentPlan["source"],
): AgentPlan {
  const tasks: AgentTask[] = drafts.slice(0, MAX_AGENT_TASKS).map((draft, index) => ({
    id: `task-${index + 1}`,
    ...draft,
  }));
  return {
    summary,
    tasks,
    ...(notes.length > 0 ? { notes: notes.slice(0, 6) } : {}),
    source,
  };
}

/** Builds a safe local plan from a prompt and the current document summary. */
export function createLocalPlan(
  prompt: string,
  context: AgentContext,
  approvedBrief?: DesignBrief | null,
): AgentPlan {
  const trimmed = prompt.trim().slice(0, MAX_PROMPT_LENGTH);
  if (!trimmed) {
    return {
      summary: "Describe the design you want to create or edit.",
      tasks: [],
      source: "local",
    };
  }

  const designPlan = buildDesignPlan(trimmed, context, approvedBrief);
  if (designPlan) return designPlan;

  const state: PlanState = {
    context,
    drafts: [],
    notes: [],
    hasPendingLast: false,
    pendingSelection: false,
    pendingPageRename: false,
    lastClauseCreated: false,
    createdCount: 0,
  };

  const clauses = splitClauses(trimmed);
  for (const rawClause of clauses) {
    const nounOnly =
      /^(?:a|an|\d+|some)\s+(?:[a-z-]+\s+){0,3}(?:qr(?:\s*code)?|barcode|rectangle|square|circle|ellipse|line|text|title|label)\b/i.test(
        rawClause.trim(),
      ) && !/\b(?:add|create|draw|insert|place|put|make|build|move|set|change|turn|delete|remove|select|align|group)\b/i.test(rawClause);
    const clause =
      nounOnly && state.lastClauseCreated ? `add ${rawClause}` : rawClause;
    const createdBefore = state.drafts.filter((draft) =>
      draft.action.type.startsWith("create-"),
    ).length;
    state.lastClauseCreated = false;

    if (handleDocumentClause(clause, state)) {
      state.lastClauseCreated = false;
      continue;
    }

    if (handlePagesClause(clause, state)) {
      state.lastClauseCreated = false;
      continue;
    }

    if (handlePageClause(clause, state)) {
      state.lastClauseCreated = false;
      continue;
    }

    if (handleCreateClause(clause, state)) {
      const createdAfter = state.drafts.filter((draft) =>
        draft.action.type.startsWith("create-"),
      ).length;
      state.lastClauseCreated = createdAfter > createdBefore;
      continue;
    }
    state.lastClauseCreated = false;
    if (handleSelectClause(clause, state)) continue;
    if (handleAlignClause(clause, state)) continue;
    if (handleArrangeClause(clause, state)) continue;
    if (handleReorderClause(clause, state)) continue;
    if (handleDuplicateClause(clause, state)) continue;
    if (handleDeleteClause(clause, state)) continue;
    if (handleUpdateClause(clause, state)) continue;

    skipNote(state, clause);
  }

  if (state.drafts.length === 0) {
    return {
      summary: "No matching design tasks found.",
      tasks: [],
      notes: [
        ...state.notes,
        "Try prompts like “Create a VectorPilot launch poster with the title ‘Launch Day’”, “Add a red rectangle 240x160 at 100, 120”, “Make the selected layers blue”, or “Add a QR code for https://vectorpilot.app”.",
      ].slice(0, 6),
      source: "local",
    };
  }

  const createCount = state.drafts.filter((draft) =>
    draft.action.type.startsWith("create-"),
  ).length;
  const editCount = state.drafts.length - createCount;
  const summaryParts: string[] = [];
  if (createCount > 0) {
    summaryParts.push(`Add ${createCount} ${createCount === 1 ? "layer" : "layers"}`);
  }
  if (editCount > 0) {
    summaryParts.push(`${editCount} edit${editCount === 1 ? "" : "s"}`);
  }

  return finalizePlan(
    state.drafts,
    summaryParts.join(" · ") || "Design plan",
    state.notes,
    "local",
  );
}

export function taskSummary(plan: AgentPlan): string {
  if (plan.tasks.length === 0) return "No tasks";
  return `${plan.tasks.length} ${plan.tasks.length === 1 ? "task" : "tasks"}`;
}

export const PLANNER_EXAMPLES: string[] = [
  "Create a VectorPilot launch poster with the title “Launch Day” and subtitle “A new chapter starts here”.",
  "Design a dark blue square social post for a summer sale with a “Shop now” button.",
  "Make an invitation with the title “Maya & Arjun” in cream and serif type.",
  "Add a red rectangle 320x180 at 100, 120, then duplicate it to the right with a 40px gap.",
  "Select all text layers and make them white, bold and centered.",
  "Add a QR code for https://vectorpilot.app at the bottom right and a barcode 590123412345 as EAN-13.",
  "Create a business card for Jane Doe, Creative Director, with email jane@studio.com.",
  "Distribute the selected layers horizontally, then align them to the top.",
  "Set the page to portrait, make the background cream, and add a title saying \"Hello\".",
  "Rename the title to \"Hero\" and resize it to 640x200.",
  "Align the title to the center of the page, then bring the card to the front.",
  "Add a page and rename it to \"Cover\".",
  "Rename this document to \"Launch Kit\".",
];
