/**
 * Minimal, dependency-free PDF writer for VectorPilot documents.
 *
 * Shapes are emitted as native PDF vector paths (rectangles, rounded
 * rectangles, ellipses and lines); text layers are set in the base-14
 * Helvetica/Times/Courier fonts; raster image layers are embedded as image
 * XObjects (JPEG data stays JPEG, everything else is decoded and flate
 * compressed with an optional alpha mask). Page coordinates are converted
 * from CSS pixels to PDF points at 72 DPI.
 */

import { barcodeGeometry, qrGeometry } from "@/lib/editor/codes";
import {
  resolveExportFontForText,
  type ResolvedExportFont,
} from "@/lib/editor/fonts";
import {
  layoutText,
  textLineX,
  textLineY,
} from "@/lib/editor/text";
import {
  decodeFontBytesToSfnt,
  parseSfntFont,
  type SfntFont,
} from "./pdf-fonts";
import type {
  Artboard,
  BarcodeShape,
  ImageShape,
  PathNode,
  QrCodeShape,
  Shape,
  TextShape,
} from "@/lib/editor/types";

const PT_PER_PX = 72 / 96;
const BEZIER = 0.5522847498;

type Rgb = { r: number; g: number; b: number; a: number };

type Paint = {
  fill: Rgb | null;
  stroke: Rgb | null;
  width: number;
  fillAlpha: number;
  strokeAlpha: number;
};

type PdfPart = string | Uint8Array;

type PdfImage = {
  width: number;
  height: number;
  data: Uint8Array;
  filter: "/DCTDecode" | "/FlateDecode" | null;
  colorspace: "/DeviceRGB" | "/DeviceGray" | "/DeviceCMYK";
  invertCmyk: boolean;
  smask: {
    width: number;
    height: number;
    data: Uint8Array;
    filter: "/FlateDecode" | null;
  } | null;
};

type EmbeddedFontState = {
  resourceName: string;
  baseFont: string;
  sfnt: SfntFont;
  ttfBytes: Uint8Array;
  compressed: { data: Uint8Array; filter: "/FlateDecode" | null } | null;
  /** Glyphs drawn in the document: glyph id -> first Unicode code point. */
  usedGlyphs: Map<number, number>;
  /** Advance widths in font units for every used glyph. */
  usedWidths: Map<number, number>;
};

const NAMED_COLORS: Record<string, string> = {
  black: "#000000",
  white: "#ffffff",
  red: "#ff0000",
  green: "#008000",
  lime: "#00ff00",
  blue: "#0000ff",
  yellow: "#ffff00",
  orange: "#ffa500",
  purple: "#800080",
  gray: "#808080",
  grey: "#808080",
  silver: "#c0c0c0",
  navy: "#000080",
  teal: "#008080",
  pink: "#ffc0cb",
  coral: "#ff7f50",
  gold: "#ffd700",
};

const textEncoder = new TextEncoder();

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Formats a number for a PDF content stream. */
function num(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

function hexToRgb(hex: string): Rgb | null {
  const value = hex.slice(1);
  let expanded = value;

  if (value.length === 3 || value.length === 4) {
    expanded = value
      .split("")
      .map((char) => char + char)
      .join("");
  }

  if (expanded.length !== 6 && expanded.length !== 8) return null;
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(expanded)) return null;

  return {
    r: Number.parseInt(expanded.slice(0, 2), 16) / 255,
    g: Number.parseInt(expanded.slice(2, 4), 16) / 255,
    b: Number.parseInt(expanded.slice(4, 6), 16) / 255,
    a:
      expanded.length === 8
        ? Number.parseInt(expanded.slice(6, 8), 16) / 255
        : 1,
  };
}

/** Parses the colors the editor uses (hex, rgb/rgba, a few CSS names). */
function parseColor(input: string): Rgb | null {
  const value = input.trim().toLowerCase();

  if (!value || value === "none" || value === "transparent") return null;
  if (value.startsWith("#")) return hexToRgb(value);

  const named = NAMED_COLORS[value];
  if (named) return hexToRgb(named);

  const match = value.match(/^rgba?\(([^)]+)\)$/);
  if (match) {
    const parts = match[1]
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map((part) => Number.parseFloat(part));

    if (parts.length >= 3 && parts.every((part) => Number.isFinite(part))) {
      return {
        r: clamp(parts[0] / 255, 0, 1),
        g: clamp(parts[1] / 255, 0, 1),
        b: clamp(parts[2] / 255, 0, 1),
        a: clamp(parts[3] ?? 1, 0, 1),
      };
    }
  }

  // Unknown color syntax: render black rather than dropping the layer.
  return { r: 0, g: 0, b: 0, a: 1 };
}

function paintFor(shape: Shape): Paint {
  const fill = shape.type === "line" ? null : parseColor(shape.fill);
  const strokeColor = parseColor(shape.stroke);
  const width = shape.strokeWidth * PT_PER_PX;
  const hasStroke = Boolean(strokeColor) && width > 0.001;
  const hasFill = Boolean(fill);

  return {
    fill: hasFill ? fill : null,
    stroke: hasStroke ? strokeColor : null,
    width,
    fillAlpha: fill ? clamp(shape.opacity * fill.a, 0, 1) : 1,
    strokeAlpha:
      strokeColor && hasStroke
        ? clamp(shape.opacity * strokeColor.a, 0, 1)
        : 1,
  };
}

function colorOperator(color: Rgb, stroke: boolean): string {
  return `${
    num(color.r) + " " + num(color.g) + " " + num(color.b)
  } ${stroke ? "RG" : "rg"}`;
}

