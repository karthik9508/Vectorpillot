/**
 * Converts a PDF page's display operator list into editable VectorPilot
 * layers. Vector paths, solid colours, strokes, granular transforms, form
 * XObjects, clipping rectangles, text runs and raster image XObjects are
 * interpreted client-side with PDF.js; unsupported features are counted and
 * reported so the caller can fall back to a page raster when necessary.
 */

import { newId, SHAPE_LABELS } from "@/lib/editor/factories";
import {
  DEFAULT_TEXT_FONT,
  fontCss,
  measureTextWidth,
  TEXT_FONT_OPTIONS,
} from "@/lib/editor/text";
import type {
  Artboard,
  ImageShape,
  PathNode,
  PathShape,
  Shape,
  TextShape,
} from "@/lib/editor/types";
import type { PDFPageProxy } from "pdfjs-dist";

export type PdfMatrix = [number, number, number, number, number, number];

export type PdfVectorPageResult = {
  shapes: Shape[];
  warnings: string[];
  /** True when the page had visual content but no editable shapes were produced. */
  needsRasterFallback: boolean;
};

export type ExtractPdfPageOptions = {
  ops: Record<string, number>;
  /** Base transform from PDF user space to artboard pixels. */
  baseMatrix: PdfMatrix;
  artboard: Artboard;
};

const IDENTITY: PdfMatrix = [1, 0, 0, 1, 0, 0];
const IDENTITY_FONT_MATRIX: PdfMatrix = [0.001, 0, 0, 0.001, 0, 0];
const MAX_SHAPES_PER_PAGE = 10_000;
const MAX_PATH_NODES = 4_000;
const MAX_PATH_HOLES = 512;
const MAX_IMAGE_DIMENSION = 2048;
const TEXT_LINE_HEIGHT = 1.25;
const MAX_COORDINATE = 1_000_000;

const SERIF_FONT =
  TEXT_FONT_OPTIONS.find((option) => option.id === "serif")?.stack ??
  "Georgia, 'Times New Roman', Times, serif";
const MONO_FONT =
  TEXT_FONT_OPTIONS.find((option) => option.id === "mono")?.stack ??
  "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

function multiply(a: PdfMatrix, b: PdfMatrix): PdfMatrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function applyMatrix(matrix: PdfMatrix, x: number, y: number) {
  return {
    x: matrix[0] * x + matrix[2] * y + matrix[4],
    y: matrix[1] * x + matrix[3] * y + matrix[5],
  };
}

function matrixScale(matrix: PdfMatrix): number {
  const determinant = matrix[0] * matrix[3] - matrix[1] * matrix[2];
  return Math.sqrt(Math.abs(determinant)) || 1;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function round(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Number(clamp(value, -MAX_COORDINATE, MAX_COORDINATE).toFixed(3));
}

function roundUnit(value: number): number {
  return Number(clamp(value, 0, 1).toFixed(3));
}

function toMatrix(value: unknown): PdfMatrix | null {
  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    const source = value as ArrayLike<number>;
    if (source.length < 6) return null;
    const matrix: PdfMatrix = [
      source[0],
      source[1],
      source[2],
      source[3],
      source[4],
      source[5],
    ];
    return matrix.every((part) => Number.isFinite(part)) ? matrix : null;
  }
  return null;
}

function toNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function toRgbHex(r: number, g: number, b: number): string {
  const channel = (value: number) =>
    clamp(Math.round(value), 0, 255).toString(16).padStart(2, "0");
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

function colorFromValue(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim().toLowerCase();
    if (!trimmed || trimmed === "transparent" || trimmed === "none") return null;
    if (/^#[0-9a-f]{6}$/.test(trimmed)) return trimmed;
    if (/^#[0-9a-f]{3}$/.test(trimmed)) {
      return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
    }
    const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(trimmed);
    if (rgb) {
      return toRgbHex(
        Number.parseFloat(rgb[1]),
        Number.parseFloat(rgb[2]),
        Number.parseFloat(rgb[3]),
      );
    }
    return null;
  }

  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    const source = value as ArrayLike<number>;
    const numbers: number[] = [];
    for (let i = 0; i < source.length; i += 1) {
      const part = source[i];
      if (typeof part !== "number" || !Number.isFinite(part)) return null;
      numbers.push(part);
    }
    if (numbers.length === 1) {
      const gray = clamp(numbers[0], 0, 1) * 255;
      return toRgbHex(gray, gray, gray);
    }
    if (numbers.length === 3) {
      const max = Math.max(...numbers);
      const scale = max > 1 ? 255 : 1;
      return toRgbHex(
        numbers[0] * scale,
        numbers[1] * scale,
        numbers[2] * scale,
      );
    }
    if (numbers.length === 4) {
      const [c, m, y, k] = numbers.map((part) => clamp(part, 0, 1));
      return toRgbHex(
        255 * (1 - c) * (1 - k),
        255 * (1 - m) * (1 - k),
        255 * (1 - y) * (1 - k),
      );
    }
  }
  return null;
}

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  return [
    Number.parseInt(clean.slice(0, 2), 16) || 0,
    Number.parseInt(clean.slice(2, 4), 16) || 0,
    Number.parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

/* -------------------------------------------------------------------------- */
/* Paths                                                                      */
/* -------------------------------------------------------------------------- */

type Contour = { nodes: PathNode[]; closed: boolean };
type ClipRect = { minX: number; minY: number; maxX: number; maxY: number };

type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

const samePoint = (a: PathNode, b: PathNode) =>
  Math.abs(a.x - b.x) < 0.001 && Math.abs(a.y - b.y) < 0.001;

/** Decodes the DrawOPS buffer used by PDF.js `constructPath`/`rawFillPath`. */
function parseDrawPath(source: ArrayLike<number>): Contour[] {
  const subpaths: Contour[] = [];
  let nodes: PathNode[] = [];
  let closed = false;
  let startX = 0;
  let startY = 0;
  let x = 0;
  let y = 0;
  let index = 0;

  const flush = () => {
    if (nodes.length >= 2) {
      if (closed && nodes.length > 2 && samePoint(nodes[0], nodes[nodes.length - 1])) {
        const last = nodes[nodes.length - 1];
        nodes.pop();
        if (last.inX !== undefined && last.inY !== undefined) {
          nodes[0].inX = last.inX;
          nodes[0].inY = last.inY;
        }
      }
      if (nodes.length >= 2) subpaths.push({ nodes, closed });
    }
    nodes = [];
    closed = false;
  };

  const ensureNode = () => {
    if (nodes.length === 0) {
      nodes.push({ x, y });
    }
    return nodes[nodes.length - 1];
  };

  while (index < source.length) {
    const op = source[index];
    index += 1;

    if (op === 0) {
      const nextX = toNumber(source[index]);
      const nextY = toNumber(source[index + 1]);
      index += 2;
      flush();
      nodes = [{ x: nextX, y: nextY }];
      x = nextX;
      y = nextY;
      startX = nextX;
      startY = nextY;
      continue;
    }

    if (op === 1) {
      const nextX = toNumber(source[index]);
      const nextY = toNumber(source[index + 1]);
      index += 2;
      ensureNode();
      nodes.push({ x: nextX, y: nextY });
      x = nextX;
      y = nextY;
      continue;
    }

    if (op === 2) {
      const x1 = toNumber(source[index]);
      const y1 = toNumber(source[index + 1]);
      const x2 = toNumber(source[index + 2]);
      const y2 = toNumber(source[index + 3]);
      const nextX = toNumber(source[index + 4]);
      const nextY = toNumber(source[index + 5]);
      index += 6;
      const from = ensureNode();
      from.outX = x1;
      from.outY = y1;
      nodes.push({ x: nextX, y: nextY, inX: x2, inY: y2 });
      x = nextX;
      y = nextY;
      continue;
    }

    if (op === 3) {
      const cx = toNumber(source[index]);
      const cy = toNumber(source[index + 1]);
      const nextX = toNumber(source[index + 2]);
      const nextY = toNumber(source[index + 3]);
      index += 4;
      const from = ensureNode();
      const fromX = from.x;
      const fromY = from.y;
      from.outX = fromX + ((cx - fromX) * 2) / 3;
      from.outY = fromY + ((cy - fromY) * 2) / 3;
      nodes.push({
        x: nextX,
        y: nextY,
        inX: nextX + ((cx - nextX) * 2) / 3,
        inY: nextY + ((cy - nextY) * 2) / 3,
      });
      x = nextX;
      y = nextY;
      continue;
    }

    if (op === 4) {
      closed = true;
      x = startX;
      y = startY;
      flush();
      nodes = [{ x: startX, y: startY }];
      continue;
    }
  }

  flush();
  return subpaths;
}

function transformNodes(nodes: PathNode[], matrix: PdfMatrix): PathNode[] {
  return nodes.map((node) => {
    const anchor = applyMatrix(matrix, node.x, node.y);
    const result: PathNode = { x: round(anchor.x), y: round(anchor.y) };
    if (node.inX !== undefined && node.inY !== undefined) {
      const control = applyMatrix(matrix, node.inX, node.inY);
      result.inX = round(control.x);
      result.inY = round(control.y);
    }
    if (node.outX !== undefined && node.outY !== undefined) {
      const control = applyMatrix(matrix, node.outX, node.outY);
      result.outX = round(control.x);
      result.outY = round(control.y);
    }
    return result;
  });
}

function boundsOfNodes(nodes: PathNode[]): Bounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const include = (px: number, py: number) => {
    if (!Number.isFinite(px) || !Number.isFinite(py)) return;
    minX = Math.min(minX, px);
    minY = Math.min(minY, py);
    maxX = Math.max(maxX, px);
    maxY = Math.max(maxY, py);
  };
  for (const node of nodes) {
    include(node.x, node.y);
    if (node.inX !== undefined && node.inY !== undefined) {
      include(node.inX, node.inY);
    }
    if (node.outX !== undefined && node.outY !== undefined) {
      include(node.outX, node.outY);
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

function boundsOfContours(contours: Contour[]): Bounds | null {
  let result: Bounds | null = null;
  for (const contour of contours) {
    const bounds = boundsOfNodes(contour.nodes);
    if (!bounds) continue;
    if (!result) {
      result = bounds;
    } else {
      result = {
        minX: Math.min(result.minX, bounds.minX),
        minY: Math.min(result.minY, bounds.minY),
        maxX: Math.max(result.maxX, bounds.maxX),
        maxY: Math.max(result.maxY, bounds.maxY),
      };
    }
  }
  return result;
}

function intersectClip(a: ClipRect | null, b: Bounds): ClipRect | null {
  if (!a) return null;
  const result = {
    minX: Math.max(a.minX, b.minX),
    minY: Math.max(a.minY, b.minY),
    maxX: Math.min(a.maxX, b.maxX),
    maxY: Math.min(a.maxY, b.maxY),
  };
  if (result.maxX <= result.minX || result.maxY <= result.minY) return null;
  return result;
}

/* -------------------------------------------------------------------------- */
/* Text state                                                                 */
/* -------------------------------------------------------------------------- */

type PdfFontInfo = {
  family: string;
  weight: number;
  italic: boolean;
  vertical: boolean;
  isType3Font: boolean;
};

function resolveFontFamily(fontObj: Record<string, unknown>): string {
  const fallback = String(fontObj.fallbackName ?? "").toLowerCase();
  const names = [
    fontObj.loadedName,
    fontObj.name,
    fontObj.familyName,
    fontObj.fallbackName,
  ]
    .filter((part) => typeof part === "string")
    .join(" ")
    .toLowerCase();

  if (/courier|mono/.test(names) || fallback.includes("mono")) return MONO_FONT;
  if (fallback.includes("serif") && !fallback.includes("sans")) return SERIF_FONT;
  if (/\btimes\b|\bserif\b/.test(names) && !names.includes("sans-serif")) {
    return SERIF_FONT;
  }
  return DEFAULT_TEXT_FONT;
}

function buildFontInfo(fontObj: Record<string, unknown> | null): PdfFontInfo {
  if (!fontObj) {
    return {
      family: DEFAULT_TEXT_FONT,
      weight: 400,
      italic: false,
      vertical: false,
      isType3Font: false,
    };
  }
  const black = fontObj.black === true;
  const bold = fontObj.bold === true;
  return {
    family: resolveFontFamily(fontObj),
    weight: black ? 900 : bold ? 700 : 400,
    italic: fontObj.italic === true,
    vertical: fontObj.vertical === true,
    isType3Font: fontObj.isType3Font === true,
  };
}

function cloneFontMatrix(value: unknown): PdfMatrix {
  const matrix = toMatrix(value);
  if (!matrix) return [...IDENTITY_FONT_MATRIX];
  if (matrix[0] === 0 || matrix[3] === 0) return [...IDENTITY_FONT_MATRIX];
  return matrix;
}

/* -------------------------------------------------------------------------- */
/* Graphics state                                                             */
/* -------------------------------------------------------------------------- */

type GState = {
  ctm: PdfMatrix;
  fillColor: string | null;
  strokeColor: string | null;
  fillAlpha: number;
  strokeAlpha: number;
  lineWidth: number;
  lineCap: number;
  lineJoin: number;
  miterLimit: number;
  dash: number[];
  clip: ClipRect | null;
  clipExplicit: boolean;
  font: PdfFontInfo;
  fontSize: number;
  fontDirection: number;
  fontMatrix: PdfMatrix;
  textMatrix: PdfMatrix | null;
  textMatrixScale: number;
  charSpacing: number;
  wordSpacing: number;
  textHScale: number;
  textRenderingMode: number;
  textRise: number;
  leading: number;
  x: number;
  y: number;
  lineX: number;
  lineY: number;
};

function initialState(artboard: Artboard, baseMatrix: PdfMatrix): GState {
  return {
    ctm: [...baseMatrix],
    fillColor: "#000000",
    strokeColor: "#000000",
    fillAlpha: 1,
    strokeAlpha: 1,
    lineWidth: 1,
    lineCap: 0,
    lineJoin: 0,
    miterLimit: 10,
    dash: [],
    clip: {
      minX: 0,
      minY: 0,
      maxX: artboard.width,
      maxY: artboard.height,
    },
    clipExplicit: false,
    font: buildFontInfo(null),
    fontSize: 0,
    fontDirection: 1,
    fontMatrix: [...IDENTITY_FONT_MATRIX],
    textMatrix: null,
    textMatrixScale: 1,
    charSpacing: 0,
    wordSpacing: 0,
    textHScale: 1,
    textRenderingMode: 0,
    textRise: 0,
    leading: 0,
    x: 0,
    y: 0,
    lineX: 0,
    lineY: 0,
  };
}

function cloneState(state: GState): GState {
  return {
    ...state,
    ctm: [...state.ctm],
    dash: [...state.dash],
    clip: state.clip ? { ...state.clip } : null,
    fontMatrix: [...state.fontMatrix],
    textMatrix: state.textMatrix ? ([...state.textMatrix] as PdfMatrix) : null,
  };
}

/* -------------------------------------------------------------------------- */
/* PDF object pools                                                           */
/* -------------------------------------------------------------------------- */

type ObjectPool = {
  has?: (id: string) => boolean;
  get: (
    id: string,
    callback?: (data: unknown) => void,
    errorCallback?: (reason: unknown) => void,
  ) => unknown;
};

async function resolvePoolObject(
  pool: ObjectPool | null | undefined,
  id: string,
): Promise<unknown> {
  if (!pool || typeof pool.get !== "function") return null;
  try {
    if (typeof pool.has === "function" && pool.has(id)) {
      return pool.get(id);
    }
  } catch {
    // Fall through to the callback-based getter.
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), 5000);
    try {
      const immediate = pool.get(
        id,
        (data) => finish(data),
        () => finish(null),
      );
      if (immediate !== null && immediate !== undefined) finish(immediate);
    } catch {
      finish(null);
    }
  });
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

/* -------------------------------------------------------------------------- */
/* Image decoding                                                             */
/* -------------------------------------------------------------------------- */

type PngImage = {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  dataUrl: string;
};

function createCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function outputImageDimensions(width: number, height: number) {
  const longest = Math.max(width, height, 1);
  const scale = Math.min(1, MAX_IMAGE_DIMENSION / longest);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function readImageKind(imgData: Record<string, unknown>, length: number): number {
  const kind = toNumber(imgData.kind, 0);
  if (kind === 1 || kind === 2 || kind === 3) return kind;
  const width = Math.max(1, toNumber(imgData.width, 1));
  const height = Math.max(1, toNumber(imgData.height, 1));
  if (length >= width * height * 4) return 3;
  if (length >= width * height * 3) return 2;
  return 1;
}

function imageDimensions(imgData: Record<string, unknown>) {
  const bitmap =
    imgData.bitmap && typeof imgData.bitmap === "object"
      ? (imgData.bitmap as { width?: number; height?: number })
      : null;
  return {
    width: Math.floor(
      toNumber(imgData.width, toNumber(bitmap?.width, 0)),
    ),
    height: Math.floor(
      toNumber(imgData.height, toNumber(bitmap?.height, 0)),
    ),
  };
}

function decodeImageCanvas(
  imgData: Record<string, unknown>,
): HTMLCanvasElement | null {
  const dimensions = imageDimensions(imgData);
  if (dimensions.width <= 0 || dimensions.height <= 0) return null;
  const width = dimensions.width;
  const height = dimensions.height;

  const out = outputImageDimensions(width, height);
  const canvas = createCanvas(out.width, out.height);
  if (!canvas) return null;
  const context = canvas.getContext("2d");
  if (!context) return null;

  const bitmap = imgData.bitmap;
  if (bitmap && bitmap !== true) {
    try {
      context.drawImage(
        bitmap as CanvasImageSource,
        0,
        0,
        out.width,
        out.height,
      );
      return canvas;
    } catch {
      // Fall through to raw pixel data when the bitmap cannot be drawn.
    }
  }

  const data = imgData.data;
  if (!data || typeof data !== "object" || !("length" in data)) return null;
  const source = data as ArrayLike<number>;
  const kind = readImageKind(imgData, source.length);
  const imageData = context.createImageData(out.width, out.height);
  const dest = imageData.data;

  if (kind === 1) {
    const rowBytes = (width + 7) >> 3;
    for (let outY = 0; outY < out.height; outY += 1) {
      const sy = Math.min(height - 1, Math.floor((outY * height) / out.height));
      for (let outX = 0; outX < out.width; outX += 1) {
        const sx = Math.min(width - 1, Math.floor((outX * width) / out.width));
        const byte = source[sy * rowBytes + (sx >> 3)] ?? 255;
        const bit = (byte >> (7 - (sx & 7))) & 1;
        const value = bit ? 255 : 0;
        const offset = (outY * out.width + outX) * 4;
        dest[offset] = value;
        dest[offset + 1] = value;
        dest[offset + 2] = value;
        dest[offset + 3] = 255;
      }
    }
  } else if (kind === 2) {
    for (let outY = 0; outY < out.height; outY += 1) {
      const sy = Math.min(height - 1, Math.floor((outY * height) / out.height));
      for (let outX = 0; outX < out.width; outX += 1) {
        const sx = Math.min(width - 1, Math.floor((outX * width) / out.width));
        const srcOffset = (sy * width + sx) * 3;
        const offset = (outY * out.width + outX) * 4;
        dest[offset] = source[srcOffset] ?? 0;
        dest[offset + 1] = source[srcOffset + 1] ?? 0;
        dest[offset + 2] = source[srcOffset + 2] ?? 0;
        dest[offset + 3] = 255;
      }
    }
  } else {
    for (let outY = 0; outY < out.height; outY += 1) {
      const sy = Math.min(height - 1, Math.floor((outY * height) / out.height));
      for (let outX = 0; outX < out.width; outX += 1) {
        const sx = Math.min(width - 1, Math.floor((outX * width) / out.width));
        const srcOffset = (sy * width + sx) * 4;
        const offset = (outY * out.width + outX) * 4;
        dest[offset] = source[srcOffset] ?? 0;
        dest[offset + 1] = source[srcOffset + 1] ?? 0;
        dest[offset + 2] = source[srcOffset + 2] ?? 0;
        dest[offset + 3] = source[srcOffset + 3] ?? 255;
      }
    }
  }

  context.putImageData(imageData, 0, 0);
  return canvas;
}

function canvasToPng(canvas: HTMLCanvasElement): PngImage | null {
  try {
    const dataUrl = canvas.toDataURL("image/png");
    return {
      canvas,
      width: canvas.width,
      height: canvas.height,
      dataUrl,
    };
  } catch {
    return null;
  }
}

function decodeMaskCanvas(
  imgData: Record<string, unknown>,
  colorHex: string,
): HTMLCanvasElement | null {
  const dimensions = imageDimensions(imgData);
  if (dimensions.width <= 0 || dimensions.height <= 0) return null;
  const width = dimensions.width;
  const height = dimensions.height;

  const out = outputImageDimensions(width, height);
  const canvas = createCanvas(out.width, out.height);
  if (!canvas) return null;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const [r, g, b] = parseHexColor(colorHex);

  const bitmap = imgData.bitmap;
  if (bitmap && bitmap !== true) {
    try {
      context.drawImage(
        bitmap as CanvasImageSource,
        0,
        0,
        out.width,
        out.height,
      );
      const raster = context.getImageData(0, 0, out.width, out.height);
      const pixels = raster.data;
      for (let offset = 0; offset < pixels.length; offset += 4) {
        const alpha = pixels[offset + 3];
        pixels[offset] = r;
        pixels[offset + 1] = g;
        pixels[offset + 2] = b;
        pixels[offset + 3] = alpha;
      }
      context.putImageData(raster, 0, 0);
      return canvas;
    } catch {
      // Fall through to raw mask bits.
    }
  }

  const source = imgData.data;
  if (!source || typeof source !== "object" || !("length" in source)) return null;
  const bytes = source as ArrayLike<number>;

  const imageData = context.createImageData(out.width, out.height);
  const dest = imageData.data;
  const rowBytes = (width + 7) >> 3;

  for (let outY = 0; outY < out.height; outY += 1) {
    const sy = Math.min(height - 1, Math.floor((outY * height) / out.height));
    for (let outX = 0; outX < out.width; outX += 1) {
      const sx = Math.min(width - 1, Math.floor((outX * width) / out.width));
      const byte = bytes[sy * rowBytes + (sx >> 3)] ?? 255;
      const bit = (byte >> (7 - (sx & 7))) & 1;
      const offset = (outY * out.width + outX) * 4;
      dest[offset] = r;
      dest[offset + 1] = g;
      dest[offset + 2] = b;
      // Image-mask sample 0 paints the current fill colour.
      dest[offset + 3] = bit === 0 ? 255 : 0;
    }
  }
  context.putImageData(imageData, 0, 0);
  return canvas;
}

function cropCanvas(
  source: HTMLCanvasElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
): HTMLCanvasElement | null {
  const width = Math.max(1, Math.round(sw));
  const height = Math.max(1, Math.round(sh));
  const canvas = createCanvas(width, height);
  if (!canvas) return null;
  const context = canvas.getContext("2d");
  if (!context) return null;
  try {
    context.drawImage(source, sx, sy, sw, sh, 0, 0, width, height);
  } catch {
    return null;
  }
  return canvas;
}

/* -------------------------------------------------------------------------- */
/* Interpreter                                                                */
/* -------------------------------------------------------------------------- */

type TextFragment = {
  text: string;
  x: number;
  y: number;
  endX: number;
  endY: number;
  fontSize: number;
  fontFamily: string;
  fontWeight: number;
  fontStyle: "normal" | "italic";
  fill: string;
  stroke: string;
  strokeWidth: number;
  opacity: number;
};

type PendingText = {
  shape: TextShape;
  baselineY: number;
  endX: number;
  endY: number;
  styleKey: string;
};

const FILL_OPS = new Set([
  "fill",
  "eoFill",
  "fillStroke",
  "eoFillStroke",
  "closeFillStroke",
  "closeEOFillStroke",
]);
const STROKE_OPS = new Set([
  "stroke",
  "closeStroke",
  "fillStroke",
  "eoFillStroke",
  "closeFillStroke",
  "closeEOFillStroke",
]);

const IGNORED_OPS = new Set([
  "setRenderingIntent",
  "setFlatness",
  "markPoint",
  "markPointProps",
  "beginMarkedContent",
  "beginMarkedContentProps",
  "endMarkedContent",
  "beginCompat",
  "endCompat",
  "beginAnnotation",
  "endAnnotation",
  "paintXObject",
  "beginInlineImage",
  "beginImageData",
  "endInlineImage",
  "closePath",
  "moveTo",
  "lineTo",
  "curveTo",
  "curveTo2",
  "curveTo3",
  "rectangle",
]);

export async function extractPdfPageVector(
  page: PDFPageProxy,
  options: ExtractPdfPageOptions,
): Promise<PdfVectorPageResult> {
  const reverseOps = new Map<number, string>();
  for (const [name, value] of Object.entries(options.ops)) {
    if (typeof value === "number" && !reverseOps.has(value)) {
      reverseOps.set(value, name);
    }
  }

  const operatorList = await page.getOperatorList();
  const fnArray = operatorList.fnArray as number[];
  const argsArray = operatorList.argsArray as unknown[];
  const commonObjs = asRecord(page)?.commonObjs as ObjectPool | undefined;
  const pageObjs = asRecord(page)?.objs as ObjectPool | undefined;

  let state = initialState(options.artboard, options.baseMatrix);
  const stateStack: GState[] = [];
  let pendingClip: "normal" | "evenodd" | null = null;
  let annotationDepth = 0;

  const shapes: Shape[] = [];
  const imageCache = new Map<object, Promise<PngImage | null>>();
  const maskCache = new Map<object, Map<string, Promise<PngImage | null>>>();

  let pathCount = 0;
  let textCount = 0;
  let imageCount = 0;
  let pendingText: PendingText | null = null;
  let paintOpCount = 0;
  let unsupportedGradients = 0;
  let unsupportedPatterns = 0;
  let styledStrokes = 0;
  let rotatedText = 0;
  let verticalText = 0;
  let scaledText = 0;
  let skippedTextModes = 0;
  let failedImages = 0;
  let clipApproximations = 0;
  let softMasks = 0;
  let truncatedContent = 0;
  let unknownVisualOps = 0;

  const classify = (
    bounds: Bounds,
    pad = 0,
  ): "inside" | "partial" | "outside" => {
    const clip = state.clip;
    if (!clip) return "outside";
    const minX = bounds.minX - pad;
    const minY = bounds.minY - pad;
    const maxX = bounds.maxX + pad;
    const maxY = bounds.maxY + pad;
    if (
      maxX <= clip.minX ||
      minX >= clip.maxX ||
      maxY <= clip.minY ||
      minY >= clip.maxY
    ) {
      return "outside";
    }
    if (
      minX >= clip.minX &&
      maxX <= clip.maxX &&
      minY >= clip.minY &&
      maxY <= clip.maxY
    ) {
      return "inside";
    }
    return "partial";
  };

  const acceptBounds = (bounds: Bounds | null, pad = 0): boolean => {
    if (!bounds) return false;
    const status = classify(bounds, pad);
    if (status === "outside") return false;
    if (status === "partial" && state.clipExplicit) clipApproximations += 1;
    return true;
  };

  const pushShape = (shape: Shape): boolean => {
    if (shapes.length >= MAX_SHAPES_PER_PAGE) {
      truncatedContent += 1;
      return false;
    }
    shapes.push(shape);
    return true;
  };

  const flushPendingText = () => {
    if (!pendingText) return;
    const shape = pendingText.shape;
    if (shape.text.trim().length > 0) {
      pushShape(shape);
    }
    pendingText = null;
  };

  const addTextFragment = (fragment: TextFragment) => {
    if (!fragment.text) return;
    if (fragment.fontSize <= 0) return;

    const bounds: Bounds = {
      minX: Math.min(fragment.x, fragment.endX),
      minY: fragment.y - fragment.fontSize * 0.9,
      maxX: Math.max(fragment.x + fragment.fontSize * 0.25, fragment.endX),
      maxY: fragment.y + fragment.fontSize * 0.35,
    };
    if (!acceptBounds(bounds)) return;

    const styleKey = [
      fragment.fontFamily,
      fragment.fontWeight,
      fragment.fontStyle,
      fragment.fill,
      fragment.stroke,
      round(fragment.strokeWidth),
      round(fragment.opacity),
      round(fragment.fontSize),
    ].join("|");

    if (pendingText && pendingText.styleKey === styleKey) {
      const gap = fragment.x - pendingText.endX;
      const sameBaseline =
        Math.abs(fragment.y - pendingText.baselineY) <=
        Math.max(0.5, fragment.fontSize * 0.25);
      const canMerge =
        sameBaseline &&
        gap >= -fragment.fontSize * 0.5 &&
        gap <= fragment.fontSize * 2.5;
      if (canMerge) {
        const currentText = pendingText.shape.text;
        let appended = fragment.text;
        if (
          gap > fragment.fontSize * 0.12 &&
          !/\s$/.test(currentText) &&
          !/^\s/.test(appended)
        ) {
          appended = ` ${appended}`;
        }
        pendingText.shape.text = currentText + appended;
        pendingText.endX = fragment.endX;
        pendingText.endY = fragment.endY;
        const measured = measureTextWidth(
          pendingText.shape.text,
          fontCss(pendingText.shape),
          pendingText.shape.fontSize,
        );
        pendingText.shape.width = Math.max(24, round(measured + 2));
        return;
      }
    }

    if (fragment.text.trim().length === 0) return;
    flushPendingText();
    if (shapes.length >= MAX_SHAPES_PER_PAGE) {
      truncatedContent += 1;
      return;
    }

    const fontSize = clamp(fragment.fontSize, 4, 500);
    const baselineOffset =
      ((TEXT_LINE_HEIGHT - 1) / 2 + 0.8) * fontSize;
    const shape: TextShape = {
      id: newId(),
      type: "text",
      name: `${SHAPE_LABELS.text} ${++textCount}`,
      x: round(fragment.x),
      y: round(fragment.y - baselineOffset),
      width: 24,
      mode: "artistic",
      text: fragment.text,
      fontSize: round(fontSize),
      fontFamily: fragment.fontFamily,
      fontWeight: fragment.fontWeight,
      fontStyle: fragment.fontStyle,
      align: "left",
      lineHeight: TEXT_LINE_HEIGHT,
      fill: fragment.fill,
      stroke: fragment.stroke,
      strokeWidth: round(fragment.strokeWidth),
      opacity: roundUnit(fragment.opacity),
      visible: true,
    };
    const measured = measureTextWidth(
      shape.text,
      fontCss(shape),
      shape.fontSize,
    );
    shape.width = Math.max(24, round(measured + 2));
    pendingText = {
      shape,
      baselineY: fragment.y,
      endX: fragment.endX,
      endY: fragment.endY,
      styleKey,
    };
  };

  const applyFont = async (fontRef: string, size: number) => {
    let fontObj: Record<string, unknown> | null = null;
    try {
      const resolved = await resolvePoolObject(commonObjs, fontRef);
      fontObj = asRecord(resolved);
    } catch {
      fontObj = null;
    }
    if (!fontObj) {
      // Some PDFs reference fonts through object ids rather than g_ names.
      const resolved = await resolvePoolObject(pageObjs, fontRef);
      fontObj = asRecord(resolved);
    }
    state.font = buildFontInfo(fontObj);
    state.fontMatrix = cloneFontMatrix(fontObj?.fontMatrix);
    if (size < 0) {
      state.fontSize = Math.abs(size);
      state.fontDirection = -1;
    } else {
      state.fontSize = size;
      state.fontDirection = 1;
    }
  };

  const emitFill = (
    contours: Contour[],
    matrix: PdfMatrix,
    fillColor: string,
    fillAlpha: number,
  ) => {
    if (fillAlpha <= 0.001 || contours.length === 0) return;
    const transformed = contours.map((contour) => ({
      nodes: transformNodes(contour.nodes, matrix),
      closed: true,
    }));
    const valid = transformed.filter((contour) => contour.nodes.length >= 2);
    if (valid.length === 0) return;

    const bounds = boundsOfContours(valid);
    if (!acceptBounds(bounds)) return;
    flushPendingText();

    let primary = valid[0].nodes;
    if (primary.length > MAX_PATH_NODES) {
      primary = primary.slice(0, MAX_PATH_NODES);
      truncatedContent += 1;
    }
    const holes: PathNode[][] = [];
    let remainingNodes = Math.max(0, MAX_PATH_NODES - primary.length);
    for (let index = 1; index < valid.length; index += 1) {
      const loop = valid[index].nodes;
      if (loop.length < 3) continue;
      if (holes.length >= MAX_PATH_HOLES || remainingNodes < 3) {
        truncatedContent += 1;
        break;
      }
      const slice =
        loop.length > remainingNodes ? loop.slice(0, remainingNodes) : loop;
      if (slice.length < 3) break;
      holes.push(slice);
      remainingNodes -= slice.length;
    }

    const shape: PathShape = {
      id: newId(),
      type: "path",
      name: `${SHAPE_LABELS.path} ${++pathCount}`,
      nodes: primary,
      closed: true,
      ...(holes.length > 0 ? { holes } : {}),
      fill: fillColor,
      stroke: "transparent",
      strokeWidth: 0,
      opacity: roundUnit(fillAlpha),
      visible: true,
    };
    pushShape(shape);
  };

  const emitStroke = (
    contours: Contour[],
    matrix: PdfMatrix,
    strokeColor: string,
    strokeAlpha: number,
  ) => {
    if (strokeAlpha <= 0.001 || contours.length === 0) return;
    const transformed = contours
      .map((contour) => ({
        nodes: transformNodes(contour.nodes, matrix),
        closed: contour.closed,
      }))
      .filter((contour) => contour.nodes.length >= 2);
    if (transformed.length === 0) return;

    const scale = matrixScale(matrix);
    const rawWidth = state.lineWidth > 0 ? state.lineWidth * scale : 1;
    const strokeWidth = Math.max(0.25, round(rawWidth));

    for (const contour of transformed) {
      const bounds = boundsOfNodes(contour.nodes);
      if (!acceptBounds(bounds, strokeWidth / 2)) continue;
      flushPendingText();
      let nodes = contour.nodes;
      if (nodes.length > MAX_PATH_NODES) {
        nodes = nodes.slice(0, MAX_PATH_NODES);
        truncatedContent += 1;
      }
      const shape: PathShape = {
        id: newId(),
        type: "path",
        name: `${SHAPE_LABELS.path} ${++pathCount}`,
        nodes,
        closed: contour.closed,
        fill: "transparent",
        stroke: strokeColor,
        strokeWidth,
        opacity: roundUnit(strokeAlpha),
        visible: true,
      };
      pushShape(shape);
    }
  };

  const consumePath = (buffer: ArrayLike<number>, opName: string) => {
    const rawContours = parseDrawPath(buffer);
    const fill = FILL_OPS.has(opName);
    const stroke = STROKE_OPS.has(opName);

    if (
      pendingClip &&
      rawContours.length > 0
    ) {
      const transformed = rawContours
        .map((contour) => ({
          nodes: transformNodes(contour.nodes, state.ctm),
          closed: contour.closed,
        }))
        .filter((contour) => contour.nodes.length >= 2);
      const bounds = boundsOfContours(transformed);
      if (bounds) {
        state.clip = intersectClip(state.clip, bounds);
      }
      state.clipExplicit = true;
      pendingClip = null;
    }

    if (!fill && !stroke) return;
    if (rawContours.length === 0) return;
    paintOpCount += 1;

    if (fill && state.fillColor) {
      emitFill(rawContours, state.ctm, state.fillColor, state.fillAlpha);
    }
    if (stroke && state.strokeColor) {
      emitStroke(rawContours, state.ctm, state.strokeColor, state.strokeAlpha);
    }
  };

  const placeRenderedImage = async (
    imgData: Record<string, unknown>,
    ctm: PdfMatrix,
    options: {
      mask?: boolean;
      maskColor?: string | null;
      alpha: number;
      namePrefix?: string;
    },
  ): Promise<void> => {
    if (options.alpha <= 0.001) return;

    let png: PngImage | null = null;
    if (options.mask) {
      if (!options.maskColor) return;
      const key = imgData as object;
      let perColor = maskCache.get(key);
      if (!perColor) {
        perColor = new Map();
        maskCache.set(key, perColor);
      }
      let promise = perColor.get(options.maskColor);
      if (!promise) {
        promise = Promise.resolve().then(() => {
          const canvas = decodeMaskCanvas(imgData, options.maskColor ?? "#000000");
          return canvas ? canvasToPng(canvas) : null;
        });
        perColor.set(options.maskColor, promise);
      }
      png = await promise;
    } else {
      const key = imgData as object;
      let promise = imageCache.get(key);
      if (!promise) {
        promise = Promise.resolve().then(() => {
          const canvas = decodeImageCanvas(imgData);
          return canvas ? canvasToPng(canvas) : null;
        });
        imageCache.set(key, promise);
      }
      png = await promise;
    }

    if (!png || png.width < 1 || png.height < 1) {
      failedImages += 1;
      return;
    }

    const canonical: PdfMatrix = [
      1 / png.width,
      0,
      0,
      -1 / png.height,
      0,
      1,
    ];
    const pixelMatrix = multiply(ctm, canonical);
    const corners = [
      applyMatrix(pixelMatrix, 0, 0),
      applyMatrix(pixelMatrix, png.width, 0),
      applyMatrix(pixelMatrix, png.width, png.height),
      applyMatrix(pixelMatrix, 0, png.height),
    ];
    const xs = corners.map((point) => point.x);
    const ys = corners.map((point) => point.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const maxX = Math.max(...xs);
    const maxY = Math.max(...ys);
    const width = maxX - minX;
    const height = maxY - minY;
    if (!Number.isFinite(width) || !Number.isFinite(height)) return;
    if (width <= 0.001 || height <= 0.001) return;

    const [a, b, c, d] = pixelMatrix;
    const magnitude = Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d), 1);
    const epsilon = magnitude * 1e-4;
    const axisAligned =
      Math.abs(b) <= epsilon && Math.abs(c) <= epsilon && a > 0 && d > 0;

    let src = png.dataUrl;
    let naturalWidth = png.width;
    let naturalHeight = png.height;

    if (!axisAligned) {
      const out = outputImageDimensions(width, height);
      const canvas = createCanvas(out.width, out.height);
      if (!canvas) {
        failedImages += 1;
        return;
      }
      const context = canvas.getContext("2d");
      if (!context) {
        failedImages += 1;
        return;
      }
      const scaleX = out.width / width;
      const scaleY = out.height / height;
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.setTransform(
        a * scaleX,
        b * scaleY,
        c * scaleX,
        d * scaleY,
        (pixelMatrix[4] - minX) * scaleX,
        (pixelMatrix[5] - minY) * scaleY,
      );
      try {
        context.drawImage(png.canvas, 0, 0);
      } catch {
        failedImages += 1;
        return;
      }
      const baked = canvasToPng(canvas);
      if (!baked) {
        failedImages += 1;
        return;
      }
      src = baked.dataUrl;
      naturalWidth = baked.width;
      naturalHeight = baked.height;
    }

    const bounds: Bounds = { minX, minY, maxX, maxY };
    if (!acceptBounds(bounds)) return;
    flushPendingText();

    const shape: ImageShape = {
      id: newId(),
      type: "image",
      name: `${SHAPE_LABELS.image} ${++imageCount}`,
      x: round(minX),
      y: round(minY),
      width: round(width),
      height: round(height),
      src,
      naturalWidth: Math.max(1, Math.round(naturalWidth)),
      naturalHeight: Math.max(1, Math.round(naturalHeight)),
      fill: "transparent",
      stroke: "transparent",
      strokeWidth: 0,
      opacity: roundUnit(options.alpha),
      visible: true,
    };
    pushShape(shape);
  };

  const getImageObject = async (objId: unknown): Promise<Record<string, unknown> | null> => {
    if (typeof objId !== "string") return asRecord(objId);
    const pool = objId.startsWith("g_") ? commonObjs : pageObjs;
    const resolved = await resolvePoolObject(pool, objId);
    return asRecord(resolved);
  };

  const normalizeMaskImage = async (
    image: unknown,
  ): Promise<Record<string, unknown> | null> => {
    const record = asRecord(image);
    if (!record) return null;
    if (typeof record.data === "string") {
      const resolved = await resolvePoolObject(pageObjs, record.data);
      const resolvedRecord = asRecord(resolved);
      if (resolvedRecord) {
        return {
          ...resolvedRecord,
          width: record.width ?? resolvedRecord.width,
          height: record.height ?? resolvedRecord.height,
        };
      }
    }
    return record;
  };

  const showText = (args: unknown[]) => {
    const rawGlyphs = args[0];
    if (!rawGlyphs || typeof rawGlyphs !== "object") return;
    if (!("length" in rawGlyphs)) return;
    const glyphs = rawGlyphs as ArrayLike<unknown>;
    const font = state.font;
    const fontSize = state.fontSize;
    if (fontSize === 0) return;

    if (font.vertical) {
      verticalText += 1;
      return;
    }

    const fontDirection = state.fontDirection;
    const textHScale = state.textHScale * fontDirection;
    const charSpacing = state.charSpacing;
    const wordSpacing = state.wordSpacing;
    const spacingDir = -1;
    const widthAdvanceScale = fontSize * state.fontMatrix[0];
    const textMatrix = state.textMatrix ?? IDENTITY;
    const combined = multiply(state.ctm, textMatrix);
    const [ta, tb, tc, td] = combined;
    const horizontalLength = Math.hypot(ta, tb);
    const verticalLength = Math.hypot(tc, td);
    const unrotated =
      horizontalLength > 1e-9 &&
      verticalLength > 1e-9 &&
      ta > 0 &&
      td < 0 &&
      Math.abs(tb) <= horizontalLength * 0.02 &&
      Math.abs(tc) <= verticalLength * 0.02;
    const mode = state.textRenderingMode & 3;
    const visible = mode !== 3 && mode <= 2;
    const artboardFontSize = fontSize * verticalLength;
    const gapThreshold = Math.max(0.001, fontSize * Math.abs(textHScale) * 0.12);

    if (!unrotated && mode !== 3 && glyphs.length > 0) {
      rotatedText += 1;
    }
    if (
      unrotated &&
      visible &&
      glyphs.length > 0 &&
      Math.abs(state.textHScale - 1) > 0.02
    ) {
      scaledText += 1;
    }
    if (mode > 2 && mode !== 3 && glyphs.length > 0) {
      skippedTextModes += 1;
    }

    let x = 0;
    let text = "";
    let firstLocalX: number | null = null;
    let previousEndLocalX: number | null = null;
    let sawGlyph = false;

    for (let index = 0; index < glyphs.length; index += 1) {
      const glyph = glyphs[index];
      if (typeof glyph === "number") {
        if (Number.isFinite(glyph)) {
          x += (spacingDir * glyph * fontSize) / 1000;
        }
        continue;
      }
      const glyphRecord = asRecord(glyph);
      if (!glyphRecord) continue;

      const glyphWidth = toNumber(glyphRecord.width, 0);
      const spacing =
        (glyphRecord.isSpace === true ? wordSpacing : 0) + charSpacing;
      const originLocalX = state.x + x * textHScale;

      if (visible && unrotated) {
        const unicode = glyphRecord.unicode;
        let character =
          typeof unicode === "string"
            ? unicode
            : typeof unicode === "number" && unicode > 0
              ? String.fromCodePoint(unicode)
              : "";
        if (!character && typeof glyphRecord.fontChar === "string") {
          character = glyphRecord.fontChar;
        }

        if (character) {
          if (firstLocalX === null) firstLocalX = originLocalX;
          if (
            previousEndLocalX !== null &&
            text.length > 0 &&
            originLocalX - previousEndLocalX > gapThreshold &&
            !/\s$/.test(text) &&
            !/^\s/.test(character)
          ) {
            text += " ";
          }
          text += character;
          sawGlyph = true;
        }
      }

      const charWidth =
        glyphWidth * widthAdvanceScale + spacing * fontDirection;
      x += charWidth;
      previousEndLocalX = state.x + x * textHScale;
    }

    const finalLocalX = state.x + x * textHScale;
    state.x = finalLocalX;

    if (!sawGlyph || firstLocalX === null || text.trim().length === 0) return;
    if (!unrotated || !visible) return;

    const hasFill = mode === 0 || mode === 2;
    const hasStroke = mode === 1 || mode === 2;
    const fill =
      hasFill && state.fillColor && state.fillAlpha > 0.001
        ? state.fillColor
        : "transparent";
    const stroke =
      hasStroke && state.strokeColor && state.strokeAlpha > 0.001
        ? state.strokeColor
        : "transparent";
    if (fill === "transparent" && stroke === "transparent") return;

    const origin = applyMatrix(combined, firstLocalX, state.y + state.textRise);
    const end = applyMatrix(combined, finalLocalX, state.y + state.textRise);
    const strokeWidth =
      stroke === "transparent"
        ? 0
        : Math.max(
            0.5,
            (state.lineWidth > 0 ? state.lineWidth : 1) *
              matrixScale(state.ctm),
          );
    const opacity = hasFill && fill !== "transparent" ? state.fillAlpha : state.strokeAlpha;

    addTextFragment({
      text,
      x: origin.x,
      y: origin.y,
      endX: end.x,
      endY: end.y,
      fontSize: artboardFontSize,
      fontFamily: font.family,
      fontWeight: font.weight,
      fontStyle: font.italic ? "italic" : "normal",
      fill,
      stroke,
      strokeWidth,
      opacity,
    });
  };

  const handleGState = async (states: unknown) => {
    if (!Array.isArray(states)) return;
    const entries = states as unknown[];
    for (const entry of entries) {
      if (!Array.isArray(entry) || entry.length < 2) continue;
      const key = entry[0];
      const value = entry[1];
      switch (key) {
        case "LW":
          state.lineWidth = Math.abs(toNumber(value, state.lineWidth));
          break;
        case "ca":
          state.fillAlpha = clamp(toNumber(value, state.fillAlpha), 0, 1);
          break;
        case "CA":
          state.strokeAlpha = clamp(toNumber(value, state.strokeAlpha), 0, 1);
          break;
        case "LC":
          state.lineCap = Math.trunc(toNumber(value, 0));
          if (state.lineCap !== 0) styledStrokes += 1;
          break;
        case "LJ":
          state.lineJoin = Math.trunc(toNumber(value, 0));
          if (state.lineJoin !== 0) styledStrokes += 1;
          break;
        case "ML":
          state.miterLimit = toNumber(value, state.miterLimit);
          break;
        case "D": {
          if (Array.isArray(value) && Array.isArray(value[0])) {
            const dashArray = value[0].filter(
              (part): part is number =>
                typeof part === "number" && Number.isFinite(part),
            );
            state.dash = dashArray;
            if (dashArray.length > 0) styledStrokes += 1;
          }
          break;
        }
        case "Font": {
          if (Array.isArray(value) && value.length >= 2) {
            const fontRef = typeof value[0] === "string" ? value[0] : "";
            const size = toNumber(value[1], state.fontSize);
            if (fontRef) await applyFont(fontRef, size);
          }
          break;
        }
        case "TR":
          if (typeof value === "number") state.textRenderingMode = value;
          break;
        case "SMask":
          if (value && value !== "None" && value !== "none") softMasks += 1;
          break;
        case "BM":
          if (
            typeof value === "string" &&
            value !== "Normal" &&
            value !== "source-over"
          ) {
            softMasks += 1;
          }
          break;
        default:
          break;
      }
    }
  };

  for (let index = 0; index < fnArray.length; index += 1) {
    const fn = fnArray[index];
    const opName = reverseOps.get(fn) ?? "";
    const args = Array.isArray(argsArray[index])
      ? (argsArray[index] as unknown[])
      : [];

    if (annotationDepth > 0) {
      if (opName === "beginAnnotation") annotationDepth += 1;
      else if (opName === "endAnnotation") annotationDepth -= 1;
      continue;
    }

    switch (opName) {
      case "dependency": {
        const ids = args[0];
        if (Array.isArray(ids)) {
          for (const id of ids) {
            if (typeof id !== "string") continue;
            const pool = id.startsWith("g_") ? commonObjs : pageObjs;
            try {
              await resolvePoolObject(pool, id);
            } catch {
              // The interpreter will report the missing font/image if used.
            }
          }
        }
        break;
      }
      case "save":
        stateStack.push(cloneState(state));
        break;
      case "restore":
        if (stateStack.length > 0) {
          state = stateStack.pop() as GState;
        }
        pendingClip = null;
        break;
      case "transform": {
        const matrix = toMatrix(args);
        if (matrix) state.ctm = multiply(state.ctm, matrix);
        break;
      }
      case "setLineWidth":
        state.lineWidth = Math.abs(toNumber(args[0], state.lineWidth));
        break;
      case "setLineCap":
        state.lineCap = Math.trunc(toNumber(args[0], 0));
        if (state.lineCap !== 0) styledStrokes += 1;
        break;
      case "setLineJoin":
        state.lineJoin = Math.trunc(toNumber(args[0], 0));
        if (state.lineJoin !== 0) styledStrokes += 1;
        break;
      case "setMiterLimit":
        state.miterLimit = toNumber(args[0], state.miterLimit);
        break;
      case "setDash": {
        const dash = Array.isArray(args[0])
          ? args[0].filter(
              (part): part is number =>
                typeof part === "number" && Number.isFinite(part),
            )
          : [];
        state.dash = dash;
        if (dash.length > 0) styledStrokes += 1;
        break;
      }
      case "setGState":
        await handleGState(args[0]);
        break;
      case "setFillRGBColor":
      case "setFillColor":
      case "setFillGray":
      case "setFillCMYKColor":
        state.fillColor = colorFromValue(args[0]);
        break;
      case "setStrokeRGBColor":
      case "setStrokeColor":
      case "setStrokeGray":
      case "setStrokeCMYKColor":
        state.strokeColor = colorFromValue(args[0]);
        break;
      case "setFillTransparent":
        state.fillColor = null;
        break;
      case "setStrokeTransparent":
        state.strokeColor = null;
        break;
      case "setFillColorN":
      case "setStrokeColorN": {
        const color = colorFromValue(args[0]);
        if (color) {
          if (opName === "setFillColorN") state.fillColor = color;
          else state.strokeColor = color;
        } else {
          unsupportedPatterns += 1;
          if (opName === "setFillColorN") state.fillColor = null;
          else state.strokeColor = null;
        }
        break;
      }
      case "shadingFill":
        unsupportedGradients += 1;
        paintOpCount += 1;
        break;
      case "clip":
        pendingClip = "normal";
        break;
      case "eoClip":
        pendingClip = "evenodd";
        break;
      case "constructPath": {
        const paintOpValue = args[0];
        const paintOpName =
          typeof paintOpValue === "number"
            ? reverseOps.get(paintOpValue) ?? ""
            : "";
        const buffers = args[1];
        let buffer: ArrayLike<number> | null = null;
        if (Array.isArray(buffers) || ArrayBuffer.isView(buffers)) {
          const first = (buffers as ArrayLike<unknown>)[0];
          if (
            first &&
            (Array.isArray(first) || ArrayBuffer.isView(first))
          ) {
            buffer = first as ArrayLike<number>;
          }
        }
        if (!buffer || buffer.length === 0) {
          if (pendingClip && paintOpName === "endPath") {
            // Empty clip path; nothing to apply.
            pendingClip = null;
          }
          break;
        }
        if (paintOpName === "endPath") {
          // A clip may be attached to an endPath paint (W n).
          if (pendingClip) {
            const contours = parseDrawPath(buffer)
              .map((contour) => ({
                nodes: transformNodes(contour.nodes, state.ctm),
                closed: contour.closed,
              }))
              .filter((contour) => contour.nodes.length >= 2);
            const bounds = boundsOfContours(contours);
            if (bounds) state.clip = intersectClip(state.clip, bounds);
            state.clipExplicit = true;
            pendingClip = null;
          }
          break;
        }
        consumePath(buffer, paintOpName);
        break;
      }
      case "rawFillPath": {
        if (!state.fillColor) break;
        const raw = args[0];
        let buffer: ArrayLike<number> | null = null;
        if (raw && (Array.isArray(raw) || ArrayBuffer.isView(raw))) {
          const maybeFirst = (raw as ArrayLike<unknown>)[0];
          if (
            typeof maybeFirst === "number" ||
            maybeFirst === undefined
          ) {
            buffer = raw as ArrayLike<number>;
          } else if (
            maybeFirst &&
            (Array.isArray(maybeFirst) || ArrayBuffer.isView(maybeFirst))
          ) {
            buffer = maybeFirst as ArrayLike<number>;
          }
        }
        if (buffer && buffer.length > 0) {
          paintOpCount += 1;
          const contours = parseDrawPath(buffer);
          emitFill(contours, state.ctm, state.fillColor, state.fillAlpha);
        }
        break;
      }
      case "paintFormXObjectBegin": {
        stateStack.push(cloneState(state));
        const matrix = toMatrix(args[0]);
        if (matrix) state.ctm = multiply(state.ctm, matrix);
        const bbox = args[1];
        if (Array.isArray(bbox) && bbox.length >= 4) {
          const x0 = toNumber(bbox[0]);
          const y0 = toNumber(bbox[1]);
          const x1 = toNumber(bbox[2]);
          const y1 = toNumber(bbox[3]);
          const corners = [
            applyMatrix(state.ctm, x0, y0),
            applyMatrix(state.ctm, x1, y0),
            applyMatrix(state.ctm, x1, y1),
            applyMatrix(state.ctm, x0, y1),
          ];
          const xs = corners.map((point) => point.x);
          const ys = corners.map((point) => point.y);
          state.clip = intersectClip(state.clip, {
            minX: Math.min(...xs),
            minY: Math.min(...ys),
            maxX: Math.max(...xs),
            maxY: Math.max(...ys),
          });
          state.clipExplicit = true;
        }
        break;
      }
      case "paintFormXObjectEnd":
      case "endGroup":
        if (stateStack.length > 0) {
          state = stateStack.pop() as GState;
        }
        pendingClip = null;
        break;
      case "beginGroup": {
        stateStack.push(cloneState(state));
        const group = asRecord(args[0]);
        if (group) {
          if (
            group.hasSoftMask === true ||
            group.smask ||
            group.knockout === true
          ) {
            softMasks += 1;
          }
          const bbox = group.bbox;
          if (Array.isArray(bbox) && bbox.length >= 4) {
            const groupMatrix = toMatrix(group.matrix) ?? IDENTITY;
            const combined = multiply(state.ctm, groupMatrix);
            const x0 = toNumber(bbox[0]);
            const y0 = toNumber(bbox[1]);
            const x1 = toNumber(bbox[2]);
            const y1 = toNumber(bbox[3]);
            const corners = [
              applyMatrix(combined, x0, y0),
              applyMatrix(combined, x1, y0),
              applyMatrix(combined, x1, y1),
              applyMatrix(combined, x0, y1),
            ];
            const xs = corners.map((point) => point.x);
            const ys = corners.map((point) => point.y);
            state.clip = intersectClip(state.clip, {
              minX: Math.min(...xs),
              minY: Math.min(...ys),
              maxX: Math.max(...xs),
              maxY: Math.max(...ys),
            });
            state.clipExplicit = true;
          }
        }
        break;
      }
      case "beginText":
        state.textMatrix = null;
        state.textMatrixScale = 1;
        state.x = 0;
        state.lineX = 0;
        state.y = 0;
        state.lineY = 0;
        break;
      case "endText":
        break;
      case "setFont": {
        const fontRef = typeof args[0] === "string" ? args[0] : "";
        const size = toNumber(args[1], state.fontSize);
        if (fontRef) await applyFont(fontRef, size);
        break;
      }
      case "setCharSpacing":
        state.charSpacing = toNumber(args[0], state.charSpacing);
        break;
      case "setWordSpacing":
        state.wordSpacing = toNumber(args[0], state.wordSpacing);
        break;
      case "setHScale":
        state.textHScale = toNumber(args[0], 100) / 100;
        break;
      case "setLeading":
        state.leading = -toNumber(args[0], 0);
        break;
      case "setTextRise":
        state.textRise = toNumber(args[0], state.textRise);
        break;
      case "setTextRenderingMode":
        state.textRenderingMode = Math.trunc(toNumber(args[0], 0));
        break;
      case "moveText":
        state.x = state.lineX = state.lineX + toNumber(args[0], 0);
        state.y = state.lineY = state.lineY + toNumber(args[1], 0);
        break;
      case "setLeadingMoveText":
        state.leading = toNumber(args[1], 0);
        state.x = state.lineX = state.lineX + toNumber(args[0], 0);
        state.y = state.lineY = state.lineY + toNumber(args[1], 0);
        break;
      case "setTextMatrix": {
        const matrix = toMatrix(args[0]);
        if (matrix) {
          state.textMatrix = matrix;
          state.textMatrixScale = Math.hypot(matrix[0], matrix[1]) || 1;
          state.x = 0;
          state.lineX = 0;
          state.y = 0;
          state.lineY = 0;
        }
        break;
      }
      case "nextLine":
        state.y = state.lineY = state.lineY + state.leading;
        state.x = state.lineX;
        break;
      case "showText":
        paintOpCount += 1;
        showText(args);
        break;
      case "showSpacedText": {
        const raw = args[0];
        if (Array.isArray(raw)) {
          const combined: unknown[] = [];
          for (const part of raw) {
            if (Array.isArray(part)) combined.push(...part);
            else if (typeof part === "number") combined.push(part);
          }
          paintOpCount += 1;
          showText([combined]);
        }
        break;
      }
      case "nextLineShowText":
        state.y = state.lineY = state.lineY + state.leading;
        state.x = state.lineX;
        paintOpCount += 1;
        showText(args);
        break;
      case "nextLineSetSpacingShowText": {
        state.y = state.lineY = state.lineY + state.leading;
        state.x = state.lineX;
        state.wordSpacing = toNumber(args[0], state.wordSpacing);
        state.charSpacing = toNumber(args[1], state.charSpacing);
        paintOpCount += 1;
        showText([args[2]]);
        break;
      }
      case "paintImageXObject": {
        const imageObj = await getImageObject(args[0]);
        if (!imageObj) {
          failedImages += 1;
          break;
        }
        paintOpCount += 1;
        await placeRenderedImage(imageObj, state.ctm, {
          alpha: state.fillAlpha,
        });
        break;
      }
      case "paintImageXObjectRepeat": {
        const imageObj = await getImageObject(args[0]);
        const scaleX = toNumber(args[1], 1);
        const scaleY = toNumber(args[2], 1);
        const positions = args[3];
        if (!imageObj) {
          failedImages += 1;
          break;
        }
        if (positions && typeof positions === "object" && "length" in positions) {
          const values = positions as ArrayLike<number>;
          paintOpCount += 1;
          for (let i = 0; i + 1 < values.length; i += 2) {
            const repeatMatrix: PdfMatrix = [
              scaleX,
              0,
              0,
              scaleY,
              toNumber(values[i]),
              toNumber(values[i + 1]),
            ];
            const ctm = multiply(state.ctm, repeatMatrix);
            await placeRenderedImage(imageObj, ctm, { alpha: state.fillAlpha });
          }
        }
        break;
      }
      case "paintInlineImageXObject": {
        const image = asRecord(args[0]);
        if (!image) {
          failedImages += 1;
          break;
        }
        paintOpCount += 1;
        await placeRenderedImage(image, state.ctm, { alpha: state.fillAlpha });
        break;
      }
      case "paintInlineImageXObjectGroup": {
        const atlas = asRecord(args[0]);
        const atlasCanvas = atlas ? decodeImageCanvas(atlas) : null;
        const map = Array.isArray(args[1]) ? (args[1] as unknown[]) : [];
        if (!atlas || !atlasCanvas) {
          failedImages += 1;
          break;
        }
        paintOpCount += 1;
        for (const entryValue of map) {
          const entry = asRecord(entryValue);
          if (!entry) continue;
          const transform = toMatrix(entry.transform);
          const sx = toNumber(entry.x, 0);
          const sy = toNumber(entry.y, 0);
          const sw = Math.max(1, toNumber(entry.w, 0));
          const sh = Math.max(1, toNumber(entry.h, 0));
          const cropped = cropCanvas(atlasCanvas, sx, sy, sw, sh);
          if (!cropped) {
            failedImages += 1;
            continue;
          }
          const cropRecord = {
            width: cropped.width,
            height: cropped.height,
            kind: 3,
            data: null,
            bitmap: cropped,
          };
          const ctm = transform
            ? multiply(state.ctm, transform)
            : state.ctm;
          await placeRenderedImage(cropRecord, ctm, { alpha: state.fillAlpha });
        }
        break;
      }
      case "paintImageMaskXObject": {
        const image = await normalizeMaskImage(args[0]);
        if (!image) {
          failedImages += 1;
          break;
        }
        paintOpCount += 1;
        await placeRenderedImage(image, state.ctm, {
          mask: true,
          maskColor: state.fillColor,
          alpha: state.fillAlpha,
        });
        break;
      }
      case "paintImageMaskXObjectRepeat": {
        const image = await normalizeMaskImage(args[0]);
        const scaleX = toNumber(args[1], 1);
        const skewX = toNumber(args[2], 0);
        const skewY = toNumber(args[3], 0);
        const scaleY = toNumber(args[4], 1);
        const positions = args[5];
        if (!image) {
          failedImages += 1;
          break;
        }
        if (positions && typeof positions === "object" && "length" in positions) {
          const values = positions as ArrayLike<number>;
          paintOpCount += 1;
          for (let i = 0; i + 1 < values.length; i += 2) {
            const repeatMatrix: PdfMatrix = [
              scaleX,
              skewX,
              skewY,
              scaleY,
              toNumber(values[i]),
              toNumber(values[i + 1]),
            ];
            const ctm = multiply(state.ctm, repeatMatrix);
            await placeRenderedImage(image, ctm, {
              mask: true,
              maskColor: state.fillColor,
              alpha: state.fillAlpha,
            });
          }
        }
        break;
      }
      case "paintImageMaskXObjectGroup": {
        const images = Array.isArray(args[0]) ? (args[0] as unknown[]) : [];
        paintOpCount += 1;
        for (const item of images) {
          const record = asRecord(item);
          if (!record) continue;
          const image = await normalizeMaskImage(record);
          if (!image) {
            failedImages += 1;
            continue;
          }
          const transform = toMatrix(record.transform);
          const ctm = transform
            ? multiply(state.ctm, transform)
            : state.ctm;
          await placeRenderedImage(image, ctm, {
            mask: true,
            maskColor: state.fillColor,
            alpha: state.fillAlpha,
          });
        }
        break;
      }
      case "paintSolidColorImageMask": {
        if (!state.fillColor) break;
        paintOpCount += 1;
        const unitContour: Contour[] = [
          {
            nodes: [
              { x: 0, y: 0 },
              { x: 1, y: 0 },
              { x: 1, y: 1 },
              { x: 0, y: 1 },
            ],
            closed: true,
          },
        ];
        emitFill(unitContour, state.ctm, state.fillColor, state.fillAlpha);
        break;
      }
      case "beginAnnotation":
        annotationDepth += 1;
        break;
      case "endAnnotation":
        break;
      case "beginCompat":
      case "endCompat":
        break;
      default: {
        if (!opName) {
          // Unknown numeric operator; ignore numeric values that aren't ops.
          break;
        }
        if (IGNORED_OPS.has(opName)) break;
        // Operators that can visibly change artwork but aren't supported.
        if (
          opName === "shadingFill" ||
          opName === "paintXObject"
        ) {
          unknownVisualOps += 1;
        }
        break;
      }
    }
  }

  flushPendingText();

  // Drop cached canvases so large pages can be garbage-collected promptly.
  imageCache.clear();
  maskCache.clear();

  const warnings: string[] = [];
  if (rotatedText > 0) {
    warnings.push(
      "Rotated PDF text was skipped because text layers cannot be rotated.",
    );
  }
  if (verticalText > 0) {
    warnings.push("Vertical PDF text was skipped.");
  }
  if (scaledText > 0) {
    warnings.push(
      "Horizontally scaled PDF text was normalized to its font size.",
    );
  }
  if (skippedTextModes > 0) {
    warnings.push("Some outlined or clipping PDF text was skipped.");
  }
  if (unsupportedGradients > 0 || unsupportedPatterns > 0) {
    warnings.push(
      "Gradient or pattern-filled PDF artwork is not supported and was skipped.",
    );
  }
  if (styledStrokes > 0) {
    warnings.push(
      "Dashed lines or custom stroke caps and joins were drawn with a standard solid stroke.",
    );
  }
  if (failedImages > 0) {
    warnings.push(
      "Some embedded PDF images could not be converted and were skipped.",
    );
  }
  if (clipApproximations > 0) {
    warnings.push("Some PDF clipping masks were approximated.");
  }
  if (softMasks > 0) {
    warnings.push("PDF transparency masks and blend modes were approximated.");
  }
  if (truncatedContent > 0) {
    warnings.push(
      "Very complex PDF paths or layers were simplified to fit editor limits.",
    );
  }
  if (unknownVisualOps > 0) {
    warnings.push("Some unsupported PDF drawing operations were skipped.");
  }

  return {
    shapes,
    warnings,
    needsRasterFallback: shapes.length === 0 && paintOpCount > 0,
  };
}
