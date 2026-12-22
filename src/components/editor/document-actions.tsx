"use client";

import { useEffect, useRef, useState } from "react";
import {
  Braces,
  ChevronDown,
  Download,
  FileCode2,
  FilePlus2,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Save,
  Sparkles,
  Upload,
} from "lucide-react";
import { useBillingStore } from "@/lib/billing/store";
import {
  createNewDocument,
  downloadDesign,
  hasUnsavedChanges,
  importSelectedFile,
  saveCurrentDocument,
} from "@/lib/documents/actions";
import type { DownloadFormat } from "@/lib/documents/export";
import { isRasterImageFile } from "@/lib/documents/import-image";
import { useEditorStore } from "@/lib/editor/store";
import { useUiStore } from "@/lib/ui/store";

const SECONDARY_BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/5 bg-white/[0.03] px-2.5 text-[11px] font-medium text-zinc-300 transition-colors hover:border-white/10 hover:bg-white/[0.07] hover:text-white disabled:pointer-events-none disabled:opacity-40";

const EXPORT_OPTIONS: {
  format: DownloadFormat;
  label: string;
  description: string;
  icon: typeof FileCode2;
}[] = [
  {
    format: "svg",
    label: "SVG",
    description: "Current page · scalable vector file",
    icon: FileCode2,
  },
  {
    format: "png",
    label: "PNG",
    description: "Current page · 2× raster image",
    icon: ImageIcon,
  },
  {
    format: "pdf",
    label: "PDF",
    description: "All pages · print-ready vector document",
    icon: FileText,
  },
  {
    format: "vectorpilot",
    label: "VectorPilot file",
    description: "All pages · editable .vectorpilot document",
    icon: Braces,
  },
];

