/**
 * Barcode and QR code encoders shared by the canvas, SVG export and PDF export.
 *
 * Barcode symbologies are implemented here in plain TypeScript so every code
 * stays a true vector layer. QR matrices come from the small dependency-free
 * `qrcode-generator` package. Geometry helpers turn a code layer into absolute
 * rectangles/cells that every renderer can draw identically.
 */

import qrcode from "qrcode-generator";
import type {
  BarcodeFormat,
  BarcodeShape,
  QrCodeShape,
  QrErrorCorrection,
  QrModuleShape,
} from "./types";

export const CODE_FONT_FAMILY =
  "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

export const DEFAULT_BARCODE_WIDTH = 280;
export const DEFAULT_BARCODE_HEIGHT = 112;
export const DEFAULT_BARCODE_QUIET_ZONE = 10;
export const DEFAULT_BARCODE_FONT_SIZE = 16;
export const DEFAULT_BARCODE_DATA = "VECTORPILOT-12345";

export const DEFAULT_QR_SIZE = 184;
export const DEFAULT_QR_QUIET_ZONE = 4;
export const DEFAULT_QR_DATA = "https://vectorpilot.app";

export type BarcodeFormatOption = {
  id: BarcodeFormat;
  label: string;
  description: string;
  placeholder: string;
  maxLength: number;
};

export const BARCODE_FORMATS: BarcodeFormatOption[] = [
  {
    id: "code128",
    label: "Code 128",
    description: "Compact full-ASCII barcode for letters, digits and symbols.",
    placeholder: "VECTORPILOT-12345",
    maxLength: 128,
  },
  {
    id: "code39",
    label: "Code 39",
    description: "Uppercase A–Z, 0–9 and - . space $ / + %.",
    placeholder: "VECTORPILOT-39",
    maxLength: 64,
  },
  {
    id: "ean13",
    label: "EAN-13",
    description: "Retail barcode: 12 or 13 digits; check digit calculated.",
    placeholder: "590123412345",
    maxLength: 13,
  },
  {
    id: "ean8",
    label: "EAN-8",
    description: "Small retail barcode: 7 or 8 digits; check digit calculated.",
    placeholder: "9638507",
    maxLength: 8,
  },
  {
    id: "upca",
    label: "UPC-A",
    description: "North American retail barcode: 11 or 12 digits.",
    placeholder: "03600029145",
    maxLength: 12,
  },
  {
    id: "itf",
    label: "ITF",
    description: "Interleaved 2 of 5 — digits only, padded to an even length.",
    placeholder: "123456",
    maxLength: 64,
  },
];

export const QR_ERROR_CORRECTION_OPTIONS: {
  id: QrErrorCorrection;
  label: string;
  description: string;
}[] = [
  { id: "L", label: "L — 7%", description: "Smallest code, low recovery" },
  { id: "M", label: "M — 15%", description: "Balanced (recommended)" },
  { id: "Q", label: "Q — 25%", description: "Better recovery" },
  { id: "H", label: "H — 30%", description: "Most robust, densest" },
];

export const QR_MODULE_SHAPES: {
  id: QrModuleShape;
  label: string;
}[] = [
  { id: "square", label: "Square" },
  { id: "rounded", label: "Rounded" },
  { id: "dots", label: "Dots" },
];

export function barcodeFormatOption(
  format: BarcodeFormat,
): BarcodeFormatOption {
  return (
    BARCODE_FORMATS.find((option) => option.id === format) ??
    BARCODE_FORMATS[0]
  );
}

export function isBarcodeFormat(value: unknown): value is BarcodeFormat {
  return BARCODE_FORMATS.some((option) => option.id === value);
}

export function isQrErrorCorrection(
  value: unknown,
): value is QrErrorCorrection {
  return value === "L" || value === "M" || value === "Q" || value === "H";
}

export function isQrModuleShape(value: unknown): value is QrModuleShape {
  return value === "square" || value === "rounded" || value === "dots";
}

export type BarcodeEncoding =
  | {
      ok: true;
      bits: number[];
      humanText: string;
      quietZone: number;
    }
  | { ok: false; error: string };

/* -------------------------------------------------------------------------- */
/* Code 128                                                                    */
/* -------------------------------------------------------------------------- */

