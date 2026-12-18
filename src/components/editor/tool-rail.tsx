"use client";

import { useEffect, useRef, useState } from "react";
import {
  Barcode,
  ChevronRight,
  Circle,
  Hand,
  MousePointer2,
  Pencil,
  Pentagon,
  PenTool,
  QrCode,
  Slash,
  Square,
  Star,
  Type,
  type LucideIcon,
} from "lucide-react";
import { useEditorStore } from "@/lib/editor/store";
import type { Tool } from "@/lib/editor/types";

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

const SHAPE_TOOLS: ToolItem[] = [
  { tool: "rect", label: "Rectangle", shortcut: "R", icon: Square },
  { tool: "ellipse", label: "Ellipse", shortcut: "O", icon: Circle },
  { tool: "polygon", label: "Polygon", shortcut: "Y", icon: Pentagon },
  { tool: "star", label: "Star", shortcut: "S", icon: Star },
  { tool: "text", label: "Text", shortcut: "T", icon: Type },
];

const CODE_TOOLS: ToolItem[] = [
  { tool: "barcode", label: "Barcode", shortcut: "B", icon: Barcode },
  { tool: "qr", label: "QR code", shortcut: "Q", icon: QrCode },
];

/** Line, pen and pencil share one rail button with a flyout for each tool. */
const DRAWING_TOOLS: ToolItem[] = [
  { tool: "line", label: "Line", shortcut: "L", icon: Slash },
  { tool: "pen", label: "Pen", shortcut: "P", icon: PenTool },
  { tool: "pencil", label: "Pencil", shortcut: "N", icon: Pencil },
];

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
      className={`group relative grid size-10 place-items-center rounded-xl transition-colors ${
        active
          ? "bg-[#ff6b57] text-white shadow-lg shadow-[#ff6b57]/25"
          : "text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
      }`}
    >
      <Icon className="size-[18px]" strokeWidth={1.75} />
    </button>
  );
}

export function ToolRail() {
  const activeTool = useEditorStore((state) => state.tool);
  const setTool = useEditorStore((state) => state.setTool);

  const [drawingOpen, setDrawingOpen] = useState(false);
  const drawingRef = useRef<HTMLDivElement | null>(null);

  const activeDrawingTool = DRAWING_TOOLS.find(
    (item) => item.tool === activeTool,
  );
  const DrawingIcon = activeDrawingTool?.icon ?? PenTool;

  // Close the flyout on an outside press or Escape, like a native menu.
  useEffect(() => {
    if (!drawingOpen) return;

    const onPointerDown = (event: PointerEvent) => {
      if (drawingRef.current?.contains(event.target as Node)) return;
      setDrawingOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawingOpen(false);
    };

    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [drawingOpen]);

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
        {SHAPE_TOOLS.map((item) => (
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
        aria-label="Barcodes and QR codes"
        className="flex flex-col items-center gap-1"
      >
        {CODE_TOOLS.map((item) => (
          <ToolButton
            key={item.tool}
            item={item}
            active={item.tool === activeTool}
          />
        ))}
      </div>

      <div className="my-1 h-px w-8 bg-white/10" aria-hidden="true" />

      <div ref={drawingRef} className="relative flex flex-col items-center">
        <button
          type="button"
          onClick={() => {
            if (!activeDrawingTool) setTool("pen");
            setDrawingOpen((open) => !open);
          }}
          title="Line, pen & pencil"
          aria-label="Line, pen & pencil tools"
          aria-haspopup="menu"
          aria-expanded={drawingOpen}
          className={`group relative grid size-10 place-items-center rounded-xl transition-colors ${
            activeDrawingTool
              ? "bg-[#ff6b57] text-white shadow-lg shadow-[#ff6b57]/25"
              : "text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
          }`}
        >
          <DrawingIcon className="size-[18px]" strokeWidth={1.75} />
          <ChevronRight
            aria-hidden="true"
            className="absolute bottom-1 right-1 size-2.5 opacity-70"
            strokeWidth={2.5}
          />
        </button>

        {drawingOpen && (
          <div
            role="menu"
            aria-label="Drawing tools"
            className="absolute left-full top-0 z-30 ml-2 w-44 rounded-xl border border-white/10 bg-[#171a21] p-1.5 shadow-[0_18px_45px_-15px_rgba(0,0,0,0.9)]"
          >
            <p className="px-2 pb-1 pt-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
              Drawing
            </p>

            {DRAWING_TOOLS.map((item) => {
              const Icon = item.icon;
              const isActive = item.tool === activeTool;

              return (
                <button
                  key={item.tool}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isActive}
                  onClick={() => {
                    setTool(item.tool);
                    setDrawingOpen(false);
                  }}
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
          </div>
        )}
      </div>

      <div className="mt-auto px-2 text-center text-[9px] leading-tight text-zinc-600">
        <span className="block">Space</span>
        <span className="block">to pan</span>
      </div>
    </nav>
  );
}
