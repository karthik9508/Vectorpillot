import { create } from "zustand";

export type ContextMenuTarget =
  | { kind: "shape"; shapeId: string }
  | { kind: "canvas" };

export type ContextMenuState = {
  x: number;
  y: number;
  target: ContextMenuTarget;
} | null;

type ContextMenuStore = {
  menu: ContextMenuState;
  openContextMenu: (x: number, y: number, target: ContextMenuTarget) => void;
  closeContextMenu: () => void;
};

/** Fired by the context menu so the canvas can start inline text/code editing. */
export const EDIT_SHAPE_EVENT = "vectorpilot:edit-shape";

export const useContextMenuStore = create<ContextMenuStore>()((set) => ({
  menu: null,
  openContextMenu: (x, y, target) => set({ menu: { x, y, target } }),
  closeContextMenu: () => set({ menu: null }),
}));