export function DocumentActions() {
  const saveState = useEditorStore((state) => state.saveState);
  const hasArtwork = useEditorStore((state) =>
    state.pages.some((page) => page.shapes.length > 0),
  );
  const openDocuments = useUiStore((state) => state.openDocuments);
  const openUpgrade = useUiStore((state) => state.openUpgrade);
  const billing = useBillingStore((state) => state.status);

  const [exportOpen, setExportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const saving = saveState === "saving";

  useEffect(() => {
    if (!exportOpen) return;

    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setExportOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExportOpen(false);
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [exportOpen]);

  const startNew = () => {
    if (
      hasUnsavedChanges() &&
      !window.confirm(
        "Start a new document? Unsaved changes will be lost.",
      )
    ) {
      return;
    }
    createNewDocument();
  };

  const handleFile = async (file: File) => {
    // Images are added as a layer; documents and PDFs replace the workspace.
    if (
      !isRasterImageFile(file) &&
      hasUnsavedChanges() &&
      !window.confirm(
        "Importing replaces the current document. Continue without saving?",
      )
    ) {
      return;
    }
    setImporting(true);
    try {
      await importSelectedFile(file);
    } finally {
      setImporting(false);
    }
  };

  const chooseExport = (format: DownloadFormat) => {
    setExportOpen(false);
    void downloadDesign(format);
  };

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        onClick={startNew}
        title="New document"
        aria-label="New document"
        className={`${SECONDARY_BUTTON} px-2`}
      >
        <FilePlus2 className="size-3.5" strokeWidth={1.75} />
      </button>

      <button
        type="button"
        onClick={openDocuments}
        title="Open saved designs (Ctrl/⌘ O)"
        aria-label="Open saved designs"
        className={`${SECONDARY_BUTTON} px-2.5`}
      >
        <FolderOpen className="size-3.5" strokeWidth={1.75} />
        <span className="hidden lg:inline">Open</span>
      </button>

      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        disabled={importing}
        title={
          importing
            ? "Importing…"
            : "Import an image, SVG, PDF or .vectorpilot file from your computer"
        }
        aria-label="Import from system"
        className={`${SECONDARY_BUTTON} px-2`}
      >
        {importing ? (
          <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} />
        ) : (
          <Upload className="size-3.5" strokeWidth={1.75} />
        )}
      </button>

      <input
        ref={fileRef}
        type="file"
        accept=".svg,.vectorpilot,.coral,.json,.pdf,image/*,application/pdf,application/json"
        aria-label="Choose a file to import"
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void handleFile(file);
        }}
      />

      <button
        type="button"
        onClick={() => void saveCurrentDocument()}
        disabled={saving}
        title="Save document (Ctrl/⌘ S)"
        aria-label="Save document"
        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-b from-[#ff7d69] to-[#f25843] px-3 text-[11px] font-semibold text-white shadow-lg shadow-[#ff6b57]/20 transition-opacity hover:opacity-90 disabled:pointer-events-none disabled:opacity-50"
      >
        <Save className="size-3.5" strokeWidth={2} />
        <span className="hidden sm:inline">{saving ? "Saving…" : "Save"}</span>
      </button>

      <div ref={menuRef} className="relative">
        <button
          type="button"
          onClick={() => setExportOpen((open) => !open)}
          disabled={!hasArtwork}
          title={
            !hasArtwork
              ? "Draw something first"
              : "Download SVG, PNG, PDF or a .vectorpilot file"
          }
          aria-label="Download design"
          aria-haspopup="menu"
          aria-expanded={exportOpen}
          className={SECONDARY_BUTTON}
        >
          <Download className="size-3.5" strokeWidth={1.75} />
          <span className="hidden lg:inline">Download</span>
          <ChevronDown
            className={`size-3 transition-transform ${exportOpen ? "rotate-180" : ""}`}
            strokeWidth={2}
          />
        </button>

        {exportOpen && (
          <div
            role="menu"
            aria-label="Download format"
            className="absolute right-0 top-full z-40 mt-1.5 w-60 overflow-hidden rounded-xl border border-white/10 bg-[#151821] p-1 shadow-2xl shadow-black/60"
          >
            {EXPORT_OPTIONS.map((option) => {
              const Icon = option.icon;
              return (
                <button
                  key={option.format}
                  type="button"
                  role="menuitem"
                  onClick={() => chooseExport(option.format)}
                  className="flex w-full items-start gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-white/[0.06]"
                >
                  <Icon
                    className="mt-0.5 size-4 shrink-0 text-[#ff8f7f]"
                    strokeWidth={1.75}
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-zinc-100">
                      {option.label}
                    </span>
                    <span className="block text-[10px] text-zinc-500">
                      {option.description}
                    </span>
                  </span>
                </button>
              );
            })}

            {billing && (
              <div className="mt-1 border-t border-white/5 px-3 pb-1 pt-2.5">
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="inline-flex items-center gap-1 font-medium text-zinc-300">
                    {billing.plan === "pro" ? (
                      <>
                        <Sparkles
                          className="size-3 text-[#ff9a8c]"
                          strokeWidth={1.75}
                        />
                        Pro plan
                      </>
                    ) : (
                      "Free plan"
                    )}
                  </span>
                  {billing.plan === "pro" ? (
                    <span className="text-zinc-500">Unlimited exports</span>
                  ) : (
                    <span className="tabular-nums text-zinc-500">
                      {billing.usage.remaining ?? 0} of{" "}
                      {billing.usage.limit ?? 3} left
                    </span>
                  )}
                </div>
                {billing.plan === "free" && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setExportOpen(false);
                      openUpgrade("plans");
                    }}
                    className="mt-2 inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-lg border border-[#ff6b57]/25 bg-[#ff6b57]/10 text-[10px] font-semibold text-[#ff9a8c] transition-colors hover:border-[#ff6b57]/40 hover:bg-[#ff6b57]/15 hover:text-white"
                  >
                    <Sparkles className="size-3" strokeWidth={1.75} />
                    Upgrade to Pro
                  </button>
                )}
                {billing.plan === "free" && (
                  <p className="mt-1.5 text-[9px] leading-relaxed text-zinc-500">
                    Distinct designs exported this month. Re-downloading a
                    counted design is free.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
