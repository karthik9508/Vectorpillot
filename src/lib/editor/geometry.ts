import { pathBounds } from "./path";
import { textBounds } from "./text";
import type {
  Bounds,
  Handle,
  PathNode,
  Point,
  Shape,
  ShapePatch,
  Viewport,
} from "./types";

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 16;

export function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

/** Builds a normalized rect from two drag points (top-left origin). */
export function rectFromPoints(a: Point, b: Point): Bounds {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

/** The axis-aligned bounding box of a shape in world space. */
export function shapeBounds(shape: Shape): Bounds {
  if (shape.type === "line") {
    return rectFromPoints(
      { x: shape.x1, y: shape.y1 },
      { x: shape.x2, y: shape.y2 },
    );
  }

  if (shape.type === "path") {
    return pathBounds(shape.nodes);
  }

  if (shape.type === "text") {
    return textBounds(shape);
  }

  return {
    x: shape.x,
    y: shape.y,
    width: shape.width,
    height: shape.height,
  };
}

/** The tightest box containing every shape, or null for an empty list. */
export function unionBounds(shapes: Shape[]): Bounds | null {
  if (shapes.length === 0) return null;

  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;

  for (const shape of shapes) {
    const bounds = shapeBounds(shape);
    left = Math.min(left, bounds.x);
    top = Math.min(top, bounds.y);
    right = Math.max(right, bounds.x + bounds.width);
    bottom = Math.max(bottom, bounds.y + bounds.height);
  }

  return {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

/** Whether two axis-aligned boxes overlap or touch. */
export function boundsIntersect(a: Bounds, b: Bounds): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

export function screenToWorld(point: Point, viewport: Viewport): Point {
  return {
    x: (point.x - viewport.x) / viewport.zoom,
    y: (point.y - viewport.y) / viewport.zoom,
  };
}

export function worldToScreen(point: Point, viewport: Viewport): Point {
  return {
    x: point.x * viewport.zoom + viewport.x,
    y: point.y * viewport.zoom + viewport.y,
  };
}

/**
 * Resizes `bounds` by dragging `handle` by (dx, dy). The opposite corner/edge
 * stays anchored, and the result flips cleanly when the pointer crosses it.
 */
export function resizeBounds(
  bounds: Bounds,
  handle: Handle,
  dx: number,
  dy: number,
): Bounds {
  let left = bounds.x;
  let top = bounds.y;
  let right = bounds.x + bounds.width;
  let bottom = bounds.y + bounds.height;

  if (handle.includes("w")) left += dx;
  if (handle.includes("e")) right += dx;
  if (handle.includes("n")) top += dy;
  if (handle.includes("s")) bottom += dy;

  return {
    x: Math.min(left, right),
    y: Math.min(top, bottom),
    width: Math.max(Math.abs(right - left), 1),
    height: Math.max(Math.abs(bottom - top), 1),
  };
}

function translateNode(node: PathNode, dx: number, dy: number): PathNode {
  return {
    ...node,
    x: node.x + dx,
    y: node.y + dy,
    ...(node.inX !== undefined && node.inY !== undefined
      ? { inX: node.inX + dx, inY: node.inY + dy }
      : {}),
    ...(node.outX !== undefined && node.outY !== undefined
      ? { outX: node.outX + dx, outY: node.outY + dy }
      : {}),
  };
}

/** Returns a translated copy of a shape. */
export function translateShape(shape: Shape, dx: number, dy: number): Shape {
  if (shape.type === "line") {
    return {
      ...shape,
      x1: shape.x1 + dx,
      y1: shape.y1 + dy,
      x2: shape.x2 + dx,
      y2: shape.y2 + dy,
    };
  }

  if (shape.type === "path") {
    return {
      ...shape,
      nodes: shape.nodes.map((node) => translateNode(node, dx, dy)),
      ...(shape.holes && shape.holes.length > 0
        ? {
            holes: shape.holes.map((hole) =>
              hole.map((node) => translateNode(node, dx, dy)),
            ),
          }
        : {}),
    };
  }

  return { ...shape, x: shape.x + dx, y: shape.y + dy };
}

/** Flattens a shape's geometry into a patch, used by move/resize gestures. */
export function geometryPatch(shape: Shape): ShapePatch {
  if (shape.type === "line") {
    return { x1: shape.x1, y1: shape.y1, x2: shape.x2, y2: shape.y2 };
  }

  if (shape.type === "path") {
    return {
      nodes: shape.nodes,
      ...(shape.holes && shape.holes.length > 0
        ? { holes: shape.holes }
        : {}),
    };
  }

  if (shape.type === "text") {
    return { x: shape.x, y: shape.y, width: shape.width };
  }

  return {
    x: shape.x,
    y: shape.y,
    width: shape.width,
    height: shape.height,
  };
}

/**
 * Scales a shape's geometry into new bounds. Box shapes simply take the new
 * box; paths remap every anchor and handle so resize handles work the same way.
 */
export function resizeShapeToBounds(shape: Shape, bounds: Bounds): ShapePatch {
  if (shape.type === "text") {
    if (shape.mode === "artistic") {
      const from = textBounds(shape);
      const scaleY = from.height > 0 ? bounds.height / from.height : 1;
      const scaleX = from.width > 0 ? bounds.width / from.width : 1;
      // Vertical dragging sets the type size; a side handle scales the text
      // through its width so every handle affects artistic text. The width
      // itself is always measured from the content.
      const scale = Math.abs(scaleY - 1) > 0.001 ? scaleY : scaleX;

      return {
        x: bounds.x,
        y: bounds.y,
        fontSize: clamp(shape.fontSize * scale, 4, 500),
      };
    }

    // Width reflows the paragraph; height scales the type size.
    const from = textBounds(shape);
    const scaleY = from.height > 0 ? bounds.height / from.height : 1;

    return {
      x: bounds.x,
      y: bounds.y,
      width: Math.max(24, bounds.width),
      fontSize: clamp(shape.fontSize * scaleY, 4, 500),
    };
  }

  if (shape.type === "line") {
    const from = shapeBounds(shape);
    const scaleX = from.width > 0 ? bounds.width / from.width : 1;
    const scaleY = from.height > 0 ? bounds.height / from.height : 1;
    const mapX = (value: number) =>
      bounds.x + (from.width > 0 ? (value - from.x) * scaleX : 0);
    const mapY = (value: number) =>
      bounds.y + (from.height > 0 ? (value - from.y) * scaleY : 0);

    return {
      x1: mapX(shape.x1),
      y1: mapY(shape.y1),
      x2: mapX(shape.x2),
      y2: mapY(shape.y2),
    };
  }

  if (shape.type !== "path") {
    return {
      x: bounds.x,
      y: bounds.y,
      width: Math.max(bounds.width, 1),
      height: Math.max(bounds.height, 1),
    };
  }

  const from = pathBounds(shape.nodes);
  const scaleX = from.width > 0 ? bounds.width / from.width : 1;
  const scaleY = from.height > 0 ? bounds.height / from.height : 1;

  const mapX = (value: number) => bounds.x + (value - from.x) * scaleX;
  const mapY = (value: number) => bounds.y + (value - from.y) * scaleY;

  const mapNodes = (nodes: PathNode[]) =>
    nodes.map((node) => ({
      x: mapX(node.x),
      y: mapY(node.y),
      ...(node.inX !== undefined && node.inY !== undefined
        ? { inX: mapX(node.inX), inY: mapY(node.inY) }
        : {}),
      ...(node.outX !== undefined && node.outY !== undefined
        ? { outX: mapX(node.outX), outY: mapY(node.outY) }
        : {}),
    }));

  return {
    nodes: mapNodes(shape.nodes),
    ...(shape.holes && shape.holes.length > 0
      ? { holes: shape.holes.map(mapNodes) }
      : {}),
  };
}

/** Rounds display values to two decimals, without trailing zeros. */
export function round(value: number, precision = 2) {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}
