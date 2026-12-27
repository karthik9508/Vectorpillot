"use client";

import {
  useMemo,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  AlignCenter,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  AlignHorizontalSpaceBetween,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalSpaceBetween,
  Barcode,
  ChevronDown,
  ChevronRight,
  Circle,
  Eye,
  EyeOff,
  Frame,
  Group as GroupIcon,
  Image as ImageIcon,
  Italic,
  LayoutGrid,
  PenTool,
  Plus,
  QrCode,
  Slash,
  Sparkles,
  Square,
  Trash2,
  Type,
  Ungroup,
  type LucideIcon,
} from "lucide-react";
import {
  ALIGN_SHORTCUT_LABELS,
  type AlignMode,
  type DistributeAxis,
} from "@/lib/editor/arrange";
import {
  BARCODE_FORMATS,
  QR_ERROR_CORRECTION_OPTIONS,
  QR_MODULE_SHAPES,
  barcodeFormatOption,
  barcodeGeometry,
  qrGeometry,
} from "@/lib/editor/codes";
import {
  clamp,
  geometryPatch,
  resizeShapeToBounds,
  round,
  shapeBounds,
  translateShape,
  unionBounds,
} from "@/lib/editor/geometry";
import {
  DEFAULT_FILL,
  DEFAULT_STROKE,
  SHAPE_LABELS,
} from "@/lib/editor/factories";
import {
  findPagePreset,
  formatSizeLabel,
  formatUnitValue,
  fromUnitValue,
  type Unit,
} from "@/lib/editor/page-presets";
import {
  useEditorStore,
} from "@/lib/editor/store";
import {
  fontLabelForStack,
  useFontStore,
} from "@/lib/editor/fonts";
import {
  FONT_CATEGORY_LABELS,
  TEXT_FONT_OPTIONS,
  layoutText,
  type FontCategory,
} from "@/lib/editor/text";
import type {
  BarcodeFormat,
  BarcodeShape,
  Group,
  PathShape,
  QrCodeShape,
  QrErrorCorrection,
  Shape,
  ShapePatch,
  ShapeType,
  TextAlign,
  TextMode,
  TextShape,
} from "@/lib/editor/types";
import { useContextMenuStore } from "@/lib/ui/context-menu";
import { useUiStore } from "@/lib/ui/store";
import { ColorSwatches } from "./color-swatches";
import { ImageTracePanel } from "./image-trace-panel";
import { PagesPanel } from "./pages-panel";

const SHAPE_ICONS: Record<ShapeType, LucideIcon> = {
  rect: Square,
  ellipse: Circle,
  line: Slash,
  path: PenTool,
  image: ImageIcon,
  text: Type,
  barcode: Barcode,
  qr: QrCode,
};

const SHORTCUTS: [string, string][] = [
  ["V", "Select tool"],
  ["H", "Pan tool"],
  ["R", "Rectangle"],
  ["O", "Ellipse"],
  ["L", "Line"],
  ["Y", "Polygon"],
  ["S", "Star"],
  ["P", "Pen tool"],
  ["N", "Pencil"],
  ["T", "Text"],
  ["B", "Barcode"],
  ["Q", "QR code"],
  ["Enter", "Finish pen path"],
  ["Space", "Pan canvas"],
  ["Shift-click", "Add to selection"],
  ["T / B / C / V", "Align selected: top / bottom / center / middle"],
  ["Ctrl/⌘ G", "Group selection"],
  ["Ctrl/⌘ ⇧ G", "Ungroup selection"],
  ["Ctrl/⌘ C / X / V", "Copy, cut, paste"],
  ["Ctrl/⌘ D", "Duplicate selection"],
  ["Ctrl/⌘ A", "Select all layers"],
  ["Ctrl/⌘ [ / ]", "Send back / bring forward"],
  ["Right-click", "Canvas & layer actions"],
  ["Ctrl/⌘ S", "Save design"],
  ["Ctrl/⌘ O", "Open document"],
  ["Ctrl/⌘ Z", "Undo"],
  ["Ctrl+Enter", "Run AI prompt"],
  ["0", "Fit artboard"],
  ["1", "Actual size"],
];

export function Inspector() {
  const shapes = useEditorStore((state) => state.shapes);
  const selectedIds = useEditorStore((state) => state.selectedIds);
  const shapeCount = shapes.length;
  const selectedShapes = useMemo(
    () => shapes.filter((shape) => selectedIds.includes(shape.id)),
    [shapes, selectedIds],
  );
  const single = selectedShapes.length === 1 ? selectedShapes[0] : null;
  const multiple = selectedShapes.length > 1;

  return (
    <aside
      aria-label="Inspector"
      className="flex w-72 shrink-0 flex-col border-l border-white/5 bg-[#111318]"
    >
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-white/5 px-4">
        <h2 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-400">
          {single || multiple ? (multiple ? "Selection" : "Properties") : "Document"}
        </h2>
        <span className="text-[10px] text-zinc-600">
          {single
            ? SHAPE_LABELS[single.type]
            : multiple
              ? `${selectedShapes.length} layers`
              : `${shapeCount} ${shapeCount === 1 ? "layer" : "layers"}`}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-6">
        <PagesPanel />
        {single ? (
          <PropertiesPanel shape={single} />
        ) : multiple ? (
          <MultiSelectionPanel shapes={selectedShapes} />
        ) : (
          <DocumentPanel />
        )}
        <LayersPanel />
      </div>
    </aside>
  );
}