function rectPath(shape: Extract<Shape, { type: "rect" }>, artboard: Artboard) {
  const x = shape.x * PT_PER_PX;
  const width = shape.width * PT_PER_PX;
  const height = shape.height * PT_PER_PX;
  const bottom = (artboard.height - shape.y - shape.height) * PT_PER_PX;
  const radius = Math.min(
    Math.max(shape.radius * PT_PER_PX, 0),
    Math.min(width, height) / 2,
  );

  if (radius <= 0.001) {
    return `${num(x)} ${num(bottom)} ${num(width)} ${num(height)} re`;
  }

  const right = x + width;
  const top = bottom + height;
  const curve = radius * BEZIER;

  return [
    `${num(x + radius)} ${num(bottom)} m`,
    `${num(right - radius)} ${num(bottom)} l`,
    `${num(right - radius + curve)} ${num(bottom)} ${num(right)} ${num(
      bottom + radius - curve,
    )} ${num(right)} ${num(bottom + radius)} c`,
    `${num(right)} ${num(top - radius)} l`,
    `${num(right)} ${num(top - radius + curve)} ${num(
      right - radius + curve,
    )} ${num(top)} ${num(right - radius)} ${num(top)} c`,
    `${num(x + radius)} ${num(top)} l`,
    `${num(x + radius - curve)} ${num(top)} ${num(x)} ${num(
      top - radius + curve,
    )} ${num(x)} ${num(top - radius)} c`,
    `${num(x)} ${num(bottom + radius)} l`,
    `${num(x)} ${num(bottom + radius - curve)} ${num(
      x + radius - curve,
    )} ${num(bottom)} ${num(x + radius)} ${num(bottom)} c`,
    "h",
  ].join("\n");
}

function ellipsePath(
  shape: Extract<Shape, { type: "ellipse" }>,
  artboard: Artboard,
) {
  const cx = (shape.x + shape.width / 2) * PT_PER_PX;
  const cy = (artboard.height - shape.y - shape.height / 2) * PT_PER_PX;
  const rx = (shape.width / 2) * PT_PER_PX;
  const ry = (shape.height / 2) * PT_PER_PX;
  const kx = rx * BEZIER;
  const ky = ry * BEZIER;

  return [
    `${num(cx + rx)} ${num(cy)} m`,
    `${num(cx + rx)} ${num(cy + ky)} ${num(cx + kx)} ${num(cy + ry)} ${num(
      cx,
    )} ${num(cy + ry)} c`,
    `${num(cx - kx)} ${num(cy + ry)} ${num(cx - rx)} ${num(cy + ky)} ${num(
      cx - rx,
    )} ${num(cy)} c`,
    `${num(cx - rx)} ${num(cy - ky)} ${num(cx - kx)} ${num(cy - ry)} ${num(
      cx,
    )} ${num(cy - ry)} c`,
    `${num(cx + kx)} ${num(cy - ry)} ${num(cx + rx)} ${num(cy - ky)} ${num(
      cx + rx,
    )} ${num(cy)} c`,
    "h",
  ].join("\n");
}

function linePath(shape: Extract<Shape, { type: "line" }>, artboard: Artboard) {
  return [
    `${num(shape.x1 * PT_PER_PX)} ${num(
      (artboard.height - shape.y1) * PT_PER_PX,
    )} m`,
    `${num(shape.x2 * PT_PER_PX)} ${num(
      (artboard.height - shape.y2) * PT_PER_PX,
    )} l`,
  ].join("\n");
}

function pdfLoop(
  nodes: PathNode[],
  closed: boolean,
  px: (value: number) => string,
  py: (value: number) => string,
): string[] {
  if (nodes.length === 0) return [];
  const commands: string[] = [
    `${px(nodes[0].x)} ${py(nodes[0].y)} m`,
  ];

  const segmentTo = (from: PathNode, to: PathNode) => {
    const curved =
      from.outX !== undefined ||
      from.outY !== undefined ||
      to.inX !== undefined ||
      to.inY !== undefined;

    if (!curved) {
      commands.push(`${px(to.x)} ${py(to.y)} l`);
      return;
    }

    const c1x = from.outX ?? from.x;
    const c1y = from.outY ?? from.y;
    const c2x = to.inX ?? to.x;
    const c2y = to.inY ?? to.y;

    commands.push(
      `${px(c1x)} ${py(c1y)} ${px(c2x)} ${py(c2y)} ${px(to.x)} ${py(to.y)} c`,
    );
  };

  for (let index = 1; index < nodes.length; index += 1) {
    segmentTo(nodes[index - 1], nodes[index]);
  }

  if (closed && nodes.length > 1) {
    segmentTo(nodes[nodes.length - 1], nodes[0]);
    commands.push("h");
  }

  return commands;
}

function pathPath(
  shape: Extract<Shape, { type: "path" }>,
  artboard: Artboard,
): string {
  if (shape.nodes.length === 0) return "";

  const px = (value: number) => num(value * PT_PER_PX);
  const py = (value: number) => num((artboard.height - value) * PT_PER_PX);
  const commands = pdfLoop(shape.nodes, shape.closed, px, py);
  if (shape.holes && shape.holes.length > 0) {
    for (const hole of shape.holes) {
      if (hole.length < 2) continue;
      commands.push(...pdfLoop(hole, true, px, py));
    }
  }

  return commands.join("\n");
}

function shapePath(shape: Shape, artboard: Artboard): string {
  if (shape.type === "rect") return rectPath(shape, artboard);
  if (shape.type === "ellipse") return ellipsePath(shape, artboard);
  if (shape.type === "line") return linePath(shape, artboard);
  if (shape.type === "path") return pathPath(shape, artboard);
  return "";
}

