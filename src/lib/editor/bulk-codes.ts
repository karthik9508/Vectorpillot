/**
 * Variable-data helpers for bulk QR and barcode generation.
 *
 * Plain CSV / TSV / pasted text is parsed into rows, a template resolves the
 * encoded content for each row, and a grid layout places the generated code
 * layers on the current artboard (and across pages for print-ready PDFs).
 */

import { encodeBarcode, validateQrContent } from "./codes";
import { createBarcodeShape, createQrShape, newId } from "./factories";
import type {
  Artboard,
  BarcodeFormat,
  Group,
  Page,
  QrErrorCorrection,
  QrModuleShape,
  Shape,
} from "./types";

export const MAX_BULK_ROWS = 500;
export const MAX_CODES_PER_PAGE = 400;
export const MAX_GRID_COLUMNS = 50;
export const MAX_GRID_ROWS = 50;
/** Mirrors the document page limit in `store.ts` and `documents/model.ts`. */
export const MAX_BULK_TEMPLATE_PAGES = 100;

export type BulkCodeKind = "qr" | "barcode";
export type BulkPlacementMode = "grid" | "template";
/**
 * Fills each page with as many generated codes as fit and continues remaining
 * rows on new pages, or places one code per page.
 */
export type BulkPageMode = "auto" | "separate";
export type BulkDelimiter = "," | "\t" | ";";

export type BulkItem = {
  /** Spreadsheet-style row number (includes the header row when present). */
  rowNumber: number;
  text: string;
  error: string | null;
  row: string[];
};

export type BulkLayoutSettings = {
  margin: number;
  gapX: number;
  gapY: number;
  autoGrid: boolean;
  columns: number;
  rows: number;
};

export type BulkGridLayout = {
  columns: number;
  rows: number;
  perPage: number;
  startX: number;
  startY: number;
  stepX: number;
  stepY: number;
  gridWidth: number;
  gridHeight: number;
  error: string | null;
};

export type BulkCodeStyle = {
  width: number;
  height: number;
  fill: string;
  background: string;
  quietZone: number;
  format: BarcodeFormat;
  showText: boolean;
  fontSize: number;
  errorCorrection: QrErrorCorrection;
  moduleShape: QrModuleShape;
};

export type BulkPrintPage = {
  artboard: Artboard;
  shapes: Shape[];
};

export type BulkTemplatePage = {
  artboard: Artboard;
  groups: Group[];
  shapes: Shape[];
};

type BulkCodeShape = Extract<Shape, { type: "qr" | "barcode" }>;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Guesses comma, tab or semicolon from the first non-empty line. */
export function detectDelimiter(text: string): BulkDelimiter {
  const firstLine =
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";

  const counts: Record<BulkDelimiter, number> = { ",": 0, "\t": 0, ";": 0 };
  let quoted = false;

  for (const char of firstLine) {
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (char === "," || char === "\t" || char === ";") counts[char] += 1;
  }

  if (counts["\t"] >= counts[","] && counts["\t"] >= counts[";"]) {
    if (counts["\t"] > 0) return "\t";
  }
  if (counts[";"] > counts[","] && counts[";"] > 0) return ";";
  return ",";
}

/**
 * Minimal RFC-4180-style parser. Supports quoted fields, escaped quotes,
 * embedded newlines and CRLF input; blank rows are discarded.
 */
export function parseBulkText(
  text: string,
  delimiter: BulkDelimiter = ",",
): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  const pushRow = () => {
    row.push(field);
    field = "";
    const cleaned = row.map((cell) => cell.trim());
    if (cleaned.some((cell) => cell.length > 0)) rows.push(cleaned);
    row = [];
  };

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];

    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"' && field.length === 0) {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      pushRow();
    } else {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) pushRow();
  return rows;
}

