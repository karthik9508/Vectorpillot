/**
 * Shared document types and validation used by both the editor and the API.
 * Shapes are normalized here so imported or hand-edited files can never put
 * malformed geometry into the renderer.
 */

import {
  DEFAULT_BARCODE_DATA,
  DEFAULT_BARCODE_FONT_SIZE,
  DEFAULT_BARCODE_HEIGHT,
  DEFAULT_BARCODE_QUIET_ZONE,
  DEFAULT_BARCODE_WIDTH,
  DEFAULT_QR_DATA,
  DEFAULT_QR_QUIET_ZONE,
  DEFAULT_QR_SIZE,
  isBarcodeFormat,
  isQrErrorCorrection,
  isQrModuleShape,
} from "@/lib/editor/codes";
import { newId, SHAPE_LABELS } from "@/lib/editor/factories";
import { DEFAULT_TEXT_FONT } from "@/lib/editor/text";
import type {
  Artboard,
  Group,
  Page,
  PathNode,
  Shape,
  ShapeType,
  TextMode,
} from "@/lib/editor/types";

export const DOCUMENT_VERSION = 5;
export const MAX_SHAPES = 10000;
export const MAX_PAGES = 100;

/** A document as stored by the VectorPilot API. */
export type VectorPilotDocument = {
  version: number;
  id: string;
  ownerId: string;
  name: string;
  artboard: Artboard;
  groups: Group[];
  shapes: Shape[];
  pages: Page[];
  createdAt: string;
  updatedAt: string;
};

/** Lightweight document entry for the "Open" dialog. */
export type DocumentSummary = {
  id: string;
  name: string;
  artboard: Artboard;
  shapeCount: number;
  pageCount: number;
  updatedAt: string;
};

/** Payload accepted when saving a document. */
export type DocumentInput = {
  id?: string;
  name: string;
  artboard: Artboard;
  groups: Group[];
  shapes: Shape[];
  pages: Page[];
};

/** Shape of a downloaded `.vectorpilot` file (legacy `.coral` accepted). */
export type VectorPilotFile = {
  app: "vectorpilot" | "coral";
  version: number;
  name: string;
  artboard: Artboard;
  groups: Group[];
  shapes: Shape[];
  pages?: Page[];
  savedAt?: string;
};

const SHAPE_TYPES = [
  "rect",
  "ellipse",
  "line",
  "path",
  "image",
  "text",
  "barcode",
  "qr",
] as const;

/** Only self-contained raster data URLs may be stored in a document. */
const IMAGE_DATA_URL = /^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[a-z0-9+/=\s]+$/i;
export const MAX_IMAGE_DATA_URL = 32 * 1024 * 1024;

/** Freehand strokes are simplified before saving, but still have a cap. */
const MAX_PATH_NODES = 4000;
const MAX_PATH_HOLES = 512;
const MAX_COORDINATE = 1_000_000;
const MAX_TEXT_LENGTH = 20_000;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stripGroupId(shape: Shape): Shape {
  const next = { ...shape };
  delete next.groupId;
  return next;
}

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function stringValue(value: unknown, fallback: string, max = 120): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : fallback;
}

function colorValue(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= 64 ? trimmed : fallback;
}

function isShapeType(value: unknown): value is ShapeType {
  return (
    typeof value === "string" &&
    (SHAPE_TYPES as readonly string[]).includes(value)
  );
}

function sanitizeImageSource(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const src = value.trim();
  if (src.length === 0 || src.length > MAX_IMAGE_DATA_URL) return null;
  return IMAGE_DATA_URL.test(src) ? src : null;
}

function coordinate(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return clamp(value, -MAX_COORDINATE, MAX_COORDINATE);
}

function sanitizePathNodes(
  value: unknown,
  maxNodes = MAX_PATH_NODES,
): PathNode[] | null {
  if (!Array.isArray(value)) return null;

  const nodes: PathNode[] = [];

  for (const item of value.slice(0, Math.max(0, maxNodes))) {
    const node = asRecord(item);
    if (!node) continue;

    const x = coordinate(node.x);
    const y = coordinate(node.y);
    if (x === null || y === null) continue;

    const result: PathNode = { x, y };
    const inX = coordinate(node.inX);
    const inY = coordinate(node.inY);
    const outX = coordinate(node.outX);
    const outY = coordinate(node.outY);

    if (inX !== null && inY !== null) {
      result.inX = inX;
      result.inY = inY;
    }
    if (outX !== null && outY !== null) {
      result.outX = outX;
      result.outY = outY;
    }

    nodes.push(result);
  }

  return nodes;
}