function shapeContent(
  shape: Shape,
  artboard: Artboard,
  opacityName: string | null,
): string {
  if (shape.type === "image") return "";

  const paint = paintFor(shape);
  if (!paint.fill && !paint.stroke) return "";

  const operators: string[] = ["q"];

  if (opacityName) operators.push(`${opacityName} gs`);
  if (paint.fill) operators.push(colorOperator(paint.fill, false));
  if (paint.stroke) {
    operators.push(
      colorOperator(paint.stroke, true),
      `${num(paint.width)} w`,
      "1 J",
      "1 j",
    );
  }

  operators.push(shapePath(shape, artboard));

  const evenOdd =
    shape.type === "path" && shape.holes !== undefined && shape.holes.length > 0;
  if (paint.fill && paint.stroke) operators.push(evenOdd ? "B*" : "B");
  else if (paint.fill) operators.push(evenOdd ? "f*" : "f");
  else operators.push("S");

  operators.push("Q");
  return operators.join("\n");
}

/** Maps a text layer's font stack to one of the base-14 PDF fonts. */
function pdfFontFor(shape: TextShape): string {
  const family = shape.fontFamily.toLowerCase();
  const bold = shape.fontWeight >= 600;
  const italic = shape.fontStyle === "italic";

  if (family.includes("mono") || family.includes("courier")) {
    if (bold && italic) return "Courier-BoldOblique";
    if (bold) return "Courier-Bold";
    if (italic) return "Courier-Oblique";
    return "Courier";
  }

  // Check for a serif family without matching the `sans-serif` generic.
  if (
    family.includes("georgia") ||
    family.includes("times") ||
    /(?:^|[,\s'"])serif\b/.test(family)
  ) {
    if (bold && italic) return "Times-BoldItalic";
    if (bold) return "Times-Bold";
    if (italic) return "Times-Italic";
    return "Times-Roman";
  }

  if (bold && italic) return "Helvetica-BoldOblique";
  if (bold) return "Helvetica-Bold";
  if (italic) return "Helvetica-Oblique";
  return "Helvetica";
}

/** Escapes a UTF-16 string for a PDF literal string (WinAnsi range). */
function pdfString(value: string): string {
  let out = "";

  for (const char of value) {
    const code = char.codePointAt(0) ?? 63;
    if (char === "\\" || char === "(" || char === ")") {
      out += `\\${char}`;
    } else if (code >= 32 && code <= 126) {
      out += char;
    } else if (code <= 255) {
      out += `\\${code.toString(8).padStart(3, "0")}`;
    } else {
      out += "?";
    }
  }

  return `(${out})`;
}

function encodeEmbeddedGlyphs(
  state: EmbeddedFontState,
  line: string,
): string {
  let hex = "";

  for (const char of line) {
    const codePoint = char.codePointAt(0) ?? 0;
    const glyphId = state.sfnt.glyphForCodePoint(codePoint);
    if (glyphId !== 0 && !state.usedGlyphs.has(glyphId)) {
      state.usedGlyphs.set(glyphId, codePoint);
    }
    if (!state.usedWidths.has(glyphId)) {
      state.usedWidths.set(glyphId, state.sfnt.advanceWidth(glyphId));
    }
    hex += glyphId.toString(16).padStart(4, "0");
  }

  return hex;
}

function textContent(
  shape: TextShape,
  artboard: Artboard,
  fontName: string,
  opacityName: string | null,
  embedded: EmbeddedFontState | null = null,
): string {
  const color = parseColor(shape.fill);
  const layout = layoutText(shape);
  if (!color) return "";

  const operators = ["q"];
  if (opacityName) operators.push(`${opacityName} gs`);
  operators.push(
    colorOperator(color, false),
    "BT",
    `${fontName} ${num(shape.fontSize * PT_PER_PX)} Tf`,
  );

  layout.lines.forEach((line, index) => {
    if (!line) return;

    const x = textLineX(shape, layout, index) * PT_PER_PX;
    const y = (artboard.height - textLineY(shape, layout, index)) * PT_PER_PX;
    operators.push(
      `1 0 0 1 ${num(x)} ${num(y)} Tm`,
      embedded
        ? `<${encodeEmbeddedGlyphs(embedded, line)}> Tj`
        : `${pdfString(line)} Tj`,
    );
  });

  operators.push("ET", "Q");
  return operators.join("\n");
}

function textFontKey(shape: TextShape): string {
  return `${shape.fontFamily}\u0000${shape.fontWeight}\u0000${shape.fontStyle}`;
}

function shortHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).toUpperCase().slice(0, 6);
}

function embeddedBaseFontName(font: ResolvedExportFont): string {
  const family = font.cssFamily.replace(/[^A-Za-z0-9]/g, "") || "Font";
  const style = `${font.weight}${font.style === "italic" ? "Italic" : ""}`;
  return `VP${family}${style}-${shortHash(font.cacheKey)}`;
}

function unicodeHex(value: string): string {
  let out = "";
  for (let index = 0; index < value.length; index += 1) {
    out += value.charCodeAt(index).toString(16).padStart(4, "0");
  }
  return out;
}

