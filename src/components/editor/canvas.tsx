"use client";

import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { normalizeSwatchHex } from "@/lib/editor/color-palette";
import {
  createBarcodeShape,
  createPathShape,
  createQrShape,
  createShape,
  createTextShape,
  DEFAULT_LINE_WIDTH,
  nextShapeName,
  POLYGON_SIDES,
  STAR_POINTS,
} from "@/lib/editor/factories";
import {
  barcodeGeometry,
  CODE_FONT_FAMILY,
  qrGeometry,
} from "@/lib/editor/codes";
import {
  CANVAS_THEME_STORAGE_KEY,
  canvasThemeOption,
  isCanvasTheme,
} from "@/lib/editor/canvas-theme";
import {
  boundsIntersect,
  clamp,
  geometryPatch,
  rectFromPoints,
  resizeBounds,
  resizeShapeToBounds,
  screenToWorld,
  shapeBounds,
  translateShape,
  unionBounds,
  worldToScreen,
} from "@/lib/editor/geometry";
import {
  formatSizeLabel,
  isUnit,
  UNIT_STORAGE_KEY,
  type Unit,
} from "@/lib/editor/page-presets";
import {
  DRAW_FILL_STORAGE_KEY,
  DRAW_STROKE_STORAGE_KEY,
  DRAW_STROKE_WIDTH_STORAGE_KEY,
} from "@/lib/editor/paint";
import {
  collectSnapTargets,
  snapMove,
  snapResize,
  type SnapGuides,
  type SnapTargets,
} from "@/lib/editor/snapping";
import {
  buildPathD,
  polygonNodes,
  simplifyPoints,
  smoothNodes,
  starNodes,
} from "@/lib/editor/path";
import {
  useEditorStore,
} from "@/lib/editor/store";
import {
  EDIT_SHAPE_EVENT,
  useContextMenuStore,
} from "@/lib/ui/context-menu";
import {
  layoutText,
  textLineX,
  textLineY,
} from "@/lib/editor/text";
import type {
  BarcodeShape,
  Bounds,
  DragTool,
  Handle,
  LineShape,
  PathNode,
  Point,
  QrCodeShape,
  Shape,
  TextShape,
  Viewport,
} from "@/lib/editor/types";

type SelectionItem = {
  original: Shape;
  bounds: Bounds;
};

type Interaction =
  | { kind: "none" }
  | { kind: "pan"; pointerStart: Point; panStart: Point }
  | { kind: "draw" }
  | { kind: "pencil" }
  | { kind: "pen"; index: number }
  | {
      kind: "marquee";
      start: Point;
      current: Point;
      additive: boolean;
    }
  | {
      kind: "move";
      shapeId: string;
      additive: boolean;
      start: Point;
      items: SelectionItem[];
      origin: Bounds;
      targets: SnapTargets;
      changed: boolean;
    }
  | {
      kind: "resize";
      handle: Handle;
      start: Point;
      items: SelectionItem[];
      origin: Bounds;
      targets: SnapTargets;
      changed: boolean;
    }
  | {
      kind: "line-end";
      id: string;
      endpoint: "start" | "end";
      original: Shape;
      changed: boolean;
    };

type Draft = {
  type: DragTool | "text" | "barcode" | "qr";
  start: Point;
  current: Point;
};

type PenDraft = {
  nodes: PathNode[];
  hover: Point | null;
};

type PencilDraft = {
  points: Point[];
};

const HANDLE_CURSORS: Record<Handle, string> = {
  nw: "nwse-resize",
  n: "ns-resize",
  ne: "nesw-resize",
  e: "ew-resize",
  se: "nwse-resize",
  s: "ns-resize",
  sw: "nesw-resize",
  w: "ew-resize",
};

