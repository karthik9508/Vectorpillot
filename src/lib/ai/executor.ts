/**
 * Deterministic client-side executor for AI agent plans.
 *
 * Only the constrained actions defined in `types.ts` can run here. Every task
 * is executed against the normal editor store inside one history batch, so a
 * whole agent plan can be undone with a single Ctrl/Cmd+Z.
 */

import { distributePatches } from "@/lib/editor/arrange";
import { encodeBarcode, validateQrContent } from "@/lib/editor/codes";
import {
  createBarcodeShape,
  createImageShape,
  createQrShape,
  createShape,
  createTextShape,
  newId,
  nextShapeName,
} from "@/lib/editor/factories";
import {
  geometryPatch,
  shapeBounds,
  translateShape,
} from "@/lib/editor/geometry";
import { useEditorStore } from "@/lib/editor/store";
import type {
  Bounds,
  ImageShape,
  Shape,
  ShapePatch,
  ShapeType,
} from "@/lib/editor/types";
import type {
  AgentAction,
  AgentApplyOutcome,
  AgentPlan,
  AgentTarget,
  AgentTask,
  AgentTaskResult,
} from "./types";

class TaskError extends Error {}

const PATCH_KEYS_BY_TYPE: Record<ShapeType, string[]> = {
  rect: ["name", "fill", "stroke", "strokeWidth", "opacity", "visible", "radius", "x", "y", "width", "height"],
  ellipse: ["name", "fill", "stroke", "strokeWidth", "opacity", "visible", "x", "y", "width", "height"],
  line: ["name", "fill", "stroke", "strokeWidth", "opacity", "visible"],
  path: ["name", "fill", "stroke", "strokeWidth", "opacity", "visible"],
  image: ["name", "fill", "stroke", "strokeWidth", "opacity", "visible", "x", "y", "width", "height"],
  text: ["name", "fill", "stroke", "strokeWidth", "opacity", "visible", "x", "y", "width", "text", "fontSize", "fontFamily", "fontWeight", "fontStyle", "align", "lineHeight"],
  barcode: ["name", "fill", "stroke", "strokeWidth", "opacity", "visible", "x", "y", "width", "height", "data", "format", "showText", "fontSize", "background", "quietZone"],
  qr: ["name", "fill", "stroke", "strokeWidth", "opacity", "visible", "x", "y", "width", "height", "data", "errorCorrection", "moduleShape", "background", "quietZone"],
};

function expandGroups(shapes: Shape[], ids: string[]): string[] {
  const wanted = new Set(ids);
  const groupIds = new Set<string>();
  for (const shape of shapes) {
    if (wanted.has(shape.id) && shape.groupId) groupIds.add(shape.groupId);
  }
  if (groupIds.size > 0) {
    for (const shape of shapes) {
      if (shape.groupId && groupIds.has(shape.groupId)) wanted.add(shape.id);
    }
  }
  return Array.from(wanted).filter((id) =>
    shapes.some((shape) => shape.id === id),
  );
}

function resolveByName(
  shapes: Shape[],
  groups: { id: string; name: string }[],
  needle: string,
): string[] {
  const lower = needle.toLowerCase();
  const exact = shapes.filter((shape) => shape.name.toLowerCase() === lower);
  if (exact.length > 0) {
    return expandGroups(shapes, exact.map((shape) => shape.id));
  }
  const matchingGroups = new Set(
    groups
      .filter((group) => group.name.toLowerCase() === lower)
      .map((group) => group.id),
  );
  const byGroup = shapes.filter(
    (shape) => shape.groupId && matchingGroups.has(shape.groupId),
  );
  if (byGroup.length > 0) {
    return byGroup.map((shape) => shape.id);
  }
  const partial = shapes.filter((shape) =>
    shape.name.toLowerCase().includes(lower),
  );
  if (partial.length > 0) {
    return expandGroups(shapes, partial.map((shape) => shape.id));
  }
  const partialGroups = new Set(
    groups
      .filter((group) => group.name.toLowerCase().includes(lower))
      .map((group) => group.id),
  );
  return shapes
    .filter((shape) => shape.groupId && partialGroups.has(shape.groupId))
    .map((shape) => shape.id);
}