function buildToUnicodeCMap(state: EmbeddedFontState): string {
  const entries = [...state.usedGlyphs.entries()].sort(
    (a, b) => a[0] - b[0],
  );
  const lines = [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange",
    "<0000> <FFFF>",
    "endcodespacerange",
  ];

  for (let offset = 0; offset < entries.length; offset += 100) {
    const chunk = entries.slice(offset, offset + 100);
    lines.push(`${chunk.length} beginbfchar`);
    for (const [glyphId, codePoint] of chunk) {
      lines.push(
        `<${glyphId.toString(16).padStart(4, "0")}> <${unicodeHex(
          String.fromCodePoint(codePoint),
        )}>`,
      );
    }
    lines.push("endbfchar");
  }

  lines.push(
    "endcmap",
    "CMapName currentdict /CMap defineresource pop",
    "end",
    "end",
  );
  return lines.join("\n");
}

function imageContent(
  shape: ImageShape,
  name: string,
  artboard: Artboard,
  opacityName: string | null,
): string {
  const width = shape.width * PT_PER_PX;
  const height = shape.height * PT_PER_PX;
  const x = shape.x * PT_PER_PX;
  const bottom = (artboard.height - shape.y - shape.height) * PT_PER_PX;

  const operators = ["q"];
  if (opacityName) operators.push(`${opacityName} gs`);
  operators.push(
    `${num(width)} 0 0 ${num(height)} ${num(x)} ${num(bottom)} cm`,
    `${name} Do`,
    "Q",
  );
  return operators.join("\n");
}

function pdfRectSubpath(
  x: number,
  y: number,
  width: number,
  height: number,
  artboard: Artboard,
): string {
  const px = x * PT_PER_PX;
  const bottom = (artboard.height - y - height) * PT_PER_PX;
  return `${num(px)} ${num(bottom)} ${num(width * PT_PER_PX)} ${num(
    height * PT_PER_PX,
  )} re`;
}

function roundedRectPdfSubpath(
  xTop: number,
  yTop: number,
  width: number,
  height: number,
  radius: number,
  artboard: Artboard,
): string {
  const x = xTop * PT_PER_PX;
  const widthPt = width * PT_PER_PX;
  const heightPt = height * PT_PER_PX;
  const bottom = (artboard.height - yTop - height) * PT_PER_PX;
  const r = Math.min(
    Math.max(radius * PT_PER_PX, 0),
    Math.min(widthPt, heightPt) / 2,
  );

  if (r <= 0.001) {
    return `${num(x)} ${num(bottom)} ${num(widthPt)} ${num(heightPt)} re`;
  }

  const right = x + widthPt;
  const top = bottom + heightPt;
  const curve = r * BEZIER;

  return [
    `${num(x + r)} ${num(bottom)} m`,
    `${num(right - r)} ${num(bottom)} l`,
    `${num(right - r + curve)} ${num(bottom)} ${num(right)} ${num(
      bottom + r - curve,
    )} ${num(right)} ${num(bottom + r)} c`,
    `${num(right)} ${num(top - r)} l`,
    `${num(right)} ${num(top - r + curve)} ${num(
      right - r + curve,
    )} ${num(top)} ${num(right - r)} ${num(top)} c`,
    `${num(x + r)} ${num(top)} l`,
    `${num(x + r - curve)} ${num(top)} ${num(x)} ${num(
      top - r + curve,
    )} ${num(x)} ${num(top - r)} c`,
    `${num(x)} ${num(bottom + r)} l`,
    `${num(x)} ${num(bottom + r - curve)} ${num(
      x + r - curve,
    )} ${num(bottom)} ${num(x + r)} ${num(bottom)} c`,
    "h",
  ].join("\n");
}

function ellipsePdfSubpath(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): string {
  const kx = rx * BEZIER;
  const ky = ry * BEZIER;

  return [
    `${num(cx + rx)} ${num(cy)} m`,
    `${num(cx + rx)} ${num(cy + ky)} ${num(cx + kx)} ${num(cy + ry)} ${num(
      cx,
    )} ${num(cy + ry)} c`,
    `${num(cx - kx)} ${num(cy + ry)} ${num(cx - rx)} ${num(cy + ky)} ${num(
      cx - rx,
    )} ${num(cy)} c`,
    `${num(cx - rx)} ${num(cy - ky)} ${num(cx - kx)} ${num(cy - ry)} ${num(
      cx,
    )} ${num(cy - ry)} c`,
    `${num(cx + kx)} ${num(cy - ry)} ${num(cx + rx)} ${num(cy - ky)} ${num(
      cx + rx,
    )} ${num(cy)} c`,
    "h",
  ].join("\n");
}

/**
 * Emits a barcode or QR code as PDF vector paths. Background, modules and the
 * barcode caption are all drawn in the same layer order as the canvas.
 */
