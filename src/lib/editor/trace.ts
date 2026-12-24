/**
 * Client-side raster image tracing for the editor.
 *
 * Converts a bitmap image layer into clean, editable closed Bézier paths:
 *  1. draws a high-resolution working copy of the image with its alpha channel,
 *  2. optionally removes an opaque solid background (border flood-fill),
 *  3. edge-preserving bilateral denoise + weighted median-cut palette seeding
 *     refined with k-means (perceptual redmean distance),
 *  4. majority despeckle and tiny-region absorption so islands merge into their
 *     neighbours instead of leaving holes,
 *  5. sub-pixel iso-contours per colour region via a Gaussian-blurred mask and
 *     marching squares (smooth anti-aliased outlines, hole loops preserved),
 *  6. closed Ramer–Douglas–Peucker simplification followed by corner-aware
 *     cubic Bézier handle fitting.
 *
 * Everything stays in the browser. Results are ordinary PathShapes in image
 * layer coordinates and apply as one grouped undo step in the editor.
 */

import { simplifyPoints } from "./path";
import type { ImageShape, PathNode, Point } from "./types";

export type TraceMode = "color" | "silhouette";
export type TraceDetail = "low" | "medium" | "high" | "ultra";
export type TraceSmoothing = "sharp" | "balanced" | "smooth";

export type TraceOptions = {
  mode: TraceMode;
  /** Target palette size for colour mode (2–24). */
  colors: number;
  detail: TraceDetail;
  /** Curve/denoise bias; defaults to balanced. */
  smoothing?: TraceSmoothing;
  /** Colour mode only: drop a solid background connected to the border. */
  removeBackground?: boolean;
};

export type TracePath = {
  color: string;
  nodes: PathNode[];
  /** Inner contour loops (transparent cut-outs), rendered even-odd. */
  holes?: PathNode[][];
  /** Component pixel count, used for stable ordering and reporting. */
  area: number;
};

export type TraceResult = {
  paths: TracePath[];
  palette: string[];
  /** True when tiny/dense regions were simplified to keep the result light. */
  truncated: boolean;
  width: number;
  height: number;
};

type DetailSettings = {
  maxDimension: number;
  /** Closed RDP tolerance in working pixels at full detail. */
  tolerance: number;
  minAreaRatio: number;
  blurWorkFactor: number;
};

const DETAIL_SETTINGS: Record<TraceDetail, DetailSettings> = {
  low: { maxDimension: 200, tolerance: 0.85, minAreaRatio: 0.0012, blurWorkFactor: 6 },
  medium: { maxDimension: 340, tolerance: 0.55, minAreaRatio: 0.00035, blurWorkFactor: 8 },
  high: { maxDimension: 560, tolerance: 0.38, minAreaRatio: 0.00012, blurWorkFactor: 10 },
  ultra: { maxDimension: 820, tolerance: 0.26, minAreaRatio: 0.00004, blurWorkFactor: 12 },
};

type SmoothingSettings = {
  sigma: number;
  majorityPasses: number;
  bilateralSigma: number;
};

const SMOOTHING_SETTINGS: Record<TraceSmoothing, SmoothingSettings> = {
  sharp: { sigma: 0.65, majorityPasses: 0, bilateralSigma: 14 },
  balanced: { sigma: 0.9, majorityPasses: 1, bilateralSigma: 22 },
  smooth: { sigma: 1.2, majorityPasses: 2, bilateralSigma: 32 },
};

/** Keep traced groups light enough to edit and save comfortably. */
const MAX_TRACE_PATHS = 800;
const MAX_TRACE_NODES_PER_PATH = 3800;
const MAX_TOTAL_TRACE_NODES = 80_000;
const MAX_PALETTE_COLORS = 24;
/** Slightly expand regions to overlap neighbours and hide hairline seams. */
const MARCHING_LEVEL = 0.43;
const CORNER_COS = Math.cos((60 * Math.PI) / 180);
const MIN_LOOP_AREA = 0.02;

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

/** Squared Euclidean RGB distance. */
function rgbDistanceSq(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return dr * dr + dg * dg + db * db;
}

/** Perceptually weighted "redmean" colour distance squared. */
function redmeanDistanceSq(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
): number {
  const rmean = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const wr = 2 + rmean / 256;
  const wb = 2 + (255 - rmean) / 256;
  return wr * dr * dr + 4 * dg * dg + wb * db * db;
}

// ---------------------------------------------------------------------------
// Palette quantisation
// ---------------------------------------------------------------------------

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
  const target = clamp(Math.round(maxColors), 1, MAX_PALETTE_COLORS);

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

/** Weighted k-means refinement of a seeded palette in perceptual RGB. */
function refinePalette(
  colors: WeightedColor[],
  initial: Rgb[],
  iterations = 8,
): Rgb[] {
  if (initial.length <= 1) return initial;
  let palette = initial.map(([r, g, b]) => [r, g, b] as Rgb);
  const k = palette.length;
  const sumR = new Float64Array(k);
  const sumG = new Float64Array(k);
  const sumB = new Float64Array(k);
  const sumW = new Float64Array(k);

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    sumR.fill(0);
    sumG.fill(0);
    sumB.fill(0);
    sumW.fill(0);

    for (const color of colors) {
      let best = 0;
      let bestDistance = Infinity;
      for (let index = 0; index < k; index += 1) {
        const [pr, pg, pb] = palette[index];
        const distance = redmeanDistanceSq(
          color.r,
          color.g,
          color.b,
          pr,
          pg,
          pb,
        );
        if (distance < bestDistance) {
          bestDistance = distance;
          best = index;
        }
      }
      const weight = color.count;
      sumR[best] += color.r * weight;
      sumG[best] += color.g * weight;
      sumB[best] += color.b * weight;
      sumW[best] += weight;
    }

    let moved = 0;
    const next: Rgb[] = palette.map((current, index) => {
      const weight = sumW[index];
      if (weight <= 0) return current;
      const r = sumR[index] / weight;
      const g = sumG[index] / weight;
      const b = sumB[index] / weight;
      moved = Math.max(
        moved,
        Math.abs(r - current[0]),
        Math.abs(g - current[1]),
        Math.abs(b - current[2]),
      );
      return [Math.round(r), Math.round(g), Math.round(b)];
    });
    palette = next;
    if (moved < 0.5) break;
  }

  return palette;
}

