/**
 * Deterministic quality validation and selective correction for AI plans.
 *
 * The validator simulates the plan geometry without a browser, checks bounds,
 * text fitting, contrast, overlaps, invalid dimensions, missing assets/fonts,
 * placeholder content and user facts, then applies targeted corrections so the
 * plan can be applied as one clean undo step. Anything it cannot safely fix is
 * returned as an error/warning for the UI and optional reviewer.
 */

import { encodeBarcode, validateQrContent } from "@/lib/editor/codes";
import { MAX_PAGE_SIZE, MIN_PAGE_SIZE } from "@/lib/editor/page-presets";
import { TEXT_FONT_OPTIONS } from "@/lib/editor/text";
import type { QrErrorCorrection } from "@/lib/editor/types";
import { normalizeFontFamily, sanitizeAgentAction } from "./actions";
import {
  contrastRatio,
  ensureContrast,
  minimumContrast,
  mixColors,
} from "./color-intelligence";
import type { DesignContent } from "./content";
import type { DesignIntent } from "./design-intent";
import { fitTextBlock, measureTextBlock } from "./typography";
import {
  MAX_AGENT_TASKS,
  type AgentAction,
  type AgentQualityIssue,
  type AgentQualityReport,
  type AgentTask,
} from "./types";

export type QualityCheckInput = {
  tasks: AgentTask[];
  width: number;
  height: number;
  background: string;
  intent?: DesignIntent | null;
  content?: DesignContent | null;
};

export type QualityCheckOutcome = {
  tasks: AgentTask[];
  report: AgentQualityReport;
};

type Box = { x: number; y: number; width: number; height: number };

type Placed = {
  task: AgentTask;
  kind: "text" | "qr" | "barcode" | "image";
  box: Box;
  name: string;
  contrastBackground?: string;
};

type FillShape = {
  box: Box;
  fill: string;
  opacity: number;
};

type TextAction = Extract<AgentAction, { type: "create-text" }>;

const KNOWN_FONT_STACKS = new Set(
  TEXT_FONT_OPTIONS.map((option) => option.stack),
);

const BLEED_NAME =
  /(orb|glow|halo|backdrop|confetti|badge|festival arch|accent disc|corner accent|accent block|soft corner motif|product stage|hero motif)/i;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function cloneTasks(tasks: AgentTask[]): AgentTask[] {
  return JSON.parse(JSON.stringify(tasks)) as AgentTask[];
}

function isBleedShape(action: AgentAction): boolean {
  if (
    action.type !== "create-rect" &&
    action.type !== "create-ellipse" &&
    action.type !== "create-polygon" &&
    action.type !== "create-star"
  ) {
    return false;
  }
  return typeof action.name === "string" && BLEED_NAME.test(action.name);
}

function containsPoint(box: Box, px: number, py: number): boolean {
  return (
    px >= box.x &&
    px <= box.x + box.width &&
    py >= box.y &&
    py <= box.y + box.height
  );
}

function intersection(a: Box, b: Box): { width: number; height: number } {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return {
    width: Math.max(0, width),
    height: Math.max(0, height),
  };
}

function clampBoxToCanvas(
  box: Box,
  width: number,
  height: number,
  minimum = 1,
): { box: Box; changed: boolean } {
  let changed = false;
  let w = Math.max(minimum, Math.min(box.width, width));
  let h = Math.max(minimum, Math.min(box.height, height));
  if (w !== box.width || h !== box.height) changed = true;
  let x = clamp(box.x, 0, Math.max(0, width - w));
  let y = clamp(box.y, 0, Math.max(0, height - h));
  if (x !== box.x || y !== box.y) changed = true;
  if (width < minimum) {
    w = width;
    x = 0;
  }
  if (height < minimum) {
    h = height;
    y = 0;
  }
  return { box: { x, y, width: w, height: h }, changed };
}