function PropertiesPanel({ shape }: { shape: Shape }) {
  const updateShape = useEditorStore((state) => state.updateShape);
  const checkpoint = useEditorStore((state) => state.checkpoint);
  const deleteSelected = useEditorStore((state) => state.deleteSelected);
  const alignSelected = useEditorStore((state) => state.alignSelected);
  const ungroupSelected = useEditorStore((state) => state.ungroupSelected);
  const groups = useEditorStore((state) => state.groups);

  const group = shape.groupId
    ? (groups.find((item) => item.id === shape.groupId) ?? null)
    : null;

  const commit = (patch: ShapePatch) => {
    const current = shape as unknown as Record<string, unknown>;
    const changed = Object.entries(patch).some(
      ([key, value]) => current[key] !== value,
    );
    if (!changed) return;

    checkpoint();
    updateShape(shape.id, patch);
  };

  const live = (patch: ShapePatch) => updateShape(shape.id, patch);

  return (
    <div>
      <div className="border-b border-white/5 px-4 py-3">
        <input
          value={shape.name}
          onFocus={checkpoint}
          onChange={(event) => updateShape(shape.id, { name: event.target.value })}
          aria-label="Layer name"
          spellCheck={false}
          className="w-full rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-sm font-medium text-zinc-100 outline-none transition-colors hover:border-white/10 focus:border-[#ff6b57]/60 focus:bg-white/[0.03]"
        />
        <p className="mt-0.5 px-1.5 text-[10px] text-zinc-600">
          {SHAPE_LABELS[shape.type]} layer
          {group ? ` · ${group.name}` : ""}
        </p>
      </div>

      <Section title="Layout">
        {shape.type === "line" ? (
          <div className="grid grid-cols-2 gap-2">
            <LengthField
              label="X1"
              value={shape.x1}
              onCommit={(value) => commit({ x1: value })}
            />
            <LengthField
              label="Y1"
              value={shape.y1}
              onCommit={(value) => commit({ y1: value })}
            />
            <LengthField
              label="X2"
              value={shape.x2}
              onCommit={(value) => commit({ x2: value })}
            />
            <LengthField
              label="Y2"
              value={shape.y2}
              onCommit={(value) => commit({ y2: value })}
            />
          </div>
        ) : shape.type === "path" ? (
          <PathLayout shape={shape} commit={commit} />
        ) : shape.type === "text" ? (
          <TextLayout shape={shape} commit={commit} />
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <LengthField
              label="X"
              value={shape.x}
              onCommit={(value) => commit({ x: value })}
            />
            <LengthField
              label="Y"
              value={shape.y}
              onCommit={(value) => commit({ y: value })}
            />
            <LengthField
              label="W"
              value={shape.width}
              onCommit={(value) => commit({ width: Math.max(1, value) })}
            />
            <LengthField
              label="H"
              value={shape.height}
              onCommit={(value) => commit({ height: Math.max(1, value) })}
            />
          </div>
        )}
      </Section>

      <Section title="Align to page">
        <AlignControls onAlign={alignSelected} />
        {group && (
          <button
            type="button"
            onClick={ungroupSelected}
            className="mt-1 flex w-full items-center justify-center gap-2 rounded-lg border border-white/5 bg-white/[0.03] px-3 py-1.5 text-[11px] text-zinc-300 transition-colors hover:border-white/10 hover:bg-white/[0.07] hover:text-white"
          >
            <Ungroup className="size-3.5" strokeWidth={1.75} />
            Ungroup {group.name}
          </button>
        )}
      </Section>

      {shape.type === "text" && (
        <TextProperties
          shape={shape}
          commit={commit}
          live={live}
          checkpoint={checkpoint}
        />
      )}

      {shape.type === "barcode" && (
        <BarcodeProperties
          shape={shape}
          commit={commit}
          live={live}
          checkpoint={checkpoint}
        />
      )}

      {shape.type === "qr" && (
        <QrProperties
          shape={shape}
          commit={commit}
          live={live}
          checkpoint={checkpoint}
        />
      )}

      {shape.type === "image" && (
        <Section title="Image trace">
          <ImageTracePanel key={shape.id} shape={shape} />
        </Section>
      )}

      <Section title="Appearance">
        {shape.type === "image" ? (
          <p className="text-[11px] leading-relaxed text-zinc-500">
            {shape.naturalWidth} × {shape.naturalHeight} px source. Resize the
            layer freely — VectorPilot keeps the original pixels.
          </p>
        ) : (
          <>
            {shape.type !== "line" && (
              <ColorField
                label={
                  shape.type === "text"
                    ? "Text color"
                    : shape.type === "barcode"
                      ? "Bar color"
                      : shape.type === "qr"
                        ? "Module color"
                        : "Fill"
                }
                value={shape.fill}
                onLiveChange={(fill) => live({ fill })}
                onFocus={checkpoint}
              />
            )}

            {shape.type !== "text" && (
              <>
                <ColorField
                  label="Stroke"
                  value={shape.stroke}
                  onLiveChange={(stroke) => live({ stroke })}
                  onFocus={checkpoint}
                />

                <div className="grid grid-cols-2 gap-2">
                  <NumberField
                    label="Width"
                    value={shape.strokeWidth}
                    onCommit={(value) =>
                      commit({ strokeWidth: Math.max(0, value) })
                    }
                  />
                  {shape.type === "rect" && (
                    <NumberField
                      label="Radius"
                      value={shape.radius}
                      onCommit={(value) =>
                        commit({ radius: Math.max(0, value) })
                      }
                    />
                  )}
                </div>
              </>
            )}

            {shape.type === "path" && (
              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 text-[11px] text-zinc-400">
                  <input
                    type="checkbox"
                    checked={shape.closed}
                    onChange={(event) =>
                      commit({ closed: event.target.checked })
                    }
                    aria-label="Close path"
                    className="size-3.5 accent-[#ff6b57]"
                  />
                  Closed path
                </label>
                <span className="text-[10px] text-zinc-600">
                  {shape.nodes.length} anchors
                </span>
              </div>
            )}
          </>
        )}

        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-zinc-400">Opacity</span>
            <span className="tabular-nums text-zinc-300">
              {Math.round(shape.opacity * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(shape.opacity * 100)}
            onFocus={checkpoint}
            onChange={(event) =>
              live({ opacity: Number(event.target.value) / 100 })
            }
            aria-label="Opacity"
            className="w-full accent-[#ff6b57]"
          />
        </div>
      </Section>

      <div className="px-4 py-4">
        <button
          type="button"
          onClick={deleteSelected}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2 text-[11px] font-medium text-red-300 transition-colors hover:border-red-500/30 hover:bg-red-500/10"
        >
          <Trash2 className="size-3.5" strokeWidth={1.75} />
          Delete layer
        </button>
      </div>
    </div>
  );
}

const ALIGN_CONTROLS: {
  mode: AlignMode;
  label: string;
  icon: LucideIcon;
}[] = [
  {
    mode: "left",
    label: "Align left",
    icon: AlignHorizontalJustifyStart,
  },
  {
    mode: "hcenter",
    label: "Align horizontal centers",
    icon: AlignHorizontalJustifyCenter,
  },
  {
    mode: "right",
    label: "Align right",
    icon: AlignHorizontalJustifyEnd,
  },
  {
    mode: "top",
    label: "Align top",
    icon: AlignVerticalJustifyStart,
  },
  {
    mode: "vcenter",
    label: "Align vertical centers",
    icon: AlignVerticalJustifyCenter,
  },
  {
    mode: "bottom",
    label: "Align bottom",
    icon: AlignVerticalJustifyEnd,
  },
];

const DISTRIBUTE_CONTROLS: {
  axis: DistributeAxis;
  label: string;
  icon: LucideIcon;
}[] = [
  {
    axis: "horizontal",
    label: "Distribute horizontally",
    icon: AlignHorizontalSpaceBetween,
  },
  {
    axis: "vertical",
    label: "Distribute vertically",
    icon: AlignVerticalSpaceBetween,
  },
];

function AlignControls({
  onAlign,
}: {
  onAlign: (mode: AlignMode) => void;
}) {
  return (
    <div className="grid grid-cols-6 gap-1">
      {ALIGN_CONTROLS.map((control) => {
        const Icon = control.icon;
        const shortcut = ALIGN_SHORTCUT_LABELS[control.mode];
        const label = shortcut
          ? `${control.label} (${shortcut})`
          : control.label;

        return (
          <button
            key={control.mode}
            type="button"
            onClick={() => onAlign(control.mode)}
            title={label}
            aria-label={label}
            className="grid h-8 place-items-center rounded-lg border border-white/5 bg-white/[0.02] text-zinc-400 transition-colors hover:border-white/10 hover:bg-white/[0.07] hover:text-white"
          >
            <Icon className="size-4" strokeWidth={1.75} />
          </button>
        );
      })}
    </div>
  );
}

function MultiSelectionPanel({ shapes }: { shapes: Shape[] }) {
  const bounds = unionBounds(shapes);
  const unit = useEditorStore((state) => state.unit);
  const groups = useEditorStore((state) => state.groups);
  const alignSelected = useEditorStore((state) => state.alignSelected);
  const distributeSelected = useEditorStore(
    (state) => state.distributeSelected,
  );
  const groupSelected = useEditorStore((state) => state.groupSelected);
  const ungroupSelected = useEditorStore((state) => state.ungroupSelected);
  const deleteSelected = useEditorStore((state) => state.deleteSelected);
  const updateShapes = useEditorStore((state) => state.updateShapes);
  const checkpoint = useEditorStore((state) => state.checkpoint);

  const fillShapes = shapes.filter(
    (shape) => shape.type !== "line" && shape.type !== "image",
  );
  const strokeShapes = shapes.filter(
    (shape) => shape.type !== "text" && shape.type !== "image",
  );
  const sharedFill =
    fillShapes.length > 0 &&
    fillShapes.every((shape) => shape.fill === fillShapes[0].fill)
      ? fillShapes[0].fill
      : DEFAULT_FILL;
  const sharedStroke =
    strokeShapes.length > 0 &&
    strokeShapes.every((shape) => shape.stroke === strokeShapes[0].stroke)
      ? strokeShapes[0].stroke
      : DEFAULT_STROKE;

  const updateColor = (
    targets: Shape[],
    patch: Pick<ShapePatch, "fill" | "stroke">,
  ) => {
    if (targets.length === 0) return;
    updateShapes(targets.map((shape) => ({ id: shape.id, patch })));
  };

  const groupNames = Array.from(
    new Set(
      shapes
        .map((shape) => shape.groupId)
        .filter((groupId): groupId is string => Boolean(groupId)),
    ),
  )
    .map((groupId) => groups.find((group) => group.id === groupId)?.name)
    .filter((name): name is string => Boolean(name));

  return (
    <div>
      <div className="border-b border-white/5 px-4 py-3">
        <p className="text-sm font-medium text-zinc-100">
          {shapes.length} layers selected
        </p>
        {bounds && (
          <p className="mt-0.5 px-0.5 text-[10px] tabular-nums text-zinc-600">
            X {formatUnitValue(bounds.x, unit)} · Y{" "}
            {formatUnitValue(bounds.y, unit)} · W{" "}
            {formatUnitValue(bounds.width, unit)} · H{" "}
            {formatUnitValue(bounds.height, unit)} {unit}
          </p>
        )}
        {groupNames.length > 0 && (
          <p className="mt-1 px-0.5 text-[10px] text-zinc-500">
            Grouped in {groupNames.join(", ")}
          </p>
        )}
      </div>

      {(fillShapes.length > 0 || strokeShapes.length > 0) && (
        <Section title="Color">
          {fillShapes.length > 0 && (
            <ColorField
              label="Fill"
              value={sharedFill}
              onLiveChange={(fill) => updateColor(fillShapes, { fill })}
              onFocus={checkpoint}
            />
          )}
          {strokeShapes.length > 0 && (
            <ColorField
              label="Stroke"
              value={sharedStroke}
              onLiveChange={(stroke) => updateColor(strokeShapes, { stroke })}
              onFocus={checkpoint}
            />
          )}
          <p className="text-[10px] leading-relaxed text-zinc-500">
            Colors apply to every matching layer in the selection, including
            grouped common designs.
          </p>
        </Section>
      )}

      <Section title="Align">
        <p className="text-[10px] leading-relaxed text-zinc-500">
          Layers align to the combined selection bounds.
        </p>
        <AlignControls onAlign={alignSelected} />
      </Section>

      <Section title="Distribute">
        <div className="grid grid-cols-2 gap-1">
          {DISTRIBUTE_CONTROLS.map((control) => {
            const Icon = control.icon;

            return (
              <button
                key={control.axis}
                type="button"
                onClick={() => distributeSelected(control.axis)}
                disabled={shapes.length < 3}
                title={control.label}
                aria-label={control.label}
                className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-white/5 bg-white/[0.02] text-[10px] font-medium text-zinc-400 transition-colors hover:border-white/10 hover:bg-white/[0.07] hover:text-white disabled:pointer-events-none disabled:opacity-30"
              >
                <Icon className="size-3.5" strokeWidth={1.75} />
                {control.axis === "horizontal" ? "Horizontal" : "Vertical"}
              </button>
            );
          })}
        </div>
        <p className="text-[10px] leading-relaxed text-zinc-500">
          {shapes.length < 3
            ? "Select three or more layers to distribute them evenly."
            : "The outer layers stay fixed; the rest are spaced evenly."}
        </p>
      </Section>

      <Section title="Group">
        <div className="grid grid-cols-2 gap-1">
          <button
            type="button"
            onClick={groupSelected}
            disabled={shapes.length < 2}
            className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-white/5 bg-white/[0.02] text-[10px] font-medium text-zinc-300 transition-colors hover:border-white/10 hover:bg-white/[0.07] hover:text-white disabled:pointer-events-none disabled:opacity-30"
          >
            <GroupIcon className="size-3.5" strokeWidth={1.75} />
            Group
          </button>
          <button
            type="button"
            onClick={ungroupSelected}
            disabled={groupNames.length === 0}
            className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-white/5 bg-white/[0.02] text-[10px] font-medium text-zinc-300 transition-colors hover:border-white/10 hover:bg-white/[0.07] hover:text-white disabled:pointer-events-none disabled:opacity-30"
          >
            <Ungroup className="size-3.5" strokeWidth={1.75} />
            Ungroup
          </button>
        </div>
        <p className="text-[10px] leading-relaxed text-zinc-500">
          Grouped layers move, resize and align together.
        </p>
      </Section>

      <div className="px-4 py-4">
        <button
          type="button"
          onClick={deleteSelected}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2 text-[11px] font-medium text-red-300 transition-colors hover:border-red-500/30 hover:bg-red-500/10"
        >
          <Trash2 className="size-3.5" strokeWidth={1.75} />
          Delete {shapes.length} layers
        </button>
      </div>
    </div>
  );
}

function PathLayout({
  shape,
  commit,
}: {
  shape: PathShape;
  commit: (patch: ShapePatch) => void;
}) {
  const bounds = shapeBounds(shape);

  return (
    <div className="grid grid-cols-2 gap-2">
      <LengthField
        label="X"
        value={bounds.x}
        onCommit={(value) =>
          commit(
            geometryPatch(translateShape(shape, value - bounds.x, 0)),
          )
        }
      />
      <LengthField
        label="Y"
        value={bounds.y}
        onCommit={(value) =>
          commit(
            geometryPatch(translateShape(shape, 0, value - bounds.y)),
          )
        }
      />
      <LengthField
        label="W"
        value={bounds.width}
        onCommit={(value) =>
          commit(
            resizeShapeToBounds(shape, {
              ...bounds,
              width: Math.max(1, value),
            }),
          )
        }
      />
      <LengthField
        label="H"
        value={bounds.height}
        onCommit={(value) =>
          commit(
            resizeShapeToBounds(shape, {
              ...bounds,
              height: Math.max(1, value),
            }),
          )
        }
      />
    </div>
  );
}

function TextLayout({
  shape,
  commit,
}: {
  shape: TextShape;
  commit: (patch: ShapePatch) => void;
}) {
  const bounds = shapeBounds(shape);
  const unit = useEditorStore((state) => state.unit);
  const artistic = shape.mode === "artistic";

  return (
    <div className="grid grid-cols-2 gap-2">
      <LengthField
        label="X"
        value={shape.x}
        onCommit={(value) => commit({ x: value })}
      />
      <LengthField
        label="Y"
        value={shape.y}
        onCommit={(value) => commit({ y: value })}
      />
      {artistic ? (
        <DerivedField
          label="W"
          value={bounds.width}
          unit={unit}
          title="Artistic text width follows its content"
        />
      ) : (
        <LengthField
          label="W"
          value={shape.width}
          onCommit={(value) => commit({ width: Math.max(24, value) })}
        />
      )}
      <DerivedField
        label="H"
        value={bounds.height}
        unit={unit}
        title={
          artistic
            ? "Artistic text height follows its lines"
            : "Height follows the wrapped text"
        }
      />
    </div>
  );
}

const TEXT_MODES: {
  value: TextMode;
  label: string;
  title: string;
}[] = [
  {
    value: "artistic",
    label: "Artistic",
    title: "Artistic text — hugs and grows with what you type",
  },
  {
    value: "paragraph",
    label: "Paragraph",
    title: "Paragraph text — wraps inside a text frame",
  },
];

const TEXT_ALIGNS: { value: TextAlign; label: string; icon: LucideIcon }[] = [
  { value: "left", label: "Align left", icon: AlignLeft },
  { value: "center", label: "Align center", icon: AlignCenter },
  { value: "right", label: "Align right", icon: AlignRight },
];

const FONT_WEIGHTS = [
  { value: 400, label: "Regular" },
  { value: 500, label: "Medium" },
  { value: 600, label: "Semibold" },
  { value: 700, label: "Bold" },
];

// Group the bundled fonts once for the inspector's optgroups.
const FONT_OPTION_GROUPS = (
  ["sans", "serif", "mono", "display", "script"] as FontCategory[]
)
  .map((category) => ({
    category,
    label: FONT_CATEGORY_LABELS[category],
    options: TEXT_FONT_OPTIONS.filter(
      (option) => option.category === category,
    ),
  }))
  .filter((group) => group.options.length > 0);

function TextProperties({
  shape,
  commit,
  live,
  checkpoint,
}: {
  shape: TextShape;
  commit: (patch: ShapePatch) => void;
  live: (patch: ShapePatch) => void;
  checkpoint: () => void;
}) {
  const installedFonts = useFontStore((state) => state.fonts);
  const openFonts = useUiStore((state) => state.openFonts);
  const fontKnown =
    TEXT_FONT_OPTIONS.some((option) => option.stack === shape.fontFamily) ||
    installedFonts.some((font) => font.stack === shape.fontFamily);
  const layout = layoutText(shape);
  const setMode = (mode: TextMode) => {
    if (mode === shape.mode) return;

    // Switching to a paragraph frame starts from the artistic width so the
    // current line breaks survive; switching back lets the lines grow freely.
    if (mode === "paragraph") {
      commit({ mode, width: Math.max(24, Math.ceil(layout.width)) });
    } else {
      commit({ mode });
    }
  };

  return (
    <Section title="Typography">
      <label className="block">
        <span className="block pb-1 text-[11px] text-zinc-400">Content</span>
        <textarea
          value={shape.text}
          onFocus={checkpoint}
          onChange={(event) => live({ text: event.target.value })}
          rows={3}
          spellCheck={false}
          aria-label="Text content"
          className="w-full resize-y rounded-lg border border-white/5 bg-white/[0.03] px-2 py-1.5 text-xs leading-relaxed text-zinc-100 outline-none transition-colors focus:border-[#ff6b57]/60"
        />
      </label>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
          <span>Text type</span>
          <div
            role="group"
            aria-label="Text type"
            className="flex overflow-hidden rounded-lg border border-white/5"
          >
            {TEXT_MODES.map((option) => {
              const active = shape.mode === option.value;

              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setMode(option.value)}
                  title={option.title}
                  aria-pressed={active}
                  className={`px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? "bg-[#ff6b57] text-white"
                      : "text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
        <p className="text-[10px] leading-relaxed text-zinc-500">
          {shape.mode === "artistic"
            ? "Grows with what you type; press Enter for a new line."
            : "Wraps inside the frame width; drag a side handle to reflow."}
        </p>
      </div>

      <div className="space-y-1.5">
        <span className="block text-[11px] text-zinc-400">Font</span>
        <div className="flex min-w-0 items-center gap-1.5">
          <select
            value={shape.fontFamily}
            onChange={(event) => commit({ fontFamily: event.target.value })}
            aria-label="Font family"
            className="h-7 min-w-0 flex-1 rounded-lg border border-white/5 bg-[#171a21] px-2 text-xs text-zinc-100 outline-none transition-colors focus:border-[#ff6b57]/60"
          >
            {!fontKnown && (
              <option value={shape.fontFamily} disabled>
                {fontLabelForStack(shape.fontFamily)} (not installed)
              </option>
            )}
            {FONT_OPTION_GROUPS.map((group) => (
              <optgroup key={group.category} label={group.label}>
                {group.options.map((option) => (
                  <option key={option.id} value={option.stack}>
                    {option.label}
                  </option>
                ))}
              </optgroup>
            ))}
            {installedFonts.length > 0 && (
              <optgroup label="Installed fonts">
                {installedFonts.map((font) => (
                  <option key={font.id} value={font.stack}>
                    {font.label}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <button
            type="button"
            onClick={openFonts}
            title="Install or manage fonts"
            aria-label="Install or manage fonts"
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-white/5 px-2 text-[10px] font-medium text-zinc-400 transition-colors hover:border-[#ff6b57]/40 hover:bg-[#ff6b57]/10 hover:text-[#ff9a8c]"
          >
            <Plus className="size-3" strokeWidth={1.75} />
            Fonts
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label="Size"
          value={shape.fontSize}
          onCommit={(value) => commit({ fontSize: clamp(value, 4, 500) })}
        />
        <NumberField
          label="Line"
          value={shape.lineHeight}
          onCommit={(value) =>
            commit({ lineHeight: clamp(value, 0.5, 4) })
          }
        />
      </div>

      <label className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
        <span>Weight</span>
        <select
          value={shape.fontWeight}
          onChange={(event) =>
            commit({ fontWeight: Number(event.target.value) })
          }
          aria-label="Font weight"
          className="w-36 rounded-lg border border-white/5 bg-[#171a21] px-2 py-1.5 text-xs text-zinc-100 outline-none transition-colors focus:border-[#ff6b57]/60"
        >
          {FONT_WEIGHTS.map((weight) => (
            <option key={weight.value} value={weight.value}>
              {weight.label}
            </option>
          ))}
        </select>
      </label>

      <div className="flex items-center gap-2">
        <div className="flex overflow-hidden rounded-lg border border-white/5">
          {TEXT_ALIGNS.map((align) => {
            const Icon = align.icon;
            const active = shape.align === align.value;

            return (
              <button
                key={align.value}
                type="button"
                onClick={() => commit({ align: align.value })}
                title={align.label}
                aria-label={align.label}
                aria-pressed={active}
                className={`grid size-8 place-items-center transition-colors ${
                  active
                    ? "bg-[#ff6b57] text-white"
                    : "text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
                }`}
              >
                <Icon className="size-4" strokeWidth={1.75} />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() =>
            commit({ fontStyle: shape.fontStyle === "italic" ? "normal" : "italic" })
          }
          title="Italic"
          aria-label="Italic"
          aria-pressed={shape.fontStyle === "italic"}
          className={`grid size-8 place-items-center rounded-lg border border-white/5 transition-colors ${
            shape.fontStyle === "italic"
              ? "bg-[#ff6b57] text-white"
              : "text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
          }`}
        >
          <Italic className="size-4" strokeWidth={1.75} />
        </button>
      </div>
    </Section>
  );
}

const FIELD_CLASS =
  "w-full rounded-lg border border-white/5 bg-white/[0.03] px-2 py-1.5 text-xs leading-relaxed text-zinc-100 outline-none transition-colors focus:border-[#ff6b57]/60";

const SELECT_CLASS =
  "w-36 rounded-lg border border-white/5 bg-[#171a21] px-2 py-1.5 text-xs text-zinc-100 outline-none transition-colors focus:border-[#ff6b57]/60";

function BarcodeProperties({
  shape,
  commit,
  live,
  checkpoint,
}: {
  shape: BarcodeShape;
  commit: (patch: ShapePatch) => void;
  live: (patch: ShapePatch) => void;
  checkpoint: () => void;
}) {
  const format = barcodeFormatOption(shape.format);
  const geometry = barcodeGeometry(shape);

  return (
    <Section title="Barcode">
      <label className="block">
        <span className="block pb-1 text-[11px] text-zinc-400">Content</span>
        <textarea
          value={shape.data}
          onFocus={checkpoint}
          onChange={(event) => live({ data: event.target.value })}
          rows={2}
          spellCheck={false}
          aria-label="Barcode content"
          placeholder={format.placeholder}
          className={`resize-y ${FIELD_CLASS}`}
        />
      </label>

      {geometry.error && (
        <p role="alert" className="text-[10px] leading-relaxed text-red-300">
          {geometry.error}
        </p>
      )}

      <BulkGenerateButton kind="barcode" />

      <label className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
        <span>Format</span>
        <select
          value={shape.format}
          onChange={(event) =>
            commit({ format: event.target.value as BarcodeFormat })
          }
          aria-label="Barcode format"
          className={SELECT_CLASS}
        >
          {BARCODE_FORMATS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <p className="text-[10px] leading-relaxed text-zinc-500">
        {format.description}
      </p>

      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label="Quiet"
          value={shape.quietZone}
          onCommit={(value) =>
            commit({ quietZone: clamp(Math.round(value), 0, 64) })
          }
        />
        {shape.showText && (
          <NumberField
            label="Size"
            value={shape.fontSize}
            onCommit={(value) => commit({ fontSize: clamp(value, 6, 96) })}
          />
        )}
      </div>

      <label className="flex items-center gap-2 text-[11px] text-zinc-400">
        <input
          type="checkbox"
          checked={shape.showText}
          onChange={(event) => commit({ showText: event.target.checked })}
          aria-label="Show barcode text"
          className="size-3.5 accent-[#ff6b57]"
        />
        Show readable text
      </label>

      <ColorField
        label="Background"
        value={shape.background}
        onLiveChange={(background) => live({ background })}
        onFocus={checkpoint}
      />

      <p className="text-[10px] leading-relaxed text-zinc-500">
        Quiet zone is measured in modules around the bars.
      </p>
    </Section>
  );
}

function QrProperties({
  shape,
  commit,
  live,
  checkpoint,
}: {
  shape: QrCodeShape;
  commit: (patch: ShapePatch) => void;
  live: (patch: ShapePatch) => void;
  checkpoint: () => void;
}) {
  const geometry = qrGeometry(shape);
  const level =
    QR_ERROR_CORRECTION_OPTIONS.find(
      (option) => option.id === shape.errorCorrection,
    ) ?? QR_ERROR_CORRECTION_OPTIONS[1];

  return (
    <Section title="QR code">
      <label className="block">
        <span className="block pb-1 text-[11px] text-zinc-400">Content</span>
        <textarea
          value={shape.data}
          onFocus={checkpoint}
          onChange={(event) => live({ data: event.target.value })}
          rows={3}
          spellCheck={false}
          aria-label="QR content"
          placeholder="https://example.com"
          className={`resize-y ${FIELD_CLASS}`}
        />
      </label>

      {geometry.error && (
        <p role="alert" className="text-[10px] leading-relaxed text-red-300">
          {geometry.error}
        </p>
      )}

      <BulkGenerateButton kind="qr" />

      <label className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
        <span>Error correction</span>
        <select
          value={shape.errorCorrection}
          onChange={(event) =>
            commit({
              errorCorrection: event.target.value as QrErrorCorrection,
            })
          }
          aria-label="Error correction"
          className={SELECT_CLASS}
        >
          {QR_ERROR_CORRECTION_OPTIONS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <p className="text-[10px] leading-relaxed text-zinc-500">
        {level.description}
      </p>

      <div>
        <span className="block pb-1 text-[11px] text-zinc-400">Modules</span>
        <div className="grid grid-cols-3 gap-1">
          {QR_MODULE_SHAPES.map((option) => {
            const active = shape.moduleShape === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => commit({ moduleShape: option.id })}
                aria-pressed={active}
                className={`h-8 rounded-lg border text-[10px] font-medium transition-colors ${
                  active
                    ? "border-[#ff6b57] bg-[#ff6b57] text-white"
                    : "border-white/5 bg-white/[0.02] text-zinc-400 hover:border-white/10 hover:bg-white/[0.07] hover:text-white"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label="Quiet"
          value={shape.quietZone}
          onCommit={(value) =>
            commit({ quietZone: clamp(Math.round(value), 0, 64) })
          }
        />
      </div>

      <ColorField
        label="Background"
        value={shape.background}
        onLiveChange={(background) => live({ background })}
        onFocus={checkpoint}
      />

      {!geometry.error && (
        <p className="text-[10px] leading-relaxed text-zinc-500">
          {geometry.count} × {geometry.count} modules · Version{" "}
          {geometry.version} · Quiet zone {shape.quietZone} modules
        </p>
      )}
    </Section>
  );
}

function BulkGenerateButton({ kind }: { kind: "qr" | "barcode" }) {
  const openBulkCodes = useUiStore((state) => state.openBulkCodes);
  const label = kind === "qr" ? "QR codes" : "barcodes";

  return (
    <button
      type="button"
      onClick={() => openBulkCodes(kind)}
      title={`Bulk generate ${label} from CSV/TSV data`}
      aria-label={`Bulk generate ${label} from data`}
      className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#ff6b57]/25 bg-[#ff6b57]/10 px-3 py-2 text-[11px] font-medium text-[#ff9a8c] transition-colors hover:border-[#ff6b57]/40 hover:bg-[#ff6b57]/15 hover:text-white"
    >
      <LayoutGrid className="size-3.5" strokeWidth={1.75} />
      Bulk generate from data…
    </button>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border-b border-white/5 px-4 py-4">
      <h3 className="mb-2.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
        {title}
      </h3>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}
function NumberField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
}) {
  const formatted = String(round(value));
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;

    const parsed = Number.parseFloat(draft);
    if (Number.isFinite(parsed)) onCommit(parsed);
    setDraft(null);
  };

  return (
    <label className="flex items-center gap-2 rounded-lg border border-white/5 bg-white/[0.03] px-2 py-1.5 transition-colors focus-within:border-[#ff6b57]/60">
      <span className="w-4 shrink-0 text-[10px] font-medium uppercase tracking-wide text-zinc-500">
        {label}
      </span>
      <input
        type="number"
        inputMode="decimal"
        value={draft ?? formatted}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={() => setDraft(formatted)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") setDraft(null);
        }}
        className="min-w-0 flex-1 bg-transparent text-right text-xs font-medium text-zinc-100 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
    </label>
  );
}

/**
 * Geometry input (position or size). Pixels are stored in the document, while
 * the field displays and accepts values in the editor's chosen size unit.
 */
function LengthField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (pixels: number) => void;
}) {
  const unit = useEditorStore((state) => state.unit);
  const formatted = formatUnitValue(value, unit);
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;

    const parsed = Number.parseFloat(draft);
    if (Number.isFinite(parsed)) onCommit(fromUnitValue(parsed, unit));
    setDraft(null);
  };

  return (
    <label className="flex items-center gap-1.5 rounded-lg border border-white/5 bg-white/[0.03] px-2 py-1.5 transition-colors focus-within:border-[#ff6b57]/60">
      <span className="w-4 shrink-0 text-[10px] font-medium uppercase tracking-wide text-zinc-500">
        {label}
      </span>
      <input
        type="number"
        inputMode="decimal"
        step="any"
        value={draft ?? formatted}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={() => setDraft(formatted)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") setDraft(null);
        }}
        className="min-w-0 flex-1 bg-transparent text-right text-xs font-medium text-zinc-100 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <span className="w-4 shrink-0 text-[9px] font-medium text-zinc-500">
        {unit}
      </span>
    </label>
  );
}

