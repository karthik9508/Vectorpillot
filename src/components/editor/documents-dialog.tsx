"use client";

import { useCallback, useEffect, useState } from "react";
import {
  FilePlus2,
  FolderOpen,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import {
  createNewDocument,
  deleteSavedDocument,
  hasUnsavedChanges,
  listSavedDocuments,
  openSavedDocument,
} from "@/lib/documents/actions";
import type { DocumentSummary } from "@/lib/documents/model";
import { useUiStore } from "@/lib/ui/store";

export function DocumentsDialog() {
  const open = useUiStore((state) => state.documentsOpen);
  if (!open) return null;

  return <DialogBody />;
}

function DialogBody() {
  const close = useUiStore((state) => state.closeDocuments);
  const [documents, setDocuments] = useState<DocumentSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const next = await listSavedDocuments();
      setDocuments(next);
      setError(null);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The document list could not be loaded.",
      );
    }
  }, []);

  useEffect(() => {
    let active = true;

    listSavedDocuments().then(
      (next) => {
        if (active) setDocuments(next);
      },
      (cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "The document list could not be loaded.",
          );
        }
      },
    );

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close]);

  const handleOpen = async (document: DocumentSummary) => {
    if (
      hasUnsavedChanges() &&
      !window.confirm("Discard unsaved changes and open this document?")
    ) {
      return;
    }

    setBusyId(document.id);
    const opened = await openSavedDocument(document.id);
    setBusyId(null);
    if (opened) close();
  };

  const handleDelete = async (document: DocumentSummary) => {
    if (
      !window.confirm(
        `Delete “${document.name}”? This can't be undone.`,
      )
    ) {
      return;
    }

    setBusyId(document.id);
    const deleted = await deleteSavedDocument(document.id);
    if (deleted) await reload();
    setBusyId(null);
  };

  const handleNew = () => {
    if (
      hasUnsavedChanges() &&
      !window.confirm(
        "Start a new document? Unsaved changes will be lost.",
      )
    ) {
      return;
    }
    createNewDocument();
    close();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onPointerDown={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="documents-title"
        className="flex max-h-[min(640px,calc(100dvh-2rem))] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#14161c] shadow-2xl shadow-black/60"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-white/5 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#ff6b57]/10 text-[#ff8f7f]">
              <FolderOpen className="size-4" strokeWidth={1.75} />
            </div>
            <div>
              <h2
                id="documents-title"
                className="text-sm font-semibold text-zinc-100"
              >
                Your documents
              </h2>
              <p className="mt-0.5 text-[11px] text-zinc-500">
                Saved by the VectorPilot API — open one to keep editing.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close documents"
            className="grid size-7 shrink-0 place-items-center rounded-lg text-zinc-500 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="size-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="min-h-48 flex-1 overflow-y-auto px-3 py-3">
          {documents === null && !error && (
            <div className="flex h-40 flex-col items-center justify-center gap-2 text-[11px] text-zinc-500">
              <Loader2 className="size-4 animate-spin" strokeWidth={1.75} />
              Loading documents…
            </div>
          )}

          {error && (
            <div className="flex h-40 flex-col items-center justify-center gap-3 px-6 text-center">
              <p className="text-[11px] text-red-300">{error}</p>
              <button
                type="button"
                onClick={() => void reload()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-zinc-300 hover:bg-white/[0.08]"
              >
                <RefreshCw className="size-3" strokeWidth={2} />
                Try again
              </button>
            </div>
          )}

          {documents && documents.length === 0 && (
            <div className="mx-1 mt-1 rounded-xl border border-dashed border-white/10 px-4 py-10 text-center">
              <p className="text-xs font-medium text-zinc-300">
                No saved documents yet
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
                Draw on the canvas, then press{" "}
                <span className="font-medium text-zinc-400">Save</span> to store
                the design here.
              </p>
            </div>
          )}

          {documents && documents.length > 0 && (
            <ul className="space-y-1">
              {documents.map((document) => {
                const busy = busyId === document.id;
                return (
                  <li
                    key={document.id}
                    className="group flex items-center gap-1 rounded-xl pr-1 transition-colors hover:bg-white/[0.04]"
                  >
                    <button
                      type="button"
                      onClick={() => void handleOpen(document)}
                      disabled={busyId !== null}
                      className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left disabled:opacity-60"
                    >
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-white/5 bg-white/[0.03] text-zinc-500">
                        {busy ? (
                          <Loader2
                            className="size-3.5 animate-spin"
                            strokeWidth={1.75}
                          />
                        ) : (
                          <FolderOpen
                            className="size-3.5"
                            strokeWidth={1.75}
                          />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium text-zinc-100">
                          {document.name}
                        </span>
                        <span className="mt-0.5 block truncate text-[10px] text-zinc-500">
                          {document.pageCount}{" "}
                          {document.pageCount === 1 ? "page" : "pages"} ·{" "}
                          {document.artboard.width} ×{" "}
                          {document.artboard.height} ·{" "}
                          {document.shapeCount}{" "}
                          {document.shapeCount === 1 ? "layer" : "layers"} ·{" "}
                          {formatUpdated(document.updatedAt)}
                        </span>
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDelete(document)}
                      disabled={busyId !== null}
                      aria-label={`Delete ${document.name}`}
                      className="grid size-7 shrink-0 place-items-center rounded-lg text-zinc-600 opacity-0 transition-all hover:bg-red-500/10 hover:text-red-300 focus-visible:opacity-100 disabled:opacity-30 group-hover:opacity-100"
                    >
                      <Trash2 className="size-3.5" strokeWidth={1.75} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-white/5 px-4 py-3">
          <button
            type="button"
            onClick={handleNew}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
          >
            <FilePlus2 className="size-3.5" strokeWidth={1.75} />
            New blank document
          </button>
          <button
            type="button"
            onClick={close}
            className="rounded-lg px-3 py-1.5 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-white/5 hover:text-zinc-200"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function formatUpdated(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown time";

  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