/** Bar/space element widths for Code 128 values 0–106 (106 is the stop code). */
const CODE128_PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213",
  "122312", "132212", "221213", "221312", "231212", "112232", "122132",
  "122231", "113222", "123122", "123221", "223211", "221132", "221231",
  "213212", "223112", "312131", "311222", "321122", "321221", "312212",
  "322112", "322211", "212123", "212321", "232121", "111323", "131123",
  "131321", "112313", "132113", "132311", "211313", "231113", "231311",
  "112133", "112331", "132131", "113123", "113321", "133121", "313121",
  "211331", "231131", "213113", "213311", "213131", "311123", "311321",
  "331121", "312113", "312311", "332111", "314111", "221411", "431111",
  "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114",
  "413111", "241112", "134111", "111242", "121142", "121241", "114212",
  "124112", "124211", "411212", "421112", "421211", "212141", "214121",
  "412121", "111143", "111341", "131141", "114113", "114311", "411113",
  "411311", "113141", "114131", "311141", "411131", "211412", "211214",
  "211232", "2331112",
];

function encodeCode128(data: string): BarcodeEncoding {
  if (data.length === 0) {
    return { ok: false, error: "Enter content to generate a barcode." };
  }

  if (data.length > barcodeFormatOption("code128").maxLength) {
    return { ok: false, error: "Code 128 supports up to 128 characters." };
  }

  for (let index = 0; index < data.length; index += 1) {
    const code = data.charCodeAt(index);
    if (code < 32 || code > 127) {
      return {
        ok: false,
        error: "Code 128 supports printable ASCII characters only.",
      };
    }
  }

  const useSetC = data.length >= 2 && data.length % 2 === 0 && /^\d+$/.test(data);
  const startCode = useSetC ? 105 : 104;
  const values: number[] = [];

  if (useSetC) {
    for (let index = 0; index < data.length; index += 2) {
      values.push(Number(data.slice(index, index + 2)));
    }
  } else {
    for (let index = 0; index < data.length; index += 1) {
      values.push(data.charCodeAt(index) - 32);
    }
  }

  let checksum = startCode;
  values.forEach((value, index) => {
    checksum += value * (index + 1);
  });
  checksum %= 103;

  const codes = [startCode, ...values, checksum, 106];
  const bits: number[] = [];

  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code];
    let bar = true;
    for (const widthChar of pattern) {
      const width = Number(widthChar);
      for (let step = 0; step < width; step += 1) {
        bits.push(bar ? 1 : 0);
      }
      bar = !bar;
    }
  }

  return {
    ok: true,
    bits,
    humanText: data,
    quietZone: DEFAULT_BARCODE_QUIET_ZONE,
  };
}

/* -------------------------------------------------------------------------- */
/* Code 39                                                                     */
/* -------------------------------------------------------------------------- */

const CODE39_PATTERNS: Record<string, string> = {
  "0": "000110100",
  "1": "100100001",
  "2": "001100001",
  "3": "101100000",
  "4": "000110001",
  "5": "100110000",
  "6": "001110000",
  "7": "000100101",
  "8": "100100100",
  "9": "001100100",
  A: "100001001",
  B: "001001001",
  C: "101001000",
  D: "000011001",
  E: "100011000",
  F: "001011000",
  G: "000001101",
  H: "100001100",
  I: "001001100",
  J: "000011100",
  K: "100000011",
  L: "001000011",
  M: "101000010",
  N: "000010011",
  O: "100010010",
  P: "001010010",
  Q: "000000111",
  R: "100000110",
  S: "001000110",
  T: "000010110",
  U: "110000001",
  V: "011000001",
  W: "111000000",
  X: "010010001",
  Y: "110010000",
  Z: "011010000",
  "-": "010000101",
  ".": "110000100",
  " ": "011000100",
  $: "010101000",
  "/": "010100010",
  "+": "010001010",
  "%": "000101010",
  "*": "010010100",
};

function encodeCode39(data: string): BarcodeEncoding {
  if (data.length === 0) {
    return { ok: false, error: "Enter content to generate a barcode." };
  }

  if (data.length > barcodeFormatOption("code39").maxLength) {
    return { ok: false, error: "Code 39 supports up to 64 characters." };
  }

  const normalized = data.toUpperCase();
  for (const char of normalized) {
    if (!CODE39_PATTERNS[char] || char === "*") {
      return {
        ok: false,
        error: "Code 39 supports A–Z, 0–9 and - . space $ / + %.",
      };
    }
  }

  const symbols = `*${normalized}*`;
  const bits: number[] = [];
  const narrow = 1;
  const wide = 3;

  for (let index = 0; index < symbols.length; index += 1) {
    if (index > 0) bits.push(0); // narrow inter-character gap
    const pattern = CODE39_PATTERNS[symbols[index]];
    for (let element = 0; element < pattern.length; element += 1) {
      const width = pattern[element] === "1" ? wide : narrow;
      const value = element % 2 === 0 ? 1 : 0;
      for (let step = 0; step < width; step += 1) bits.push(value);
    }
  }

  return {
    ok: true,
    bits,
    humanText: normalized,
    quietZone: DEFAULT_BARCODE_QUIET_ZONE,
  };
}

