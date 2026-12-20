/**
 * Browser-side font library for the text tool.
 *
 * Built-in fonts are self-hosted under `public/fonts` and declared in
 * `app/fonts.css`. Users can install their own font files (or a font stylesheet
 * URL) from the Fonts dialog; installed fonts are stored in IndexedDB, loaded
 * through the CSS Font Loading API and referenced by text layers with their
 * CSS family stack. Export helpers embed the used font bytes so SVG, PNG and
 * PDF output does not depend on the machine that opened the document.
 */

import { create } from "zustand";
import {
  clearTextMeasureCache,
  findTextFontOption,
  pickFontFile,
  TEXT_FONT_OPTIONS,
} from "./text";
import type { Shape } from "./types";

export type FontFormat = "woff" | "woff2" | "truetype" | "opentype";
export type FontSourceKind = "file" | "url";

export type InstalledFont = {
  id: string;
  /** Display name shown in the font picker. */
  label: string;
  /** CSS family name used by @font-face and the layer font stack. */
  cssFamily: string;
  /** Full stack stored in `TextShape.fontFamily`. */
  stack: string;
  format: FontFormat;
  sourceKind: FontSourceKind;
  /** File name or source URL shown in the font manager. */
  source: string;
  bytes: Uint8Array;
  createdAt: string;
};

type FontState = {
  fonts: InstalledFont[];
  ready: boolean;
  /** Bumped whenever font faces load or change so canvas text re-measures. */
  revision: number;
};

export const useFontStore = create<FontState>()(() => ({
  fonts: [],
  ready: false,
  revision: 0,
}));

const DB_NAME = "vectorpilot-fonts";
const STORE_NAME = "fonts";
const DB_VERSION = 1;
const MAX_CUSTOM_FONT_BYTES = 15 * 1024 * 1024;
const MAX_CUSTOM_FONTS = 40;

const fontFaces = new Map<string, FontFace>();
let initPromise: Promise<void> | null = null;
let listenersAttached = false;
const builtInBytesCache = new Map<string, Promise<Uint8Array | null>>();
const builtInDataUrlCache = new Map<string, Promise<string | null>>();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;

  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }

  return btoa(binary);
}

export function fontFormatMime(format: FontFormat): string {
  if (format === "woff2") return "font/woff2";
  if (format === "woff") return "font/woff";
  if (format === "opentype") return "font/otf";
  return "font/ttf";
}

export function fontFormatCss(format: FontFormat): string {
  if (format === "woff2") return "woff2";
  if (format === "woff") return "woff";
  if (format === "opentype") return "opentype";
  return "truetype";
}

function magicTag(bytes: Uint8Array): string {
  if (bytes.length < 4) return "";
  return String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
}

function sniffFontFormat(bytes: Uint8Array): FontFormat {
  if (bytes.length < 4) {
    throw new Error("That file is too small to be a font.");
  }

  const tag = magicTag(bytes);
  if (tag === "wOFF") return "woff";
  if (tag === "wOF2") return "woff2";
  if (tag === "OTTO") return "opentype";
  if (tag === "true" || tag === "typ1") return "truetype";
  if (
    bytes[0] === 0x00 &&
    bytes[1] === 0x01 &&
    bytes[2] === 0x00 &&
    bytes[3] === 0x00
  ) {
    return "truetype";
  }

  throw new Error(
    "That file is not a supported font. Use a .ttf, .otf, .woff or .woff2 file.",
  );
}

function escapeCssString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

export function customFontStack(cssFamily: string): string {
  return `'${escapeCssString(cssFamily)}', Inter, ui-sans-serif, system-ui, sans-serif`;
}