function codeContent(
  shape: BarcodeShape | QrCodeShape,
  artboard: Artboard,
  opacityName: string | null,
  fontName: string,
): string {
  const operators: string[] = ["q"];
  if (opacityName) operators.push(`${opacityName} gs`);

  const background = parseColor(shape.background) ?? {
    r: 1,
    g: 1,
    b: 1,
    a: 1,
  };
  operators.push(
    colorOperator(background, false),
    pdfRectSubpath(shape.x, shape.y, shape.width, shape.height, artboard),
    "f",
  );

  const border = parseColor(shape.stroke);
  const borderWidth = shape.strokeWidth * PT_PER_PX;
  if (border && border.a > 0 && borderWidth > 0.001) {
    operators.push(
      colorOperator(border, true),
      `${num(borderWidth)} w`,
      pdfRectSubpath(shape.x, shape.y, shape.width, shape.height, artboard),
      "S",
    );
  }

  const foreground = parseColor(shape.fill) ?? { r: 0, g: 0, b: 0, a: 1 };

  if (shape.type === "barcode") {
    const geometry = barcodeGeometry(shape);
    if (!geometry.error && geometry.bars.length > 0) {
      operators.push(colorOperator(foreground, false));
      for (const bar of geometry.bars) {
        operators.push(
          pdfRectSubpath(bar.x, bar.y, bar.width, bar.height, artboard),
        );
      }
      operators.push("f");
    }

    if (!geometry.error && geometry.caption) {
      const caption = geometry.caption;
      const approxWidth = caption.text.length * caption.fontSize * 0.6;
      const x = (caption.x - approxWidth / 2) * PT_PER_PX;
      const y = (artboard.height - caption.baselineY) * PT_PER_PX;

      operators.push(
        colorOperator(foreground, false),
        "BT",
        `${fontName} ${num(caption.fontSize * PT_PER_PX)} Tf`,
        `1 0 0 1 ${num(x)} ${num(y)} Tm`,
        `${pdfString(caption.text)} Tj`,
        "ET",
      );
    }

    operators.push("Q");
    return operators.join("\n");
  }

  const geometry = qrGeometry(shape);
  if (!geometry.error) {
    const { matrix, originX, originY, cellWidth, cellHeight, moduleShape } =
      geometry;
    const paths: string[] = [];

    if (moduleShape === "square") {
      for (const run of geometry.runs) {
        paths.push(
          pdfRectSubpath(
            originX + run.col * cellWidth,
            originY + run.row * cellHeight,
            run.length * cellWidth,
            cellHeight,
            artboard,
          ),
        );
      }
    } else if (moduleShape === "rounded") {
      const radius = Math.min(cellWidth, cellHeight) * 0.22;
      matrix.forEach((row, rowIndex) => {
        row.forEach((dark, colIndex) => {
          if (!dark) return;
          paths.push(
            roundedRectPdfSubpath(
              originX + colIndex * cellWidth,
              originY + rowIndex * cellHeight,
              cellWidth,
              cellHeight,
              radius,
              artboard,
            ),
          );
        });
      });
    } else {
      const rx = cellWidth * 0.46 * PT_PER_PX;
      const ry = cellHeight * 0.46 * PT_PER_PX;
      matrix.forEach((row, rowIndex) => {
        row.forEach((dark, colIndex) => {
          if (!dark) return;
          const cx = (originX + (colIndex + 0.5) * cellWidth) * PT_PER_PX;
          const cy =
            (artboard.height - (originY + (rowIndex + 0.5) * cellHeight)) *
            PT_PER_PX;
          paths.push(ellipsePdfSubpath(cx, cy, rx, ry));
        });
      });
    }

    if (paths.length > 0) {
      operators.push(
        colorOperator(foreground, false),
        ...paths,
        "f",
      );
    }
  }

  operators.push("Q");
  return operators.join("\n");
}

function decodeDataUrl(src: string): { mime: string; bytes: Uint8Array } | null {
  const comma = src.indexOf(",");
  if (comma < 0) return null;

  const header = src.slice(5, comma);
  if (!/^image\/[a-z0-9.+-]+;base64$/i.test(header)) return null;

  try {
    const base64 = src.slice(comma + 1).replace(/\s+/g, "");
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return {
      mime: header.slice(0, header.indexOf(";")).toLowerCase(),
      bytes,
    };
  } catch {
    return null;
  }
}

/** Reads the frame size and component count from a JPEG's SOF marker. */
function jpegInfo(
  bytes: Uint8Array,
): { width: number; height: number; components: number } | null {
  let offset = 2;

  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }

    const marker = bytes[offset + 1];
    if (
      marker === 0xd8 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      offset += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) break;

    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (length < 2) break;

    const isStartOfFrame =
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc;

    if (isStartOfFrame) {
      const height = (bytes[offset + 5] << 8) | bytes[offset + 6];
      const width = (bytes[offset + 7] << 8) | bytes[offset + 8];
      const components = bytes[offset + 9];
      if (width > 0 && height > 0) return { width, height, components };
      return null;
    }

    offset += 2 + length;
  }

  return null;
}

type DecodedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
};

async function decodeImageBlob(blob: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          release: () => bitmap.close(),
        };
      }
      bitmap.close();
    } catch {
      // Fall through to the <img> decoder.
    }
  }

  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.decoding = "sync";

  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () =>
        reject(new Error("The image could not be decoded for PDF export."));
      image.src = url;
    });
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }

  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (width === 0 || height === 0) {
    URL.revokeObjectURL(url);
    throw new Error("The image could not be decoded for PDF export.");
  }

  return {
    source: image,
    width,
    height,
    release: () => URL.revokeObjectURL(url),
  };
}

async function compress(
  data: Uint8Array,
): Promise<{ data: Uint8Array; filter: "/FlateDecode" | null }> {
  if (typeof CompressionStream === "undefined") {
    return { data, filter: null };
  }

  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream("deflate"));
  const buffer = await new Response(stream).arrayBuffer();
  return { data: new Uint8Array(buffer), filter: "/FlateDecode" };
}

