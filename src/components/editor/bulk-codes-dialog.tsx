"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import {
  AlertTriangle,
  Barcode,
  ChevronLeft,
  ChevronRight,
  FileDown,
  LayoutGrid,
  Loader2,
  Plus,
  QrCode,
  Upload,
  X,
} from "lucide-react";
import {
  BARCODE_FORMATS,
  DEFAULT_BARCODE_FONT_SIZE,
  DEFAULT_BARCODE_HEIGHT,
  DEFAULT_BARCODE_QUIET_ZONE,
  DEFAULT_BARCODE_WIDTH,
  DEFAULT_QR_QUIET_ZONE,
  DEFAULT_QR_SIZE,
  QR_ERROR_CORRECTION_OPTIONS,
  QR_MODULE_SHAPES,
  barcodeFormatOption,
} from "@/lib/editor/codes";
import {
  MAX_BULK_ROWS,
  MAX_BULK_TEMPLATE_PAGES,
  buildBulkItems,
  buildBulkPageShapes,
  buildBulkPrintPages,
  buildBulkSeparatePages,
  buildBulkTemplateGridPage,
  buildBulkTemplateGridPages,
  buildBulkTemplatePage,
  buildBulkTemplatePages,
  computeBulkGrid,
  detectDelimiter,
  findUnknownTemplateFields,
  getBulkFieldNames,
  getBulkTemplateCodeShapes,
  getBulkTemplateStyle,
  guessHasHeader,
  parseBulkText,
  type BulkCodeKind,
  type BulkCodeStyle,
  type BulkDelimiter,
  type BulkItem,
  type BulkPageMode,
  type BulkPlacementMode,
} from "@/lib/editor/bulk-codes";
import {
  authorizeDesignExport,
  reportExportDenied,
} from "@/lib/billing/actions";
import { exportPdfPagesFile } from "@/lib/documents/export";
import { buildSvgDocument } from "@/lib/editor/svg";
import { useEditorStore } from "@/lib/editor/store";
import type {
  Artboard,
  BarcodeFormat,
  QrErrorCorrection,
  QrModuleShape,
  Shape,
} from "@/lib/editor/types";
import { useToastStore } from "@/lib/ui/toast";
import { useUiStore } from "@/lib/ui/store";
import { ColorSwatches } from "./color-swatches";

type HeaderMode = "auto" | "yes" | "no";
type DelimiterMode = "auto" | BulkDelimiter;

type InitialBulkState = {
  kind: BulkCodeKind;
  fill: string;
  background: string;
  qrWidth: number;
  qrHeight: number;
  qrQuietZone: number;
  qrErrorCorrection: QrErrorCorrection;
  qrModuleShape: QrModuleShape;
  barWidth: number;
  barHeight: number;
  barQuietZone: number;
  barFormat: BarcodeFormat;
  barShowText: boolean;
  barFontSize: number;
};

function initialBulkState(forcedKind: BulkCodeKind | null): InitialBulkState {
  const state = useEditorStore.getState();
  const selected =
    state.selectedIds.length === 1
      ? state.shapes.find((shape) => shape.id === state.selectedIds[0])
      : undefined;
  const codeShapes = state.shapes.filter(
    (shape): shape is Extract<Shape, { type: "qr" | "barcode" }> =>
      shape.type === "qr" || shape.type === "barcode",
  );
  const selectedCode =
    selected && (selected.type === "qr" || selected.type === "barcode")
      ? selected
      : undefined;
  const templateShape = forcedKind
    ? selectedCode && selectedCode.type === forcedKind
      ? selectedCode
      : [...codeShapes].reverse().find((shape) => shape.type === forcedKind)
    : (selectedCode ?? [...codeShapes].reverse()[0]);

  const base: InitialBulkState = {
    kind: forcedKind ?? (templateShape?.type === "barcode" ? "barcode" : "qr"),
    fill: templateShape?.fill ?? "#111827",
    background: templateShape?.background ?? "#ffffff",
    qrWidth: DEFAULT_QR_SIZE,
    qrHeight: DEFAULT_QR_SIZE,
    qrQuietZone: DEFAULT_QR_QUIET_ZONE,
    qrErrorCorrection: "M",
    qrModuleShape: "square",
    barWidth: DEFAULT_BARCODE_WIDTH,
    barHeight: DEFAULT_BARCODE_HEIGHT,
    barQuietZone: DEFAULT_BARCODE_QUIET_ZONE,
    barFormat: "code128",
    barShowText: true,
    barFontSize: DEFAULT_BARCODE_FONT_SIZE,
  };

  if (templateShape?.type === "qr") {
    return {
      ...base,
      fill: templateShape.fill,
      background: templateShape.background,
      qrWidth: templateShape.width,
      qrHeight: templateShape.height,
      qrQuietZone: templateShape.quietZone,
      qrErrorCorrection: templateShape.errorCorrection,
      qrModuleShape: templateShape.moduleShape,
    };
  }

  if (templateShape?.type === "barcode") {
    return {
      ...base,
      fill: templateShape.fill,
      background: templateShape.background,
      barWidth: templateShape.width,
      barHeight: templateShape.height,
      barQuietZone: templateShape.quietZone,
      barFormat: templateShape.format,
      barShowText: templateShape.showText,
      barFontSize: templateShape.fontSize,
    };
  }

  return base;
}

export function BulkCodesDialog() {
  const open = useUiStore((state) => state.bulkCodesOpen);
  const initialKind = useUiStore((state) => state.bulkCodesKind);
  if (!open) return null;

  return <DialogBody initialKind={initialKind} />;
}

