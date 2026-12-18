import type { Artboard, Group, Shape } from "@/lib/editor/types";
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

/**
 * Reads a file chosen with the system file picker. SVGs are converted to
 * editor shapes; `.vectorpilot`/`.json` documents (plus legacy `.coral`) are
 * validated and restored.
 */
export async function importDesignFile(
  file: File,
  artboard: Artboard,
): Promise<ImportedDocument> {
  const text = await file.text();
  const fallbackName = fileNameToTitle(file.name);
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
      "This file isn't a VectorPilot document. Choose a .vectorpilot, .json or .svg file.",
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
