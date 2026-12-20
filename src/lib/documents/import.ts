import { createImageShape, newId } from "@/lib/editor/factories";
import { MAX_PAGE_SIZE, MIN_PAGE_SIZE } from "@/lib/editor/page-presets";
import type { Artboard, Group, Page, Shape } from "@/lib/editor/types";
import { isPdfFile, readPdfPages } from "./import-pdf";
import { parseSvgArtwork } from "./import-svg";
import { MAX_PAGES, parseVectorPilotFile } from "./model";

export type ImportedDocument = {
  name: string;
  artboard: Artboard;
  groups: Group[];
  shapes: Shape[];
  /** Present when the source had more than one page (or a page list). */
  pages?: Page[];
  warnings: string[];
  /** Positive note shown when the import succeeded with more than one page. */
  summary?: string;
};

function fileNameToTitle(name: string): string {
  const base = name.replace(/\.[^.]+$/, "").trim();
  return base || "Imported design";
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

/**
 * Reads a file chosen with the system file picker. SVGs are converted to
 * editor shapes; `.vectorpilot`/`.json` documents (plus legacy `.coral`) are
 * validated and restored; each PDF page imports as its own page holding a
 * full-page image layer and using the PDF page size.
 */
export async function importDesignFile(
  file: File,
  artboard: Artboard,
): Promise<ImportedDocument> {
  const fallbackName = fileNameToTitle(file.name);

  if (isPdfFile(file)) {
    const pdf = await readPdfPages(file, { maxPages: MAX_PAGES });
    const pages: Page[] = pdf.pages.map((pdfPage, index) => {
      const nextArtboard = pdfPageToArtboard(
        pdfPage.pageWidth,
        pdfPage.pageHeight,
      );
      const image = createImageShape(
        { src: pdfPage.dataUrl, width: pdfPage.width, height: pdfPage.height },
        nextArtboard,
        pdf.pages.length > 1
          ? `${fallbackName} · Page ${index + 1}`
          : fallbackName,
      );

      return {
        id: newId(),
        name: `Page ${index + 1}`,
        artboard: nextArtboard,
        groups: [],
        shapes: [
          {
            ...image,
            x: 0,
            y: 0,
            width: nextArtboard.width,
            height: nextArtboard.height,
          },
        ],
      };
    });
    if (pages.length === 0) {
      throw new Error("This PDF has no pages to import.");
    }
    const primary = pages[0];

    return {
      name: fallbackName,
      artboard: primary.artboard,
      groups: primary.groups,
      shapes: primary.shapes,
      pages,
      warnings: pdf.truncated
        ? [
            `Imported the first ${pages.length} of ${pdf.pageCount} pages from this PDF (up to ${MAX_PAGES} pages).`,
          ]
        : [],
      summary:
        pages.length > 1
          ? `Imported ${pages.length} pages from this PDF`
          : undefined,
    };
  }

  const text = await file.text();
  const trimmed = text.trimStart();

  const looksLikeSvg =
    /\.svg$/i.test(file.name) ||
    file.type === "image/svg+xml" ||
    trimmed.startsWith("<");

  if (looksLikeSvg) {
    const result = parseSvgArtwork(text, artboard);
    return {
      name: fallbackName,
      artboard,
      groups: [],
      shapes: result.shapes,
      warnings:
        result.skipped > 0
          ? [
              `${result.skipped} unsupported SVG ${
                result.skipped === 1 ? "element was" : "elements were"
              } skipped.`,
            ]
          : [],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("This file isn't valid JSON or SVG.");
  }

  const document = parseVectorPilotFile(parsed);
  if (!document) {
    throw new Error(
      "This file isn't a VectorPilot document. Choose a .vectorpilot, .json, .svg or .pdf file.",
    );
  }

  return {
    name: document.name || fallbackName,
    artboard: document.artboard,
    groups: document.groups,
    shapes: document.shapes,
    pages: document.pages,
    warnings: [],
    summary:
      document.pages.length > 1
        ? `Imported ${document.pages.length} pages`
        : undefined,
  };
}
