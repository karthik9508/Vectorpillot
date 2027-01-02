/**
 * Reads images copied from browsers or other apps through the clipboard.
 *
 * When the clipboard already provides a PNG, JPEG, WebP, GIF or AVIF image
 * that fits the document limits, its exact bytes and natural dimensions are
 * preserved instead of re-encoding. Other formats (and oversized images) are
 * decoded and re-encoded through the browser image pipeline so pasted layers
 * keep their pixels, transparency and proportions.
 */

import {
  loadImage,
  MAX_IMAGE_BYTES,
  type LoadedImage,
  type RasterImage,
} from "./import-image";
import { MAX_IMAGE_DATA_URL } from "./model";

const ALLOWED_ORIGINAL_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
]);

const PREFERRED_MIMES = [
  "image/png",
  "image/webp",
  "image/jpeg",
  "image/gif",
  "image/avif",
];

const FALLBACK_MAX_DIMENSION = 4096;
const JPEG_FALLBACK_QUALITY = 0.92;

/** Normalizes MIME aliases browsers and clipboards use for images. */
export function normalizeImageMime(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const mime = value.split(";")[0].trim().toLowerCase();
  if (!mime) return null;
  if (mime === "image/jpg" || mime === "image/pjpeg") return "image/jpeg";
  if (mime === "image/x-png") return "image/png";
  if (mime === "image/x-ms-bmp" || mime === "image/x-bmp") return "image/bmp";
  if (mime === "image/svg") return "image/svg+xml";
  return mime.startsWith("image/") ? mime : null;
}

function mimeFromFileName(name: string): string | null {
  const extension = name.toLowerCase().split(".").pop() ?? "";
  switch (extension) {
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
    case "jpe":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "avif":
      return "image/avif";
    case "bmp":
      return "image/bmp";
    case "svg":
      return "image/svg+xml";
    default:
      return null;
  }
}

function bytesStartWith(bytes: Uint8Array, signature: number[], offset = 0) {
  if (bytes.length < offset + signature.length) return false;
  for (let index = 0; index < signature.length; index += 1) {
    if (bytes[offset + index] !== signature[index]) return false;
  }
  return true;
}

function asciiAt(bytes: Uint8Array, start: number, length: number): string {
  if (bytes.length < start + length) return "";
  let value = "";
  for (let index = 0; index < length; index += 1) {
    value += String.fromCharCode(bytes[start + index]);
  }
  return value;
}

/** Identifies common image formats from their leading bytes. */
export function sniffImageMime(bytes: Uint8Array): string | null {
  if (bytesStartWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "image/png";
  }
  if (bytesStartWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (asciiAt(bytes, 0, 4) === "GIF8") return "image/gif";
  if (
    asciiAt(bytes, 0, 4) === "RIFF" &&
    asciiAt(bytes, 8, 4) === "WEBP"
  ) {
    return "image/webp";
  }
  if (bytesStartWith(bytes, [0x42, 0x4d])) return "image/bmp";
  if (asciiAt(bytes, 4, 4) === "ftyp") {
    const brand = asciiAt(bytes, 8, 4);
    if (brand === "avif" || brand === "avis") return "image/avif";
    if (
      brand === "heic" ||
      brand === "heix" ||
      brand === "hevc" ||
      brand === "mif1" ||
      brand === "msf1"
    ) {
      return "image/heic";
    }
  }

  const prefix = new TextDecoder()
    .decode(bytes.subarray(0, 1024))
    .trimStart()
    .toLowerCase();
  if (
    prefix.startsWith("<svg") ||
    (prefix.startsWith("<?xml") && prefix.includes("<svg"))
  ) {
    return "image/svg+xml";
  }
  return null;
}

/** Picks the most faithful representation when several image types exist. */
export function pickClipboardImageMime(types: readonly string[]): string | null {
  const normalized = new Set<string>();
  for (const type of types) {
    const mime = normalizeImageMime(type);
    if (mime) normalized.add(mime);
  }
  for (const preferred of PREFERRED_MIMES) {
    if (normalized.has(preferred)) return preferred;
  }
  return normalized.values().next().value ?? null;
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(
      offset,
      Math.min(bytes.length, offset + chunkSize),
    );
    let binary = "";
    for (let index = 0; index < chunk.length; index += 1) {
      binary += String.fromCharCode(chunk[index]);
    }
    chunks.push(binary);
  }
  return btoa(chunks.join(""));
}

