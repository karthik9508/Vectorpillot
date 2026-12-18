/**
 * Snapping helpers for move and resize gestures.
 *
 * Targets are the artboard edges/centre plus every visible layer's edges and
 * centre. The selected layers are excluded so a shape never snaps to itself.
 * Guides reported here are drawn by the canvas for the duration of a gesture.
 */

import { shapeBounds } from "./geometry";
import type { Artboard, Bounds, Handle, Shape } from "./types";

export type SnapGuides = {
  x: number[];
  y: number[];
};

export type SnapTargets = {
  x: number[];
  y: number[];
};

const EPSILON = 0.01;

export const EMPTY_GUIDES: SnapGuides = { x: [], y: [] };

/** Gathers artboard and layer alignment positions for a gesture. */
export function collectSnapTargets(
  artboard: Artboard,
  shapes: Shape[],
  excludeIds: Set<string>,
): SnapTargets {
  const x = [0, artboard.width / 2, artboard.width];
  const y = [0, artboard.height / 2, artboard.height];

  for (const shape of shapes) {
    if (!shape.visible || excludeIds.has(shape.id)) continue;

    const bounds = shapeBounds(shape);
    x.push(bounds.x, bounds.x + bounds.width / 2, bounds.x + bounds.width);
    y.push(bounds.y, bounds.y + bounds.height / 2, bounds.y + bounds.height);
  }

  return { x, y };
}

type AxisSnap = {
  delta: number;
  target: number;
  distance: number;
};

/**
 * Finds the smallest delta that makes one of the moving edges/centres land on
 * a target within the threshold.
 */
function nearestDelta(
  values: number[],
  delta: number,
  targets: number[],
  threshold: number,
): AxisSnap | null {
  let best: AxisSnap | null = null;

  for (const value of values) {
    const moving = value + delta;

    for (const target of targets) {
      const distance = Math.abs(target - moving);
      if (distance > threshold) continue;
      if (best && distance >= best.distance) continue;

      best = { delta: target - moving, target, distance };
    }
  }

  return best;
}

/** Targets that a moving edge/centre currently sits on, for guide drawing. */
function alignedTargets(
  values: number[],
  delta: number,
  targets: number[],
): number[] {
  const result: number[] = [];

  for (const value of values) {
    const moving = value + delta;

    for (const target of targets) {
      if (Math.abs(target - moving) > EPSILON) continue;
      if (!result.includes(target)) result.push(target);
    }
  }

  return result;
}

export function snapMove(
  bounds: Bounds,
  dx: number,
  dy: number,
  targets: SnapTargets,
  threshold: number,
): { dx: number; dy: number; guides: SnapGuides } {
  const xs = [bounds.x, bounds.x + bounds.width / 2, bounds.x + bounds.width];
  const ys = [bounds.y, bounds.y + bounds.height / 2, bounds.y + bounds.height];

  const snapX = nearestDelta(xs, dx, targets.x, threshold);
  const snapY = nearestDelta(ys, dy, targets.y, threshold);

  const nextDx = snapX ? dx + snapX.delta : dx;
  const nextDy = snapY ? dy + snapY.delta : dy;

  return {
    dx: nextDx,
    dy: nextDy,
    guides: {
      x: alignedTargets(xs, nextDx, targets.x),
      y: alignedTargets(ys, nextDy, targets.y),
    },
  };
}

function nearestEdge(
  value: number,
  targets: number[],
  threshold: number,
): number | null {
  let best: number | null = null;
  let bestDistance = threshold;

  for (const target of targets) {
    const distance = Math.abs(target - value);
    if (distance > bestDistance) continue;
    best = target;
    bestDistance = distance;
  }

  return best;
}

/** Snaps the edges being dragged by a resize handle. */
export function snapResize(
  bounds: Bounds,
  handle: Handle,
  targets: SnapTargets,
  threshold: number,
): { bounds: Bounds; guides: SnapGuides } {
  let left = bounds.x;
  let top = bounds.y;
  let right = bounds.x + bounds.width;
  let bottom = bounds.y + bounds.height;
  const guides: SnapGuides = { x: [], y: [] };

  if (handle.includes("w")) {
    const target = nearestEdge(left, targets.x, threshold);
    if (target !== null) {
      left = target;
      guides.x.push(target);
    }
  }

  if (handle.includes("e")) {
    const target = nearestEdge(right, targets.x, threshold);
    if (target !== null) {
      right = target;
      guides.x.push(target);
    }
  }

  if (handle.includes("n")) {
    const target = nearestEdge(top, targets.y, threshold);
    if (target !== null) {
      top = target;
      guides.y.push(target);
    }
  }

  if (handle.includes("s")) {
    const target = nearestEdge(bottom, targets.y, threshold);
    if (target !== null) {
      bottom = target;
      guides.y.push(target);
    }
  }

  return {
    bounds: {
      x: Math.min(left, right),
      y: Math.min(top, bottom),
      width: Math.max(Math.abs(right - left), 1),
      height: Math.max(Math.abs(bottom - top), 1),
    },
    guides,
  };
}
