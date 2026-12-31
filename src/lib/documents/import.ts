import { createImageShape, newId } from "@/lib/editor/factories";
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

/**
 * Reads a file chosen with the system file picker. SVGs are converted to
 * editor shapes; `.vectorpilot`/`.json` documents (plus legacy `.coral`) are
 * validated and restored; each PDF page imports as its own page using the
 * PDF page size, with vector artwork and text as editable layers and a
 * full-page image only when the page could not be interpreted.
 */
export async function importDesignFile(
  file: File,
  artboard: Artboard,
): Promise<ImportedDocument> {
  const fallbackName = fileNameToTitle(file.name);

  if (isPdfFile(file)) {
    const pdf = await readPdfPages(file, { maxPages: MAX_PAGES });
    const warnings: string[] = [];
    if (pdf.truncated) {
      warnings.push(
        `Imported the first ${pdf.pages.length} of ${pdf.pageCount} pages from this PDF (up to ${MAX_PAGES} pages).`,
      );
    }

    const pages: Page[] = pdf.pages.map((pdfPage, index) => {
      const nextArtboard = pdfPage.artboard;
      let shapes = pdfPage.shapes;

      if (pdfPage.rasterized && pdfPage.image) {
        const image = createImageShape(
          {
            src: pdfPage.image.dataUrl,
            width: pdfPage.image.width,
            height: pdfPage.image.height,
          },
          nextArtboard,
          pdf.pages.length > 1
            ? `${fallbackName} · Page ${index + 1}`
            : fallbackName,
        );
        shapes = [
          {
            ...image,
            x: 0,
            y: 0,
            width: nextArtboard.width,
            height: nextArtboard.height,
          },
        ];
      }

      for (const warning of pdfPage.warnings) {
        if (warnings.length >= 4) break;
        if (!warnings.includes(warning)) warnings.push(warning);
      }

      return {
        id: newId(),
        name: `Page ${index + 1}`,
        artboard: nextArtboard,
        groups: [],
        shapes,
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
      warnings,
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