function resolveTargets(
  target: AgentTarget | undefined,
  createdIds: string[],
  lastCreatedId: string | null,
): string[] {
  const state = useEditorStore.getState();
  const shapes = state.shapes;
  if (shapes.length === 0) return [];
  if (!target) return expandGroups(shapes, state.selectedIds);

  switch (target.kind) {
    case "selection":
      return expandGroups(shapes, state.selectedIds);
    case "created":
      return expandGroups(
        shapes,
        createdIds.filter((id) => shapes.some((shape) => shape.id === id)),
      );
    case "last": {
      if (lastCreatedId && shapes.some((shape) => shape.id === lastCreatedId)) {
        return expandGroups(shapes, [lastCreatedId]);
      }
      if (state.selectedIds.length === 1) {
        return expandGroups(shapes, state.selectedIds);
      }
      const last = shapes[shapes.length - 1];
      return last ? expandGroups(shapes, [last.id]) : [];
    }
    case "all":
      return shapes.map((shape) => shape.id);
    case "type":
      return expandGroups(
        shapes,
        shapes.filter((shape) => shape.type === target.value).map((shape) => shape.id),
      );
    case "name":
      return resolveByName(shapes, state.groups, target.value);
    case "names": {
      const ids = new Set<string>();
      for (const value of target.values) {
        for (const id of resolveByName(shapes, state.groups, value)) {
          ids.add(id);
        }
      }
      return expandGroups(shapes, Array.from(ids));
    }
  }
}

function uniqueName(base: string, taken: Set<string>): string {
  const cleaned = base.trim().slice(0, 110) || "Layer";
  if (!taken.has(cleaned.toLowerCase())) {
    taken.add(cleaned.toLowerCase());
    return cleaned;
  }
  let index = 2;
  while (taken.has(`${cleaned} ${index}`.toLowerCase())) index += 1;
  const name = `${cleaned} ${index}`;
  taken.add(name.toLowerCase());
  return name;
}

function ensureCheckpoint() {
  useEditorStore.getState().checkpoint();
}

