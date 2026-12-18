/**
 * Workspace colour themes for the canvas behind the artboard.
 *
 * These are editor preferences only: they never touch the document, exports or
 * `.vectorpilot` files. The artboard itself keeps its own background colour.
 */

export type CanvasTheme = "dark" | "grey" | "light";

export type CanvasThemeOption = {
  id: CanvasTheme;
  label: string;
  description: string;
  /** Workspace colour behind the artboard. */
  background: string;
  /** Colour of the dot grid. */
  dot: string;
  /** Thin outline around the artboard. */
  border: string;
  /** Drop-shadow opacity under the artboard. */
  shadow: number;
};

export const CANVAS_THEMES: CanvasThemeOption[] = [
  {
    id: "dark",
    label: "Dark",
    description: "Charcoal workspace",
    background: "#0e1014",
    dot: "rgba(148, 163, 184, 0.28)",
    border: "rgba(255, 255, 255, 0.06)",
    shadow: 0.45,
  },
  {
    id: "grey",
    label: "Grey",
    description: "Neutral mid-tone",
    background: "#2b2f39",
    dot: "rgba(203, 213, 225, 0.24)",
    border: "rgba(255, 255, 255, 0.08)",
    shadow: 0.35,
  },
  {
    id: "light",
    label: "Light",
    description: "Soft paper grey",
    background: "#e8eaee",
    dot: "rgba(71, 85, 105, 0.3)",
    border: "rgba(15, 23, 42, 0.14)",
    shadow: 0.22,
  },
];

export const CANVAS_THEME_STORAGE_KEY = "vectorpilot:canvas-theme";

export function canvasThemeOption(theme: CanvasTheme): CanvasThemeOption {
  return (
    CANVAS_THEMES.find((option) => option.id === theme) ?? CANVAS_THEMES[0]
  );
}

export function isCanvasTheme(value: unknown): value is CanvasTheme {
  return CANVAS_THEMES.some((option) => option.id === value);
}
