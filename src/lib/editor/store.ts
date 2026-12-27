import { create } from "zustand";
import {
  CANVAS_THEME_STORAGE_KEY,
  type CanvasTheme,
} from "./canvas-theme";
import {
  alignPatches,
  distributePatches,
  type AlignMode,
  type DistributeAxis,
  type ShapePatchEntry,
} from "./arrange";
import { normalizeSwatchHex } from "./color-palette";
import { DEFAULT_STROKE_WIDTH, newId } from "./factories";
import {
  clamp,
  geometryPatch,
  MAX_ZOOM,
  MIN_ZOOM,
  translateShape,
} from "./geometry";
import {
  isUnit,
  MAX_PAGE_SIZE,
  MIN_PAGE_SIZE,
  UNIT_STORAGE_KEY,
  type Unit,
} from "./page-presets";
import {
  DEFAULT_DRAW_FILL,
  DEFAULT_DRAW_STROKE,
  DEFAULT_DRAW_STROKE_WIDTH,
  DRAW_FILL_STORAGE_KEY,
  DRAW_STROKE_STORAGE_KEY,
  DRAW_STROKE_WIDTH_STORAGE_KEY,
} from "./paint";
import type {
  Artboard,
  DocumentSnapshot,
  Group,
  Page,
  Point,
  Shape,
  ShapePatch,
  Tool,
  Viewport,
} from "./types";

const HISTORY_LIMIT = 60;
const FIT_PADDING = 96;
const MAX_PAGES = 100;

type ViewportSize = {
  width: number;
  height: number;
};

export type SaveState = "idle" | "saving" | "saved" | "error";

type ShapeClipboard = {
  shapes: Shape[];
  groups: Group[];
};

export type StoredDocument = {
  id: string;
  name: string;
  artboard: Artboard;
  /** Optional so documents saved before groups existed still load. */
  groups?: Group[];
  shapes: Shape[];
  /** Optional so single-page documents still load. */
  pages?: Page[];
  updatedAt: string;
};

export type EditorState = {
  tool: Tool;
  shapes: Shape[];
  groups: Group[];
  selectedIds: string[];
  artboard: Artboard;
  /** Every page in the document, in order, including the active page. */
  pages: Page[];
  activePageId: string;
  viewport: Viewport;
  viewportSize: ViewportSize;
  viewportTouched: boolean;
  cursor: Point | null;
  snapping: boolean;
  canvasTheme: CanvasTheme;
  /** Display unit for sizes and coordinates; an editor preference only. */
  unit: Unit;
  /** Default fill/stroke used by drawing tools and inserted vector presets. */
  drawFill: string;
  drawStroke: string;
  drawStrokeWidth: number;
  past: DocumentSnapshot[];
  future: DocumentSnapshot[];
  /** Internal copy buffer for shapes (never saved into documents). */
  clipboard: ShapeClipboard | null;

  documentId: string | null;
  /** Stable id for an unsaved workspace, used to account distinct design exports. */
  draftId: string;
  documentName: string;
  revision: number;
  savedRevision: number;
  saveState: SaveState;
  lastSavedAt: string | null;

  setTool: (tool: Tool) => void;
  selectShape: (id: string | null, additive?: boolean) => void;
  selectShapes: (ids: string[], additive?: boolean) => void;
  addShape: (shape: Shape) => void;
  addShapes: (shapes: Shape[], groupName?: string) => void;
  /**
   * Applies generated bulk-template pages: the first entry replaces the active
   * page (keeping its id/name) and the rest are inserted right after it.
   */
  applyTemplatePages: (
    pages: Array<{
      artboard: Artboard;
      groups: Group[];
      shapes: Shape[];
    }>,
  ) => boolean;
  updateShape: (id: string, patch: ShapePatch) => void;
  updateShapes: (patches: ShapePatchEntry[]) => void;
  removeShape: (id: string) => void;
  deleteSelected: () => void;
  selectAll: () => void;
  copySelected: () => void;
  cutSelected: () => void;
  pasteClipboard: () => void;
  duplicateSelected: () => void;
  bringToFront: () => void;
  sendToBack: () => void;
  bringForward: () => void;
  sendBackward: () => void;
  toggleVisibility: (id: string) => void;
  toggleGroupVisibility: (groupId: string) => void;
  nudgeSelected: (dx: number, dy: number) => void;
  groupSelected: () => void;
  ungroupSelected: () => void;
  alignSelected: (mode: AlignMode) => void;
  distributeSelected: (axis: DistributeAxis) => void;
  setArtboardSize: (width: number, height: number) => void;
  setArtboardBackground: (background: string) => void;
  setActivePage: (id: string) => void;
  addPage: () => void;
  duplicatePage: (id?: string) => void;
  deletePage: (id?: string) => boolean;
  renamePage: (id: string, name: string) => void;
  movePage: (id: string, direction: -1 | 1) => void;
  toggleSnapping: () => void;
  setCanvasTheme: (theme: CanvasTheme) => void;
  setUnit: (unit: Unit) => void;
  setDrawFill: (fill: string) => void;
  setDrawStroke: (stroke: string, strokeWidth?: number) => void;

  checkpoint: () => void;
  /**
   * Runs several store mutations as one undo step. Callbacks may use the
   * regular checkpoints (delete, group, align, page setup); only the first
   * snapshot taken during the batch is kept.
   */
  runHistoryBatch: (mutate: () => void) => void;
  undo: () => void;
  redo: () => void;

  setDocumentName: (name: string) => void;
  beginSave: () => void;
  completeSave: (payload: {
    id: string;
    name: string;
    updatedAt: string;
    revision: number;
  }) => void;
  failSave: () => void;
  loadDocument: (document: StoredDocument) => void;
  loadImported: (document: {
    name: string;
    artboard: Artboard;
    groups?: Group[];
    shapes: Shape[];
    pages?: Page[];
  }) => void;
  newDocument: () => void;
  detachDocument: () => void;

  setViewportSize: (size: ViewportSize) => void;
  setViewport: (viewport: Viewport) => void;
  panBy: (dx: number, dy: number) => void;
  zoomAt: (factor: number, anchor: Point) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  fitView: (markTouched?: boolean) => void;
  actualSize: () => void;
  setCursor: (point: Point | null) => void;
};