/**
 * Validates a single shape, filling missing fields with sensible defaults.
 * Returns null when the value isn't a drawable shape at all.
 */
export function sanitizeShape(
  value: unknown,
  options: { keepId?: boolean; fallbackName?: string } = {},
): Shape | null {
  const source = asRecord(value);
  if (!source || !isShapeType(source.type)) return null;

  const type = source.type;
  const id =
    options.keepId !== false &&
    typeof source.id === "string" &&
    source.id.trim().length > 0
      ? source.id.trim().slice(0, 120)
      : newId();

  const groupId =
    typeof source.groupId === "string" && source.groupId.trim().length > 0
      ? source.groupId.trim().slice(0, 120)
      : null;

  const base = {
    id,
    ...(groupId ? { groupId } : {}),
    name: stringValue(source.name, options.fallbackName ?? SHAPE_LABELS[type]),
    opacity: clamp(finite(source.opacity, 1), 0, 1),
    visible: typeof source.visible === "boolean" ? source.visible : true,
    fill:
      type === "line"
        ? "transparent"
        : colorValue(
            source.fill,
            type === "text"
              ? "#1f2430"
              : type === "rect" || type === "ellipse"
                ? "#ff6b57"
                : type === "barcode" || type === "qr"
                  ? "#111827"
                  : "transparent",
          ),
    stroke: colorValue(
      source.stroke,
      type === "line" || type === "path"
        ? "#ff6b57"
        : type === "rect" || type === "ellipse"
          ? "#1f2430"
          : "transparent",
    ),
    strokeWidth: Math.max(
      0,
      finite(source.strokeWidth, type === "line" ? 3 : type === "path" ? 2 : 0),
    ),
  };

  if (type === "rect") {
    return {
      ...base,
      type,
      x: finite(source.x, 0),
      y: finite(source.y, 0),
      width: Math.max(1, finite(source.width, 100)),
      height: Math.max(1, finite(source.height, 100)),
      radius: Math.max(0, finite(source.radius, 0)),
    };
  }

  if (type === "ellipse") {
    return {
      ...base,
      type,
      x: finite(source.x, 0),
      y: finite(source.y, 0),
      width: Math.max(1, finite(source.width, 100)),
      height: Math.max(1, finite(source.height, 100)),
    };
  }

  if (type === "path") {
    const nodes = sanitizePathNodes(source.nodes);
    if (!nodes || nodes.length < 2) return null;

    let remainingNodes = Math.max(0, MAX_PATH_NODES - nodes.length);
    const holes: PathNode[][] = [];
    if (Array.isArray(source.holes)) {
      for (const item of source.holes.slice(0, MAX_PATH_HOLES)) {
        if (remainingNodes < 3) break;
        const hole = sanitizePathNodes(item, remainingNodes);
        if (!hole || hole.length < 3) continue;
        holes.push(hole);
        remainingNodes -= hole.length;
      }
    }

    return {
      ...base,
      type,
      nodes,
      ...(holes.length > 0 ? { holes } : {}),
      closed: source.closed === true,
    };
  }

  if (type === "image") {
    const src = sanitizeImageSource(source.src);
    if (!src) return null;

    const width = Math.max(1, finite(source.width, 100));
    const height = Math.max(1, finite(source.height, 100));

    return {
      ...base,
      type,
      x: finite(source.x, 0),
      y: finite(source.y, 0),
      width,
      height,
      src,
      naturalWidth: Math.max(1, finite(source.naturalWidth, width)),
      naturalHeight: Math.max(1, finite(source.naturalHeight, height)),
    };
  }

  if (type === "text") {
    const align =
      source.align === "center" || source.align === "right"
        ? source.align
        : "left";
    // Legacy documents and .coral files pre-date artistic text; keep their
    // wrapped boxes by defaulting to paragraph mode.
    const mode: TextMode =
      source.mode === "artistic" || source.mode === "paragraph"
        ? source.mode
        : "paragraph";

    return {
      ...base,
      type,
      x: finite(source.x, 0),
      y: finite(source.y, 0),
      width: Math.max(24, finite(source.width, 320)),
      mode,
      text:
        typeof source.text === "string"
          ? source.text.slice(0, MAX_TEXT_LENGTH)
          : "",
      fontSize: clamp(finite(source.fontSize, 32), 4, 500),
      fontFamily:
        typeof source.fontFamily === "string" && source.fontFamily.trim()
          ? source.fontFamily.trim().slice(0, 200)
          : DEFAULT_TEXT_FONT,
      fontWeight: clamp(
        Math.round(finite(source.fontWeight, 400) / 100) * 100,
        100,
        900,
      ),
      fontStyle: source.fontStyle === "italic" ? "italic" : "normal",
      align,
      lineHeight: clamp(finite(source.lineHeight, 1.25), 0.5, 4),
    };
  }

  if (type === "barcode") {
    return {
      ...base,
      type,
      x: finite(source.x, 0),
      y: finite(source.y, 0),
      width: Math.max(1, finite(source.width, DEFAULT_BARCODE_WIDTH)),
      height: Math.max(1, finite(source.height, DEFAULT_BARCODE_HEIGHT)),
      data:
        typeof source.data === "string"
          ? source.data.slice(0, MAX_TEXT_LENGTH)
          : DEFAULT_BARCODE_DATA,
      format: isBarcodeFormat(source.format) ? source.format : "code128",
      showText: typeof source.showText === "boolean" ? source.showText : true,
      fontSize: clamp(
        finite(source.fontSize, DEFAULT_BARCODE_FONT_SIZE),
        4,
        500,
      ),
      background: colorValue(source.background, "#ffffff"),
      quietZone: clamp(
        finite(source.quietZone, DEFAULT_BARCODE_QUIET_ZONE),
        0,
        64,
      ),
    };
  }

  if (type === "qr") {
    const fallbackSize = DEFAULT_QR_SIZE;
    return {
      ...base,
      type,
      x: finite(source.x, 0),
      y: finite(source.y, 0),
      width: Math.max(1, finite(source.width, fallbackSize)),
      height: Math.max(1, finite(source.height, fallbackSize)),
      data:
        typeof source.data === "string"
          ? source.data.slice(0, MAX_TEXT_LENGTH)
          : DEFAULT_QR_DATA,
      errorCorrection: isQrErrorCorrection(source.errorCorrection)
        ? source.errorCorrection
        : "M",
      moduleShape: isQrModuleShape(source.moduleShape)
        ? source.moduleShape
        : "square",
      background: colorValue(source.background, "#ffffff"),
      quietZone: clamp(
        finite(source.quietZone, DEFAULT_QR_QUIET_ZONE),
        0,
        64,
      ),
    };
  }

  return {
    ...base,
    type,
    x1: finite(source.x1, 0),
    y1: finite(source.y1, 0),
    x2: finite(source.x2, 100),
    y2: finite(source.y2, 100),
  };
}

