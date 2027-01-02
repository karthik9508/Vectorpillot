/**
 * Deterministic tests for clipboard image paste helpers.
 * Run with: npx tsx tests/clipboard-image.test.ts
 */

import assert from "node:assert/strict";

import {
  bytesToBase64,
  bytesToImageDataUrl,
  getClipboardImageFiles,
  normalizeImageMime,
  pickClipboardImageMime,
  readClipboardImage,
  sniffImageMime,
} from "../src/lib/documents/clipboard-image";
import { sanitizeShape } from "../src/lib/documents/model";

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4,
]);
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 5, 6, 7]);
const SVG_BYTES = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');

function makeFile(
  bytes: Uint8Array<ArrayBuffer>,
  name: string,
  type: string,
): File {
  return new File([bytes], name, { type });
}

function testMimeHelpers() {
  assert.equal(normalizeImageMime("image/jpg"), "image/jpeg");
  assert.equal(normalizeImageMime("IMAGE/PNG; charset=binary"), "image/png");
  assert.equal(normalizeImageMime("image/x-png"), "image/png");
  assert.equal(normalizeImageMime("text/plain"), null);
  assert.equal(normalizeImageMime(""), null);

  assert.equal(sniffImageMime(PNG_BYTES), "image/png");
  assert.equal(sniffImageMime(JPEG_BYTES), "image/jpeg");
  assert.equal(
    sniffImageMime(new TextEncoder().encode("GIF89a....")),
    "image/gif",
  );
  assert.equal(
    sniffImageMime(
      new TextEncoder().encode("RIFF\u0000\u0000\u0000\u0000WEBPVP8 "),
    ),
    "image/webp",
  );
  assert.equal(sniffImageMime(new TextEncoder().encode("BM....")), "image/bmp");
  assert.equal(
    sniffImageMime(
      new Uint8Array([
        0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66,
      ]),
    ),
    "image/avif",
  );
  assert.equal(sniffImageMime(SVG_BYTES), "image/svg+xml");
  assert.equal(sniffImageMime(new Uint8Array([0, 1, 2, 3])), null);

  assert.equal(
    pickClipboardImageMime(["text/html", "image/jpeg", "image/png"]),
    "image/png",
  );
  assert.equal(pickClipboardImageMime(["image/jpg"]), "image/jpeg");
  assert.equal(pickClipboardImageMime(["text/plain"]), null);
}

function testClipboardExtraction() {
  const png = makeFile(PNG_BYTES, "image.png", "image/png");
  const text = makeFile(new Uint8Array([97]), "note.txt", "text/plain");

  const fromFiles = getClipboardImageFiles({ files: [text, png], items: [] });
  assert.deepEqual(fromFiles, [png]);

  const unnamedPng = makeFile(PNG_BYTES, "image", "image/png");
  const fromItems = getClipboardImageFiles({
    files: [],
    items: [
      {
        kind: "string",
        type: "text/html",
        getAsFile: () => null,
      },
      {
        kind: "file",
        type: "image/png",
        getAsFile: () => unnamedPng,
      },
    ],
  });
  assert.deepEqual(fromItems, [unnamedPng]);

  const jpeg = makeFile(JPEG_BYTES, "image.jpeg", "image/jpeg");
  const alternates = getClipboardImageFiles({
    files: [],
    items: [
      { kind: "file", type: "image/jpeg", getAsFile: () => jpeg },
      { kind: "file", type: "image/png", getAsFile: () => png },
    ],
  });
  assert.deepEqual(alternates, [png]);

  const extensionOnly = makeFile(JPEG_BYTES, "photo.jpg", "");
  assert.deepEqual(
    getClipboardImageFiles({ files: [extensionOnly] }),
    [extensionOnly],
  );
  assert.deepEqual(
    getClipboardImageFiles({ files: [text], items: [] }),
    [],
  );
}

async function testDirectPreservation() {
  const original = (
    globalThis as {
      createImageBitmap?: (blob: Blob) => Promise<{
        width: number;
        height: number;
        close: () => void;
      }>;
    }
  ).createImageBitmap;
  let closed = 0;

  (
    globalThis as {
      createImageBitmap?: (blob: Blob) => Promise<{
        width: number;
        height: number;
        close: () => void;
      }>;
    }
  ).createImageBitmap = async () => ({
    width: 12,
    height: 8,
    close: () => {
      closed += 1;
    },
  });

  try {
    const pngBlob = new Blob([PNG_BYTES], { type: "image/png" });
    const png = await readClipboardImage(pngBlob);
    assert.equal(png.width, 12);
    assert.equal(png.height, 8);
    assert.equal(png.dataUrl, bytesToImageDataUrl("image/png", PNG_BYTES));
    assert.equal(
      png.dataUrl,
      `data:image/png;base64,${Buffer.from(PNG_BYTES).toString("base64")}`,
    );
    assert.equal(closed, 1);

    const jpgBlob = new Blob([JPEG_BYTES], { type: "image/jpg" });
    const jpg = await readClipboardImage(jpgBlob);
    assert.equal(jpg.dataUrl, bytesToImageDataUrl("image/jpeg", JPEG_BYTES));

    const sanitized = sanitizeShape({
      type: "image",
      name: "Pasted image",
      x: 0,
      y: 0,
      width: 12,
      height: 8,
      src: png.dataUrl,
      naturalWidth: png.width,
      naturalHeight: png.height,
    });
    assert.ok(sanitized && sanitized.type === "image");
    assert.equal(sanitized.src, png.dataUrl);

    assert.equal(
      bytesToBase64(JPEG_BYTES),
      Buffer.from(JPEG_BYTES).toString("base64"),
    );

    await assert.rejects(
      readClipboardImage(new Blob([new Uint8Array([1, 2])], { type: "text/plain" })),
      /supported image/,
    );
    await assert.rejects(
      readClipboardImage(new Blob([], { type: "image/png" })),
      /empty/,
    );
  } finally {
    if (original) {
      (
        globalThis as { createImageBitmap?: typeof original }
      ).createImageBitmap = original;
    } else {
      delete (globalThis as { createImageBitmap?: unknown }).createImageBitmap;
    }
  }
}

async function main() {
  testMimeHelpers();
  testClipboardExtraction();
  await testDirectPreservation();
  console.log("clipboard-image tests passed");
}

void main();
