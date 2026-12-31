/**
 * Deterministic tests for PDF vector import.
 *
 * Builds small synthetic PDFs, opens them with the Node PDF.js legacy build and
 * runs the operator-list interpreter (`extractPdfPageVector`). Run with:
 * npx tsx tests/pdf-import.test.ts
 */

import assert from "node:assert/strict";

import { importDesignFile } from "../src/lib/documents/import";
import { sanitizeShape } from "../src/lib/documents/model";
import {
  extractPdfPageVector,
  type PdfMatrix,
  type PdfVectorPageResult,
} from "../src/lib/documents/pdf-vector";
import type { Artboard, PathShape, TextShape } from "../src/lib/editor/types";

/* -------------------------------------------------------------------------- */
/* Synthetic PDF builder                                                      */
/* -------------------------------------------------------------------------- */

type PdfPageSpec = {
  width: number;
  height: number;
  content: string | Uint8Array;
  resources?: string;
};

function toLatin1(value: string): Uint8Array {
  const bytes = new Uint8Array(value.length);
  for (let i = 0; i < value.length; i += 1) {
    bytes[i] = value.charCodeAt(i) & 0xff;
  }
  return bytes;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

function streamObject(dict: string, data: string | Uint8Array): Uint8Array {
  const bytes = typeof data === "string" ? toLatin1(data) : data;
  return concatBytes([
    toLatin1(`<< ${dict} /Length ${bytes.length} >>\nstream\n`),
    bytes,
    toLatin1("\nendstream"),
  ]);
}

function buildPdf(
  pages: PdfPageSpec[],
  prepare?: (
    addObject: (body: string | Uint8Array) => number,
    fontId: number,
  ) => string,
): Uint8Array {
  const objects: (string | Uint8Array)[] = [];
  const addObject = (body: string | Uint8Array) => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObject("<< /Type /Catalog /Pages 2 0 R >>");
  const pagesId = addObject("");
  const fontId = addObject(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  );
  const sharedResources = prepare ? prepare(addObject, fontId) : "";

  const pageIds: number[] = [];
  const contentIds: number[] = [];
  for (const page of pages) {
    pageIds.push(addObject(""));
    contentIds.push(addObject(streamObject("", page.content)));
  }

  objects[pagesId - 1] =
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;

  pages.forEach((page, index) => {
    objects[pageIds[index] - 1] =
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${page.width} ${page.height}] ` +
      `/Resources << /Font << /F1 ${fontId} 0 R >> ${sharedResources} ${page.resources ?? ""} >> ` +
      `/Contents ${contentIds[index]} 0 R >>`;
  });

  const chunks: Uint8Array[] = [toLatin1("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n")];
  const offsets: number[] = [0];
  let cursor = chunks[0].length;
  objects.forEach((body, index) => {
    offsets.push(cursor);
    const prefix = toLatin1(`${index + 1} 0 obj\n`);
    const suffix = toLatin1("\nendobj\n");
    const bodyBytes = typeof body === "string" ? toLatin1(body) : body;
    chunks.push(prefix, bodyBytes, suffix);
    cursor += prefix.length + bodyBytes.length + suffix.length;
  });

  const xrefOffset = cursor;
  let trailer = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    trailer += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  trailer += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(toLatin1(trailer));
  return concatBytes(chunks);
}

/* -------------------------------------------------------------------------- */
/* Harness                                                                    */
/* -------------------------------------------------------------------------- */

type PdfjsModule = {
  getDocument: (options: Record<string, unknown>) => {
    promise: Promise<{
      numPages: number;
      getPage: (pageNumber: number) => Promise<{
        getViewport: (options: { scale: number }) => {
          width: number;
          height: number;
          transform: number[];
        };
        getOperatorList: () => Promise<{
          fnArray: number[];
          argsArray: unknown[];
        }>;
        cleanup: () => void;
        commonObjs: unknown;
        objs: unknown;
      }>;
    }>;
    destroy: () => Promise<void>;
  };
  OPS: Record<string, number>;
};

async function loadPdfjs(): Promise<PdfjsModule> {
  const moduleUrl = new URL(
    "../node_modules/pdfjs-dist/legacy/build/pdf.mjs",
    import.meta.url,
  ).href;
  return (await import(moduleUrl)) as unknown as PdfjsModule;
}

function multiply(a: PdfMatrix, b: PdfMatrix): PdfMatrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

async function extractPdfPages(
  bytes: Uint8Array,
  pageNumbers: number[],
): Promise<{ result: PdfVectorPageResult; artboard: Artboard }[]> {
  const pdfjs = await loadPdfjs();
  const loadingTask = pdfjs.getDocument({
    data: bytes,
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
    verbosity: 0,
    standardFontDataUrl: new URL(
      "../node_modules/pdfjs-dist/standard_fonts/",
      import.meta.url,
    ).href,
  });
  const pdf = await loadingTask.promise;
  const results: { result: PdfVectorPageResult; artboard: Artboard }[] = [];
  try {
    for (const pageNumber of pageNumbers) {
      const page = await pdf.getPage(pageNumber);
      try {
        const viewport = page.getViewport({ scale: 1 });
        const artboard: Artboard = {
          width: Math.max(1, Math.round(viewport.width * (96 / 72))),
          height: Math.max(1, Math.round(viewport.height * (96 / 72))),
          background: "#ffffff",
        };
        const baseMatrix = multiply(
          [
            artboard.width / viewport.width,
            0,
            0,
            artboard.height / viewport.height,
            0,
            0,
          ],
          viewport.transform as PdfMatrix,
        );
        const result = await extractPdfPageVector(page as never, {
          ops: pdfjs.OPS,
          baseMatrix,
          artboard,
        });
        results.push({ result, artboard });
      } finally {
        page.cleanup();
      }
    }
  } finally {
    await loadingTask.destroy();
  }
  return results;
}

async function extractPdf(
  bytes: Uint8Array,
  pageNumber = 1,
): Promise<{ result: PdfVectorPageResult; artboard: Artboard }> {
  const [first] = await extractPdfPages(bytes, [pageNumber]);
  return first;
}

const approx = (actual: number, expected: number, tolerance = 0.05) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `expected ${actual} ≈ ${expected}`,
  );
};

function assertShapeValid(shape: Parameters<typeof sanitizeShape>[0]) {
  const sanitized = sanitizeShape(shape);
  assert.ok(sanitized, "generated shape must survive model sanitization");
}

const cases: { name: string; run: () => Promise<void> }[] = [];
const test = (name: string, run: () => Promise<void>) =>
  cases.push({ name, run });

/* -------------------------------------------------------------------------- */
/* Cases                                                                      */
/* -------------------------------------------------------------------------- */

test("fills rectangles with normalized colours and maps 96 DPI coordinates", async () => {
  const pdf = buildPdf([
    {
      width: 72,
      height: 72,
      content: "1 0 0 rg 9 9 27 18 re f\n0.2 0.4 0.6 rg 0 0 9 9 re f",
    },
  ]);
  const { result } = await extractPdf(pdf);
  assert.equal(result.warnings.length, 0);
  assert.equal(result.needsRasterFallback, false);
  assert.equal(result.shapes.length, 2);

  const first = result.shapes[0] as PathShape;
  assert.equal(first.type, "path");
  assert.equal(first.fill, "#ff0000");
  assert.equal(first.stroke, "transparent");
  assert.equal(first.closed, true);
  assert.equal(first.nodes.length, 4);
  // PDF (9, 9) on a 72pt page maps to artboard (12, 84) at 96 DPI.
  assert.equal(first.nodes[0].x, 12);
  assert.equal(first.nodes[0].y, 84);
  assert.equal(first.nodes[1].x, 48);
  assert.equal(first.nodes[1].y, 84);
  assert.equal(first.nodes[2].x, 48);
  assert.equal(first.nodes[2].y, 60);
  assert.equal(first.nodes[3].x, 12);
  assert.equal(first.nodes[3].y, 60);

  const second = result.shapes[1] as PathShape;
  assert.equal(second.fill, "#336699");
  assertShapeValid(first);
  assertShapeValid(second);
});

test("extracts strokes, curves and fill+stroke as separate layers", async () => {
  const pdf = buildPdf([
    {
      width: 72,
      height: 72,
      content: [
        "q",
        "0 1 0 RG",
        "3 w",
        "18 18 m 27 54 54 54 54 18 c S",
        "Q",
        "q",
        "1 0 0 rg 0 0 1 RG 2 w 9 9 18 18 re B",
        "Q",
      ].join("\n"),
    },
  ]);
  const { result } = await extractPdf(pdf);
  assert.equal(result.warnings.length, 0);
  assert.equal(result.shapes.length, 3);

  const curve = result.shapes[0] as PathShape;
  assert.equal(curve.type, "path");
  assert.equal(curve.closed, false);
  assert.equal(curve.fill, "transparent");
  assert.equal(curve.stroke, "#00ff00");
  approx(curve.strokeWidth, 3 * (96 / 72));
  assert.equal(curve.nodes.length, 2);
  approx(curve.nodes[0].x, 18 * (96 / 72));
  approx(curve.nodes[0].y, 96 - 18 * (96 / 72));
  // Control points are transformed into artboard space.
  approx(curve.nodes[0].outX ?? 0, 27 * (96 / 72));
  approx(curve.nodes[0].outY ?? 0, 96 - 54 * (96 / 72));
  approx(curve.nodes[1].inX ?? 0, 54 * (96 / 72));
  assertShapeValid(curve);

  const rectFill = result.shapes[1] as PathShape;
  assert.equal(rectFill.fill, "#ff0000");
  assert.equal(rectFill.stroke, "transparent");
  assert.equal(rectFill.closed, true);
  const rectStroke = result.shapes[2] as PathShape;
  assert.equal(rectStroke.fill, "transparent");
  assert.equal(rectStroke.stroke, "#0000ff");
  assert.equal(rectStroke.closed, true);
  approx(rectStroke.strokeWidth, 2 * (96 / 72));
  assertShapeValid(rectStroke);
});

test("follows transforms and jumps into form XObjects", async () => {
  const formContent = "0 0 1 rg 0 0 10 10 re f";
  const pdf = buildPdf(
    [
      {
        width: 72,
        height: 72,
        content: [
          "q 1 0 0 1 30 20 cm /Fm1 Do Q",
          "q 2 0 0 2 0 0 cm 0 0 5 5 re f Q",
        ].join("\n"),
        resources: "",
      },
    ],
    (addObject, fontId) => {
      const formId = addObject(
        streamObject(
          `/Type /XObject /Subtype /Form /BBox [0 0 20 20] /Resources << /Font << /F1 ${fontId} 0 R >> >>`,
          formContent,
        ),
      );
      return `/XObject << /Fm1 ${formId} 0 R >>`;
    },
  );
  const { result } = await extractPdf(pdf);
  assert.equal(result.warnings.length, 0);
  assert.equal(result.needsRasterFallback, false);
  assert.equal(result.shapes.length, 2);

  const formRect = result.shapes[0] as PathShape;
  assert.equal(formRect.fill, "#0000ff");
  const xs = formRect.nodes.map((node) => node.x);
  const ys = formRect.nodes.map((node) => node.y);
  approx(Math.min(...xs), 30 * (96 / 72));
  approx(Math.max(...xs), 40 * (96 / 72));
  approx(Math.min(...ys), 96 - 30 * (96 / 72));
  approx(Math.max(...ys), 96 - 20 * (96 / 72));

  const scaled = result.shapes[1] as PathShape;
  const scaledXs = scaled.nodes.map((node) => node.x);
  approx(Math.max(...scaledXs), 10 * (96 / 72));
});

test("tracks clipping regions and warns when a shape is approximated", async () => {
  const pdf = buildPdf([
    {
      width: 72,
      height: 72,
      content: [
        "q",
        "0 0 20 20 re W n",
        "0 1 0 rg 0 0 40 40 re f",
        "Q",
        "1 0 0 rg 50 50 10 10 re f",
      ].join("\n"),
    },
  ]);
  const { result } = await extractPdf(pdf);
  assert.equal(result.shapes.length, 2);
  const green = result.shapes[0] as PathShape;
  assert.equal(green.fill, "#00ff00");
  const red = result.shapes[1] as PathShape;
  assert.equal(red.fill, "#ff0000");
  assert.ok(
    result.warnings.some((warning) => /clipping/i.test(warning)),
    "expected a clipping approximation warning",
  );
});

test("maps text runs to editable artistic text layers", async () => {
  const pdf = buildPdf([
    {
      width: 72,
      height: 72,
      content: [
        "BT",
        "/F1 18 Tf",
        "0 0 0.5 rg",
        "10 50 Td",
        "(Hello) Tj",
        "ET",
        "BT /F1 12 Tf 10 20 Td (World) Tj ET",
      ].join("\n"),
    },
  ]);
  const { result } = await extractPdf(pdf);
  assert.equal(result.warnings.length, 0);
  assert.equal(result.shapes.length, 2);

  const heading = result.shapes[0] as TextShape;
  assert.equal(heading.type, "text");
  assert.equal(heading.text, "Hello");
  assert.equal(heading.mode, "artistic");
  approx(heading.fontSize, 18 * (96 / 72));
  approx(heading.x, 10 * (96 / 72));
  // Baseline at PDF y=50 maps to 96 - 50*4/3 = 29.333; the layer top sits above it.
  approx(heading.y, 29.333 - 0.925 * 24, 0.05);
  assert.equal(heading.fill, "#000080");
  assert.equal(heading.fontWeight, 400);
  assert.ok(heading.width >= 24);
  assertShapeValid(heading);

  const body = result.shapes[1] as TextShape;
  assert.equal(body.text, "World");
  approx(body.fontSize, 12 * (96 / 72));
  assert.ok(body.y > heading.y);
});

test("combines multi-loop fills into a path with holes", async () => {
  const pdf = buildPdf([
    {
      width: 72,
      height: 72,
      content: "1 0 0 rg 0 0 40 40 re 10 10 20 20 re f*",
    },
  ]);
  const { result } = await extractPdf(pdf);
  assert.equal(result.shapes.length, 1);
  const donut = result.shapes[0] as PathShape;
  assert.equal(donut.type, "path");
  assert.equal(donut.closed, true);
  assert.equal(donut.nodes.length, 4);
  assert.equal(donut.holes?.length, 1);
  assert.equal(donut.holes?.[0].length, 4);
  assertShapeValid(donut);
});

test("warns when horizontally scaled text is normalized", async () => {
  const pdf = buildPdf([
    {
      width: 72,
      height: 72,
      content: "BT /F1 12 Tf 50 Tz 10 40 Td (Wide) Tj ET",
    },
  ]);
  const { result } = await extractPdf(pdf);
  assert.equal(result.shapes.length, 1);
  assert.ok(
    result.warnings.some((warning) => /scaled PDF text/i.test(warning)),
  );
});

test("merges adjacent same-baseline text fragments", async () => {
  const pdf = buildPdf([
    {
      width: 72,
      height: 72,
      content: "BT /F1 12 Tf 10 40 Td (Open) Tj 34 0 Td (Source) Tj ET",
    },
  ]);
  const { result } = await extractPdf(pdf);
  assert.equal(result.shapes.length, 1);
  const text = result.shapes[0] as TextShape;
  assert.equal(text.text, "Open Source");
});

test("converts embedded raster images to positioned PNG image layers", async () => {
  const imageData = Uint8Array.from([
    255, 0, 0, 0, 255, 0,
    0, 0, 255, 255, 255, 255,
  ]);
  const pdf = buildPdf(
    [
      {
        width: 72,
        height: 72,
        content: "q 18 0 0 18 9 9 cm /Im1 Do Q",
      },
    ],
    (addObject) => {
      const imageId = addObject(
        streamObject(
          "/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8",
          imageData,
        ),
      );
      return `/XObject << /Im1 ${imageId} 0 R >>`;
    },
  );

  const { createCanvas } = await import("@napi-rs/canvas");
  const scope = globalThis as { document?: unknown };
  const previousDocument = scope.document;
  scope.document = {
    createElement: (tag: string) =>
      tag === "canvas" ? createCanvas(1, 1) : null,
  };
  try {
    const { result } = await extractPdf(pdf);
    assert.equal(result.warnings.length, 0);
    assert.equal(result.needsRasterFallback, false);
    assert.equal(result.shapes.length, 1);
    const image = result.shapes[0];
    assert.equal(image.type, "image");
    if (image.type !== "image") return;
    approx(image.x, 12);
    approx(image.y, 60);
    approx(image.width, 24);
    approx(image.height, 24);
    assert.equal(image.naturalWidth, 2);
    assert.equal(image.naturalHeight, 2);
    assert.ok(image.src.startsWith("data:image/png;base64,"));
    assertShapeValid(image);
  } finally {
    if (previousDocument === undefined) delete scope.document;
    else scope.document = previousDocument;
  }
});

test("reports raster-only pages as needing a raster fallback", async () => {
  // 2x2 RGB image XObject.
  const imageData = Uint8Array.from([
    255, 0, 0, 0, 255, 0,
    0, 0, 255, 255, 255, 255,
  ]);
  const pdf = buildPdf(
    [
      {
        width: 72,
        height: 72,
        content: "q 20 0 0 20 10 10 cm /Im1 Do Q",
      },
    ],
    (addObject) => {
      const imageId = addObject(
        streamObject(
          "/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8",
          imageData,
        ),
      );
      return `/XObject << /Im1 ${imageId} 0 R >>`;
    },
  );
  const { result } = await extractPdf(pdf);
  assert.equal(result.shapes.length, 0);
  assert.equal(result.needsRasterFallback, true);
  assert.ok(result.warnings.some((warning) => /images/i.test(warning)));
});

test("reports empty pages without requesting a raster fallback", async () => {
  const pdf = buildPdf([{ width: 72, height: 72, content: "" }]);
  const { result } = await extractPdf(pdf);
  assert.equal(result.shapes.length, 0);
  assert.equal(result.needsRasterFallback, false);
  assert.equal(result.warnings.length, 0);
});

test("warns about gradients and dashed strokes while keeping other artwork", async () => {
  const pdf = buildPdf([
    {
      width: 72,
      height: 72,
      content: [
        "q [3 2] 0 d 0 0 1 RG 1 w 5 5 m 60 5 l S Q",
        "1 0 0 rg 10 10 20 20 re f",
      ].join("\n"),
    },
  ]);
  const { result } = await extractPdf(pdf);
  assert.equal(result.shapes.length, 2);
  assert.ok(result.warnings.some((warning) => /Dashed lines/i.test(warning)));
});

test("imports a PDF file as editable pages with artboard sizing", async () => {
  const pdf = buildPdf([
    {
      width: 72,
      height: 72,
      content: "BT /F1 12 Tf 10 50 Td (Imported) Tj ET 0 1 0 rg 10 10 20 20 re f",
    },
    { width: 144, height: 72, content: "1 0 0 rg 0 0 20 20 re f" },
  ]);
  const buffer = new ArrayBuffer(pdf.byteLength);
  new Uint8Array(buffer).set(pdf);
  const file = new File([buffer], "Brochure.pdf", {
    type: "application/pdf",
  });
  const imported = await importDesignFile(file, {
    width: 800,
    height: 600,
    background: "#ffffff",
  });
  assert.equal(imported.name, "Brochure");
  assert.equal(imported.pages?.length, 2);
  assert.equal(imported.pages?.[0].artboard.width, 96);
  assert.equal(imported.pages?.[0].artboard.height, 96);
  assert.equal(imported.pages?.[0].shapes.length, 2);
  assert.equal(imported.pages?.[0].shapes[0].type, "text");
  assert.equal(imported.pages?.[0].shapes[1].type, "path");
  assert.equal(imported.pages?.[1].artboard.width, 192);
  assert.equal(imported.pages?.[1].shapes.length, 1);
  assert.equal(imported.summary, "Imported 2 pages from this PDF");
  assert.deepEqual(imported.warnings, []);
});

test("extracts multiple pages independently", async () => {
  const pdf = buildPdf([
    { width: 72, height: 72, content: "1 0 0 rg 0 0 20 20 re f" },
    { width: 144, height: 72, content: "0 0 1 rg 0 0 20 20 re f" },
  ]);
  const [first, second] = await extractPdfPages(pdf, [1, 2]);
  assert.equal(first.artboard.width, 96);
  assert.equal(first.artboard.height, 96);
  assert.equal(first.result.shapes.length, 1);
  assert.equal((first.result.shapes[0] as PathShape).fill, "#ff0000");

  assert.equal(second.artboard.width, 192);
  assert.equal(second.artboard.height, 96);
  assert.equal(second.result.shapes.length, 1);
  assert.equal((second.result.shapes[0] as PathShape).fill, "#0000ff");
});

/* -------------------------------------------------------------------------- */
/* Runner                                                                     */
/* -------------------------------------------------------------------------- */

async function main() {
  let passed = 0;
  const failures: string[] = [];
  for (const testCase of cases) {
    try {
      await testCase.run();
      passed += 1;
      console.log(`  ok  ${testCase.name}`);
    } catch (error) {
      failures.push(testCase.name);
      console.error(`FAIL  ${testCase.name}`);
      console.error(error);
    }
  }
  console.log(`\nPDF import: ${passed} passed, ${failures.length} failed`);
  if (failures.length > 0) process.exitCode = 1;
}

void main();
