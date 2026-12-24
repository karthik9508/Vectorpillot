/**
 * SVG serialization for the canvas document. Shared by the SVG and PNG
 * download paths; text uses the same layout helpers as the canvas so wrapping
 * and baselines match the editor.
 */

import {
  barcodeGeometry,
  CODE_FONT_FAMILY,
  qrGeometry,
} from "./codes";
import { buildPathD } from "./path";
import { layoutText, textLineX, textLineY } from "./text";
import type { Artboard, BarcodeShape, QrCodeShape, Shape } from "./types";

function format(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return String(Number(value.toFixed(3)));
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function shapeToSvg(shape: Shape): string {
  const opacity = shape.opacity < 1 ? ` opacity="${format(shape.opacity)}"` : "";

  if (shape.type === "image") {
    return `<image x="${format(shape.x)}" y="${format(shape.y)}" width="${format(
      shape.width,
    )}" height="${format(shape.height)}" preserveAspectRatio="none" href="${escapeXml(
      shape.src,
    )}"${opacity} />`;
  }

  if (shape.type === "barcode") {
    return barcodeToSvg(shape, opacity);
  }

  if (shape.type === "qr") {
    return qrToSvg(shape, opacity);
  }

  if (shape.type === "text") {
    const layout = layoutText(shape);
    const lines = layout.lines
      .map((line, index) => {
        const attributes = `font-family="${escapeXml(
          shape.fontFamily,
        )}" font-size="${format(shape.fontSize)}" font-weight="${
          shape.fontWeight
        }"${shape.fontStyle === "italic" ? ' font-style="italic"' : ""}`;

        return `<text x="${format(textLineX(shape, layout, index))}" y="${format(
          textLineY(shape, layout, index),
        )}" ${attributes} fill="${escapeXml(
          shape.fill,
        )}" xml:space="preserve">${escapeXml(line || " ")}</text>`;
      })
      .join("\n");

    return `<g${opacity}>\n${lines}\n</g>`;
  }

  const common = `fill="${escapeXml(shape.fill)}" stroke="${escapeXml(
    shape.stroke,
  )}" stroke-width="${format(shape.strokeWidth)}"`;

  if (shape.type === "rect") {
    return `<rect x="${format(shape.x)}" y="${format(shape.y)}" width="${format(
      shape.width,
    )}" height="${format(shape.height)}" rx="${format(
      shape.radius,
    )}" ${common} stroke-linejoin="round"${opacity} />`;
  }

  if (shape.type === "ellipse") {
    return `<ellipse cx="${format(shape.x + shape.width / 2)}" cy="${format(
      shape.y + shape.height / 2,
    )}" rx="${format(shape.width / 2)}" ry="${format(
      shape.height / 2,
    )}" ${common}${opacity} />`;
  }

  if (shape.type === "path") {
    const hasHoles = shape.holes && shape.holes.length > 0;
    return `<path d="${escapeXml(
      buildPathD(shape.nodes, shape.closed, shape.holes),
    )}" ${common}${
      hasHoles ? ' fill-rule="evenodd"' : ""
    } stroke-linecap="round" stroke-linejoin="round"${opacity} />`;
  }

  return `<line x1="${format(shape.x1)}" y1="${format(shape.y1)}" x2="${format(
    shape.x2,
  )}" y2="${format(shape.y2)}" ${common} stroke-linecap="round"${opacity} />`;
}

function codeBackgroundRect(
  shape: BarcodeShape | QrCodeShape,
): string {
  const stroke =
    shape.stroke !== "transparent" && shape.strokeWidth > 0
      ? ` stroke="${escapeXml(shape.stroke)}" stroke-width="${format(
          shape.strokeWidth,
        )}"`
      : "";

  return `<rect x="${format(shape.x)}" y="${format(shape.y)}" width="${format(
    shape.width,
  )}" height="${format(shape.height)}" fill="${escapeXml(
    shape.background,
  )}"${stroke} />`;
}

function codeErrorText(
  shape: BarcodeShape | QrCodeShape,
  label: string,
): string {
  const fontSize = Math.max(7, Math.min(14, shape.height * 0.18));
  return `<text x="${format(shape.x + shape.width / 2)}" y="${format(
    shape.y + shape.height / 2 + fontSize * 0.35,
  )}" text-anchor="middle" font-family="${escapeXml(
    CODE_FONT_FAMILY,
  )}" font-size="${format(fontSize)}" fill="#b91c1c">${escapeXml(
    label,
  )}</text>`;
}

function barcodeToSvg(shape: BarcodeShape, opacity: string): string {
  const geometry = barcodeGeometry(shape);
  const background = codeBackgroundRect(shape);

  if (geometry.error) {
    return `<g${opacity}>\n${background}\n${codeErrorText(
      shape,
      "Invalid barcode",
    )}\n</g>`;
  }

  const bars = geometry.bars
    .map(
      (bar) =>
        `<rect x="${format(bar.x)}" y="${format(bar.y)}" width="${format(
          bar.width,
        )}" height="${format(bar.height)}" fill="${escapeXml(shape.fill)}" />`,
    )
    .join("\n");
  const caption = geometry.caption
    ? `<text x="${format(geometry.caption.x)}" y="${format(
        geometry.caption.baselineY,
      )}" text-anchor="middle" font-family="${escapeXml(
        CODE_FONT_FAMILY,
      )}" font-size="${format(
        geometry.caption.fontSize,
      )}" font-weight="600" fill="${escapeXml(
        shape.fill,
      )}">${escapeXml(geometry.caption.text)}</text>`
    : "";

  return `<g${opacity}>\n${background}\n${bars}${caption ? `\n${caption}` : ""}\n</g>`;
}

function qrToSvg(shape: QrCodeShape, opacity: string): string {
  const geometry = qrGeometry(shape);
  const background = codeBackgroundRect(shape);

  if (geometry.error) {
    return `<g${opacity}>\n${background}\n${codeErrorText(
      shape,
      "Invalid QR code",
    )}\n</g>`;
  }

  const { originX, originY, cellWidth, cellHeight, moduleShape, matrix, runs } =
    geometry;
  const fill = escapeXml(shape.fill);
  let cells = "";

  if (moduleShape === "square") {
    cells = runs
      .map(
        (run) =>
          `<rect x="${format(originX + run.col * cellWidth)}" y="${format(
            originY + run.row * cellHeight,
          )}" width="${format(run.length * cellWidth)}" height="${format(
            cellHeight,
          )}" fill="${fill}" />`,
      )
      .join("\n");
  } else if (moduleShape === "rounded") {
    const radius = Math.min(cellWidth, cellHeight) * 0.22;
    const parts: string[] = [];
    matrix.forEach((row, rowIndex) => {
      row.forEach((dark, colIndex) => {
        if (!dark) return;
        parts.push(
          `<rect x="${format(originX + colIndex * cellWidth)}" y="${format(
            originY + rowIndex * cellHeight,
          )}" width="${format(cellWidth)}" height="${format(
            cellHeight,
          )}" rx="${format(radius)}" fill="${fill}" />`,
        );
      });
    });
    cells = parts.join("\n");
  } else {
    const parts: string[] = [];
    const rx = cellWidth * 0.46;
    const ry = cellHeight * 0.46;
    matrix.forEach((row, rowIndex) => {
      row.forEach((dark, colIndex) => {
        if (!dark) return;
        parts.push(
          `<ellipse cx="${format(
            originX + (colIndex + 0.5) * cellWidth,
          )}" cy="${format(
            originY + (rowIndex + 0.5) * cellHeight,
          )}" rx="${format(rx)}" ry="${format(ry)}" fill="${fill}" />`,
        );
      });
    });
    cells = parts.join("\n");
  }

  return `<g${opacity}>\n${background}\n${cells}\n</g>`;
}

/**
 * Renders the visible layers over the artboard background.
 * Hidden layers are intentionally left out of exports. Passing `fontCss` embeds
 * @font-face rules (with font data URLs) so exported SVG/PNG files render the
 * same typefaces as the editor.
 */
export function buildSvgDocument(
  shapes: Shape[],
  artboard: Artboard,
  options: { fontCss?: string } = {},
): string {
  const visible = shapes.filter((shape) => shape.visible);
  const fontCss = options.fontCss?.trim();

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${format(
      artboard.width,
    )}" height="${format(artboard.height)}" viewBox="0 0 ${format(
      artboard.width,
    )} ${format(artboard.height)}">`,
    ...(fontCss
      ? [
          "  <defs>",
          "    <style type=\"text/css\"><![CDATA[",
          fontCss
            .split("\n")
            .map((line) => `      ${line}`)
            .join("\n"),
          "    ]]></style>",
          "  </defs>",
        ]
      : []),
    `  <rect width="${format(artboard.width)}" height="${format(
      artboard.height,
    )}" fill="${escapeXml(artboard.background)}" />`,
    ...visible.map((shape) => `  ${shapeToSvg(shape)}`),
    "</svg>",
    "",
  ].join("\n");
}
