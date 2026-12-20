import { createImageShape } from "@/lib/editor/factories";
import { MAX_PAGE_SIZE, MIN_PAGE_SIZE } from "@/lib/editor/page-presets";
import type { Artboard, Group, Shape } from "@/lib/editor/types";
import { isPdfFile, readPdfFirstPage } from "./import-pdf";
import { parseSvgArtwork } from "./import-svg";
import { parseVectorPilotFile } from "./model";

export type ImportedDocument = {
  name: string;
  artboard: Artboard;
  groups: Group[];
  shapes: Shape[];
  warnings: string[];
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
 * validated and restored; PDFs import their first page as a full-page image
 * layer and adopt the PDF page size.
 */
export async function importDesignFile(
  file: File,
  artboard: Artboard,
): Promise<ImportedDocument> {
  const fallbackName = fileNameToTitle(file.name);

  if (isPdfFile(file)) {
    const page = await readPdfFirstPage(file);
    const nextArtboard = pdfPageToArtboard(page.pageWidth, page.pageHeight);
    const image = createImageShape(
      { src: page.dataUrl, width: page.width, height: page.height },
      nextArtboard,
      fallbackName,
    );

    return {
      name: fallbackName,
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
      warnings:
        page.pageCount > 1
          ? [`Imported page 1 of ${page.pageCount} from this PDF.`]
          : [],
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
    warnings: [],
  };
}