export function validateAndCorrectPlan(
  input: QualityCheckInput,
): QualityCheckOutcome {
  const issues: AgentQualityIssue[] = [];
  const corrections: string[] = [];
  const placed: Placed[] = [];
  const filledShapes: FillShape[] = [];
  const imagesBefore: Box[] = [];
  const processed: AgentTask[] = [];
  const cloned = cloneTasks(input.tasks);
  let artboard = {
    width: clamp(Math.round(input.width), MIN_PAGE_SIZE, MAX_PAGE_SIZE),
    height: clamp(Math.round(input.height), MIN_PAGE_SIZE, MAX_PAGE_SIZE),
    background: input.background,
  };
  let minContrast: number | null = null;
  let outOfBoundsFinal = 0;

  const recordFix = (
    code: string,
    message: string,
    task: AgentTask,
    suggestion?: string,
  ) => {
    corrections.push(message);
    issues.push({
      code,
      severity: "info",
      message,
      taskIds: [task.id],
      autoFixed: true,
      source: "deterministic",
      ...(suggestion ? { suggestion } : {}),
    });
  };

  for (const rawTask of cloned) {
    if (!rawTask || typeof rawTask !== "object") continue;
    // Font stacks that are not bundled are dropped by the sanitizer; surface
    // them as an actionable warning before sanitizing so the fallback is clear.
    const rawAction = rawTask.action as unknown as Record<string, unknown> | null;
    if (
      rawAction &&
      rawAction.type === "create-text" &&
      typeof rawAction.fontFamily === "string" &&
      rawAction.fontFamily.trim().length > 0 &&
      !normalizeFontFamily(rawAction.fontFamily)
    ) {
      const requested = rawAction.fontFamily.trim().slice(0, 80);
      issues.push({
        code: "missing-font",
        severity: "warning",
        message: `Font "${requested}" is not bundled; the default font stack will be used.`,
        taskIds: [rawTask.id],
        suggestion: "Choose a bundled font in the inspector or install the font locally.",
        source: "deterministic",
      });
    }
    const sanitized = sanitizeAgentAction(rawTask.action);
    if (!sanitized) {
      corrections.push(`Removed invalid action from "${rawTask.title}".`);
      issues.push({
        code: "invalid-action",
        severity: "info",
        message: `Removed an invalid action from "${rawTask.title}".`,
        taskIds: [rawTask.id],
        autoFixed: true,
        source: "deterministic",
      });
      continue;
    }
    const task: AgentTask = {
      ...rawTask,
      title: rawTask.title || "Design task",
      detail: rawTask.detail || "",
      action: sanitized,
    };
    const action = task.action;

    if (action.type === "set-page") {
      let width = action.width ?? artboard.width;
      let height = action.height ?? artboard.height;
      let changed = false;
      if (
        !Number.isFinite(width) ||
        width < MIN_PAGE_SIZE ||
        width > MAX_PAGE_SIZE ||
        width < 120
      ) {
        width = clamp(
          Number.isFinite(width) ? Math.round(width) : artboard.width,
          Math.max(120, MIN_PAGE_SIZE),
          MAX_PAGE_SIZE,
        );
        changed = true;
      }
      if (
        !Number.isFinite(height) ||
        height < MIN_PAGE_SIZE ||
        height > MAX_PAGE_SIZE ||
        height < 120
      ) {
        height = clamp(
          Number.isFinite(height) ? Math.round(height) : artboard.height,
          Math.max(120, MIN_PAGE_SIZE),
          MAX_PAGE_SIZE,
        );
        changed = true;
      }
      if (changed || action.width !== width || action.height !== height) {
        action.width = width;
        action.height = height;
        if (changed) {
          recordFix(
            "invalid-dimensions",
            `Adjusted page size to ${width} × ${height} px within supported limits.`,
            task,
          );
        }
      }
      artboard = {
        width,
        height,
        background: action.background ?? artboard.background,
      };
      processed.push(task);
      continue;
    }

    if (
      action.type === "create-rect" ||
      action.type === "create-ellipse" ||
      action.type === "create-polygon" ||
      action.type === "create-star"
    ) {
      const defaultSize = Math.min(artboard.width, artboard.height) * 0.14;
      const width = action.width ?? defaultSize;
      const height = action.height ?? defaultSize;
      const x = action.x ?? (artboard.width - width) / 2;
      const y = action.y ?? (artboard.height - height) / 2;
      const original: Box = { x, y, width, height };
      const bleed = isBleedShape(action);
      const clamped = bleed
        ? { box: original, changed: false }
        : clampBoxToCanvas(original, artboard.width, artboard.height);
      if (clamped.changed) {
        action.x = round2(clamped.box.x);
        action.y = round2(clamped.box.y);
        action.width = round2(clamped.box.width);
        action.height = round2(clamped.box.height);
        recordFix(
          "out-of-bounds",
          `Moved "${action.name ?? task.title}" inside the ${artboard.width} × ${artboard.height} px canvas.`,
          task,
        );
      } else {
        if (action.x === undefined) action.x = round2(original.x);
        if (action.y === undefined) action.y = round2(original.y);
        if (action.width === undefined) action.width = round2(original.width);
        if (action.height === undefined) action.height = round2(original.height);
      }
      const box = clamped.box;
      if (
        !bleed &&
        (box.x < -0.5 ||
          box.y < -0.5 ||
          box.x + box.width > artboard.width + 0.5 ||
          box.y + box.height > artboard.height + 0.5)
      ) {
        outOfBoundsFinal += 1;
      }
      const fill = "fill" in action ? action.fill : undefined;
      const opacity = "opacity" in action ? action.opacity ?? 1 : 1;
      if (fill && opacity > 0.05) {
        filledShapes.push({
          box,
          fill,
          opacity: clamp(opacity, 0, 1),
        });
      }
      processed.push(task);
      continue;
    }

    if (action.type === "create-line") {
      const original = {
        x1: action.x1 ?? 0,
        y1: action.y1 ?? 0,
        x2: action.x2 ?? artboard.width,
        y2: action.y2 ?? 0,
      };
      const bleed = typeof action.name === "string" && BLEED_NAME.test(action.name);
      const x1 = bleed ? original.x1 : clamp(original.x1, 0, artboard.width);
      const x2 = bleed ? original.x2 : clamp(original.x2, 0, artboard.width);
      const y1 = bleed ? original.y1 : clamp(original.y1, 0, artboard.height);
      const y2 = bleed ? original.y2 : clamp(original.y2, 0, artboard.height);
      if (x1 !== original.x1 || x2 !== original.x2 || y1 !== original.y1 || y2 !== original.y2) {
        action.x1 = round2(x1);
        action.x2 = round2(x2);
        action.y1 = round2(y1);
        action.y2 = round2(y2);
        recordFix(
          "out-of-bounds",
          `Clipped "${action.name ?? task.title}" to the canvas edges.`,
          task,
        );
      } else {
        if (action.x1 === undefined) action.x1 = round2(x1);
        if (action.y1 === undefined) action.y1 = round2(y1);
        if (action.x2 === undefined) action.x2 = round2(x2);
        if (action.y2 === undefined) action.y2 = round2(y2);
      }
      processed.push(task);
      continue;
    }

    if (action.type === "create-text") {
      processText(
        task,
        action,
        artboard,
        filledShapes,
        imagesBefore,
        issues,
        corrections,
        placed,
      );
      processed.push(task);
      const last = placed[placed.length - 1];
      if (last && last.task === task) {
        const fill = action.fill ?? "#111827";
        const bg = last.contrastBackground ?? artboard.background;
        const ratio = contrastRatio(fill, bg);
        minContrast = minContrast === null ? ratio : Math.min(minContrast, ratio);
      }
      continue;
    }

    if (action.type === "create-qr") {
      const size = action.size ?? 184;
      const x = action.x ?? (artboard.width - size) / 2;
      const y = action.y ?? (artboard.height - size) / 2;
      const original: Box = { x, y, width: size, height: size };
      const clamped = clampBoxToCanvas(
        original,
        artboard.width,
        artboard.height,
        64,
      );
      if (clamped.changed) {
        action.x = round2(clamped.box.x);
        action.y = round2(clamped.box.y);
        action.size = round2(clamped.box.width);
        recordFix(
          "out-of-bounds",
          `Fitted QR code inside the ${artboard.width} × ${artboard.height} px canvas.`,
          task,
        );
      } else {
        if (action.x === undefined) action.x = round2(original.x);
        if (action.y === undefined) action.y = round2(original.y);
        if (action.size === undefined) action.size = round2(size);
      }
      const level: QrErrorCorrection = action.errorCorrection ?? "M";
      const err = validateQrContent(action.data, level);
      if (err) {
        corrections.push(`Removed QR code with invalid content: ${err}`);
        issues.push({
          code: "invalid-qr",
          severity: "info",
          message: `Removed QR code with invalid content (${err}).`,
          taskIds: [task.id],
          autoFixed: true,
          source: "deterministic",
        });
        continue;
      }
      const fill = action.fill ?? "#111827";
      const background = action.background ?? "#ffffff";
      if (contrastRatio(fill, background) < 4.5) {
        const nextBg = "#ffffff";
        const nextFill = ensureContrast(fill, nextBg, 4.5);
        action.background = nextBg;
        action.fill = nextFill;
        recordFix(
          "contrast",
          "Adjusted QR code colours for reliable scanning contrast.",
          task,
        );
      }
      const box: Box = {
        x: action.x ?? original.x,
        y: action.y ?? original.y,
        width: action.size ?? size,
        height: action.size ?? size,
      };
      if (
        box.x < -0.5 ||
        box.y < -0.5 ||
        box.x + box.width > artboard.width + 0.5 ||
        box.y + box.height > artboard.height + 0.5
      ) {
        outOfBoundsFinal += 1;
      }
      placed.push({
        task,
        kind: "qr",
        box,
        name: action.name ?? "QR code",
      });
      processed.push(task);
      continue;
    }

    if (action.type === "create-barcode") {
      const width = action.width ?? 280;
      const height = action.height ?? 112;
      const x = action.x ?? (artboard.width - width) / 2;
      const y = action.y ?? (artboard.height - height) / 2;
      const original: Box = { x, y, width, height };
      const clamped = clampBoxToCanvas(
        original,
        artboard.width,
        artboard.height,
        48,
      );
      if (clamped.changed) {
        action.x = round2(clamped.box.x);
        action.y = round2(clamped.box.y);
        action.width = round2(clamped.box.width);
        action.height = round2(clamped.box.height);
        recordFix(
          "out-of-bounds",
          `Fitted barcode inside the ${artboard.width} × ${artboard.height} px canvas.`,
          task,
        );
      } else {
        if (action.x === undefined) action.x = round2(original.x);
        if (action.y === undefined) action.y = round2(original.y);
        if (action.width === undefined) action.width = round2(width);
        if (action.height === undefined) action.height = round2(height);
      }
      const format = action.format ?? "code128";
      const encoded = encodeBarcode(action.data, format);
      if (!encoded.ok) {
        corrections.push(`Removed barcode with invalid data: ${encoded.error}`);
        issues.push({
          code: "invalid-barcode",
          severity: "info",
          message: `Removed barcode with invalid data (${encoded.error}).`,
          taskIds: [task.id],
          autoFixed: true,
          source: "deterministic",
        });
        continue;
      }
      const fill = action.fill ?? "#111827";
      const background = action.background ?? "#ffffff";
      if (contrastRatio(fill, background) < 4.5) {
        action.background = "#ffffff";
        action.fill = ensureContrast(fill, "#ffffff", 4.5);
        recordFix(
          "contrast",
          "Adjusted barcode colours for reliable scanning contrast.",
          task,
        );
      }
      const box: Box = {
        x: action.x ?? original.x,
        y: action.y ?? original.y,
        width: action.width ?? width,
        height: action.height ?? height,
      };
      if (
        box.x < -0.5 ||
        box.y < -0.5 ||
        box.x + box.width > artboard.width + 0.5 ||
        box.y + box.height > artboard.height + 0.5
      ) {
        outOfBoundsFinal += 1;
      }
      placed.push({
        task,
        kind: "barcode",
        box,
        name: action.name ?? "Barcode",
      });
      processed.push(task);
      continue;
    }

    if (action.type === "create-image") {
      if (!action.src) {
        corrections.push(
          `Dropped image layer "${action.name ?? task.title}" because no generated asset was attached.`,
        );
        issues.push({
          code: "missing-asset",
          severity: "info",
          message:
            "Dropped an image layer because no generated asset was attached.",
          taskIds: [task.id],
          autoFixed: true,
          source: "deterministic",
        });
        continue;
      }
      const defaultSide = Math.min(artboard.width, artboard.height) * 0.5;
      const width = action.width ?? defaultSide;
      const height = action.height ?? defaultSide;
      const x = action.x ?? (artboard.width - width) / 2;
      const y = action.y ?? (artboard.height - height) / 2;
      const original: Box = { x, y, width, height };
      const clamped = clampBoxToCanvas(original, artboard.width, artboard.height);
      if (clamped.changed) {
        action.x = round2(clamped.box.x);
        action.y = round2(clamped.box.y);
        action.width = round2(clamped.box.width);
        action.height = round2(clamped.box.height);
        recordFix(
          "out-of-bounds",
          `Fitted image layer "${action.name ?? task.title}" inside the canvas.`,
          task,
        );
      } else {
        if (action.x === undefined) action.x = round2(original.x);
        if (action.y === undefined) action.y = round2(original.y);
        if (action.width === undefined) action.width = round2(width);
        if (action.height === undefined) action.height = round2(height);
      }
      const box: Box = {
        x: action.x ?? original.x,
        y: action.y ?? original.y,
        width: action.width ?? width,
        height: action.height ?? height,
      };
      if (
        box.x < -0.5 ||
        box.y < -0.5 ||
        box.x + box.width > artboard.width + 0.5 ||
        box.y + box.height > artboard.height + 0.5
      ) {
        outOfBoundsFinal += 1;
      }
      imagesBefore.push(box);
      placed.push({
        task,
        kind: "image",
        box,
        name: action.name ?? "Image",
      });
      processed.push(task);
      continue;
    }

    processed.push(task);
  }

  // Enforce the task cap after corrections.
  let finalTasks = processed;
  if (processed.length > MAX_AGENT_TASKS) {
    const kept = processed.slice(0, MAX_AGENT_TASKS);
    const removed = processed.length - kept.length;
    finalTasks = kept;
    const keptSet = new Set(kept.map((task) => task.id));
    corrections.push(
      `Trimmed ${removed} trailing task${removed === 1 ? "" : "s"} to respect the ${MAX_AGENT_TASKS}-task plan limit.`,
    );
    issues.push({
      code: "task-limit",
      severity: "info",
      message: `Plan had ${removed} extra task${removed === 1 ? "" : "s"}; kept the first ${MAX_AGENT_TASKS}.`,
      autoFixed: true,
      source: "deterministic",
    });
    for (let index = placed.length - 1; index >= 0; index -= 1) {
      if (!keptSet.has(placed[index].task.id)) placed.splice(index, 1);
    }
  }
  return finalizeReport({
    tasks: finalTasks,
    placed,
    issues,
    corrections,
    artboard,
    minContrast,
    outOfBoundsFinal,
    intent: input.intent ?? null,
    content: input.content ?? null,
  });
}

