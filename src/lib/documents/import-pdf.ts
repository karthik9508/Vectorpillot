/**
 * PDF import helpers.
 *
 * PDFs are rendered with PDF.js and each page is embedded as a PNG image
 * layer on its own VectorPilot page. VectorPilot does not reinterpret
 * arbitrary PDF drawing operators as editable shapes, so rasterizing keeps
 * the import predictable and offline.
 */

import type { PDFPageProxy } from "pdfjs-dist";

export const MAX_PDF_BYTES = 25 * 1024 * 1024;
export const MAX_PDF_PAGES = 100;
const MAX_PDF_DIMENSION = 2048;
const TARGET_PDF_DIMENSION = 1600;

export type PdfPageImage = {
  dataUrl: string;
  width: number;
  height: number;
  /** Page size in PDF points (72 DPI). */
  pageWidth: number;
  pageHeight: number;
};

export type PdfDocumentImages = {
  pages: PdfPageImage[];
  /** Total pages in the source PDF, including any beyond the import limit. */
  pageCount: number;
  truncated: boolean;
};

/** True for files that should be treated as PDF documents. */
export function isPdfFile(file: File): boolean {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

let workerConfigured = false;

async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist");

  if (!workerConfigured) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "../../../node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
    workerConfigured = true;
  }

  return pdfjs;
}

function isPasswordError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "PasswordException" || /password/i.test(error.message))
  );
}

/** Renders one PDF page to a PNG data URL while it can still be disposed. */
async function renderPdfPage(page: PDFPageProxy): Promise<PdfPageImage> {
  const pageSize = page.getViewport({ scale: 1 });
  const longestSide = Math.max(pageSize.width, pageSize.height, 1);
  const scale = Math.min(
    MAX_PDF_DIMENSION / longestSide,
    Math.max(1, TARGET_PDF_DIMENSION / longestSide),
  );
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));

  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas rendering is unavailable.");

  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";

  try {
    await page.render({
      canvas,
      viewport,
      background: "#ffffff",
    }).promise;

    return {
      dataUrl: canvas.toDataURL("image/png"),
      width: canvas.width,
      height: canvas.height,
      pageWidth: pageSize.width,
      pageHeight: pageSize.height,
    };
  } finally {
    // Release the backing bitmap before rendering the next page.
    canvas.width = 1;
    canvas.height = 1;
  }
}

/**
 * Renders every page of a PDF (up to `maxPages`) to PNG data URLs. Page sizes
 * are returned in PDF points so callers can map them to artboard pixels at
 * 96 DPI.
 */
export async function readPdfPages(
  file: File,
  options: {
    maxPages?: number;
    onProgress?: (rendered: number, total: number) => void;
  } = {},
): Promise<PdfDocumentImages> {
  if (!isPdfFile(file)) {
    throw new Error("Choose a PDF file.");
  }

  if (file.size > MAX_PDF_BYTES) {
    throw new Error(
      `PDFs must be smaller than ${Math.round(MAX_PDF_BYTES / (1024 * 1024))} MB.`,
    );
  }

  const maxPages = Math.max(
    1,
    Math.min(MAX_PDF_PAGES, Math.floor(options.maxPages ?? MAX_PDF_PAGES)),
  );
  const pdfjs = await loadPdfjs();
  let loadingTask: ReturnType<typeof pdfjs.getDocument> | null = null;

  try {
    const data = new Uint8Array(await file.arrayBuffer());
    loadingTask = pdfjs.getDocument({
      data,
      useWorkerFetch: true,
    });
    const pdf = await loadingTask.promise;
    const pageCount = pdf.numPages;
    const renderCount = Math.min(pageCount, maxPages);
    const pages: PdfPageImage[] = [];

    for (let pageNumber = 1; pageNumber <= renderCount; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      try {
        pages.push(await renderPdfPage(page));
      } finally {
        page.cleanup();
      }
      options.onProgress?.(pageNumber, renderCount);
    }

    return {
      pages,
      pageCount,
      truncated: pageCount > renderCount,
    };
  } catch (error) {
    if (isPasswordError(error)) {
      throw new Error(
        "This PDF is password-protected. Unlock it first and try again.",
      );
    }
    throw new Error(
      "This PDF could not be opened. Try exporting it again or use another file.",
    );
  } finally {
    try {
      await loadingTask?.destroy();
    } catch {
      // Ignore cleanup errors after a failed load.
    }
  }
}
