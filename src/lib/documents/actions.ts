"use client";

/**
 * Client-side document actions shared by the toolbar, dialogs and shortcuts.
 * Each action owns its network call, store updates and user feedback so the
 * UI components stay small.
 */

import {
  authorizeDesignExport,
  reportExportDenied,
  transferDraftDesignKey,
} from "@/lib/billing/actions";
import { createImageShape } from "@/lib/editor/factories";
import { useEditorStore } from "@/lib/editor/store";
import { useToastStore } from "@/lib/ui/toast";
import {
  exportVectorPilotFile,
  exportPdfPagesFile,
  exportPngFile,
  exportSvgFile,
  type DownloadFormat,
} from "./export";
import { importDesignFile } from "./import";
import { isRasterImageFile, readImageFile } from "./import-image";
import type { DocumentSummary, VectorPilotDocument } from "./model";

function toast(message: string, tone: "success" | "error" | "info" = "info") {
  useToastStore.getState().push(message, tone);
}

export function hasUnsavedChanges(): boolean {
  const state = useEditorStore.getState();
  return state.revision !== state.savedRevision;
}

export async function saveCurrentDocument(): Promise<boolean> {
  const state = useEditorStore.getState();
  if (state.saveState === "saving") return false;

  const revision = state.revision;
  const wasDraft = state.documentId === null;
  const draftKey = `draft:${state.draftId}`;
  state.beginSave();

  try {
    const response = await fetch("/api/documents", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: state.documentId ?? undefined,
        name: state.documentName,
        artboard: state.artboard,
        groups: state.groups,
        shapes: state.shapes,
        pages: state.pages,
      }),
    });

    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      throw new Error(payload?.error ?? `Save failed (${response.status}).`);
    }

    const document = (await response.json()) as VectorPilotDocument;
    useEditorStore.getState().completeSave({
      id: document.id,
      name: document.name,
      updatedAt: document.updatedAt,
      revision,
    });
    if (wasDraft) {
      await transferDraftDesignKey(draftKey, `doc:${document.id}`);
    }
    toast(`Saved “${document.name}”`, "success");
    return true;
  } catch (error) {
    useEditorStore.getState().failSave();
    toast(
      error instanceof Error ? error.message : "The design could not be saved.",
      "error",
    );
    return false;
  }
}

export async function listSavedDocuments(): Promise<DocumentSummary[]> {
  const response = await fetch("/api/documents", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Could not load documents (${response.status}).`);
  }

  const payload = (await response.json()) as {
    documents?: DocumentSummary[];
  };
  return payload.documents ?? [];
}

export async function openSavedDocument(id: string): Promise<boolean> {
  try {
    const response = await fetch(`/api/documents/${id}`, {
      cache: "no-store",
    });

    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      throw new Error(payload?.error ?? "The document could not be opened.");
    }

    const document = (await response.json()) as VectorPilotDocument;
    useEditorStore.getState().loadDocument(document);
    toast(`Opened “${document.name}”`, "success");
    return true;
  } catch (error) {
    toast(
      error instanceof Error
        ? error.message
        : "The document could not be opened.",
      "error",
    );
    return false;
  }
}

export async function deleteSavedDocument(id: string): Promise<boolean> {
  try {
    const response = await fetch(`/api/documents/${id}`, {
      method: "DELETE",
    });

    if (!response.ok && response.status !== 404) {
      throw new Error("The document could not be deleted.");
    }

    const state = useEditorStore.getState();
    if (state.documentId === id) state.detachDocument();
    toast("Document deleted", "info");
    return true;
  } catch (error) {
    toast(
      error instanceof Error
        ? error.message
        : "The document could not be deleted.",
      "error",
    );
    return false;
  }
}

export async function downloadDesign(format: DownloadFormat): Promise<void> {
  const decision = await authorizeDesignExport();
  if (!decision.allowed) {
    const message = reportExportDenied(decision);
    if (message) toast(message, "error");
    return;
  }

  const { documentName, shapes, artboard, pages } =
    useEditorStore.getState();

  try {
    if (format === "svg") {
      const filename = await exportSvgFile(documentName, shapes, artboard);
      toast(`Downloaded ${filename}`, "success");
      return;
    }

    if (format === "png") {
      const filename = await exportPngFile(documentName, shapes, artboard);
      toast(`Downloaded ${filename}`, "success");
      return;
    }

    if (format === "pdf") {
      const filename = await exportPdfPagesFile(
        documentName,
        pages.map((page) => ({
          shapes: page.shapes,
          artboard: page.artboard,
        })),
      );
      toast(
        `Downloaded ${filename} (${pages.length} ${
          pages.length === 1 ? "page" : "pages"
        })`,
        "success",
      );
      return;
    }

    const filename = exportVectorPilotFile(documentName, pages);
    toast(`Downloaded ${filename}`, "success");
  } catch (error) {
    toast(
      error instanceof Error ? error.message : "The download failed.",
      "error",
    );
  }
}

export async function importFromSystem(file: File): Promise<boolean> {
  const state = useEditorStore.getState();

  try {
    const imported = await importDesignFile(file, state.artboard);
    state.loadImported(imported);
    toast(
      imported.warnings[0] ??
        imported.summary ??
        `Imported “${imported.name}”`,
      imported.warnings.length > 0 ? "info" : "success",
    );
    return true;
  } catch (error) {
    toast(
      error instanceof Error ? error.message : "The file could not be imported.",
      "error",
    );
    return false;
  }
}

/**
 * Adds an image file as a new layer instead of replacing the canvas, so
 * pictures can be combined with the current design.
 */
export async function addImageFromSystem(file: File): Promise<boolean> {
  try {
    const image = await readImageFile(file);
    const state = useEditorStore.getState();
    const base = file.name.replace(/\.[^.]+$/, "").trim();
    const shape = createImageShape(
      { src: image.dataUrl, width: image.width, height: image.height },
      state.artboard,
      base ? base.slice(0, 80) : "Image",
    );

    state.checkpoint();
    state.addShape(shape);
    state.selectShape(shape.id);
    toast(`Added “${shape.name}”`, "success");
    return true;
  } catch (error) {
    toast(
      error instanceof Error ? error.message : "The image could not be imported.",
      "error",
    );
    return false;
  }
}

/** Routes a chosen file to the image layer or document import pipeline. */
export async function importSelectedFile(file: File): Promise<boolean> {
  if (isRasterImageFile(file)) return addImageFromSystem(file);
  return importFromSystem(file);
}

export function createNewDocument(): void {
  useEditorStore.getState().newDocument();
  toast("New blank document", "info");
}
