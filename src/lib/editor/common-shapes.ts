/**
 * Curated vector presets for the Common design flyout in the tool rail.
 *
 * Presets are filled 24×24 icon paths. Every preset is parsed into ordinary
 * editable `PathShape` layers (one per contour) so they render, resize, export
 * and save exactly like shapes drawn with the pen or shape tools.
 */

import {
  createPathShape,
  DEFAULT_FILL,
  DEFAULT_STROKE,
  newId,
} from "./factories";
import { pathBounds } from "./path";
import type { PathNode, PathShape, Point } from "./types";

export type CommonDesignPreset = {
  id: string;
  name: string;
  /** SVG path data in a 24×24 icon grid. */
  d: string;
};

/** Common shapes and symbols offered under the sidebar's Common design button. */
export const COMMON_DESIGN_PRESETS: CommonDesignPreset[] = [
  {
    id: "diamond",
    name: "Diamond",
    d: "M12.16 3h-.32L9.21 8.25h5.58zm4.3 5.25h5.16L19 3h-5.16zm4.92 1.5h-8.63V20.1zM11.25 20.1V9.75H2.62zM7.54 8.25 10.16 3H5L2.38 8.25z",
  },
  {
    id: "heart",
    name: "Heart",
    d: "m12 21.35-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z",
  },
  {
    id: "like",
    name: "Like",
    d: "M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z",
  },
  {
    id: "star",
    name: "Star",
    d: "M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z",
  },
  {
    id: "lightning",
    name: "Lightning",
    d: "M11 21h-1l1-7H7.5c-.58 0-.57-.32-.38-.66.19-.34.05-.08.07-.12C8.48 10.94 10.42 7.54 13 3h1l-1 7h3.5c.49 0 .56.33.47.51l-.07.15C12.96 17.55 11 21 11 21z",
  },
  {
    id: "chat",
    name: "Chat",
    d: "M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z",
  },
  {
    id: "check",
    name: "Check",
    d: "M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z",
  },
  {
    id: "arrow",
    name: "Arrow",
    d: "m12 4-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z",
  },
  {
    id: "shield",
    name: "Shield",
    d: "M12 1 3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z",
  },
];

export type ParsedPathSubpath = {
  nodes: PathNode[];
  closed: boolean;
};

const PATH_TOKEN_RE =
  /[MmZzLlHhVvCcSsQqTtAa]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g;

/** Drops an explicit closing anchor that duplicates the first anchor. */
function normalizeClosedNodes(nodes: PathNode[]): PathNode[] {
  if (nodes.length < 2) return nodes;

  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  const samePoint =
    Math.abs(first.x - last.x) < 1e-6 && Math.abs(first.y - last.y) < 1e-6;
  if (!samePoint) return nodes;

  const mergedFirst: PathNode = {
    ...first,
    ...(first.inX === undefined && last.inX !== undefined
      ? { inX: last.inX, inY: last.inY }
      : {}),
  };
  return [mergedFirst, ...nodes.slice(1, -1)];
}

/**
 * Parses SVG path data into VectorPilot anchors with cubic handles. Supports
 * `M/L/H/V/C/S/Q/T/Z` (absolute and relative) with implicit repeated commands;
 * arcs are not needed by the bundled presets and throw if encountered.
 */
type WorkingSubpath = ParsedPathSubpath & {
  lastSegment: "none" | "line" | "cubic" | "quad";
  quadControl?: Point;
};