function applyCreate(action: AgentAction, createdIds: string[], setLast: (id: string) => void) {
  const store = useEditorStore.getState();
  const artboard = store.artboard;
  const shapes = store.shapes;

  if (action.type === "create-rect" || action.type === "create-ellipse") {
    const width = action.width ?? (action.type === "create-rect" ? 240 : 200);
    const height = action.height ?? (action.type === "create-rect" ? 160 : 200);
    const x = action.x ?? (artboard.width - width) / 2;
    const y = action.y ?? (artboard.height - height) / 2;
    const tool = action.type === "create-rect" ? "rect" : "ellipse";
    const name =
      action.name ?? nextShapeName(shapes, tool === "rect" ? "rect" : "ellipse");
    const base = createShape(
      tool,
      { x, y },
      { x: x + width, y: y + height },
      name,
      newId(),
    );
    const shape =
      action.type === "create-rect"
        ? ({
            ...base,
            type: "rect",
            x,
            y,
            width,
            height,
            radius: action.radius ?? 16,
            fill: action.fill ?? base.fill,
            opacity: action.opacity ?? 1,
          } as Shape)
        : ({
            ...base,
            type: "ellipse",
            x,
            y,
            width,
            height,
            fill: action.fill ?? base.fill,
            opacity: action.opacity ?? 1,
          } as Shape);
    ensureCheckpoint();
    store.addShape(shape);
    store.selectShape(shape.id);
    createdIds.push(shape.id);
    setLast(shape.id);
    return "Layer added.";
  }

  if (action.type === "create-line") {
    const x1 = action.x1 ?? artboard.width / 2 - 180;
    const y1 = action.y1 ?? artboard.height / 2;
    const x2 = action.x2 ?? x1 + 360;
    const y2 = action.y2 ?? y1;
    const shape: Shape = {
      id: newId(),
      type: "line",
      name: action.name ?? nextShapeName(shapes, "line"),
      x1,
      y1,
      x2,
      y2,
      fill: "transparent",
      stroke: action.stroke ?? "#ff6b57",
      strokeWidth: action.strokeWidth ?? 4,
      opacity: 1,
      visible: true,
    };
    ensureCheckpoint();
    store.addShape(shape);
    store.selectShape(shape.id);
    createdIds.push(shape.id);
    setLast(shape.id);
    return "Line added.";
  }

  if (action.type === "create-text") {
    const width = action.width ?? 520;
    const fontSize = action.fontSize ?? 48;
    const x = action.x ?? (artboard.width - width) / 2;
    const y = action.y ?? (artboard.height - fontSize * 1.25) / 2;
    const base = createTextShape(
      { x, y },
      action.name ?? nextShapeName(shapes, "text"),
      // AI text plans position and align against an explicit wrap width, so
      // keep them as paragraph frames.
      { width, text: action.text, mode: "paragraph" },
    );
    const shape: Shape = {
      ...base,
      fontSize,
      fontFamily: action.fontFamily ?? base.fontFamily,
      fontWeight: action.fontWeight ?? 400,
      fontStyle: action.fontStyle ?? "normal",
      align: action.align ?? "left",
      lineHeight: action.lineHeight ?? 1.25,
      fill: action.fill ?? "#1f2430",
      opacity: action.opacity ?? 1,
    };
    ensureCheckpoint();
    store.addShape(shape);
    store.selectShape(shape.id);
    createdIds.push(shape.id);
    setLast(shape.id);
    return "Text layer added.";
  }

  if (action.type === "create-qr") {
    const level = action.errorCorrection ?? "M";
    const qrError = validateQrContent(action.data, level);
    if (qrError) throw new TaskError(qrError);
    const size = action.size ?? 184;
    const x = action.x ?? (artboard.width - size) / 2;
    const y = action.y ?? (artboard.height - size) / 2;
    const shape = createQrShape(
      { x, y, width: size, height: size },
      action.name ?? nextShapeName(shapes, "qr"),
      {
        data: action.data,
        fill: action.fill ?? "#111827",
        background: action.background ?? "#ffffff",
        quietZone: action.quietZone ?? 4,
        errorCorrection: action.errorCorrection ?? "M",
        moduleShape: action.moduleShape ?? "square",
      },
    );
    ensureCheckpoint();
    store.addShape(shape);
    store.selectShape(shape.id);
    createdIds.push(shape.id);
    setLast(shape.id);
    return "QR code added.";
  }

  if (action.type === "create-barcode") {
    const format = action.format ?? "code128";
    const encoded = encodeBarcode(action.data, format);
    if (!encoded.ok) throw new TaskError(encoded.error);
    const width = action.width ?? 280;
    const height = action.height ?? 112;
    const x = action.x ?? (artboard.width - width) / 2;
    const y = action.y ?? (artboard.height - height) / 2;
    const shape = createBarcodeShape(
      { x, y, width, height },
      action.name ?? nextShapeName(shapes, "barcode"),
      {
        data: action.data,
        format,
        showText: action.showText ?? true,
        fontSize: action.fontSize,
        fill: action.fill ?? "#111827",
        background: action.background ?? "#ffffff",
        quietZone: action.quietZone ?? 10,
      },
    );
    ensureCheckpoint();
    store.addShape(shape);
    store.selectShape(shape.id);
    createdIds.push(shape.id);
    setLast(shape.id);
    return "Barcode added.";
  }

  if (action.type === "create-image") {
    if (!action.src) {
      throw new TaskError("No generated image is attached to this task.");
    }
    const base = createImageShape(
      { src: action.src, width: 1024, height: 1024 },
      artboard,
      action.name ?? nextShapeName(shapes, "image"),
    );
    const width = action.width ?? base.width;
    const height =
      action.height ??
      (action.width !== undefined
        ? (width * base.naturalHeight) / base.naturalWidth
        : base.height);
    const x = action.x ?? (artboard.width - width) / 2;
    const y = action.y ?? (artboard.height - height) / 2;
    const shape: ImageShape = {
      ...base,
      x,
      y,
      width,
      height,
      opacity: action.opacity ?? 1,
    };
    ensureCheckpoint();
    store.addShape(shape);
    store.selectShape(shape.id);
    createdIds.push(shape.id);
    setLast(shape.id);
    return "AI image layer added.";
  }

  throw new TaskError("Unsupported create action.");
}

function filterPatch(shape: Shape, patch: ShapePatch): ShapePatch {
  const allowed = new Set(PATCH_KEYS_BY_TYPE[shape.type]);
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined && allowed.has(key)) result[key] = value;
  }
  return result as ShapePatch;
}

function alignToBounds(shape: Shape, target: Bounds, mode: string): ShapePatch | null {
  const bounds = shapeBounds(shape);
  const targetCenterX = target.x + target.width / 2;
  const targetCenterY = target.y + target.height / 2;
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;
  let dx = 0;
  let dy = 0;
  if (mode === "left") dx = target.x - bounds.x;
  if (mode === "hcenter") dx = targetCenterX - centerX;
  if (mode === "right") dx = target.x + target.width - (bounds.x + bounds.width);
  if (mode === "top") dy = target.y - bounds.y;
  if (mode === "vcenter") dy = targetCenterY - centerY;
  if (mode === "bottom") dy = target.y + target.height - (bounds.y + bounds.height);
  if (Math.abs(dx) < 0.0001 && Math.abs(dy) < 0.0001) return null;
  return geometryPatch(translateShape(shape, dx, dy));
}