const artboard: Artboard = {
  width: 1200,
  height: 800,
  background: "#ffffff",
};

function createBlankPage(
  name: string,
  pageArtboard: Artboard = artboard,
): Page {
  return {
    id: newId(),
    name,
    artboard: { ...pageArtboard },
    groups: [],
    shapes: [],
  };
}

const initialPage = createBlankPage("Page 1");

/** Drops group ids that no longer reference a known group. */
function withoutGroupId(shape: Shape): Shape {
  const next = { ...shape };
  delete next.groupId;
  return next;
}

function normalizeShapes(shapes: Shape[], groups: Group[]): Shape[] {
  if (groups.length === 0) {
    return shapes.some((shape) => shape.groupId)
      ? shapes.map((shape) =>
          shape.groupId ? withoutGroupId(shape) : shape,
        )
      : shapes;
  }

  const groupIds = new Set(groups.map((group) => group.id));
  let changed = false;
  const next = shapes.map((shape) => {
    if (!shape.groupId || groupIds.has(shape.groupId)) return shape;
    changed = true;
    return withoutGroupId(shape);
  });

  return changed ? next : shapes;
}

function pruneGroups(shapes: Shape[], groups: Group[]): Group[] {
  if (groups.length === 0) return groups;

  const used = new Set(
    shapes
      .map((shape) => shape.groupId)
      .filter((groupId): groupId is string => Boolean(groupId)),
  );
  const next = groups.filter((group) => used.has(group.id));
  return next.length === groups.length ? groups : next;
}

/** Finds the next available "Group N" label. */
function nextGroupName(groups: Group[]): string {
  let index = groups.length + 1;
  const names = new Set(groups.map((group) => group.name));

  while (names.has(`Group ${index}`)) index += 1;
  return `Group ${index}`;
}

/** Makes a caller-provided group label unique within the document. */
function uniqueGroupName(groups: Group[], base: string): string {
  const names = new Set(groups.map((group) => group.name));
  if (!names.has(base)) return base;

  let index = 2;
  while (names.has(`${base} ${index}`)) index += 1;
  return `${base} ${index}`;
}

function nextPageName(pages: Page[], base?: string): string {
  const names = new Set(pages.map((page) => page.name.toLowerCase()));
  if (base) {
    const trimmed = base.trim().slice(0, 72) || "Page";
    if (!names.has(trimmed.toLowerCase())) return trimmed;

    let index = 2;
    while (names.has(`${trimmed} ${index}`.toLowerCase())) index += 1;
    return `${trimmed} ${index}`;
  }

  let index = 1;
  while (names.has(`page ${index}`)) index += 1;
  return `Page ${index}`;
}

function normalizePage(page: Page, index: number): Page {
  const groups = page.groups ?? [];
  return {
    id: page.id || newId(),
    name: page.name?.trim() || `Page ${index + 1}`,
    artboard: page.artboard,
    groups,
    shapes: normalizeShapes(page.shapes ?? [], groups),
  };
}

function normalizePages(pages: Page[]): Page[] {
  return pages.map(normalizePage);
}

function pageSnapshot(
  state: Pick<
    EditorState,
    "shapes" | "groups" | "artboard" | "pages" | "activePageId"
  >,
): DocumentSnapshot {
  return {
    shapes: state.shapes,
    groups: state.groups,
    artboard: state.artboard,
    pages: state.pages,
    activePageId: state.activePageId,
  };
}

const PASTE_OFFSET = 24;

/** Makes a label unique among the taken lowercase names. */
function uniqueLabel(base: string, taken: Set<string>): string {
  const cleaned = base.trim().slice(0, 120) || "Layer";
  if (!taken.has(cleaned.toLowerCase())) {
    taken.add(cleaned.toLowerCase());
    return cleaned;
  }

  let index = 2;
  while (taken.has(`${cleaned} ${index}`.toLowerCase())) index += 1;
  const label = `${cleaned} ${index}`;
  taken.add(label.toLowerCase());
  return label;
}

/** Strips a trailing " copy" / " copy N" suffix before re-copying. */
function copyBaseName(name: string): string {
  return name.replace(/\s+copy(?: \d+)?$/i, "");
}