/** Read-only measurement shown in the editor's chosen size unit. */
function DerivedField({
  label,
  value,
  unit,
  title,
}: {
  label: string;
  value: number;
  unit: Unit;
  title?: string;
}) {
  return (
    <div
      className="flex items-center gap-1.5 rounded-lg border border-white/5 bg-white/[0.03] px-2 py-1.5"
      title={title}
    >
      <span className="w-4 shrink-0 text-[10px] font-medium uppercase tracking-wide text-zinc-500">
        {label}
      </span>
      <span className="min-w-0 flex-1 text-right text-xs font-medium tabular-nums text-zinc-400">
        {formatUnitValue(value, unit)}
      </span>
      <span className="w-4 shrink-0 text-[9px] font-medium text-zinc-500">
        {unit}
      </span>
    </div>
  );
}

function ColorField({
  label,
  value,
  onLiveChange,
  onFocus,
}: {
  label: string;
  value: string;
  onLiveChange: (value: string) => void;
  onFocus: () => void;
}) {
  const hex = value.replace("#", "").toUpperCase();
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;

    const normalized = normalizeHex(draft);
    if (normalized) onLiveChange(normalized);
    setDraft(null);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-zinc-400">{label}</span>
        <div className="flex items-center gap-1.5">
          <div className="relative size-7 overflow-hidden rounded-md border border-white/10">
            <input
              type="color"
              value={toHexColor(value)}
              onChange={(event) => onLiveChange(event.target.value)}
              onFocus={onFocus}
              aria-label={`${label} color`}
              className="absolute -inset-2 size-12 cursor-pointer border-0 bg-transparent p-0"
            />
          </div>
          <div className="flex h-7 items-center rounded-md border border-white/5 bg-white/[0.03] px-2 transition-colors focus-within:border-[#ff6b57]/60">
            <span className="text-[11px] text-zinc-500">#</span>
            <input
              value={draft ?? hex}
              onChange={(event) =>
                setDraft(
                  event.target.value
                    .toUpperCase()
                    .replace(/[^0-9A-F]/g, "")
                    .slice(0, 6),
                )
              }
              onFocus={() => {
                setDraft(hex);
                onFocus();
              }}
              onBlur={commit}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") setDraft(null);
              }}
              maxLength={6}
              spellCheck={false}
              aria-label={`${label} hex value`}
              className="w-14 bg-transparent text-[11px] font-medium uppercase tracking-wide text-zinc-200 outline-none"
            />
          </div>
        </div>
      </div>
      <ColorSwatches
        value={value}
        onChange={(color) => {
          onFocus();
          onLiveChange(color);
        }}
        label={`Default ${label.toLowerCase()} colors`}
      />
    </div>
  );
}

