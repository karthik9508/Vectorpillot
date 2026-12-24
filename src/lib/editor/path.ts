/**
 * Geometry helpers for freeform paths.
 *
 * Paths are stored as a list of anchors with optional absolute Bézier control
 * points. These helpers turn them into SVG path data, generate smooth curves
 * from freehand pencil strokes, and build the regular polygon/star primitives.
 */

import type { Bounds, PathNode, Point, Shape } from "./types";

function format(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return String(Number(value.toFixed(3)));
}

/** True when a segment between two anchors needs Bézier control points. */
function isCurved(from: PathNode, to: PathNode): boolean {
  return (
    from.outX !== undefined ||
    from.outY !== undefined ||
    to.inX !== undefined ||
    to.inY !== undefined
  );
}

/** Appends the `C`/`L` segment from `from` to `to` to the command list. */
function segment(from: PathNode, to: PathNode, commands: string[]) {
  if (!isCurved(from, to)) {
    commands.push(`L ${format(to.x)} ${format(to.y)}`);
    return;
  }

  const c1x = from.outX ?? from.x;
  const c1y = from.outY ?? from.y;
  const c2x = to.inX ?? to.x;
  const c2y = to.inY ?? to.y;

  commands.push(
    `C ${format(c1x)} ${format(c1y)} ${format(c2x)} ${format(c2y)} ${format(
      to.x,
    )} ${format(to.y)}`,
  );
}

function appendLoop(
  nodes: PathNode[],
  closed: boolean,
  commands: string[],
): void {
  if (nodes.length === 0) return;
  commands.push(`M ${format(nodes[0].x)} ${format(nodes[0].y)}`);
  for (let index = 1; index < nodes.length; index += 1) {
    segment(nodes[index - 1], nodes[index], commands);
  }
  if (closed && nodes.length > 1) {
    segment(nodes[nodes.length - 1], nodes[0], commands);
    commands.push("Z");
  }
}

/**
 * Builds SVG path data (`d`) for a path shape. Optional `holes` loops are
 * appended as subpaths (intended to be filled with the even-odd rule).
 */
export function buildPathD(
  nodes: PathNode[],
  closed: boolean,
  holes?: PathNode[][],
): string {
  if (nodes.length === 0) return "";

  const commands: string[] = [];
  appendLoop(nodes, closed, commands);
  if (holes && holes.length > 0) {
    for (const hole of holes) {
      if (hole.length >= 2) appendLoop(hole, true, commands);
    }
  }

  return commands.join(" ");
}

/** Axis-aligned bounds that include anchors and their control handles. */
export function pathBounds(nodes: PathNode[]): Bounds {
  if (nodes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const include = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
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

  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 };

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Converts sampled pencil points into a smooth path using Catmull-Rom
 * tangents (the classic conversion to cubic Bézier segments).
 */
export function smoothNodes(points: Point[]): PathNode[] {
  if (points.length < 2) {
    return points.map((point) => ({ x: point.x, y: point.y }));
  }

  return points.map((current, index) => {
    const previous = points[index - 1] ?? current;
    const next = points[index + 1] ?? current;
    const dx = (next.x - previous.x) / 6;
    const dy = (next.y - previous.y) / 6;

    return {
      x: current.x,
      y: current.y,
      inX: current.x - dx,
      inY: current.y - dy,
      outX: current.x + dx,
      outY: current.y + dy,
    };
  });
}

function distanceToSegment(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared === 0) {
    return Math.hypot(point.x - a.x, point.y - a.y);
  }

  const t = Math.max(
    0,
    Math.min(
      1,
      ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared,
    ),
  );
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

/**
 * Ramer–Douglas–Peucker simplification. Freehand strokes collect far more
 * points than a curve needs, so this keeps documents small without visibly
 * changing the line.
 */
export function simplifyPoints(points: Point[], tolerance: number): Point[] {
  if (points.length <= 2 || tolerance <= 0) return points;

  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  const stack: [number, number][] = [[0, points.length - 1]];

  while (stack.length > 0) {
    const [first, last] = stack.pop() as [number, number];
    let farthest = -1;
    let farthestDistance = tolerance;

    for (let index = first + 1; index < last; index += 1) {
      const distance = distanceToSegment(
        points[index],
        points[first],
        points[last],
      );
      if (distance > farthestDistance) {
        farthest = index;
        farthestDistance = distance;
      }
    }

    if (farthest !== -1) {
      keep[farthest] = 1;
      stack.push([first, farthest], [farthest, last]);
    }
  }

  return points.filter((_, index) => keep[index] === 1);
}

/** Regular polygon inscribed in `bounds`, with a vertex pointing up. */
export function polygonNodes(bounds: Bounds, sides: number): PathNode[] {
  const count = Math.max(3, Math.round(sides));
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;
  const radiusX = bounds.width / 2;
  const radiusY = bounds.height / 2;

  return Array.from({ length: count }, (_, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / count;
    return {
      x: centerX + Math.cos(angle) * radiusX,
      y: centerY + Math.sin(angle) * radiusY,
    };
  });
}

/** Star inscribed in `bounds`, alternating outer tips and inner valleys. */
export function starNodes(
  bounds: Bounds,
  points = 5,
  innerRatio = 0.45,
): PathNode[] {
  const tips = Math.max(3, Math.round(points));
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;
  const radiusX = bounds.width / 2;
  const radiusY = bounds.height / 2;

  return Array.from({ length: tips * 2 }, (_, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI) / tips;
    const scale = index % 2 === 0 ? 1 : innerRatio;
    return {
      x: centerX + Math.cos(angle) * radiusX * scale,
      y: centerY + Math.sin(angle) * radiusY * scale,
    };
  });
}

/** Returns the visible nodes of a shape, used by the selection overlay. */
export function shapeNodes(shape: Shape): PathNode[] | null {
  return shape.type === "path" ? shape.nodes : null;
}