/**
 * Clones shapes (and any groups they belong to) with fresh ids, unique names
 * and a small diagonal offset. Used by copy/paste and duplicate.
 */
function cloneShapes(
  sourceShapes: Shape[],
  sourceGroups: Group[],
  existingShapes: Shape[],
  existingGroups: Group[],
): ShapeClipboard {
  const takenShapeNames = new Set(
    existingShapes.map((shape) => shape.name.toLowerCase()),
  );
  const takenGroupNames = new Set(
    existingGroups.map((group) => group.name.toLowerCase()),
  );
  const groupIdMap = new Map<string, string>();
  const groups: Group[] = [];

  for (const group of sourceGroups) {
    const id = newId();
    groupIdMap.set(group.id, id);
    groups.push({
      id,
      name: uniqueLabel(`${copyBaseName(group.name)} copy`, takenGroupNames),
    });
  }

  const shapes = sourceShapes.map((source) => {
    const clone = structuredClone(source);
    clone.id = newId();
    clone.name = uniqueLabel(`${copyBaseName(source.name)} copy`, takenShapeNames);

    if (clone.groupId) {
      const groupId = groupIdMap.get(clone.groupId);
      if (groupId) clone.groupId = groupId;
      else delete clone.groupId;
    }

    return translateShape(clone, PASTE_OFFSET, PASTE_OFFSET);
  });

  return { shapes, groups };
}

type ReorderMode = "front" | "back" | "forward" | "backward";

/** Returns the shapes array in a new z-order, or null when nothing moves. */
function reorderShapes(
  shapes: Shape[],
  selectedIds: string[],
  mode: ReorderMode,
): Shape[] | null {
  if (shapes.length === 0 || selectedIds.length === 0) return null;

  const selected = new Set(selectedIds);
  const isSelected = (shape: Shape) => selected.has(shape.id);
  let next: Shape[];

  if (mode === "front" || mode === "back") {
    const picked = shapes.filter(isSelected);
    if (picked.length === 0 || picked.length === shapes.length) return null;
    const rest = shapes.filter((shape) => !isSelected(shape));
    next = mode === "front" ? [...rest, ...picked] : [...picked, ...rest];
  } else {
    next = [...shapes];
    let moved = false;

    if (mode === "forward") {
      for (let index = next.length - 2; index >= 0; index -= 1) {
        if (isSelected(next[index]) && !isSelected(next[index + 1])) {
          [next[index], next[index + 1]] = [next[index + 1], next[index]];
          moved = true;
        }
      }
    } else {
      for (let index = 1; index < next.length; index += 1) {
        if (isSelected(next[index]) && !isSelected(next[index - 1])) {
          [next[index], next[index - 1]] = [next[index - 1], next[index]];
          moved = true;
        }
      }
    }

    if (!moved) return null;
  }

  if (
    next.length === shapes.length &&
    next.every((shape, index) => shape === shapes[index])
  ) {
    return null;
  }

  return next;
}