/** Auto-detects whether the first row is a header for multi-column data. */
export function guessHasHeader(rows: string[][]): boolean {
  if (rows.length < 2) return false;

  const width = Math.max(...rows.map((row) => row.length));
  if (width < 2) return false;

  const first = rows[0];
  const rest = rows.slice(1);
  const firstHasLabel = first.some(
    (cell) => /[a-z]/i.test(cell) && !/^\d+$/.test(cell),
  );
  const restHasData = rest.some((row) =>
    row.some((cell) => /\d/.test(cell) || /^https?:\/\//i.test(cell)),
  );
  const consistentWidth = rest.every((row) => row.length === first.length);

  return firstHasLabel && restHasData && consistentWidth;
}

/** Produces unique field labels, falling back to Column N names. */
export function getBulkFieldNames(
  rows: string[][],
  hasHeader: boolean,
): string[] {
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  if (width === 0) return [];

  const names: string[] = [];
  const used = new Set<string>();

  for (let index = 0; index < width; index += 1) {
    const rawHeader = hasHeader ? rows[0]?.[index]?.trim() : "";
    const base = (rawHeader || `Column ${index + 1}`).slice(0, 80);
    let candidate = base;
    let suffix = 2;

    while (used.has(candidate.toLowerCase())) {
      candidate = `${base} (${suffix})`;
      suffix += 1;
    }

    used.add(candidate.toLowerCase());
    names.push(candidate);
  }

  return names;
}

function fieldIndexFor(name: string, fields: string[]): number {
  const trimmed = name.trim();
  if (/^\d+$/.test(trimmed)) {
    const index = Number(trimmed) - 1;
    return index >= 0 && index < fields.length ? index : -1;
  }

  const lower = trimmed.toLowerCase();
  return fields.findIndex((field) => field.toLowerCase() === lower);
}

/** Lists `{{token}}` names that do not match a column number or header. */
export function findUnknownTemplateFields(
  template: string,
  fields: string[],
): string[] {
  const unknown: string[] = [];
  const pattern = /\{\{\s*([^{}]+?)\s*\}\}/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(template)) !== null) {
    const name = match[1].trim();
    if (fieldIndexFor(name, fields) === -1 && !unknown.includes(name)) {
      unknown.push(name);
    }
  }

  return unknown;
}

export function renderBulkTemplate(
  template: string,
  fields: string[],
  row: string[],
): string {
  return template.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_match, rawName) => {
    const index = fieldIndexFor(String(rawName), fields);
    return index === -1 ? "" : (row[index] ?? "");
  });
}

/** Resolves and validates one code item per data row. */
export function buildBulkItems(input: {
  rows: string[][];
  hasHeader: boolean;
  fields: string[];
  template: string;
  kind: BulkCodeKind;
  format: BarcodeFormat;
  errorCorrection: QrErrorCorrection;
}): BulkItem[] {
  const {
    rows,
    hasHeader,
    fields,
    template,
    kind,
    format,
    errorCorrection,
  } = input;
  const dataRows = hasHeader ? rows.slice(1) : rows;
  const unknown = findUnknownTemplateFields(template, fields);

  return dataRows.slice(0, MAX_BULK_ROWS).map((row, index) => {
    const rowNumber = index + (hasHeader ? 2 : 1);

    if (unknown.length > 0) {
      return {
        rowNumber,
        text: "",
        error: `Unknown field {{${unknown[0]}}}.`,
        row,
      };
    }

    const text =
      template.length > 0 ? renderBulkTemplate(template, fields, row) : "";

    if (kind === "qr") {
      return {
        rowNumber,
        text,
        error: validateQrContent(text, errorCorrection),
        row,
      };
    }

    const encoded = encodeBarcode(text, format);
    return {
      rowNumber,
      text,
      error: encoded.ok ? null : encoded.error,
      row,
    };
  });
}

/** Computes the centered label grid for one page. */
export function computeBulkGrid(
  artboard: Artboard,
  codeWidth: number,
  codeHeight: number,
  settings: BulkLayoutSettings,
): BulkGridLayout {
  const width = Math.max(1, Number.isFinite(codeWidth) ? codeWidth : 1);
  const height = Math.max(1, Number.isFinite(codeHeight) ? codeHeight : 1);
  const margin = Math.max(
    0,
    Number.isFinite(settings.margin) ? settings.margin : 0,
  );
  const gapX = Math.max(0, Number.isFinite(settings.gapX) ? settings.gapX : 0);
  const gapY = Math.max(0, Number.isFinite(settings.gapY) ? settings.gapY : 0);
  const innerWidth = Math.max(0, artboard.width - margin * 2);
  const innerHeight = Math.max(0, artboard.height - margin * 2);

  let columns: number;
  let rows: number;

  if (settings.autoGrid) {
    columns = Math.max(
      1,
      Math.floor((innerWidth + gapX) / (width + gapX)),
    );
    rows = Math.max(
      1,
      Math.floor((innerHeight + gapY) / (height + gapY)),
    );
    columns = Math.min(columns, MAX_GRID_COLUMNS);
    rows = Math.min(rows, MAX_GRID_ROWS);
  } else {
    columns = clamp(Math.round(settings.columns || 1), 1, MAX_GRID_COLUMNS);
    rows = clamp(Math.round(settings.rows || 1), 1, MAX_GRID_ROWS);
  }

  const gridWidth = columns * width + (columns - 1) * gapX;
  const gridHeight = rows * height + (rows - 1) * gapY;
  const perPage = columns * rows;

  let error: string | null = null;
  if (innerWidth <= 0 || innerHeight <= 0) {
    error = "Margins leave no room on the page.";
  } else if (
    gridWidth > innerWidth + 0.01 ||
    gridHeight > innerHeight + 0.01
  ) {
    error =
      "The code grid does not fit on the page. Reduce the code size, margins or gaps.";
  } else if (perPage > MAX_CODES_PER_PAGE) {
    error = `Too many codes per page (max ${MAX_CODES_PER_PAGE}).`;
  }

  const startX = margin + Math.max(0, (innerWidth - gridWidth) / 2);
  const startY = margin + Math.max(0, (innerHeight - gridHeight) / 2);

  return {
    columns,
    rows,
    perPage,
    startX,
    startY,
    stepX: width + gapX,
    stepY: height + gapY,
    gridWidth,
    gridHeight,
    error,
  };
}