function processText(
  task: AgentTask,
  action: TextAction,
  artboard: { width: number; height: number; background: string },
  filledShapes: FillShape[],
  imagesBefore: Box[],
  issues: AgentQualityIssue[],
  corrections: string[],
  placed: Placed[],
): void {
  const name = action.name ?? "Text layer";
  const weight = action.fontWeight ?? 400;
  const family = action.fontFamily ?? "Inter, sans-serif";
  const lineHeight = action.lineHeight ?? 1.2;
  const baseSize = clamp(action.fontSize ?? 48, 4, 500);
  const originalWidth = clamp(action.width ?? 520, 24, Math.max(24, artboard.width));
  const originalX =
    action.x ?? (artboard.width - originalWidth) / 2;
  const originalY =
    action.y ?? (artboard.height - baseSize * 1.25) / 2;
  const originalHeight = measureTextBlock(action.text, originalWidth, {
    fontSize: baseSize,
    fontWeight: weight,
    fontFamily: family,
    lineHeight,
  }).height;
  const originalBox: Box = {
    x: originalX,
    y: originalY,
    width: originalWidth,
    height: originalHeight,
  };
  const outBefore =
    originalBox.x < -0.5 ||
    originalBox.y < -0.5 ||
    originalBox.width < 24 - 0.5 ||
    originalBox.x + originalBox.width > artboard.width + 0.5 ||
    originalBox.y + originalBox.height > artboard.height + 0.5;

  let x = originalX;
  let y = originalY;
  let width = originalWidth;
  let fontSize = baseSize;
  let text = action.text;
  let changed = false;

  if (x < 0) {
    x = 0;
    changed = true;
  }
  if (width > artboard.width - x) {
    width = Math.max(24, artboard.width - x);
    if (x + width > artboard.width) x = Math.max(0, artboard.width - width);
    changed = true;
  }
  if (y < 0) {
    y = 0;
    changed = true;
  }
  if (y > artboard.height - 4) {
    y = Math.max(0, artboard.height - 4);
    changed = true;
  }

  let fit = fitTextBlock({
    text,
    width,
    maxHeight: Math.max(8, artboard.height - y),
    baseSize: fontSize,
    minSize: Math.min(fontSize, 8),
    absoluteMinSize: 4,
    fontWeight: weight,
    fontFamily: family,
    lineHeight,
  });
  if (fit.height > artboard.height - y + 0.5) {
    y = 0;
    fit = fitTextBlock({
      text,
      width,
      maxHeight: artboard.height,
      baseSize: fontSize,
      minSize: Math.min(fontSize, 8),
      absoluteMinSize: 4,
      fontWeight: weight,
      fontFamily: family,
      lineHeight,
    });
    changed = true;
  }
  let guard = 0;
  while (fit.height > artboard.height + 0.5 && text.length > 8 && guard < 24) {
    text = text.slice(0, Math.max(4, Math.floor(text.length * 0.86)));
    fit = fitTextBlock({
      text,
      width,
      maxHeight: artboard.height,
      baseSize: fontSize,
      minSize: Math.min(fontSize, 8),
      absoluteMinSize: 4,
      fontWeight: weight,
      fontFamily: family,
      lineHeight,
    });
    y = 0;
    changed = true;
    guard += 1;
  }
  if (fit.fontSize !== fontSize) {
    fontSize = fit.fontSize;
    changed = true;
  }
  const finalHeight = Math.max(1, fit.height);

  if (changed || outBefore) {
    action.x = round2(x);
    action.y = round2(y);
    action.width = round2(width);
    action.fontSize = fontSize;
    if (text !== action.text) action.text = text;
    if (changed || outBefore) {
      const message = `Fitted "${name}" inside the ${artboard.width} × ${artboard.height} px canvas.`;
      corrections.push(message);
      issues.push({
        code: "out-of-bounds",
        severity: "info",
        message,
        taskIds: [task.id],
        autoFixed: true,
        source: "deterministic",
      });
    }
  } else {
    if (action.x === undefined) action.x = round2(x);
    if (action.y === undefined) action.y = round2(y);
    if (action.width === undefined) action.width = round2(width);
    if (action.fontSize === undefined) action.fontSize = fontSize;
  }

  const box: Box = { x, y, width, height: finalHeight };
  const centerX = x + width / 2;
  const centerY = y + finalHeight / 2;
  let background = artboard.background;
  for (const shape of filledShapes) {
    if (
      shape.opacity > 0.05 &&
      containsPoint(shape.box, centerX, centerY)
    ) {
      background = mixColors(background, shape.fill, shape.opacity);
    }
  }
  const fill = action.fill ?? "#111827";
  const required = minimumContrast(fontSize, weight);
  if (contrastRatio(fill, background) < required - 0.05) {
    const adjusted = ensureContrast(fill, background, required);
    action.fill = adjusted;
    const message = `Adjusted "${name}" text colour for contrast (${contrastRatio(fill, background).toFixed(2)} → ${contrastRatio(adjusted, background).toFixed(2)}).`;
    corrections.push(message);
    issues.push({
      code: "contrast",
      severity: "info",
      message,
      taskIds: [task.id],
      autoFixed: true,
      source: "deterministic",
    });
  }

  for (const imageBox of imagesBefore) {
    const overlap = intersection(imageBox, box);
    if (overlap.width > 2 && overlap.height > 2) {
      issues.push({
        code: "text-over-image",
        severity: "warning",
        message: `Text "${name}" overlaps a generated image layer; check legibility or move it.`,
        taskIds: [task.id],
        suggestion: "Move the image or add a solid panel behind the text.",
        source: "deterministic",
      });
      break;
    }
  }

  if (action.fontFamily && !KNOWN_FONT_STACKS.has(action.fontFamily)) {
    issues.push({
      code: "missing-font",
      severity: "warning",
      message: `Font "${action.fontFamily}" is not bundled; the browser fallback stack will be used.`,
      taskIds: [task.id],
      suggestion: "Choose a bundled font in the inspector or install the font locally.",
      source: "deterministic",
    });
  }
  if (
    /[\u0b80-\u0bff]/.test(action.text) &&
    !issues.some((issue) => issue.code === "font-fallback")
  ) {
    issues.push({
      code: "font-fallback",
      severity: "warning",
      message:
        "Tamil text uses the system fallback font; install a Tamil font in the Fonts dialog for consistent canvas and export rendering.",
      suggestion: "Install a Tamil font in the studio Fonts dialog.",
      source: "deterministic",
    });
  }

  placed.push({
    task,
    kind: "text",
    box,
    name,
    contrastBackground: background,
  });
}

