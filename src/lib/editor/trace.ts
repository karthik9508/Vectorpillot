/**
 * Client-side raster image tracing for the editor.
 *
 * Converts a bitmap image layer into editable closed vector paths by:
 *  1. drawing a downscaled copy of the image with its alpha channel,
 *  2. reducing opaque pixels to a small median-cut colour palette (or a
 *     single-colour silhouette mask),
 *  3. labelling connected single-colour regions,
 *  4. tracing their outer pixel-edge contours, and
 *  5. simplifying the contours with Ramer–Douglas–Peucker into path nodes.
 *
 * Regions are emitted in bounding-box order (largest first) so inner regions
 * and holes are drawn over the outer regions that contain them. Every result
 * is in the image layer's coordinates, ready to become normal PathShapes in
 * one undo step.
 */

import { simplifyPoints } from "./path";
import type { ImageShape, PathNode, Point } from "./types";

export type TraceMode = "color" | "silhouette";
export type TraceDetail = "low" | "medium" | "high";

export type TraceOptions = {
  mode: TraceMode;
  /** Maximum palette colours for colour mode (2–8). */
  colors: number;
  detail: TraceDetail;
};

export type TracePath = {
  color: string;
  nodes: PathNode[];
  /** Component pixel count, used for stable ordering and reporting. */
  area: number;
};

export type TraceResult = {
  paths: TracePath[];
  palette: string[];
  /** True when tiny/dense regions were skipped to keep the result light. */
  truncated: boolean;
  width: number;
  height: number;
};

type DetailSettings = {
  maxDimension: number;
  tolerance: number;
  minAreaRatio: number;
};

const DETAIL_SETTINGS: Record<TraceDetail, DetailSettings> = {
  low: { maxDimension: 160, tolerance: 1.15, minAreaRatio: 0.0012 },
  medium: { maxDimension: 260, tolerance: 0.75, minAreaRatio: 0.00035 },
  high: { maxDimension: 400, tolerance: 0.42, minAreaRatio: 0.0001 },
};

/** Keep traced groups light enough to edit and save comfortably. */
const MAX_TRACE_PATHS = 600;
const MAX_TRACE_NODES_PER_PATH = 3800;
const MAX_TOTAL_TRACE_NODES = 60_000;

type Rgb = [number, number, number];
type WeightedColor = { r: number; g: number; b: number; count: number };

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round(value: number): number {
  return Number(value.toFixed(2));
}