export function Canvas() {
  const shapes = useEditorStore((state) => state.shapes);
  const selectedIds = useEditorStore((state) => state.selectedIds);
  const tool = useEditorStore((state) => state.tool);
  const artboard = useEditorStore((state) => state.artboard);
  const viewport = useEditorStore((state) => state.viewport);
  const viewportSize = useEditorStore((state) => state.viewportSize);
  const canvasTheme = useEditorStore((state) => state.canvasTheme);
  const unit = useEditorStore((state) => state.unit);
  const drawFill = useEditorStore((state) => state.drawFill);
  const drawStroke = useEditorStore((state) => state.drawStroke);
  const theme = canvasThemeOption(canvasTheme);
  const selectedShapes = useMemo(
    () => shapes.filter((shape) => selectedIds.includes(shape.id)),
    [shapes, selectedIds],
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const editingShape = useEditorStore((state) =>
    editingId
      ? (state.shapes.find((shape) => shape.id === editingId) ?? null)
      : null,
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const interactionRef = useRef<Interaction>({ kind: "none" });
  const draftRef = useRef<Draft | null>(null);
  const penRef = useRef<PenDraft | null>(null);
  const pencilRef = useRef<PencilDraft | null>(null);
  const pathApiRef = useRef<{
    finishPen: (closed: boolean) => void;
    cancelPen: () => void;
    commitPencil: () => void;
    cancelPencil: () => void;
  }>({
    finishPen: () => {},
    cancelPen: () => {},
    commitPencil: () => {},
    cancelPencil: () => {},
  });
  const previousToolRef = useRef(tool);
  const suppressPenUntilRef = useRef(0);
  const spaceRef = useRef(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pen, setPen] = useState<PenDraft | null>(null);
  const [pencil, setPencil] = useState<PencilDraft | null>(null);
  const [marquee, setMarquee] = useState<{
    start: Point;
    current: Point;
  } | null>(null);
  const [guides, setGuides] = useState<SnapGuides | null>(null);
  const [panning, setPanning] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);

  const updatePen = (next: PenDraft | null) => {
    penRef.current = next;
    setPen(next);
  };

  const updatePencil = (next: PencilDraft | null) => {
    pencilRef.current = next;
    setPencil(next);
  };

  const capturePointer = (pointerId: number) => {
    try {
      svgRef.current?.setPointerCapture(pointerId);
    } catch {
      // Synthetic or already-released pointers cannot be captured.
    }
  };

  const updateDraft = (next: Draft | null) => {
    draftRef.current = next;
    setDraft(next);
  };

  const toWorld = (event: { clientX: number; clientY: number }): Point => {
    const state = useEditorStore.getState();
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };

    const rect = svg.getBoundingClientRect();
    return screenToWorld(
      { x: event.clientX - rect.left, y: event.clientY - rect.top },
      state.viewport,
    );
  };

  const startPan = (
    event: ReactPointerEvent<SVGSVGElement>,
    pointerStart: Point,
  ) => {
    const state = useEditorStore.getState();
    capturePointer(event.pointerId);
    interactionRef.current = {
      kind: "pan",
      pointerStart,
      panStart: { x: state.viewport.x, y: state.viewport.y },
    };
    setPanning(true);
  };

  const commitPen = (closed: boolean) => {
    const current = penRef.current;
    updatePen(null);
    suppressPenUntilRef.current = Date.now() + 350;

    if (!current || current.nodes.length < 2) return;

    const state = useEditorStore.getState();
    state.checkpoint();
    const shape = createPathShape(
      current.nodes,
      closed,
      nextShapeName(state.shapes, "path"),
      {
        stroke: state.drawStroke,
        strokeWidth: Math.max(DEFAULT_LINE_WIDTH, state.drawStrokeWidth),
      },
    );
    state.addShape(shape);
    state.selectShape(shape.id);
  };

  const cancelPen = () => {
    updatePen(null);
    suppressPenUntilRef.current = Date.now() + 200;
  };

  const commitPencil = () => {
    const current = pencilRef.current;
    updatePencil(null);
    if (!current || current.points.length < 2) return;

    const state = useEditorStore.getState();
    const length = current.points.reduce(
      (total, point, index) =>
        index === 0
          ? 0
          : total +
            Math.hypot(
              point.x - current.points[index - 1].x,
              point.y - current.points[index - 1].y,
            ),
      0,
    );
    if (length < 3 / state.viewport.zoom) return;

    const tolerance = Math.max(0.4 / state.viewport.zoom, 0.2);
    const simplified = simplifyPoints(current.points, tolerance);
    if (simplified.length < 2) return;

    state.checkpoint();
    const shape = createPathShape(
      smoothNodes(simplified),
      false,
      nextShapeName(state.shapes, "path"),
      {
        stroke: state.drawStroke,
        strokeWidth: Math.max(DEFAULT_LINE_WIDTH, state.drawStrokeWidth),
      },
    );
    state.addShape(shape);
    state.selectShape(shape.id);
  };

  const handlePenPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (Date.now() < suppressPenUntilRef.current) return;

    const point = toWorld(event);
    const state = useEditorStore.getState();
    const current = penRef.current;
    capturePointer(event.pointerId);

    if (!current) {
      updatePen({ nodes: [{ x: point.x, y: point.y }], hover: point });
      interactionRef.current = { kind: "pen", index: 0 };
      return;
    }

    const first = current.nodes[0];
    const last = current.nodes[current.nodes.length - 1];
    const threshold = 12 / state.viewport.zoom;

    // Clicking the first anchor closes the contour.
    if (
      current.nodes.length >= 2 &&
      Math.hypot(point.x - first.x, point.y - first.y) <= threshold
    ) {
      commitPen(true);
      return;
    }

    // Ignore a double click landing on the anchor that was just placed.
    if (
      Math.hypot(point.x - last.x, point.y - last.y) <
      2 / state.viewport.zoom
    ) {
      return;
    }

    const nodes = [...current.nodes, { x: point.x, y: point.y }];
    updatePen({ nodes, hover: point });
    interactionRef.current = { kind: "pen", index: nodes.length - 1 };
  };

  const handlePencilPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    capturePointer(event.pointerId);
    const point = toWorld(event);
    interactionRef.current = { kind: "pencil" };
    updatePencil({ points: [point] });
  };

  const beginShapeEditing = (shape: Shape) => {
    if (
      shape.type !== "text" &&
      shape.type !== "barcode" &&
      shape.type !== "qr"
    ) {
      return;
    }

    const state = useEditorStore.getState();
    state.selectShape(shape.id);
    setEditingId(shape.id);
  };

  const finishShapeEditing = (id: string) => {
    const state = useEditorStore.getState();
    const shape = state.shapes.find((item) => item.id === id);

    // Empty text boxes leave nothing to select, so drop them with the session.
    if (shape && shape.type === "text" && shape.text.trim() === "") {
      state.removeShape(id);
    }

    setEditingId(null);
  };

  // The context menu asks the canvas to edit a text, barcode or QR layer inline.
  useEffect(() => {
    const onEditShape = (event: Event) => {
      const shapeId = (event as CustomEvent<string>).detail;
      const state = useEditorStore.getState();
      const shape = state.shapes.find((item) => item.id === shapeId);
      if (!shape) return;
      if (
        shape.type !== "text" &&
        shape.type !== "barcode" &&
        shape.type !== "qr"
      ) {
        return;
      }

      state.selectShape(shape.id);
      setEditingId(shape.id);
    };

    window.addEventListener(EDIT_SHAPE_EVENT, onEditShape);
    return () => window.removeEventListener(EDIT_SHAPE_EVENT, onEditShape);
  }, []);

  const handleCanvasPointerDown = (
    event: ReactPointerEvent<SVGSVGElement>,
  ) => {
    const state = useEditorStore.getState();

    // Pressing anywhere outside the inline editor commits the current content.
    if (editingId) finishShapeEditing(editingId);

    if (event.button === 1 || state.tool === "hand" || spaceRef.current) {
      event.preventDefault();
      startPan(event, { x: event.clientX, y: event.clientY });
      return;
    }

    if (event.button !== 0) return;

    if (state.tool === "select") {
      const point = toWorld(event);
      const additive = event.shiftKey;
      capturePointer(event.pointerId);
      interactionRef.current = {
        kind: "marquee",
        start: point,
        current: point,
        additive,
      };
      setMarquee({ start: point, current: point });
      return;
    }

    if (state.tool === "pen") {
      event.preventDefault();
      handlePenPointerDown(event);
      return;
    }

    if (state.tool === "pencil") {
      event.preventDefault();
      handlePencilPointerDown(event);
      return;
    }

    if (state.tool === "text") {
      event.preventDefault();
      const point = toWorld(event);
      capturePointer(event.pointerId);
      interactionRef.current = { kind: "draw" };
      updateDraft({ type: "text", start: point, current: point });
      return;
    }

    if (state.tool === "barcode" || state.tool === "qr") {
      event.preventDefault();
      const point = toWorld(event);
      capturePointer(event.pointerId);
      interactionRef.current = { kind: "draw" };
      updateDraft({ type: state.tool, start: point, current: point });
      return;
    }

    if (
      state.tool === "rect" ||
      state.tool === "ellipse" ||
      state.tool === "line" ||
      state.tool === "polygon" ||
      state.tool === "star"
    ) {
      const point = toWorld(event);
      capturePointer(event.pointerId);
      interactionRef.current = { kind: "draw" };
      updateDraft({ type: state.tool, start: point, current: point });
    }
  };

  const handleCanvasContextMenu = (
    event: ReactMouseEvent<SVGSVGElement>,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const state = useEditorStore.getState();
    const element = event.target instanceof Element ? event.target : null;

    // Right-clicking a selection handle should target the selection, not clear it.
    if (element?.closest("[data-selection-overlay]")) {
      const firstSelected = state.shapes.find((shape) =>
        state.selectedIds.includes(shape.id),
      );
      if (firstSelected) {
        useContextMenuStore
          .getState()
          .openContextMenu(event.clientX, event.clientY, {
            kind: "shape",
            shapeId: firstSelected.id,
          });
        return;
      }
    }

    if (state.selectedIds.length > 0) state.selectShape(null);
    useContextMenuStore
      .getState()
      .openContextMenu(event.clientX, event.clientY, { kind: "canvas" });
  };

  const handleShapeContextMenu = (
    event: ReactMouseEvent<SVGGElement>,
    shape: Shape,
  ) => {
    event.preventDefault();
    event.stopPropagation();

    const state = useEditorStore.getState();
    if (!state.selectedIds.includes(shape.id)) {
      state.selectShape(shape.id, event.shiftKey);
    }

    useContextMenuStore
      .getState()
      .openContextMenu(event.clientX, event.clientY, {
        kind: "shape",
        shapeId: shape.id,
      });
  };

  const handleShapePointerDown = (
    event: ReactPointerEvent<SVGGElement>,
    shape: Shape,
  ) => {
    const state = useEditorStore.getState();
    if (state.tool !== "select" || event.button !== 0) return;

    event.stopPropagation();

    const additive = event.shiftKey;
    const alreadySelected = state.selectedIds.includes(shape.id);

    // Clicking a grouped layer selects the whole group; shift toggles it.
    if (additive) {
      state.selectShape(shape.id, true);
    } else if (!alreadySelected) {
      state.selectShape(shape.id);
    }

    const next = useEditorStore.getState();
    if (!next.selectedIds.includes(shape.id)) return;

    const selected = next.shapes.filter((item) =>
      next.selectedIds.includes(item.id),
    );
    const origin = unionBounds(selected);
    if (!origin) return;

    capturePointer(event.pointerId);
    interactionRef.current = {
      kind: "move",
      shapeId: shape.id,
      additive,
      start: toWorld(event),
      items: selected.map((item) => ({
        original: item,
        bounds: shapeBounds(item),
      })),
      origin,
      targets: collectSnapTargets(
        next.artboard,
        next.shapes,
        new Set(next.selectedIds),
      ),
      changed: false,
    };
  };

  const handleResizePointerDown = (
    event: ReactPointerEvent<SVGGElement>,
    handle: Handle,
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();

    const state = useEditorStore.getState();
    if (state.tool !== "select") return;

    const selected = state.shapes.filter((shape) =>
      state.selectedIds.includes(shape.id),
    );
    const origin = unionBounds(selected);
    if (!origin) return;

    capturePointer(event.pointerId);
    interactionRef.current = {
      kind: "resize",
      handle,
      start: toWorld(event),
      items: selected.map((shape) => ({
        original: shape,
        bounds: shapeBounds(shape),
      })),
      origin,
      targets: collectSnapTargets(
        state.artboard,
        state.shapes,
        new Set(state.selectedIds),
      ),
      changed: false,
    };
  };

  const handleLineEndPointerDown = (
    event: ReactPointerEvent<SVGGElement>,
    endpoint: "start" | "end",
    shape: LineShape,
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();

    const state = useEditorStore.getState();
    if (state.tool !== "select") return;

    state.selectShape(shape.id);
    capturePointer(event.pointerId);
    interactionRef.current = {
      kind: "line-end",
      id: shape.id,
      endpoint,
      original: shape,
      changed: false,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const state = useEditorStore.getState();
    const point = toWorld(event);
    state.setCursor(point);

    const interaction = interactionRef.current;

    if (interaction.kind === "pen" && penRef.current) {
      const index = interaction.index;
      const nodes = penRef.current.nodes.map((node, nodeIndex) => {
        if (nodeIndex !== index) return node;
        const dx = point.x - node.x;
        const dy = point.y - node.y;
        return {
          ...node,
          outX: point.x,
          outY: point.y,
          inX: node.x - dx,
          inY: node.y - dy,
        };
      });
      updatePen({ nodes, hover: point });
      return;
    }

    if (interaction.kind === "pencil" && pencilRef.current) {
      const points = pencilRef.current.points;
      const last = points[points.length - 1];
      const spacing = 1.5 / state.viewport.zoom;
      if (
        points.length < 2000 &&
        Math.hypot(point.x - last.x, point.y - last.y) >= spacing
      ) {
        updatePencil({ points: [...points, point] });
      }
      return;
    }

    if (state.tool === "pen" && penRef.current) {
      updatePen({ ...penRef.current, hover: point });
    }

    if (interaction.kind === "pan") {
      state.setViewport({
        zoom: state.viewport.zoom,
        x: interaction.panStart.x + (event.clientX - interaction.pointerStart.x),
        y: interaction.panStart.y + (event.clientY - interaction.pointerStart.y),
      });
      return;
    }

    if (interaction.kind === "marquee") {
      interaction.current = point;
      setMarquee({ start: interaction.start, current: point });
      return;
    }

    if (interaction.kind === "draw") {
      if (draftRef.current) {
        updateDraft({ ...draftRef.current, current: point });
      }
      return;
    }

    if (interaction.kind === "move") {
      let dx = point.x - interaction.start.x;
      let dy = point.y - interaction.start.y;

      if (state.snapping) {
        const snapped = snapMove(
          interaction.origin,
          dx,
          dy,
          interaction.targets,
          6 / state.viewport.zoom,
        );
        dx = snapped.dx;
        dy = snapped.dy;
        setGuides(
          snapped.guides.x.length > 0 || snapped.guides.y.length > 0
            ? snapped.guides
            : null,
        );
      } else {
        setGuides(null);
      }

      if (dx === 0 && dy === 0) return;

      if (!interaction.changed) {
        state.checkpoint();
        interaction.changed = true;
      }

      state.updateShapes(
        interaction.items.map(({ original }) => ({
          id: original.id,
          patch: geometryPatch(translateShape(original, dx, dy)),
        })),
      );
      return;
    }

    if (interaction.kind === "resize") {
      let next = resizeBounds(
        interaction.origin,
        interaction.handle,
        point.x - interaction.start.x,
        point.y - interaction.start.y,
      );

      if (state.snapping) {
        const snapped = snapResize(
          next,
          interaction.handle,
          interaction.targets,
          6 / state.viewport.zoom,
        );
        next = snapped.bounds;
        setGuides(
          snapped.guides.x.length > 0 || snapped.guides.y.length > 0
            ? snapped.guides
            : null,
        );
      } else {
        setGuides(null);
      }

      const origin = interaction.origin;
      const unchanged =
        next.x === origin.x &&
        next.y === origin.y &&
        next.width === origin.width &&
        next.height === origin.height;
      if (unchanged) return;

      if (!interaction.changed) {
        state.checkpoint();
        interaction.changed = true;
      }

      const scaleX = origin.width > 0 ? next.width / origin.width : 1;
      const scaleY = origin.height > 0 ? next.height / origin.height : 1;

      state.updateShapes(
        interaction.items.map(({ original, bounds }) => {
          const mapped: Bounds = {
            x: next.x + (bounds.x - origin.x) * scaleX,
            y: next.y + (bounds.y - origin.y) * scaleY,
            width: bounds.width * scaleX,
            height: bounds.height * scaleY,
          };

          return {
            id: original.id,
            patch: resizeShapeToBounds(original, mapped),
          };
        }),
      );
      return;
    }

    if (interaction.kind === "line-end") {
      if (!interaction.changed) {
        state.checkpoint();
        interaction.changed = true;
      }

      state.updateShape(
        interaction.id,
        interaction.endpoint === "start"
          ? { x1: point.x, y1: point.y }
          : { x2: point.x, y2: point.y },
      );
    }
  };

  const finishInteraction = (event: ReactPointerEvent<SVGSVGElement>) => {
    const state = useEditorStore.getState();
    const interaction = interactionRef.current;
    const currentDraft = draftRef.current;

    if (interaction.kind === "draw" && currentDraft) {
      const { type, start, current } = currentDraft;

      if (type === "text") {
        const dragged = Math.max(
          Math.abs(current.x - start.x),
          Math.abs(current.y - start.y),
        );
        const isDrag = dragged >= 4;
        const point = isDrag
          ? { x: Math.min(start.x, current.x), y: Math.min(start.y, current.y) }
          : start;

        state.checkpoint();
        // Corel-style text: a click drops artistic point text that hugs what
        // you type; a drag draws a paragraph frame that wraps at its width.
        const shape = createTextShape(point, nextShapeName(state.shapes, "text"), {
          width: isDrag ? Math.max(80, Math.abs(current.x - start.x)) : undefined,
          mode: isDrag ? "paragraph" : "artistic",
          fill: state.drawFill,
        });
        state.addShape(shape);
        state.selectShape(shape.id);
        setEditingId(shape.id);
        // One-shot text tool: typing begins immediately, then back to select.
        state.setTool("select");
        updateDraft(null);
      } else if (type === "barcode" || type === "qr") {
        const bounds = rectFromPoints(start, current);
        const dragged = Math.max(bounds.width, bounds.height);
        const isDrag = dragged >= 4;
        const point = isDrag
          ? { x: bounds.x, y: bounds.y }
          : start;
        const minSize = type === "barcode" ? { width: 80, height: 48 } : { width: 64, height: 64 };

        state.checkpoint();
        const shape =
          type === "barcode"
            ? createBarcodeShape(
                {
                  x: point.x,
                  y: point.y,
                  width: isDrag
                    ? Math.max(minSize.width, bounds.width)
                    : undefined,
                  height: isDrag
                    ? Math.max(minSize.height, bounds.height)
                    : undefined,
                },
                nextShapeName(state.shapes, "barcode"),
              )
            : createQrShape(
                {
                  x: point.x,
                  y: point.y,
                  width: isDrag
                    ? Math.max(minSize.width, bounds.width)
                    : undefined,
                  height: isDrag
                    ? Math.max(minSize.height, bounds.height)
                    : undefined,
                },
                nextShapeName(state.shapes, "qr"),
              );
        state.addShape(shape);
        state.selectShape(shape.id);
        // One-shot code tools: select the new layer so its content can be
        // adjusted immediately in the inspector.
        state.setTool("select");
        updateDraft(null);
      } else {
        const dragged =
          type === "line"
            ? Math.hypot(current.x - start.x, current.y - start.y)
            : Math.max(
                Math.abs(current.x - start.x),
                Math.abs(current.y - start.y),
              );

        if (dragged >= 2) {
          state.checkpoint();
          const shapeType =
            type === "polygon" || type === "star" ? "path" : type;
          const shape = createShape(
            type,
            start,
            current,
            nextShapeName(state.shapes, shapeType),
            undefined,
            {
              fill: state.drawFill,
              stroke: state.drawStroke,
              strokeWidth: state.drawStrokeWidth,
            },
          );
          state.addShape(shape);
          state.selectShape(shape.id);
        }

        updateDraft(null);
      }
    }

    if (interaction.kind === "pencil") {
      commitPencil();
    }

    // A click without a drag on an already-selected layer narrows the
    // selection to that layer (or its group).
    if (interaction.kind === "move" && !interaction.changed) {
      if (!interaction.additive) {
        state.selectShape(interaction.shapeId);
      }
    }

    if (interaction.kind === "marquee") {
      const moved =
        Math.max(
          Math.abs(interaction.current.x - interaction.start.x),
          Math.abs(interaction.current.y - interaction.start.y),
        ) >=
        3 / state.viewport.zoom;

      if (moved) {
        const rect = rectFromPoints(interaction.start, interaction.current);
        const ids = state.shapes
          .filter(
            (shape) =>
              shape.visible && boundsIntersect(shapeBounds(shape), rect),
          )
          .map((shape) => shape.id);

        state.selectShapes(ids, interaction.additive);
      } else if (!interaction.additive) {
        state.selectShape(null);
      }

      setMarquee(null);
    }

    setGuides(null);
    interactionRef.current = { kind: "none" };
    setPanning(false);

    if (svgRef.current?.hasPointerCapture(event.pointerId)) {
      svgRef.current.releasePointerCapture(event.pointerId);
    }
  };

  const cancelInteraction = () => {
    interactionRef.current = { kind: "none" };
    updateDraft(null);
    setMarquee(null);
    setGuides(null);
    setPanning(false);
  };

  const cancelPencil = () => updatePencil(null);

  // Keyboard handlers are registered once, so they reach the latest drawing
  // helpers through this ref.
  useEffect(() => {
    pathApiRef.current = {
      finishPen: commitPen,
      cancelPen,
      commitPencil,
      cancelPencil,
    };
  });

  // Leaving the pen/pencil tool commits whatever has been drawn so far.
  useEffect(() => {
    const previous = previousToolRef.current;
    previousToolRef.current = tool;
    if (previous === tool) return;

    Promise.resolve().then(() => {
      if (penRef.current) pathApiRef.current.finishPen(false);
      if (pencilRef.current) pathApiRef.current.commitPencil();
    });
  }, [tool]);

  // Restore the saved workspace colour, size unit and palette after mount.
  useEffect(() => {
    const stored = window.localStorage.getItem(CANVAS_THEME_STORAGE_KEY);
    if (isCanvasTheme(stored)) {
      useEditorStore.getState().setCanvasTheme(stored);
    }

    const storedUnit = window.localStorage.getItem(UNIT_STORAGE_KEY);
    if (isUnit(storedUnit)) {
      useEditorStore.getState().setUnit(storedUnit);
    }

    const storedFill = window.localStorage.getItem(DRAW_FILL_STORAGE_KEY);
    const fill = storedFill ? normalizeSwatchHex(storedFill) : null;
    if (fill) useEditorStore.getState().setDrawFill(fill);

    const storedStroke = window.localStorage.getItem(DRAW_STROKE_STORAGE_KEY);
    const stroke = storedStroke ? normalizeSwatchHex(storedStroke) : null;
    if (stroke) {
      const storedWidth = window.localStorage.getItem(
        DRAW_STROKE_WIDTH_STORAGE_KEY,
      );
      const parsedWidth = storedWidth === null ? NaN : Number(storedWidth);
      useEditorStore
        .getState()
        .setDrawStroke(
          stroke,
          Number.isFinite(parsedWidth) ? Math.max(0, parsedWidth) : undefined,
        );
    }
  }, []);

  // Wheel: native listener so preventDefault works (React wheel listeners are passive).
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const state = useEditorStore.getState();
      const rect = container.getBoundingClientRect();

      if (event.ctrlKey || event.metaKey) {
        const factor = Math.exp(-event.deltaY * 0.0025);
        state.zoomAt(factor, {
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
        });
        return;
      }

      state.panBy(-event.deltaX, -event.deltaY);
    };

    container.addEventListener("wheel", onWheel, { passive: false });
    return () => container.removeEventListener("wheel", onWheel);
  }, []);

  // Space toggles temporary pan mode while held.
  useEffect(() => {
    const isEditable = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && draftRef.current) {
        interactionRef.current = { kind: "none" };
        draftRef.current = null;
        setDraft(null);
        setPanning(false);
        return;
      }

      if (event.key === "Escape" && penRef.current) {
        pathApiRef.current.cancelPen();
        return;
      }

      if (event.key === "Escape" && pencilRef.current) {
        pathApiRef.current.cancelPencil();
        return;
      }

      if (event.key === "Enter" && penRef.current) {
        event.preventDefault();
        pathApiRef.current.finishPen(false);
        return;
      }

      if (event.code !== "Space" || isEditable(event.target)) return;
      event.preventDefault();
      if (spaceRef.current) return;
      spaceRef.current = true;
      setSpacePressed(true);
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      spaceRef.current = false;
      setSpacePressed(false);
    };

    const onBlur = () => {
      spaceRef.current = false;
      setSpacePressed(false);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  // Track the viewport size and keep the artboard fitted until the user
  // moves the viewport themselves.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new ResizeObserver(() => {
      const rect = container.getBoundingClientRect();
      const state = useEditorStore.getState();
      state.setViewportSize({ width: rect.width, height: rect.height });

      if (!state.viewportTouched && rect.width > 0 && rect.height > 0) {
        state.fitView(false);
      }
    });

    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const cursor = panning
    ? "grabbing"
    : spacePressed || tool === "hand"
      ? "grab"
      : tool === "select"
        ? "default"
        : tool === "text"
          ? "text"
          : "crosshair";

  const dotSize = Math.max(24 * viewport.zoom, 8);
  const pointerInteractive = tool === "select";

  const selectionBounds = useMemo(
    () => (selectedShapes.length > 0 ? unionBounds(selectedShapes) : null),
    [selectedShapes],
  );
  let creationBounds: Bounds | null = null;
  if (draft) {
    creationBounds = rectFromPoints(draft.start, draft.current);
  } else if (pen) {
    creationBounds = boundsOfPoints(
      pen.hover ? [...pen.nodes, pen.hover] : pen.nodes,
    );
  } else if (pencil) {
    creationBounds = boundsOfPoints(pencil.points);
  }
  const hasCreationBadge =
    creationBounds !== null &&
    (creationBounds.width > 0 || creationBounds.height > 0);
  const emptyArtisticEditor =
    editingShape?.type === "text" &&
    editingShape.mode === "artistic" &&
    editingShape.text === "";
  const hasSelectionBadge =
    !creationBounds &&
    !emptyArtisticEditor &&
    selectionBounds !== null &&
    (selectionBounds.width > 0 || selectionBounds.height > 0);

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden"
      style={{
        backgroundColor: theme.background,
        backgroundImage: `radial-gradient(circle, ${theme.dot} 1px, transparent 1px)`,
        backgroundSize: `${dotSize}px ${dotSize}px`,
        backgroundPosition: `${viewport.x}px ${viewport.y}px`,
      }}
    >
      <svg
        ref={svgRef}
        role="application"
        aria-label="Design canvas"
        className="absolute inset-0 h-full w-full touch-none select-none"
        style={{ cursor }}
        onPointerDown={handleCanvasPointerDown}
        onContextMenu={handleCanvasContextMenu}
        onPointerMove={handlePointerMove}
        onPointerUp={finishInteraction}
        onPointerCancel={cancelInteraction}
        onPointerLeave={() => useEditorStore.getState().setCursor(null)}
        onDoubleClick={() => {
          if (penRef.current) pathApiRef.current.finishPen(false);
        }}
        onDragStart={(event) => event.preventDefault()}
      >
        <defs>
          <filter
            id="artboard-shadow"
            x="-25%"
            y="-25%"
            width="150%"
            height="150%"
          >
            <feDropShadow
              dx="0"
              dy="16"
              stdDeviation="22"
              floodColor="#000000"
              floodOpacity={theme.shadow}
            />
          </filter>
        </defs>

        <g
          transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.zoom})`}
        >
          <rect
            x={0}
            y={0}
            width={artboard.width}
            height={artboard.height}
            fill={artboard.background}
            stroke={theme.border}
            strokeWidth={1 / viewport.zoom}
            filter="url(#artboard-shadow)"
          />

          {shapes.map((shape) => (
            <ShapeView
              key={shape.id}
              shape={shape}
              zoom={viewport.zoom}
              interactive={pointerInteractive}
              editing={shape.id === editingId}
              onPointerDown={handleShapePointerDown}
              onContextMenu={handleShapeContextMenu}
              onTextEdit={beginShapeEditing}
            />
          ))}

          {selectedShapes.length === 1 &&
            selectedShapes[0].id !== editingId &&
            (pointerInteractive ? (
              <SelectionOverlay
                shape={selectedShapes[0]}
                zoom={viewport.zoom}
                onResizeStart={handleResizePointerDown}
                onLineEndStart={handleLineEndPointerDown}
              />
            ) : (
              <SelectionOutline
                shape={selectedShapes[0]}
                zoom={viewport.zoom}
              />
            ))}

          {selectedShapes.length > 1 && (
            <MultiSelectionOverlay
              shapes={selectedShapes}
              zoom={viewport.zoom}
              interactive={pointerInteractive}
              onResizeStart={handleResizePointerDown}
            />
          )}

          {marquee && <MarqueePreview draft={marquee} zoom={viewport.zoom} />}

          {guides && (
            <SnapGuidesView
              guides={guides}
              artboard={artboard}
              zoom={viewport.zoom}
            />
          )}

          {draft && (
            <DraftPreview
              draft={draft}
              zoom={viewport.zoom}
              fill={drawFill}
              stroke={drawStroke}
            />
          )}

          {pen && (
            <PenPreview
              draft={pen}
              zoom={viewport.zoom}
              stroke={drawStroke}
            />
          )}

          {pencil && (
            <PencilPreview
              draft={pencil}
              zoom={viewport.zoom}
              stroke={drawStroke}
            />
          )}
        </g>
      </svg>

      {hasCreationBadge && creationBounds && (
        <SizeBadge
          bounds={creationBounds}
          viewport={viewport}
          viewportSize={viewportSize}
          unit={unit}
        />
      )}

      {hasSelectionBadge && selectionBounds && (
        <SizeBadge
          bounds={selectionBounds}
          viewport={viewport}
          viewportSize={viewportSize}
          unit={unit}
        />
      )}

      {editingShape && editingShape.type === "text" && (
        <TextEditor
          key={editingShape.id}
          shape={editingShape}
          viewport={viewport}
          onDone={() => finishShapeEditing(editingShape.id)}
        />
      )}

      {editingShape &&
        (editingShape.type === "barcode" || editingShape.type === "qr") && (
          <CodeEditor
            key={editingShape.id}
            shape={editingShape}
            viewport={viewport}
            onDone={() => finishShapeEditing(editingShape.id)}
          />
        )}

      {pen && (
        <div className="pointer-events-none absolute left-1/2 top-4 max-w-md -translate-x-1/2 rounded-full border border-white/10 bg-[#14161c]/90 px-4 py-1.5 text-center text-[11px] text-zinc-300 shadow-lg backdrop-blur">
          {pen.nodes.length < 2
            ? "Pen: click to place an anchor, drag to pull out a curve"
            : "Click to add anchors · click the first point to close · Enter to finish · Esc to cancel"}
        </div>
      )}

      {shapes.length === 0 && !draft && !pen && !pencil && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <div className="max-w-sm rounded-2xl border border-white/10 bg-[#14161c]/90 px-6 py-5 text-center shadow-[0_18px_45px_-20px_rgba(0,0,0,0.8)] backdrop-blur">
            <p className="text-sm font-semibold text-zinc-100">
              Start designing
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
              Pick a shape tool and drag on the artboard, or draw freehand with
              the{" "}
              <kbd className="rounded border border-white/15 bg-white/10 px-1 font-sans text-[10px] text-zinc-300">
                P
              </kbd>{" "}
              pen and{" "}
              <kbd className="rounded border border-white/15 bg-white/10 px-1 font-sans text-[10px] text-zinc-300">
                N
              </kbd>{" "}
              pencil. Press{" "}
              <kbd className="rounded border border-white/15 bg-white/10 px-1 font-sans text-[10px] text-zinc-300">
                V
              </kbd>{" "}
              to select, hold{" "}
              <kbd className="rounded border border-white/15 bg-white/10 px-1 font-sans text-[10px] text-zinc-300">
                Space
              </kbd>{" "}
              to pan, and import an image, SVG or PDF from the toolbar.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function ShapeView({
  shape,
  zoom,
  interactive,
  editing,
  onPointerDown,
  onContextMenu,
  onTextEdit,
}: {
  shape: Shape;
  zoom: number;
  interactive: boolean;
  editing: boolean;
  onPointerDown: (
    event: ReactPointerEvent<SVGGElement>,
    shape: Shape,
  ) => void;
  onContextMenu: (
    event: ReactMouseEvent<SVGGElement>,
    shape: Shape,
  ) => void;
  onTextEdit: (shape: Shape) => void;
}) {
  if (!shape.visible) return null;
  // The overlay takes over while a text, barcode or QR layer is being edited.
  if (
    editing &&
    (shape.type === "text" || shape.type === "barcode" || shape.type === "qr")
  ) {
    return null;
  }

  return (
    <g
      opacity={shape.opacity}
      style={{
        pointerEvents: interactive ? "auto" : "none",
        cursor: interactive ? "move" : undefined,
      }}
      onPointerDown={(event) => onPointerDown(event, shape)}
      onContextMenu={(event) => onContextMenu(event, shape)}
      onDoubleClick={
        interactive &&
        (shape.type === "text" ||
          shape.type === "barcode" ||
          shape.type === "qr")
          ? (event) => {
              event.stopPropagation();
              onTextEdit(shape);
            }
          : undefined
      }
    >
      {shape.type === "rect" && (
        <rect
          x={shape.x}
          y={shape.y}
          width={shape.width}
          height={shape.height}
          rx={shape.radius}
          fill={shape.fill}
          stroke={shape.stroke}
          strokeWidth={shape.strokeWidth}
          strokeLinejoin="round"
        />
      )}

      {shape.type === "ellipse" && (
        <ellipse
          cx={shape.x + shape.width / 2}
          cy={shape.y + shape.height / 2}
          rx={shape.width / 2}
          ry={shape.height / 2}
          fill={shape.fill}
          stroke={shape.stroke}
          strokeWidth={shape.strokeWidth}
        />
      )}

      {shape.type === "line" && (
        <>
          <line
            x1={shape.x1}
            y1={shape.y1}
            x2={shape.x2}
            y2={shape.y2}
            stroke="transparent"
            strokeWidth={Math.max(14 / zoom, shape.strokeWidth)}
            strokeLinecap="round"
          />
          <line
            x1={shape.x1}
            y1={shape.y1}
            x2={shape.x2}
            y2={shape.y2}
            stroke={shape.stroke}
            strokeWidth={shape.strokeWidth}
            strokeLinecap="round"
          />
        </>
      )}

      {shape.type === "path" && (
        <>
          <path
            d={buildPathD(shape.nodes, shape.closed, shape.holes)}
            fill={shape.fill}
            fillRule={shape.holes && shape.holes.length > 0 ? "evenodd" : undefined}
            stroke={shape.stroke}
            strokeWidth={shape.strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={buildPathD(shape.nodes, shape.closed, shape.holes)}
            fill="none"
            stroke="transparent"
            strokeWidth={Math.max(14 / zoom, shape.strokeWidth)}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}

      {shape.type === "image" && (
        <image
          href={shape.src}
          x={shape.x}
          y={shape.y}
          width={shape.width}
          height={shape.height}
          preserveAspectRatio="none"
        />
      )}

      {shape.type === "text" && <TextView shape={shape} />}

      {shape.type === "barcode" && <BarcodeView shape={shape} />}

      {shape.type === "qr" && <QrView shape={shape} />}
    </g>
  );
}

/** Shared light background and border behind generated codes. */
function CodeBackground({
  shape,
}: {
  shape: BarcodeShape | QrCodeShape;
}) {
  return (
    <rect
      x={shape.x}
      y={shape.y}
      width={shape.width}
      height={shape.height}
      fill={shape.background}
      stroke={shape.stroke}
      strokeWidth={shape.strokeWidth}
    />
  );
}

function CodeError({
  shape,
  label,
}: {
  shape: BarcodeShape | QrCodeShape;
  label: string;
}) {
  const fontSize = Math.max(7, Math.min(14, shape.height * 0.18));

  return (
    <text
      x={shape.x + shape.width / 2}
      y={shape.y + shape.height / 2 + fontSize * 0.35}
      textAnchor="middle"
      fontFamily={CODE_FONT_FAMILY}
      fontSize={fontSize}
      fill="#b91c1c"
      pointerEvents="none"
    >
      {label}
    </text>
  );
}

function BarcodeView({ shape }: { shape: BarcodeShape }) {
  const geometry = barcodeGeometry(shape);

  return (
    <>
      <CodeBackground shape={shape} />
      {geometry.error ? (
        <CodeError shape={shape} label="Invalid barcode" />
      ) : (
        <>
          {geometry.bars.map((bar, index) => (
            <rect
              key={index}
              x={bar.x}
              y={bar.y}
              width={bar.width}
              height={bar.height}
              fill={shape.fill}
              pointerEvents="none"
            />
          ))}
          {geometry.caption && (
            <text
              x={geometry.caption.x}
              y={geometry.caption.baselineY}
              textAnchor="middle"
              fontFamily={CODE_FONT_FAMILY}
              fontSize={geometry.caption.fontSize}
              fontWeight={600}
              fill={shape.fill}
              pointerEvents="none"
            >
              {geometry.caption.text}
            </text>
          )}
        </>
      )}
    </>
  );
}

function QrView({ shape }: { shape: QrCodeShape }) {
  const geometry = qrGeometry(shape);

  if (geometry.error) {
    return (
      <>
        <CodeBackground shape={shape} />
        <CodeError shape={shape} label="Invalid QR code" />
      </>
    );
  }

  const { originX, originY, cellWidth, cellHeight, moduleShape, matrix, runs } =
    geometry;

  return (
    <>
      <CodeBackground shape={shape} />
      {moduleShape === "square" &&
        runs.map((run, index) => (
          <rect
            key={index}
            x={originX + run.col * cellWidth}
            y={originY + run.row * cellHeight}
            width={run.length * cellWidth}
            height={cellHeight}
            fill={shape.fill}
            pointerEvents="none"
          />
        ))}
      {moduleShape === "rounded" &&
        matrix.map((row, rowIndex) =>
          row.map((dark, colIndex) =>
            dark ? (
              <rect
                key={`${rowIndex}-${colIndex}`}
                x={originX + colIndex * cellWidth}
                y={originY + rowIndex * cellHeight}
                width={cellWidth}
                height={cellHeight}
                rx={Math.min(cellWidth, cellHeight) * 0.22}
                fill={shape.fill}
                pointerEvents="none"
              />
            ) : null,
          ),
        )}
      {moduleShape === "dots" &&
        matrix.map((row, rowIndex) =>
          row.map((dark, colIndex) =>
            dark ? (
              <ellipse
                key={`${rowIndex}-${colIndex}`}
                cx={originX + (colIndex + 0.5) * cellWidth}
                cy={originY + (rowIndex + 0.5) * cellHeight}
                rx={cellWidth * 0.46}
                ry={cellHeight * 0.46}
                fill={shape.fill}
                pointerEvents="none"
              />
            ) : null,
          ),
        )}
    </>
  );
}

/** Renders wrapped text lines plus a transparent hit area for selection. */
function TextView({ shape }: { shape: TextShape }) {
  const layout = layoutText(shape);

  return (
    <>
      <rect
        x={shape.x}
        y={shape.y}
        width={layout.width}
        height={layout.height}
        fill="transparent"
      />
      {layout.lines.map((line, index) => (
        <text
          key={index}
          x={textLineX(shape, layout, index)}
          y={textLineY(shape, layout, index)}
          fill={shape.fill}
          fontFamily={shape.fontFamily}
          fontSize={shape.fontSize}
          fontWeight={shape.fontWeight}
          fontStyle={shape.fontStyle}
          xmlSpace="preserve"
          style={{ whiteSpace: "pre" }}
        >
          {line || " "}
        </text>
      ))}
    </>
  );
}

/**
 * Inline editing overlay for text layers. It is a real textarea positioned over
 * the artboard so typing, selection and shortcuts behave like native text.
 */
function TextEditor({
  shape,
  viewport,
  onDone,
}: {
  shape: TextShape;
  viewport: Viewport;
  onDone: () => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(shape.text);
  // A new box already has a creation checkpoint; re-editing existing copy needs
  // one so undo restores the original text.
  const checkpointed = useRef(shape.text === "");
  const doneRef = useRef(false);

  const finish = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone();
  };

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    textarea.focus();
    const end = textarea.value.length;
    textarea.setSelectionRange(end, end);
  }, []);

  const change = (next: string) => {
    const state = useEditorStore.getState();
    if (!checkpointed.current && next !== shape.text) {
      checkpointed.current = true;
      state.checkpoint();
    }

    setValue(next);
    state.updateShape(shape.id, { text: next });
  };

  const layout = layoutText({ ...shape, text: value });
  const zoom = viewport.zoom;
  const fontSize = Math.max(8, shape.fontSize * zoom);
  const lineHeight = Math.max(shape.lineHeight, 1) * fontSize;
  const artistic = shape.mode === "artistic";
  // Artistic text grows with the typed lines; the small extra width keeps the
  // caret visible without shifting centred or right-aligned text.
  const caretRoom = artistic ? fontSize * 0.4 : 0;
  const boxWidth = artistic
    ? Math.max(layout.width * zoom, fontSize * 0.5) + caretRoom
    : Math.max(shape.width * zoom, fontSize);
  const alignOffset = artistic
    ? shape.align === "center"
      ? -caretRoom / 2
      : shape.align === "right"
        ? -caretRoom
        : 0
    : 0;

  return (
    <textarea
      ref={textareaRef}
      value={value}
      wrap={artistic ? "off" : "soft"}
      onChange={(event) => change(event.target.value)}
      onBlur={finish}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finish();
          return;
        }

        // Enter makes a new line; Cmd/Ctrl+Enter commits the edit.
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          finish();
        }
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      spellCheck={false}
      placeholder="Type something…"
      aria-label="Edit text"
      className="absolute m-0 appearance-none border-0 bg-transparent p-0 outline-none"
      style={{
        left: viewport.x + shape.x * zoom + alignOffset,
        top: viewport.y + shape.y * zoom,
        width: boxWidth,
        height: Math.max(layout.height * zoom, lineHeight),
        fontFamily: shape.fontFamily,
        fontSize,
        fontWeight: shape.fontWeight,
        fontStyle: shape.fontStyle,
        lineHeight: `${lineHeight}px`,
        textAlign: shape.align,
        color: shape.fill === "transparent" ? "#1f2430" : shape.fill,
        caretColor: "#ff6b57",
        resize: "none",
        overflow: "hidden",
        whiteSpace: artistic ? "pre" : "pre-wrap",
        overflowWrap: artistic ? "normal" : "break-word",
        outline: "1px dashed rgba(255, 107, 87, 0.9)",
        outlineOffset: 2,
      }}
    />
  );
}

/**
 * Inline content editor for barcode and QR layers. Double-clicking a code on
 * the canvas lets its encoded data be rewritten without leaving the artboard.
 */
function CodeEditor({
  shape,
  viewport,
  onDone,
}: {
  shape: BarcodeShape | QrCodeShape;
  viewport: Viewport;
  onDone: () => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(shape.data);
  const checkpointed = useRef(false);
  const doneRef = useRef(false);

  const finish = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone();
  };

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    textarea.focus();
    const end = textarea.value.length;
    textarea.setSelectionRange(end, end);
  }, []);

  const change = (next: string) => {
    const state = useEditorStore.getState();
    if (!checkpointed.current && next !== shape.data) {
      checkpointed.current = true;
      state.checkpoint();
    }

    setValue(next);
    state.updateShape(shape.id, { data: next });
  };

  const zoom = viewport.zoom;
  const fontSize = Math.max(11, Math.min(18, 14 * zoom));

  return (
    <textarea
      ref={textareaRef}
      value={value}
      onChange={(event) => change(event.target.value)}
      onBlur={finish}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finish();
          return;
        }

        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          finish();
        }
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      spellCheck={false}
      placeholder={
        shape.type === "barcode" ? "Barcode content" : "Text or URL to encode"
      }
      aria-label={
        shape.type === "barcode" ? "Edit barcode content" : "Edit QR content"
      }
      className="absolute m-0 appearance-none rounded-md border-0 bg-white/95 p-2 text-zinc-900 outline-none"
      style={{
        left: viewport.x + shape.x * zoom,
        top: viewport.y + shape.y * zoom,
        width: Math.max(shape.width * zoom, 160),
        height: Math.max(shape.height * zoom, 56),
        fontFamily: CODE_FONT_FAMILY,
        fontSize,
        lineHeight: 1.35,
        resize: "none",
        overflow: "auto",
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
        outline: "1px dashed rgba(255, 107, 87, 0.9)",
        outlineOffset: 2,
      }}
    />
  );
}

function SelectionOutline({ shape, zoom }: { shape: Shape; zoom: number }) {
  const bounds = shapeBounds(shape);

  return (
    <rect
      x={bounds.x}
      y={bounds.y}
      width={bounds.width}
      height={bounds.height}
      fill="none"
      stroke="#ff6b57"
      strokeWidth={1.5 / zoom}
      strokeDasharray={`${5 / zoom} ${4 / zoom}`}
      pointerEvents="none"
    />
  );
}

function SelectionOverlay({
  shape,
  zoom,
  onResizeStart,
  onLineEndStart,
}: {
  shape: Shape;
  zoom: number;
  onResizeStart: (
    event: ReactPointerEvent<SVGGElement>,
    handle: Handle,
  ) => void;
  onLineEndStart: (
    event: ReactPointerEvent<SVGGElement>,
    endpoint: "start" | "end",
    shape: LineShape,
  ) => void;
}) {
  const bounds = shapeBounds(shape);
  const lineWidth = 1.5 / zoom;
  const handleSize = 9 / zoom;
  const hitSize = 22 / zoom;
  const accent = "#ff6b57";

  if (shape.type === "line") {
    return (
      <g data-selection-overlay="">
        <rect
          x={bounds.x}
          y={bounds.y}
          width={bounds.width}
          height={bounds.height}
          fill="none"
          stroke={accent}
          strokeWidth={lineWidth}
          strokeDasharray={`${5 / zoom} ${4 / zoom}`}
          pointerEvents="none"
        />
        {(
          [
            { endpoint: "start", x: shape.x1, y: shape.y1 },
            { endpoint: "end", x: shape.x2, y: shape.y2 },
          ] as const
        ).map((point) => (
          <g
            key={point.endpoint}
            style={{ cursor: "crosshair" }}
            onPointerDown={(event) =>
              onLineEndStart(event, point.endpoint, shape)
            }
          >
            <circle
              cx={point.x}
              cy={point.y}
              r={hitSize / 2}
              fill="transparent"
            />
            <circle
              cx={point.x}
              cy={point.y}
              r={handleSize / 2}
              fill="#ffffff"
              stroke={accent}
              strokeWidth={lineWidth}
              pointerEvents="none"
            />
          </g>
        ))}
      </g>
    );
  }

  const handles: { handle: Handle; x: number; y: number }[] = [
    { handle: "nw", x: bounds.x, y: bounds.y },
    { handle: "n", x: bounds.x + bounds.width / 2, y: bounds.y },
    { handle: "ne", x: bounds.x + bounds.width, y: bounds.y },
    { handle: "e", x: bounds.x + bounds.width, y: bounds.y + bounds.height / 2 },
    { handle: "se", x: bounds.x + bounds.width, y: bounds.y + bounds.height },
    {
      handle: "s",
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height,
    },
    { handle: "sw", x: bounds.x, y: bounds.y + bounds.height },
    { handle: "w", x: bounds.x, y: bounds.y + bounds.height / 2 },
  ];

  return (
    <g data-selection-overlay="">
      <rect
        x={bounds.x}
        y={bounds.y}
        width={Math.max(bounds.width, 0)}
        height={Math.max(bounds.height, 0)}
        fill="none"
        stroke={accent}
        strokeWidth={lineWidth}
        pointerEvents="none"
      />

      {shape.type === "path" &&
        shape.nodes.map((node, index) => (
          <circle
            key={index}
            cx={node.x}
            cy={node.y}
            r={3.5 / zoom}
            fill="#ffffff"
            stroke={accent}
            strokeWidth={lineWidth}
            pointerEvents="none"
          />
        ))}

      {handles.map((point) => (
        <g
          key={point.handle}
          style={{ cursor: HANDLE_CURSORS[point.handle] }}
          onPointerDown={(event) =>
            onResizeStart(event, point.handle)
          }
        >
          <rect
            x={point.x - hitSize / 2}
            y={point.y - hitSize / 2}
            width={hitSize}
            height={hitSize}
            fill="transparent"
          />
          <rect
            x={point.x - handleSize / 2}
            y={point.y - handleSize / 2}
            width={handleSize}
            height={handleSize}
            fill="#ffffff"
            stroke={accent}
            strokeWidth={lineWidth}
            rx={1.5 / zoom}
            pointerEvents="none"
          />
        </g>
      ))}
    </g>
  );
}

function selectionHandles(bounds: Bounds): { handle: Handle; x: number; y: number }[] {
  return [
    { handle: "nw", x: bounds.x, y: bounds.y },
    { handle: "n", x: bounds.x + bounds.width / 2, y: bounds.y },
    { handle: "ne", x: bounds.x + bounds.width, y: bounds.y },
    { handle: "e", x: bounds.x + bounds.width, y: bounds.y + bounds.height / 2 },
    { handle: "se", x: bounds.x + bounds.width, y: bounds.y + bounds.height },
    {
      handle: "s",
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height,
    },
    { handle: "sw", x: bounds.x, y: bounds.y + bounds.height },
    { handle: "w", x: bounds.x, y: bounds.y + bounds.height / 2 },
  ];
}

/**
 * Selection frame for two or more layers. Each layer keeps a faint outline so
 * it is clear what the combined resize box will transform.
 */
function MultiSelectionOverlay({
  shapes,
  zoom,
  interactive,
  onResizeStart,
}: {
  shapes: Shape[];
  zoom: number;
  interactive: boolean;
  onResizeStart: (
    event: ReactPointerEvent<SVGGElement>,
    handle: Handle,
  ) => void;
}) {
  const bounds = unionBounds(shapes);
  if (!bounds) return null;

  const accent = "#ff6b57";
  const lineWidth = 1.5 / zoom;
  const handleSize = 9 / zoom;
  const hitSize = 22 / zoom;

  return (
    <g data-selection-overlay="">
      {shapes.map((shape) => {
        const shapeBox = shapeBounds(shape);

        return (
          <rect
            key={shape.id}
            x={shapeBox.x}
            y={shapeBox.y}
            width={Math.max(shapeBox.width, 0)}
            height={Math.max(shapeBox.height, 0)}
            fill="none"
            stroke={accent}
            strokeOpacity={0.45}
            strokeWidth={lineWidth}
            strokeDasharray={`${4 / zoom} ${4 / zoom}`}
            pointerEvents="none"
          />
        );
      })}

      <rect
        x={bounds.x}
        y={bounds.y}
        width={Math.max(bounds.width, 0)}
        height={Math.max(bounds.height, 0)}
        fill="none"
        stroke={accent}
        strokeWidth={lineWidth}
        pointerEvents="none"
      />

      {interactive &&
        selectionHandles(bounds).map((point) => (
          <g
            key={point.handle}
            style={{ cursor: HANDLE_CURSORS[point.handle] }}
            onPointerDown={(event) => onResizeStart(event, point.handle)}
          >
            <rect
              x={point.x - hitSize / 2}
              y={point.y - hitSize / 2}
              width={hitSize}
              height={hitSize}
              fill="transparent"
            />
            <rect
              x={point.x - handleSize / 2}
              y={point.y - handleSize / 2}
              width={handleSize}
              height={handleSize}
              fill="#ffffff"
              stroke={accent}
              strokeWidth={lineWidth}
              rx={1.5 / zoom}
              pointerEvents="none"
            />
          </g>
        ))}
    </g>
  );
}

function MarqueePreview({
  draft,
  zoom,
}: {
  draft: { start: Point; current: Point };
  zoom: number;
}) {
  const bounds = rectFromPoints(draft.start, draft.current);

  return (
    <rect
      x={bounds.x}
      y={bounds.y}
      width={bounds.width}
      height={bounds.height}
      fill="#ff6b57"
      fillOpacity={0.08}
      stroke="#ff6b57"
      strokeWidth={1.5 / zoom}
      strokeDasharray={`${5 / zoom} ${4 / zoom}`}
      pointerEvents="none"
    />
  );
}

/** Artboard and layer alignment guides shown while snapping is active. */
function SnapGuidesView({
  guides,
  artboard,
  zoom,
}: {
  guides: SnapGuides;
  artboard: { width: number; height: number };
  zoom: number;
}) {
  const color = "#f472b6";
  const lineWidth = 1 / zoom;
  const dash = `${4 / zoom} ${4 / zoom}`;
  const bleed = 24 / zoom;

  return (
    <g pointerEvents="none">
      {guides.x.map((x) => (
        <line
          key={`x-${x}`}
          x1={x}
          y1={-bleed}
          x2={x}
          y2={artboard.height + bleed}
          stroke={color}
          strokeWidth={lineWidth}
          strokeDasharray={dash}
        />
      ))}
      {guides.y.map((y) => (
        <line
          key={`y-${y}`}
          x1={-bleed}
          y1={y}
          x2={artboard.width + bleed}
          y2={y}
          stroke={color}
          strokeWidth={lineWidth}
          strokeDasharray={dash}
        />
      ))}
    </g>
  );
}

function DraftPreview({
  draft,
  zoom,
  fill,
  stroke,
}: {
  draft: Draft;
  zoom: number;
  fill: string;
  stroke: string;
}) {
  const accent = stroke;
  const lineWidth = 1.5 / zoom;
  const dash = `${6 / zoom} ${4 / zoom}`;

  if (draft.type === "line") {
    return (
      <line
        x1={draft.start.x}
        y1={draft.start.y}
        x2={draft.current.x}
        y2={draft.current.y}
        stroke={accent}
        strokeWidth={lineWidth}
        strokeDasharray={dash}
        strokeLinecap="round"
        pointerEvents="none"
      />
    );
  }

  const bounds = rectFromPoints(draft.start, draft.current);

  if (draft.type === "polygon" || draft.type === "star") {
    const nodes =
      draft.type === "polygon"
        ? polygonNodes(bounds, POLYGON_SIDES)
        : starNodes(bounds, STAR_POINTS);

    return (
      <path
        d={buildPathD(nodes, true)}
        fill={fill}
        fillOpacity={0.16}
        stroke={accent}
        strokeWidth={lineWidth}
        strokeDasharray={dash}
        strokeLinejoin="round"
        pointerEvents="none"
      />
    );
  }

  if (draft.type === "ellipse") {
    return (
      <ellipse
        cx={bounds.x + bounds.width / 2}
        cy={bounds.y + bounds.height / 2}
        rx={bounds.width / 2}
        ry={bounds.height / 2}
        fill={fill}
        fillOpacity={0.16}
        stroke={accent}
        strokeWidth={lineWidth}
        strokeDasharray={dash}
        pointerEvents="none"
      />
    );
  }

  return (
    <rect
      x={bounds.x}
      y={bounds.y}
      width={bounds.width}
      height={bounds.height}
      fill={fill}
      fillOpacity={0.16}
      stroke={accent}
      strokeWidth={lineWidth}
      strokeDasharray={dash}
      pointerEvents="none"
    />
  );
}

function PenPreview({
  draft,
  zoom,
  stroke,
}: {
  draft: PenDraft;
  zoom: number;
  stroke: string;
}) {
  const accent = stroke;
  const lineWidth = 1.5 / zoom;
  const anchor = 4 / zoom;
  const nodes = draft.nodes;
  const previewNodes = draft.hover
    ? [...nodes, { x: draft.hover.x, y: draft.hover.y }]
    : nodes;

  return (
    <g pointerEvents="none">
      {previewNodes.length > 1 && (
        <path
          d={buildPathD(previewNodes, false)}
          fill="none"
          stroke={accent}
          strokeWidth={lineWidth}
          strokeDasharray={`${6 / zoom} ${4 / zoom}`}
          strokeLinecap="round"
        />
      )}

      {nodes.map((node, index) => (
        <g key={index}>
          {node.inX !== undefined &&
            node.inY !== undefined &&
            (node.inX !== node.x || node.inY !== node.y) && (
              <>
                <line
                  x1={node.x}
                  y1={node.y}
                  x2={node.inX}
                  y2={node.inY}
                  stroke={accent}
                  strokeWidth={lineWidth}
                  opacity={0.6}
                />
                <circle
                  cx={node.inX}
                  cy={node.inY}
                  r={anchor * 0.65}
                  fill={accent}
                />
              </>
            )}

          {node.outX !== undefined &&
            node.outY !== undefined &&
            (node.outX !== node.x || node.outY !== node.y) && (
              <>
                <line
                  x1={node.x}
                  y1={node.y}
                  x2={node.outX}
                  y2={node.outY}
                  stroke={accent}
                  strokeWidth={lineWidth}
                  opacity={0.6}
                />
                <circle
                  cx={node.outX}
                  cy={node.outY}
                  r={anchor * 0.65}
                  fill={accent}
                />
              </>
            )}

          <circle
            cx={node.x}
            cy={node.y}
            r={index === 0 ? anchor : anchor * 0.8}
            fill={index === 0 ? accent : "#ffffff"}
            stroke={accent}
            strokeWidth={lineWidth}
          />
        </g>
      ))}
    </g>
  );
}

function PencilPreview({
  draft,
  zoom,
  stroke,
}: {
  draft: PencilDraft;
  zoom: number;
  stroke: string;
}) {
  if (draft.points.length === 0) return null;

  return (
    <path
      d={buildPathD(
        draft.points.map((point) => ({ x: point.x, y: point.y })),
        false,
      )}
      fill="none"
      stroke={stroke}
      strokeWidth={Math.max(3, 2 / zoom)}
      strokeLinecap="round"
      strokeLinejoin="round"
      pointerEvents="none"
    />
  );
}

/** Axis-aligned bounds of a list of world-space points. */
function boundsOfPoints(points: Point[]): Bounds | null {
  if (points.length === 0) return null;

  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;

  for (const point of points) {
    left = Math.min(left, point.x);
    top = Math.min(top, point.y);
    right = Math.max(right, point.x);
    bottom = Math.max(bottom, point.y);
  }

  return {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

/**
 * Floating W × H readout shown on the canvas while drawing a shape and for the
 * current selection. Positioned below the bounds, flipping above near the
 * bottom edge and clamped horizontally so it stays inside the workspace.
 */
function SizeBadge({
  bounds,
  viewport,
  viewportSize,
  unit,
}: {
  bounds: Bounds;
  viewport: Viewport;
  viewportSize: { width: number; height: number };
  unit: Unit;
}) {
  const topLeft = worldToScreen({ x: bounds.x, y: bounds.y }, viewport);
  const width = bounds.width * viewport.zoom;
  const height = bounds.height * viewport.zoom;

  const margin = 8;
  const badgeHeight = 24;
  const halfWidth = 88;
  const centerX = topLeft.x + width / 2;
  const upperLeft = Math.max(halfWidth, viewportSize.width - halfWidth);
  const left = clamp(
    centerX,
    Math.min(halfWidth, upperLeft),
    upperLeft,
  );

  const bottom = topLeft.y + height;
  const fitsBelow = bottom + margin + badgeHeight <= viewportSize.height;
  const fitsAbove = topLeft.y - margin - badgeHeight >= 0;

  let top: number;
  let transform: string;
  if (fitsBelow) {
    top = bottom + margin;
    transform = "translate(-50%, 0)";
  } else if (fitsAbove) {
    top = topLeft.y - margin;
    transform = "translate(-50%, -100%)";
  } else {
    top = clamp(
      bottom + margin,
      margin,
      Math.max(margin, viewportSize.height - badgeHeight - margin),
    );
    transform = "translate(-50%, 0)";
  }

  return (
    <div
      aria-label="Object size"
      className="pointer-events-none absolute z-10 select-none whitespace-nowrap rounded-md border border-[#ff6b57]/35 bg-[#111318]/95 px-1.5 py-1 text-[10px] font-medium tabular-nums text-zinc-100 shadow-lg shadow-black/40"
      style={{ left, top, transform }}
    >
      {formatSizeLabel(bounds.width, bounds.height, unit)}
    </div>
  );
}