/**
 * Merges near-identical palette entries (for example when the requested
 * colour count splits a flat shade into noise variants) while weighting by
 * pixel count so dominant shades win.
 */
function mergeSimilarPalette(
  colors: WeightedColor[],
  palette: Rgb[],
): Rgb[] {
  if (palette.length <= 1) return palette;
  const k = palette.length;
  const sumR = new Float64Array(k);
  const sumG = new Float64Array(k);
  const sumB = new Float64Array(k);
  const weight = new Float64Array(k);
  for (const color of colors) {
    let best = 0;
    let bestDistance = Infinity;
    for (let index = 0; index < k; index += 1) {
      const [pr, pg, pb] = palette[index];
      const distance = redmeanDistanceSq(
        color.r,
        color.g,
        color.b,
        pr,
        pg,
        pb,
      );
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
    sumR[best] += color.r * color.count;
    sumG[best] += color.g * color.count;
    sumB[best] += color.b * color.count;
    weight[best] += color.count;
  }

  const order = Array.from({ length: k }, (_, index) => index).sort(
    (a, b) => weight[b] - weight[a],
  );
  const groups: Array<{ r: number; g: number; b: number; w: number }> = [];
  const MERGE_DISTANCE_SQ = 1400;
  for (const index of order) {
    const w = weight[index];
    if (w <= 0) continue;
    const r = sumR[index] / w;
    const g = sumG[index] / w;
    const b = sumB[index] / w;
    let merged = false;
    for (const group of groups) {
      const gr = group.r / group.w;
      const gg = group.g / group.w;
      const gb = group.b / group.w;
      if (redmeanDistanceSq(r, g, b, gr, gg, gb) < MERGE_DISTANCE_SQ) {
        group.r += r * w;
        group.g += g * w;
        group.b += b * w;
        group.w += w;
        merged = true;
        break;
      }
    }
    if (!merged) groups.push({ r: r * w, g: g * w, b: b * w, w });
  }
  return groups.map((group) => [
    Math.round(group.r / group.w),
    Math.round(group.g / group.w),
    Math.round(group.b / group.w),
  ]);
}

// ---------------------------------------------------------------------------
// Image loading / sampling helpers
// ---------------------------------------------------------------------------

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
  keep: Uint8Array,
  pixelCount: number,
): string | null {
  const buckets = new Map<
    number,
    { count: number; r: number; g: number; b: number }
  >();
  for (let index = 0; index < pixelCount; index += 1) {
    if (keep[index] === 0) continue;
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

/**
 * Estimates a solid background connected to the image border with a
 * colour-tolerant flood fill, then trims one pixel of anti-aliased fringe.
 * Returns a mask where 1 means background and 0 means foreground.
 */
function detectSolidBackground(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): Uint8Array {
  const pixelCount = width * height;
  const background = new Uint8Array(pixelCount);
  if (pixelCount === 0) return background;

  // Find the dominant opaque colour on the 1px border ring.
  const buckets = new Map<
    number,
    { count: number; r: number; g: number; b: number }
  >();
  let borderCount = 0;
  const addBorder = (x: number, y: number) => {
    const offset = (y * width + x) * 4;
    if (data[offset + 3] < 128) return;
    const r = data[offset];
    const g = data[offset + 1];
    const b = data[offset + 2];
    borderCount += 1;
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
  };
  for (let x = 0; x < width; x += 1) {
    addBorder(x, 0);
    if (height > 1) addBorder(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    addBorder(0, y);
    if (width > 1) addBorder(width - 1, y);
  }
  if (borderCount === 0) return background;

  let best: { count: number; r: number; g: number; b: number } | null = null;
  for (const bucket of buckets.values()) {
    if (!best || bucket.count > best.count) best = bucket;
  }
  if (!best) return background;
  // Only treat the border as a solid background when one colour clearly
  // dominates it; full-bleed photos and textured edges should stay intact.
  if (best.count < borderCount * 0.3) return background;
  const bgR = best.r / best.count;
  const bgG = best.g / best.count;
  const bgB = best.b / best.count;

  const queue = new Int32Array(pixelCount);
  let head = 0;
  let tail = 0;
  const seedThreshold = 46 * 46;
  const growThreshold = 34 * 34;

  const trySeed = (x: number, y: number) => {
    const index = y * width + x;
    if (background[index] === 1) return;
    const offset = index * 4;
    if (data[offset + 3] < 128) return;
    const distance = rgbDistanceSq(
      data[offset],
      data[offset + 1],
      data[offset + 2],
      bgR,
      bgG,
      bgB,
    );
    if (distance > seedThreshold) return;
    background[index] = 1;
    queue[tail++] = index;
  };
  for (let x = 0; x < width; x += 1) {
    trySeed(x, 0);
    if (height > 1) trySeed(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    trySeed(0, y);
    if (width > 1) trySeed(width - 1, y);
  }

  while (head < tail) {
    const index = queue[head++];
    const x = index % width;
    const y = Math.floor(index / width);

    const visit = (neighbor: number) => {
      if (background[neighbor] === 1) return;
      const no = neighbor * 4;
      if (data[no + 3] < 128) return;
      // Compare against the border colour rather than the previous pixel so a
      // smooth gradient cannot drift the fill across the whole image.
      const distance = rgbDistanceSq(
        data[no],
        data[no + 1],
        data[no + 2],
        bgR,
        bgG,
        bgB,
      );
      if (distance > growThreshold) return;
      background[neighbor] = 1;
      queue[tail++] = neighbor;
    };

    if (x > 0) visit(index - 1);
    if (x < width - 1) visit(index + 1);
    if (y > 0) visit(index - width);
    if (y < height - 1) visit(index + width);
  }

  // Trim one pixel of anti-aliased fringe so traced edges sit cleanly on the
  // subject rather than including a light halo.
  let backgroundCount = 0;
  for (let index = 0; index < pixelCount; index += 1) {
    if (background[index] === 1) backgroundCount += 1;
  }
  if (backgroundCount > 0 && backgroundCount < pixelCount) {
    const trimmed = new Uint8Array(background);
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const index = y * width + x;
        if (background[index] === 1) continue;
        if (
          background[index - 1] === 1 ||
          background[index + 1] === 1 ||
          background[index - width] === 1 ||
          background[index + width] === 1
        ) {
          trimmed[index] = 1;
        }
      }
    }
    let remaining = 0;
    for (let index = 0; index < pixelCount; index += 1) {
      if (trimmed[index] === 0) remaining += 1;
    }
    if (remaining > 0) return trimmed;
  }

  return background;
}

// ---------------------------------------------------------------------------
// Denoise / smoothing
// ---------------------------------------------------------------------------

/** Fast 3×3 edge-preserving bilateral filter over RGBA pixels. */
function bilateralFilter(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  sigmaColor: number,
): Uint8ClampedArray {
  if (sigmaColor <= 0 || width < 3 || height < 3) return data;
  const out = new Uint8ClampedArray(data.length);
  // Range weight lookup over squared RGBA differences.
  const LUT_SIZE = 512;
  const LUT_STEP = 1024;
  const lut = new Float32Array(LUT_SIZE);
  const inv = 1 / (2 * sigmaColor * sigmaColor);
  for (let index = 0; index < LUT_SIZE; index += 1) {
    lut[index] = Math.exp(-(index * LUT_STEP) * inv);
  }

  // Spatial weights: 4 cardinal neighbours, 4 diagonal neighbours.
  const offsets: Array<[number, number, number]> = [
    [-1, 0, 2],
    [1, 0, 2],
    [0, -1, 2],
    [0, 1, 2],
    [-1, -1, 1],
    [1, -1, 1],
    [-1, 1, 1],
    [1, 1, 1],
  ];

  for (let y = 0; y < height; y += 1) {
    const yUp = y > 0 ? y - 1 : 0;
    const yDown = y < height - 1 ? y + 1 : height - 1;
    for (let x = 0; x < width; x += 1) {
      const xLeft = x > 0 ? x - 1 : 0;
      const xRight = x < width - 1 ? x + 1 : width - 1;
      const index = y * width + x;
      const offset = index * 4;
      const r = data[offset];
      const g = data[offset + 1];
      const b = data[offset + 2];
      const a = data[offset + 3];

      let sumR = r * 4;
      let sumG = g * 4;
      let sumB = b * 4;
      let sumA = a * 4;
      let sumW = 4;

      for (const [dx, dy, spatial] of offsets) {
        const nx = dx === -1 ? xLeft : dx === 1 ? xRight : x;
        const ny = dy === -1 ? yUp : dy === 1 ? yDown : y;
        const no = (ny * width + nx) * 4;
        const dr = data[no] - r;
        const dg = data[no + 1] - g;
        const db = data[no + 2] - b;
        const da = data[no + 3] - a;
        const diff =
          dr * dr + dg * dg + db * db + da * da * 2;
        const lutIndex = Math.min(LUT_SIZE - 1, diff >> 10);
        const weight = spatial * lut[lutIndex];
        sumR += data[no] * weight;
        sumG += data[no + 1] * weight;
        sumB += data[no + 2] * weight;
        sumA += data[no + 3] * weight;
        sumW += weight;
      }

      out[offset] = sumR / sumW;
      out[offset + 1] = sumG / sumW;
      out[offset + 2] = sumB / sumW;
      out[offset + 3] = sumA / sumW;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Component labelling / cleanup
// ---------------------------------------------------------------------------

type Region = {
  id: number;
  colorIndex: number;
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  boundsArea: number;
};

type LabelMaps = {
  labels: Int32Array;
  regions: Region[];
  head: Int32Array;
  nextPixel: Int32Array;
};

function labelRegions(
  indices: Int16Array,
  width: number,
  height: number,
): LabelMaps {
  const pixelCount = width * height;
  const labels = new Int32Array(pixelCount);
  const head = new Int32Array(pixelCount + 1).fill(-1);
  const nextPixel = new Int32Array(pixelCount);
  const stack = new Int32Array(pixelCount);
  const regions: Region[] = [];
  let nextLabel = 0;

  for (let start = 0; start < pixelCount; start += 1) {
    if (labels[start] !== 0) continue;
    const colorIndex = indices[start];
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
      nextPixel[index] = head[nextLabel];
      head[nextLabel] = index;
      const x = index % width;
      const y = Math.floor(index / width);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (x > 0) {
        const neighbor = index - 1;
        if (labels[neighbor] === 0 && indices[neighbor] === colorIndex) {
          labels[neighbor] = nextLabel;
          stack[top++] = neighbor;
        }
      }
      if (x < width - 1) {
        const neighbor = index + 1;
        if (labels[neighbor] === 0 && indices[neighbor] === colorIndex) {
          labels[neighbor] = nextLabel;
          stack[top++] = neighbor;
        }
      }
      if (y > 0) {
        const neighbor = index - width;
        if (labels[neighbor] === 0 && indices[neighbor] === colorIndex) {
          labels[neighbor] = nextLabel;
          stack[top++] = neighbor;
        }
      }
      if (y < height - 1) {
        const neighbor = index + width;
        if (labels[neighbor] === 0 && indices[neighbor] === colorIndex) {
          labels[neighbor] = nextLabel;
          stack[top++] = neighbor;
        }
      }
    }

    regions.push({
      id: nextLabel,
      colorIndex,
      area,
      minX,
      minY,
      maxX,
      maxY,
      boundsArea: (maxX - minX + 1) * (maxY - minY + 1),
    });
  }

  return { labels, regions, head, nextPixel };
}

/** Removes isolated palette-noise pixels without blurring real edges. */
function cleanIndexMap(
  indices: Int16Array,
  width: number,
  height: number,
  passes: number,
): void {
  if (passes <= 0 || width < 3 || height < 3) return;
  const paletteSize =
    indices.reduce((max, value) => Math.max(max, value), 0) + 1;
  let source: Int16Array = indices;
  let buffer: Int16Array = new Int16Array(indices.length);
  const counts = new Int32Array(Math.max(1, paletteSize));

  for (let pass = 0; pass < passes; pass += 1) {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x;
        const own = source[index];
        if (own < 0) {
          buffer[index] = -1;
          continue;
        }
        let ownCount = 0;
        const minY = y > 0 ? y - 1 : 0;
        const maxY = y < height - 1 ? y + 1 : height - 1;
        const minX = x > 0 ? x - 1 : 0;
        const maxX = x < width - 1 ? x + 1 : width - 1;
        for (let ny = minY; ny <= maxY; ny += 1) {
          const row = ny * width;
          for (let nx = minX; nx <= maxX; nx += 1) {
            if (ny === y && nx === x) continue;
            const value = source[row + nx];
            if (value < 0) continue;
            if (value === own) {
              ownCount += 1;
              continue;
            }
            counts[value] += 1;
          }
        }
        let bestLabel = -1;
        let bestCount = 0;
        for (let label = 0; label < paletteSize; label += 1) {
          const count = counts[label];
          if (count > bestCount) {
            bestCount = count;
            bestLabel = label;
          }
          if (count !== 0) counts[label] = 0;
        }

        if (
          bestLabel >= 0 &&
          ((bestCount >= 5 && ownCount <= 3) ||
            (ownCount === 0 && bestCount >= 2))
        ) {
          buffer[index] = bestLabel;
        } else {
          buffer[index] = own;
        }
      }
    }
    const swap = source;
    source = buffer;
    buffer = swap;
  }
  if (source !== indices) indices.set(source);
}

/**
 * Merges regions matching `shouldAbsorb` into their largest adjacent neighbour
 * so every pixel stays covered and no tiny islands become stray holes.
 */
function absorbRegions(
  indices: Int16Array,
  width: number,
  height: number,
  shouldAbsorb: (region: Region) => boolean,
  maxPasses = 6,
): LabelMaps {
  let maps = labelRegions(indices, width, height);
  const paletteSize = indices.reduce((max, value) => Math.max(max, value), 0) + 1;
  const counts = new Int32Array(Math.max(1, paletteSize));
  const maxArea = new Float64Array(Math.max(1, paletteSize));

  for (let pass = 0; pass < maxPasses; pass += 1) {
    const small = maps.regions.filter(shouldAbsorb);
    if (small.length === 0) return maps;
    const hasKeptRegion = maps.regions.some(
      (region) => !shouldAbsorb(region),
    );
    // Smallest first so specks stabilise before larger merges happen.
    small.sort((a, b) => a.area - b.area);

    for (const region of small) {
      counts.fill(0);
      maxArea.fill(0);
      const pixels: number[] = [];
      let pixel = maps.head[region.id];
      while (pixel !== -1) {
        pixels.push(pixel);
        pixel = maps.nextPixel[pixel];
      }
      const visit = (neighbor: number) => {
        const neighborColor = indices[neighbor];
        if (neighborColor < 0 || neighborColor === region.colorIndex) return;
        const neighborLabel = maps.labels[neighbor];
        const neighborArea =
          neighborLabel > 0
            ? (maps.regions[neighborLabel - 1]?.area ?? 0)
            : 0;
        counts[neighborColor] += 1;
        if (neighborArea > maxArea[neighborColor]) {
          maxArea[neighborColor] = neighborArea;
        }
      };
      for (const pixelIndex of pixels) {
        const x = pixelIndex % width;
        const y = Math.floor(pixelIndex / width);
        if (x > 0) visit(pixelIndex - 1);
        if (x < width - 1) visit(pixelIndex + 1);
        if (y > 0) visit(pixelIndex - width);
        if (y < height - 1) visit(pixelIndex + width);
      }

      let bestColor = -1;
      let bestArea = -1;
      let bestContact = -1;
      for (let color = 0; color < paletteSize; color += 1) {
        if (counts[color] === 0) continue;
        if (
          maxArea[color] > bestArea ||
          (maxArea[color] === bestArea && counts[color] > bestContact)
        ) {
          bestArea = maxArea[color];
          bestContact = counts[color];
          bestColor = color;
        }
      }
      if (bestColor < 0) {
        // Isolated specks on a transparent/background field are noise. Drop
        // them only when some larger region survives so an image is never
        // erased completely.
        if (hasKeptRegion) {
          for (const pixelIndex of pixels) {
            indices[pixelIndex] = -1;
          }
        }
        continue;
      }
      for (const pixelIndex of pixels) {
        indices[pixelIndex] = bestColor;
      }
    }
    maps = labelRegions(indices, width, height);
  }
  return maps;
}

// ---------------------------------------------------------------------------
// Mask blur + marching squares contour extraction
// ---------------------------------------------------------------------------

type Kernel = { radius: number; weights: Float32Array };

function gaussianKernel(sigma: number): Kernel {
  const radius = Math.max(1, Math.ceil(sigma * 2.5));
  const weights = new Float32Array(radius * 2 + 1);
  let sum = 0;
  for (let offset = -radius; offset <= radius; offset += 1) {
    const weight = Math.exp(-(offset * offset) / (2 * sigma * sigma));
    weights[offset + radius] = weight;
    sum += weight;
  }
  for (let index = 0; index < weights.length; index += 1) {
    weights[index] /= sum;
  }
  return { radius, weights };
}

/** Separable Gaussian blur of a single-channel mask with clamped edges. */
function blurMask(
  source: Float32Array,
  width: number,
  height: number,
  kernel: Kernel,
): Float32Array {
  const { radius, weights } = kernel;
  const temp = new Float32Array(width * height);
  const out = new Float32Array(width * height);

  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      for (let k = -radius; k <= radius; k += 1) {
        const sx = Math.min(width - 1, Math.max(0, x + k));
        sum += source[row + sx] * weights[k + radius];
      }
      temp[row + x] = sum;
    }
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      for (let k = -radius; k <= radius; k += 1) {
        const sy = Math.min(height - 1, Math.max(0, y + k));
        sum += temp[sy * width + x] * weights[k + radius];
      }
      out[y * width + x] = sum;
    }
  }

  return out;
}

