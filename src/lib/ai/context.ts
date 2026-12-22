/**
 * Builds the compact document summary sent to the planner. Only layer types,
 * names, bounds and selection are shared — never image data or file contents.
 */

import { shapeBounds } from "@/lib/editor/geometry";
import type { Artboard, Group, Page, Shape, ShapeType } from "@/lib/editor/types";
import { parseColor } from "./actions";
import type { AgentContext, AgentPageSummary, AgentShapeSummary } from "./types";

const MAX_CONTEXT_SHAPES = 500;
const MAX_CONTEXT_GROUPS = 200;
const MAX_CONTEXT_PAGES = 100;
const MAX_COORDINATE = 1_000_000;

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

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Summarizes the current editor document for a planning request. */
export function buildAgentContext(source: {
  documentName: string;
  artboard: Artboard;
  shapes: Shape[];
  selectedIds: string[];
  groups: Group[];
  pages?: Page[];
  activePageId?: string;
}): AgentContext {
  let chosen = source.shapes;

  if (chosen.length > MAX_CONTEXT_SHAPES) {
    const selected = new Set(source.selectedIds);
    const keep = new Set<string>();

    for (const shape of chosen.slice(0, 80)) keep.add(shape.id);
    for (const shape of chosen) {
      if (selected.has(shape.id)) keep.add(shape.id);
    }
    for (const shape of chosen.slice(-240)) keep.add(shape.id);

    chosen = chosen.filter((shape) => keep.has(shape.id)).slice(-MAX_CONTEXT_SHAPES);
  }

  const shapes: AgentShapeSummary[] = chosen.map((shape) => {
    const bounds = shapeBounds(shape);
    return {
      id: shape.id.slice(0, 120),
      name: shape.name.slice(0, 120),
      type: shape.type,
      ...(shape.groupId ? { groupId: shape.groupId.slice(0, 120) } : {}),
      x: round(bounds.x),
      y: round(bounds.y),
      width: round(bounds.width),
      height: round(bounds.height),
    };
  });

  return {
    documentName: source.documentName.slice(0, 120),
    artboard: {
      width: source.artboard.width,
      height: source.artboard.height,
      background: source.artboard.background,
    },
    shapes,
    selectedIds: source.selectedIds.slice(0, MAX_CONTEXT_SHAPES),
    groups: source.groups.slice(0, MAX_CONTEXT_GROUPS).map((group) => ({
      id: group.id.slice(0, 120),
      name: group.name.slice(0, 120),
    })),
    ...(source.pages && source.pages.length > 0
      ? {
          pages: source.pages.slice(0, MAX_CONTEXT_PAGES).map((page) => ({
            id: page.id.slice(0, 120),
            name: page.name.slice(0, 120),
            shapeCount: page.shapes.length,
          })),
          ...(source.activePageId
            ? { activePageId: source.activePageId.slice(0, 120) }
            : {}),
        }
      : {}),
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Re-validates a planner request context on the server. */
export function sanitizeAgentContext(raw: unknown): AgentContext {
  const record = asRecord(raw);
  const artboardRecord = asRecord(record?.artboard);
  const width = clamp(
    finite(artboardRecord?.width, 1200),
    16,
    10_000,
  );
  const height = clamp(
    finite(artboardRecord?.height, 800),
    16,
    10_000,
  );
  const background =
    typeof artboardRecord?.background === "string"
      ? (parseColor(artboardRecord.background) ?? "#ffffff")
      : "#ffffff";

  const shapes: AgentShapeSummary[] = [];
  if (Array.isArray(record?.shapes)) {
    for (const item of record.shapes.slice(0, MAX_CONTEXT_SHAPES)) {
      const shape = asRecord(item);
      if (!shape || typeof shape.type !== "string") continue;
      if (!(SHAPE_TYPES as string[]).includes(shape.type)) continue;

      const id =
        typeof shape.id === "string" && shape.id.trim()
          ? shape.id.trim().slice(0, 120)
          : `context-shape-${shapes.length + 1}`;
      const name =
        typeof shape.name === "string" && shape.name.trim()
          ? shape.name.trim().slice(0, 120)
          : "Layer";
      const groupId =
        typeof shape.groupId === "string" && shape.groupId.trim()
          ? shape.groupId.trim().slice(0, 120)
          : undefined;

      shapes.push({
        id,
        name,
        type: shape.type as ShapeType,
        ...(groupId ? { groupId } : {}),
        x: clamp(finite(shape.x, 0), -MAX_COORDINATE, MAX_COORDINATE),
        y: clamp(finite(shape.y, 0), -MAX_COORDINATE, MAX_COORDINATE),
        width: clamp(finite(shape.width, 0), 0, 100_000),
        height: clamp(finite(shape.height, 0), 0, 100_000),
      });
    }
  }

  const selectedIds = Array.isArray(record?.selectedIds)
    ? record.selectedIds
        .filter((id): id is string => typeof id === "string")
        .map((id) => id.slice(0, 120))
        .slice(0, MAX_CONTEXT_SHAPES)
    : [];

  const groups: { id: string; name: string }[] = [];
  if (Array.isArray(record?.groups)) {
    for (const item of record.groups.slice(0, MAX_CONTEXT_GROUPS)) {
      const group = asRecord(item);
      if (!group || typeof group.id !== "string" || !group.id.trim()) continue;
      groups.push({
        id: group.id.slice(0, 120),
        name:
          typeof group.name === "string" && group.name.trim()
            ? group.name.trim().slice(0, 120)
            : "Group",
      });
    }
  }

  const pages: AgentPageSummary[] = [];
  if (Array.isArray(record?.pages)) {
    for (const item of record.pages.slice(0, MAX_CONTEXT_PAGES)) {
      const page = asRecord(item);
      if (!page || typeof page.id !== "string" || !page.id.trim()) continue;
      pages.push({
        id: page.id.trim().slice(0, 120),
        name:
          typeof page.name === "string" && page.name.trim()
            ? page.name.trim().slice(0, 120)
            : `Page ${pages.length + 1}`,
        shapeCount: Math.max(
          0,
          Math.round(finite(page.shapeCount, 0)),
        ),
      });
    }
  }
  const activePageId =
    typeof record?.activePageId === "string" &&
    pages.some((page) => page.id === record.activePageId)
      ? (record.activePageId as string)
      : pages[0]?.id;

  return {
    documentName:
      typeof record?.documentName === "string" && record.documentName.trim()
        ? record.documentName.trim().slice(0, 120)
        : "Untitled canvas",
    artboard: {
      width: Math.round(width),
      height: Math.round(height),
      background: background === "transparent" ? "#ffffff" : background,
    },
    shapes,
    selectedIds,
    groups,
    ...(pages.length > 0
      ? { pages, ...(activePageId ? { activePageId } : {}) }
      : {}),
  };
}
