/**
 * Import helpers for SVG artwork and VectorPilot JSON documents.
 *
 * The SVG reader intentionally supports the primitives the editor can draw
 * (rect, circle, ellipse, line, text and paths). Transforms are baked into the
 * geometry and the artwork is fitted into the artboard. Arc-only paths are
 * skipped because the editor stores cubic segments.
 */

import { newId, SHAPE_LABELS } from "@/lib/editor/factories";
import { DEFAULT_TEXT_FONT, measureTextWidth } from "@/lib/editor/text";
import type {
  Artboard,
  PathNode,
  Point,
  Shape,
} from "@/lib/editor/types";

type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const FIT_PADDING = 48;
const MAX_IMPORT_SCALE = 8;

const SKIP_TAGS = new Set([
  "defs",
  "clippath",
  "mask",
  "marker",
  "symbol",
  "pattern",
  "lineargradient",
  "radialgradient",
  "filter",
  "style",
  "title",
  "desc",
  "metadata",
  "foreignobject",
]);

const UNSUPPORTED_TAGS = new Set([
  "tspan",
  "image",
  "use",
  "polygon",
  "polyline",
  "video",
  "canvas",
]);

function multiply(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function applyMatrix(matrix: Matrix, point: Point): Point {
  return {
    x: matrix[0] * point.x + matrix[2] * point.y + matrix[4],
    y: matrix[1] * point.x + matrix[3] * point.y + matrix[5],
  };
}

function matrixScale(matrix: Matrix): number {
  const determinant = matrix[0] * matrix[3] - matrix[1] * matrix[2];
  return Math.sqrt(Math.abs(determinant)) || 1;
}

function parseTransform(value: string): Matrix {
  let matrix: Matrix = IDENTITY;
  const pattern = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/gi;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(value))) {
    const name = match[1].toLowerCase();
    const args = match[2]
      .split(/[\s,]+/)
      .map((part) => Number.parseFloat(part))
      .filter((part) => Number.isFinite(part));

    let next: Matrix = IDENTITY;

    if (name === "matrix" && args.length >= 6) {
      next = [args[0], args[1], args[2], args[3], args[4], args[5]];
    } else if (name === "translate" && args.length >= 1) {
      next = [1, 0, 0, 1, args[0], args[1] ?? 0];
    } else if (name === "scale" && args.length >= 1) {
      next = [args[0], 0, 0, args[1] ?? args[0], 0, 0];
    } else if (name === "rotate" && args.length >= 1) {
      const radians = (args[0] * Math.PI) / 180;
      const cos = Math.cos(radians);
      const sin = Math.sin(radians);
      const rotation: Matrix = [cos, sin, -sin, cos, 0, 0];

      if (args.length >= 3) {
        const [, cx, cy] = args;
        next = multiply(
          multiply([1, 0, 0, 1, cx, cy], rotation),
          [1, 0, 0, 1, -cx, -cy],
        );
      } else {
        next = rotation;
      }
    }

    matrix = multiply(matrix, next);
  }

  return matrix;
}

function num(element: Element, name: string, fallback = 0): number {
  const value = Number.parseFloat(element.getAttribute(name) ?? "");
  return Number.isFinite(value) ? value : fallback;
}

function styleValue(element: Element, name: string): string | null {
  const inline = element.getAttribute("style");
  if (inline) {
    for (const declaration of inline.split(";")) {
      const [property, ...rest] = declaration.split(":");
      if (property?.trim() === name) {
        return rest.join(":").trim() || null;
      }
    }
  }
  return element.getAttribute(name);
}

type Paint = {
  fill: string;
  stroke: string;
  strokeWidth: number;
  opacity: number;
  fillOpacity: number;
  strokeOpacity: number;
};

const INITIAL_PAINT: Paint = {
  fill: "black",
  stroke: "none",
  strokeWidth: 1,
  opacity: 1,
  fillOpacity: 1,
  strokeOpacity: 1,
};