type ContourEdge = "T" | "R" | "B" | "L";

/**
 * Marching squares over a sample field with extra ring samples. Segment
 * endpoints are cached by grid-edge key so loops stitch exactly.
 */
function marchingSquaresLoops(
  field: Float32Array,
  gw: number,
  gh: number,
  level: number,
  offsetX: number,
  offsetY: number,
): Point[][] {
  const cellW = gw - 1;
  const cellH = gh - 1;
  const hCount = cellW * gh;
  const vertexByKey = new Map<number, number>();
  const vx: number[] = [];
  const vy: number[] = [];
  const segU: number[] = [];
  const segV: number[] = [];

  const getVertex = (key: number, x: number, y: number): number => {
    const existing = vertexByKey.get(key);
    if (existing !== undefined) return existing;
    const index = vx.length;
    vertexByKey.set(key, index);
    vx.push(x);
    vy.push(y);
    return index;
  };

  for (let y = 0; y < cellH; y += 1) {
    const row = y * gw;
    const nextRow = (y + 1) * gw;
    for (let x = 0; x < cellW; x += 1) {
      const a = field[row + x];
      const b = field[row + x + 1];
      const c = field[nextRow + x + 1];
      const d = field[nextRow + x];
      const ia = a >= level;
      const ib = b >= level;
      const ic = c >= level;
      const id = d >= level;
      const mask =
        (ia ? 1 : 0) | (ib ? 2 : 0) | (ic ? 4 : 0) | (id ? 8 : 0);
      if (mask === 0 || mask === 15) continue;

      const edgeVertex = (edge: ContourEdge): number => {
        if (edge === "T") {
          const t = clamp((level - a) / (b - a || 1e-9), 0, 1);
          return getVertex(
            y * cellW + x,
            offsetX + x + t - 0.5,
            offsetY + y - 0.5,
          );
        }
        if (edge === "B") {
          const t = clamp((level - d) / (c - d || 1e-9), 0, 1);
          return getVertex(
            (y + 1) * cellW + x,
            offsetX + x + t - 0.5,
            offsetY + y + 1 - 0.5,
          );
        }
        if (edge === "L") {
          const t = clamp((level - a) / (d - a || 1e-9), 0, 1);
          return getVertex(
            hCount + y * gw + x,
            offsetX + x - 0.5,
            offsetY + y + t - 0.5,
          );
        }
        const t = clamp((level - b) / (c - b || 1e-9), 0, 1);
        return getVertex(
          hCount + y * gw + x + 1,
          offsetX + x + 1 - 0.5,
          offsetY + y + t - 0.5,
        );
      };

      const addSegment = (e1: ContourEdge, e2: ContourEdge) => {
        const u = edgeVertex(e1);
        const v = edgeVertex(e2);
        if (u === v) return;
        segU.push(u);
        segV.push(v);
      };

      const centerInside = (a + b + c + d) / 4 >= level;

      switch (mask) {
        case 1:
        case 14:
          addSegment("T", "L");
          break;
        case 2:
        case 13:
          addSegment("T", "R");
          break;
        case 3:
        case 12:
          addSegment("L", "R");
          break;
        case 4:
        case 11:
          addSegment("R", "B");
          break;
        case 6:
        case 9:
          addSegment("T", "B");
          break;
        case 7:
        case 8:
          addSegment("B", "L");
          break;
        case 5:
          if (centerInside) {
            addSegment("T", "R");
            addSegment("B", "L");
          } else {
            addSegment("T", "L");
            addSegment("R", "B");
          }
          break;
        case 10:
          if (centerInside) {
            addSegment("T", "L");
            addSegment("R", "B");
          } else {
            addSegment("T", "R");
            addSegment("B", "L");
          }
          break;
        default:
          break;
      }
    }
  }

  const segmentCount = segU.length;
  if (segmentCount === 0) return [];
  const vertexCount = vx.length;
  const adjacencyHead = new Int32Array(vertexCount).fill(-1);
  const adjacencySeg = new Int32Array(segmentCount * 2);
  const adjacencyNext = new Int32Array(segmentCount * 2);
  let adjacencyCount = 0;
  const addAdjacency = (vertex: number, segment: number) => {
    adjacencySeg[adjacencyCount] = segment;
    adjacencyNext[adjacencyCount] = adjacencyHead[vertex];
    adjacencyHead[vertex] = adjacencyCount;
    adjacencyCount += 1;
  };
  for (let segment = 0; segment < segmentCount; segment += 1) {
    addAdjacency(segU[segment], segment);
    addAdjacency(segV[segment], segment);
  }

  const used = new Uint8Array(segmentCount);
  const loops: Point[][] = [];

  for (let startSeg = 0; startSeg < segmentCount; startSeg += 1) {
    if (used[startSeg] === 1) continue;
    const startVertex = segU[startSeg];
    let currentVertex = startVertex;
    let currentSeg = startSeg;
    const loop: Point[] = [];
    let valid = true;

    for (let guard = 0; guard <= segmentCount + 1; guard += 1) {
      used[currentSeg] = 1;
      loop.push({ x: vx[currentVertex], y: vy[currentVertex] });
      const nextVertex =
        segU[currentSeg] === currentVertex
          ? segV[currentSeg]
          : segU[currentSeg];
      currentVertex = nextVertex;
      if (currentVertex === startVertex) break;
      let nextSeg = -1;
      for (
        let entry = adjacencyHead[currentVertex];
        entry !== -1;
        entry = adjacencyNext[entry]
      ) {
        const candidate = adjacencySeg[entry];
        if (used[candidate] === 0) {
          nextSeg = candidate;
          break;
        }
      }
      if (nextSeg === -1) {
        valid = false;
        break;
      }
      currentSeg = nextSeg;
      if (guard === segmentCount) {
        valid = false;
        break;
      }
    }

    if (!valid || loop.length < 3) continue;
    const deduped: Point[] = [];
    for (const point of loop) {
      const last = deduped[deduped.length - 1];
      if (!last || Math.abs(last.x - point.x) + Math.abs(last.y - point.y) > 1e-6) {
        deduped.push(point);
      }
    }
    if (
      deduped.length >= 3 &&
      (Math.abs(deduped[0].x - deduped[deduped.length - 1].x) +
        Math.abs(deduped[0].y - deduped[deduped.length - 1].y) >
        1e-6)
    ) {
      loops.push(deduped);
    }
  }

  return loops;
}