type LayerEntry =
  | { kind: "shape"; shape: Shape }
  | { kind: "group"; group: Group; members: Shape[] };

function LayersPanel() {
  const shapes = useEditorStore((state) => state.shapes);
  const groups = useEditorStore((state) => state.groups);
  const selectedIds = useEditorStore((state) => state.selectedIds);
  const selectShape = useEditorStore((state) => state.selectShape);
  const selectShapes = useEditorStore((state) => state.selectShapes);
  const toggleVisibility = useEditorStore((state) => state.toggleVisibility);
  const toggleGroupVisibility = useEditorStore(
    (state) => state.toggleGroupVisibility,
  );
  const groupSelected = useEditorStore((state) => state.groupSelected);
  const ungroupSelected = useEditorStore((state) => state.ungroupSelected);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const ordered = useMemo(() => [...shapes].reverse(), [shapes]);

  const entries = useMemo(() => {
    const seen = new Set<string>();
    const result: LayerEntry[] = [];

    for (const shape of ordered) {
      if (!shape.groupId) {
        result.push({ kind: "shape", shape });
        continue;
      }

      if (seen.has(shape.groupId)) continue;
      seen.add(shape.groupId);

      const group = groups.find((item) => item.id === shape.groupId) ?? {
        id: shape.groupId,
        name: "Group",
      };

      result.push({
        kind: "group",
        group,
        members: ordered.filter((item) => item.groupId === shape.groupId),
      });
    }

    return result;
  }, [ordered, groups]);

  const hasGroupedSelection = shapes.some(
    (shape) => shape.groupId && selectedIds.includes(shape.id),
  );

  const openShapeMenu = (
    event: ReactMouseEvent<HTMLElement>,
    shapeId: string,
    select: () => void,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const state = useEditorStore.getState();
    if (!state.selectedIds.includes(shapeId)) select();
    useContextMenuStore
      .getState()
      .openContextMenu(event.clientX, event.clientY, {
        kind: "shape",
        shapeId,
      });
  };

  const toggleExpanded = (id: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <section className="px-4 py-4">
      <div className="mb-2.5 flex items-center justify-between">
        <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
          Layers
        </h3>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={groupSelected}
            disabled={selectedIds.length < 2}
            title="Group selection (Ctrl/⌘ G)"
            aria-label="Group selection"
            className="grid size-6 place-items-center rounded-md text-zinc-500 transition-colors hover:bg-white/10 hover:text-zinc-200 disabled:pointer-events-none disabled:opacity-30"
          >
            <GroupIcon className="size-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={ungroupSelected}
            disabled={!hasGroupedSelection}
            title="Ungroup selection (Ctrl/⌘ Shift G)"
            aria-label="Ungroup selection"
            className="grid size-6 place-items-center rounded-md text-zinc-500 transition-colors hover:bg-white/10 hover:text-zinc-200 disabled:pointer-events-none disabled:opacity-30"
          >
            <Ungroup className="size-3.5" strokeWidth={1.75} />
          </button>
          <span className="ml-1 text-[10px] text-zinc-600">
            {shapes.length}
          </span>
        </div>
      </div>

      {entries.length === 0 ? (
        <p className="rounded-lg border border-dashed border-white/10 px-3 py-4 text-center text-[11px] text-zinc-600">
          No layers yet — draw a shape to begin.
        </p>
      ) : (
        <ul className="space-y-0.5">
          {entries.map((entry) => {
            if (entry.kind === "shape") {
              return (
                <LayerShapeRow
                  key={entry.shape.id}
                  shape={entry.shape}
                  selected={selectedIds.includes(entry.shape.id)}
                  onSelect={() => selectShape(entry.shape.id)}
                  onContextMenu={(event) =>
                    openShapeMenu(event, entry.shape.id, () =>
                      selectShape(entry.shape.id),
                    )
                  }
                  onToggleVisibility={() => toggleVisibility(entry.shape.id)}
                />
              );
            }

            const { group, members } = entry;
            const allSelected =
              members.length > 0 &&
              members.every((shape) => selectedIds.includes(shape.id));
            const visible = members.every((shape) => shape.visible);
            const isOpen = expanded.has(group.id);

            return (
              <li key={`group-${group.id}`} className="space-y-0.5">
                <div
                  onContextMenu={(event) =>
                    openShapeMenu(event, members[0]?.id ?? "", () =>
                      selectShapes(members.map((shape) => shape.id)),
                    )
                  }
                  className={`group flex items-center gap-0.5 rounded-lg pr-1 transition-colors ${
                    allSelected ? "bg-[#ff6b57]/10" : "hover:bg-white/[0.04]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleExpanded(group.id)}
                    aria-label={
                      isOpen ? `Collapse ${group.name}` : `Expand ${group.name}`
                    }
                    aria-expanded={isOpen}
                    className="grid size-6 shrink-0 place-items-center rounded-md text-zinc-500 transition-colors hover:bg-white/10 hover:text-zinc-200"
                  >
                    {isOpen ? (
                      <ChevronDown className="size-3.5" strokeWidth={1.75} />
                    ) : (
                      <ChevronRight className="size-3.5" strokeWidth={1.75} />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      selectShapes(members.map((shape) => shape.id))
                    }
                    className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-1 text-left"
                  >
                    <GroupIcon
                      className={`size-3.5 shrink-0 ${
                        allSelected ? "text-[#ff8f7f]" : "text-zinc-500"
                      }`}
                      strokeWidth={1.75}
                    />
                    <span
                      className={`truncate text-[11px] ${
                        allSelected
                          ? "font-medium text-zinc-100"
                          : "text-zinc-300"
                      }`}
                    >
                      {group.name}
                    </span>
                    <span className="ml-auto shrink-0 text-[9px] tabular-nums text-zinc-600">
                      {members.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleGroupVisibility(group.id)}
                    aria-label={
                      visible
                        ? `Hide ${group.name}`
                        : `Show ${group.name}`
                    }
                    className={`grid size-6 shrink-0 place-items-center rounded-md text-zinc-500 transition-opacity hover:bg-white/10 hover:text-zinc-200 ${
                      visible
                        ? "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                        : "opacity-100"
                    }`}
                  >
                    {visible ? (
                      <Eye className="size-3.5" strokeWidth={1.75} />
                    ) : (
                      <EyeOff className="size-3.5" strokeWidth={1.75} />
                    )}
                  </button>
                </div>

                {isOpen && (
                  <ul className="space-y-0.5">
                    {members.map((shape) => (
                      <LayerShapeRow
                        key={shape.id}
                        shape={shape}
                        selected={selectedIds.includes(shape.id)}
                        indented
                        onSelect={() => selectShape(shape.id)}
                        onContextMenu={(event) =>
                          openShapeMenu(event, shape.id, () =>
                            selectShape(shape.id),
                          )
                        }
                        onToggleVisibility={() => toggleVisibility(shape.id)}
                      />
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function LayerShapeRow({
  shape,
  selected,
  indented = false,
  onSelect,
  onContextMenu,
  onToggleVisibility,
}: {
  shape: Shape;
  selected: boolean;
  indented?: boolean;
  onSelect: () => void;
  onContextMenu: (event: ReactMouseEvent<HTMLElement>) => void;
  onToggleVisibility: () => void;
}) {
  const Icon = SHAPE_ICONS[shape.type];

  return (
    <li
      onContextMenu={onContextMenu}
      className={`group flex items-center gap-1 rounded-lg pr-1 transition-colors ${
        selected ? "bg-[#ff6b57]/10" : "hover:bg-white/[0.04]"
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        className={`flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left ${
          indented ? "pl-7 pr-2" : "px-2"
        }`}
      >
        <Icon
          className={`size-3.5 shrink-0 ${
            selected ? "text-[#ff8f7f]" : "text-zinc-500"
          }`}
          strokeWidth={1.75}
        />
        <span
          className={`truncate text-[11px] ${
            selected
              ? "font-medium text-zinc-100"
              : shape.visible
                ? "text-zinc-300"
                : "text-zinc-600 line-through"
          }`}
        >
          {shape.name}
        </span>
      </button>

      <button
        type="button"
        onClick={onToggleVisibility}
        aria-label={shape.visible ? `Hide ${shape.name}` : `Show ${shape.name}`}
        className={`grid size-6 shrink-0 place-items-center rounded-md text-zinc-500 transition-opacity hover:bg-white/10 hover:text-zinc-200 ${
          shape.visible
            ? "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            : "opacity-100"
        }`}
      >
        {shape.visible ? (
          <Eye className="size-3.5" strokeWidth={1.75} />
        ) : (
          <EyeOff className="size-3.5" strokeWidth={1.75} />
        )}
      </button>
    </li>
  );
}

function DocumentPanel() {
  const artboard = useEditorStore((state) => state.artboard);
  const unit = useEditorStore((state) => state.unit);
  const shapeCount = useEditorStore((state) => state.shapes.length);
  const documentName = useEditorStore((state) => state.documentName);
  const documentId = useEditorStore((state) => state.documentId);
  const revision = useEditorStore((state) => state.revision);
  const savedRevision = useEditorStore((state) => state.savedRevision);
  const openPageSetup = useUiStore((state) => state.openPageSetup);
  const openFonts = useUiStore((state) => state.openFonts);
  const openBulkCodes = useUiStore((state) => state.openBulkCodes);
  const openAiAgent = useUiStore((state) => state.openAiAgent);

  const saved = Boolean(documentId) && revision === savedRevision;
  const preset = findPagePreset(artboard.width, artboard.height);

  return (
    <div className="space-y-4 border-b border-white/5 p-4">
      <div className="rounded-xl border border-white/5 bg-white/[0.03] p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-[11px] font-medium text-zinc-200">
            {documentName}
          </p>
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-medium uppercase tracking-wide ${
              saved
                ? "bg-emerald-400/10 text-emerald-300"
                : "bg-amber-400/10 text-amber-300"
            }`}
          >
            {saved ? "Saved" : "Unsaved"}
          </span>
        </div>
        <p className="mt-1 text-[11px] text-zinc-500">
          {preset ? `${preset.label} · ` : ""}
          {formatSizeLabel(artboard.width, artboard.height, unit)} ·{" "}
          {shapeCount} {shapeCount === 1 ? "layer" : "layers"}
        </p>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={openPageSetup}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[10px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
          >
            <Frame className="size-3" strokeWidth={1.75} />
            Page setup
          </button>
          <button
            type="button"
            onClick={openFonts}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[10px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
          >
            <Type className="size-3" strokeWidth={1.75} />
            Fonts
          </button>
          <button
            type="button"
            onClick={() => openBulkCodes()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[10px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
          >
            <LayoutGrid className="size-3" strokeWidth={1.75} />
            Bulk codes
          </button>
          <button
            type="button"
            onClick={openAiAgent}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#ff6b57]/25 bg-[#ff6b57]/10 px-2.5 py-1.5 text-[10px] font-medium text-[#ff9a8c] transition-colors hover:border-[#ff6b57]/40 hover:bg-[#ff6b57]/15 hover:text-white"
          >
            <Sparkles className="size-3" strokeWidth={1.75} />
            AI agent
          </button>
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
          Shortcuts
        </h3>
        <ul className="space-y-1.5">
          {SHORTCUTS.map(([keys, action]) => (
            <li
              key={keys}
              className="flex items-center justify-between gap-3 text-[11px]"
            >
              <span className="text-zinc-500">{action}</span>
              <kbd className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-sans text-[10px] text-zinc-400">
                {keys}
              </kbd>
            </li>
          ))}
        </ul>
      </div>

      <p className="rounded-lg border border-[#ff6b57]/15 bg-[#ff6b57]/5 p-3 text-[11px] leading-relaxed text-zinc-400">
        Ask the AI design agent to compose posters, cards and social graphics,
        or to edit, arrange and restyle existing layers from a prompt. Plans are
        reviewable before applying and undo as one step. Generate barcodes and
        QR codes individually or in bulk from CSV/TSV variable data, then save
        through the VectorPilot API or download SVG, PNG, PDF or a
        .vectorpilot file from the toolbar.
      </p>
    </div>
  );
}

function normalizeHex(input: string) {
  const trimmed = input.trim().replace(/^#/, "");

  if (/^[0-9a-f]{3}$/i.test(trimmed)) {
    const expanded = trimmed
      .split("")
      .map((char) => char + char)
      .join("");
    return `#${expanded.toLowerCase()}`;
  }

  if (/^[0-9a-f]{6}$/i.test(trimmed)) {
    return `#${trimmed.toLowerCase()}`;
  }

  return null;
}

function toHexColor(value: string) {
  return normalizeHex(value) ?? "#000000";
}
