"use client";

import {
  ChevronDown,
  Frame,
  LayoutGrid,
  Redo2,
  Ruler,
  Sparkles,
  Undo2,
} from "lucide-react";
import type { AuthUser } from "@/lib/auth/types";
import { AppIcon } from "@/components/brand/app-icon";
import {
  formatSizeLabel,
  formatUnitValue,
  UNIT_OPTIONS,
  type Unit,
} from "@/lib/editor/page-presets";
import { useEditorStore } from "@/lib/editor/store";
import { useUiStore } from "@/lib/ui/store";
import { DocumentActions } from "./document-actions";
import { DocumentTitle } from "./document-title";
import { FullscreenToggle } from "./fullscreen-toggle";
import { UserMenu } from "./user-menu";

/** Top bar: brand, history, document title, page setup and file actions. */
export function Toolbar({ user }: { user: AuthUser }) {
  const artboard = useEditorStore((state) => state.artboard);
  const unit = useEditorStore((state) => state.unit);
  const setUnit = useEditorStore((state) => state.setUnit);
  const canUndo = useEditorStore((state) => state.past.length > 0);
  const canRedo = useEditorStore((state) => state.future.length > 0);
  const undo = useEditorStore((state) => state.undo);
  const redo = useEditorStore((state) => state.redo);
  const openPageSetup = useUiStore((state) => state.openPageSetup);
  const openBulkCodes = useUiStore((state) => state.openBulkCodes);
  const openAiAgent = useUiStore((state) => state.openAiAgent);

  return (
    <header className="flex min-h-[calc(3.5rem+env(safe-area-inset-top))] shrink-0 items-center gap-3 border-b border-white/5 bg-[#111318] px-4 pt-[env(safe-area-inset-top)]">
      <div className="flex shrink-0 items-center gap-3">
        <AppIcon className="size-8 drop-shadow-[0_6px_12px_rgba(255,107,87,0.28)]" />
        <div className="hidden min-w-0 lg:block">
          <p className="truncate text-sm font-semibold leading-tight text-zinc-100">
            VectorPilot
          </p>
          <p className="truncate text-[10px] uppercase tracking-[0.16em] text-zinc-500">
            Vector studio
          </p>
        </div>
      </div>

      <div className="flex min-w-0 flex-1 items-center justify-center gap-2.5">
        <div className="flex shrink-0 items-center gap-1 rounded-xl border border-white/5 bg-white/[0.03] p-1">
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            title="Undo (Ctrl/⌘ Z)"
            aria-label="Undo"
            className="grid size-7 place-items-center rounded-lg text-zinc-400 transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-30"
          >
            <Undo2 className="size-4" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            title="Redo (Ctrl/⌘ Shift Z)"
            aria-label="Redo"
            className="grid size-7 place-items-center rounded-lg text-zinc-400 transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-30"
          >
            <Redo2 className="size-4" strokeWidth={1.75} />
          </button>
        </div>

        <span className="hidden h-5 w-px shrink-0 bg-white/10 sm:block" />

        <DocumentTitle />
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={openAiAgent}
          title="AI design agent — create or edit from a prompt"
          aria-label="AI design agent"
          className="flex h-8 items-center gap-1.5 rounded-lg border border-[#ff6b57]/25 bg-[#ff6b57]/10 px-2.5 text-[11px] font-medium text-[#ff9a8c] transition-colors hover:border-[#ff6b57]/40 hover:bg-[#ff6b57]/15 hover:text-white"
        >
          <Sparkles className="size-3.5" strokeWidth={1.75} />
          <span className="hidden lg:inline">AI</span>
        </button>
        <button
          type="button"
          onClick={() => openBulkCodes()}
          title="Bulk generate QR & barcodes from data"
          aria-label="Bulk codes"
          className="flex h-8 items-center gap-1.5 rounded-lg border border-white/5 bg-white/[0.03] px-2.5 text-[11px] text-zinc-400 transition-colors hover:border-white/10 hover:bg-white/[0.07] hover:text-white"
        >
          <LayoutGrid className="size-3.5" strokeWidth={1.75} />
          <span className="hidden xl:inline">Bulk codes</span>
        </button>
        <button
          type="button"
          onClick={openPageSetup}
          title={`Page setup (${formatSizeLabel(artboard.width, artboard.height, unit)})`}
          aria-label="Page setup"
          className="flex h-8 items-center gap-1.5 rounded-lg border border-white/5 bg-white/[0.03] px-2.5 text-[11px] text-zinc-400 transition-colors hover:border-white/10 hover:bg-white/[0.07] hover:text-white"
        >
          <Frame className="size-3.5" strokeWidth={1.75} />
          <span className="hidden tabular-nums xl:inline">
            {formatUnitValue(artboard.width, unit)} ×{" "}
            {formatUnitValue(artboard.height, unit)}
          </span>
        </button>
        <label
          title="Size unit — px, mm, cm or in"
          className="relative flex h-8 shrink-0 items-center rounded-lg border border-white/5 bg-white/[0.03] pl-2 pr-1 text-[11px] text-zinc-300 transition-colors hover:border-white/10 hover:bg-white/[0.07] focus-within:border-[#ff6b57]/60"
        >
          <Ruler className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
          <select
            value={unit}
            onChange={(event) => setUnit(event.target.value as Unit)}
            aria-label="Size unit"
            className="h-full cursor-pointer appearance-none bg-transparent pl-1.5 pr-4 text-[11px] font-medium text-zinc-200 outline-none"
          >
            {UNIT_OPTIONS.map((option) => (
              <option
                key={option}
                value={option}
                className="bg-[#151821] text-zinc-100"
              >
                {option}
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute right-1 size-3 text-zinc-500"
            strokeWidth={2}
          />
        </label>
        <DocumentActions />
        <FullscreenToggle />
        <UserMenu user={user} />
      </div>
    </header>
  );
}