// ---------------------------------------------------------------------------
// Contour simplification / Bézier fitting
// ---------------------------------------------------------------------------

function signedArea(points: Point[]): number {
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    sum += current.x * next.y - next.x * current.y;
  }
  return sum / 2;
}

function simplifyClosedLoop(points: Point[], tolerance: number): Point[] {
  if (points.length < 3) return [];
  const deduped: Point[] = [];
  for (const point of points) {
    const last = deduped[deduped.length - 1];
    if (!last || last.x !== point.x || last.y !== point.y) deduped.push(point);
  }
  if (deduped.length < 3) return [];

  const loop = deduped;
  if (loop.length <= 3 || tolerance <= 0) return loop;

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
  const result = [...firstHalf.slice(0, -1), ...secondHalf.slice(0, -1)];

  // Drop collinear vertices that can remain after simplification.
  const cleaned: Point[] = [];
  const count = result.length;
  if (count < 3) return [];
  for (let index = 0; index < count; index += 1) {
    const previous = result[(index - 1 + count) % count];
    const current = result[index];
    const next = result[(index + 1) % count];
    const cross =
      (current.x - previous.x) * (next.y - current.y) -
      (current.y - previous.y) * (next.x - current.x);
    const dot =
      (current.x - previous.x) * (next.x - current.x) +
      (current.y - previous.y) * (next.y - current.y);
    // Collinear same-direction triple (cross ~0 and dot > 0).
    if (Math.abs(cross) < 1e-5 && dot > 0) continue;
    cleaned.push(current);
  }
  return cleaned.length >= 3 ? cleaned : result;
}