type FinalizeInput = {
  tasks: AgentTask[];
  placed: Placed[];
  issues: AgentQualityIssue[];
  corrections: string[];
  artboard: { width: number; height: number; background: string };
  minContrast: number | null;
  outOfBoundsFinal: number;
  intent: DesignIntent | null;
  content: DesignContent | null;
};

function finalizeReport(input: FinalizeInput): QualityCheckOutcome {
  const {
    tasks,
    placed,
    issues,
    corrections,
    artboard,
    intent,
    content,
  } = input;
  let minContrast = input.minContrast;

  const failedPairs = new Set<string>();
  let guard = 0;
  while (guard < 40) {
    guard += 1;
    let resolved = false;
    for (let i = 0; i < placed.length && !resolved; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        const first = placed[i];
        const second = placed[j];
        const key = `${first.task.id}|${second.task.id}`;
        if (failedPairs.has(key)) continue;
        const overlap = intersection(first.box, second.box);
        if (overlap.width <= 1 || overlap.height <= 1) continue;

        const action = second.task.action;
        const canMoveSecond =
          "y" in action && typeof action.y === "number";
        const shiftDown = first.box.y + first.box.height + 2 - second.box.y;
        if (
          canMoveSecond &&
          shiftDown > 0 &&
          second.box.y + second.box.height + shiftDown <=
            artboard.height - 0.5
        ) {
          action.y = round2(second.box.y + shiftDown);
          second.box = { ...second.box, y: second.box.y + shiftDown };
          const message = `Moved "${second.name}" below "${first.name}" to remove an overlap.`;
          corrections.push(message);
          issues.push({
            code: "overlap",
            severity: "info",
            message,
            taskIds: [first.task.id, second.task.id],
            autoFixed: true,
            source: "deterministic",
          });
          resolved = true;
          break;
        }

        const shiftUp = second.box.y - 2 - (first.box.y + first.box.height);
        const firstAction = first.task.action;
        if (
          shiftUp < 0 &&
          first.box.y + shiftUp >= 0.5 &&
          "y" in firstAction &&
          typeof firstAction.y === "number"
        ) {
          firstAction.y = round2(first.box.y + shiftUp);
          first.box = { ...first.box, y: first.box.y + shiftUp };
          const message = `Moved "${first.name}" up to remove an overlap with "${second.name}".`;
          corrections.push(message);
          issues.push({
            code: "overlap",
            severity: "info",
            message,
            taskIds: [first.task.id, second.task.id],
            autoFixed: true,
            source: "deterministic",
          });
          resolved = true;
          break;
        }

        if (
          second.kind === "text" &&
          action.type === "create-text"
        ) {
          const currentSize = action.fontSize ?? 48;
          const nextSize = Math.max(4, Math.floor(currentSize * 0.86));
          if (nextSize < currentSize) {
            const measured = measureTextBlock(
              action.text,
              action.width ?? second.box.width,
              {
                fontSize: nextSize,
                fontWeight: action.fontWeight ?? 400,
                fontFamily: action.fontFamily ?? "Inter, sans-serif",
                lineHeight: action.lineHeight ?? 1.2,
              },
            );
            action.fontSize = nextSize;
            second.box = { ...second.box, height: Math.max(1, measured.height) };
            const message = `Reduced "${second.name}" font size to remove an overlap with "${first.name}".`;
            corrections.push(message);
            issues.push({
              code: "overlap",
              severity: "info",
              message,
              taskIds: [first.task.id, second.task.id],
              autoFixed: true,
              source: "deterministic",
            });
            resolved = true;
            break;
          }
        }
        failedPairs.add(key);
      }
    }
    if (!resolved) break;
  }

  // Recheck unresolved overlaps.
  let overlaps = 0;
  for (let i = 0; i < placed.length; i += 1) {
    for (let j = i + 1; j < placed.length; j += 1) {
      const overlap = intersection(placed[i].box, placed[j].box);
      if (overlap.width > 1 && overlap.height > 1) {
        overlaps += 1;
        issues.push({
          code: "overlap",
          severity: "error",
          message: `"${placed[i].name}" overlaps "${placed[j].name}" and could not be repositioned automatically.`,
          taskIds: [placed[i].task.id, placed[j].task.id],
          suggestion: "Select one of the layers and move or resize it in the inspector.",
          source: "deterministic",
        });
      }
    }
  }

  const textEntries = placed.filter((entry) => entry.kind === "text");
  const textLayers = textEntries.length;
  if (textLayers === 0) {
    issues.push({
      code: "missing-content",
      severity: "error",
      message: "The generated plan contains no editable text layers.",
      suggestion: "Regenerate the design or add a text layer manually.",
      source: "deterministic",
    });
  }

  // Alignment sanity check for explicitly centred semantic text layers.
  const centredNames = new Set([
    "Headline",
    "Subtitle",
    "Details",
    "Contact details",
  ]);
  for (const entry of textEntries) {
    const action = entry.task.action;
    if (
      action.type !== "create-text" ||
      action.align !== "center" ||
      !centredNames.has(entry.name)
    ) {
      continue;
    }
    const centre = entry.box.x + entry.box.width / 2;
    if (Math.abs(centre - artboard.width / 2) > artboard.width * 0.08) {
      issues.push({
        code: "alignment",
        severity: "warning",
        message: `Centred text "${entry.name}" is noticeably off-centre.`,
        taskIds: [entry.task.id],
        suggestion: "Centre the layer on the artboard or switch it to left alignment.",
        source: "deterministic",
      });
    }
  }

  // Verify that supplied facts survived into the generated layers.
  const haystackParts: string[] = [];
  for (const task of tasks) {
    const action = task.action;
    if (action.type === "create-text") {
      haystackParts.push(action.text);
    } else if (action.type === "create-qr" || action.type === "create-barcode") {
      haystackParts.push(action.data);
    }
  }
  const haystack = haystackParts
    .join("\n")
    .toLowerCase()
    .replace(/\s+/g, " ");
  const normalize = (value: string) =>
    value.toLowerCase().replace(/\s+/g, " ").trim();
  if (intent && textLayers > 0) {
    const expected: string[] = [];
    if (intent.titleFromPrompt && !intent.title.startsWith("[")) {
      expected.push(intent.title);
    }
    if (intent.subtitleFromPrompt) expected.push(intent.subtitle);
    if (intent.ctaFromPrompt) expected.push(intent.cta);
    expected.push(...intent.contactParts);
    expected.push(...intent.menuItems);
    for (const fact of intent.facts) {
      if (fact.kind === "menu") continue;
      expected.push(fact.value);
    }
    const checked = new Set<string>();
    for (const value of expected) {
      const normalized = normalize(value);
      if (normalized.length < 2 || checked.has(normalized)) continue;
      checked.add(normalized);
      if (!haystack.includes(normalized)) {
        issues.push({
          code: "missing-fact",
          severity: "error",
          message: `Supplied detail "${value.slice(0, 80)}" is missing from the generated layers.`,
          suggestion: "Regenerate the plan or add the detail manually.",
          source: "deterministic",
        });
      }
    }
  }

  // Placeholder reporting.
  const placeholderNotes: string[] = [];
  if (content) placeholderNotes.push(...content.placeholders);
  if (intent) placeholderNotes.push(...intent.placeholderNotes);
  const bracketTokens = new Set<string>();
  for (const task of tasks) {
    if (task.action.type !== "create-text") continue;
    for (const match of task.action.text.matchAll(/\[[^\]]{1,80}\]/g)) {
      bracketTokens.add(match[0]);
    }
  }
  if (placeholderNotes.length > 0 || bracketTokens.size > 0) {
    const summary = Array.from(
      new Set([
        ...placeholderNotes.slice(0, 3),
        ...(bracketTokens.size > 0
          ? [`Editable placeholders: ${Array.from(bracketTokens).slice(0, 5).join(", ")}.`]
          : []),
      ]),
    ).join(" ");
    issues.push({
      code: "placeholder",
      severity: "info",
      message: summary,
      suggestion: "Replace bracketed placeholders with real details before exporting.",
      source: "deterministic",
    });
  }

  if (minContrast !== null) {
    minContrast = Math.round(minContrast * 100) / 100;
  }
  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warnings = issues.filter((issue) => issue.severity === "warning").length;
  const score = Math.max(0, Math.min(100, Math.round(100 - errors * 20 - warnings * 4)));
  const report: AgentQualityReport = {
    score,
    valid: errors === 0,
    issues,
    corrections,
    metrics: {
      tasks: tasks.length,
      textLayers,
      errors,
      warnings,
      minContrast,
      outOfBounds: input.outOfBoundsFinal,
      overlaps,
    },
    attempts: 1,
    reviewerUsed: false,
  };
  return { tasks, report };
}
