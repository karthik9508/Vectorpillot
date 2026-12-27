"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Barcode,
  ChevronRight,
  Circle,
  Hand,
  LayoutGrid,
  MousePointer2,
  Pencil,
  Pentagon,
  PenTool,
  QrCode,
  Shapes,
  Slash,
  Square,
  Star,
  Type,
  type LucideIcon,
} from "lucide-react";
import {
  buildCommonDesignShapes,
  COMMON_DESIGN_PRESETS,
  type CommonDesignPreset,
} from "@/lib/editor/common-shapes";
import {
  palettePatch,
  paletteTargets,
  type PaletteTarget,
} from "@/lib/editor/paint";
import { useEditorStore } from "@/lib/editor/store";
import type { Tool } from "@/lib/editor/types";
import { useUiStore } from "@/lib/ui/store";
import { useToastStore } from "@/lib/ui/toast";
import { ColorSwatches } from "./color-swatches";

type ToolItem = {
  tool: Tool;
  label: string;
  shortcut: string;
  icon: LucideIcon;
};

const SELECTION_TOOLS: ToolItem[] = [
  { tool: "select", label: "Select", shortcut: "V", icon: MousePointer2 },
  { tool: "hand", label: "Pan", shortcut: "H", icon: Hand },
];

const RECT_TOOL: ToolItem = {
  tool: "rect",
  label: "Rectangle",
  shortcut: "R",
  icon: Square,
};

const TEXT_TOOL: ToolItem = {
  tool: "text",
  label: "Text",
  shortcut: "T",
  icon: Type,
};

/** Ellipse, polygon and star share one rail button with a flyout for each tool. */
const BASIC_SHAPE_TOOLS: ToolItem[] = [
  { tool: "ellipse", label: "Ellipse", shortcut: "O", icon: Circle },
  { tool: "polygon", label: "Polygon", shortcut: "Y", icon: Pentagon },
  { tool: "star", label: "Star", shortcut: "S", icon: Star },
];

/** Barcode and QR code share one rail button with a flyout for each tool. */
const CODE_TOOLS: ToolItem[] = [
  { tool: "qr", label: "QR code", shortcut: "Q", icon: QrCode },
  { tool: "barcode", label: "Barcode", shortcut: "B", icon: Barcode },
];

/** Line, pen and pencil share one rail button with a flyout for each tool. */
const DRAWING_TOOLS: ToolItem[] = [
  { tool: "line", label: "Line", shortcut: "L", icon: Slash },
  { tool: "pen", label: "Pen", shortcut: "P", icon: PenTool },
  { tool: "pencil", label: "Pencil", shortcut: "N", icon: Pencil },
];

function railButtonClass(active: boolean): string {
  return `group relative grid size-10 place-items-center rounded-xl transition-colors ${
    active
      ? "bg-[#ff6b57] text-white shadow-lg shadow-[#ff6b57]/25"
      : "text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
  }`;
}

/** Combined QR-code + barcode glyph used by the single rail "Code" button. */
function CodeToolsIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect x="3" y="3" width="7" height="7" rx="1.25" />
      <rect x="5.25" y="5.25" width="2.5" height="2.5" rx="0.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.25" />
      <rect x="5.25" y="16.25" width="2.5" height="2.5" rx="0.5" />
      <path d="M14 3v18" />
      <path d="M17.25 3v18" />
      <path d="M20.5 3v18" />
    </svg>
  );
}

function ToolButton({ item, active }: { item: ToolItem; active: boolean }) {
  const setTool = useEditorStore((state) => state.setTool);
  const Icon = item.icon;

  return (
    <button
      type="button"
      onClick={() => setTool(item.tool)}
      title={`${item.label} (${item.shortcut})`}
      aria-label={`${item.label} (${item.shortcut})`}
      aria-pressed={active}
      className={railButtonClass(active)}
    >
      <Icon className="size-[18px]" strokeWidth={1.75} />
    </button>
  );
}