/**
 * Converts a simplified closed polygon into PathNodes. Smooth vertices get
 * cubic Catmull-Rom style handles (clamped by the shorter neighbour span),
 * while sharp corners stay as straight anchors.
 */
function polygonToPathNodes(loop: Point[]): PathNode[] {
  const count = loop.length;
  if (count < 3) return [];
  const nodes: PathNode[] = loop.map((point) => ({ x: point.x, y: point.y }));
  if (count <= 3) return nodes;

  for (let index = 0; index < count; index += 1) {
    const previous = loop[(index - 1 + count) % count];
    const current = loop[index];
    const next = loop[(index + 1) % count];
    const ax = current.x - previous.x;
    const ay = current.y - previous.y;
    const bx = next.x - current.x;
    const by = next.y - current.y;
    const la = Math.hypot(ax, ay);
    const lb = Math.hypot(bx, by);
    if (la < 1e-6 || lb < 1e-6) continue;
    const cos = (ax * bx + ay * by) / (la * lb);
    if (cos < CORNER_COS) continue;

    let tx = ax + bx;
    let ty = ay + by;
    const tl = Math.hypot(tx, ty);
    if (tl < 1e-6) continue;
    tx /= tl;
    ty /= tl;
    const handle = Math.min(la, lb) * 0.33;
    if (handle < 1e-4) continue;
    nodes[index].inX = current.x - tx * handle;
    nodes[index].inY = current.y - ty * handle;
    nodes[index].outX = current.x + tx * handle;
    nodes[index].outY = current.y + ty * handle;
  }

  return nodes;
}

