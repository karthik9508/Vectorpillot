"use client";

import {
  ChevronDown,
  ChevronUp,
  Copy,
  Plus,
  Trash2,
} from "lucide-react";
import { formatSizeLabel } from "@/lib/editor/page-presets";
import { useEditorStore } from "@/lib/editor/store";
import type { Page } from "@/lib/editor/types";

const MAX_PAGES = 100;

/** Page manager: switch, add, duplicate, reorder, rename and delete pages. */
export function PagesPanel() {
  const pages = useEditorStore((state) => state.pages);
  const activePageId = useEditorStore((state) => state.activePageId);
  const unit = useEditorStore((state) => state.unit);
  const setActivePage = useEditorStore((state) => state.setActivePage);
  const addPage = useEditorStore((state) => state.addPage);
  const duplicatePage = useEditorStore((state) => state.duplicatePage);
  const deletePage = useEditorStore((state) => state.deletePage);
  const renamePage = useEditorStore((state) => state.renamePage);
  const movePage = useEditorStore((state) => state.movePage);
  const checkpoint = useEditorStore((state) => state.checkpoint);

  const activeIndex = Math.max(
    0,
    pages.findIndex((page) => page.id === activePageId),
  );
  const canAdd = pages.length < MAX_PAGES;
  const canDelete = pages.length > 1;

  return (
    <section
      aria-label="Pages"
      className="border-b border-white/5 px-3 py-3"
    >
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
          Pages
        </h3>
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] tabular-nums text-zinc-600">
            {activeIndex + 1} / {pages.length}
          </span>
          <button
            type="button"
            onClick={addPage}
            disabled={!canAdd}
            title={canAdd ? "Add page" : `Documents support up to ${MAX_PAGES} pages`}
            aria-label="Add page"
            className="grid size-6 place-items-center rounded-md border border-white/5 bg-white/[0.03] text-zinc-400 transition-colors hover:border-white/10 hover:bg-white/[0.07] hover:text-white disabled:pointer-events-none disabled:opacity-30"
          >
            <Plus className="size-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <ul className="max-h-64 space-y-1 overflow-y-auto pr-0.5">
        {pages.map((page, index) => (
          <PageRow
            key={page.id}
            page={page}
            index={index}
            pageCount={pages.length}
            active={page.id === activePageId}
            canDelete={canDelete}
            sizeLabel={formatSizeLabel(
              page.artboard.width,
              page.artboard.height,
              unit,
            )}
            onSelect={() => setActivePage(page.id)}
            onDuplicate={() => duplicatePage(page.id)}
            onDelete={() => deletePage(page.id)}
            onMove={(direction) => movePage(page.id, direction)}
            onFocusName={checkpoint}
            onRename={(name) => renamePage(page.id, name)}
            onCommitName={(name) =>
              renamePage(page.id, name.trim() || `Page ${index + 1}`)
            }
          />
        ))}
      </ul>
    </section>
  );
}

function PageRow({
  page,
  index,
  pageCount,
  active,
  canDelete,
  sizeLabel,
  onSelect,
  onDuplicate,
  onDelete,
  onMove,
  onFocusName,
  onRename,
  onCommitName,
}: {
  page: Page;
  index: number;
  pageCount: number;
  active: boolean;
  canDelete: boolean;
  sizeLabel: string;
  onSelect: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMove: (direction: -1 | 1) => void;
  onFocusName: () => void;
  onRename: (name: string) => void;
  onCommitName: (name: string) => void;
}) {
  const scale = Math.min(
    56 / Math.max(1, page.artboard.width),
    40 / Math.max(1, page.artboard.height),
  );
  const thumbWidth = Math.max(4, Math.round(page.artboard.width * scale));
  const thumbHeight = Math.max(4, Math.round(page.artboard.height * scale));

  return (
    <li
      className={`group flex items-center gap-2 rounded-xl border p-1.5 transition-colors ${
        active
          ? "border-[#ff6b57]/40 bg-[#ff6b57]/10"
          : "border-transparent hover:border-white/5 hover:bg-white/[0.03]"
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        title={`Switch to ${page.name || `Page ${index + 1}`}`}
        aria-label={`Switch to page ${index + 1}: ${page.name}`}
        aria-current={active ? "page" : undefined}
        className="relative grid h-12 w-16 shrink-0 place-items-center overflow-hidden rounded-lg border border-white/5 bg-[#0b0d11] transition-colors hover:border-white/15"
      >
        <span
          aria-hidden="true"
          className="block rounded-[2px] border border-black/20 shadow-sm"
          style={{
            width: thumbWidth,
            height: thumbHeight,
            backgroundColor: page.artboard.background,
          }}
        />
        <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[9px] font-medium tabular-nums leading-4 text-zinc-200">
          {index + 1}
        </span>
      </button>

      <div className="min-w-0 flex-1">
        <input
          value={page.name}
          onFocus={onFocusName}
          onChange={(event) => onRename(event.target.value)}
          onBlur={(event) => onCommitName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === "Escape") {
              event.currentTarget.blur();
            }
          }}
          aria-label={`Page ${index + 1} name`}
          spellCheck={false}
          maxLength={80}
          className={`w-full truncate rounded-md border border-transparent bg-transparent px-1 py-0.5 text-[11px] font-medium outline-none transition-colors hover:border-white/10 focus:border-[#ff6b57]/60 focus:bg-white/[0.03] ${
            active ? "text-zinc-100" : "text-zinc-300"
          }`}
        />
        <p className="truncate px-1 text-[10px] text-zinc-500">
          {page.shapes.length}{" "}
          {page.shapes.length === 1 ? "layer" : "layers"} · {sizeLabel}
        </p>
      </div>

      {active && (
        <div className="flex shrink-0 flex-col items-center gap-0.5">
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => onMove(-1)}
              disabled={index === 0}
              title="Move page up"
              aria-label="Move page up"
              className="grid size-5 place-items-center rounded text-zinc-500 transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-25"
            >
              <ChevronUp className="size-3" strokeWidth={2} />
            </button>
            <button
              type="button"
              onClick={() => onMove(1)}
              disabled={index === pageCount - 1}
              title="Move page down"
              aria-label="Move page down"
              className="grid size-5 place-items-center rounded text-zinc-500 transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-25"
            >
              <ChevronDown className="size-3" strokeWidth={2} />
            </button>
          </div>
          <div className="flex items-center">
            <button
              type="button"
              onClick={onDuplicate}
              title="Duplicate page"
              aria-label="Duplicate page"
              className="grid size-5 place-items-center rounded text-zinc-500 transition-colors hover:bg-white/10 hover:text-white"
            >
              <Copy className="size-3" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={onDelete}
              disabled={!canDelete}
              title={
                canDelete
                  ? "Delete page"
                  : "A document needs at least one page"
              }
              aria-label="Delete page"
              className="grid size-5 place-items-center rounded text-zinc-500 transition-colors hover:bg-red-500/15 hover:text-red-300 disabled:pointer-events-none disabled:opacity-25"
            >
              <Trash2 className="size-3" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