export function sanitizeGroups(value: unknown): Group[] {
  if (!Array.isArray(value)) return [];

  const groups: Group[] = [];
  const seen = new Set<string>();

  for (const item of value.slice(0, MAX_SHAPES)) {
    const source = asRecord(item);
    if (!source) continue;

    const id =
      typeof source.id === "string" && source.id.trim().length > 0
        ? source.id.trim().slice(0, 120)
        : null;
    if (!id || seen.has(id)) continue;

    seen.add(id);
    groups.push({ id, name: stringValue(source.name, "Group") });
  }

  return groups;
}

export function sanitizeShapes(
  value: unknown,
  groupIds?: Set<string>,
): Shape[] {
  if (!Array.isArray(value)) return [];

  const shapes: Shape[] = [];
  value.slice(0, MAX_SHAPES).forEach((item) => {
    const shape = sanitizeShape(item);
    if (!shape) return;

    if (shape.groupId && groupIds && !groupIds.has(shape.groupId)) {
      shapes.push(stripGroupId(shape));
      return;
    }

    shapes.push(shape);
  });
  return shapes;
}

export function sanitizeArtboard(value: unknown): Artboard {
  const source = asRecord(value);

  return {
    width: clamp(finite(source?.width, 1200), 1, 10000),
    height: clamp(finite(source?.height, 800), 1, 10000),
    background: colorValue(source?.background, "#ffffff"),
  };
}