function loopContainsBackground(
  loop: Point[],
  indices: Int16Array,
  width: number,
  height: number,
): boolean {
  let minY = Infinity;
  let maxY = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  for (const point of loop) {
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
    if (point.x < minX) minX = point.x;
    if (point.x > maxX) maxX = point.x;
  }
  const span = maxY - minY;
  if (span <= 0) return false;
  const rows = 8;
  for (let row = 0; row < rows; row += 1) {
    const y = minY + (span * (row + 0.5)) / rows;
    const intersections: number[] = [];
    for (let index = 0; index < loop.length; index += 1) {
      const p = loop[index];
      const q = loop[(index + 1) % loop.length];
      if ((p.y <= y && q.y > y) || (q.y <= y && p.y > y)) {
        const t = (y - p.y) / (q.y - p.y);
        intersections.push(p.x + (q.x - p.x) * t);
      }
    }
    intersections.sort((a, b) => a - b);
    for (let index = 0; index + 1 < intersections.length; index += 2) {
      const left = intersections[index];
      const right = intersections[index + 1];
      if (right - left < 0.05) continue;
      const px = clamp(Math.floor((left + right) / 2), 0, width - 1);
      const py = clamp(Math.floor(y), 0, height - 1);
      if (indices[py * width + px] < 0) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Region contour extraction
// ---------------------------------------------------------------------------

function extractRegionContours(
  labels: Int32Array,
  width: number,
  height: number,
  region: Region,
  kernel: Kernel | null,
  blurBudget: { remaining: number },
): Point[][] {
  const pad = kernel ? kernel.radius + 2 : 1;
  const x0 = Math.max(0, region.minX - pad);
  const y0 = Math.max(0, region.minY - pad);
  const x1 = Math.min(width, region.maxX + 1 + pad);
  const y1 = Math.min(height, region.maxY + 1 + pad);
  const lw = x1 - x0;
  const lh = y1 - y0;
  if (lw <= 0 || lh <= 0) return [];

  const mask = new Float32Array(lw * lh);
  for (let ly = 0; ly < lh; ly += 1) {
    const sourceRow = (y0 + ly) * width;
    const localRow = ly * lw;
    for (let lx = 0; lx < lw; lx += 1) {
      if (labels[sourceRow + x0 + lx] === region.id) mask[localRow + lx] = 1;
    }
  }

  let useBlur = kernel !== null && blurBudget.remaining >= lw * lh;
  let blurred: Float32Array | null = null;
  if (useBlur && kernel) {
    blurred = blurMask(mask, lw, lh, kernel);
    blurBudget.remaining -= lw * lh;
  } else {
    useBlur = false;
  }

  const gw = lw + 2;
  const gh = lh + 2;
  const field = new Float32Array(gw * gh);
  for (let gy = 1; gy <= lh; gy += 1) {
    const destRow = gy * gw;
    const sourceRow = (gy - 1) * lw;
    if (useBlur && blurred) {
      for (let gx = 1; gx <= lw; gx += 1) {
        field[destRow + gx] = blurred[sourceRow + gx - 1];
      }
    } else {
      for (let gx = 1; gx <= lw; gx += 1) {
        field[destRow + gx] = mask[sourceRow + gx - 1];
      }
    }
  }

  // Outer ring samples: zero around interior region boundaries; along the
  // canvas edge mirror the virtual continuation so contours end exactly on
  // the image border instead of drifting inside it.
  for (let gy = 0; gy < gh; gy += 1) {
    const fy = clamp(gy - 1, 0, lh - 1);
    const isTopRing = gy === 0;
    const isBottomRing = gy === lh + 1;
    for (let gx = 0; gx < gw; gx += 1) {
      if (gx > 0 && gx < lw + 1 && gy > 0 && gy < lh + 1) continue;
      const fx = clamp(gx - 1, 0, lw - 1);
      const value = useBlur && blurred ? blurred[fy * lw + fx] : mask[fy * lw + fx];
      const onCanvasEdge =
        (gx === 0 && x0 === 0) ||
        (gx === lw + 1 && x1 === width) ||
        (isTopRing && y0 === 0) ||
        (isBottomRing && y1 === height);
      if (!onCanvasEdge) {
        field[gy * gw + gx] = 0;
        continue;
      }
      field[gy * gw + gx] =
        value > MARCHING_LEVEL ? Math.max(0, 2 * MARCHING_LEVEL - value) : 0;
    }
  }

  return marchingSquaresLoops(field, gw, gh, MARCHING_LEVEL, x0, y0);
}

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

/**
 * Traces an image layer into closed vector paths positioned over the same
 * area as the original image. Runs entirely in the browser.
 */
export async function traceImageShape(
  shape: ImageShape,
  options: TraceOptions,
): Promise<TraceResult> {
  const settings = DETAIL_SETTINGS[options.detail] ?? DETAIL_SETTINGS.medium;
  const smoothing =
    SMOOTHING_SETTINGS[options.smoothing ?? "balanced"] ??
    SMOOTHING_SETTINGS.balanced;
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
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);

  let data: Uint8ClampedArray;
  try {
    data = context.getImageData(0, 0, width, height).data;
  } catch {
    throw new Error("Could not read this image's pixels to trace it.");
  }

  // Edge-preserving denoise before quantisation removes JPEG speckles while
  // keeping crisp colour boundaries.
  data = bilateralFilter(data, width, height, smoothing.bilateralSigma);

  // Classify transparent pixels and optional opaque background removal.
  let transparentCount = 0;
  for (let index = 0; index < pixelCount; index += 1) {
    if (data[index * 4 + 3] < 128) transparentCount += 1;
  }
  const hasTransparency = transparentCount > 0;
  let backgroundMask: Uint8Array | null = null;

  if (options.mode === "silhouette") {
    if (hasTransparency) {
      backgroundMask = new Uint8Array(pixelCount);
      for (let index = 0; index < pixelCount; index += 1) {
        if (data[index * 4 + 3] < 128) backgroundMask[index] = 1;
      }
    } else {
      backgroundMask = detectSolidBackground(data, width, height);
    }
  } else if (options.removeBackground && !hasTransparency) {
    backgroundMask = detectSolidBackground(data, width, height);
  }

  const foregroundCount = (() => {
    let count = 0;
    for (let index = 0; index < pixelCount; index += 1) {
      if (data[index * 4 + 3] < 128) continue;
      if (backgroundMask && backgroundMask[index] === 1) continue;
      count += 1;
    }
    return count;
  })();
  if (foregroundCount === 0) {
    if (options.mode === "silhouette" || options.removeBackground) {
      throw new Error(
        "No clear foreground was found. Try Color mode or adjust the image.",
      );
    }
    throw new Error("This image has no visible pixels to trace.");
  }

  let palette: string[];
  let indices: Int16Array;

  if (options.mode === "silhouette") {
    const keep = new Uint8Array(pixelCount);
    for (let index = 0; index < pixelCount; index += 1) {
      if (data[index * 4 + 3] < 128) continue;
      if (backgroundMask && backgroundMask[index] === 1) continue;
      keep[index] = 1;
    }
    const color = strongestColor(data, keep, pixelCount) ?? "#111827";
    palette = [color];
    indices = new Int16Array(pixelCount);
    for (let index = 0; index < pixelCount; index += 1) {
      indices[index] = keep[index] === 1 ? 0 : -1;
    }
  } else {
    // 5-bit RGB histogram (32768 bins) for fast, stable palette estimation.
    const BIN_COUNT = 32 * 32 * 32;
    const counts = new Int32Array(BIN_COUNT);
    const sumR = new Float64Array(BIN_COUNT);
    const sumG = new Float64Array(BIN_COUNT);
    const sumB = new Float64Array(BIN_COUNT);
    for (let index = 0; index < pixelCount; index += 1) {
      const offset = index * 4;
      if (data[offset + 3] < 128) continue;
      if (backgroundMask && backgroundMask[index] === 1) continue;
      const r = data[offset];
      const g = data[offset + 1];
      const b = data[offset + 2];
      const bin = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      counts[bin] += 1;
      sumR[bin] += r;
      sumG[bin] += g;
      sumB[bin] += b;
    }
    const weighted: WeightedColor[] = [];
    const binR = new Float32Array(BIN_COUNT);
    const binG = new Float32Array(BIN_COUNT);
    const binB = new Float32Array(BIN_COUNT);
    for (let bin = 0; bin < BIN_COUNT; bin += 1) {
      const count = counts[bin];
      if (count === 0) continue;
      const r = sumR[bin] / count;
      const g = sumG[bin] / count;
      const b = sumB[bin] / count;
      binR[bin] = r;
      binG[bin] = g;
      binB[bin] = b;
      weighted.push({ r, g, b, count });
    }

    const requested = clamp(
      Math.round(Number.isFinite(options.colors) ? options.colors : 4),
      2,
      MAX_PALETTE_COLORS,
    );
    const seeded = medianCut(weighted, requested);
    const refined = refinePalette(weighted, seeded);
    const paletteRgb = mergeSimilarPalette(weighted, refined);
    palette = paletteRgb.map(([r, g, b]) => rgbToHex(r, g, b));

    // Cache bin -> nearest palette index for fast pixel assignment.
    const binPalette = new Int16Array(BIN_COUNT).fill(-1);
    const assignBin = (bin: number): number => {
      const cached = binPalette[bin];
      if (cached >= 0) return cached;
      const r = binR[bin];
      const g = binG[bin];
      const b = binB[bin];
      let best = 0;
      let bestDistance = Infinity;
      for (let index = 0; index < paletteRgb.length; index += 1) {
        const [pr, pg, pb] = paletteRgb[index];
        const distance = redmeanDistanceSq(r, g, b, pr, pg, pb);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = index;
        }
      }
      binPalette[bin] = best;
      return best;
    };

    indices = new Int16Array(pixelCount);
    indices.fill(-1);
    for (let index = 0; index < pixelCount; index += 1) {
      const offset = index * 4;
      if (data[offset + 3] < 128) continue;
      if (backgroundMask && backgroundMask[index] === 1) continue;
      const r = data[offset];
      const g = data[offset + 1];
      const b = data[offset + 2];
      const bin = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      indices[index] = assignBin(bin);
    }
  }

  cleanIndexMap(indices, width, height, smoothing.majorityPasses);

  const minArea = Math.max(
    2,
    Math.round(pixelCount * settings.minAreaRatio),
  );
  let maps = absorbRegions(
    indices,
    width,
    height,
    (region) => region.area < minArea,
  );

  // Keep the region count inside the path cap before contour tracing. Absorb
  // the smallest regions into neighbours so no transparent gaps are left.
  for (let attempt = 0; attempt < 4 && maps.regions.length > MAX_TRACE_PATHS; attempt += 1) {
    const sortedAreas = maps.regions
      .map((region) => region.area)
      .sort((a, b) => b - a);
    const cutoff = sortedAreas[Math.min(MAX_TRACE_PATHS, sortedAreas.length - 1)];
    maps = absorbRegions(
      indices,
      width,
      height,
      (region) => region.area < cutoff,
      2,
    );
  }

  const regions = [...maps.regions].sort((a, b) => b.area - a.area);
  if (regions.length === 0) {
    throw new Error("This image has no visible pixels to trace.");
  }

  // Check whether transparent/removed-background pixels exist so hole loops
  // are only cut where something truly needs to show through.
  let hasBackgroundPixels = false;
  for (let index = 0; index < pixelCount; index += 1) {
    if (indices[index] < 0) {
      hasBackgroundPixels = true;
      break;
    }
  }

  const minDimension = Math.min(width, height);
  const smallImageFactor = clamp(minDimension / 200, 0.35, 1);
  const sigma = Math.max(0.35, smoothing.sigma * smallImageFactor);
  const kernel = gaussianKernel(sigma);
  const tolerance = Math.max(
    0.08,
    settings.tolerance * clamp(minDimension / 256, 0.35, 1),
  );
  const blurBudget = {
    remaining: Math.min(
      pixelCount * settings.blurWorkFactor,
      12_000_000,
    ),
  };

  const mapX = (value: number) =>
    round(shape.x + (value / width) * shape.width);
  const mapY = (value: number) =>
    round(shape.y + (value / height) * shape.height);
  const toWorldNodes = (nodes: PathNode[]): PathNode[] =>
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

  type PendingPath = TracePath & { boundsArea: number };
  const pending: PendingPath[] = [];
  let truncated = maps.regions.length > MAX_TRACE_PATHS;
  let totalNodes = 0;

  for (const region of regions) {
    const loops = extractRegionContours(
      maps.labels,
      width,
      height,
      region,
      kernel,
      blurBudget,
    );
    if (loops.length === 0) {
      truncated = true;
      continue;
    }

    const measured = loops
      .map((loop) => ({ loop, area: Math.abs(signedArea(loop)) }))
      .filter((item) => item.area >= MIN_LOOP_AREA)
      .sort((a, b) => b.area - a.area);
    if (measured.length === 0) {
      truncated = true;
      continue;
    }

    const primary = measured[0].loop;
    const holeLoops: Point[][] = [];
    for (let index = 1; index < measured.length; index += 1) {
      const loop = measured[index].loop;
      if (!hasBackgroundPixels) continue;
      if (loopContainsBackground(loop, indices, width, height)) {
        holeLoops.push(loop);
      }
    }

    const remainingBudget = Math.min(
      MAX_TRACE_NODES_PER_PATH,
      MAX_TOTAL_TRACE_NODES - totalNodes,
    );
    if (remainingBudget < 3) {
      truncated = true;
      continue;
    }

    let currentTolerance = tolerance;
    let outerNodes: PathNode[] | null = null;
    let holeNodes: PathNode[][] = [];
    let regionNodeCount = 0;
    let found = false;

    for (let attempt = 0; attempt < 9; attempt += 1) {
      const simplifiedPrimary = simplifyClosedLoop(primary, currentTolerance);
      if (simplifiedPrimary.length < 3) {
        currentTolerance *= 1.6;
        continue;
      }
      const primaryNodes = polygonToPathNodes(simplifiedPrimary);
      if (primaryNodes.length < 3) {
        currentTolerance *= 1.6;
        continue;
      }
      let count = primaryNodes.length;
      const candidateHoles: PathNode[][] = [];
      for (const holeLoop of holeLoops) {
        const simplifiedHole = simplifyClosedLoop(holeLoop, currentTolerance);
        if (simplifiedHole.length < 3) continue;
        const holePathNodes = polygonToPathNodes(simplifiedHole);
        if (holePathNodes.length < 3) continue;
        if (count + holePathNodes.length > remainingBudget) continue;
        candidateHoles.push(holePathNodes);
        count += holePathNodes.length;
      }
      if (count <= remainingBudget) {
        outerNodes = primaryNodes;
        holeNodes = candidateHoles;
        regionNodeCount = count;
        found = true;
        break;
      }
      currentTolerance *= 1.6;
    }

    if (!found || !outerNodes) {
      truncated = true;
      continue;
    }

    totalNodes += regionNodeCount;
    pending.push({
      color: palette[region.colorIndex] ?? "#111827",
      nodes: toWorldNodes(outerNodes),
      ...(holeNodes.length > 0
        ? { holes: holeNodes.map(toWorldNodes) }
        : {}),
      area: region.area,
      boundsArea: region.boundsArea,
    });
  }

  // Larger bounding boxes first so contained regions paint over outer shapes.
  pending.sort((a, b) => b.boundsArea - a.boundsArea || b.area - a.area);
  if (pending.length > MAX_TRACE_PATHS) {
    pending.length = MAX_TRACE_PATHS;
    truncated = true;
  }

  const paths: TracePath[] = pending.map(({ color, nodes, holes, area }) => ({
    color,
    nodes,
    ...(holes ? { holes } : {}),
    area,
  }));

  // Report only palette colours that actually ended up on a path.
  const usedColors = new Set(paths.map((path) => path.color));
  const usedPalette = palette.filter((color) => usedColors.has(color));
  palette = usedPalette.length > 0 ? usedPalette : palette;

  return { paths, palette, truncated, width, height };
}