function sanitizeFamilyName(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f"'\\;{}<>,]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

function labelFromFilename(value: string): string {
  let name = value;

  try {
    name = decodeURIComponent(name);
  } catch {
    // Keep the raw name when it contains stray percent escapes.
  }

  const base = name
    .split(/[\\/]/)
    .pop()
    ?.split(/[?#]/)[0]
    ?.replace(/\.[^.]+$/, "");
  const cleaned = (base ?? "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned || "Custom font";
}

function filenameFromUrl(url: string): string {
  try {
    const parsed = new URL(url, "https://vectorpilot.local");
    return labelFromFilename(parsed.pathname);
  } catch {
    return labelFromFilename(url);
  }
}

function uniqueFamilyName(base: string): string {
  const seed = sanitizeFamilyName(base) || "Custom font";
  const taken = new Set<string>();

  for (const option of TEXT_FONT_OPTIONS) {
    taken.add(option.label.toLowerCase());
    if (option.family) taken.add(option.family.toLowerCase());
  }
  for (const font of useFontStore.getState().fonts) {
    taken.add(font.cssFamily.toLowerCase());
    taken.add(font.label.toLowerCase());
  }

  let candidate = seed;
  let suffix = 2;
  while (taken.has(candidate.toLowerCase())) {
    candidate = `${seed} ${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function openFontDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);

  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readStoredFonts(): Promise<InstalledFont[]> {
  const db = await openFontDb();
  if (!db) return [];

  try {
    return await new Promise<InstalledFont[]>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readonly");
        const request = tx.objectStore(STORE_NAME).getAll();
        request.onsuccess = () => {
          const records = Array.isArray(request.result)
            ? (request.result as InstalledFont[])
            : [];
          resolve(
            records.filter(
              (record): record is InstalledFont =>
                Boolean(record) &&
                typeof record.id === "string" &&
                typeof record.cssFamily === "string" &&
                record.bytes instanceof Uint8Array,
            ),
          );
        };
        request.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  } finally {
    db.close();
  }
}

async function writeStoredFont(font: InstalledFont): Promise<boolean> {
  const db = await openFontDb();
  if (!db) return false;

  try {
    return await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(font);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  } finally {
    db.close();
  }
}

async function deleteStoredFont(id: string): Promise<void> {
  const db = await openFontDb();
  if (!db) return;

  try {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  } finally {
    db.close();
  }
}

async function registerInstalledFace(font: InstalledFont): Promise<void> {
  if (typeof document === "undefined" || typeof FontFace === "undefined") {
    return;
  }
  if (fontFaces.has(font.id)) return;

  const data = font.bytes.slice();
  const face = new FontFace(font.cssFamily, data.buffer as ArrayBuffer, {
    weight: "100 900",
    style: "normal",
    display: "swap",
  });
  await face.load();
  document.fonts.add(face);
  fontFaces.set(font.id, face);
}

function notifyFontChange(): void {
  clearTextMeasureCache();
  useFontStore.setState((state) => ({ revision: state.revision + 1 }));
}

function attachFontLoadingListeners(): void {
  if (listenersAttached || typeof document === "undefined") return;
  listenersAttached = true;

  document.fonts.addEventListener("loadingdone", notifyFontChange);
  document.fonts.addEventListener("loadingerror", notifyFontChange);
}

/**
 * Loads installed fonts from IndexedDB and registers them for canvas/SVG use.
 * Also preloads the default Inter stack so new text measures correctly.
 */
export function initCustomFonts(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (initPromise) return initPromise;

  initPromise = (async () => {
    attachFontLoadingListeners();
    const stored = await readStoredFonts();
    const loaded: InstalledFont[] = [];

    for (const font of stored) {
      try {
        await registerInstalledFace(font);
        loaded.push(font);
      } catch {
        // Ignore records that can no longer be decoded by this browser.
      }
    }

    useFontStore.setState((state) => ({
      fonts: [
        ...loaded,
        ...state.fonts.filter(
          (font) => !loaded.some((item) => item.id === font.id),
        ),
      ].sort((a, b) => a.label.localeCompare(b.label)),
      ready: true,
      revision: state.revision + 1,
    }));
    clearTextMeasureCache();

    if (typeof document !== "undefined" && document.fonts) {
      try {
        await document.fonts.load("400 16px Inter");
        clearTextMeasureCache();
      } catch {
        // The fallback stack still works when the bundled font is unavailable.
      }
    }
  })();

  return initPromise;
}

async function installCustomFontBytes(options: {
  bytes: Uint8Array;
  baseLabel: string;
  source: string;
  sourceKind: FontSourceKind;
}): Promise<InstalledFont> {
  const { bytes, baseLabel, source, sourceKind } = options;

  if (bytes.length === 0) {
    throw new Error("That font file is empty.");
  }
  if (bytes.length > MAX_CUSTOM_FONT_BYTES) {
    throw new Error("Font files must be 15 MB or smaller.");
  }
  if (useFontStore.getState().fonts.length >= MAX_CUSTOM_FONTS) {
    throw new Error(`You can install up to ${MAX_CUSTOM_FONTS} custom fonts.`);
  }

  const format = sniffFontFormat(bytes);
  const cssFamily = uniqueFamilyName(baseLabel);
  const label = cssFamily;
  const font: InstalledFont = {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `font-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    label,
    cssFamily,
    stack: customFontStack(cssFamily),
    format,
    sourceKind,
    source,
    bytes,
    createdAt: new Date().toISOString(),
  };

  try {
    await registerInstalledFace(font);
  } catch {
    throw new Error(
      "The browser could not load that font. Make sure the file is a valid TTF, OTF, WOFF or WOFF2 font.",
    );
  }

  await writeStoredFont(font);
  useFontStore.setState((state) => ({
    fonts: [...state.fonts, font].sort((a, b) =>
      a.label.localeCompare(b.label),
    ),
  }));
  notifyFontChange();
  return font;
}

/** Installs a font file chosen from the user's computer. */
export async function installCustomFontFile(file: File): Promise<InstalledFont> {
  if (file.size > MAX_CUSTOM_FONT_BYTES) {
    throw new Error("Font files must be 15 MB or smaller.");
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  return installCustomFontBytes({
    bytes,
    baseLabel: labelFromFilename(file.name),
    source: file.name,
    sourceKind: "file",
  });
}

function parseStylesheetFont(
  css: string,
  baseUrl: string,
): { url: string; family: string | null } | null {
  const blocks = [...css.matchAll(/@font-face\s*\{([\s\S]*?)\}/gi)].map(
    (match) => match[1],
  );
  const parsed = blocks
    .map((block) => {
      const familyMatch = block.match(/font-family\s*:\s*([^;]+);/i);
      const family = familyMatch
        ? familyMatch[1].trim().replace(/^['"]|['"]$/g, "").trim()
        : null;
      const urls = [
        ...block.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi),
      ]
        .map((match) => match[2].trim())
        .filter((value) => value.length > 0);
      const preferred =
        urls.find((value) => /\.(woff2?|ttf|otf)(?:[?#]|$)/i.test(value)) ??
        urls.find((value) => value.startsWith("data:font/")) ??
        urls[0];
      if (!preferred) return null;

      let absolute: string;
      try {
        absolute = new URL(preferred, baseUrl).href;
      } catch {
        return null;
      }

      const hasUnicodeRange = /unicode-range\s*:/i.test(block);
      const isLatin =
        !hasUnicodeRange ||
        /U\+0000-(?:00FF|024F|02AF|036F)/i.test(block) ||
        /U\+0000-00FF/i.test(block);

      return { url: absolute, family, isLatin };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  if (parsed.length === 0) return null;
  const chosen = parsed.find((entry) => entry.isLatin) ?? parsed[0];
  return { url: chosen.url, family: chosen.family };
}

/**
 * Installs a font from a direct font-file URL or a CSS stylesheet such as a
 * Google Fonts link. Font hosts must allow cross-origin requests.
 */
export async function installCustomFontFromUrl(
  urlInput: string,
): Promise<InstalledFont> {
  const rawUrl = urlInput.trim();
  if (!rawUrl) throw new Error("Enter a font source URL.");
  if (!/^https?:\/\//i.test(rawUrl)) {
    throw new Error("Enter a full http(s) link to a font file or stylesheet.");
  }

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("That font source URL is not valid.");
  }
  if (useFontStore.getState().fonts.some((font) => font.source === rawUrl)) {
    throw new Error("That font source is already installed.");
  }

  let response: Response;
  try {
    response = await fetch(url.href, { cache: "no-store" });
  } catch {
    throw new Error(
      "Could not download the font from that URL. The host may not allow cross-origin downloads.",
    );
  }
  if (!response.ok) {
    throw new Error(`Could not download the font (${response.status}).`);
  }

  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  const looksLikeStylesheet =
    contentType.includes("text/css") || /\.css(?:[?#]|$)/i.test(url.pathname);
  let fontBytes: Uint8Array;
  let label: string;

  if (looksLikeStylesheet) {
    const css = await response.text();
    const found = parseStylesheetFont(css, url.href);
    if (!found) {
      throw new Error("No usable font file was found in that stylesheet.");
    }

    let fontResponse: Response;
    try {
      fontResponse = await fetch(found.url, { cache: "no-store" });
    } catch {
      throw new Error(
        "Could not download the font file from that stylesheet. Its host may not allow cross-origin downloads.",
      );
    }
    if (!fontResponse.ok) {
      throw new Error(
        `Could not download the font file (${fontResponse.status}).`,
      );
    }
    fontBytes = new Uint8Array(await fontResponse.arrayBuffer());
    label =
      found.family && sanitizeFamilyName(found.family)
        ? found.family
        : filenameFromUrl(found.url);
  } else {
    fontBytes = new Uint8Array(await response.arrayBuffer());
    label = filenameFromUrl(url.href);
  }

  return installCustomFontBytes({
    bytes: fontBytes,
    baseLabel: label,
    source: rawUrl,
    sourceKind: "url",
  });
}

/** Removes an installed font from the browser and unregisters its face. */
export async function removeCustomFont(id: string): Promise<void> {
  const record = useFontStore.getState().fonts.find((font) => font.id === id);
  if (!record) return;

  const face = fontFaces.get(id);
  if (face && typeof document !== "undefined") {
    document.fonts.delete(face);
  }
  fontFaces.delete(id);
  await deleteStoredFont(id);
  useFontStore.setState((state) => ({
    fonts: state.fonts.filter((font) => font.id !== id),
  }));
  notifyFontChange();
}

export function isCustomFontStack(stack: string): boolean {
  return useFontStore.getState().fonts.some((font) => font.stack === stack);
}

export function findInstalledFontByStack(
  stack: string,
): InstalledFont | undefined {
  return useFontStore.getState().fonts.find((font) => font.stack === stack);
}

export function fontLabelForStack(stack: string): string {
  const builtIn = findTextFontOption(stack);
  if (builtIn) return builtIn.label;
  const custom = findInstalledFontByStack(stack);
  if (custom) return custom.label;
  const first = stack.split(",")[0]?.trim().replace(/^['"]|['"]$/g, "");
  return first || "Unknown font";
}

function escapeFontFamilyCss(family: string): string {
  return family.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function fontFaceRule(rule: {
  family: string;
  style: string;
  weight: string;
  format: string;
  dataUrl: string;
}): string {
  return `@font-face { font-family: '${escapeFontFamilyCss(
    rule.family,
  )}'; font-style: ${rule.style}; font-weight: ${rule.weight}; src: url("${
    rule.dataUrl
  }") format("${rule.format}"); }`;
}

async function fetchBuiltInFontBytes(url: string): Promise<Uint8Array | null> {
  let pending = builtInBytesCache.get(url);
  if (!pending) {
    pending = (async () => {
      try {
        const response = await fetch(url, { cache: "force-cache" });
        if (!response.ok) return null;
        return new Uint8Array(await response.arrayBuffer());
      } catch {
        return null;
      }
    })();
    builtInBytesCache.set(url, pending);
  }
  return pending;
}

async function fetchBuiltInDataUrl(url: string): Promise<string | null> {
  let pending = builtInDataUrlCache.get(url);
  if (!pending) {
    pending = (async () => {
      const bytes = await fetchBuiltInFontBytes(url);
      if (!bytes) return null;
      return `data:font/woff;base64,${bytesToBase64(bytes)}`;
    })();
    builtInDataUrlCache.set(url, pending);
  }
  return pending;
}

/** Builds embedded @font-face CSS for all fonts used by visible text layers. */
export async function buildExportFontCss(shapes: Shape[]): Promise<string> {
  if (typeof window === "undefined") return "";

  const rules: string[] = [];
  const seen = new Set<string>();
  const customFonts = new Map(
    useFontStore.getState().fonts.map((font) => [font.stack, font]),
  );

  for (const shape of shapes) {
    if (shape.type !== "text" || !shape.visible || !shape.text) continue;

    const builtIn = findTextFontOption(shape.fontFamily);
    if (builtIn) {
      if (!builtIn.family) continue;
      const file = pickFontFile(builtIn, shape.fontWeight, shape.fontStyle);
      if (!file) continue;
      const key = `builtin:${builtIn.family}:${file.weight}:${file.style}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const dataUrl = await fetchBuiltInDataUrl(file.url);
      if (!dataUrl) continue;
      rules.push(
        fontFaceRule({
          family: builtIn.family,
          style: file.style,
          weight: String(file.weight),
          format: "woff",
          dataUrl,
        }),
      );
      continue;
    }

    const custom = customFonts.get(shape.fontFamily);
    if (!custom) continue;
    const key = `custom:${custom.id}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const dataUrl = `data:${fontFormatMime(custom.format)};base64,${bytesToBase64(
      custom.bytes,
    )}`;
    rules.push(
      fontFaceRule({
        family: custom.cssFamily,
        style: "normal",
        weight: "100 900",
        format: fontFormatCss(custom.format),
        dataUrl,
      }),
    );
  }

  return rules.join("\n");
}

export type ResolvedExportFont = {
  /** Stable key identifying the exact embedded face. */
  cacheKey: string;
  cssFamily: string;
  bytes: Uint8Array;
  format: FontFormat;
  weight: number;
  style: "normal" | "italic";
};

/**
 * Resolves the actual font bytes used by a text layer for PDF embedding.
 * System stacks (Georgia, Menlo, ...) and custom fonts without raw bytes return
 * null so the caller can fall back to the PDF base-14 fonts.
 */
export async function resolveExportFontForText(shape: {
  fontFamily: string;
  fontWeight: number;
  fontStyle: "normal" | "italic";
}): Promise<ResolvedExportFont | null> {
  if (typeof window === "undefined") return null;

  const builtIn = findTextFontOption(shape.fontFamily);
  if (builtIn) {
    if (!builtIn.family) return null;
    const file = pickFontFile(builtIn, shape.fontWeight, shape.fontStyle);
    if (!file) return null;
    const bytes = await fetchBuiltInFontBytes(file.url);
    if (!bytes) return null;
    return {
      cacheKey: `builtin:${builtIn.family}:${file.weight}:${file.style}`,
      cssFamily: builtIn.family,
      bytes,
      format: file.format,
      weight: file.weight,
      style: file.style,
    };
  }

  const custom = findInstalledFontByStack(shape.fontFamily);
  if (!custom) return null;
  return {
    cacheKey: `custom:${custom.id}`,
    cssFamily: custom.cssFamily,
    bytes: custom.bytes,
    format: custom.format,
    weight: 400,
    style: "normal",
  };
}
