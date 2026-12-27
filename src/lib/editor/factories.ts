import {
  DEFAULT_BARCODE_DATA,
  DEFAULT_BARCODE_FONT_SIZE,
  DEFAULT_BARCODE_HEIGHT,
  DEFAULT_BARCODE_QUIET_ZONE,
  DEFAULT_BARCODE_WIDTH,
  DEFAULT_QR_DATA,
  DEFAULT_QR_QUIET_ZONE,
  DEFAULT_QR_SIZE,
} from "./codes";
import { rectFromPoints } from "./geometry";
import { polygonNodes, starNodes } from "./path";
import { DEFAULT_TEXT_FONT } from "./text";
import type {
  Artboard,
  BarcodeFormat,
  BarcodeShape,
  DragTool,
  ImageShape,
  PathNode,
  PathShape,
  Point,
  QrCodeShape,
  QrErrorCorrection,
  QrModuleShape,
  Shape,
  ShapeType,
  TextMode,
  TextShape,
} from "./types";

export const DEFAULT_FILL = "#ff6b57";
export const DEFAULT_STROKE = "#1f2430";
export const DEFAULT_STROKE_WIDTH = 2;
export const DEFAULT_RADIUS = 16;
export const DEFAULT_LINE_WIDTH = 3;

/** Defaults for the regular drawing primitives. */
export const POLYGON_SIDES = 6;
export const STAR_POINTS = 5;

/** Imported images fill at most this share of the artboard. */
const IMAGE_FIT_RATIO = 0.8;

/** Defaults for text layers. */
export const DEFAULT_TEXT_SIZE = 32;
export const DEFAULT_TEXT_WIDTH = 320;
export const DEFAULT_TEXT_LINE_HEIGHT = 1.25;
export const DEFAULT_TEXT_FILL = "#1f2430";

export const SHAPE_LABELS: Record<ShapeType, string> = {
  rect: "Rectangle",
  ellipse: "Ellipse",
  line: "Line",
  path: "Path",
  image: "Image",
  text: "Text",
  barcode: "Barcode",
  qr: "QR code",
};

export function newId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `shape-${Math.random().toString(36).slice(2, 10)}`;
}

export function nextShapeName(shapes: Shape[], type: ShapeType) {
  const count = shapes.filter((shape) => shape.type === type).length + 1;
  return `${SHAPE_LABELS[type]} ${count}`;
}

/**
 * Creates a freeform path layer. Pen and pencil drawings default to a coral-colored
 * stroke with no fill, which is what users expect from a drawing tool.
 */
export function createPathShape(
  nodes: PathNode[],
  closed: boolean,
  name: string,
  style: {
    fill?: string;
    stroke?: string;
    strokeWidth?: number;
    holes?: PathNode[][];
  } = {},
  id = newId(),
): PathShape {
  return {
    id,
    type: "path",
    name,
    nodes,
    closed,
    ...(style.holes && style.holes.length > 0 ? { holes: style.holes } : {}),
    fill: style.fill ?? "transparent",
    stroke: style.stroke ?? DEFAULT_FILL,
    strokeWidth: style.strokeWidth ?? DEFAULT_LINE_WIDTH,
    opacity: 1,
    visible: true,
  };
}

export type ShapeStyle = {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
};

/**
 * Creates a shape from a drag gesture on the canvas.
 * Lines run from `start` to `end`; boxes are normalized from both points.
 */
export function createShape(
  type: DragTool,
  start: Point,
  end: Point,
  name: string,
  id = newId(),
  style: ShapeStyle = {},
): Shape {
  const base = {
    id,
    name,
    opacity: 1,
    visible: true,
  };

  if (type === "line") {
    return {
      ...base,
      type: "line",
      fill: "transparent",
      stroke: style.stroke ?? DEFAULT_FILL,
      strokeWidth: Math.max(DEFAULT_LINE_WIDTH, style.strokeWidth ?? 0),
      x1: start.x,
      y1: start.y,
      x2: end.x,
      y2: end.y,
    };
  }

  const bounds = rectFromPoints(start, end);
  const fill = style.fill ?? DEFAULT_FILL;
  const stroke = style.stroke ?? DEFAULT_STROKE;
  const strokeWidth = style.strokeWidth ?? 0;

  if (type === "polygon" || type === "star") {
    const nodes =
      type === "polygon"
        ? polygonNodes(bounds, POLYGON_SIDES)
        : starNodes(bounds, STAR_POINTS);

    return createPathShape(
      nodes,
      true,
      name,
      { fill, stroke, strokeWidth },
      id,
    );
  }

  if (type === "ellipse") {
    return {
      ...base,
      type: "ellipse",
      fill,
      stroke,
      strokeWidth,
      ...bounds,
    };
  }

  return {
    ...base,
    type: "rect",
    fill,
    stroke,
    strokeWidth,
    radius: DEFAULT_RADIUS,
    ...bounds,
  };
}

