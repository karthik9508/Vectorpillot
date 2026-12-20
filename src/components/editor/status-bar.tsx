"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Magnet, Maximize2, Minus, Palette, Plus } from "lucide-react";
import {
  CANVAS_THEMES,
  canvasThemeOption,
} from "@/lib/editor/canvas-theme";
import { unionBounds } from "@/lib/editor/geometry";
import { formatSizeLabel, formatUnitValue } from "@/lib/editor/page-presets";
import { useEditorStore } from "@/lib/editor/store";
import type { Tool } from "@/lib/editor/types";

const TOOL_NAMES: Record<Tool, string> = {
  select: "Select",
  hand: "Pan",
  rect: "Rectangle",
  ellipse: "Ellipse",
  line: "Line",
  polygon: "Polygon",
  star: "Star",
  pen: "Pen",
  pencil: "Pencil",
  text: "Text",
  barcode: "Barcode",
  qr: "QR code",
};

export function StatusBar() {
  const tool = useEditorStore((state) => state.tool);
  const zoom = useEditorStore((state) => state.viewport.zoom);
  const cursor = useEditorStore((state) => state.cursor);
  const shapes = useEditorStore((state) => state.shapes);
  const shapeCount = shapes.length;
  const activePageIndex = useEditorStore((state) =>
    state.pages.findIndex((page) => page.id === state.activePageId),
  );
  const pageCount = useEditorStore((state) => state.pages.length);
  const selectedIds = useEditorStore((state) => state.selectedIds);
  const selectedShapes = useMemo(
    () => shapes.filter((shape) => selectedIds.includes(shape.id)),
    [shapes, selectedIds],
  );
  const snapping = useEditorStore((state) => state.snapping);
  const toggleSnapping = useEditorStore((state) => state.toggleSnapping);
  const canvasTheme = useEditorStore((state) => state.canvasTheme);
  const setCanvasTheme = useEditorStore((state) => state.setCanvasTheme);
  const unit = useEditorStore((state) => state.unit);
  const zoomIn = useEditorStore((state) => state.zoomIn);
  const zoomOut = useEditorStore((state) => state.zoomOut);
  const fitView = useEditorStore((state) => state.fitView);
  const actualSize = useEditorStore((state) => state.actualSize);

  const selected = selectedShapes.length === 1 ? selectedShapes[0] : null;
  const selectedBounds = useMemo(
    () => (selectedShapes.length > 0 ? unionBounds(selectedShapes) : null),
    [selectedShapes],
  );
  const activeTheme = canvasThemeOption(canvasTheme);

  const [themeOpen, setThemeOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!themeOpen) return;

    const onPointerDown = (event: PointerEvent) => {
      if (!themeMenuRef.current?.contains(event.target as Node)) {
        setThemeOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setThemeOpen(false);
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [themeOpen]);

  return (
    <footer className="flex min-h-[calc(2rem+env(safe-area-inset-bottom))] shrink-0 items-center justify-between gap-4 border-t border-white/5 bg-[#111318] px-3 pb-[env(safe-area-inset-bottom)] text-[11px] text-zinc-500">
      <div className="flex min-w-0 items-center gap-3">
        <span className="font-medium text-zinc-300">{TOOL_NAMES[tool]}</span>
        <span className="h-3 w-px bg-white/10" />
        <span>
          {shapeCount} {shapeCount === 1 ? "layer" : "layers"}
        </span>
        {pageCount > 1 && (
          <>
            <span className="h-3 w-px bg-white/10" />
            <span className="shrink-0 tabular-nums text-zinc-400">
              Page {activePageIndex + 1} of {pageCount}
            </span>
          </>
        )}
        {selectedShapes.length > 1 ? (
          <>
            <span className="h-3 w-px bg-white/10" />
            <span className="truncate text-zinc-400">
              {selectedShapes.length} selected
            </span>
          </>
        ) : selected ? (
          <>
            <span className="h-3 w-px bg-white/10" />
            <span className="truncate text-zinc-400">{selected.name}</span>
            {selected.type === "path" && (
              <>
                <span className="h-3 w-px bg-white/10" />
                <span className="shrink-0">
                  {selected.nodes.length}{" "}
                  {selected.nodes.length === 1 ? "anchor" : "anchors"}
                </span>
              </>
            )}
          </>
        ) : null}
        {selectedBounds && (
          <>
            <span className="h-3 w-px shrink-0 bg-white/10" />
            <span className="shrink-0 whitespace-nowrap tabular-nums text-zinc-400">
              {formatSizeLabel(
                selectedBounds.width,
                selectedBounds.height,
                unit,
              )}
            </span>
          </>
        )}
      </div>

      <div className="flex items-center gap-4">
        <span className="hidden items-center gap-2 tabular-nums sm:flex">
          <span>X {cursor ? formatUnitValue(cursor.x, unit) : "—"}</span>
          <span>Y {cursor ? formatUnitValue(cursor.y, unit) : "—"}</span>
          <span className="text-zinc-600">{cursor ? unit : ""}</span>
        </span>

        <div ref={themeMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setThemeOpen((open) => !open)}
            title={`Canvas color — ${activeTheme.label}`}
            aria-label="Canvas color"
            aria-haspopup="menu"
            aria-expanded={themeOpen}
            className={`grid size-6 place-items-center rounded-md transition-colors ${
              themeOpen
                ? "bg-white/10 text-white"
                : "text-zinc-500 hover:bg-white/10 hover:text-white"
            }`}
          >
            <Palette className="size-3.5" />
          </button>

          {themeOpen && (
            <div
              role="menu"
              aria-label="Canvas color"
              className="absolute bottom-full right-0 z-40 mb-1.5 w-48 overflow-hidden rounded-xl border border-white/10 bg-[#151821] p-1 shadow-2xl shadow-black/60"
            >
              <p className="px-2 pb-1 pt-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                Canvas color
              </p>
              {CANVAS_THEMES.map((option) => {
                const isActive = option.id === canvasTheme;

                return (
                  <button
                    key={option.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isActive}
                    onClick={() => {
                      setCanvasTheme(option.id);
                      setThemeOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors ${
                      isActive
                        ? "bg-[#ff6b57]/15 text-[#ff8b7b]"
                        : "text-zinc-300 hover:bg-white/5 hover:text-zinc-100"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="size-4 shrink-0 rounded-full border border-white/25 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.15)]"
                      style={{ backgroundColor: option.background }}
                    />
                    <span className="min-w-0">
                      <span className="block text-xs font-medium">
                        {option.label}
                      </span>
                      <span className="block text-[10px] text-zinc-500">
                        {option.description}
                      </span>
                    </span>
                    <span className="ml-auto text-[10px] text-zinc-500">
                      {isActive ? (
                        <Check className="size-3.5" strokeWidth={2} />
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={toggleSnapping}
          title={
            snapping
              ? "Snapping on — click to disable"
              : "Snapping off — click to enable"
          }
          aria-label={snapping ? "Disable snapping" : "Enable snapping"}
          aria-pressed={snapping}
          className={`grid size-6 place-items-center rounded-md transition-colors ${
            snapping
              ? "bg-[#ff6b57]/15 text-[#ff8f7f] hover:bg-[#ff6b57]/25"
              : "text-zinc-500 hover:bg-white/10 hover:text-white"
          }`}
        >
          <Magnet className="size-3.5" />
        </button>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={zoomOut}
            aria-label="Zoom out"
            className="grid size-6 place-items-center rounded-md text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <Minus className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={actualSize}
            title="Actual size (1)"
            className="min-w-11 rounded-md px-1 py-0.5 text-center text-[11px] font-medium tabular-nums text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={zoomIn}
            aria-label="Zoom in"
            className="grid size-6 place-items-center rounded-md text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <Plus className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => fitView()}
            title="Fit artboard (0)"
            aria-label="Fit artboard"
            className="ml-1 grid size-6 place-items-center rounded-md text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <Maximize2 className="size-3.5" />
          </button>
        </div>
      </div>
    </footer>
  );
}
