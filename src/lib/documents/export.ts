/**
 * Browser-side download helpers for SVG, PNG, PDF and `.vectorpilot` documents.
 */

import { buildExportFontCss } from "@/lib/editor/fonts";
import { buildSvgDocument } from "@/lib/editor/svg";
import type { Artboard, Page, Shape } from "@/lib/editor/types";
import { DOCUMENT_VERSION } from "./model";
import { buildPdfDocumentBlob, type PdfPage } from "./pdf";

export type DownloadFormat = "svg" | "png" | "pdf" | "vectorpilot";

export function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

  return slug || "vectorpilot-design";
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();

  // Give the browser a moment to start the download before revoking.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportSvgFile(
  name: string,
  shapes: Shape[],
  artboard: Artboard,
): Promise<string> {
  const filename = `${slugify(name)}.svg`;
  const svg = buildSvgDocument(shapes, artboard, {
    fontCss: await buildExportFontCss(shapes),
  });
  downloadBlob(filename, new Blob([svg], { type: "image/svg+xml" }));
  return filename;
}

async function svgToPngBlob(
  svg: string,
  artboard: Artboard,
  scale: number,
): Promise<Blob> {
  const url = URL.createObjectURL(
    new Blob([svg], { type: "image/svg+xml;charset=utf-8" }),
  );

  try {
    const image = new Image();
    image.decoding = "sync";

    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () =>
        reject(new Error("The design could not be rasterized."));
      image.src = url;
    });

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(artboard.width * scale));
    canvas.height = Math.max(1, Math.round(artboard.height * scale));

    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas rendering is unavailable.");

    context.scale(scale, scale);
    context.drawImage(image, 0, 0, artboard.width, artboard.height);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("PNG export failed."));
      }, "image/png");
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function exportPngFile(
  name: string,
  shapes: Shape[],
  artboard: Artboard,
): Promise<string> {
  const filename = `${slugify(name)}.png`;
  const svg = buildSvgDocument(shapes, artboard, {
    fontCss: await buildExportFontCss(shapes),
  });
  const maxDimension = Math.max(artboard.width, artboard.height);
  const scale = Math.min(2, 4096 / maxDimension);
  const blob = await svgToPngBlob(svg, artboard, Math.max(scale, 0.25));

  downloadBlob(filename, blob);
  return filename;
}

export async function exportPdfFile(
  name: string,
  shapes: Shape[],
  artboard: Artboard,
): Promise<string> {
  return exportPdfPagesFile(name, [{ shapes, artboard }]);
}

export async function exportPdfPagesFile(
  name: string,
  pages: PdfPage[],
): Promise<string> {
  const filename = `${slugify(name)}.pdf`;
  downloadBlob(filename, await buildPdfDocumentBlob(pages));
  return filename;
}

export function exportVectorPilotFile(
  name: string,
  pages: Page[],
): string {
  const filename = `${slugify(name)}.vectorpilot`;
  const primary = pages[0] ?? {
    artboard: { width: 1200, height: 800, background: "#ffffff" },
    groups: [],
    shapes: [],
  };
  // Top-level fields mirror the first page so older VectorPilot builds can
  // still open the file, while `pages` preserves the whole workspace.
  const file = {
    app: "vectorpilot" as const,
    version: DOCUMENT_VERSION,
    name,
    artboard: primary.artboard,
    groups: primary.groups,
    shapes: primary.shapes,
    pages,
    savedAt: new Date().toISOString(),
  };

  downloadBlob(
    filename,
    new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }),
  );
  return filename;
}