function runAction(
  action: AgentAction,
  createdIds: string[],
  lastCreatedId: string | null,
  setLast: (id: string | null) => void,
): string {
  if (action.type.startsWith("create-")) {
    return applyCreate(action, createdIds, (id) => setLast(id));
  }

  if (action.type === "update-target") {
    const ids = resolveTargets(action.target, createdIds, lastCreatedId);
    if (ids.length === 0) throw new TaskError("No matching layers were found.");
    const current = useEditorStore.getState();
    const wanted = new Set(ids);
    const entries: { id: string; patch: ShapePatch }[] = [];

    // Validate content changes before touching the document.
    for (const shape of current.shapes) {
      if (!wanted.has(shape.id)) continue;
      if (shape.type === "barcode" && (action.patch.data !== undefined || action.patch.format !== undefined)) {
        const data = action.patch.data ?? shape.data;
        const format = action.patch.format ?? shape.format;
        const encoded = encodeBarcode(data, format);
        if (!encoded.ok) throw new TaskError(encoded.error);
      }
      if (shape.type === "qr" && action.patch.data !== undefined) {
        const qrError = validateQrContent(
          action.patch.data,
          action.patch.errorCorrection ?? shape.errorCorrection,
        );
        if (qrError) throw new TaskError(qrError);
      }
    }

    for (const shape of current.shapes) {
      if (!wanted.has(shape.id)) continue;
      const patch = filterPatch(shape, action.patch);
      if (Object.keys(patch).length > 0) entries.push({ id: shape.id, patch });
    }
    if (entries.length === 0) {
      throw new TaskError("These layers do not support those properties.");
    }
    ensureCheckpoint();
    current.updateShapes(entries);
    current.selectShapes(ids);
    return `Updated ${entries.length} ${entries.length === 1 ? "layer" : "layers"}.`;
  }

  if (action.type === "move-target") {
    const ids = resolveTargets(action.target, createdIds, lastCreatedId);
    if (ids.length === 0) throw new TaskError("No matching layers were found.");
    const current = useEditorStore.getState();
    const wanted = new Set(ids);
    const targets = current.shapes.filter((shape) => wanted.has(shape.id));
    let dx = action.dx ?? 0;
    let dy = action.dy ?? 0;
    if (action.x !== undefined || action.y !== undefined) {
      const left = Math.min(...targets.map((shape) => shapeBounds(shape).x));
      const top = Math.min(...targets.map((shape) => shapeBounds(shape).y));
      if (action.x !== undefined) dx = action.x - left;
      if (action.y !== undefined) dy = action.y - top;
    }
    const entries = targets
      .map((shape) => ({
        id: shape.id,
        patch: geometryPatch(translateShape(shape, dx, dy)),
      }))
      .filter((entry) => Object.keys(entry.patch).length > 0);
    if (entries.length > 0) {
      ensureCheckpoint();
      current.updateShapes(entries);
    }
    current.selectShapes(ids);
    return `Moved ${targets.length} ${targets.length === 1 ? "layer" : "layers"}.`;
  }

  if (action.type === "delete-target") {
    const ids = resolveTargets(action.target, createdIds, lastCreatedId);
    if (ids.length === 0) throw new TaskError("No matching layers were found.");
    const current = useEditorStore.getState();
    current.selectShapes(ids);
    current.deleteSelected();
    return `Deleted ${ids.length} ${ids.length === 1 ? "layer" : "layers"}.`;
  }

  if (action.type === "duplicate-target") {
    const ids = resolveTargets(action.target, createdIds, lastCreatedId);
    if (ids.length === 0) throw new TaskError("No matching layers were found.");
    const current = useEditorStore.getState();
    const wanted = new Set(ids);
    const sources = current.shapes.filter((shape) => wanted.has(shape.id));
    const count = Math.min(20, Math.max(1, action.count ?? 1));
    const dx = action.dx ?? 24;
    const dy = action.dy ?? 24;
    const taken = new Set(current.shapes.map((shape) => shape.name.toLowerCase()));
    const clones: Shape[] = [];
    const grouped = sources.some((shape) => shape.groupId);

    for (let copy = 1; copy <= count; copy += 1) {
      for (const source of sources) {
        const baseName = source.name.replace(/\s+copy(?: \d+)?$/i, "");
        const name = uniqueName(`${baseName} copy`, taken);
        const { groupId: _groupId, ...withoutGroup } = source;
        void _groupId;
        const moved = translateShape(
          { ...withoutGroup, id: newId(), name } as Shape,
          dx * copy,
          dy * copy,
        );
        const { id: _oldId, ...cloneBody } = moved;
        void _oldId;
        clones.push({ ...cloneBody, id: newId(), name } as Shape);
      }
    }
    if (clones.length === 0) throw new TaskError("Nothing to duplicate.");
    ensureCheckpoint();
    current.addShapes(clones, grouped ? "Duplicated layers" : undefined);
    for (const clone of clones) createdIds.push(clone.id);
    if (clones.length > 0) setLast(clones[clones.length - 1].id);
    return `Duplicated ${sources.length} ${sources.length === 1 ? "layer" : "layers"} × ${count}.`;
  }

  if (action.type === "align") {
    const ids = resolveTargets(action.target, createdIds, lastCreatedId);
    if (ids.length === 0) throw new TaskError("No matching layers were found.");
    const current = useEditorStore.getState();
    if (action.toPage && ids.length > 1) {
      const page = {
        x: 0,
        y: 0,
        width: current.artboard.width,
        height: current.artboard.height,
      };
      const entries = current.shapes
        .filter((shape) => ids.includes(shape.id))
        .flatMap((shape) => {
          const patch = alignToBounds(shape, page, action.mode);
          return patch ? [{ id: shape.id, patch }] : [];
        });
      if (entries.length > 0) {
        ensureCheckpoint();
        current.updateShapes(entries);
      }
      current.selectShapes(ids);
      return `Aligned ${ids.length} layers to the page.`;
    }
    current.selectShapes(ids);
    current.alignSelected(action.mode);
    return `Aligned ${ids.length} ${ids.length === 1 ? "layer" : "layers"}.`;
  }

  if (action.type === "distribute") {
    const ids = resolveTargets(action.target, createdIds, lastCreatedId);
    if (ids.length < 3) throw new TaskError("Distributing evenly needs at least three layers.");
    const current = useEditorStore.getState();
    const selected = current.shapes.filter((shape) => ids.includes(shape.id));
    const preview = distributePatches(selected, action.axis);
    current.selectShapes(ids);
    if (preview.length === 0) {
      return "Layers are already evenly spaced.";
    }
    current.distributeSelected(action.axis);
    return `Distributed ${ids.length} layers ${action.axis}ly.`;
  }

  if (action.type === "reorder-target") {
    const ids = resolveTargets(action.target, createdIds, lastCreatedId);
    if (ids.length === 0) throw new TaskError("No matching layers were found.");
    const current = useEditorStore.getState();
    const before = current.shapes.map((shape) => shape.id).join("|");
    current.selectShapes(ids);
    if (action.position === "front") current.bringToFront();
    else if (action.position === "back") current.sendToBack();
    else if (action.position === "forward") current.bringForward();
    else current.sendBackward();
    const after = useEditorStore
      .getState()
      .shapes.map((shape) => shape.id)
      .join("|");
    if (before === after) return "Those layers are already in that position.";
    const labels = {
      front: "front",
      back: "back",
      forward: "forward",
      backward: "backward",
    } as const;
    return `Moved ${ids.length} ${ids.length === 1 ? "layer" : "layers"} ${labels[action.position]}.`;
  }

  if (action.type === "group") {
    const ids = resolveTargets(action.target, createdIds, lastCreatedId);
    if (ids.length < 2) throw new TaskError("Select at least two layers to group.");
    const current = useEditorStore.getState();
    current.selectShapes(ids);
    current.groupSelected();
    return `Grouped ${ids.length} layers.`;
  }

  if (action.type === "ungroup") {
    const ids = resolveTargets(action.target, createdIds, lastCreatedId);
    if (ids.length === 0) throw new TaskError("No matching layers were found.");
    const current = useEditorStore.getState();
    const grouped = current.shapes.some(
      (shape) => ids.includes(shape.id) && Boolean(shape.groupId),
    );
    if (!grouped) throw new TaskError("Those layers are not in a group.");
    current.selectShapes(ids);
    current.ungroupSelected();
    return "Ungrouped layers.";
  }

  if (action.type === "select") {
    const ids = resolveTargets(action.target, createdIds, lastCreatedId);
    if (ids.length === 0) throw new TaskError("No matching layers were found.");
    useEditorStore.getState().selectShapes(ids);
    return `Selected ${ids.length} ${ids.length === 1 ? "layer" : "layers"}.`;
  }

  if (action.type === "rename-document") {
    const current = useEditorStore.getState();
    if (current.documentName === action.name) {
      return "The document already has that name.";
    }
    ensureCheckpoint();
    current.setDocumentName(action.name);
    return `Renamed the document to “${action.name}”.`;
  }

  if (action.type === "add-page") {
    const current = useEditorStore.getState();
    if (current.pages.length >= 100) {
      throw new TaskError("This document already has the maximum of 100 pages.");
    }
    current.addPage();
    return "Page added.";
  }

  if (action.type === "duplicate-page") {
    const current = useEditorStore.getState();
    if (current.pages.length >= 100) {
      throw new TaskError("This document already has the maximum of 100 pages.");
    }
    current.duplicatePage();
    return "Page duplicated.";
  }

  if (action.type === "delete-page") {
    const current = useEditorStore.getState();
    if (current.pages.length <= 1) {
      throw new TaskError("A document needs at least one page.");
    }
    if (!current.deletePage()) {
      throw new TaskError("The page could not be deleted.");
    }
    return "Page deleted.";
  }

  if (action.type === "rename-page") {
    const current = useEditorStore.getState();
    const page = current.pages.find((item) => item.id === current.activePageId);
    if (!page) throw new TaskError("There is no active page to rename.");
    const name = action.name.slice(0, 80);
    if (page.name === name) {
      return "The page already has that name.";
    }
    ensureCheckpoint();
    current.renamePage(page.id, name);
    return `Renamed the page to “${name}”.`;
  }

  if (action.type === "select-page") {
    const current = useEditorStore.getState();
    const page = current.pages[action.page - 1];
    if (!page) {
      throw new TaskError(
        `This document has ${current.pages.length} ${
          current.pages.length === 1 ? "page" : "pages"
        }.`,
      );
    }
    if (page.id === current.activePageId) {
      return `Page ${action.page} is already active.`;
    }
    current.setActivePage(page.id);
    return `Switched to page ${action.page}.`;
  }

  if (action.type === "set-page") {
    const current = useEditorStore.getState();
    const width = action.width ?? current.artboard.width;
    const height = action.height ?? current.artboard.height;
    const background = action.background ?? current.artboard.background;
    const sizeChanged =
      width !== current.artboard.width || height !== current.artboard.height;
    const backgroundChanged = background !== current.artboard.background;
    if (!sizeChanged && !backgroundChanged) {
      return "The page already matches.";
    }
    ensureCheckpoint();
    if (sizeChanged) current.setArtboardSize(width, height);
    if (backgroundChanged) {
      useEditorStore.getState().setArtboardBackground(background);
    }
    return `Page set to ${width} × ${height} px.`;
  }

  throw new TaskError("Unsupported action.");
}