function resolvePaint(element: Element, inherited: Paint): Paint {
  const fill = styleValue(element, "fill");
  const stroke = styleValue(element, "stroke");
  const strokeWidth = styleValue(element, "stroke-width");
  const opacity = styleValue(element, "opacity");
  const fillOpacity = styleValue(element, "fill-opacity");
  const strokeOpacity = styleValue(element, "stroke-opacity");

  const parseNumber = (value: string | null, fallback: number) => {
    if (value === null) return fallback;
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };

  return {
    fill: fill ?? inherited.fill,
    stroke: stroke ?? inherited.stroke,
    strokeWidth: Math.max(0, parseNumber(strokeWidth, inherited.strokeWidth)),
    opacity: Math.min(
      1,
      Math.max(0, inherited.opacity * parseNumber(opacity, 1)),
    ),
    fillOpacity: Math.min(
      1,
      Math.max(0, inherited.fillOpacity * parseNumber(fillOpacity, 1)),
    ),
    strokeOpacity: Math.min(
      1,
      Math.max(0, inherited.strokeOpacity * parseNumber(strokeOpacity, 1)),
    ),
  };
}

function normalizeColor(value: string, fallback: string): string {
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  if (trimmed === "none" || trimmed === "transparent") return "transparent";
  if (trimmed.startsWith("url(") || trimmed.startsWith("context-")) {
    return fallback;
  }

  try {
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return fallback;

    context.fillStyle = "#010203";
    context.fillStyle = trimmed;
    const normalized = context.fillStyle;
    return normalized === "#010203" && trimmed !== "#010203"
      ? fallback
      : normalized;
  } catch {
    return fallback;
  }
}

function boundsOf(points: Point[]) {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);

  return {
    x: minX,
    y: minY,
    width: Math.max(maxX - minX, 1),
    height: Math.max(maxY - minY, 1),
  };
}

const SVG_TEXT_LINE_HEIGHT = 1.25;

function svgFontWeight(element: Element): number {
  const raw = styleValue(element, "font-weight")?.trim().toLowerCase();
  if (!raw) return 400;
  if (raw === "bold" || raw === "bolder") return 700;
  if (raw === "normal" || raw === "lighter") return 400;

  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return 400;
  return Math.min(900, Math.max(100, Math.round(value / 100) * 100));
}

