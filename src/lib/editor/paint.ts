/**
 * Shared palette defaults for drawing tools and inserted vector presets.
 *
 * The chosen colours are editor preferences stored in localStorage; every shape
 * they create keeps ordinary hex colours in the document, so exports and saved
 * files stay compatible.
 */

import { DEFAULT_FILL, DEFAULT_STROKE_WIDTH } from "./factories";
import type { Shape, ShapePatch } from "./types";

export const DRAW_FILL_STORAGE_KEY = "vectorpilot:draw-fill";
export const DRAW_STROKE_STORAGE_KEY = "vectorpilot:draw-stroke";
export const DRAW_STROKE_WIDTH_STORAGE_KEY = "vectorpilot:draw-stroke-width";

export const DEFAULT_DRAW_FILL = DEFAULT_FILL;
export const DEFAULT_DRAW_STROKE = DEFAULT_FILL;
export const DEFAULT_DRAW_STROKE_WIDTH = 0;

export type PaletteTarget = "fill" | "stroke";

/** Whether a shape's fill colour is visible/meaningful. */
export function isFillableShape(shape: Shape): boolean {
  return shape.type !== "line" && shape.type !== "image";
}

/** Whether a shape supports a visible stroke colour. */
export function isStrokeableShape(shape: Shape): boolean {
  return (
    shape.type !== "text" &&
    shape.type !== "image" &&
    shape.type !== "barcode" &&
    shape.type !== "qr"
  );
}

/** Shapes in the current selection that a palette target can recolor. */
export function paletteTargets(
  shapes: Shape[],
  selectedIds: string[],
  target: PaletteTarget,
): Shape[] {
  const selected = new Set(selectedIds);
  return shapes.filter((shape) => {
    if (!selected.has(shape.id)) return false;
    return target === "fill"
      ? isFillableShape(shape)
      : isStrokeableShape(shape);
  });
}

/** Patch that applies a palette colour and makes a zero-width stroke visible. */
export function palettePatch(
  shape: Shape,
  target: PaletteTarget,
  color: string,
): ShapePatch {
  if (target === "fill") return { fill: color };

  return {
    stroke: color,
    ...(shape.strokeWidth === 0 ? { strokeWidth: DEFAULT_STROKE_WIDTH } : {}),
  };
}