export const useEditorStore = create<EditorState>()((rawSet, get) => {
  /**
   * Keeps `pages` in sync whenever an action mutates the active page's shapes,
   * groups or artboard. Page-switching actions provide `pages` themselves.
   */
  const set = (
    partial:
      | Partial<EditorState>
      | ((state: EditorState) => Partial<EditorState>),
  ) => {
    rawSet((state) => {
      const patch = typeof partial === "function" ? partial(state) : partial;
      const switchingPage =
        patch.activePageId !== undefined &&
        patch.activePageId !== state.activePageId;

      if (switchingPage) return patch;

      if (
        patch.shapes !== undefined ||
        patch.groups !== undefined ||
        patch.artboard !== undefined
      ) {
        const shapes = patch.shapes ?? state.shapes;
        const groups = patch.groups ?? state.groups;
        const pageArtboard = patch.artboard ?? state.artboard;
        const pages = (patch.pages ?? state.pages).map((page) =>
          page.id === state.activePageId
            ? { ...page, shapes, groups, artboard: pageArtboard }
            : page,
        );

        return { ...patch, pages };
      }

      return patch;
    });
  };

  let batchDepth = 0;
  let batchSnapshotTaken = false;

  /**
   * Remembers the current document so it can be restored with undo.
   * Gestures call this once, right before the first mutation of the gesture.
   */
  const checkpoint = () => {
    if (batchDepth > 0 && batchSnapshotTaken) return;

    const state = get();
    const { pages, activePageId, past } = state;
    const last = past[past.length - 1];

    if (last?.pages === pages && last.activePageId === activePageId) {
      if (batchDepth > 0) batchSnapshotTaken = true;
      return;
    }

    set({
      past: [...past.slice(-(HISTORY_LIMIT - 1)), pageSnapshot(state)],
      future: [],
    });

    if (batchDepth > 0) batchSnapshotTaken = true;
  };

  const runHistoryBatch = (mutate: () => void) => {
    batchDepth += 1;
    try {
      mutate();
    } finally {
      batchDepth -= 1;
      if (batchDepth === 0) batchSnapshotTaken = false;
    }
  };

  /** Marks the document as edited without clobbering an in-flight save. */
  const touched = (state: EditorState) => ({
    revision: state.revision + 1,
    saveState:
      state.saveState === "saving" ? ("saving" as const) : ("idle" as const),
  });

  const reorderSelected = (mode: ReorderMode) => {
    const state = get();
    const shapes = reorderShapes(state.shapes, state.selectedIds, mode);
    if (!shapes) return;

    checkpoint();
    set((current) => ({ ...touched(current), shapes }));
  };

  return {
    tool: "select",
    shapes: [],
    groups: [],
    selectedIds: [],
    artboard: initialPage.artboard,
    pages: [initialPage],
    activePageId: initialPage.id,
    viewport: { zoom: 1, x: 0, y: 0 },
    viewportSize: { width: 0, height: 0 },
    viewportTouched: false,
    cursor: null,
    snapping: true,
    canvasTheme: "dark",
    unit: "px",
    drawFill: DEFAULT_DRAW_FILL,
    drawStroke: DEFAULT_DRAW_STROKE,
    drawStrokeWidth: DEFAULT_DRAW_STROKE_WIDTH,
    past: [],
    future: [],
    clipboard: null,
    documentId: null,
    draftId: newId(),
    documentName: "Untitled canvas",
    revision: 0,
    savedRevision: 0,
    saveState: "idle",
    lastSavedAt: null,

    setTool: (tool) => set({ tool }),

    selectShape: (id, additive = false) => {
      const { shapes, selectedIds } = get();
      if (!id) {
        set({ selectedIds: [] });
        return;
      }

      const shape = shapes.find((item) => item.id === id);
      if (!shape) return;

      // A grouped shape always selects its whole group.
      const memberIds = shape.groupId
        ? shapes
            .filter((item) => item.groupId === shape.groupId)
            .map((item) => item.id)
        : [shape.id];

      if (!additive) {
        set({ selectedIds: memberIds });
        return;
      }

      const allSelected = memberIds.every((memberId) =>
        selectedIds.includes(memberId),
      );
      const next = allSelected
        ? selectedIds.filter((memberId) => !memberIds.includes(memberId))
        : Array.from(new Set([...selectedIds, ...memberIds]));

      set({ selectedIds: next });
    },

    selectShapes: (ids, additive = false) => {
      const { shapes, selectedIds } = get();
      const wanted = new Set<string>();

      for (const id of ids) {
        const shape = shapes.find((item) => item.id === id);
        if (!shape) continue;

        if (shape.groupId) {
          for (const item of shapes) {
            if (item.groupId === shape.groupId) wanted.add(item.id);
          }
        } else {
          wanted.add(shape.id);
        }
      }

      set({
        selectedIds: additive
          ? Array.from(new Set([...selectedIds, ...wanted]))
          : Array.from(wanted),
      });
    },

    addShape: (shape) =>
      set((state) => ({
        ...touched(state),
        shapes: [...state.shapes, shape],
      })),

    addShapes: (newShapes, groupName) => {
      if (newShapes.length === 0) return;

      set((state) => {
        let shapesToAdd = newShapes;
        let groups = state.groups;

        if (groupName && newShapes.length > 1) {
          const group: Group = {
            id: newId(),
            name: uniqueGroupName(state.groups, groupName),
          };
          shapesToAdd = newShapes.map((shape) => ({
            ...shape,
            groupId: group.id,
          }));
          groups = [...state.groups, group];
        }

        return {
          ...touched(state),
          shapes: [...state.shapes, ...shapesToAdd],
          groups,
          selectedIds: shapesToAdd.map((shape) => shape.id),
        };
      });
    },

    applyTemplatePages: (generatedPages) => {
      if (generatedPages.length === 0) return false;

      const state = get();
      const activeIndex = state.pages.findIndex(
        (page) => page.id === state.activePageId,
      );
      if (activeIndex < 0) return false;
      const maxGenerated = MAX_PAGES - state.pages.length + 1;
      if (maxGenerated <= 0) return false;

      const incoming = generatedPages.slice(0, maxGenerated);
      if (incoming.length === 0) return false;
      state.checkpoint();

      const current = state.pages[activeIndex];
      const first = incoming[0];
      const firstPage: Page = {
        id: current.id,
        name: current.name,
        artboard: { ...first.artboard },
        groups: structuredClone(first.groups),
        shapes: structuredClone(first.shapes),
      };

      const pages = [...state.pages];
      pages[activeIndex] = firstPage;
      const created: Page[] = [];
      const taken = [...pages];

      for (const entry of incoming.slice(1)) {
        const page: Page = {
          id: newId(),
          name: nextPageName(taken),
          artboard: { ...entry.artboard },
          groups: structuredClone(entry.groups),
          shapes: structuredClone(entry.shapes),
        };
        created.push(page);
        taken.push(page);
      }

      pages.splice(activeIndex + 1, 0, ...created);
      set({
        ...touched(state),
        pages,
        activePageId: current.id,
        shapes: firstPage.shapes,
        groups: firstPage.groups,
        artboard: firstPage.artboard,
        selectedIds: [],
        cursor: null,
      });
      return true;
    },

    updateShape: (id, patch) =>
      set((state) => ({
        ...touched(state),
        shapes: state.shapes.map((shape) =>
          shape.id === id ? ({ ...shape, ...patch } as Shape) : shape,
        ),
      })),

    updateShapes: (patches) => {
      if (patches.length === 0) return;

      const byId = new Map(patches.map((entry) => [entry.id, entry.patch]));

      set((state) => ({
        ...touched(state),
        shapes: state.shapes.map((shape) => {
          const patch = byId.get(shape.id);
          return patch ? ({ ...shape, ...patch } as Shape) : shape;
        }),
      }));
    },

    removeShape: (id) =>
      set((state) => {
        const shapes = state.shapes.filter((shape) => shape.id !== id);

        return {
          ...touched(state),
          shapes,
          groups: pruneGroups(shapes, state.groups),
          selectedIds: state.selectedIds.filter((selectedId) => selectedId !== id),
        };
      }),

    deleteSelected: () => {
      const { selectedIds, shapes } = get();
      if (selectedIds.length === 0) return;
      if (!shapes.some((shape) => selectedIds.includes(shape.id))) return;

      checkpoint();

      const remaining = shapes.filter(
        (shape) => !selectedIds.includes(shape.id),
      );

      set((state) => ({
        ...touched(state),
        shapes: remaining,
        groups: pruneGroups(remaining, state.groups),
        selectedIds: [],
      }));
    },

    selectAll: () => {
      const { shapes } = get();
      if (shapes.length === 0) return;
      set({ selectedIds: shapes.map((shape) => shape.id) });
    },

    copySelected: () => {
      const { selectedIds, shapes, groups } = get();
      const selected = shapes.filter((shape) => selectedIds.includes(shape.id));
      if (selected.length === 0) return;

      const groupIds = new Set(
        selected
          .map((shape) => shape.groupId)
          .filter((groupId): groupId is string => Boolean(groupId)),
      );

      set({
        clipboard: {
          shapes: structuredClone(selected),
          groups: structuredClone(groups.filter((group) => groupIds.has(group.id))),
        },
      });
    },

    cutSelected: () => {
      const { selectedIds, shapes } = get();
      if (!shapes.some((shape) => selectedIds.includes(shape.id))) return;
      get().copySelected();
      get().deleteSelected();
    },

    pasteClipboard: () => {
      const state = get();
      const clipboard = state.clipboard;
      if (!clipboard || clipboard.shapes.length === 0) return;

      const cloned = cloneShapes(
        clipboard.shapes,
        clipboard.groups,
        state.shapes,
        state.groups,
      );
      if (cloned.shapes.length === 0) return;

      checkpoint();
      set((current) => ({
        ...touched(current),
        shapes: [...current.shapes, ...cloned.shapes],
        groups: [...current.groups, ...cloned.groups],
        selectedIds: cloned.shapes.map((shape) => shape.id),
        // Successive pastes cascade instead of stacking on one spot.
        clipboard: cloned,
      }));
    },

    duplicateSelected: () => {
      const state = get();
      const selected = state.shapes.filter((shape) =>
        state.selectedIds.includes(shape.id),
      );
      if (selected.length === 0) return;

      const groupIds = new Set(
        selected
          .map((shape) => shape.groupId)
          .filter((groupId): groupId is string => Boolean(groupId)),
      );
      const sourceGroups = state.groups.filter((group) =>
        groupIds.has(group.id),
      );
      const cloned = cloneShapes(
        selected,
        sourceGroups,
        state.shapes,
        state.groups,
      );
      if (cloned.shapes.length === 0) return;

      checkpoint();
      set((current) => ({
        ...touched(current),
        shapes: [...current.shapes, ...cloned.shapes],
        groups: [...current.groups, ...cloned.groups],
        selectedIds: cloned.shapes.map((shape) => shape.id),
      }));
    },

    bringToFront: () => reorderSelected("front"),
    sendToBack: () => reorderSelected("back"),
    bringForward: () => reorderSelected("forward"),
    sendBackward: () => reorderSelected("backward"),

    toggleVisibility: (id) => {
      const shape = get().shapes.find((item) => item.id === id);
      if (!shape) return;

      checkpoint();
      get().updateShape(id, { visible: !shape.visible });
    },

    toggleGroupVisibility: (groupId) => {
      const members = get().shapes.filter(
        (shape) => shape.groupId === groupId,
      );
      if (members.length === 0) return;

      checkpoint();
      const visible = !members.every((shape) => shape.visible);
      get().updateShapes(
        members.map((shape) => ({
          id: shape.id,
          patch: { visible },
        })),
      );
    },

    nudgeSelected: (dx, dy) => {
      const { selectedIds, shapes } = get();
      const selected = shapes.filter((shape) =>
        selectedIds.includes(shape.id),
      );
      if (selected.length === 0) return;

      checkpoint();
      get().updateShapes(
        selected.map((shape) => ({
          id: shape.id,
          patch: geometryPatch(translateShape(shape, dx, dy)),
        })),
      );
    },

    groupSelected: () => {
      const { selectedIds, shapes, groups } = get();
      const ids = selectedIds.filter((id) =>
        shapes.some((shape) => shape.id === id),
      );
      if (ids.length < 2) return;

      checkpoint();

      const group: Group = { id: newId(), name: nextGroupName(groups) };

      set((state) => {
        const nextShapes = state.shapes.map((shape) =>
          ids.includes(shape.id) ? { ...shape, groupId: group.id } : shape,
        );

        return {
          ...touched(state),
          groups: pruneGroups(nextShapes, [...state.groups, group]),
          shapes: nextShapes,
        };
      });
    },

    ungroupSelected: () => {
      const { selectedIds, shapes } = get();
      const selected = shapes.filter((shape) =>
        selectedIds.includes(shape.id),
      );
      const groupIds = new Set(
        selected
          .map((shape) => shape.groupId)
          .filter((groupId): groupId is string => Boolean(groupId)),
      );
      if (groupIds.size === 0) return;

      checkpoint();

      set((state) => ({
        ...touched(state),
        shapes: state.shapes.map((shape) =>
          shape.groupId && groupIds.has(shape.groupId)
            ? withoutGroupId(shape)
            : shape,
        ),
        groups: state.groups.filter((group) => !groupIds.has(group.id)),
      }));
    },

    alignSelected: (mode) => {
      const { selectedIds, shapes, artboard } = get();
      const selected = shapes.filter((shape) =>
        selectedIds.includes(shape.id),
      );
      if (selected.length === 0) return;

      const patches = alignPatches(selected, artboard, mode);
      if (patches.length === 0) return;

      checkpoint();
      get().updateShapes(patches);
    },

    distributeSelected: (axis) => {
      const { selectedIds, shapes } = get();
      const selected = shapes.filter((shape) =>
        selectedIds.includes(shape.id),
      );

      const patches = distributePatches(selected, axis);
      if (patches.length === 0) return;

      checkpoint();
      get().updateShapes(patches);
    },

    setArtboardSize: (width, height) => {
      const state = get();
      const nextWidth = clamp(
        Math.round(width),
        MIN_PAGE_SIZE,
        MAX_PAGE_SIZE,
      );
      const nextHeight = clamp(
        Math.round(height),
        MIN_PAGE_SIZE,
        MAX_PAGE_SIZE,
      );

      if (
        state.artboard.width === nextWidth &&
        state.artboard.height === nextHeight
      ) {
        return;
      }

      state.checkpoint();
      set((current) => ({
        ...touched(current),
        artboard: {
          ...current.artboard,
          width: nextWidth,
          height: nextHeight,
        },
      }));
      get().fitView(false);
    },

    setArtboardBackground: (background) => {
      const state = get();
      if (state.artboard.background === background) return;

      state.checkpoint();
      set((current) => ({
        ...touched(current),
        artboard: { ...current.artboard, background },
      }));
    },

    setActivePage: (id) => {
      const state = get();
      if (id === state.activePageId) return;
      const page = state.pages.find((item) => item.id === id);
      if (!page) return;

      set({
        activePageId: page.id,
        shapes: page.shapes,
        groups: page.groups,
        artboard: page.artboard,
        selectedIds: [],
        cursor: null,
        viewportTouched: false,
      });
      get().fitView(false);
    },

    addPage: () => {
      const state = get();
      if (state.pages.length >= MAX_PAGES) return;
      state.checkpoint();

      const page = createBlankPage(nextPageName(state.pages), state.artboard);
      const pages = [...state.pages];
      const index = pages.findIndex((item) => item.id === state.activePageId);
      pages.splice(index >= 0 ? index + 1 : pages.length, 0, page);

      set({
        ...touched(state),
        pages,
        activePageId: page.id,
        shapes: page.shapes,
        groups: page.groups,
        artboard: page.artboard,
        selectedIds: [],
        cursor: null,
        viewportTouched: false,
      });
      get().fitView(false);
    },

    duplicatePage: (id) => {
      const state = get();
      if (state.pages.length >= MAX_PAGES) return;
      const sourceId = id ?? state.activePageId;
      const source = state.pages.find((page) => page.id === sourceId);
      if (!source) return;

      state.checkpoint();

      const groupIdMap = new Map<string, string>();
      const groups = source.groups.map((group) => {
        const nextId = newId();
        groupIdMap.set(group.id, nextId);
        return { ...group, id: nextId };
      });
      const shapes = source.shapes.map((sourceShape) => {
        const clone = structuredClone(sourceShape);
        clone.id = newId();
        if (clone.groupId) {
          const mapped = groupIdMap.get(clone.groupId);
          if (mapped) clone.groupId = mapped;
          else delete clone.groupId;
        }
        return clone;
      });

      const page: Page = {
        id: newId(),
        name: nextPageName(state.pages, `${source.name} copy`),
        artboard: { ...source.artboard },
        groups,
        shapes,
      };
      const pages = [...state.pages];
      const index = pages.findIndex((item) => item.id === source.id);
      pages.splice(index >= 0 ? index + 1 : pages.length, 0, page);

      set({
        ...touched(state),
        pages,
        activePageId: page.id,
        shapes: page.shapes,
        groups: page.groups,
        artboard: page.artboard,
        selectedIds: [],
        cursor: null,
        viewportTouched: false,
      });
      get().fitView(false);
    },

    deletePage: (id) => {
      const state = get();
      if (state.pages.length <= 1) return false;

      const targetId = id ?? state.activePageId;
      const index = state.pages.findIndex((page) => page.id === targetId);
      if (index < 0) return false;

      state.checkpoint();
      const pages = state.pages.filter((page) => page.id !== targetId);

      if (targetId !== state.activePageId) {
        set({ ...touched(state), pages });
        return true;
      }

      const next = pages[Math.min(index, pages.length - 1)];
      set({
        ...touched(state),
        pages,
        activePageId: next.id,
        shapes: next.shapes,
        groups: next.groups,
        artboard: next.artboard,
        selectedIds: [],
        cursor: null,
        viewportTouched: false,
      });
      get().fitView(false);
      return true;
    },

    renamePage: (id, name) => {
      const nextName = name.slice(0, 80);
      const current = get().pages.find((page) => page.id === id);
      if (!current || current.name === nextName) return;
      set((state) => ({
        ...touched(state),
        pages: state.pages.map((page) =>
          page.id === id ? { ...page, name: nextName } : page,
        ),
      }));
    },

    movePage: (id, direction) => {
      const state = get();
      const index = state.pages.findIndex((page) => page.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= state.pages.length) return;

      state.checkpoint();
      const pages = [...state.pages];
      [pages[index], pages[target]] = [pages[target], pages[index]];
      set({ ...touched(state), pages });
    },

    toggleSnapping: () => set((state) => ({ snapping: !state.snapping })),

    setCanvasTheme: (canvasTheme) => {
      set({ canvasTheme });

      if (typeof window !== "undefined") {
        window.localStorage.setItem(CANVAS_THEME_STORAGE_KEY, canvasTheme);
      }
    },

    setUnit: (unit) => {
      if (!isUnit(unit)) return;
      set({ unit });

      if (typeof window !== "undefined") {
        window.localStorage.setItem(UNIT_STORAGE_KEY, unit);
      }
    },

    setDrawFill: (fill) => {
      const color = normalizeSwatchHex(fill);
      if (!color) return;

      set({ drawFill: color });
      if (typeof window !== "undefined") {
        window.localStorage.setItem(DRAW_FILL_STORAGE_KEY, color);
      }
    },

    setDrawStroke: (stroke, strokeWidth) => {
      const color = normalizeSwatchHex(stroke);
      if (!color) return;

      const nextWidth =
        strokeWidth !== undefined && Number.isFinite(strokeWidth)
          ? Math.max(0, strokeWidth)
          : Math.max(get().drawStrokeWidth, DEFAULT_STROKE_WIDTH);

      set({ drawStroke: color, drawStrokeWidth: nextWidth });
      if (typeof window !== "undefined") {
        window.localStorage.setItem(DRAW_STROKE_STORAGE_KEY, color);
        window.localStorage.setItem(
          DRAW_STROKE_WIDTH_STORAGE_KEY,
          String(nextWidth),
        );
      }
    },

    checkpoint,
    runHistoryBatch,

    undo: () => {
      const state = get();
      const { past, future, selectedIds } = state;
      const previous = past[past.length - 1];
      if (!previous) return;

      const activeId = previous.pages.some(
        (page) => page.id === state.activePageId,
      )
        ? state.activePageId
        : previous.pages.some((page) => page.id === previous.activePageId)
          ? previous.activePageId
          : previous.pages[0]?.id;
      const page =
        previous.pages.find((item) => item.id === activeId) ??
        previous.pages[0];
      if (!page) return;

      const nextSelectedIds = page.shapes
        .filter((shape) => selectedIds.includes(shape.id))
        .map((shape) => shape.id);

      set({
        ...touched(state),
        shapes: page.shapes,
        groups: page.groups,
        artboard: page.artboard,
        pages: previous.pages,
        activePageId: page.id,
        past: past.slice(0, -1),
        future: [pageSnapshot(state), ...future].slice(0, HISTORY_LIMIT),
        selectedIds: nextSelectedIds,
      });

      if (
        page.artboard.width !== state.artboard.width ||
        page.artboard.height !== state.artboard.height ||
        page.id !== state.activePageId
      ) {
        get().fitView(false);
      }
    },

    redo: () => {
      const state = get();
      const { past, future, selectedIds } = state;
      const next = future[0];
      if (!next) return;

      const activeId = next.pages.some(
        (page) => page.id === state.activePageId,
      )
        ? state.activePageId
        : next.pages.some((page) => page.id === next.activePageId)
          ? next.activePageId
          : next.pages[0]?.id;
      const page =
        next.pages.find((item) => item.id === activeId) ?? next.pages[0];
      if (!page) return;

      const nextSelectedIds = page.shapes
        .filter((shape) => selectedIds.includes(shape.id))
        .map((shape) => shape.id);

      set({
        ...touched(state),
        shapes: page.shapes,
        groups: page.groups,
        artboard: page.artboard,
        pages: next.pages,
        activePageId: page.id,
        past: [...past, pageSnapshot(state)].slice(-HISTORY_LIMIT),
        future: future.slice(1),
        selectedIds: nextSelectedIds,
      });

      if (
        page.artboard.width !== state.artboard.width ||
        page.artboard.height !== state.artboard.height ||
        page.id !== state.activePageId
      ) {
        get().fitView(false);
      }
    },

    setDocumentName: (documentName) =>
      set((state) => ({ ...touched(state), documentName })),

    beginSave: () => set({ saveState: "saving" }),

    completeSave: ({ id, name, updatedAt, revision }) =>
      set((state) => ({
        documentId: id,
        documentName: name,
        savedRevision: revision,
        saveState: state.revision === revision ? "saved" : "idle",
        lastSavedAt: updatedAt,
      })),

    failSave: () => set({ saveState: "error" }),

    loadDocument: (document) => {
      const rawPages =
        document.pages && document.pages.length > 0
          ? document.pages
          : [
              {
                id: newId(),
                name: "Page 1",
                artboard: document.artboard,
                groups: document.groups ?? [],
                shapes: document.shapes,
              },
            ];
      const pages = normalizePages(rawPages);
      const primary = pages[0];

      set({
        documentId: document.id,
        draftId: newId(),
        documentName: document.name,
        artboard: primary.artboard,
        groups: primary.groups,
        shapes: primary.shapes,
        pages,
        activePageId: primary.id,
        selectedIds: [],
        past: [],
        future: [],
        revision: 0,
        savedRevision: 0,
        saveState: "saved",
        lastSavedAt: document.updatedAt,
        viewportTouched: false,
      });
      get().fitView(false);
    },

    loadImported: (document) => {
      const rawPages =
        document.pages && document.pages.length > 0
          ? document.pages
          : [
              {
                id: newId(),
                name: "Page 1",
                artboard: document.artboard,
                groups: document.groups ?? [],
                shapes: document.shapes,
              },
            ];
      const pages = normalizePages(rawPages);
      const primary = pages[0];

      set({
        documentId: null,
        draftId: newId(),
        documentName: document.name,
        artboard: primary.artboard,
        groups: primary.groups,
        shapes: primary.shapes,
        pages,
        activePageId: primary.id,
        selectedIds: [],
        past: [],
        future: [],
        revision: 1,
        savedRevision: 0,
        saveState: "idle",
        lastSavedAt: null,
        viewportTouched: false,
      });
      get().fitView(false);
    },

    newDocument: () => {
      const page = createBlankPage("Page 1", artboard);
      set({
        documentId: null,
        draftId: newId(),
        documentName: "Untitled canvas",
        artboard: page.artboard,
        groups: page.groups,
        shapes: page.shapes,
        pages: [page],
        activePageId: page.id,
        selectedIds: [],
        past: [],
        future: [],
        revision: 0,
        savedRevision: 0,
        saveState: "idle",
        lastSavedAt: null,
        viewportTouched: false,
        tool: "select",
        cursor: null,
      });
      get().fitView(false);
    },

    detachDocument: () =>
      set((state) => ({
        documentId: null,
        draftId: newId(),
        revision: state.revision + 1,
        saveState: "idle",
      })),

    setViewportSize: (viewportSize) => set({ viewportSize }),

    setViewport: (viewport) => set({ viewport, viewportTouched: true }),

    panBy: (dx, dy) =>
      set((state) => ({
        viewport: {
          ...state.viewport,
          x: state.viewport.x + dx,
          y: state.viewport.y + dy,
        },
        viewportTouched: true,
      })),

    zoomAt: (factor, anchor) =>
      set((state) => {
        const zoom = clamp(
          state.viewport.zoom * factor,
          MIN_ZOOM,
          MAX_ZOOM,
        );
        const scale = zoom / state.viewport.zoom;

        return {
          viewport: {
            zoom,
            x: anchor.x - (anchor.x - state.viewport.x) * scale,
            y: anchor.y - (anchor.y - state.viewport.y) * scale,
          },
          viewportTouched: true,
        };
      }),

    zoomIn: () => {
      const { viewportSize } = get();
      get().zoomAt(1.25, {
        x: viewportSize.width / 2,
        y: viewportSize.height / 2,
      });
    },

    zoomOut: () => {
      const { viewportSize } = get();
      get().zoomAt(0.8, {
        x: viewportSize.width / 2,
        y: viewportSize.height / 2,
      });
    },

    fitView: (markTouched = true) => {
      const { artboard, viewportSize } = get();
      if (viewportSize.width === 0 || viewportSize.height === 0) return;

      const zoom = clamp(
        Math.min(
          (viewportSize.width - FIT_PADDING) / artboard.width,
          (viewportSize.height - FIT_PADDING) / artboard.height,
        ),
        MIN_ZOOM,
        2,
      );

      set({
        viewport: {
          zoom,
          x: (viewportSize.width - artboard.width * zoom) / 2,
          y: (viewportSize.height - artboard.height * zoom) / 2,
        },
        ...(markTouched ? { viewportTouched: true } : {}),
      });
    },

    actualSize: () => {
      const { artboard, viewportSize } = get();
      if (viewportSize.width === 0 || viewportSize.height === 0) return;

      set({
        viewport: {
          zoom: 1,
          x: (viewportSize.width - artboard.width) / 2,
          y: (viewportSize.height - artboard.height) / 2,
        },
        viewportTouched: true,
      });
    },

    setCursor: (cursor) => set({ cursor }),
  };
});