/* -------------------------------------------------------------------------- */
/* EAN / UPC                                                                   */
/* -------------------------------------------------------------------------- */

const EAN_L = [
  "0001101",
  "0011001",
  "0010011",
  "0111101",
  "0100011",
  "0110001",
  "0101111",
  "0111011",
  "0110111",
  "0001011",
];

const EAN_R = [
  "1110010",
  "1100110",
  "1101100",
  "1000010",
  "1011100",
  "1001110",
  "1010000",
  "1000100",
  "1001000",
  "1110100",
];

const EAN_G = EAN_R.map((pattern) => pattern.split("").reverse().join(""));

const EAN13_PARITY = [
  "LLLLLL",
  "LLGLGG",
  "LLGGLG",
  "LLGGGL",
  "LGLLGG",
  "LGGLLG",
  "LGGGLL",
  "LGLGLG",
  "LGLGGL",
  "LGGLGL",
];

function eanCheckDigit(data: string): number {
  let sum = 0;
  for (let index = data.length - 1, position = 0; index >= 0; index -= 1, position += 1) {
    sum += Number(data[index]) * (position % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

function pushPattern(bits: number[], pattern: string) {
  for (const bit of pattern) bits.push(bit === "1" ? 1 : 0);
}

function encodeEan13Digits(digits: string): number[] {
  const bits: number[] = [];
  pushPattern(bits, "101");

  const parity = EAN13_PARITY[Number(digits[0])];
  for (let index = 0; index < 6; index += 1) {
    const digit = Number(digits[index + 1]);
    const pattern =
      parity[index] === "L" ? EAN_L[digit] : EAN_G[digit];
    pushPattern(bits, pattern);
  }

  pushPattern(bits, "01010");

  for (let index = 7; index < 13; index += 1) {
    pushPattern(bits, EAN_R[Number(digits[index])]);
  }

  pushPattern(bits, "101");
  return bits;
}

function encodeEan13(data: string): BarcodeEncoding {
  const trimmed = data.trim();
  if (!/^\d{12,13}$/.test(trimmed)) {
    return {
      ok: false,
      error: "EAN-13 needs 12 or 13 digits.",
    };
  }

  const payload = trimmed.slice(0, 12);
  const check = eanCheckDigit(payload);
  const digits = `${payload}${check}`;

  return {
    ok: true,
    bits: encodeEan13Digits(digits),
    humanText: `${digits[0]} ${digits.slice(1, 7)} ${digits.slice(7)}`,
    quietZone: 11,
  };
}

function encodeEan8(data: string): BarcodeEncoding {
  const trimmed = data.trim();
  if (!/^\d{7,8}$/.test(trimmed)) {
    return { ok: false, error: "EAN-8 needs 7 or 8 digits." };
  }

  const payload = trimmed.slice(0, 7);
  const check = eanCheckDigit(payload);
  const digits = `${payload}${check}`;
  const bits: number[] = [];
  pushPattern(bits, "101");
  for (let index = 0; index < 4; index += 1) {
    pushPattern(bits, EAN_L[Number(digits[index])]);
  }
  pushPattern(bits, "01010");
  for (let index = 4; index < 8; index += 1) {
    pushPattern(bits, EAN_R[Number(digits[index])]);
  }
  pushPattern(bits, "101");

  return {
    ok: true,
    bits,
    humanText: `${digits.slice(0, 4)} ${digits.slice(4)}`,
    quietZone: 7,
  };
}

function encodeUpca(data: string): BarcodeEncoding {
  const trimmed = data.trim();
  if (!/^\d{11,12}$/.test(trimmed)) {
    return { ok: false, error: "UPC-A needs 11 or 12 digits." };
  }

  const payload = trimmed.slice(0, 11);
  const check = eanCheckDigit(payload);
  const digits = `${payload}${check}`;
  const eanDigits = `0${digits}`;

  return {
    ok: true,
    bits: encodeEan13Digits(eanDigits),
    humanText: `${digits[0]} ${digits.slice(1, 6)} ${digits.slice(6, 11)} ${digits[11]}`,
    quietZone: 9,
  };
}

/* -------------------------------------------------------------------------- */
/* ITF (Interleaved 2 of 5)                                                    */
/* -------------------------------------------------------------------------- */

const ITF_PATTERNS = [
  "00110",
  "10001",
  "01001",
  "11000",
  "00101",
  "10100",
  "01100",
  "00011",
  "10010",
  "01010",
];

function encodeItf(data: string): BarcodeEncoding {
  const trimmed = data.trim();
  if (!/^\d{1,64}$/.test(trimmed)) {
    return {
      ok: false,
      error: "ITF supports 1–64 digits only.",
    };
  }

  const digits = trimmed.length % 2 === 0 ? trimmed : `0${trimmed}`;
  const bits: number[] = [];
  const pushWidths = (values: number[]) => {
    for (const value of values) bits.push(value);
  };

  // Start pattern: narrow bar, narrow space, narrow bar, narrow space.
  pushWidths([1, 0, 1, 0]);

  for (let index = 0; index < digits.length; index += 2) {
    const bars = ITF_PATTERNS[Number(digits[index])];
    const spaces = ITF_PATTERNS[Number(digits[index + 1])];
    for (let pair = 0; pair < 5; pair += 1) {
      const barWidth = bars[pair] === "1" ? 3 : 1;
      const spaceWidth = spaces[pair] === "1" ? 3 : 1;
      for (let step = 0; step < barWidth; step += 1) bits.push(1);
      for (let step = 0; step < spaceWidth; step += 1) bits.push(0);
    }
  }

  // Stop pattern: wide bar, narrow space, narrow bar.
  pushWidths([1, 1, 1, 0, 1]);

  return {
    ok: true,
    bits,
    humanText: digits,
    quietZone: DEFAULT_BARCODE_QUIET_ZONE,
  };
}

export function encodeBarcode(
  data: string,
  format: BarcodeFormat,
): BarcodeEncoding {
  switch (format) {
    case "code39":
      return encodeCode39(data);
    case "ean13":
      return encodeEan13(data);
    case "ean8":
      return encodeEan8(data);
    case "upca":
      return encodeUpca(data);
    case "itf":
      return encodeItf(data);
    case "code128":
    default:
      return encodeCode128(data);
  }
}

/* -------------------------------------------------------------------------- */
/* Geometry used by every renderer                                             */
/* -------------------------------------------------------------------------- */

export type CodeRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type BarcodeCaption = {
  x: number;
  baselineY: number;
  text: string;
  fontSize: number;
};

export type BarcodeGeometry = {
  error: string | null;
  background: CodeRect;
  bars: CodeRect[];
  caption: BarcodeCaption | null;
  humanText: string;
  bitCount: number;
};

function clampNumber(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

export function barcodeGeometry(
  shape: Pick<
    BarcodeShape,
    | "x"
    | "y"
    | "width"
    | "height"
    | "data"
    | "format"
    | "showText"
    | "fontSize"
    | "quietZone"
  >,
): BarcodeGeometry {
  const background: CodeRect = {
    x: shape.x,
    y: shape.y,
    width: shape.width,
    height: shape.height,
  };

  const encoded = encodeBarcode(shape.data, shape.format);
  if (!encoded.ok) {
    return {
      error: encoded.error,
      background,
      bars: [],
      caption: null,
      humanText: "",
      bitCount: 0,
    };
  }

  const quiet = clampNumber(shape.quietZone, 0, 64);
  const bitCount = encoded.bits.length;
  const totalModules = bitCount + quiet * 2;
  const moduleWidth = shape.width / Math.max(totalModules, 1);
  const hasCaption = shape.showText && encoded.humanText.length > 0;
  const effectiveFontSize = hasCaption
    ? Math.max(6, Math.min(shape.fontSize, shape.height * 0.32))
    : 0;
  const captionZone = hasCaption ? effectiveFontSize * 1.35 : 0;
  const barsHeight = Math.max(shape.height - captionZone, 1);
  const bars: CodeRect[] = [];

  let index = 0;
  while (index < bitCount) {
    if (encoded.bits[index] === 0) {
      index += 1;
      continue;
    }

    let end = index;
    while (end < bitCount && encoded.bits[end] === 1) end += 1;
    bars.push({
      x: shape.x + (quiet + index) * moduleWidth,
      y: shape.y,
      width: (end - index) * moduleWidth,
      height: barsHeight,
    });
    index = end;
  }

  const caption: BarcodeCaption | null = hasCaption
    ? {
        x: shape.x + shape.width / 2,
        baselineY: shape.y + barsHeight + effectiveFontSize * 0.95,
        text: encoded.humanText,
        fontSize: effectiveFontSize,
      }
    : null;

  return {
    error: null,
    background,
    bars,
    caption,
    humanText: encoded.humanText,
    bitCount,
  };
}

export type QrRun = {
  row: number;
  col: number;
  length: number;
};

export type QrGeometry = {
  error: string | null;
  background: CodeRect;
  matrix: boolean[][];
  count: number;
  version: number;
  quietZone: number;
  size: number;
  cellWidth: number;
  cellHeight: number;
  originX: number;
  originY: number;
  runs: QrRun[];
  moduleShape: QrModuleShape;
};

function utf8Bytes(value: string): number[] {
  if (typeof TextEncoder !== "undefined") {
    return Array.from(new TextEncoder().encode(value));
  }

  const bytes: number[] = [];
  for (let index = 0; index < value.length; index += 1) {
    let code = value.charCodeAt(index);
    if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      index + 1 < value.length
    ) {
      const next = value.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        index += 1;
      }
    }

    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return bytes;
}

function encodeQrMatrix(
  data: string,
  level: QrErrorCorrection,
): { ok: true; matrix: boolean[][]; count: number } | { ok: false; error: string } {
  if (data.length === 0) {
    return { ok: false, error: "Enter text or a URL to encode." };
  }

  try {
    // qrcode-generator defaults to Latin-1; set UTF-8 so Unicode text scans
    // correctly in every modern reader.
    qrcode.stringToBytes = utf8Bytes;
    const qr = qrcode(0, level);
    qr.addData(data, "Byte");
    qr.make();
    const count = qr.getModuleCount();
    const matrix: boolean[][] = [];

    for (let row = 0; row < count; row += 1) {
      const line: boolean[] = [];
      for (let col = 0; col < count; col += 1) {
        line.push(qr.isDark(row, col));
      }
      matrix.push(line);
    }

    return { ok: true, matrix, count };
  } catch {
    return {
      ok: false,
      error: "Content is too long for a QR code at this error correction level.",
    };
  }
}

/** Validates QR content without exposing the underlying matrix encoder. */
export function validateQrContent(
  data: string,
  level: QrErrorCorrection,
): string | null {
  const encoded = encodeQrMatrix(data, level);
  return encoded.ok ? null : encoded.error;
}

export function qrGeometry(
  shape: Pick<
    QrCodeShape,
    | "x"
    | "y"
    | "width"
    | "height"
    | "data"
    | "errorCorrection"
    | "moduleShape"
    | "quietZone"
  >,
): QrGeometry {
  const background: CodeRect = {
    x: shape.x,
    y: shape.y,
    width: shape.width,
    height: shape.height,
  };
  const quietZone = clampNumber(shape.quietZone, 0, 64);
  const encoded = encodeQrMatrix(shape.data, shape.errorCorrection);

  if (!encoded.ok) {
    return {
      error: encoded.error,
      background,
      matrix: [],
      count: 0,
      version: 0,
      quietZone,
      size: 0,
      cellWidth: 0,
      cellHeight: 0,
      originX: shape.x,
      originY: shape.y,
      runs: [],
      moduleShape: shape.moduleShape,
    };
  }

  const { matrix, count } = encoded;
  const size = count + quietZone * 2;
  const cellWidth = shape.width / size;
  const cellHeight = shape.height / size;
  const originX = shape.x + quietZone * cellWidth;
  const originY = shape.y + quietZone * cellHeight;
  const runs: QrRun[] = [];

  for (let row = 0; row < count; row += 1) {
    let col = 0;
    while (col < count) {
      if (!matrix[row][col]) {
        col += 1;
        continue;
      }
      let end = col;
      while (end < count && matrix[row][end]) end += 1;
      runs.push({ row, col, length: end - col });
      col = end;
    }
  }

  return {
    error: null,
    background,
    matrix,
    count,
    version: (count - 17) / 4,
    quietZone,
    size,
    cellWidth,
    cellHeight,
    originX,
    originY,
    runs,
    moduleShape: shape.moduleShape,
  };
}
