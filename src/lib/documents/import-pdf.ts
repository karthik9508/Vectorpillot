/**
 * PDF import helpers.
 *
 * PDFs are rendered with PDF.js and the first page is embedded as a PNG image
 * layer. VectorPilot does not reinterpret arbitrary PDF drawing operators as
 * editable shapes, so rasterizing keeps the import predictable and offline.
 */

export const MAX_PDF_BYTES = 25 * 1024 * 1024;
const MAX_PDF_DIMENSION = 2048;
const TARGET_PDF_DIMENSION = 1600;

export type PdfPageImage = {
  dataUrl: string;
  width: number;
  height: number;
  /** Page size in PDF points (72 DPI). */
  pageWidth: number;
  pageHeight: number;
  pageCount: number;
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

/**
 * Renders the first page of a PDF to a PNG data URL. The returned page size is
 * in PDF points so callers can map it to artboard pixels at 96 DPI.
 */
export async function readPdfFirstPage(file: File): Promise<PdfPageImage> {
  if (!isPdfFile(file)) {
    throw new Error("Choose a PDF file.");
  }

  if (file.size > MAX_PDF_BYTES) {
    throw new Error(
      `PDFs must be smaller than ${Math.round(MAX_PDF_BYTES / (1024 * 1024))} MB.`,
    );
  }

  const pdfjs = await loadPdfjs();
  let loadingTask: ReturnType<typeof pdfjs.getDocument> | null = null;

  try {
    const data = new Uint8Array(await file.arrayBuffer());
    loadingTask = pdfjs.getDocument({
      data,
      useWorkerFetch: true,
    });
    const pdf = await loadingTask.promise;

    const page = await pdf.getPage(1);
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
      pageCount: pdf.numPages,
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