function ToolFlyoutMenu({
  label,
  heading,
  items,
  onSelect,
  onBulkGenerate,
}: {
  label: string;
  heading: string;
  items: ToolItem[];
  onSelect: (tool: Tool) => void;
  onBulkGenerate?: () => void;
}) {
  const activeTool = useEditorStore((state) => state.tool);

  return (
    <div
      role="menu"
      aria-label={label}
      className="absolute left-full top-0 z-30 ml-2 w-44 rounded-xl border border-white/10 bg-[#171a21] p-1.5 shadow-[0_18px_45px_-15px_rgba(0,0,0,0.9)]"
    >
      <p className="px-2 pb-1 pt-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
        {heading}
      </p>

      {items.map((item) => {
        const Icon = item.icon;
        const isActive = item.tool === activeTool;

        return (
          <button
            key={item.tool}
            type="button"
            role="menuitemradio"
            aria-checked={isActive}
            onClick={() => onSelect(item.tool)}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors ${
              isActive
                ? "bg-[#ff6b57]/15 text-[#ff8b7b]"
                : "text-zinc-300 hover:bg-white/5 hover:text-zinc-100"
            }`}
          >
            <Icon className="size-4 shrink-0" strokeWidth={1.75} />
            <span className="text-xs font-medium">{item.label}</span>
            <kbd className="ml-auto rounded border border-white/10 bg-white/5 px-1 font-sans text-[10px] text-zinc-500">
              {item.shortcut}
            </kbd>
          </button>
        );
      })}

      {onBulkGenerate && (
        <>
          <div className="my-1 h-px bg-white/[0.06]" />
          <button
            type="button"
            role="menuitem"
            onClick={onBulkGenerate}
            className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[11px] font-medium text-[#ff9a8c] transition-colors hover:bg-[#ff6b57]/15 hover:text-white"
          >
            <LayoutGrid className="size-4 shrink-0" strokeWidth={1.75} />
            Bulk generate…
          </button>
        </>
      )}
    </div>
  );
}

/** Combined rail button that opens a flyout menu and closes on outside press/Esc. */
function ToolFlyoutButton({
  title,
  label,
  menuLabel,
  heading,
  items,
  defaultTool,
  active,
  trigger,
  bulkCodes = false,
}: {
  title: string;
  label: string;
  menuLabel: string;
  heading: string;
  items: ToolItem[];
  defaultTool: Tool;
  active: boolean;
  trigger: ReactNode;
  bulkCodes?: boolean;
}) {
  const setTool = useEditorStore((state) => state.setTool);
  const openBulkCodes = useUiStore((state) => state.openBulkCodes);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: PointerEvent) => {
      if (ref.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative flex flex-col items-center">
      <button
        type="button"
        onClick={() => {
          if (!active) setTool(defaultTool);
          setOpen((value) => !value);
        }}
        title={title}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        className={railButtonClass(active)}
      >
        {trigger}
        <ChevronRight
          aria-hidden="true"
          className="absolute bottom-1 right-1 size-2.5 opacity-70"
          strokeWidth={2.5}
        />
      </button>

      {open && (
        <ToolFlyoutMenu
          label={menuLabel}
          heading={heading}
          items={items}
          onSelect={(tool) => {
            setTool(tool);
            setOpen(false);
          }}
          onBulkGenerate={
            bulkCodes
              ? () => {
                  const tool = useEditorStore.getState().tool;
                  setOpen(false);
                  openBulkCodes(
                    tool === "barcode" || tool === "qr" ? tool : undefined,
                  );
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

/** Filled 24×24 preview for a Common design preset. */
function CommonDesignPreview({
  preset,
  fill,
  stroke,
  strokeWidth,
  className,
}: {
  preset: CommonDesignPreset;
  fill: string;
  stroke: string;
  strokeWidth: number;
  className?: string;
}) {
  const hasStroke = strokeWidth > 0;

  return (
    <svg
      viewBox="0 0 24 24"
      fill={fill}
      stroke={hasStroke ? stroke : "none"}
      strokeWidth={hasStroke ? Math.max(0.9, strokeWidth * 0.5) : 0}
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={preset.d} />
    </svg>
  );
}

function uniqueLayerName(taken: Set<string>, base: string): string {
  let candidate = base;
  let index = 2;
  while (taken.has(candidate.toLowerCase())) {
    candidate = `${base} ${index}`;
    index += 1;
  }
  taken.add(candidate.toLowerCase());
  return candidate;
}

/** Rail button that opens the Common design picker and inserts vector presets. */
function CommonDesignFlyoutButton() {
  const pushToast = useToastStore((state) => state.push);
  const drawFill = useEditorStore((state) => state.drawFill);
  const drawStroke = useEditorStore((state) => state.drawStroke);
  const drawStrokeWidth = useEditorStore((state) => state.drawStrokeWidth);
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<PaletteTarget>("fill");
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: PointerEvent) => {
      if (ref.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const activeColor = target === "fill" ? drawFill : drawStroke;

  const applyPaletteColor = (color: string, checkpointFirst: boolean) => {
    const state = useEditorStore.getState();
    const targets = paletteTargets(state.shapes, state.selectedIds, target);
    if (checkpointFirst && targets.length > 0) state.checkpoint();

    if (target === "fill") state.setDrawFill(color);
    else state.setDrawStroke(color);

    if (targets.length > 0) {
      state.updateShapes(
        targets.map((shape) => ({
          id: shape.id,
          patch: palettePatch(shape, target, color),
        })),
      );
    }
  };

  const checkpointPaletteTargets = () => {
    const state = useEditorStore.getState();
    if (paletteTargets(state.shapes, state.selectedIds, target).length > 0) {
      state.checkpoint();
    }
  };

  const addDesign = (preset: CommonDesignPreset) => {
    const state = useEditorStore.getState();
    const { artboard } = state;
    const minSide = Math.min(artboard.width, artboard.height);
    const size = Math.min(260, Math.max(96, minSide * 0.28));
    const shapes = buildCommonDesignShapes(preset, {
      center: { x: artboard.width / 2, y: artboard.height / 2 },
      size,
      fill: state.drawFill,
      stroke: state.drawStroke,
      strokeWidth: state.drawStrokeWidth,
    });
    if (shapes.length === 0) return;

    const taken = new Set(state.shapes.map((shape) => shape.name.toLowerCase()));
    const multiPart = shapes.length > 1;
    const named = shapes.map((shape, index) => ({
      ...shape,
      name: uniqueLayerName(
        taken,
        multiPart ? `${preset.name} ${index + 1}` : preset.name,
      ),
    }));

    state.checkpoint();
    state.addShapes(named, multiPart ? preset.name : undefined);
    state.setTool("select");
    pushToast(`${preset.name} added to canvas`, "success");
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative flex flex-col items-center">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        title="Common design — diamond, heart, like & more"
        aria-label="Common design"
        aria-haspopup="menu"
        aria-expanded={open}
        className={railButtonClass(open)}
      >
        <Shapes className="size-[18px]" strokeWidth={1.75} />
        <ChevronRight
          aria-hidden="true"
          className="absolute bottom-1 right-1 size-2.5 opacity-70"
          strokeWidth={2.5}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Common design"
          className="absolute left-full top-0 z-30 ml-2 w-64 rounded-xl border border-white/10 bg-[#171a21] p-2 shadow-[0_18px_45px_-15px_rgba(0,0,0,0.9)]"
        >
          <p className="px-1.5 pb-1.5 pt-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
            Common design
          </p>
          <div className="mb-2 rounded-lg border border-white/[0.06] bg-white/[0.02] p-2">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                Palette
              </span>
              <span className="font-mono text-[10px] uppercase text-zinc-400">
                {activeColor}
              </span>
            </div>
            <div
              role="group"
              aria-label="Palette target"
              className="mb-2 grid grid-cols-2 gap-1.5"
            >
              <button
                type="button"
                onClick={() => setTarget("fill")}
                aria-pressed={target === "fill"}
                title="Set fill color"
                className={`flex h-7 items-center justify-center gap-1.5 rounded-md border text-[10px] font-medium transition-colors ${
                  target === "fill"
                    ? "border-[#ff6b57]/60 bg-[#ff6b57]/15 text-[#ff9a8c]"
                    : "border-white/5 bg-white/[0.02] text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-zinc-200"
                }`}
              >
                <span
                  className="size-3 rounded-sm border border-white/20"
                  style={{ backgroundColor: drawFill }}
                />
                Fill
              </button>
              <button
                type="button"
                onClick={() => setTarget("stroke")}
                aria-pressed={target === "stroke"}
                title="Set stroke color"
                className={`flex h-7 items-center justify-center gap-1.5 rounded-md border text-[10px] font-medium transition-colors ${
                  target === "stroke"
                    ? "border-[#ff6b57]/60 bg-[#ff6b57]/15 text-[#ff9a8c]"
                    : "border-white/5 bg-white/[0.02] text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-zinc-200"
                }`}
              >
                <span
                  className="size-3 rounded-sm border border-white/20"
                  style={{ backgroundColor: drawStroke }}
                />
                Stroke
              </button>
            </div>
            <div className="mb-2 flex items-center gap-2">
              <span className="relative size-5 shrink-0 overflow-hidden rounded border border-white/15">
                <input
                  type="color"
                  value={activeColor}
                  onChange={(event) =>
                    applyPaletteColor(event.target.value, false)
                  }
                  onFocus={checkpointPaletteTargets}
                  aria-label={`Palette ${target} color`}
                  className="absolute -inset-2 size-9 cursor-pointer border-0 bg-transparent p-0"
                />
              </span>
              <span className="text-[10px] leading-snug text-zinc-500">
                Recolors selected layers; new shapes &amp; tools use it too.
              </span>
            </div>
            <ColorSwatches
              value={activeColor}
              onChange={(color) => applyPaletteColor(color, true)}
              label={`Palette ${target} colors`}
            />
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {COMMON_DESIGN_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                role="menuitem"
                onClick={() => addDesign(preset)}
                title={`Add ${preset.name} to the canvas`}
                className="group flex flex-col items-center gap-1.5 rounded-lg border border-white/[0.06] bg-white/[0.02] px-1.5 py-2 text-zinc-300 transition-colors hover:border-[#ff6b57]/40 hover:bg-[#ff6b57]/10 hover:text-white"
              >
                <span className="grid size-8 place-items-center rounded-md bg-white/[0.04] transition-colors group-hover:bg-[#ff6b57]/15">
                  <CommonDesignPreview
                    preset={preset}
                    fill={drawFill}
                    stroke={drawStroke}
                    strokeWidth={drawStrokeWidth}
                    className="size-5"
                  />
                </span>
                <span className="max-w-full truncate text-[10px] font-medium leading-none">
                  {preset.name}
                </span>
              </button>
            ))}
          </div>
          <p className="mt-2 px-1.5 text-[10px] leading-snug text-zinc-500">
            Click a design to add editable vectors to the canvas.
          </p>
        </div>
      )}
    </div>
  );
}

export function ToolRail() {
  const activeTool = useEditorStore((state) => state.tool);

  const activeDrawingTool = DRAWING_TOOLS.find(
    (item) => item.tool === activeTool,
  );
  const DrawingIcon = activeDrawingTool?.icon ?? PenTool;
  const activeShapeTool = BASIC_SHAPE_TOOLS.find(
    (item) => item.tool === activeTool,
  );
  const ShapeIcon = activeShapeTool?.icon ?? Circle;
  const activeCodeTool = CODE_TOOLS.some((item) => item.tool === activeTool);

  return (
    <nav
      aria-label="Tools"
      className="flex w-14 shrink-0 flex-col items-center gap-1 border-r border-white/5 bg-[#111318] py-3"
    >
      <div
        role="group"
        aria-label="Selection"
        className="flex flex-col items-center gap-1"
      >
        {SELECTION_TOOLS.map((item) => (
          <ToolButton
            key={item.tool}
            item={item}
            active={item.tool === activeTool}
          />
        ))}
      </div>

      <div className="my-1 h-px w-8 bg-white/10" aria-hidden="true" />

      <div
        role="group"
        aria-label="Shape and text"
        className="flex flex-col items-center gap-1"
      >
        <ToolButton item={RECT_TOOL} active={activeTool === "rect"} />
        <ToolFlyoutButton
          title="Ellipse, polygon & star (O / Y / S)"
          label="Ellipse, polygon and star tools"
          menuLabel="Shape tools"
          heading="Shape"
          items={BASIC_SHAPE_TOOLS}
          defaultTool="ellipse"
          active={Boolean(activeShapeTool)}
          trigger={<ShapeIcon className="size-[18px]" strokeWidth={1.75} />}
        />
        <ToolButton item={TEXT_TOOL} active={activeTool === "text"} />
      </div>

      <div className="my-1 h-px w-8 bg-white/10" aria-hidden="true" />

      <div
        role="group"
        aria-label="Common design"
        className="flex flex-col items-center gap-1"
      >
        <CommonDesignFlyoutButton />
      </div>

      <div className="my-1 h-px w-8 bg-white/10" aria-hidden="true" />

      <div
        role="group"
        aria-label="Code tools"
        className="flex flex-col items-center gap-1"
      >
        <ToolFlyoutButton
          title="Code — QR code & barcode (Q / B)"
          label="Code tools — QR code and barcode"
          menuLabel="Code tools"
          heading="Code"
          items={CODE_TOOLS}
          defaultTool="qr"
          active={activeCodeTool}
          trigger={<CodeToolsIcon className="size-[18px]" />}
          bulkCodes
        />
      </div>

      <div className="my-1 h-px w-8 bg-white/10" aria-hidden="true" />

      <ToolFlyoutButton
        title="Line, pen & pencil"
        label="Line, pen & pencil tools"
        menuLabel="Drawing tools"
        heading="Drawing"
        items={DRAWING_TOOLS}
        defaultTool="pen"
        active={Boolean(activeDrawingTool)}
        trigger={<DrawingIcon className="size-[18px]" strokeWidth={1.75} />}
      />

      <div className="mt-auto px-2 text-center text-[9px] leading-tight text-zinc-600">
        <span className="block">Space</span>
        <span className="block">to pan</span>
      </div>
    </nav>
  );
}
