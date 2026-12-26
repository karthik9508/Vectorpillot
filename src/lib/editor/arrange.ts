/**
 * Alignment and distribution helpers.
 *
 * A single selected layer aligns to the artboard; multiple layers align to
 * their combined bounds. Distribution keeps the outermost layers fixed and
 * spaces the rest evenly by centre, which is the behaviour designers expect
 * from "distribute horizontally/vertically" controls.
 */

import {
  geometryPatch,
  shapeBounds,
  translateShape,
  unionBounds,
} from "./geometry";
import type { Artboard, Bounds, Shape, ShapePatch } from "./types";

export type AlignMode =
  | "left"
  | "hcenter"
  | "right"
  | "top"
  | "vcenter"
  | "bottom";

/**
 * CorelDRAW-style alignment shortcut keys. They apply to the current selection
 * (to the page for a single layer, or to the combined bounds for several).
 */
export const ALIGN_SHORTCUT_KEY_TO_MODE: Record<string, AlignMode> = {
  t: "top",
  b: "bottom",
  c: "hcenter",
  v: "vcenter",
};

/** Uppercase key labels shown in align-button tooltips and shortcut lists. */
export const ALIGN_SHORTCUT_LABELS: Partial<Record<AlignMode, string>> = {
  top: "T",
  bottom: "B",
  hcenter: "C",
  vcenter: "V",
};

export type DistributeAxis = "horizontal" | "vertical";

export type ShapePatchEntry = {
  id: string;
  patch: ShapePatch;
};

export function alignmentTarget(
  shapes: Shape[],
  artboard: Artboard,
): Bounds {
  if (shapes.length > 1) {
    return (
      unionBounds(shapes) ?? {
        x: 0,
        y: 0,
        width: artboard.width,
        height: artboard.height,
      }
    );
  }

  return { x: 0, y: 0, width: artboard.width, height: artboard.height };
}

/** Builds translation patches that line the shapes up with their target. */
export function alignPatches(
  shapes: Shape[],
  artboard: Artboard,
  mode: AlignMode,
): ShapePatchEntry[] {
  if (shapes.length === 0) return [];

  const target = alignmentTarget(shapes, artboard);
  const targetCenterX = target.x + target.width / 2;
  const targetCenterY = target.y + target.height / 2;

  return shapes.flatMap((shape) => {
    const bounds = shapeBounds(shape);
    const centerX = bounds.x + bounds.width / 2;
    const centerY = bounds.y + bounds.height / 2;

    let dx = 0;
    let dy = 0;

    if (mode === "left") dx = target.x - bounds.x;
    if (mode === "hcenter") dx = targetCenterX - centerX;
    if (mode === "right") dx = target.x + target.width - (bounds.x + bounds.width);
    if (mode === "top") dy = target.y - bounds.y;
    if (mode === "vcenter") dy = targetCenterY - centerY;
    if (mode === "bottom") {
      dy = target.y + target.height - (bounds.y + bounds.height);
    }

    if (Math.abs(dx) < 0.0001 && Math.abs(dy) < 0.0001) return [];

    return [
      {
        id: shape.id,
        patch: geometryPatch(translateShape(shape, dx, dy)),
      },
    ];
  });
}

/** Spaces three or more shapes evenly, keeping the outer shapes in place. */
export function distributePatches(
  shapes: Shape[],
  axis: DistributeAxis,
): ShapePatchEntry[] {
  if (shapes.length < 3) return [];

  const entries = shapes
    .map((shape) => ({ shape, bounds: shapeBounds(shape) }))
    .sort((a, b) => {
      const aCenter =
        axis === "horizontal"
          ? a.bounds.x + a.bounds.width / 2
          : a.bounds.y + a.bounds.height / 2;
      const bCenter =
        axis === "horizontal"
          ? b.bounds.x + b.bounds.width / 2
          : b.bounds.y + b.bounds.height / 2;
      return aCenter - bCenter;
    });

  const first = entries[0];
  const last = entries[entries.length - 1];
  const start =
    axis === "horizontal"
      ? first.bounds.x + first.bounds.width / 2
      : first.bounds.y + first.bounds.height / 2;
  const end =
    axis === "horizontal"
      ? last.bounds.x + last.bounds.width / 2
      : last.bounds.y + last.bounds.height / 2;
  const step = (end - start) / (entries.length - 1);

  return entries.flatMap((entry, index) => {
    if (index === 0 || index === entries.length - 1) return [];

    const current =
      axis === "horizontal"
        ? entry.bounds.x + entry.bounds.width / 2
        : entry.bounds.y + entry.bounds.height / 2;
    const delta = start + step * index - current;
    if (Math.abs(delta) < 0.0001) return [];

    const translated =
      axis === "horizontal"
        ? translateShape(entry.shape, delta, 0)
        : translateShape(entry.shape, 0, delta);

    return [{ id: entry.shape.id, patch: geometryPatch(translated) }];
  });
}