/** Validates a page list, ensuring every page has a unique id. */
export function sanitizePages(value: unknown): Page[] {
  if (!Array.isArray(value)) return [];

  const pages: Page[] = [];
  const seen = new Set<string>();

  for (const item of value.slice(0, MAX_PAGES)) {
    const source = asRecord(item);
    if (!source) continue;

    const idCandidate =
      typeof source.id === "string" && source.id.trim().length > 0
        ? source.id.trim().slice(0, 120)
        : "";
    let id = idCandidate || newId();
    if (seen.has(id)) id = newId();
    seen.add(id);

    const groups = sanitizeGroups(source.groups);
    const groupIds = new Set(groups.map((group) => group.id));

    pages.push({
      id,
      name: stringValue(source.name, `Page ${pages.length + 1}`, 80),
      artboard: sanitizeArtboard(source.artboard),
      groups,
      shapes: sanitizeShapes(source.shapes, groupIds),
    });
  }

  return pages;
}

function pageFromParts(
  artboard: Artboard,
  groups: Group[],
  shapes: Shape[],
  name = "Page 1",
): Page {
  return { id: newId(), name, artboard, groups, shapes };
}

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export function parseDocumentInput(value: unknown): ParseResult<DocumentInput> {
  const source = asRecord(value);
  if (!source) {
    return { ok: false, error: "Expected a JSON document payload." };
  }

  if (source.shapes !== undefined && !Array.isArray(source.shapes)) {
    return { ok: false, error: "`shapes` must be an array." };
  }

  if (source.groups !== undefined && !Array.isArray(source.groups)) {
    return { ok: false, error: "`groups` must be an array." };
  }

  if (source.pages !== undefined && !Array.isArray(source.pages)) {
    return { ok: false, error: "`pages` must be an array." };
  }

  if (Array.isArray(source.pages) && source.pages.length > MAX_PAGES) {
    return {
      ok: false,
      error: `Documents support up to ${MAX_PAGES} pages.`,
    };
  }

  const id =
    typeof source.id === "string" && /^[0-9a-zA-Z-]{1,120}$/.test(source.id)
      ? source.id
      : undefined;

  let pages = sanitizePages(source.pages);
  if (pages.length === 0) {
    const groups = sanitizeGroups(source.groups);
    const groupIds = new Set(groups.map((group) => group.id));
    pages = [
      pageFromParts(
        sanitizeArtboard(source.artboard),
        groups,
        sanitizeShapes(source.shapes, groupIds),
      ),
    ];
  }

  const primary = pages[0];

  return {
    ok: true,
    value: {
      id,
      name: stringValue(source.name, "Untitled canvas"),
      artboard: primary.artboard,
      groups: primary.groups,
      shapes: primary.shapes,
      pages,
    },
  };
}

/** Reads a downloaded `.vectorpilot` file (or any JSON document with shapes). */
export function parseVectorPilotFile(value: unknown): {
  name: string;
  artboard: Artboard;
  groups: Group[];
  shapes: Shape[];
  pages: Page[];
} | null {
  const source = asRecord(value);
  if (!source) return null;

  let pages = sanitizePages(source.pages);
  if (pages.length === 0) {
    if (!Array.isArray(source.shapes)) return null;

    const groups = sanitizeGroups(source.groups);
    const groupIds = new Set(groups.map((group) => group.id));
    const shapes: Shape[] = [];
    source.shapes.slice(0, MAX_SHAPES).forEach((item, index) => {
      const shape = sanitizeShape(item, {
        keepId: false,
        fallbackName: `Layer ${index + 1}`,
      });
      if (!shape) return;

      if (shape.groupId && !groupIds.has(shape.groupId)) {
        shapes.push(stripGroupId(shape));
        return;
      }

      shapes.push(shape);
    });

    pages = [
      pageFromParts(sanitizeArtboard(source.artboard), groups, shapes),
    ];
  }

  const primary = pages[0];

  return {
    name: stringValue(source.name, "Imported design"),
    artboard: primary.artboard,
    groups: primary.groups,
    shapes: primary.shapes,
    pages,
  };
}

export function toDocumentSummary(
  document: VectorPilotDocument,
): DocumentSummary {
  return {
    id: document.id,
    name: document.name,
    artboard: document.artboard,
    shapeCount: document.pages.reduce(
      (total, page) => total + page.shapes.length,
      0,
    ),
    pageCount: document.pages.length,
    updatedAt: document.updatedAt,
  };
}