/** Builds the editable code layers for one page of a dataset. */
export function buildBulkPageShapes(
  kind: BulkCodeKind,
  items: BulkItem[],
  pageIndex: number,
  layout: BulkGridLayout,
  style: BulkCodeStyle,
): Shape[] {
  if (layout.error || layout.perPage <= 0) return [];

  const start = pageIndex * layout.perPage;
  const pageItems = items.slice(start, start + layout.perPage);
  const width = Math.max(
    kind === "qr" ? 64 : 80,
    Number.isFinite(style.width) ? style.width : 0,
  );
  const height = Math.max(
    kind === "qr" ? 64 : 48,
    Number.isFinite(style.height) ? style.height : 0,
  );

  return pageItems.map((item, index) => {
    const column = index % layout.columns;
    const row = Math.floor(index / layout.columns);
    const box = {
      x: layout.startX + column * layout.stepX,
      y: layout.startY + row * layout.stepY,
      width,
      height,
    };

    if (kind === "qr") {
      return createQrShape(box, `QR code ${item.rowNumber}`, {
        data: item.text,
        errorCorrection: style.errorCorrection,
        moduleShape: style.moduleShape,
        background: style.background,
        quietZone: style.quietZone,
        fill: style.fill,
      });
    }

    return createBarcodeShape(box, `Barcode ${item.rowNumber}`, {
      data: item.text,
      format: style.format,
      showText: style.showText,
      fontSize: style.fontSize,
      background: style.background,
      quietZone: style.quietZone,
      fill: style.fill,
    });
  });
}

/** Builds every print page for a multipage variable-data PDF. */
export function buildBulkPrintPages(
  kind: BulkCodeKind,
  items: BulkItem[],
  layout: BulkGridLayout,
  style: BulkCodeStyle,
  artboard: Artboard,
): BulkPrintPage[] {
  if (layout.error || layout.perPage <= 0 || items.length === 0) return [];

  const pageCount = Math.ceil(items.length / layout.perPage);
  return Array.from({ length: pageCount }, (_value, pageIndex) => ({
    artboard,
    shapes: buildBulkPageShapes(kind, items, pageIndex, layout, style),
  }));
}

/** Lists the visible code layers of `kind` placed on a template page. */
export function getBulkTemplateCodeShapes(
  page: Pick<Page, "shapes"> | null | undefined,
  kind: BulkCodeKind,
): BulkCodeShape[] {
  if (!page) return [];
  return page.shapes.filter(
    (shape): shape is BulkCodeShape =>
      shape.visible && shape.type === kind,
  );
}

/**
 * Reads the code size and style from the last visible template code of `kind`
 * so grid-laid template output matches the manually placed code exactly.
 */
export function getBulkTemplateStyle(
  page: Pick<Page, "shapes"> | null | undefined,
  kind: BulkCodeKind,
): BulkCodeStyle | null {
  const shapes = getBulkTemplateCodeShapes(page, kind);
  const shape = shapes[shapes.length - 1];
  if (!shape) return null;

  if (shape.type === "qr") {
    return {
      width: shape.width,
      height: shape.height,
      fill: shape.fill,
      background: shape.background,
      quietZone: shape.quietZone,
      format: "code128",
      showText: true,
      fontSize: 14,
      errorCorrection: shape.errorCorrection,
      moduleShape: shape.moduleShape,
    };
  }

  return {
    width: shape.width,
    height: shape.height,
    fill: shape.fill,
    background: shape.background,
    quietZone: shape.quietZone,
    format: shape.format,
    showText: shape.showText,
    fontSize: shape.fontSize,
    errorCorrection: "M",
    moduleShape: "square",
  };
}

/**
 * Clones a manually laid-out page for one data row. Every layer, group,
 * artboard setting and the placed code's geometry/style stay identical; only
 * the visible code layers of `kind` receive the row's resolved content.
 */