/**
 * Creates an image layer centered on the artboard. Images keep their natural
 * proportions and are only scaled down when they would overflow the artboard.
 */
export function createImageShape(
  image: { src: string; width: number; height: number },
  artboard: Artboard,
  name: string,
  id = newId(),
): ImageShape {
  const naturalWidth = Math.max(1, image.width);
  const naturalHeight = Math.max(1, image.height);
  const scale = Math.min(
    1,
    (artboard.width * IMAGE_FIT_RATIO) / naturalWidth,
    (artboard.height * IMAGE_FIT_RATIO) / naturalHeight,
  );
  const width = Math.max(1, naturalWidth * scale);
  const height = Math.max(1, naturalHeight * scale);

  return {
    id,
    type: "image",
    name,
    x: (artboard.width - width) / 2,
    y: (artboard.height - height) / 2,
    width,
    height,
    src: image.src,
    naturalWidth,
    naturalHeight,
    fill: "transparent",
    stroke: "transparent",
    strokeWidth: 0,
    opacity: 1,
    visible: true,
  };
}

/** Creates a generated barcode layer at the given box. */
export function createBarcodeShape(
  box: { x: number; y: number; width?: number; height?: number },
  name: string,
  options: {
    id?: string;
    format?: BarcodeFormat;
    data?: string;
    showText?: boolean;
    fontSize?: number;
    background?: string;
    quietZone?: number;
    fill?: string;
  } = {},
): BarcodeShape {
  return {
    id: options.id ?? newId(),
    type: "barcode",
    name,
    x: box.x,
    y: box.y,
    width: Math.max(80, box.width ?? DEFAULT_BARCODE_WIDTH),
    height: Math.max(48, box.height ?? DEFAULT_BARCODE_HEIGHT),
    data: options.data ?? DEFAULT_BARCODE_DATA,
    format: options.format ?? "code128",
    showText: options.showText ?? true,
    fontSize: options.fontSize ?? DEFAULT_BARCODE_FONT_SIZE,
    background: options.background ?? "#ffffff",
    quietZone: options.quietZone ?? DEFAULT_BARCODE_QUIET_ZONE,
    fill: options.fill ?? "#111827",
    stroke: "transparent",
    strokeWidth: 0,
    opacity: 1,
    visible: true,
  };
}

/** Creates a generated QR code layer at the given box. */
export function createQrShape(
  box: { x: number; y: number; width?: number; height?: number },
  name: string,
  options: {
    id?: string;
    data?: string;
    errorCorrection?: QrErrorCorrection;
    moduleShape?: QrModuleShape;
    background?: string;
    quietZone?: number;
    fill?: string;
  } = {},
): QrCodeShape {
  return {
    id: options.id ?? newId(),
    type: "qr",
    name,
    x: box.x,
    y: box.y,
    width: Math.max(64, box.width ?? DEFAULT_QR_SIZE),
    height: Math.max(64, box.height ?? DEFAULT_QR_SIZE),
    data: options.data ?? DEFAULT_QR_DATA,
    errorCorrection: options.errorCorrection ?? "M",
    moduleShape: options.moduleShape ?? "square",
    background: options.background ?? "#ffffff",
    quietZone: options.quietZone ?? DEFAULT_QR_QUIET_ZONE,
    fill: options.fill ?? "#111827",
    stroke: "transparent",
    strokeWidth: 0,
    opacity: 1,
    visible: true,
  };
}

/** Creates an empty text layer anchored at `point`. New text is artistic
 * (point text that hugs its content) unless `mode: "paragraph"` is passed. */
export function createTextShape(
  point: Point,
  name: string,
  options: {
    width?: number;
    text?: string;
    id?: string;
    mode?: TextMode;
    fill?: string;
  } = {},
): TextShape {
  return {
    id: options.id ?? newId(),
    type: "text",
    name,
    x: point.x,
    y: point.y,
    width: Math.max(24, options.width ?? DEFAULT_TEXT_WIDTH),
    mode: options.mode ?? "artistic",
    text: options.text ?? "",
    fontSize: DEFAULT_TEXT_SIZE,
    fontFamily: DEFAULT_TEXT_FONT,
    fontWeight: 400,
    fontStyle: "normal",
    align: "left",
    lineHeight: DEFAULT_TEXT_LINE_HEIGHT,
    fill: options.fill ?? DEFAULT_TEXT_FILL,
    stroke: "transparent",
    strokeWidth: 0,
    opacity: 1,
    visible: true,
  };
}
