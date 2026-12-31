/**
 * PDF import helpers.
 *
 * Each PDF page is interpreted client-side with PDF.js's display operator
 * list so vector paths, strokes, text and raster XObjects become ordinary
 * editable VectorPilot layers. When a page cannot be interpreted (or contains
 * only unsupported artwork), it falls back to a full-page PNG render so the
 * import stays predictable and offline.
 */

import { MAX_PAGE_SIZE, MIN_PAGE_SIZE } from "@/lib/editor/page-presets";
import type { Artboard, Shape } from "@/lib/editor/types";
import type { PDFPageProxy } from "pdfjs-dist";
import {
  extractPdfPageVector,
  type PdfMatrix,
} from "./pdf-vector";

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

export type PdfPageImport = {
  /** Editable layers extracted from vector/text/image operators. */
  shapes: Shape[];
  /** Per-page warnings collected while interpreting operators. */
  warnings: string[];
  /** True when the page was embedded as a raster image instead of vectors. */
  rasterized: boolean;
  /** Present when the page fell back to a full-page PNG render. */
  image?: PdfPageImage;
  /** Page size in PDF points (72 DPI). */
  pageWidth: number;
  pageHeight: number;
  /** Editor artboard derived from the PDF page size at 96 DPI. */
  artboard: Artboard;
};

export type PdfDocumentImages = {
  pages: PdfPageImport[];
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

/** PDF points are 72 DPI; the editor stores artboard pixels at 96 DPI. */
function pdfPageToArtboard(width: number, height: number): Artboard {
  const rawWidth = Math.max(1, width * (96 / 72));
  const rawHeight = Math.max(1, height * (96 / 72));
  const scale = Math.min(1, MAX_PAGE_SIZE / Math.max(rawWidth, rawHeight));

  return {
    width: Math.max(MIN_PAGE_SIZE, Math.round(rawWidth * scale)),
    height: Math.max(MIN_PAGE_SIZE, Math.round(rawHeight * scale)),
    background: "#ffffff",
  };
}

function multiplyMatrix(a: PdfMatrix, b: PdfMatrix): PdfMatrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function baseMatrixFor(artboard: Artboard, viewport: {
  width: number;
  height: number;
  transform: number[];
}): PdfMatrix {
  const sx = artboard.width / Math.max(viewport.width, 0.001);
  const sy = artboard.height / Math.max(viewport.height, 0.001);
  const transform = viewport.transform;
  const viewportMatrix: PdfMatrix = [
    transform[0] ?? 1,
    transform[1] ?? 0,
    transform[2] ?? 0,
    transform[3] ?? 1,
    transform[4] ?? 0,
    transform[5] ?? 0,
  ];
  return multiplyMatrix([sx, 0, 0, sy, 0, 0], viewportMatrix);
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

  if (typeof document === "undefined") {
    throw new Error("Canvas rendering is unavailable.");
  }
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
 * Interprets every page of a PDF (up to `maxPages`). Vector pages yield
 * editable layers; raster-only or failed pages fall back to a full-page PNG
 * render. Page sizes are returned in PDF points and mapped to artboard pixels
 * at 96 DPI.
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
    const pages: PdfPageImport[] = [];

    for (let pageNumber = 1; pageNumber <= renderCount; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      try {
        const viewport = page.getViewport({ scale: 1 });
        const pageWidth = viewport.width;
        const pageHeight = viewport.height;
        const artboard = pdfPageToArtboard(pageWidth, pageHeight);

        let shapes: Shape[] = [];
        let warnings: string[] = [];
        let needsRaster = false;

        try {
          const extracted = await extractPdfPageVector(page, {
            ops: pdfjs.OPS as unknown as Record<string, number>,
            baseMatrix: baseMatrixFor(artboard, viewport),
            artboard,
          });
          shapes = extracted.shapes;
          warnings = extracted.warnings;
          needsRaster = extracted.needsRasterFallback;
        } catch {
          needsRaster = true;
        }

        if (shapes.length === 0 && !needsRaster) {
          // An empty page (no visible operators) needs no fallback layer.
          pages.push({
            shapes: [],
            warnings,
            rasterized: false,
            pageWidth,
            pageHeight,
            artboard,
          });
        } else if (!needsRaster) {
          pages.push({
            shapes,
            warnings,
            rasterized: false,
            pageWidth,
            pageHeight,
            artboard,
          });
        } else {
          const image = await renderPdfPage(page);
          pages.push({
            shapes: [],
            warnings: [],
            rasterized: true,
            image,
            pageWidth,
            pageHeight,
            artboard,
          });
        }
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
    if (error instanceof Error && /could not be imported|Canvas rendering/.test(error.message)) {
      throw error;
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
