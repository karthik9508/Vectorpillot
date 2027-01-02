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
import { createImageShape, nextShapeName } from "@/lib/editor/factories";
import { useEditorStore } from "@/lib/editor/store";
import { useToastStore } from "@/lib/ui/toast";
import {
  normalizeImageMime,
  pickClipboardImageMime,
  readClipboardImage,
} from "./clipboard-image";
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

/**
 * The internal shape clipboard lives in memory only, so a browser image copied
 * in another tab can still compete with it on paste. Track whether the window
 * lost focus since the last in-app copy to decide which one the user intends.
 */
let windowBlurredSinceInternalCopy = true;

export function noteInternalClipboardCopy(): void {
  windowBlurredSinceInternalCopy = false;
}

export function noteWindowBlur(): void {
  windowBlurredSinceInternalCopy = true;
}

export function hasFreshInternalClipboard(): boolean {
  const clipboard = useEditorStore.getState().clipboard;
  return Boolean(
    clipboard &&
      clipboard.shapes.length > 0 &&
      !windowBlurredSinceInternalCopy,
  );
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

/**
 * Adds images copied from the browser clipboard as ordinary image layers.
 * Original bytes are preserved when the browser provides a supported format
 * that fits document limits, so pasted pixels look the same as the copy.
 */
export async function pasteClipboardImages(files: Blob[]): Promise<boolean> {
  if (files.length === 0) return false;

  try {
    const images = [];
    for (const file of files) {
      images.push(await readClipboardImage(file));
    }

    const state = useEditorStore.getState();
    const artboard = state.artboard;
    const names = [...state.shapes];
    const shapes = images.map((image, index) => {
      const shape = createImageShape(
        { src: image.dataUrl, width: image.width, height: image.height },
        artboard,
        nextShapeName(names, "image"),
      );
      names.push(shape);

      if (images.length > 1) {
        const offset = index * 24;
        const maxX = Math.max(0, artboard.width - shape.width);
        const maxY = Math.max(0, artboard.height - shape.height);
        shape.x = Math.min(maxX, Math.max(0, shape.x + offset));
        shape.y = Math.min(maxY, Math.max(0, shape.y + offset));
      }

      return shape;
    });

    state.checkpoint();
    state.addShapes(shapes);
    toast(
      shapes.length === 1
        ? `Pasted “${shapes[0].name}”`
        : `Pasted ${shapes.length} images`,
      "success",
    );
    return true;
  } catch (error) {
    toast(
      error instanceof Error
        ? error.message
        : "The copied image could not be pasted.",
      "error",
    );
    return false;
  }
}

async function readSystemClipboardImages(): Promise<Blob[]> {
  if (typeof navigator === "undefined") return [];
  const clipboard = navigator.clipboard;
  if (!clipboard || typeof clipboard.read !== "function") return [];

  try {
    const items = await clipboard.read();
    const blobs: Blob[] = [];
    for (const item of items) {
      const mime = pickClipboardImageMime(item.types);
      if (!mime) continue;
      const actualType =
        item.types.find((type) => normalizeImageMime(type) === mime) ?? mime;
      try {
        blobs.push(await item.getType(actualType));
      } catch {
        // Try the remaining clipboard items.
      }
    }
    return blobs;
  } catch {
    return [];
  }
}

/** Paste action used by the custom context menu. */
export async function pasteFromClipboard(): Promise<boolean> {
  const state = useEditorStore.getState();
  const internal = state.clipboard;
  const hasInternal = Boolean(internal && internal.shapes.length > 0);

  if (hasInternal && !windowBlurredSinceInternalCopy) {
    state.pasteClipboard();
    return true;
  }

  const blobs = await readSystemClipboardImages();
  if (blobs.length > 0) {
    return pasteClipboardImages(blobs);
  }

  if (hasInternal) {
    useEditorStore.getState().pasteClipboard();
    return true;
  }

  toast(
    "No image found on the clipboard. Copy an image and press Ctrl/⌘ V.",
    "info",
  );
  return false;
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