/**
 * Applies a reviewed plan to the editor. Every layer edit shares a single
 * undo checkpoint; target lookups are resolved against the live document so
 * later tasks see the result of earlier tasks.
 */
export function applyAgentPlan(plan: AgentPlan): AgentApplyOutcome {
  const results: AgentTaskResult[] = [];
  const createdIds: string[] = [];
  let lastCreatedId: string | null = null;
  let applied = 0;
  let failed = 0;
  let skipped = 0;
  const store = useEditorStore.getState();

  const executeAll = () => {
    for (const task of plan.tasks) {
      try {
        const message = runAction(
          task.action,
          createdIds,
          lastCreatedId,
          (id) => {
            lastCreatedId = id;
          },
        );
        results.push({ taskId: task.id, status: "done", message });
        applied += 1;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "The task could not be applied.";
        results.push({ taskId: task.id, status: "failed", message });
        failed += 1;
      }
    }

    const lastTask = plan.tasks[plan.tasks.length - 1];
    if (
      lastTask &&
      lastTask.action.type.startsWith("create-") &&
      createdIds.length > 1
    ) {
      useEditorStore
        .getState()
        .selectShapes(createdIds.filter((id) =>
          useEditorStore.getState().shapes.some((shape) => shape.id === id),
        ));
    }
  };

  store.runHistoryBatch(executeAll);

  if (plan.tasks.length === 0) skipped = 0;
  return { results, applied, failed, skipped };
}

/** Utility used by tests and the dialog to describe a task's action kind. */
export function actionKind(task: AgentTask): AgentAction["type"] {
  return task.action.type;
}