export function buildBulkTemplatePage(
  templatePage: Pick<Page, "artboard" | "groups" | "shapes">,
  item: BulkItem,
  kind: BulkCodeKind,
): BulkTemplatePage {
  const groupIdMap = new Map<string, string>();
  const groups = templatePage.groups.map((group) => {
    const id = newId();
    groupIdMap.set(group.id, id);
    return { ...group, id };
  });

  const shapes = templatePage.shapes.map((source) => {
    const clone = structuredClone(source);
    clone.id = newId();
    if (clone.groupId) {
      const mapped = groupIdMap.get(clone.groupId);
      if (mapped) clone.groupId = mapped;
      else delete clone.groupId;
    }
    if (clone.visible && clone.type === "qr" && kind === "qr") {
      clone.data = item.text;
    } else if (
      clone.visible &&
      clone.type === "barcode" &&
      kind === "barcode"
    ) {
      clone.data = item.text;
    }
    return clone;
  });

  return {
    artboard: { ...templatePage.artboard },
    groups,
    shapes,
  };
}

/**
 * Builds one page per valid row from a manually placed template page. Returns
 * an empty list when the template page has no visible code of `kind`.
 */
export function buildBulkTemplatePages(
  templatePage: Pick<Page, "artboard" | "groups" | "shapes">,
  items: BulkItem[],
  kind: BulkCodeKind,
): BulkTemplatePage[] {
  if (getBulkTemplateCodeShapes(templatePage, kind).length === 0) return [];
  return items
    .filter((item) => !item.error)
    .map((item) => buildBulkTemplatePage(templatePage, item, kind));
}

/**
 * Places one page of valid rows in a grid while keeping the template page's
 * other layers, artboard, groups and placed code style. Rows are sliced by
 * `pageIndex` at `layout.perPage`, so extra rows continue on cloned pages.
 */
export function buildBulkTemplateGridPage(
  templatePage: Pick<Page, "artboard" | "groups" | "shapes">,
  items: BulkItem[],
  kind: BulkCodeKind,
  layout: BulkGridLayout,
  style: BulkCodeStyle,
  pageIndex = 0,
): BulkTemplatePage | null {
  const validItems = items.filter((item) => !item.error);
  const start = pageIndex * layout.perPage;
  const pageItems = validItems.slice(start, start + layout.perPage);
  if (
    pageItems.length === 0 ||
    layout.error ||
    layout.perPage <= 0 ||
    getBulkTemplateCodeShapes(templatePage, kind).length === 0
  ) {
    return null;
  }

  const base = buildBulkTemplatePage(templatePage, pageItems[0], kind);
  const generated = buildBulkPageShapes(
    kind,
    validItems,
    pageIndex,
    layout,
    style,
  );
  return {
    artboard: base.artboard,
    groups: base.groups,
    shapes: [
      ...base.shapes.filter(
        (shape) => !(shape.visible && shape.type === kind),
      ),
      ...generated,
    ],
  };
}

/**
 * Builds every auto-flow page for a template layout: each page holds up to
 * `layout.perPage` valid rows and remaining rows continue on cloned pages.
 */
export function buildBulkTemplateGridPages(
  templatePage: Pick<Page, "artboard" | "groups" | "shapes">,
  items: BulkItem[],
  kind: BulkCodeKind,
  layout: BulkGridLayout,
  style: BulkCodeStyle,
): BulkTemplatePage[] {
  if (
    layout.error ||
    layout.perPage <= 0 ||
    getBulkTemplateCodeShapes(templatePage, kind).length === 0
  ) {
    return [];
  }

  const validCount = items.filter((item) => !item.error).length;
  if (validCount === 0) return [];
  const pageCount = Math.ceil(validCount / layout.perPage);
  const pages: BulkTemplatePage[] = [];

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const page = buildBulkTemplateGridPage(
      templatePage,
      items,
      kind,
      layout,
      style,
      pageIndex,
    );
    if (page) pages.push(page);
  }

  return pages;
}

/** Builds one page per valid row with the same grid measurements/style. */
export function buildBulkSeparatePages(
  kind: BulkCodeKind,
  items: BulkItem[],
  layout: BulkGridLayout,
  style: BulkCodeStyle,
  artboard: Artboard,
): BulkTemplatePage[] {
  if (layout.error || layout.perPage <= 0) return [];
  return items
    .filter((item) => !item.error)
    .map((item) => ({
      artboard: { ...artboard },
      groups: [],
      shapes: buildBulkPageShapes(kind, [item], 0, layout, style),
    }));
}