async function prepareImage(src: string): Promise<PdfImage | null> {
  const decoded = decodeDataUrl(src);
  if (!decoded) return null;

  // JPEGs already use a PDF-supported codec; embed the bytes untouched.
  if (decoded.mime === "image/jpeg") {
    const info = jpegInfo(decoded.bytes);
    if (!info) return null;

    return {
      width: info.width,
      height: info.height,
      data: decoded.bytes,
      filter: "/DCTDecode",
      colorspace:
        info.components === 1
          ? "/DeviceGray"
          : info.components === 4
            ? "/DeviceCMYK"
            : "/DeviceRGB",
      invertCmyk: info.components === 4,
      smask: null,
    };
  }

  const blob = new Blob([decoded.bytes as BlobPart], { type: decoded.mime });
  const image = await decodeImageBlob(blob);

  try {
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;

    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;

    context.drawImage(image.source, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;

    const rgb = new Uint8Array(image.width * image.height * 3);
    const alpha = new Uint8Array(image.width * image.height);
    let hasAlpha = false;

    for (let index = 0; index < alpha.length; index += 1) {
      const source = index * 4;
      rgb[index * 3] = pixels[source];
      rgb[index * 3 + 1] = pixels[source + 1];
      rgb[index * 3 + 2] = pixels[source + 2];
      alpha[index] = pixels[source + 3];
      if (pixels[source + 3] < 255) hasAlpha = true;
    }

    const body = await compress(rgb);
    const prepared: PdfImage = {
      width: image.width,
      height: image.height,
      data: body.data,
      filter: body.filter,
      colorspace: "/DeviceRGB",
      invertCmyk: false,
      smask: null,
    };

    if (hasAlpha) {
      const mask = await compress(alpha);
      prepared.smask = {
        width: image.width,
        height: image.height,
        data: mask.data,
        filter: mask.filter,
      };
    }

    return prepared;
  } finally {
    image.release();
  }
}

class PdfWriter {
  private parts: BlobPart[] = [];
  private size = 0;

  get length() {
    return this.size;
  }

  push(part: PdfPart) {
    const bytes = typeof part === "string" ? textEncoder.encode(part) : part;
    this.parts.push(bytes as BlobPart);
    this.size += bytes.length;
  }

  toBlob() {
    return new Blob(this.parts, { type: "application/pdf" });
  }
}

export type PdfPage = {
  shapes: Shape[];
  artboard: Artboard;
};

/**
 * Writes one or more artboards as a single PDF. Shared resources (fonts,
 * images, transparency states) are emitted once and referenced by each page.
 */
export async function buildPdfDocumentBlob(pages: PdfPage[]): Promise<Blob> {
  const fallbackArtboard: Artboard = {
    width: 1200,
    height: 800,
    background: "#ffffff",
  };
  const safePages =
    pages.length > 0 ? pages : [{ shapes: [], artboard: fallbackArtboard }];
  const pageViews = safePages.map((page) => ({
    artboard: page.artboard,
    visible: page.shapes.filter((shape) => shape.visible),
  }));

  // Decode each unique image once, even when it is placed several times.
  const imageCache = new Map<string, PdfImage | null>();
  for (const page of pageViews) {
    for (const shape of page.visible) {
      if (shape.type === "image" && !imageCache.has(shape.src)) {
        imageCache.set(shape.src, await prepareImage(shape.src));
      }
    }
  }

  const opacityPairs = new Map<
    string,
    { fillAlpha: number; strokeAlpha: number; name: string }
  >();

  const pairFor = (
    fillAlpha: number,
    strokeAlpha: number,
  ): string | null => {
    const fill = Math.round(fillAlpha * 1000) / 1000;
    const stroke = Math.round(strokeAlpha * 1000) / 1000;
    if (fill >= 0.999 && stroke >= 0.999) return null;

    const key = `${fill}|${stroke}`;
    let pair = opacityPairs.get(key);
    if (!pair) {
      pair = {
        fillAlpha: fill,
        strokeAlpha: stroke,
        name: `/GS${opacityPairs.size + 1}`,
      };
      opacityPairs.set(key, pair);
    }
    return pair.name;
  };

  const opacityNames = new Map<Shape, string | null>();
  for (const page of pageViews) {
    for (const shape of page.visible) {
      if (
        shape.type === "image" ||
        shape.type === "barcode" ||
        shape.type === "qr"
      ) {
        opacityNames.set(shape, pairFor(shape.opacity, shape.opacity));
        continue;
      }

      const paint = paintFor(shape);
      opacityNames.set(
        shape,
        paint.fill || paint.stroke
          ? pairFor(paint.fillAlpha, paint.strokeAlpha)
          : null,
      );
    }
  }

  const imageNames = new Map<string, string>();
  const imageEntries: { name: string; image: PdfImage }[] = [];
  for (const page of pageViews) {
    for (const shape of page.visible) {
      if (shape.type !== "image") continue;

      const image = imageCache.get(shape.src);
      if (!image || imageNames.has(shape.src)) continue;

      const name = `/Im${imageNames.size + 1}`;
      imageNames.set(shape.src, name);
      imageEntries.push({ name, image });
    }
  }

  // Resolve embedded fonts for visible text layers. Bundled TrueType/WOFF
  // fonts and installed TTF/WOFF fonts are embedded; unsupported faces fall
  // back to the PDF base-14 fonts.
  let fontResourceCount = 0;
  const allocateFontName = () => `/F${++fontResourceCount}`;
  const embeddedStates = new Map<string, EmbeddedFontState>();
  const failedFonts = new Set<string>();
  const resolvedByShapeKey = new Map<string, ResolvedExportFont | null>();
  const embeddedByShapeKey = new Map<string, EmbeddedFontState | null>();

  for (const page of pageViews) {
    for (const shape of page.visible) {
      if (shape.type !== "text" || !shape.text) continue;
      const shapeKey = textFontKey(shape);
      if (embeddedByShapeKey.has(shapeKey)) continue;

      let resolved = resolvedByShapeKey.get(shapeKey);
      if (resolved === undefined) {
        resolved = await resolveExportFontForText(shape);
        resolvedByShapeKey.set(shapeKey, resolved);
      }

      let state: EmbeddedFontState | null = null;
      if (resolved && !failedFonts.has(resolved.cacheKey)) {
        state = embeddedStates.get(resolved.cacheKey) ?? null;
        if (!state) {
          const sfntBytes = await decodeFontBytesToSfnt(
            resolved.bytes,
            resolved.format,
          );
          const sfnt = sfntBytes ? parseSfntFont(sfntBytes) : null;
          if (sfntBytes && sfnt) {
            state = {
              resourceName: allocateFontName(),
              baseFont: embeddedBaseFontName(resolved),
              sfnt,
              ttfBytes: sfntBytes,
              compressed: null,
              usedGlyphs: new Map(),
              usedWidths: new Map(),
            };
            embeddedStates.set(resolved.cacheKey, state);
          } else {
            failedFonts.add(resolved.cacheKey);
          }
        }
      }
      embeddedByShapeKey.set(shapeKey, state);
    }
  }

  // Text falls back to the PDF base-14 fonts, one resource per variant.
  const baseFontNames = new Map<string, string>();
  const fontForBase = (baseFont: string) => {
    let name = baseFontNames.get(baseFont);
    if (!name) {
      name = allocateFontName();
      baseFontNames.set(baseFont, name);
    }
    return name;
  };
  const fontFor = (shape: TextShape) => fontForBase(pdfFontFor(shape));

  const pageStreams = pageViews.map(({ artboard, visible }) => {
    const pageWidth = artboard.width * PT_PER_PX;
    const pageHeight = artboard.height * PT_PER_PX;
    const background = parseColor(artboard.background);
    const content: string[] = [];

    if (background) {
      content.push(
        "q",
        colorOperator(background, false),
        `0 0 ${num(pageWidth)} ${num(pageHeight)} re`,
        "f",
        "Q",
      );
    }

    for (const shape of visible) {
      if (shape.type === "image") {
        const name = imageNames.get(shape.src);
        const image = imageCache.get(shape.src);
        if (!name || !image) continue;
        content.push(
          imageContent(shape, name, artboard, opacityNames.get(shape) ?? null),
        );
        continue;
      }

      if (shape.type === "barcode" || shape.type === "qr") {
        content.push(
          codeContent(
            shape,
            artboard,
            opacityNames.get(shape) ?? null,
            fontForBase("Courier-Bold"),
          ),
        );
        continue;
      }

      if (shape.type === "text") continue;

      const body = shapeContent(shape, artboard, opacityNames.get(shape) ?? null);
      if (body) content.push(body);
    }

    for (const shape of visible) {
      if (shape.type !== "text") continue;
      const embedded = embeddedByShapeKey.get(textFontKey(shape)) ?? null;
      const body = textContent(
        shape,
        artboard,
        embedded ? embedded.resourceName : fontFor(shape),
        opacityNames.get(shape) ?? null,
        embedded,
      );
      if (body) content.push(body);
    }

    return `${content.join("\n")}\n`;
  });

  for (const state of embeddedStates.values()) {
    state.compressed = await compress(state.ttfBytes);
  }

  const pageIds = pageViews.map((_page, index) => index + 3);
  let idCursor = 3 + pageViews.length;
  const gsEntries = [...opacityPairs.values()].map((pair) => ({
    ...pair,
    id: idCursor++,
  }));
  const imageObjects = imageEntries.map((entry) => {
    const id = idCursor++;
    const smaskId = entry.image.smask ? idCursor++ : null;
    return { ...entry, id, smaskId };
  });
  const fontObjects = [...baseFontNames.entries()].map(([baseFont, name]) => ({
    baseFont,
    name,
    id: idCursor++,
  }));
  const embeddedFontObjects = [...embeddedStates.values()].map((state) => ({
    state,
    type0Id: idCursor++,
    cidId: idCursor++,
    descriptorId: idCursor++,
    fileId: idCursor++,
    toUnicodeId: idCursor++,
  }));
  const contentIds = pageStreams.map(() => idCursor++);
  const maxId = idCursor - 1;

  const gsResource = gsEntries.length
    ? ` /ExtGState << ${gsEntries
        .map((entry) => `${entry.name} ${entry.id} 0 R`)
        .join(" ")} >>`
    : "";
  const imageResource = imageObjects.length
    ? ` /XObject << ${imageObjects
        .map((entry) => `${entry.name} ${entry.id} 0 R`)
        .join(" ")} >>`
    : "";
  const fontResourceEntries = [
    ...fontObjects.map((entry) => ({ name: entry.name, id: entry.id })),
    ...embeddedFontObjects.map((entry) => ({
      name: entry.state.resourceName,
      id: entry.type0Id,
    })),
  ];
  const fontResource = fontResourceEntries.length
    ? ` /Font << ${fontResourceEntries
        .map((entry) => `${entry.name} ${entry.id} 0 R`)
        .join(" ")} >>`
    : "";
  const resources = `<< /ProcSet [/PDF /ImageB /ImageC /Text]${gsResource}${imageResource}${fontResource} >>`;

  const objects = new Map<number, PdfPart[]>();
  objects.set(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
  objects.set(2, [
    `<< /Type /Pages /Kids [${pageIds
      .map((id) => `${id} 0 R`)
      .join(" ")}] /Count ${pageViews.length} >>`,
  ]);

  pageViews.forEach((page, index) => {
    const pageWidth = page.artboard.width * PT_PER_PX;
    const pageHeight = page.artboard.height * PT_PER_PX;
    objects.set(pageIds[index], [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(pageWidth)} ${num(
        pageHeight,
      )}] /Resources ${resources} /Contents ${contentIds[index]} 0 R >>`,
    ]);
  });

  for (const entry of fontObjects) {
    objects.set(entry.id, [
      `<< /Type /Font /Subtype /Type1 /BaseFont /${entry.baseFont} /Encoding /WinAnsiEncoding >>`,
    ]);
  }

  for (const entry of embeddedFontObjects) {
    const { state, type0Id, cidId, descriptorId, fileId, toUnicodeId } = entry;
    const { sfnt } = state;
    const scale = 1000 / sfnt.unitsPerEm;
    const bbox = [
      sfnt.bbox.xMin,
      sfnt.bbox.yMin,
      sfnt.bbox.xMax,
      sfnt.bbox.yMax,
    ].map((value) => Math.round(value * scale));
    const ascent = Math.round(sfnt.ascender * scale);
    const descent = Math.round(sfnt.descender * scale);
    const capHeight = Math.round(sfnt.capHeight * scale);
    const widths = [...state.usedWidths.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(
        ([glyphId, width]) =>
          `${glyphId} [${num(width * scale)}]`,
      )
      .join(" ");
    const cmap = textEncoder.encode(buildToUnicodeCMap(state));
    const fontFile = state.compressed;

    objects.set(type0Id, [
      `<< /Type /Font /Subtype /Type0 /BaseFont /${state.baseFont} /Encoding /Identity-H /DescendantFonts [${cidId} 0 R] /ToUnicode ${toUnicodeId} 0 R >>`,
    ]);
    objects.set(cidId, [
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${state.baseFont} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptorId} 0 R /CIDToGIDMap /Identity /DW 1000 /W [${widths}] >>`,
    ]);
    objects.set(descriptorId, [
      `<< /Type /FontDescriptor /FontName /${state.baseFont} /Flags 32 /FontBBox [${bbox.join(
        " ",
      )}] /ItalicAngle ${num(sfnt.italicAngle)} /Ascent ${ascent} /Descent ${descent} /CapHeight ${capHeight} /StemV 80 /FontFile2 ${fileId} 0 R >>`,
    ]);
    if (fontFile) {
      objects.set(fileId, [
        `<< /Length ${fontFile.data.length}${
          fontFile.filter ? ` /Filter ${fontFile.filter}` : ""
        } /Length1 ${state.ttfBytes.length} >>\nstream\n`,
        fontFile.data,
        "\nendstream",
      ]);
    } else {
      objects.set(fileId, [
        `<< /Length ${state.ttfBytes.length} /Length1 ${state.ttfBytes.length} >>\nstream\n`,
        state.ttfBytes,
        "\nendstream",
      ]);
    }
    objects.set(toUnicodeId, [
      `<< /Length ${cmap.length} >>\nstream\n`,
      cmap,
      "\nendstream",
    ]);
  }

  for (const entry of gsEntries) {
    objects.set(entry.id, [
      `<< /Type /ExtGState /ca ${num(entry.fillAlpha)} /CA ${num(
        entry.strokeAlpha,
      )} >>`,
    ]);
  }

  for (const entry of imageObjects) {
    const image = entry.image;
    const dictionary = `<< /Type /XObject /Subtype /Image /Width ${
      image.width
    } /Height ${image.height} /ColorSpace ${
      image.colorspace
    } /BitsPerComponent 8${
      image.invertCmyk ? " /Decode [1 0 1 0 1 0 1 0]" : ""
    } /Interpolate true${image.filter ? ` /Filter ${image.filter}` : ""}${
      entry.smaskId ? ` /SMask ${entry.smaskId} 0 R` : ""
    } /Length ${image.data.length} >>`;

    objects.set(entry.id, [
      dictionary,
      "\nstream\n",
      image.data,
      "\nendstream",
    ]);

    if (entry.image.smask && entry.smaskId) {
      objects.set(entry.smaskId, [
        `<< /Type /XObject /Subtype /Image /Width ${entry.image.smask.width} /Height ${
          entry.image.smask.height
        } /ColorSpace /DeviceGray /BitsPerComponent 8${
          entry.image.smask.filter
            ? ` /Filter ${entry.image.smask.filter}`
            : ""
        } /Length ${entry.image.smask.data.length} >>`,
        "\nstream\n",
        entry.image.smask.data,
        "\nendstream",
      ]);
    }
  }

  pageStreams.forEach((stream, index) => {
    const streamBytes = textEncoder.encode(stream);
    objects.set(contentIds[index], [
      `<< /Length ${streamBytes.length} >>\nstream\n`,
      streamBytes,
      "\nendstream",
    ]);
  });

  const writer = new PdfWriter();
  writer.push("%PDF-1.4\n");

  const offsets: number[] = [];
  const ids = [...objects.keys()].sort((a, b) => a - b);

  for (const id of ids) {
    offsets[id] = writer.length;
    writer.push(`${id} 0 obj\n`);
    for (const part of objects.get(id) ?? []) writer.push(part);
    writer.push("\nendobj\n");
  }

  const xrefOffset = writer.length;
  writer.push(`xref\n0 ${maxId + 1}\n`);
  writer.push("0000000000 65535 f \n");

  for (let id = 1; id <= maxId; id += 1) {
    const offset = offsets[id];
    writer.push(
      offset === undefined
        ? "0000000000 65535 f \n"
        : `${String(offset).padStart(10, "0")} 00000 n \n`,
    );
  }

  writer.push(`trailer\n<< /Size ${maxId + 1} /Root 1 0 R >>\n`);
  writer.push(`startxref\n${xrefOffset}\n%%EOF\n`);

  return writer.toBlob();
}

export async function buildPdfBlob(
  shapes: Shape[],
  artboard: Artboard,
): Promise<Blob> {
  return buildPdfDocumentBlob([{ shapes, artboard }]);
}