export function parseSvgPathData(d: string): ParsedPathSubpath[] {
  const tokens = d.match(PATH_TOKEN_RE) ?? [];
  const subpaths: ParsedPathSubpath[] = [];
  let current: WorkingSubpath | null = null;
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let command = "";
  let index = 0;

  const next = () => Number(tokens[index++]);

  const finish = () => {
    if (!current) return;
    const nodes = current.closed
      ? normalizeClosedNodes(current.nodes)
      : current.nodes;
    if (nodes.length >= 2) {
      subpaths.push({ nodes, closed: current.closed });
    }
    current = null;
  };

  const ensure = (): WorkingSubpath => {
    if (!current) {
      startX = x;
      startY = y;
      current = {
        nodes: [{ x, y }],
        closed: false,
        lastSegment: "none",
      };
    }
    return current;
  };

  const pushLine = (nx: number, ny: number) => {
    const path = ensure();
    path.nodes.push({ x: nx, y: ny });
    path.lastSegment = "line";
    delete path.quadControl;
    x = nx;
    y = ny;
  };

  const pushCubic = (
    c1x: number,
    c1y: number,
    c2x: number,
    c2y: number,
    nx: number,
    ny: number,
  ) => {
    const path = ensure();
    const last = path.nodes[path.nodes.length - 1];
    path.nodes[path.nodes.length - 1] = { ...last, outX: c1x, outY: c1y };
    path.nodes.push({ x: nx, y: ny, inX: c2x, inY: c2y });
    path.lastSegment = "cubic";
    delete path.quadControl;
    x = nx;
    y = ny;
  };

  const pushQuad = (qx: number, qy: number, nx: number, ny: number) => {
    const c1x = x + ((qx - x) * 2) / 3;
    const c1y = y + ((qy - y) * 2) / 3;
    const c2x = nx + ((qx - nx) * 2) / 3;
    const c2y = ny + ((qy - ny) * 2) / 3;

    const path = ensure();
    const last = path.nodes[path.nodes.length - 1];
    path.nodes[path.nodes.length - 1] = { ...last, outX: c1x, outY: c1y };
    path.nodes.push({ x: nx, y: ny, inX: c2x, inY: c2y });
    path.lastSegment = "quad";
    path.quadControl = { x: qx, y: qy };
    x = nx;
    y = ny;
  };

  while (index < tokens.length) {
    const token = tokens[index];
    if (/^[A-Za-z]$/.test(token)) {
      command = token;
      index += 1;
    } else if (!command) {
      index += 1;
      continue;
    }

    const relative = command === command.toLowerCase();
    const lower = command.toLowerCase();
    const ox = relative ? x : 0;
    const oy = relative ? y : 0;

    if (lower === "z") {
      if (current) {
        current.closed = true;
        finish();
      }
      x = startX;
      y = startY;
      command = "";
      continue;
    }

    if (lower === "m") {
      const nx = next() + ox;
      const ny = next() + oy;
      finish();
      startX = nx;
      startY = ny;
      current = {
        nodes: [{ x: nx, y: ny }],
        closed: false,
        lastSegment: "none",
      };
      x = nx;
      y = ny;
      // Extra coordinate pairs after a moveto are treated as lineto.
      command = relative ? "l" : "L";
      continue;
    }

    if (lower === "l") {
      const nx = next() + ox;
      const ny = next() + oy;
      pushLine(nx, ny);
      continue;
    }

    if (lower === "h") {
      const nx = next() + ox;
      pushLine(nx, y);
      continue;
    }

    if (lower === "v") {
      const ny = next() + oy;
      pushLine(x, ny);
      continue;
    }

    if (lower === "c") {
      const c1x = next() + ox;
      const c1y = next() + oy;
      const c2x = next() + ox;
      const c2y = next() + oy;
      const nx = next() + ox;
      const ny = next() + oy;
      pushCubic(c1x, c1y, c2x, c2y, nx, ny);
      continue;
    }

    if (lower === "s") {
      const c2x = next() + ox;
      const c2y = next() + oy;
      const nx = next() + ox;
      const ny = next() + oy;
      const path = ensure();
      const last = path.lastSegment === "cubic"
        ? path.nodes[path.nodes.length - 1]
        : null;
      const c1x =
        last && last.inX !== undefined && last.inY !== undefined
          ? 2 * x - last.inX
          : x;
      const c1y =
        last && last.inX !== undefined && last.inY !== undefined
          ? 2 * y - last.inY
          : y;
      pushCubic(c1x, c1y, c2x, c2y, nx, ny);
      continue;
    }

    if (lower === "q") {
      const qx = next() + ox;
      const qy = next() + oy;
      const nx = next() + ox;
      const ny = next() + oy;
      pushQuad(qx, qy, nx, ny);
      continue;
    }

    if (lower === "t") {
      const nx = next() + ox;
      const ny = next() + oy;
      const path = ensure();
      const previous =
        path.lastSegment === "quad" ? path.quadControl : undefined;
      const qx = previous ? 2 * x - previous.x : x;
      const qy = previous ? 2 * y - previous.y : y;
      pushQuad(qx, qy, nx, ny);
      continue;
    }

    throw new Error(`Unsupported SVG path command: ${command}`);
  }

  finish();
  return subpaths;
}

const parsedPresets = new Map<string, ParsedPathSubpath[]>();

function parsedPreset(preset: CommonDesignPreset): ParsedPathSubpath[] {
  const cached = parsedPresets.get(preset.id);
  if (cached) return cached;
  const parsed = parseSvgPathData(preset.d).filter(
    (subpath) => subpath.nodes.length >= 2,
  );
  parsedPresets.set(preset.id, parsed);
  return parsed;
}

/**
 * Creates editable vector layers for a Common design preset, centered on
 * `center` and scaled uniformly so its longest side equals `size`. Presets with
 * several contours (for example the faceted diamond or thumbs-up hand + cuff)
 * return several paths that the caller can group.
 */
export function buildCommonDesignShapes(
  preset: CommonDesignPreset,
  options: {
    center: Point;
    size: number;
    fill?: string;
    stroke?: string;
    strokeWidth?: number;
  },
): PathShape[] {
  const subpaths = parsedPreset(preset);
  if (subpaths.length === 0) return [];

  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const subpath of subpaths) {
    const bounds = pathBounds(subpath.nodes);
    left = Math.min(left, bounds.x);
    top = Math.min(top, bounds.y);
    right = Math.max(right, bounds.x + bounds.width);
    bottom = Math.max(bottom, bounds.y + bounds.height);
  }
  if (!Number.isFinite(left) || !Number.isFinite(top)) return [];

  const width = Math.max(right - left, 1e-6);
  const height = Math.max(bottom - top, 1e-6);
  const scale = Math.max(1, options.size) / Math.max(width, height);
  const centerX = (left + right) / 2;
  const centerY = (top + bottom) / 2;
  const mapX = (value: number) => (value - centerX) * scale + options.center.x;
  const mapY = (value: number) => (value - centerY) * scale + options.center.y;

  const transformNodes = (nodes: PathNode[]): PathNode[] =>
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

  const fill = options.fill ?? DEFAULT_FILL;
  const stroke = options.stroke ?? DEFAULT_STROKE;
  const strokeWidth = options.strokeWidth ?? 0;

  return subpaths.map((subpath, index) =>
    createPathShape(
      transformNodes(subpath.nodes),
      true,
      `${preset.name} ${index + 1}`,
      { fill, stroke, strokeWidth },
      newId(),
    ),
  );
}