function svgFontFamily(element: Element): string {
  const raw = styleValue(element, "font-family");
  if (!raw) return DEFAULT_TEXT_FONT;

  const cleaned = raw.replace(/["']/g, "").trim().slice(0, 200);
  return cleaned || DEFAULT_TEXT_FONT;
}

function round(value: number): number {
  return Number(value.toFixed(3));
}

type SvgSubpath = {
  nodes: PathNode[];
  closed: boolean;
};

/**
 * Parses SVG path data into cubic-aware subpaths. Supports the commands pen
 * tools emit (M, L, H, V, C, S, Q, T, Z). Arc commands are rejected so callers
 * can skip the element instead of importing distorted geometry.
 */
function parsePathData(data: string): SvgSubpath[] | null {
  const tokens = data.match(
    /[a-z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/gi,
  );
  if (!tokens) return [];

  const subpaths: SvgSubpath[] = [];
  let index = 0;
  let command = "";
  let current: Point = { x: 0, y: 0 };
  let subpathStart: Point = { x: 0, y: 0 };
  let nodes: PathNode[] = [];
  let cubicControl: Point | null = null;
  let quadraticControl: Point | null = null;

  const flush = (closed: boolean) => {
    if (nodes.length >= 2) subpaths.push({ nodes, closed });
    nodes = [];
  };

  const resetControls = () => {
    cubicControl = null;
    quadraticControl = null;
  };

  const ensureNode = () => {
    if (nodes.length === 0) nodes.push({ x: current.x, y: current.y });
    return nodes[nodes.length - 1];
  };

  const readNumber = (): number | null => {
    const token = tokens[index];
    if (token === undefined || /[a-z]/i.test(token)) return null;
    const value = Number.parseFloat(token);
    if (!Number.isFinite(value)) return null;
    index += 1;
    return value;
  };

  const readPoint = (relative: boolean): Point | null => {
    const x = readNumber();
    const y = readNumber();
    if (x === null || y === null) return null;
    return relative ? { x: current.x + x, y: current.y + y } : { x, y };
  };

  while (index < tokens.length) {
    const token = tokens[index];

    if (/[a-z]/i.test(token)) {
      command = token;
      index += 1;
    } else if (!command) {
      return null;
    }

    const upper = command.toUpperCase();
    const relative = command !== upper;

    if (upper === "Z") {
      flush(true);
      current = { ...subpathStart };
      command = "";
      resetControls();
      continue;
    }

    if (upper === "M") {
      const point = readPoint(relative);
      if (!point) return null;

      flush(false);
      current = point;
      subpathStart = point;
      nodes = [{ x: point.x, y: point.y }];
      // Extra coordinate pairs after a move are implicit line segments.
      command = relative ? "l" : "L";
      resetControls();
      continue;
    }

    if (upper === "L" || upper === "H" || upper === "V") {
      let point: Point | null;

      if (upper === "L") {
        point = readPoint(relative);
      } else if (upper === "H") {
        const value = readNumber();
        point =
          value === null
            ? null
            : { x: relative ? current.x + value : value, y: current.y };
      } else {
        const value = readNumber();
        point =
          value === null
            ? null
            : { x: current.x, y: relative ? current.y + value : value };
      }

      if (!point) return null;

      ensureNode();
      nodes.push({ x: point.x, y: point.y });
      current = point;
      resetControls();
      continue;
    }

    if (upper === "C" || upper === "S") {
      let control1: Point;

      if (upper === "C") {
        const point = readPoint(relative);
        if (!point) return null;
        control1 = point;
      } else {
        control1 = cubicControl
          ? {
              x: current.x * 2 - cubicControl.x,
              y: current.y * 2 - cubicControl.y,
            }
          : { ...current };
      }

      const control2 = readPoint(relative);
      const end = readPoint(relative);
      if (!control2 || !end) return null;

      const from = ensureNode();
      from.outX = control1.x;
      from.outY = control1.y;
      nodes.push({ x: end.x, y: end.y, inX: control2.x, inY: control2.y });
      current = end;
      cubicControl = control2;
      quadraticControl = null;
      continue;
    }

    if (upper === "Q" || upper === "T") {
      let control: Point;

      if (upper === "Q") {
        const point = readPoint(relative);
        if (!point) return null;
        control = point;
      } else {
        control = quadraticControl
          ? {
              x: current.x * 2 - quadraticControl.x,
              y: current.y * 2 - quadraticControl.y,
            }
          : { ...current };
      }

      const end = readPoint(relative);
      if (!end) return null;

      const control1 = {
        x: current.x + ((control.x - current.x) * 2) / 3,
        y: current.y + ((control.y - current.y) * 2) / 3,
      };
      const control2 = {
        x: end.x + ((control.x - end.x) * 2) / 3,
        y: end.y + ((control.y - end.y) * 2) / 3,
      };

      const from = ensureNode();
      from.outX = control1.x;
      from.outY = control1.y;
      nodes.push({ x: end.x, y: end.y, inX: control2.x, inY: control2.y });
      current = end;
      quadraticControl = control;
      cubicControl = null;
      continue;
    }

    // Arcs and unknown commands cannot be represented faithfully.
    return null;
  }

  flush(false);
  return subpaths;
}

function transformPathNodes(nodes: PathNode[], matrix: Matrix): PathNode[] {
  return nodes.map((node) => {
    const anchor = applyMatrix(matrix, node);
    const result: PathNode = {
      x: round(anchor.x),
      y: round(anchor.y),
    };

    if (node.inX !== undefined && node.inY !== undefined) {
      const control = applyMatrix(matrix, { x: node.inX, y: node.inY });
      result.inX = round(control.x);
      result.inY = round(control.y);
    }

    if (node.outX !== undefined && node.outY !== undefined) {
      const control = applyMatrix(matrix, { x: node.outX, y: node.outY });
      result.outX = round(control.x);
      result.outY = round(control.y);
    }

    return result;
  });
}

export type SvgImportResult = {
  shapes: Shape[];
  skipped: number;
};

export function parseSvgArtwork(
  text: string,
  artboard: Artboard,
): SvgImportResult {
  const parser = new DOMParser();
  const parsed = parser.parseFromString(text, "image/svg+xml");

  if (parsed.querySelector("parsererror")) {
    throw new Error("This SVG could not be parsed.");
  }

  const root = parsed.documentElement;
  if (!root || root.tagName.toLowerCase() !== "svg") {
    throw new Error("This file is not an SVG image.");
  }

  const viewBox = (root.getAttribute("viewBox") ?? "")
    .split(/[\s,]+/)
    .map((part) => Number.parseFloat(part));

  const hasViewBox =
    viewBox.length === 4 && viewBox.every((part) => Number.isFinite(part));

  const sourceX = hasViewBox ? viewBox[0] : 0;
  const sourceY = hasViewBox ? viewBox[1] : 0;
  const sourceWidth = hasViewBox
    ? Math.max(viewBox[2], 1)
    : Math.max(num(root, "width", artboard.width), 1);
  const sourceHeight = hasViewBox
    ? Math.max(viewBox[3], 1)
    : Math.max(num(root, "height", artboard.height), 1);

  const fit = Math.min(
    (artboard.width - FIT_PADDING * 2) / sourceWidth,
    (artboard.height - FIT_PADDING * 2) / sourceHeight,
    MAX_IMPORT_SCALE,
  );
  const scale = Math.max(fit, 0.01);

  const base: Matrix = [
    scale,
    0,
    0,
    scale,
    (artboard.width - sourceWidth * scale) / 2 - sourceX * scale,
    (artboard.height - sourceHeight * scale) / 2 - sourceY * scale,
  ];

  const shapes: Shape[] = [];
  const counters = { rect: 0, ellipse: 0, line: 0, path: 0, text: 0 };
  let skipped = 0;

  const pushShape = (
    type: "rect" | "ellipse" | "line",
    geometry: Record<string, number>,
    paint: Paint,
    matrix: Matrix,
  ) => {
    const fill = normalizeColor(
      paint.fill,
      type === "line" ? "transparent" : "#000000",
    );
    const stroke = normalizeColor(paint.stroke, "transparent");
    const strokeWidth = round(paint.strokeWidth * matrixScale(matrix));
    const hasFill = fill !== "transparent";
    const hasStroke = stroke !== "transparent" && strokeWidth > 0;

    if (!hasFill && !hasStroke) return;

    counters[type] += 1;
    const opacityBase =
      paint.opacity * (hasFill ? paint.fillOpacity : paint.strokeOpacity);

    const shared = {
      id: newId(),
      name: `${SHAPE_LABELS[type]} ${counters[type]}`,
      fill,
      stroke,
      strokeWidth: hasStroke ? strokeWidth : 0,
      opacity: round(Math.min(1, Math.max(0, opacityBase))),
      visible: true,
    };

    if (type === "rect") {
      shapes.push({
        ...shared,
        type,
        ...geometry,
      } as Shape);
    } else if (type === "ellipse") {
      shapes.push({
        ...shared,
        type,
        ...geometry,
      } as Shape);
    } else {
      shapes.push({
        ...shared,
        type,
        ...geometry,
      } as Shape);
    }
  };

  const pushPath = (
    nodes: PathNode[],
    closed: boolean,
    paint: Paint,
    matrix: Matrix,
  ) => {
    const fill = normalizeColor(paint.fill, "transparent");
    const stroke = normalizeColor(paint.stroke, "transparent");
    const strokeWidth = round(paint.strokeWidth * matrixScale(matrix));
    const hasFill = fill !== "transparent";
    const hasStroke = stroke !== "transparent" && strokeWidth > 0;

    if (!hasFill && !hasStroke) return;

    counters.path += 1;
    const opacityBase =
      paint.opacity * (hasFill ? paint.fillOpacity : paint.strokeOpacity);

    shapes.push({
      id: newId(),
      type: "path",
      name: `${SHAPE_LABELS.path} ${counters.path}`,
      nodes: transformPathNodes(nodes, matrix),
      closed,
      fill,
      stroke,
      strokeWidth: hasStroke ? strokeWidth : 0,
      opacity: round(Math.min(1, Math.max(0, opacityBase))),
      visible: true,
    });
  };

  const visit = (parent: Element, inherited: Paint, parentMatrix: Matrix) => {
    for (const child of Array.from(parent.children)) {
      const tag = child.tagName.toLowerCase();

      if (SKIP_TAGS.has(tag)) continue;
      if (UNSUPPORTED_TAGS.has(tag)) {
        skipped += 1;
        continue;
      }

      const matrix = multiply(
        parentMatrix,
        parseTransform(child.getAttribute("transform") ?? ""),
      );
      const paint = resolvePaint(child, inherited);

      if (tag === "g" || tag === "svg" || tag === "a" || tag === "switch") {
        visit(child, paint, matrix);
        continue;
      }

      if (tag === "path") {
        const subpaths = parsePathData(child.getAttribute("d") ?? "");

        if (!subpaths || subpaths.length === 0) {
          skipped += 1;
          continue;
        }

        for (const subpath of subpaths) {
          pushPath(subpath.nodes, subpath.closed, paint, matrix);
        }
        continue;
      }

      if (tag === "rect") {
        const width = num(child, "width");
        const height = num(child, "height");
        if (width <= 0 || height <= 0) continue;

        const x = num(child, "x");
        const y = num(child, "y");
        const corners = [
          { x, y },
          { x: x + width, y },
          { x: x + width, y: y + height },
          { x, y: y + height },
        ].map((point) => applyMatrix(matrix, point));

        const radius =
          Math.max(num(child, "rx"), num(child, "ry")) * matrixScale(matrix);

        pushShape(
          "rect",
          { ...boundsOf(corners), radius: round(radius) },
          paint,
          matrix,
        );
        continue;
      }

      if (tag === "circle") {
        const radius = num(child, "r");
        if (radius <= 0) continue;

        const cx = num(child, "cx");
        const cy = num(child, "cy");
        const points = [
          { x: cx - radius, y: cy },
          { x: cx + radius, y: cy },
          { x: cx, y: cy - radius },
          { x: cx, y: cy + radius },
        ].map((point) => applyMatrix(matrix, point));

        pushShape("ellipse", boundsOf(points), paint, matrix);
        continue;
      }

      if (tag === "ellipse") {
        const rx = num(child, "rx");
        const ry = num(child, "ry");
        if (rx <= 0 || ry <= 0) continue;

        const cx = num(child, "cx");
        const cy = num(child, "cy");
        const points = [
          { x: cx - rx, y: cy },
          { x: cx + rx, y: cy },
          { x: cx, y: cy - ry },
          { x: cx, y: cy + ry },
        ].map((point) => applyMatrix(matrix, point));

        pushShape("ellipse", boundsOf(points), paint, matrix);
        continue;
      }

      if (tag === "line") {
        const start = applyMatrix(matrix, {
          x: num(child, "x1"),
          y: num(child, "y1"),
        });
        const end = applyMatrix(matrix, {
          x: num(child, "x2"),
          y: num(child, "y2"),
        });

        pushShape(
          "line",
          {
            x1: round(start.x),
            y1: round(start.y),
            x2: round(end.x),
            y2: round(end.y),
          },
          paint,
          matrix,
        );
        continue;
      }

      if (tag === "text") {
        const content = (child.textContent ?? "")
          .replace(/\s+/g, " ")
          .trim();
        if (!content) {
          skipped += 1;
          continue;
        }

        const scale = matrixScale(matrix);
        const origin = applyMatrix(matrix, {
          x: num(child, "x"),
          y: num(child, "y"),
        });
        const sizeValue = Number.parseFloat(
          styleValue(child, "font-size") ?? "",
        );
        const fontSize = Math.min(
          500,
          Math.max(4, (Number.isFinite(sizeValue) ? sizeValue : 16) * scale),
        );
        const fontFamily = svgFontFamily(child);
        const fontWeight = svgFontWeight(child);
        const style = styleValue(child, "font-style") ?? "";
        const fontStyle = /italic|oblique/i.test(style) ? "italic" : "normal";
        const font = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`;
        const measured = Math.max(
          measureTextWidth(content, font, fontSize),
          fontSize / 2,
        );

        const anchor = styleValue(child, "text-anchor") ?? "start";
        const boxX =
          anchor === "middle"
            ? origin.x - measured / 2
            : anchor === "end"
              ? origin.x - measured
              : origin.x;

        // The SVG y attribute is a baseline; the layer box starts above it.
        const baseline =
          fontSize * (SVG_TEXT_LINE_HEIGHT + 0.6) * 0.5;

        counters.text += 1;
        shapes.push({
          id: newId(),
          type: "text",
          name: `${SHAPE_LABELS.text} ${counters.text}`,
          x: round(boxX),
          y: round(origin.y - baseline),
          width: Math.max(24, round(measured + 2)),
          mode: "artistic",
          text: content,
          fontSize: round(fontSize),
          fontFamily,
          fontWeight,
          fontStyle,
          align: "left",
          lineHeight: SVG_TEXT_LINE_HEIGHT,
          fill: normalizeColor(paint.fill, "#1f2430"),
          stroke: "transparent",
          strokeWidth: 0,
          opacity: round(Math.min(1, Math.max(0, paint.opacity * paint.fillOpacity))),
          visible: true,
        });
        continue;
      }

      if (tag !== "g") skipped += 1;
    }
  };

  const rootPaint = resolvePaint(root, INITIAL_PAINT);
  const rootMatrix = multiply(
    base,
    parseTransform(root.getAttribute("transform") ?? ""),
  );

  visit(root, rootPaint, rootMatrix);

  if (shapes.length === 0) {
    throw new Error(
      "No supported shapes were found. Try an SVG with path, rect, circle, ellipse or line elements.",
    );
  }

  return { shapes, skipped };
}