function rgbToHex(r: number, g: number, b: number): string {
  const hex = (channel: number) =>
    clamp(Math.round(channel), 0, 255).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function packRgb(r: number, g: number, b: number): number {
  return (r << 16) | (g << 8) | b;
}

type ColorBox = {
  colors: WeightedColor[];
  count: number;
  range: number;
  channel: 0 | 1 | 2;
};

function makeColorBox(colors: WeightedColor[]): ColorBox {
  let minR = 255;
  let maxR = 0;
  let minG = 255;
  let maxG = 0;
  let minB = 255;
  let maxB = 0;
  let count = 0;

  for (const color of colors) {
    count += color.count;
    if (color.r < minR) minR = color.r;
    if (color.r > maxR) maxR = color.r;
    if (color.g < minG) minG = color.g;
    if (color.g > maxG) maxG = color.g;
    if (color.b < minB) minB = color.b;
    if (color.b > maxB) maxB = color.b;
  }

  const ranges: [number, number, number] = [
    maxR - minR,
    maxG - minG,
    maxB - minB,
  ];
  let channel: 0 | 1 | 2 = 0;
  if (ranges[1] > ranges[channel]) channel = 1;
  if (ranges[2] > ranges[channel]) channel = 2;
  return { colors, count, range: ranges[channel], channel };
}

function channelValue(color: WeightedColor, channel: 0 | 1 | 2): number {
  if (channel === 0) return color.r;
  if (channel === 1) return color.g;
  return color.b;
}

/** Classic median-cut quantisation over a weighted colour histogram. */
function medianCut(colors: WeightedColor[], maxColors: number): Rgb[] {
  if (colors.length === 0) return [];
  const boxes: ColorBox[] = [makeColorBox(colors)];
  const target = clamp(Math.round(maxColors), 1, 16);

  while (boxes.length < target) {
    let bestIndex = -1;
    let bestScore = -1;
    for (let index = 0; index < boxes.length; index += 1) {
      const box = boxes[index];
      if (box.colors.length <= 1 || box.range <= 0) continue;
      const score = box.range * Math.sqrt(box.count);
      if (score > bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    }
    if (bestIndex < 0) break;

    const box = boxes.splice(bestIndex, 1)[0];
    const sorted = [...box.colors].sort((a, b) => {
      const delta =
        channelValue(a, box.channel) - channelValue(b, box.channel);
      if (delta !== 0) return delta;
      return a.r + a.g + a.b - (b.r + b.g + b.b);
    });

    const half = box.count / 2;
    let accumulated = 0;
    let split = 1;
    for (let index = 0; index < sorted.length - 1; index += 1) {
      accumulated += sorted[index].count;
      if (accumulated >= half) {
        split = index + 1;
        break;
      }
    }
    split = clamp(split, 1, sorted.length - 1);
    boxes.push(
      makeColorBox(sorted.slice(0, split)),
      makeColorBox(sorted.slice(split)),
    );
  }

  return boxes.map((box) => {
    let r = 0;
    let g = 0;
    let b = 0;
    let count = 0;
    for (const color of box.colors) {
      r += color.r * color.count;
      g += color.g * color.count;
      b += color.b * color.count;
      count += color.count;
    }
    if (count === 0) return [0, 0, 0];
    return [
      Math.round(r / count),
      Math.round(g / count),
      Math.round(b / count),
    ];
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () =>
      reject(new Error("Could not load this image for tracing."));
    image.src = src;
  });
}

function strongestColor(
  data: Uint8ClampedArray,
  mask: Uint8Array,
  pixelCount: number,
): string | null {
  const buckets = new Map<
    number,
    { count: number; r: number; g: number; b: number }
  >();
  for (let index = 0; index < pixelCount; index += 1) {
    if (mask[index] === 0) continue;
    const offset = index * 4;
    const r = data[offset];
    const g = data[offset + 1];
    const b = data[offset + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.count += 1;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
    } else {
      buckets.set(key, { count: 1, r, g, b });
    }
  }

  let best: { count: number; r: number; g: number; b: number } | null = null;
  for (const bucket of buckets.values()) {
    if (!best || bucket.count > best.count) best = bucket;
  }
  if (!best) return null;
  return rgbToHex(
    best.r / best.count,
    best.g / best.count,
    best.b / best.count,
  );
}

function silhouetteMask(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): { mask: Uint8Array; color: string } {
  const pixelCount = width * height;
  const mask = new Uint8Array(pixelCount);
  let opaque = 0;
  let transparent = 0;

  for (let index = 0; index < pixelCount; index += 1) {
    if (data[index * 4 + 3] >= 128) opaque += 1;
    else transparent += 1;
  }
  if (opaque === 0) {
    throw new Error("This image has no visible pixels to trace.");
  }

  if (transparent > 0) {
    // Transparent PNG/SVG-style artwork: opaque pixels form the silhouette.
    for (let index = 0; index < pixelCount; index += 1) {
      if (data[index * 4 + 3] >= 128) mask[index] = 1;
    }
    const color = strongestColor(data, mask, pixelCount) ?? "#111827";
    return { mask, color };
  }

  // Opaque image: estimate the background from the border, then keep pixels
  // that differ enough from it.
  let borderR = 0;
  let borderG = 0;
  let borderB = 0;
  let borderCount = 0;
  const addBorder = (x: number, y: number) => {
    const offset = (y * width + x) * 4;
    borderR += data[offset];
    borderG += data[offset + 1];
    borderB += data[offset + 2];
    borderCount += 1;
  };
  for (let x = 0; x < width; x += 1) {
    addBorder(x, 0);
    if (height > 1) addBorder(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    addBorder(0, y);
    if (width > 1) addBorder(width - 1, y);
  }
  const bgR = borderR / borderCount;
  const bgG = borderG / borderCount;
  const bgB = borderB / borderCount;
  const thresholdSq = 46 * 46;
  let foreground = 0;

  for (let index = 0; index < pixelCount; index += 1) {
    const offset = index * 4;
    const dr = data[offset] - bgR;
    const dg = data[offset + 1] - bgG;
    const db = data[offset + 2] - bgB;
    if (dr * dr + dg * dg + db * db > thresholdSq) {
      mask[index] = 1;
      foreground += 1;
    }
  }
  if (foreground === 0) {
    throw new Error(
      "No clear foreground was found for a silhouette. Try Color mode.",
    );
  }
  const color = strongestColor(data, mask, pixelCount) ?? "#111827";
  return { mask, color };
}

type RegionInfo = {
  id: number;
  colorIndex: number;
  area: number;
  boundsArea: number;
};

type Edge = { from: number; to: number };

function simplifyClosedLoop(points: Point[], tolerance: number): Point[] {
  if (points.length < 3) return [];
  const deduped: Point[] = [];
  for (const point of points) {
    const last = deduped[deduped.length - 1];
    if (!last || last.x !== point.x || last.y !== point.y) deduped.push(point);
  }
  if (deduped.length < 3) return [];

  // Drop collinear vertices before RDP to keep stair-step contours compact.
  const corners: Point[] = [];
  const count = deduped.length;
  for (let index = 0; index < count; index += 1) {
    const previous = deduped[(index - 1 + count) % count];
    const current = deduped[index];
    const next = deduped[(index + 1) % count];
    const cross =
      (current.x - previous.x) * (next.y - current.y) -
      (current.y - previous.y) * (next.x - current.x);
    if (Math.abs(cross) > 1e-6) corners.push(current);
  }
  const loop = corners.length >= 3 ? corners : deduped;
  if (loop.length <= 3 || tolerance <= 0) return loop;

  // Closed-loop RDP: split at the vertex farthest from the start, simplify
  // both halves, and rejoin without duplicating the split endpoints.
  let farthest = 1;
  let farthestDistance = -1;
  for (let index = 1; index < loop.length; index += 1) {
    const dx = loop[index].x - loop[0].x;
    const dy = loop[index].y - loop[0].y;
    const distance = dx * dx + dy * dy;
    if (distance > farthestDistance) {
      farthestDistance = distance;
      farthest = index;
    }
  }
  if (farthestDistance <= 0) return [];
  const firstHalf = simplifyPoints(loop.slice(0, farthest + 1), tolerance);
  const secondHalf = simplifyPoints(
    [...loop.slice(farthest), loop[0]],
    tolerance,
  );
  return [...firstHalf.slice(0, -1), ...secondHalf.slice(0, -1)];
}

function signedArea(points: Point[]): number {
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    sum += current.x * next.y - next.x * current.y;
  }
  return sum / 2;
}

function traceEdges(
  edges: Edge[],
  vertexWidth: number,
  tolerance: number,
): Point[][] {
  const outgoing = new Map<number, number[]>();
  for (let index = 0; index < edges.length; index += 1) {
    const from = edges[index].from;
    const list = outgoing.get(from);
    if (list) list.push(index);
    else outgoing.set(from, [index]);
  }
  const used = new Uint8Array(edges.length);
  const loops: Point[][] = [];

  const nextUnused = (vertex: number): number | undefined => {
    const list = outgoing.get(vertex);
    if (!list) return undefined;
    for (const edgeIndex of list) {
      if (used[edgeIndex] === 0) return edgeIndex;
    }
    return undefined;
  };

  for (let startIndex = 0; startIndex < edges.length; startIndex += 1) {
    if (used[startIndex] === 1) continue;
    const startVertex = edges[startIndex].from;
    let currentVertex = startVertex;
    let edgeIndex: number | undefined = startIndex;
    const loop: Point[] = [];

    while (edgeIndex !== undefined) {
      used[edgeIndex] = 1;
      const edge = edges[edgeIndex];
      loop.push({
        x: edge.from % vertexWidth,
        y: Math.floor(edge.from / vertexWidth),
      });
      currentVertex = edge.to;
      if (currentVertex === startVertex) break;
      edgeIndex = nextUnused(currentVertex);
    }

    if (currentVertex !== startVertex || loop.length < 4) continue;
    if (signedArea(loop) <= 0) continue;

    const simplified = simplifyClosedLoop(loop, tolerance);
    if (simplified.length >= 3 && signedArea(simplified) > 0) {
      loops.push(simplified);
    }
  }

  return loops;
}

/**
 * Traces an image layer into closed vector paths positioned over the same
 * area as the original image. Runs entirely in the browser.
 */
export async function traceImageShape(
  shape: ImageShape,
  options: TraceOptions,
): Promise<TraceResult> {
  const settings = DETAIL_SETTINGS[options.detail] ?? DETAIL_SETTINGS.medium;
  const image = await loadImage(shape.src);
  const naturalWidth = image.naturalWidth || shape.naturalWidth;
  const naturalHeight = image.naturalHeight || shape.naturalHeight;
  if (naturalWidth < 1 || naturalHeight < 1) {
    throw new Error("This image has no readable dimensions to trace.");
  }

  const scale = Math.min(
    1,
    settings.maxDimension / Math.max(naturalWidth, naturalHeight),
  );
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));
  const pixelCount = width * height;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    throw new Error("This browser cannot read image pixels for tracing.");
  }
  context.clearRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);

  let data: Uint8ClampedArray;
  try {
    data = context.getImageData(0, 0, width, height).data;
  } catch {
    throw new Error("Could not read this image's pixels to trace it.");
  }

  let colorAt: (index: number) => number;
  let palette: string[];
  let paletteRgb: Rgb[] = [];

  if (options.mode === "silhouette") {
    const { mask, color } = silhouetteMask(data, width, height);
    palette = [color];
    colorAt = (index) => (mask[index] === 1 ? 0 : -1);
  } else {
    const histogram = new Map<number, number>();
    let opaque = 0;
    for (let index = 0; index < pixelCount; index += 1) {
      const offset = index * 4;
      if (data[offset + 3] < 128) continue;
      opaque += 1;
      const key = packRgb(data[offset], data[offset + 1], data[offset + 2]);
      histogram.set(key, (histogram.get(key) ?? 0) + 1);
    }
    if (opaque === 0) {
      throw new Error("This image has no visible pixels to trace.");
    }

    const weighted: WeightedColor[] = [];
    for (const [key, count] of histogram) {
      weighted.push({
        r: (key >> 16) & 255,
        g: (key >> 8) & 255,
        b: key & 255,
        count,
      });
    }
    const requested = clamp(Math.round(options.colors), 2, 8);
    paletteRgb = medianCut(weighted, requested);
    palette = paletteRgb.map(([r, g, b]) => rgbToHex(r, g, b));

    const cache = new Map<number, number>();
    const nearestPalette = (r: number, g: number, b: number): number => {
      const key = packRgb(r, g, b);
      const cached = cache.get(key);
      if (cached !== undefined) return cached;
      let best = 0;
      let bestDistance = Infinity;
      for (let index = 0; index < paletteRgb.length; index += 1) {
        const [pr, pg, pb] = paletteRgb[index];
        const dr = r - pr;
        const dg = g - pg;
        const db = b - pb;
        const distance = dr * dr + dg * dg + db * db;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = index;
        }
      }
      cache.set(key, best);
      return best;
    };

    const indices = new Uint8Array(pixelCount);
    indices.fill(255);
    for (let index = 0; index < pixelCount; index += 1) {
      const offset = index * 4;
      if (data[offset + 3] < 128) continue;
      indices[index] = nearestPalette(
        data[offset],
        data[offset + 1],
        data[offset + 2],
      );
    }
    colorAt = (index) => {
      const value = indices[index];
      return value === 255 ? -1 : value;
    };
  }

  // Connected components per quantised colour.
  const labels = new Int32Array(pixelCount);
  const regions: RegionInfo[] = [];
  const stack = new Int32Array(pixelCount);
  let nextLabel = 0;

  for (let start = 0; start < pixelCount; start += 1) {
    if (labels[start] !== 0) continue;
    const colorIndex = colorAt(start);
    if (colorIndex < 0) continue;

    nextLabel += 1;
    let top = 0;
    stack[top++] = start;
    labels[start] = nextLabel;
    let area = 0;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;

    while (top > 0) {
      const index = stack[--top];
      area += 1;
      const x = index % width;
      const y = Math.floor(index / width);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (x > 0) {
        const neighbor = index - 1;
        if (labels[neighbor] === 0 && colorAt(neighbor) === colorIndex) {
          labels[neighbor] = nextLabel;
          stack[top++] = neighbor;
        }
      }
      if (x < width - 1) {
        const neighbor = index + 1;
        if (labels[neighbor] === 0 && colorAt(neighbor) === colorIndex) {
          labels[neighbor] = nextLabel;
          stack[top++] = neighbor;
        }
      }
      if (y > 0) {
        const neighbor = index - width;
        if (labels[neighbor] === 0 && colorAt(neighbor) === colorIndex) {
          labels[neighbor] = nextLabel;
          stack[top++] = neighbor;
        }
      }
      if (y < height - 1) {
        const neighbor = index + width;
        if (labels[neighbor] === 0 && colorAt(neighbor) === colorIndex) {
          labels[neighbor] = nextLabel;
          stack[top++] = neighbor;
        }
      }
    }

    regions.push({
      id: nextLabel,
      colorIndex,
      area,
      boundsArea: (maxX - minX + 1) * (maxY - minY + 1),
    });
  }

  const minArea = Math.max(
    2,
    Math.round(pixelCount * settings.minAreaRatio),
  );
  const kept = new Uint8Array(nextLabel + 1);
  let skippedSmall = 0;
  for (const region of regions) {
    if (region.area >= minArea) kept[region.id] = 1;
    else skippedSmall += 1;
  }
  if (regions.every((region) => kept[region.id] === 0)) {
    // Never return a blank result when tiny artwork was detected.
    const largest = [...regions].sort((a, b) => b.area - a.area)[0];
    if (largest) kept[largest.id] = 1;
  }

  // Collect directed boundary edges for kept regions. Edges circulate
  // clockwise around filled cells, so outer contours have positive area and
  // hole contours have negative area (holes come from other regions).
  const edgesByRegion = new Map<number, Edge[]>();
  const vertexWidth = width + 1;
  const addEdge = (
    regionId: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ) => {
    let list = edgesByRegion.get(regionId);
    if (!list) {
      list = [];
      edgesByRegion.set(regionId, list);
    }
    list.push({ from: y1 * vertexWidth + x1, to: y2 * vertexWidth + x2 });
  };

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      const id = labels[index];
      if (id === 0 || kept[id] === 0) continue;

      if (y === 0 || labels[index - width] !== id) {
        addEdge(id, x, y, x + 1, y);
      }
      if (x === width - 1 || labels[index + 1] !== id) {
        addEdge(id, x + 1, y, x + 1, y + 1);
      }
      if (y === height - 1 || labels[index + width] !== id) {
        addEdge(id, x + 1, y + 1, x, y + 1);
      }
      if (x === 0 || labels[index - 1] !== id) {
        addEdge(id, x, y + 1, x, y);
      }
    }
  }

  type PendingPath = TracePath & { boundsArea: number };
  const pending: PendingPath[] = [];
  let truncated = skippedSmall > 0;
  let totalNodes = 0;
  const regionById = new Map(regions.map((region) => [region.id, region]));

  for (const [regionId, edges] of edgesByRegion) {
    const region = regionById.get(regionId);
    if (!region) continue;
    const color = palette[region.colorIndex] ?? "#111827";
    const loops = traceEdges(edges, vertexWidth, settings.tolerance);
    for (const loop of loops) {
      if (
        loop.length > MAX_TRACE_NODES_PER_PATH ||
        totalNodes + loop.length > MAX_TOTAL_TRACE_NODES
      ) {
        truncated = true;
        continue;
      }
      const nodes: PathNode[] = loop.map((point) => ({
        x: round(shape.x + (point.x / width) * shape.width),
        y: round(shape.y + (point.y / height) * shape.height),
      }));
      totalNodes += nodes.length;
      pending.push({
        color,
        nodes,
        area: region.area,
        boundsArea: region.boundsArea,
      });
    }
  }

  // Larger bounding boxes first so contained regions and holes paint on top.
  pending.sort((a, b) => b.boundsArea - a.boundsArea || b.area - a.area);
  if (pending.length > MAX_TRACE_PATHS) {
    pending.length = MAX_TRACE_PATHS;
    truncated = true;
  }

  const paths: TracePath[] = pending.map(({ color, nodes, area }) => ({
    color,
    nodes,
    area,
  }));

  return { paths, palette, truncated, width, height };
}
