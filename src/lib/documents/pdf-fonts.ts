/**
 * TrueType / WOFF parsing used by the PDF writer to embed text fonts.
 *
 * The browser's FontFace API can render WOFF2 files, but embedding a font in a
 * PDF needs the raw SFNT tables. WOFF1 is a simple per-table zlib container, so
 * it can be expanded with the platform DecompressionStream; WOFF2 and CFF
 * outlines are left to the PDF base-14 fallback.
 */

import type { FontFormat } from "@/lib/editor/fonts";

export type SfntBoundingBox = {
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
};

export type SfntFont = {
  unitsPerEm: number;
  ascender: number;
  descender: number;
  capHeight: number;
  italicAngle: number;
  bbox: SfntBoundingBox;
  numGlyphs: number;
  glyphForCodePoint: (codePoint: number) => number;
  advanceWidth: (glyphId: number) => number;
};

function tagAt(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset] ?? 0,
    bytes[offset + 1] ?? 0,
    bytes[offset + 2] ?? 0,
    bytes[offset + 3] ?? 0,
  );
}

function makeView(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function readU16(view: DataView, offset: number): number {
  return view.getUint16(offset, false);
}

function readI16(view: DataView, offset: number): number {
  return view.getInt16(offset, false);
}

function readU32(view: DataView, offset: number): number {
  return view.getUint32(offset, false);
}

function readI32(view: DataView, offset: number): number {
  return view.getInt32(offset, false);
}

async function inflateZlib(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === "undefined") return null;

  try {
    const stream = new Blob([bytes as BlobPart])
      .stream()
      .pipeThrough(new DecompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

function align4(value: number): number {
  return (value + 3) & ~3;
}

async function decodeWoffToSfnt(woff: Uint8Array): Promise<Uint8Array | null> {
  if (woff.length < 44 || tagAt(woff, 0) !== "wOFF") return null;

  const view = makeView(woff);
  const flavor = readU32(view, 4);
  if (flavor !== 0x00010000 && flavor !== 0x74727565) return null;

  const numTables = readU16(view, 12);
  if (numTables === 0 || 44 + numTables * 20 > woff.length) return null;

  type WoffTable = {
    tag: string;
    offset: number;
    compLength: number;
    origLength: number;
    checksum: number;
  };
  const tables: WoffTable[] = [];

  for (let index = 0; index < numTables; index += 1) {
    const entry = 44 + index * 20;
    const tag = tagAt(woff, entry);
    const offset = readU32(view, entry + 4);
    const compLength = readU32(view, entry + 8);
    const origLength = readU32(view, entry + 12);
    const checksum = readU32(view, entry + 16);

    if (
      offset > woff.length ||
      compLength > woff.length ||
      offset + compLength > woff.length ||
      origLength === 0
    ) {
      return null;
    }
    tables.push({ tag, offset, compLength, origLength, checksum });
  }

  tables.sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));

  let dataSize = 12 + numTables * 16;
  for (const table of tables) dataSize += align4(table.origLength);

  const out = new Uint8Array(dataSize);
  const outView = makeView(out);
  outView.setUint32(0, flavor, false);
  outView.setUint16(4, numTables, false);

  let entrySelector = 0;
  while (1 << (entrySelector + 1) <= numTables) entrySelector += 1;
  const searchRange = (1 << entrySelector) * 16;
  outView.setUint16(6, searchRange, false);
  outView.setUint16(8, entrySelector, false);
  outView.setUint16(10, numTables * 16 - searchRange, false);

  let cursor = 12 + numTables * 16;

  for (let index = 0; index < tables.length; index += 1) {
    const table = tables[index];
    const directory = 12 + index * 16;
    const tableOffset = cursor;

    for (let charIndex = 0; charIndex < 4; charIndex += 1) {
      out[directory + charIndex] = table.tag.charCodeAt(charIndex);
    }
    outView.setUint32(directory + 4, table.checksum, false);
    outView.setUint32(directory + 8, tableOffset, false);
    outView.setUint32(directory + 12, table.origLength, false);

    let data: Uint8Array;
    if (table.compLength < table.origLength) {
      const inflated = await inflateZlib(
        woff.subarray(table.offset, table.offset + table.compLength),
      );
      if (!inflated || inflated.length !== table.origLength) return null;
      data = inflated;
    } else {
      data = woff.subarray(table.offset, table.offset + table.origLength);
    }

    if (data.length !== table.origLength) return null;
    out.set(data, tableOffset);
    cursor += align4(table.origLength);
  }

  return out;
}

/** Converts WOFF/TrueType bytes to raw SFNT, or returns null when unsupported. */
export async function decodeFontBytesToSfnt(
  bytes: Uint8Array,
  format: FontFormat,
): Promise<Uint8Array | null> {
  if (bytes.length < 4) return null;
  const tag = tagAt(bytes, 0);

  if (format === "woff" || tag === "wOFF") {
    return decodeWoffToSfnt(bytes);
  }
  if (tag === "wOF2") return null;
  if (tag === "OTTO") return null;
  if (tag === "true" || tag === "typ1") return bytes;
  if (
    bytes[0] === 0x00 &&
    bytes[1] === 0x01 &&
    bytes[2] === 0x00 &&
    bytes[3] === 0x00
  ) {
    return bytes;
  }
  return null;
}

function buildCmapLookup(
  bytes: Uint8Array,
  view: DataView,
  cmapOffset: number,
): (codePoint: number) => number {
  const numTables = readU16(view, cmapOffset + 2);
  type Candidate = { offset: number; score: number; format: number };
  let best: Candidate | null = null;

  for (let index = 0; index < numTables; index += 1) {
    const record = cmapOffset + 4 + index * 8;
    if (record + 8 > bytes.length) break;
    const platformId = readU16(view, record);
    const encodingId = readU16(view, record + 2);
    const subtableOffset = cmapOffset + readU32(view, record + 4);
    if (subtableOffset + 2 > bytes.length) continue;

    const platformScore =
      platformId === 3 && encodingId === 10
        ? 30
        : platformId === 3 && encodingId === 1
          ? 25
          : platformId === 0
            ? 20
            : platformId === 3
              ? 10
              : 0;
    let formatScore = -1;
    const format = readU16(view, subtableOffset);
    if (format === 12) formatScore = 100;
    else if (format === 4) formatScore = 50;
    else if (format === 6) formatScore = 20;

    if (formatScore < 0) continue;
    const score = formatScore + platformScore;
    if (!best || score > best.score) {
      best = { offset: subtableOffset, score, format };
    }
  }

  if (!best) return () => 0;

  if (best.format === 12) {
    const subtable = best.offset;
    const numGroups = readU32(view, subtable + 12);
    const groupsOffset = subtable + 16;
    const maxGroups = Math.floor((bytes.length - groupsOffset) / 12);
    const count = Math.min(numGroups, maxGroups);

    return (codePoint: number) => {
      if (codePoint < 0 || codePoint > 0x10ffff) return 0;
      let low = 0;
      let high = count - 1;
      while (low <= high) {
        const mid = (low + high) >> 1;
        const group = groupsOffset + mid * 12;
        const start = readU32(view, group);
        const end = readU32(view, group + 4);
        if (codePoint < start) high = mid - 1;
        else if (codePoint > end) low = mid + 1;
        else {
          return (readU32(view, group + 8) + codePoint - start) >>> 0;
        }
      }
      return 0;
    };
  }

  if (best.format === 4) {
    const subtable = best.offset;
    const segCount = readU16(view, subtable + 6) >> 1;
    const endCodes = subtable + 14;
    const startCodes = endCodes + segCount * 2 + 2;
    const deltas = startCodes + segCount * 2;
    const rangeOffsets = deltas + segCount * 2;

    return (codePoint: number) => {
      if (codePoint < 0 || codePoint > 0xffff) return 0;
      let low = 0;
      let high = segCount - 1;
      let segment = -1;
      while (low <= high) {
        const mid = (low + high) >> 1;
        const end = readU16(view, endCodes + mid * 2);
        if (end >= codePoint) {
          segment = mid;
          high = mid - 1;
        } else {
          low = mid + 1;
        }
      }
      if (segment < 0) return 0;

      const start = readU16(view, startCodes + segment * 2);
      if (codePoint < start) return 0;

      const delta = readI16(view, deltas + segment * 2);
      const rangeOffset = readU16(view, rangeOffsets + segment * 2);
      if (rangeOffset === 0) return (codePoint + delta) & 0xffff;

      const glyphAddress =
        rangeOffsets +
        segment * 2 +
        rangeOffset +
        (codePoint - start) * 2;
      if (glyphAddress + 2 > bytes.length) return 0;
      const glyph = readU16(view, glyphAddress);
      if (glyph === 0) return 0;
      return (glyph + delta) & 0xffff;
    };
  }

  // Format 6: trimmed table mapping.
  const subtable = best.offset;
  const firstCode = readU16(view, subtable + 6);
  const entryCount = readU16(view, subtable + 8);

  return (codePoint: number) => {
    if (codePoint < firstCode || codePoint >= firstCode + entryCount) return 0;
    const address = subtable + 10 + (codePoint - firstCode) * 2;
    if (address + 2 > bytes.length) return 0;
    return readU16(view, address);
  };
}

/** Parses the SFNT tables needed for PDF glyph positioning and embedding. */
export function parseSfntFont(bytes: Uint8Array): SfntFont | null {
  if (bytes.length < 12) return null;

  const signature = tagAt(bytes, 0);
  if (
    signature === "OTTO" ||
    signature === "wOF2" ||
    signature === "wOFF" ||
    signature === "ttcf"
  ) {
    return null;
  }

  const view = makeView(bytes);
  const flavor = readU32(view, 0);
  if (flavor !== 0x00010000 && flavor !== 0x74727565) return null;

  const numTables = readU16(view, 4);
  const tables = new Map<string, { offset: number; length: number }>();

  for (let index = 0; index < numTables; index += 1) {
    const record = 12 + index * 16;
    if (record + 16 > bytes.length) break;
    const tag = tagAt(bytes, record);
    const offset = readU32(view, record + 8);
    const length = readU32(view, record + 12);
    if (offset <= bytes.length) {
      tables.set(tag, { offset, length });
    }
  }

  const head = tables.get("head");
  const hhea = tables.get("hhea");
  const maxp = tables.get("maxp");
  const hmtx = tables.get("hmtx");
  const cmap = tables.get("cmap");
  if (!head || !hhea || !maxp || !hmtx || !cmap) return null;

  const unitsPerEm = readU16(view, head.offset + 18);
  if (unitsPerEm === 0) return null;

  const bbox: SfntBoundingBox = {
    xMin: readI16(view, head.offset + 36),
    yMin: readI16(view, head.offset + 38),
    xMax: readI16(view, head.offset + 40),
    yMax: readI16(view, head.offset + 42),
  };
  const ascender = readI16(view, hhea.offset + 4) || unitsPerEm * 0.8;
  const descender = readI16(view, hhea.offset + 6) || -unitsPerEm * 0.2;
  const numberOfHMetrics = readU16(view, hhea.offset + 34);
  const numGlyphs = readU16(view, maxp.offset + 4);

  let capHeight = ascender * 0.72;
  let italicAngle = 0;

  const os2 = tables.get("OS/2");
  if (os2) {
    const version = readU16(view, os2.offset);
    if (version >= 2 && os2.length >= 90) {
      const os2CapHeight = readI16(view, os2.offset + 88);
      if (os2CapHeight > 0) capHeight = os2CapHeight;
    } else if (os2.length >= 72) {
      const typoAscender = readI16(view, os2.offset + 68);
      if (typoAscender > 0) capHeight = typoAscender * 0.72;
    }
  }

  const post = tables.get("post");
  if (post && post.length >= 8) {
    italicAngle = readI32(view, post.offset + 4) / 65536;
  }

  const glyphForCodePoint = (codePoint: number) => {
    const glyph = buildCmapLookup(bytes, view, cmap.offset)(codePoint);
    return glyph >= 0 && glyph < numGlyphs ? glyph : 0;
  };

  const advanceWidth = (glyphId: number) => {
    if (numberOfHMetrics === 0) return 0;
    const index =
      glyphId >= 0 && glyphId < numberOfHMetrics
        ? glyphId
        : numberOfHMetrics - 1;
    const address = hmtx.offset + index * 4;
    if (address + 2 > bytes.length) return 0;
    return readU16(view, address);
  };

  return {
    unitsPerEm,
    ascender,
    descender,
    capHeight,
    italicAngle,
    bbox,
    numGlyphs,
    glyphForCodePoint,
    advanceWidth,
  };
}