export function bytesToImageDataUrl(mime: string, bytes: Uint8Array): string {
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

type ClipboardImageItemLike = {
  kind: string;
  type: string;
  getAsFile: () => File | null;
};

export type ClipboardImageDataLike = {
  files?: ArrayLike<File> | null;
  items?: ArrayLike<ClipboardImageItemLike> | null;
};

function isImageClipboardFile(file: File): boolean {
  const mime =
    normalizeImageMime(file.type) ?? mimeFromFileName(file.name ?? "");
  return Boolean(mime && mime.startsWith("image/"));
}

function dedupeFiles(files: File[]): File[] {
  const seen = new Set<string>();
  const result: File[] = [];
  for (const file of files) {
    const key = `${file.name}|${file.size}|${file.lastModified}|${file.type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(file);
  }
  return result;
}

/**
 * Extracts pasted image files from a paste event. `files` is preferred
 * because it represents actual copied files; `items` is the fallback for
 * browsers that expose clipboard images only as data-transfer items.
 */
export function getClipboardImageFiles(
  data: ClipboardImageDataLike | null | undefined,
): File[] {
  if (!data) return [];

  const fileList = data.files ? Array.from(data.files) : [];
  const imageFiles = dedupeFiles(fileList.filter(isImageClipboardFile));
  if (imageFiles.length > 0) return imageFiles;

  const candidates: File[] = [];
  if (data.items) {
    for (const item of Array.from(data.items)) {
      if (item.kind !== "file") continue;
      const file = item.getAsFile();
      if (!file) continue;
      const mime =
        normalizeImageMime(item.type) ??
        normalizeImageMime(file.type) ??
        mimeFromFileName(file.name ?? "");
      if (mime && mime.startsWith("image/")) candidates.push(file);
    }
  }

  const unique = dedupeFiles(candidates);
  if (unique.length <= 1) return unique;

  // Multiple items without a files list are usually alternate encodings of
  // the same copied image (for example PNG and JPEG); choose the best one.
  const chosenMime = pickClipboardImageMime(
    unique.map(
      (file) =>
        normalizeImageMime(file.type) ?? mimeFromFileName(file.name ?? "") ?? "",
    ),
  );
  const chosen = unique.find((file) => {
    const mime =
      normalizeImageMime(file.type) ?? mimeFromFileName(file.name ?? "");
    return mime === chosenMime;
  });
  return chosen ? [chosen] : [unique[0]];
}

function encodeLoadedImage(loaded: LoadedImage, mime: string): RasterImage {
  let scale = Math.min(
    1,
    FALLBACK_MAX_DIMENSION / Math.max(loaded.width, loaded.height),
  );
  const preferJpeg = mime === "image/jpeg";
  const sourceWidth = loaded.width;
  const sourceHeight = loaded.height;

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas rendering is unavailable.");

    if (preferJpeg) {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
    }
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(loaded.source, 0, 0, width, height);

    const dataUrl = preferJpeg
      ? canvas.toDataURL("image/jpeg", JPEG_FALLBACK_QUALITY)
      : canvas.toDataURL("image/png");

    if (dataUrl.length <= MAX_IMAGE_DATA_URL) {
      return { dataUrl, width, height };
    }

    const ratio = Math.sqrt(MAX_IMAGE_DATA_URL / dataUrl.length);
    scale *= Math.max(0.5, Math.min(0.85, ratio * 0.95));
  }

  throw new Error("The copied image is too large to paste.");
}

/** Converts a clipboard image blob into a pasteable, self-contained layer image. */
export async function readClipboardImage(blob: Blob): Promise<RasterImage> {
  if (blob.size === 0) throw new Error("The copied image is empty.");
  if (blob.size > MAX_IMAGE_BYTES) {
    throw new Error(
      `Images must be smaller than ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} MB.`,
    );
  }

  const name =
    typeof (blob as File).name === "string" ? (blob as File).name : "";
  const declared =
    normalizeImageMime(blob.type) ?? mimeFromFileName(name);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const mime = sniffImageMime(bytes) ?? declared;
  if (!mime || !mime.startsWith("image/")) {
    throw new Error("The clipboard doesn't contain a supported image.");
  }

  const loaded = await loadImage(blob);
  try {
    if (ALLOWED_ORIGINAL_MIMES.has(mime)) {
      const dataUrl = bytesToImageDataUrl(mime, bytes);
      if (dataUrl.length <= MAX_IMAGE_DATA_URL) {
        return {
          dataUrl,
          width: loaded.width,
          height: loaded.height,
        };
      }
    }
    return encodeLoadedImage(loaded, mime);
  } finally {
    loaded.release();
  }
}