function DialogBody({ initialKind }: { initialKind: BulkCodeKind | null }) {
  const close = useUiStore((state) => state.closeBulkCodes);
  const artboard = useEditorStore((state) => state.artboard);
  const documentName = useEditorStore((state) => state.documentName);
  const pages = useEditorStore((state) => state.pages);
  const activePageId = useEditorStore((state) => state.activePageId);
  const pushToast = useToastStore((state) => state.push);

  const activePage = useMemo(
    () => pages.find((page) => page.id === activePageId) ?? null,
    [pages, activePageId],
  );

  const [initial] = useState(() => initialBulkState(initialKind));
  const [placement, setPlacement] = useState<BulkPlacementMode>(() =>
    useEditorStore
      .getState()
      .shapes.some((shape) => shape.type === initial.kind)
      ? "template"
      : "grid",
  );
  const [pageMode, setPageMode] = useState<BulkPageMode>(() =>
    useEditorStore
      .getState()
      .shapes.some((shape) => shape.type === initial.kind)
      ? "separate"
      : "auto",
  );
  const [kind, setKind] = useState<BulkCodeKind>(initial.kind);
  const [dataText, setDataText] = useState("");
  const [delimiterMode, setDelimiterMode] = useState<DelimiterMode>("auto");
  const [headerMode, setHeaderMode] = useState<HeaderMode>("auto");
  const [template, setTemplate] = useState("{{1}}");
  const [skipInvalid, setSkipInvalid] = useState(true);
  const [fill, setFill] = useState(initial.fill);
  const [background, setBackground] = useState(initial.background);

  const [qrWidth, setQrWidth] = useState(initial.qrWidth);
  const [qrHeight, setQrHeight] = useState(initial.qrHeight);
  const [qrQuietZone, setQrQuietZone] = useState(initial.qrQuietZone);
  const [qrErrorCorrection, setQrErrorCorrection] = useState<QrErrorCorrection>(
    initial.qrErrorCorrection,
  );
  const [qrModuleShape, setQrModuleShape] = useState<QrModuleShape>(
    initial.qrModuleShape,
  );

  const [barWidth, setBarWidth] = useState(initial.barWidth);
  const [barHeight, setBarHeight] = useState(initial.barHeight);
  const [barQuietZone, setBarQuietZone] = useState(initial.barQuietZone);
  const [barFormat, setBarFormat] = useState<BarcodeFormat>(initial.barFormat);
  const [barShowText, setBarShowText] = useState(initial.barShowText);
  const [barFontSize, setBarFontSize] = useState(initial.barFontSize);

  const [margin, setMargin] = useState(32);
  const [gapX, setGapX] = useState(16);
  const [gapY, setGapY] = useState(16);
  const [autoGrid, setAutoGrid] = useState(true);
  const [columns, setColumns] = useState(3);
  const [rows, setRows] = useState(3);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const templateRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close]);

  const delimiter =
    delimiterMode === "auto" ? detectDelimiter(dataText) : delimiterMode;
  const parsedRows = useMemo(
    () => parseBulkText(dataText, delimiter),
    [dataText, delimiter],
  );
  const autoHeader = useMemo(() => guessHasHeader(parsedRows), [parsedRows]);
  const hasHeader =
    headerMode === "auto" ? autoHeader : headerMode === "yes";
  const fields = useMemo(
    () => getBulkFieldNames(parsedRows, hasHeader),
    [parsedRows, hasHeader],
  );
  const dataRowCount = Math.max(
    0,
    parsedRows.length - (hasHeader ? 1 : 0),
  );
  const tooManyRows = dataRowCount > MAX_BULK_ROWS;
  const unknownFields = useMemo(
    () => findUnknownTemplateFields(template, fields),
    [template, fields],
  );

  const templateShapes = useMemo(
    () =>
      placement === "template"
        ? getBulkTemplateCodeShapes(activePage, kind)
        : [],
    [placement, activePage, kind],
  );
  const templateShape =
    templateShapes.length > 0
      ? templateShapes[templateShapes.length - 1]
      : null;
  const templateMissing = placement === "template" && !templateShape;
  const templateBarcode =
    templateShape?.type === "barcode" ? templateShape : null;
  const templateQr = templateShape?.type === "qr" ? templateShape : null;
  // Template mode keeps the placed code's format/error correction so row
  // validation always matches what the cloned pages will encode.
  const itemFormat = templateBarcode?.format ?? barFormat;
  const itemErrorCorrection =
    templateQr?.errorCorrection ?? qrErrorCorrection;

  const items = useMemo(
    () =>
      tooManyRows
        ? []
        : buildBulkItems({
            rows: parsedRows,
            hasHeader,
            fields,
            template,
            kind,
            format: itemFormat,
            errorCorrection: itemErrorCorrection,
          }),
    [
      tooManyRows,
      parsedRows,
      hasHeader,
      fields,
      template,
      kind,
      itemFormat,
      itemErrorCorrection,
    ],
  );

  const validItems = useMemo(
    () => items.filter((item) => !item.error),
    [items],
  );
  const invalidItems = useMemo(
    () => items.filter((item) => item.error),
    [items],
  );
  const selectedItems = skipInvalid ? validItems : items;
  const hasBlockingInvalid = !skipInvalid && invalidItems.length > 0;

  const requestedWidth = kind === "qr" ? qrWidth : barWidth;
  const requestedHeight = kind === "qr" ? qrHeight : barHeight;
  const minWidth = kind === "qr" ? 64 : 80;
  const minHeight = kind === "qr" ? 64 : 48;
  const codeWidth = Math.max(
    minWidth,
    Number.isFinite(requestedWidth) ? requestedWidth : minWidth,
  );
  const codeHeight = Math.max(
    minHeight,
    Number.isFinite(requestedHeight) ? requestedHeight : minHeight,
  );

  const gridSettings = useMemo(
    () => ({
      margin,
      gapX,
      gapY,
      autoGrid,
      columns,
      rows,
    }),
    [margin, gapX, gapY, autoGrid, columns, rows],
  );

  const layout = useMemo(
    () => computeBulkGrid(artboard, codeWidth, codeHeight, gridSettings),
    [artboard, codeWidth, codeHeight, gridSettings],
  );
  // Separate-page grid output puts one code per page, centered with the same
  // margin and style so every page keeps identical measurements.
  const separateGridLayout = useMemo(
    () =>
      computeBulkGrid(artboard, codeWidth, codeHeight, {
        ...gridSettings,
        autoGrid: false,
        columns: 1,
        rows: 1,
      }),
    [artboard, codeWidth, codeHeight, gridSettings],
  );
  const templateStyle = useMemo(
    () =>
      placement === "template"
        ? getBulkTemplateStyle(activePage, kind)
        : null,
    [placement, activePage, kind],
  );
  const templateGridLayout = useMemo(() => {
    if (placement !== "template" || pageMode !== "auto" || !templateStyle) {
      return null;
    }
    return computeBulkGrid(
      artboard,
      templateStyle.width,
      templateStyle.height,
      gridSettings,
    );
  }, [placement, pageMode, templateStyle, artboard, gridSettings]);

  const modeLayout =
    placement === "grid"
      ? pageMode === "auto"
        ? layout
        : separateGridLayout
      : pageMode === "auto"
        ? templateGridLayout
        : null;
  const layoutError = modeLayout?.error ?? null;

  const style: BulkCodeStyle = useMemo(
    () => ({
      width: codeWidth,
      height: codeHeight,
      fill,
      background,
      quietZone: kind === "qr" ? qrQuietZone : barQuietZone,
      format: barFormat,
      showText: barShowText,
      fontSize: barFontSize,
      errorCorrection: qrErrorCorrection,
      moduleShape: qrModuleShape,
    }),
    [
      codeWidth,
      codeHeight,
      fill,
      background,
      kind,
      qrQuietZone,
      barQuietZone,
      barFormat,
      barShowText,
      barFontSize,
      qrErrorCorrection,
      qrModuleShape,
    ],
  );

  const perPagePreview =
    modeLayout && !modeLayout.error && modeLayout.perPage > 0
      ? modeLayout.perPage
      : Math.max(1, selectedItems.length);
  const pageCount =
    selectedItems.length === 0
      ? 0
      : pageMode === "separate"
        ? selectedItems.length
        : Math.ceil(selectedItems.length / perPagePreview);
  const safePage = pageCount > 0 ? Math.min(page, pageCount) : 1;
  const pageItems =
    pageMode === "separate"
      ? selectedItems.slice(safePage - 1, safePage)
      : selectedItems.slice(
          (safePage - 1) * perPagePreview,
          safePage * perPagePreview,
        );

  const availableTemplatePages = Math.max(
    0,
    MAX_BULK_TEMPLATE_PAGES - pages.length + 1,
  );
  const requiredDocumentPages =
    pageMode === "separate" ? selectedItems.length : pageCount;
  const pageSlotsError =
    selectedItems.length > 0 &&
    requiredDocumentPages > availableTemplatePages
      ? `This document supports up to ${MAX_BULK_TEMPLATE_PAGES} pages (${pages.length} used). ${
          pageMode === "separate"
            ? "Use fewer rows or export the PDF."
            : "Increase codes per page, use fewer rows or export the PDF."
        }`
      : null;

  const templatePreviewSvg = useMemo(() => {
    if (
      placement !== "template" ||
      !activePage ||
      !templateShape ||
      pageItems.length === 0
    ) {
      return null;
    }
    const preview =
      pageMode === "auto"
        ? templateStyle && templateGridLayout
          ? buildBulkTemplateGridPage(
              activePage,
              pageItems,
              kind,
              templateGridLayout,
              templateStyle,
            )
          : null
        : buildBulkTemplatePage(activePage, pageItems[0], kind);
    if (!preview) return null;
    return buildSvgDocument(preview.shapes, preview.artboard).replace(
      /^<\?xml[^>]*>\s*/,
      "",
    );
  }, [
    placement,
    pageMode,
    activePage,
    templateShape,
    templateStyle,
    templateGridLayout,
    pageItems,
    kind,
  ]);

  const dataError = tooManyRows
    ? `Bulk generation supports up to ${MAX_BULK_ROWS} rows at a time (${dataRowCount} found).`
    : null;
  const blocked =
    busy ||
    Boolean(dataError) ||
    items.length === 0 ||
    validItems.length === 0 ||
    hasBlockingInvalid ||
    Boolean(layoutError) ||
    templateMissing;
  const insertBlocked = blocked || Boolean(pageSlotsError);

  const uniqueErrors = invalidItems
    .filter((item) => !item.error?.startsWith("Unknown field"))
    .slice(0, 5);

  const insertField = (field: string) => {
    const input = templateRef.current;
    const token = `{{${field}}}`;
    const start = input?.selectionStart ?? template.length;
    const end = input?.selectionEnd ?? start;
    setTemplate(template.slice(0, start) + token + template.slice(end));

    requestAnimationFrame(() => {
      if (!input) return;
      input.focus();
      const cursor = start + token.length;
      input.setSelectionRange(cursor, cursor);
    });
  };

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    try {
      const text = await file.text();
      setDataText(text.replace(/^\uFEFF/, ""));
      setHeaderMode("auto");
      setFileError(null);
      setPage(1);
    } catch {
      setFileError("The data file could not be read.");
    }
  };

  const handleInsert = () => {
    if (insertBlocked || pageCount === 0) return;
    const state = useEditorStore.getState();
    const codeNoun = kind === "qr" ? "QR code" : "barcode";

    if (placement === "template") {
      const templatePage =
        state.pages.find((item) => item.id === state.activePageId) ??
        state.pages[0];
      if (!templatePage) return;

      if (pageMode === "auto") {
        if (!templateStyle || !templateGridLayout) return;
        const generated = buildBulkTemplateGridPages(
          templatePage,
          selectedItems,
          kind,
          templateGridLayout,
          templateStyle,
        );
        if (generated.length === 0) return;
        if (!state.applyTemplatePages(generated)) return;

        pushToast(
          generated.length === 1
            ? `Generated ${selectedItems.length} ${codeNoun}${
                selectedItems.length === 1 ? "" : "s"
              } on one page using the current page layout`
            : `Generated ${selectedItems.length} ${codeNoun}${
                selectedItems.length === 1 ? "" : "s"
              } across ${generated.length} pages using the current page layout`,
          "success",
        );
        close();
        return;
      }

      const generated = buildBulkTemplatePages(
        templatePage,
        selectedItems,
        kind,
      );
      if (generated.length === 0) return;
      if (!state.applyTemplatePages(generated)) return;

      pushToast(
        `Generated ${generated.length} ${codeNoun} ${
          generated.length === 1 ? "page" : "pages"
        } using the current page layout`,
        "success",
      );
      close();
      return;
    }

    if (pageMode === "separate") {
      const generated = buildBulkSeparatePages(
        kind,
        selectedItems,
        separateGridLayout,
        style,
        artboard,
      );
      if (generated.length === 0) return;
      if (!state.applyTemplatePages(generated)) return;

      pushToast(
        `Generated ${generated.length} ${codeNoun} ${
          generated.length === 1 ? "page" : "pages"
        } with one code per page`,
        "success",
      );
      close();
      return;
    }

    if (pageCount > 1) {
      const currentPage =
        state.pages.find((item) => item.id === state.activePageId) ??
        state.pages[0];
      if (!currentPage) return;
      const gridPages = buildBulkPrintPages(
        kind,
        selectedItems,
        layout,
        style,
        artboard,
      );
      if (gridPages.length === 0) return;
      const generated = gridPages.map((gridPage, index) =>
        index === 0
          ? {
              artboard: { ...currentPage.artboard },
              groups: structuredClone(currentPage.groups),
              shapes: [
                ...structuredClone(currentPage.shapes),
                ...gridPage.shapes,
              ],
            }
          : {
              artboard: { ...gridPage.artboard },
              groups: [],
              shapes: gridPage.shapes,
            },
      );
      if (!state.applyTemplatePages(generated)) return;

      pushToast(
        `Generated ${selectedItems.length} ${codeNoun}${
          selectedItems.length === 1 ? "" : "s"
        } across ${generated.length} pages (${perPagePreview} per page)`,
        "success",
      );
      close();
      return;
    }

    const shapesToInsert = buildBulkPageShapes(
      kind,
      selectedItems,
      0,
      layout,
      style,
    );
    if (shapesToInsert.length === 0) return;

    state.checkpoint();
    state.addShapes(
      shapesToInsert,
      `Bulk ${kind === "qr" ? "QR codes" : "barcodes"}`,
    );
    pushToast(
      `Added ${shapesToInsert.length} ${codeNoun}${
        shapesToInsert.length === 1 ? "" : "s"
      } to the current page`,
      "success",
    );
    close();
  };

  const handleDownloadPdf = async () => {
    if (blocked || pageCount === 0) return;

    setBusy(true);
    try {
      const decision = await authorizeDesignExport();
      if (!decision.allowed) {
        const message = reportExportDenied(decision);
        if (message) pushToast(message, "error");
        return;
      }

      const pdfPages = (() => {
        if (placement === "template") {
          if (!activePage) return [];
          if (pageMode === "auto") {
            if (!templateStyle || !templateGridLayout) return [];
            return buildBulkTemplateGridPages(
              activePage,
              selectedItems,
              kind,
              templateGridLayout,
              templateStyle,
            ).map((generated) => ({
              artboard: generated.artboard,
              shapes: generated.shapes,
            }));
          }
          return buildBulkTemplatePages(activePage, selectedItems, kind).map(
            (generated) => ({
              artboard: generated.artboard,
              shapes: generated.shapes,
            }),
          );
        }

        if (pageMode === "auto") {
          return buildBulkPrintPages(
            kind,
            selectedItems,
            layout,
            style,
            artboard,
          );
        }

        return buildBulkSeparatePages(
          kind,
          selectedItems,
          separateGridLayout,
          style,
          artboard,
        ).map((generated) => ({
          artboard: generated.artboard,
          shapes: generated.shapes,
        }));
      })();
      if (pdfPages.length === 0) return;

      const filename = await exportPdfPagesFile(
        `${documentName} bulk ${kind === "qr" ? "qr-codes" : "barcodes"}`,
        pdfPages,
      );
      pushToast(
        `Downloaded ${filename} (${pdfPages.length} ${
          pdfPages.length === 1 ? "page" : "pages"
        })`,
        "success",
      );
    } catch (error) {
      pushToast(
        error instanceof Error ? error.message : "The PDF could not be created.",
        "error",
      );
    } finally {
      setBusy(false);
    }
  };

  const toggleAutoGrid = (checked: boolean) => {
    if (!checked) {
      const activeLayout = modeLayout ?? layout;
      setColumns(activeLayout.columns);
      setRows(activeLayout.rows);
    }
    setAutoGrid(checked);
  };

  const barcodeOption = barcodeFormatOption(barFormat);
  const gridPreviewLayout = modeLayout ?? layout;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onPointerDown={close}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-codes-title"
        onPointerDown={(event) => event.stopPropagation()}
        className="flex max-h-[min(900px,calc(100dvh-2rem))] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#14161c] shadow-2xl shadow-black/60"
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-white/5 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#ff6b57]/10 text-[#ff8f7f]">
              <LayoutGrid className="size-4" strokeWidth={1.75} />
            </div>
            <div>
              <h2
                id="bulk-codes-title"
                className="text-sm font-semibold text-zinc-100"
              >
                Bulk QR &amp; barcode generator
              </h2>
              <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
                Turn CSV, TSV or one-value-per-line data into variable-data
                labels. Reuse a manually placed template page, fill a sheet grid
                or export a multipage print PDF.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close bulk generator"
            className="grid size-7 shrink-0 place-items-center rounded-lg text-zinc-500 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="size-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.12fr)_minmax(320px,0.88fr)]">
            <div className="min-w-0 space-y-4">
              <section className="rounded-xl border border-white/5 bg-white/[0.02] p-3.5">
                <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                  Code type
                </h3>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setKind("qr")}
                    aria-pressed={kind === "qr"}
                    className={`flex h-9 items-center justify-center gap-2 rounded-lg border text-xs font-medium transition-colors ${
                      kind === "qr"
                        ? "border-[#ff6b57] bg-[#ff6b57]/15 text-[#ff9d8f]"
                        : "border-white/5 bg-white/[0.02] text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-white"
                    }`}
                  >
                    <QrCode className="size-3.5" strokeWidth={1.75} />
                    QR code
                  </button>
                  <button
                    type="button"
                    onClick={() => setKind("barcode")}
                    aria-pressed={kind === "barcode"}
                    className={`flex h-9 items-center justify-center gap-2 rounded-lg border text-xs font-medium transition-colors ${
                      kind === "barcode"
                        ? "border-[#ff6b57] bg-[#ff6b57]/15 text-[#ff9d8f]"
                        : "border-white/5 bg-white/[0.02] text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-white"
                    }`}
                  >
                    <Barcode className="size-3.5" strokeWidth={1.75} />
                    Barcode
                  </button>
                </div>
              </section>

              <section className="rounded-xl border border-white/5 bg-white/[0.02] p-3.5">
                <h3 className="mb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                  Page output
                </h3>
                <p className="mb-2 text-[11px] text-zinc-400">
                  Fill each page with as many codes as fit, or give every code
                  its own page?
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setPageMode("auto");
                      setPage(1);
                    }}
                    aria-pressed={pageMode === "auto"}
                    className={`flex min-h-12 flex-col items-start justify-center rounded-lg border px-3 py-2 text-left transition-colors ${
                      pageMode === "auto"
                        ? "border-[#ff6b57] bg-[#ff6b57]/15 text-[#ff9d8f]"
                        : "border-white/5 bg-white/[0.02] text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-white"
                    }`}
                  >
                    <span className="text-xs font-medium">Auto pages</span>
                    <span className="mt-0.5 text-[10px] text-zinc-500">
                      Fill each page, continue on new pages
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPageMode("separate");
                      setPage(1);
                    }}
                    aria-pressed={pageMode === "separate"}
                    className={`flex min-h-12 flex-col items-start justify-center rounded-lg border px-3 py-2 text-left transition-colors ${
                      pageMode === "separate"
                        ? "border-[#ff6b57] bg-[#ff6b57]/15 text-[#ff9d8f]"
                        : "border-white/5 bg-white/[0.02] text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-white"
                    }`}
                  >
                    <span className="text-xs font-medium">Separate pages</span>
                    <span className="mt-0.5 text-[10px] text-zinc-500">
                      One code per page, same layout
                    </span>
                  </button>
                </div>
              </section>

              <section className="rounded-xl border border-white/5 bg-white/[0.02] p-3.5">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                    Variable data
                  </h3>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={delimiterMode}
                      onChange={(event) =>
                        setDelimiterMode(event.target.value as DelimiterMode)
                      }
                      aria-label="Delimiter"
                      className="h-7 rounded-lg border border-white/5 bg-[#0e1014] px-2 text-[10px] text-zinc-300 outline-none focus:border-[#ff6b57]/60"
                    >
                      <option value="auto">Auto delimiter</option>
                      <option value=",">Comma</option>
                      <option value={"\t"}>Tab</option>
                      <option value=";">Semicolon</option>
                    </select>
                    <input
                      ref={fileRef}
                      type="file"
                      accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
                      aria-label="Choose CSV or TSV file"
                      className="sr-only"
                      onChange={(event) => void handleFile(event)}
                    />
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      aria-label="Load data file"
                      className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 text-[10px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
                    >
                      <Upload className="size-3" strokeWidth={1.75} />
                      Load file
                    </button>
                  </div>
                </div>

                <textarea
                  value={dataText}
                  onChange={(event) => {
                    setDataText(event.target.value);
                    setHeaderMode("auto");
                    setPage(1);
                  }}
                  rows={6}
                  spellCheck={false}
                  aria-label="Bulk data"
                  placeholder={
                    "SKU,Name,URL\n1001,Widget,https://example.com/1001\n1002,Gadget,https://example.com/1002"
                  }
                  className="w-full resize-y rounded-lg border border-white/5 bg-[#0e1014] px-2.5 py-2 font-mono text-[11px] leading-relaxed text-zinc-100 outline-none transition-colors placeholder:text-zinc-600 focus:border-[#ff6b57]/60"
                />

                {fileError && (
                  <p role="alert" className="mt-1.5 text-[10px] text-red-300">
                    {fileError}
                  </p>
                )}

                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <label className="flex items-center gap-2 text-[11px] text-zinc-400">
                    <input
                      type="checkbox"
                      checked={hasHeader}
                      onChange={(event) =>
                        setHeaderMode(event.target.checked ? "yes" : "no")
                      }
                      aria-label="First row has headers"
                      className="size-3.5 accent-[#ff6b57]"
                    />
                    First row has headers
                  </label>
                  <span className="text-[10px] text-zinc-500">
                    {parsedRows.length === 0
                      ? "No data yet"
                      : `${dataRowCount} ${dataRowCount === 1 ? "row" : "rows"}${
                          tooManyRows ? ` · max ${MAX_BULK_ROWS}` : ""
                        }`}
                  </span>
                </div>

                {dataError && (
                  <p role="alert" className="mt-2 text-[10px] text-red-300">
                    {dataError}
                  </p>
                )}

                <div className="mt-3">
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-zinc-400">
                      Content template
                    </span>
                    <input
                      ref={templateRef}
                      value={template}
                      onChange={(event) => setTemplate(event.target.value)}
                      spellCheck={false}
                      aria-label="Content template"
                      placeholder="{{1}}"
                      className="h-8 w-full rounded-lg border border-white/5 bg-[#0e1014] px-2.5 font-mono text-[11px] text-zinc-100 outline-none transition-colors placeholder:text-zinc-600 focus:border-[#ff6b57]/60"
                    />
                  </label>
                  <p className="mt-1 text-[10px] leading-relaxed text-zinc-500">
                    Insert a column field or type <code>{"{{1}}"}</code> for the
                    first column. One code is generated per data row.
                  </p>

                  {fields.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {fields.slice(0, 12).map((field, index) => (
                        <button
                          key={`${field}-${index}`}
                          type="button"
                          onClick={() => insertField(field)}
                          aria-label={`Insert field ${field}`}
                          className="rounded-md border border-white/10 bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300 transition-colors hover:border-[#ff6b57]/40 hover:bg-[#ff6b57]/10 hover:text-[#ff9d8f]"
                        >
                          {`{{${field}}}`}
                        </button>
                      ))}
                      {fields.length > 12 && (
                        <span className="px-1 text-[10px] text-zinc-500">
                          +{fields.length - 12} more
                        </span>
                      )}
                    </div>
                  )}

                  {unknownFields.length > 0 && dataRowCount > 0 && (
                    <p role="alert" className="mt-1.5 text-[10px] text-red-300">
                      Unknown {unknownFields.length === 1 ? "field" : "fields"}:{" "}
                      {unknownFields
                        .map((field) => `{{${field}}}`)
                        .join(", ")}
                    </p>
                  )}
                </div>

                {invalidItems.length > 0 && dataRowCount > 0 && (
                  <div className="mt-2.5 space-y-1.5 rounded-lg border border-amber-400/15 bg-amber-400/5 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-[10px] font-medium text-amber-300">
                        <AlertTriangle className="size-3" strokeWidth={1.75} />
                        {invalidItems.length}{" "}
                        {invalidItems.length === 1 ? "row needs" : "rows need"}{" "}
                        attention
                      </span>
                      <label className="flex items-center gap-1.5 text-[10px] text-zinc-400">
                        <input
                          type="checkbox"
                          checked={skipInvalid}
                          onChange={(event) =>
                            setSkipInvalid(event.target.checked)
                          }
                          aria-label="Skip invalid rows"
                          className="size-3 accent-[#ff6b57]"
                        />
                        Skip invalid
                      </label>
                    </div>
                    {uniqueErrors.length > 0 && (
                      <ul className="space-y-0.5 text-[10px] leading-relaxed text-amber-200/80">
                        {uniqueErrors.map((item) => (
                          <li key={item.rowNumber}>
                            Row {item.rowNumber}: {item.error}
                          </li>
                        ))}
                        {invalidItems.length > uniqueErrors.length && (
                          <li className="text-zinc-500">
                            +{invalidItems.length - uniqueErrors.length} more{" "}
                            {invalidItems.length - uniqueErrors.length === 1
                              ? "issue"
                              : "issues"}
                          </li>
                        )}
                      </ul>
                    )}
                  </div>
                )}
              </section>

              {placement === "grid" && (
              <section className="rounded-xl border border-white/5 bg-white/[0.02] p-3.5">
                <h3 className="mb-2.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                  {kind === "qr" ? "QR code settings" : "Barcode settings"}
                </h3>

                {kind === "qr" ? (
                  <div className="space-y-3">
                    <label className="flex items-center justify-between gap-3">
                      <span className="text-[11px] text-zinc-400">
                        Error correction
                      </span>
                      <select
                        value={qrErrorCorrection}
                        onChange={(event) =>
                          setQrErrorCorrection(
                            event.target.value as QrErrorCorrection,
                          )
                        }
                        aria-label="Bulk error correction"
                        className={SELECT_CLASS}
                      >
                        {QR_ERROR_CORRECTION_OPTIONS.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div>
                      <span className="mb-1 block text-[11px] text-zinc-400">
                        Modules
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {QR_MODULE_SHAPES.map((option) => {
                          const active = qrModuleShape === option.id;
                          return (
                            <button
                              key={option.id}
                              type="button"
                              onClick={() => setQrModuleShape(option.id)}
                              aria-label={`Bulk module ${option.label}`}
                              aria-pressed={active}
                              className={`h-8 rounded-lg border text-[10px] font-medium transition-colors ${
                                active
                                  ? "border-[#ff6b57] bg-[#ff6b57] text-white"
                                  : "border-white/5 bg-white/[0.02] text-zinc-400 hover:border-white/10 hover:bg-white/[0.07] hover:text-white"
                              }`}
                            >
                              {option.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <NumberField
                        label="W"
                        ariaLabel="QR width"
                        value={qrWidth}
                        min={64}
                        max={4000}
                        onChange={setQrWidth}
                      />
                      <NumberField
                        label="H"
                        ariaLabel="QR height"
                        value={qrHeight}
                        min={64}
                        max={4000}
                        onChange={setQrHeight}
                      />
                      <NumberField
                        label="Quiet"
                        ariaLabel="QR quiet zone"
                        value={qrQuietZone}
                        min={0}
                        max={64}
                        onChange={(value) =>
                          setQrQuietZone(Math.round(value))
                        }
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <label className="flex items-center justify-between gap-3">
                      <span className="text-[11px] text-zinc-400">Format</span>
                      <select
                        value={barFormat}
                        onChange={(event) =>
                          setBarFormat(event.target.value as BarcodeFormat)
                        }
                        aria-label="Bulk barcode format"
                        className={SELECT_CLASS}
                      >
                        {BARCODE_FORMATS.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p className="text-[10px] leading-relaxed text-zinc-500">
                      {barcodeOption.description}
                    </p>

                    <div className="grid grid-cols-3 gap-2">
                      <NumberField
                        label="W"
                        ariaLabel="Barcode width"
                        value={barWidth}
                        min={80}
                        max={4000}
                        onChange={setBarWidth}
                      />
                      <NumberField
                        label="H"
                        ariaLabel="Barcode height"
                        value={barHeight}
                        min={48}
                        max={4000}
                        onChange={setBarHeight}
                      />
                      <NumberField
                        label="Quiet"
                        ariaLabel="Barcode quiet zone"
                        value={barQuietZone}
                        min={0}
                        max={64}
                        onChange={(value) =>
                          setBarQuietZone(Math.round(value))
                        }
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-[11px] text-zinc-400">
                        <input
                          type="checkbox"
                          checked={barShowText}
                          onChange={(event) =>
                            setBarShowText(event.target.checked)
                          }
                          aria-label="Bulk show readable text"
                          className="size-3.5 accent-[#ff6b57]"
                        />
                        Show readable text
                      </label>
                      {barShowText && (
                        <div className="w-28">
                          <NumberField
                            label="Size"
                            ariaLabel="Bulk caption size"
                            value={barFontSize}
                            min={6}
                            max={96}
                            onChange={setBarFontSize}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="mt-3 space-y-2 border-t border-white/5 pt-3">
                  <ColorField
                    label={kind === "qr" ? "Module color" : "Bar color"}
                    ariaLabel={kind === "qr" ? "Bulk module color" : "Bulk bar color"}
                    value={fill}
                    onChange={setFill}
                  />
                  <ColorField
                    label="Background"
                    ariaLabel="Bulk background color"
                    value={background}
                    onChange={setBackground}
                  />
                </div>
              </section>
              )}

              <section className="rounded-xl border border-white/5 bg-white/[0.02] p-3.5">
                <h3 className="mb-2.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                  Placement &amp; layout
                </h3>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPlacement("template")}
                    aria-pressed={placement === "template"}
                    className={`flex h-9 items-center justify-center gap-2 rounded-lg border text-xs font-medium transition-colors ${
                      placement === "template"
                        ? "border-[#ff6b57] bg-[#ff6b57]/15 text-[#ff9d8f]"
                        : "border-white/5 bg-white/[0.02] text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-white"
                    }`}
                  >
                    Template page
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlacement("grid")}
                    aria-pressed={placement === "grid"}
                    className={`flex h-9 items-center justify-center gap-2 rounded-lg border text-xs font-medium transition-colors ${
                      placement === "grid"
                        ? "border-[#ff6b57] bg-[#ff6b57]/15 text-[#ff9d8f]"
                        : "border-white/5 bg-white/[0.02] text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-white"
                    }`}
                  >
                    Sheet grid
                  </button>
                </div>

                <p className="mt-2 text-[10px] leading-relaxed text-zinc-500">
                  {placement === "template"
                    ? pageMode === "auto"
                      ? "Keeps the current page's other layers and code style, fills this page with a grid, and continues remaining rows on new pages cloned from this page."
                      : "Clones the current page for every data row, keeping its measurements, all layers and the placed code's exact position, size and style."
                    : pageMode === "auto"
                      ? "Centers a grid of codes on each page and continues remaining codes on new pages. Margins and gaps are measured in pixels at 96 DPI."
                      : "Places one code per page, centered with the page margin at the configured code size and style (96 DPI pixels)."}
                </p>

                {placement === "template" && (
                  <div className="mt-3 space-y-2">
                    {templateShape ? (
                      <>
                        <div className="rounded-lg border border-emerald-400/15 bg-emerald-400/5 p-2.5 text-[10px] leading-relaxed text-emerald-200/90">
                          <p className="font-medium text-emerald-200">
                            Using {templateShapes.length} placed{" "}
                            {kind === "qr" ? "QR code" : "barcode"}
                            {templateShapes.length === 1 ? "" : "s"} on this
                            page
                          </p>
                          <p className="mt-1 text-emerald-200/70">
                            {templateShape.name} · x {Math.round(templateShape.x)},
                            y {Math.round(templateShape.y)} ·{" "}
                            {Math.round(templateShape.width)} ×{" "}
                            {Math.round(templateShape.height)} px
                            {templateBarcode
                              ? ` · ${barcodeFormatOption(templateBarcode.format).label}`
                              : templateQr
                                ? ` · EC ${templateQr.errorCorrection}`
                                : ""}
                          </p>
                          <p className="mt-1 text-emerald-200/70">
                            Current page: {artboard.width} × {artboard.height}{" "}
                            px.{" "}
                            {pageMode === "auto"
                              ? "Rows fill a grid on this page using the placed code's size and style; extra rows continue on new pages cloned from this page."
                              : "One page per data row, inserted after this page."}
                          </p>
                        </div>
                        {pageSlotsError && (
                          <p
                            role="alert"
                            className="text-[10px] leading-relaxed text-red-300"
                          >
                            {pageSlotsError}
                          </p>
                        )}
                      </>
                    ) : (
                      <p
                        role="alert"
                        className="rounded-lg border border-amber-400/15 bg-amber-400/5 p-2.5 text-[10px] leading-relaxed text-amber-200/85"
                      >
                        Place a {kind === "qr" ? "QR code" : "barcode"} on the
                        current page first, or switch to Sheet grid. The
                        manually placed code supplies the template layout.
                      </p>
                    )}
                  </div>
                )}

                {(placement === "grid" || pageMode === "auto") && (
                  <>
                    <p className="mt-2.5 text-[10px] text-zinc-500">
                      Page: {artboard.width} × {artboard.height} px.
                    </p>

                    {pageMode === "auto" ? (
                      <>
                        {placement === "template" && templateShape && (
                          <p className="mt-1.5 text-[10px] leading-relaxed text-zinc-500">
                            Arrangement grid uses the template code&apos;s size
                            and style. Adjust margins, gaps or rows/columns to
                            change how many codes fit on each page.
                          </p>
                        )}
                        <div className="mt-2 grid grid-cols-3 gap-2">
                          <NumberField
                            label="Margin"
                            ariaLabel="Page margin"
                            value={margin}
                            min={0}
                            max={Math.floor(Math.min(artboard.width, artboard.height) / 2)}
                            onChange={setMargin}
                          />
                          <NumberField
                            label="Gap X"
                            ariaLabel="Horizontal gap"
                            value={gapX}
                            min={0}
                            max={4000}
                            onChange={setGapX}
                          />
                          <NumberField
                            label="Gap Y"
                            ariaLabel="Vertical gap"
                            value={gapY}
                            min={0}
                            max={4000}
                            onChange={setGapY}
                          />
                        </div>

                        <label className="mt-2.5 flex items-center gap-2 text-[11px] text-zinc-400">
                          <input
                            type="checkbox"
                            checked={autoGrid}
                            onChange={(event) =>
                              toggleAutoGrid(event.target.checked)
                            }
                            aria-label="Auto-fit grid"
                            className="size-3.5 accent-[#ff6b57]"
                          />
                          Auto-fit columns &amp; rows
                        </label>

                        {!autoGrid && (
                          <div className="mt-2.5 grid grid-cols-2 gap-2">
                            <NumberField
                              label="Columns"
                              ariaLabel="Grid columns"
                              value={columns}
                              min={1}
                              max={50}
                              onChange={(value) => setColumns(Math.round(value))}
                            />
                            <NumberField
                              label="Rows"
                              ariaLabel="Grid rows"
                              value={rows}
                              min={1}
                              max={50}
                              onChange={(value) => setRows(Math.round(value))}
                            />
                          </div>
                        )}

                        {modeLayout && (
                          <p className="mt-2.5 text-[10px] text-zinc-500">
                            {modeLayout.columns} × {modeLayout.rows} grid ·{" "}
                            {modeLayout.perPage}{" "}
                            {modeLayout.perPage === 1
                              ? "code per page"
                              : "codes per page"}
                            {!modeLayout.error && selectedItems.length > 0
                              ? ` · ${selectedItems.length} ${
                                  selectedItems.length === 1 ? "row" : "rows"
                                } across ${Math.ceil(
                                  selectedItems.length / modeLayout.perPage,
                                )} ${
                                  Math.ceil(
                                    selectedItems.length / modeLayout.perPage,
                                  ) === 1
                                    ? "page"
                                    : "pages"
                                }`
                              : ""}
                          </p>
                        )}
                      </>
                    ) : (
                      <div className="mt-2 max-w-[200px]">
                        <NumberField
                          label="Margin"
                          ariaLabel="Page margin"
                          value={margin}
                          min={0}
                          max={Math.floor(Math.min(artboard.width, artboard.height) / 2)}
                          onChange={setMargin}
                        />
                        <p className="mt-2.5 text-[10px] text-zinc-500">
                          One code per page · {selectedItems.length}{" "}
                          {selectedItems.length === 1 ? "page" : "pages"}
                        </p>
                      </div>
                    )}

                    {layoutError && (
                      <p role="alert" className="mt-1.5 text-[10px] text-red-300">
                        {layoutError}
                      </p>
                    )}

                    {pageMode === "separate" && pageSlotsError && (
                      <p role="alert" className="mt-1.5 text-[10px] text-red-300">
                        {pageSlotsError}
                      </p>
                    )}
                  </>
                )}
              </section>
            </div>

            <div className="min-w-0 space-y-4">
              <section className="rounded-xl border border-white/5 bg-white/[0.02] p-3.5">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                    Print preview
                  </h3>
                  {pageCount > 0 && (
                    <div className="flex items-center gap-1.5 text-[10px] text-zinc-500">
                      <button
                        type="button"
                        onClick={() => setPage(Math.max(1, safePage - 1))}
                        disabled={safePage <= 1}
                        aria-label="Previous page"
                        className="grid size-6 place-items-center rounded-md border border-white/5 text-zinc-400 transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-30"
                      >
                        <ChevronLeft className="size-3" strokeWidth={2} />
                      </button>
                      <span className="tabular-nums">
                        Page {safePage} / {pageCount}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPage(Math.min(pageCount, safePage + 1))
                        }
                        disabled={safePage >= pageCount}
                        aria-label="Next page"
                        className="grid size-6 place-items-center rounded-md border border-white/5 text-zinc-400 transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-30"
                      >
                        <ChevronRight className="size-3" strokeWidth={2} />
                      </button>
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-white/10 bg-[#0b0d11] p-2">
                  <div
                    className="relative w-full overflow-hidden rounded-[3px] shadow-[0_8px_24px_-10px_rgba(0,0,0,0.9)]"
                    style={{
                      aspectRatio: `${artboard.width} / ${artboard.height}`,
                      backgroundColor: artboard.background,
                    }}
                  >
                    {placement === "template" ? (
                      templatePreviewSvg ? (
                        <div
                          className="absolute inset-0 [&_svg]:block [&_svg]:h-full [&_svg]:w-full"
                          dangerouslySetInnerHTML={{
                            __html: templatePreviewSvg,
                          }}
                        />
                      ) : (
                        <div
                          className={`absolute inset-0 flex items-center justify-center p-4 text-center text-[10px] ${
                            dataError ? "text-red-500" : "text-zinc-400"
                          }`}
                        >
                          {dataError
                            ? dataError
                            : templateMissing
                              ? `Place a ${
                                  kind === "qr" ? "QR code" : "barcode"
                                } on the current page to preview the template.`
                              : layoutError
                                ? layoutError
                                : items.length === 0
                                  ? "Paste or load data to preview the template pages."
                                  : "No valid rows to preview yet."}
                        </div>
                      )
                    ) : (
                      <>
                        {pageItems.map((item, index) => {
                          const column =
                            index % gridPreviewLayout.columns;
                          const row = Math.floor(
                            index / gridPreviewLayout.columns,
                          );
                          const x =
                            gridPreviewLayout.startX +
                            column * gridPreviewLayout.stepX;
                          const y =
                            gridPreviewLayout.startY +
                            row * gridPreviewLayout.stepY;
                          return (
                            <PreviewCell
                              key={`${item.rowNumber}-${index}`}
                              item={item}
                              kind={kind}
                              style={style}
                              artboard={artboard}
                              x={x}
                              y={y}
                            />
                          );
                        })}

                        {items.length === 0 && !dataError && (
                          <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-[10px] text-zinc-400">
                            Paste or load data to preview your print sheets.
                          </div>
                        )}

                        {dataError && (
                          <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-[10px] text-red-500">
                            {dataError}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <p className="mt-2.5 text-[10px] leading-relaxed text-zinc-500">
                  {selectedItems.length === 0
                    ? "No valid codes to place yet."
                    : `${validItems.length} valid${
                        invalidItems.length > 0
                          ? ` · ${invalidItems.length} invalid${
                              skipInvalid ? " (skipped)" : ""
                            }`
                          : ""
                      } · ${pageCount} ${
                        pageCount === 1 ? "page" : "pages"
                      }`}
                </p>
              </section>

              <section className="rounded-xl border border-white/5 bg-white/[0.02] p-3.5">
                <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                  Output
                </h3>
                <ul className="space-y-1.5 text-[11px] leading-relaxed text-zinc-400">
                  {placement === "template" ? (
                    pageMode === "auto" ? (
                      <>
                        <li>
                          <span className="text-zinc-200">
                            {pageCount > 1
                              ? `Generate ${pageCount} pages`
                              : "Generate on this page"}
                          </span>{" "}
                          replaces the visible code layers with every row laid
                          out in a grid, filling this page and continuing
                          remaining rows on cloned pages while keeping the
                          page&apos;s other layers, artboard and placed code
                          style in one undo step.
                        </li>
                        <li>
                          <span className="text-zinc-200">Download PDF</span>{" "}
                          exports {pageCount > 1 ? `${pageCount} pages` : "one page"}{" "}
                          with all codes using the template style and
                          measurements.
                        </li>
                      </>
                    ) : (
                      <>
                        <li>
                          <span className="text-zinc-200">Generate pages</span>{" "}
                          updates the current page with the first row and inserts
                          one continuation page per remaining row, cloning every
                          layer, the page size and the placed code&apos;s exact
                          position, size and style in one undo step.
                        </li>
                        <li>
                          <span className="text-zinc-200">Download PDF</span>{" "}
                          exports one page per row using the same template layout.
                        </li>
                      </>
                    )
                  ) : pageMode === "auto" ? (
                    <>
                      <li>
                        <span className="text-zinc-200">
                          {pageCount > 1
                            ? `Generate ${pageCount} pages`
                            : "Insert on canvas"}
                        </span>{" "}
                        {pageCount > 1
                          ? "fills each page with a grid of editable vector layers, continuing remaining codes on new pages, in one undo step."
                          : "adds all codes to the current page as grouped, editable vector layers with one undo step."}
                      </li>
                      <li>
                        <span className="text-zinc-200">Download PDF</span>{" "}
                        exports {pageCount > 1 ? `${pageCount} pages` : "one page"}{" "}
                        with all codes as true vector paths at the current page
                        size.
                      </li>
                    </>
                  ) : (
                    <>
                      <li>
                        <span className="text-zinc-200">Generate pages</span>{" "}
                        updates the current page with the first code and inserts
                        one continuation page per remaining row, one code per
                        page with identical measurements and style in one undo
                        step.
                      </li>
                      <li>
                        <span className="text-zinc-200">Download PDF</span>{" "}
                        exports one page per code as true vector paths at the
                        current page size.
                      </li>
                    </>
                  )}
                </ul>
              </section>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-col gap-3 border-t border-white/5 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[10px] leading-relaxed text-zinc-500">
            {pageSlotsError && !busy
              ? pageMode === "separate"
                ? `Page limit reached — PDF export still works, or reduce the rows to ${availableTemplatePages}.`
                : "Page limit reached — PDF export still works, or increase codes per page or reduce rows."
              : blocked && !busy
                ? "Fix the issues above to generate codes."
                : pageMode === "auto"
                  ? `${selectedItems.length} ${
                      selectedItems.length === 1 ? "label" : "labels"
                    } ready · ${pageCount} ${
                      pageCount === 1 ? "page" : "pages"
                    } of up to ${perPagePreview} · ${artboard.width} × ${
                      artboard.height
                    } px`
                  : `${selectedItems.length} ${
                      selectedItems.length === 1 ? "label" : "labels"
                    } ready · one page each · ${artboard.width} × ${
                      artboard.height
                    } px`}
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={close}
              className="inline-flex h-8 items-center rounded-lg border border-white/5 bg-white/[0.03] px-3 text-[11px] font-medium text-zinc-300 transition-colors hover:border-white/10 hover:bg-white/[0.07] hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={blocked}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-[11px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.08] hover:text-white disabled:pointer-events-none disabled:opacity-40"
            >
              {busy ? (
                <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} />
              ) : (
                <FileDown className="size-3.5" strokeWidth={1.75} />
              )}
              {busy
                ? "Preparing…"
                : `Download PDF${pageCount > 1 ? ` · ${pageCount} pages` : ""}`}
            </button>
            <button
              type="button"
              onClick={handleInsert}
              disabled={insertBlocked}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-b from-[#ff7d69] to-[#f25843] px-3 text-[11px] font-semibold text-white shadow-lg shadow-[#ff6b57]/20 transition-opacity hover:opacity-90 disabled:pointer-events-none disabled:opacity-40"
            >
              <Plus className="size-3.5" strokeWidth={2} />
              {placement === "template"
                ? pageMode === "auto"
                  ? pageCount > 1
                    ? `Generate ${pageCount} pages`
                    : "Generate on this page"
                  : `Generate ${pageCount} ${
                      pageCount === 1 ? "page" : "pages"
                    }`
                : pageMode === "separate"
                  ? `Generate ${pageCount} ${
                      pageCount === 1 ? "page" : "pages"
                    }`
                  : pageCount > 1
                    ? `Generate ${pageCount} pages`
                    : `Insert ${pageItems.length} on canvas`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PreviewCell({
  item,
  kind,
  style,
  artboard,
  x,
  y,
}: {
  item: BulkItem;
  kind: BulkCodeKind;
  style: BulkCodeStyle;
  artboard: Artboard;
  x: number;
  y: number;
}) {
  const left = (x / artboard.width) * 100;
  const top = (y / artboard.height) * 100;
  const width = (style.width / artboard.width) * 100;
  const height = (style.height / artboard.height) * 100;
  const invalid = Boolean(item.error);

  return (
    <div
      title={invalid ? `Row ${item.rowNumber}: ${item.error}` : item.text}
      className={`absolute flex flex-col overflow-hidden rounded-[2px] border ${
        invalid ? "border-red-500/70" : "border-black/10"
      }`}
      style={{
        left: `${left}%`,
        top: `${top}%`,
        width: `${width}%`,
        height: `${height}%`,
        backgroundColor: invalid ? "#fee2e2" : style.background,
      }}
    >
      {invalid ? (
        <div className="grid h-full w-full place-items-center p-0.5 text-center text-[5px] leading-tight text-red-700">
          Invalid
        </div>
      ) : kind === "barcode" ? (
        <>
          <div
            className="min-h-0 w-full flex-1"
            style={{
              backgroundImage: `repeating-linear-gradient(90deg, ${style.fill} 0 2px, transparent 2px 4px)`,
            }}
          />
          {style.showText && (
            <div
              className="truncate px-0.5 text-center text-[5px] font-semibold leading-tight"
              style={{ color: style.fill }}
            >
              {item.text}
            </div>
          )}
        </>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-0.5 p-0.5">
          <QrCode
            className="h-[55%] w-[55%] shrink-0"
            style={{ color: style.fill }}
            strokeWidth={1.5}
          />
          <div className="w-full truncate px-0.5 text-center text-[5px] leading-tight text-zinc-600">
            {item.text}
          </div>
        </div>
      )}
    </div>
  );
}

const SELECT_CLASS =
  "w-40 rounded-lg border border-white/5 bg-[#171a21] px-2 py-1.5 text-xs text-zinc-100 outline-none transition-colors focus:border-[#ff6b57]/60";

function NumberField({
  label,
  ariaLabel,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  ariaLabel: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const formatted = String(Math.round(value * 100) / 100);
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const parsed = Number.parseFloat(draft);
    if (Number.isFinite(parsed)) {
      onChange(Math.min(Math.max(parsed, min), max));
    }
    setDraft(null);
  };

  return (
    <label className="flex items-center gap-1.5 rounded-lg border border-white/5 bg-white/[0.03] px-2 py-1.5 transition-colors focus-within:border-[#ff6b57]/60">
      <span className="shrink-0 text-[10px] font-medium uppercase tracking-wide text-zinc-500">
        {label}
      </span>
      <input
        type="number"
        inputMode="decimal"
        value={draft ?? formatted}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={() => setDraft(formatted)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") setDraft(null);
        }}
        aria-label={ariaLabel}
        className="min-w-0 flex-1 bg-transparent text-right text-xs font-medium text-zinc-100 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
    </label>
  );
}

function normalizeHex(input: string): string | null {
  const trimmed = input.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(trimmed)) {
    const expanded = trimmed
      .split("")
      .map((char) => char + char)
      .join("");
    return `#${expanded.toLowerCase()}`;
  }
  if (/^[0-9a-f]{6}$/i.test(trimmed)) {
    return `#${trimmed.toLowerCase()}`;
  }
  return null;
}

function toHexColor(value: string): string {
  const normalized = normalizeHex(value);
  if (!normalized) return "#000000";
  if (normalized.length === 4) {
    return `#${normalized[1]}${normalized[1]}${normalized[2]}${normalized[2]}${normalized[3]}${normalized[3]}`;
  }
  return normalized;
}

function ColorField({
  label,
  ariaLabel,
  value,
  onChange,
}: {
  label: string;
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const hex = value.replace("#", "").toUpperCase();
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const normalized = normalizeHex(draft);
    if (normalized) onChange(normalized);
    setDraft(null);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-zinc-400">{label}</span>
        <div className="flex items-center gap-1.5">
          <div className="relative size-7 overflow-hidden rounded-md border border-white/10">
            <input
              type="color"
              value={toHexColor(value)}
              onChange={(event) => onChange(event.target.value)}
              aria-label={ariaLabel}
              className="absolute -inset-2 size-12 cursor-pointer border-0 bg-transparent p-0"
            />
          </div>
          <div className="flex h-7 items-center rounded-md border border-white/5 bg-white/[0.03] px-2 transition-colors focus-within:border-[#ff6b57]/60">
            <span className="text-[11px] text-zinc-500">#</span>
            <input
              value={draft ?? hex}
              onChange={(event) =>
                setDraft(
                  event.target.value
                    .toUpperCase()
                    .replace(/[^0-9A-F]/g, "")
                    .slice(0, 6),
                )
              }
              onFocus={() => setDraft(hex)}
              onBlur={commit}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") setDraft(null);
              }}
              maxLength={6}
              spellCheck={false}
              aria-label={`${ariaLabel} hex value`}
              className="w-14 bg-transparent text-[11px] font-medium uppercase tracking-wide text-zinc-200 outline-none"
            />
          </div>
        </div>
      </div>
      <ColorSwatches
        value={value}
        onChange={onChange}
        label={`Default ${label.toLowerCase()} colors`}
      />
    </div>
  );
}
