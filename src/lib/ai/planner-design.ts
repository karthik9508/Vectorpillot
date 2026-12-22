/**
 * Composite design templates for the local planner: complete poster, social,
 * flyer, card and business-card compositions built from ordinary editable
 * VectorPilot layers, with one reviewable task per layer or page change.
 */

import { encodeBarcode, validateQrContent } from "@/lib/editor/codes";
import { TEXT_FONT_OPTIONS } from "@/lib/editor/text";
import type { BarcodeFormat, TextAlign } from "@/lib/editor/types";
import { isDarkColor } from "./actions";
import {
  clamp,
  cleanPhrase,
  colorAfterStylePreposition,
  estimateTextHeight,
  extractBackgroundColor,
  extractQuoted,
  fitFontSize,
  listColors,
  mixHex,
  parseDimensions,
  round,
  stripColorNoise,
  titleCaseWords,
  type AgentDraft,
} from "./planner-shared";
import type { AgentAction, AgentContext, AgentPlan } from "./types";
import type { DesignBrief, DesignKind, DesignStyle } from "./brief";

type DesignSpec = {
  kind: DesignKind;
  width: number;
  height: number;
  title: string;
  subtitle: string;
  cta: string;
  background: string;
  accent: string;
  secondary: string;
  text: string;
  muted: string;
  dark: boolean;
  sansFont: string;
  serifFont: string;
  wantsQr: boolean;
  qrData: string;
  wantsBarcode: boolean;
  barcodeData: string;
  barcodeFormat: BarcodeFormat;
  contact: string;
};

const SANS_FONT = TEXT_FONT_OPTIONS[0].stack;
const SERIF_FONT = TEXT_FONT_OPTIONS[1].stack;

const KIND_PATTERNS: { kind: DesignKind; pattern: RegExp }[] = [
  { kind: "business", pattern: /\bbusiness\s+cards?\b|\bvisiting\s+card\b/i },
  { kind: "invitation", pattern: /\binvitations?\b|\bwedding\s+card\b/i },
  { kind: "story", pattern: /\b(?:instagram\s+|ig\s+)?stor(?:y|ies)\b/i },
  {
    kind: "social",
    pattern:
      /\b(?:instagram|insta|social(?:\s+media)?|square)\s+(?:social\s+)?(?:post|graphic|image)\b|\bsocial\s+media\b/i,
  },
  { kind: "banner", pattern: /\bbanners?\b|\b(?:youtube|facebook|linkedin|web)\s+cover\b/i },
  { kind: "flyer", pattern: /\bflyers?\b|\bleaflets?\b/i },
  { kind: "card", pattern: /\b(?:greeting|holiday|birthday|thank\s+you)\s+cards?\b|\bgreeting\s+card\b/i },
  { kind: "poster", pattern: /\bposters?\b/i },
];

const DEFAULT_SIZES: Record<DesignKind, { width: number; height: number }> = {
  poster: { width: 1200, height: 1600 },
  flyer: { width: 794, height: 1123 },
  social: { width: 1080, height: 1080 },
  story: { width: 1080, height: 1920 },
  banner: { width: 1200, height: 630 },
  invitation: { width: 1080, height: 1350 },
  card: { width: 1050, height: 600 },
  business: { width: 1050, height: 600 },
};

const DEFAULT_TITLES: Record<DesignKind, string> = {
  poster: "Make It Bold",
  flyer: "You're Invited",
  social: "Hello There",
  story: "New Drop",
  banner: "Fresh Start",
  invitation: "You're Invited",
  card: "With Love",
  business: "Your Name",
};

const DEFAULT_SUBTITLES: Record<DesignKind, string> = {
  poster: "A fresh perspective, designed to stand out.",
  flyer: "Join us for an evening to remember.",
  social: "Share the moment with your community.",
  story: "Tap the link to learn more.",
  banner: "Discover what's new today.",
  invitation: "Join us as we celebrate a special day.",
  card: "A little note to brighten your day.",
  business: "Creative Director",
};

const DEFAULT_CTAS: Record<DesignKind, string> = {
  poster: "Learn more",
  flyer: "Get tickets",
  social: "Learn more",
  story: "Tap to explore",
  banner: "Learn more",
  invitation: "RSVP today",
  card: "",
  business: "",
};

const PRESET_SIZES: { pattern: RegExp; width: number; height: number }[] = [
  { pattern: /\ba4\b/i, width: 794, height: 1123 },
  { pattern: /\ba3\b/i, width: 1123, height: 1587 },
  { pattern: /\b(?:us\s+)?letter\b/i, width: 816, height: 1056 },
  { pattern: /\b(?:us\s+)?legal\b/i, width: 816, height: 1344 },
  { pattern: /\b(?:hd|1920)\b/i, width: 1920, height: 1080 },
  { pattern: /\b4k\b/i, width: 3840, height: 2160 },
];

const GENERIC_ADJECTIVES = new Set([
  "a",
  "an",
  "the",
  "bold",
  "modern",
  "minimal",
  "minimalist",
  "clean",
  "beautiful",
  "simple",
  "elegant",
  "dark",
  "light",
  "vibrant",
  "colorful",
  "colourful",
  "new",
  "fresh",
  "stunning",
  "eye",
  "catching",
  "professional",
  "creative",
  "awesome",
  "nice",
  "cool",
  "cute",
  "corporate",
]);

function detectKind(prompt: string): DesignKind | null {
  for (const item of KIND_PATTERNS) {
    if (item.pattern.test(prompt)) return item.kind;
  }
  if (/\b(?:design|graphic|layout|visual)\b/i.test(prompt)) return "poster";
  return null;
}

/** Returns null when the prompt is a plain edit command, not a new design. */
export function isCompositeDesignPrompt(prompt: string): DesignKind | null {
  const kind = detectKind(prompt);
  if (!kind) return null;
  const trimmed = prompt.trim();
  if (
    /^(?:please\s+|can\s+you\s+|could\s+you\s+)?add\s+(?:me\s+)?(?:a\s+|an\s+|another\s+|new\s+)?(?:poster|flyer|invitation|greeting\s+card|holiday\s+card|birthday\s+card|thank\s+you\s+card|business\s+card|visiting\s+card|banner|story|social\s+post)\b/i.test(
      trimmed,
    )
  ) {
    return kind;
  }
  if (
    /^(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:select|set|change|move|delete|remove|align|center|centre|group|ungroup|duplicate|copy|clone|hide|show|rename|retitle|name|fill|resize|scale|rotate|flip|add|edit|update|bring|send|put|take|switch|go|open|view|sort|reorder|distribute|space|nudge|shift|bold|italic|round|turn|make\s+(?:it|the|this|that|selected))\b/i.test(
      trimmed,
    )
  ) {
    return null;
  }
  return kind;
}

function cutAtDelimiters(value: string): string {
  const colorWords = Object.keys(
    { red: 1, blue: 1, green: 1, coral: 1, navy: 1, gold: 1, white: 1, black: 1, cream: 1, pink: 1, purple: 1, orange: 1, yellow: 1, teal: 1, gray: 1, grey: 1, amber: 1 },
  ).join("|");
  const delimiter = new RegExp(
    `\\s+(?:with|using|featuring|plus|subtitle|tagline|cta|button|background|qr|barcode|in\\s+(?:#|${colorWords}|a\\b|the\\b)|on\\s+(?:a\\b|the\\b|#|${colorWords})|portrait|landscape|dark|light|minimal|modern)\\b|[.,;](?=\\s|$)`,
    "i",
  );
  return cleanPhrase(value.split(delimiter)[0] ?? "");
}

function extractCta(prompt: string): string | null {
  const labelled =
    /\b(?:cta|call\s+to\s+action|button)\s*(?:saying|reading|text|label|that\s+says)?\s*[:\-]?\s*(.+)$/i.exec(
      prompt,
    );
  if (labelled) {
    const quoted = extractQuoted(labelled[1]);
    if (quoted[0]) return quoted[0].slice(0, 40);
    const phrase = cutAtDelimiters(labelled[1]).split(
      /\s+(?:and|with|plus|qr|barcode)\b/i,
    )[0];
    if (phrase) return cleanPhrase(phrase).slice(0, 40);
  }

  const buttonPhrase =
    /\b(?:with\s+)?(?:an?\s+)?["“]?([A-Za-z0-9][A-Za-z0-9 '&!-]{1,26}?)["”]?\s+button\b/i.exec(
      prompt,
    );
  if (buttonPhrase) {
    return cleanPhrase(buttonPhrase[1]).slice(0, 40);
  }
  return null;
}

function isCtaQuote(prompt: string, value: string): boolean {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    `["“']${escaped}["”']?\\s+(?:button|cta)\\b|\\b(?:button|cta)\\b[^.!?]{0,24}["“']${escaped}["”']`,
    "i",
  ).test(prompt);
}

function extractTitle(prompt: string, kind: DesignKind): { title: string; fromPrompt: boolean } {
  const quoted = extractQuoted(prompt).filter(
    (value) =>
      !/^https?:\/\//i.test(value) &&
      !isCtaQuote(prompt, value) &&
      !/\b(?:qr|barcode)\b/i.test(value),
  );
  if (quoted[0]) {
    return { title: quoted[0].slice(0, 72), fromPrompt: true };
  }

  const labelled =
    /\b(?:titled|title|headline|headlined|called|named|that\s+says|saying|reading)\s*[:=-]?\s*(.+)$/i.exec(
      prompt,
    );
  if (labelled) {
    const quotedLabel = extractQuoted(labelled[1]);
    if (quotedLabel[0]) return { title: quotedLabel[0].slice(0, 72), fromPrompt: true };
    const cut = cutAtDelimiters(labelled[1]);
    if (cut && !/^(?:a|an|the)$/i.test(cut)) {
      return { title: cut.slice(0, 72), fromPrompt: true };
    }
  }

  if (kind === "business") {
    const forName =
      /\b(?:for|of)\s+([^,.;]+?)(?=\s+(?:with|who|at|from|using|and\s+(?:a|an|qr|barcode))\b|[,.;]|$)/i.exec(
        prompt,
      );
    if (forName) {
      let name = cleanPhrase(forName[1]);
      name = name.replace(
        /\s+(?:business\s+card|card|poster|flyer|banner|invitation)$/i,
        "",
      );
      if (name) return { title: name.slice(0, 72), fromPrompt: true };
    }
  }

  const forSubject =
    /\b(?:for|about)\s+(.+)$/i.exec(prompt);
  if (forSubject) {
    const cut = cutAtDelimiters(forSubject[1]);
    if (cut && !/^(?:a|an|the|my|our|your)$/i.test(cut)) {
      return { title: cut.replace(/^(?:a|an|the|my|our)\s+/i, "").slice(0, 72), fromPrompt: true };
    }
  }

  const beforeKind =
    /\b(?:a|an|the)\s+([a-z0-9][a-z0-9 &'’-]{1,48}?)\s+(?:poster|flyer|social\s+post|instagram\s+post|story|banner|invitation|greeting\s+card|business\s+card|card)\b/i.exec(
      prompt,
    );
  if (beforeKind) {
    const words = cleanPhrase(beforeKind[1])
      .split(/\s+/)
      .filter((word) => !GENERIC_ADJECTIVES.has(word.toLowerCase()) && !/^#/.test(word));
    if (words.length > 0) {
      return { title: words.join(" ").slice(0, 72), fromPrompt: true };
    }
  }

  return { title: DEFAULT_TITLES[kind], fromPrompt: false };
}

function formatTitle(title: string, quotedOrRaw: boolean, kind: DesignKind): string {
  if (quotedOrRaw) return title;
  const cased = titleCaseWords(title);
  if (kind === "invitation" || kind === "card" || kind === "business") {
    return cased;
  }
  return cased.toUpperCase();
}

function extractSubtitle(prompt: string, kind: DesignKind, title: string): string {
  const quoted = extractQuoted(prompt).filter(
    (value) =>
      value !== title &&
      !isCtaQuote(prompt, value) &&
      !/^https?:\/\//i.test(value) &&
      !/\b(?:qr|barcode)\b/i.test(value),
  );
  const labelled =
    /\b(?:subtitle|subhead|subheading|tagline|tag\s+line|description|details)\s*(?:saying|reading|text)?\s*[:\-]?\s*(.+)$/i.exec(
      prompt,
    );
  if (labelled) {
    const quotedLabel = extractQuoted(labelled[1]);
    if (quotedLabel[0]) return quotedLabel[0].slice(0, 140);
    const cut = cutAtDelimiters(labelled[1]).split(
      /\s+(?:and|with|plus|qr|barcode|cta|button)\b/i,
    )[0];
    if (cut) return cut.slice(0, 140);
  }

  const otherQuote = quoted.find((value) => value !== title);
  if (otherQuote) {
    return otherQuote.slice(0, 140);
  }

  if (kind === "business") {
    const roleMatch =
      /,\s*([^,.;]+?)(?=\s+(?:at|from|with|and|qr|barcode)\b|[,.;]|$)/i.exec(prompt);
    if (roleMatch) {
      const role = cleanPhrase(roleMatch[1]).replace(/^(?:a|an|the)\s+/i, "");
      if (role && role.toLowerCase() !== title.toLowerCase()) {
        return role.slice(0, 80);
      }
    }
  }

  return DEFAULT_SUBTITLES[kind];
}

function extractQrData(prompt: string): string {
  const url = /https?:\/\/[^\s,"'<>]+/i.exec(prompt);
  if (url) return url[0].replace(/[).,;!]+$/, "");

  const phrase =
    /\bqr(?:\s+code)?s?\b[^.]*?\b(?:for|to|with|encoding|content|data|link)\s+([^\n]+)$/i.exec(
      prompt,
    );
  if (phrase) {
    const quoted = extractQuoted(phrase[1]);
    const candidate = cleanPhrase(
      (quoted[0] ?? cutAtDelimiters(phrase[1])).replace(
        /\s+(?:in|with|using|at|size|color|colour)\b.*$/i,
        "",
      ),
    );
    if (candidate && validateQrContent(candidate, "M") === null) {
      return candidate.slice(0, 300);
    }
  }

  const quoted = extractQuoted(prompt).find(
    (value) => !/^https?:\/\//i.test(value) && /\.[a-z]{2,}/i.test(value),
  );
  if (quoted && validateQrContent(quoted, "M") === null) return quoted;
  return "https://vectorpilot.app";
}

function extractContact(prompt: string): string {
  const email = /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i.exec(prompt)?.[0];
  const site = /\b(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+\.(?:com|studio|design|co|io|net|org)(?:\/[^\s,]*)?\b/i.exec(
    prompt.replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, " "),
  )?.[0];
  const phone = /(?:\+?\d[\d ()-]{7,}\d)/.exec(
    prompt.replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, " "),
  )?.[0];
  const parts = [email, phone ? cleanPhrase(phone) : undefined, site].filter(
    (value): value is string => Boolean(value),
  );
  return parts.length > 0
    ? parts.join(" · ").slice(0, 120)
    : "hello@yourstudio.com · yourstudio.com";
}

function extractBarcode(prompt: string): {
  format: BarcodeFormat;
  data: string;
  note?: string;
} {
  const lower = prompt.toLowerCase();
  const format: BarcodeFormat = /\bean[\s-]?13\b/.test(lower)
    ? "ean13"
    : /\bean[\s-]?8\b/.test(lower)
      ? "ean8"
      : /\bupc[\s-]?a\b/.test(lower)
        ? "upca"
        : /\bcode[\s-]?39\b/.test(lower)
          ? "code39"
          : /\bitf\b|\binterleaved\b/.test(lower)
            ? "itf"
            : "code128";

  const defaults: Record<BarcodeFormat, string> = {
    code128: "VECTORPILOT-2026",
    code39: "VECTORPILOT-2026",
    ean13: "590123412345",
    ean8: "9638507",
    upca: "03600029145",
    itf: "12345678",
  };

  const quoted = extractQuoted(prompt);
  const digits = /\b(\d{6,14})\b/.exec(prompt);
  const phrase =
    /\bbarcodes?\b[^.]*?\b(?:for|with|content|data|value|encoding|of)\s+([^\n]+)$/i.exec(
      prompt,
    );
  const phraseValue = phrase
    ? cleanPhrase(
        (extractQuoted(phrase[1])[0] ?? cutAtDelimiters(phrase[1])).replace(
          /\s+(?:in|with|using|at|size|color|colour|format)\b.*$/i,
          "",
        ),
      )
    : "";
  const candidates = [phraseValue, quoted[0] ?? "", digits?.[1] ?? ""].filter(Boolean);

  for (const candidate of candidates) {
    if (encodeBarcode(candidate, format).ok) {
      return { format, data: candidate };
    }
  }

  if (candidates.length > 0) {
    return {
      format,
      data: defaults[format],
      note: `"${candidates[0]}" is not valid for ${format.toUpperCase()}, so the barcode task uses ${defaults[format]}.`,
    };
  }
  return { format, data: defaults[format] };
}

function resolveSize(
  prompt: string,
  kind: DesignKind,
): { width: number; height: number } {
  let size = DEFAULT_SIZES[kind];
  const dims = parseDimensions(prompt);
  if (dims && dims.width >= 240 && dims.height >= 240) {
    size = dims;
  } else {
    const preset = PRESET_SIZES.find((item) => item.pattern.test(prompt));
    if (preset) size = { width: preset.width, height: preset.height };
  }

  const wantsPortrait = /\bportrait\b/i.test(prompt);
  const wantsLandscape = /\blandscape\b/i.test(prompt);
  if (wantsPortrait && size.width > size.height) {
    size = { width: size.height, height: size.width };
  }
  if (wantsLandscape && size.height > size.width) {
    size = { width: size.height, height: size.width };
  }
  return size;
}

type DesignPalette = {
  background: string;
  accent: string;
  secondary: string;
};

function resolveDesignPalette(
  prompt: string,
  kind: DesignKind,
): DesignPalette {
  const stylePrompt = stripColorNoise(prompt);
  const bgMatch =
    extractBackgroundColor(stylePrompt) ??
    colorAfterStylePreposition(stylePrompt);
  const allColors = listColors(stylePrompt);
  const darkHint = /\b(?:dark|midnight|moody|night)\b/i.test(stylePrompt);
  const lightHint = /\b(?:light|minimal|clean|soft|pastel|bright)\b/i.test(
    stylePrompt,
  );
  const lightDefault =
    kind === "invitation" ||
    kind === "card" ||
    kind === "business" ||
    kind === "flyer";
  const defaultBackground = lightDefault
    ? kind === "invitation" || kind === "card"
      ? "#fffbeb"
      : kind === "business"
        ? "#ffffff"
        : "#f8fafc"
    : "#0f172a";
  const accentCandidates = allColors.filter(
    (color) => color.index !== bgMatch?.index && color.color !== bgMatch?.color,
  );
  const background =
    bgMatch?.color ??
    (darkHint
      ? "#0f172a"
      : lightHint
        ? lightDefault && kind !== "flyer"
          ? "#fffbeb"
          : "#f8fafc"
        : defaultBackground);
  const accent = accentCandidates[0]?.color ?? "#ff6b57";
  const dark = isDarkColor(background);
  const secondary =
    accentCandidates[1]?.color ??
    mixHex(accent, dark ? "#ffffff" : "#000000", 0.28);
  return { background, accent, secondary };
}

function inferDesignStyle(prompt: string): DesignStyle {
  if (/\b(?:luxury|premium|high[- ]end|glamou?r|gold)\b/i.test(prompt)) {
    return "luxury";
  }
  if (/\b(?:elegant|refined|classy|serif|wedding|romantic)\b/i.test(prompt)) {
    return "elegant";
  }
  if (/\b(?:playful|fun|cute|friendly|kids?|party|festival)\b/i.test(prompt)) {
    return "playful";
  }
  if (/\b(?:corporate|professional|business|formal|enterprise)\b/i.test(prompt)) {
    return "corporate";
  }
  if (/\b(?:bold|vibrant|dramatic|striking|impactful|loud)\b/i.test(prompt)) {
    return "bold";
  }
  if (
    /\b(?:minimal(?:ist(?:ic)?)?|clean|simple|quiet|sparse|understated)\b/i.test(
      prompt,
    )
  ) {
    return "minimal";
  }
  return "modern";
}

/**
 * Infers editable design needs from a composite design prompt. Returns null
 * for layer-edit commands so those only need a simple confirmation.
 */
export function inferDesignBrief(prompt: string): DesignBrief | null {
  const kind = isCompositeDesignPrompt(prompt);
  if (!kind) return null;

  const { width, height } = resolveSize(prompt, kind);
  const palette = resolveDesignPalette(prompt, kind);
  const rawTitle = extractTitle(prompt, kind);
  const quotedTitle = extractQuoted(prompt).some(
    (value) => value === rawTitle.title && !/^https?:\/\//i.test(value),
  );
  const title = formatTitle(rawTitle.title, quotedTitle, kind);
  const subtitle = extractSubtitle(prompt, kind, rawTitle.title);
  const cta = extractCta(prompt) ?? DEFAULT_CTAS[kind];

  return {
    kind,
    width,
    height,
    style: inferDesignStyle(prompt),
    background: palette.background,
    accent: palette.accent,
    title,
    subtitle,
    cta,
  };
}

function push(
  drafts: AgentDraft[],
  title: string,
  detail: string,
  action: AgentDraft["action"],
) {
  drafts.push({ title, detail, action });
}

type TextOptions = {
  width: number;
  fontSize: number;
  fill: string;
  name: string;
  fontWeight?: number;
  fontFamily?: string;
  align?: TextAlign;
  lineHeight?: number;
  opacity?: number;
};

function textAction(
  text: string,
  x: number,
  y: number,
  options: TextOptions,
): Extract<AgentAction, { type: "create-text" }> {
  return {
    type: "create-text",
    text,
    x: round(x),
    y: round(y),
    width: round(options.width),
    fontSize: Math.round(options.fontSize),
    fill: options.fill,
    fontFamily: options.fontFamily ?? SANS_FONT,
    fontWeight: options.fontWeight ?? 400,
    align: options.align ?? "left",
    lineHeight: options.lineHeight ?? 1.25,
    ...(options.opacity !== undefined ? { opacity: options.opacity } : {}),
    name: options.name,
  };
}

function codeTasks(spec: DesignSpec, x: number, y: number, size: number) {
  const drafts: AgentDraft[] = [];
  if (spec.wantsQr) {
    push(drafts, "Add QR code", `Link to ${spec.qrData}`, {
      type: "create-qr",
      data: spec.qrData,
      x: round(x),
      y: round(y),
      size: round(size),
      fill: "#111827",
      background: "#ffffff",
      quietZone: 4,
      errorCorrection: "M",
      moduleShape: "square",
      name: "QR code",
    });
  }
  if (spec.wantsBarcode) {
    const width = Math.min(360, Math.max(220, size * 1.9));
    const height = Math.max(84, size * 0.55);
    push(drafts, "Add barcode", `${spec.barcodeFormat.toUpperCase()} · ${spec.barcodeData}`, {
      type: "create-barcode",
      data: spec.barcodeData,
      format: spec.barcodeFormat,
      x: round(x),
      y: round(y),
      width: round(width),
      height: round(height),
      fill: "#111827",
      background: "#ffffff",
      showText: true,
      quietZone: 8,
      name: "Barcode",
    });
  }
  return drafts;
}

/* -------------------------------------------------------------------------- */
/* Layouts                                                                     */
/* -------------------------------------------------------------------------- */

function posterLayout(spec: DesignSpec): AgentDraft[] {
  const { width: w, height: h } = spec;
  const drafts: AgentDraft[] = [];
  const margin = round(w * 0.075);
  const contentWidth = w - margin * 2;
  const hasCode = spec.wantsQr || spec.wantsBarcode;

  push(drafts, "Set page", `${w} × ${h} px · ${spec.background} background`, {
    type: "set-page",
    width: w,
    height: h,
    background: spec.background,
  });

  push(drafts, "Add accent bar", "Top heading marker", {
    type: "create-rect",
    x: margin,
    y: round(h * 0.06),
    width: round(w * 0.09),
    height: Math.max(8, round(h * 0.009)),
    radius: 999,
    fill: spec.accent,
    name: "Accent bar",
  });

  push(drafts, "Add background orb", "Soft accent circle", {
    type: "create-ellipse",
    x: round(w - w * 0.42),
    y: round(h * 0.09),
    width: round(w * 0.48),
    height: round(w * 0.48),
    fill: spec.accent,
    opacity: spec.dark ? 0.22 : 0.16,
    name: "Accent orb",
  });

  push(drafts, "Add badge circle", "Secondary accent shape", {
    type: "create-ellipse",
    x: round(w - w * 0.24),
    y: round(h * 0.21),
    width: round(w * 0.17),
    height: round(w * 0.17),
    fill: spec.secondary,
    opacity: 0.95,
    name: "Badge circle",
  });

  const titleY = round(h * (spec.kind === "flyer" ? 0.25 : 0.26));
  const lineHeight = 1.04;
  const baseTitle = clamp(round(w * 0.1), 44, 124);
  const titleSize = fitFontSize(
    spec.title,
    contentWidth,
    baseTitle,
    round(h * 0.34),
    lineHeight,
    32,
  );
  const titleHeight = estimateTextHeight(
    spec.title,
    contentWidth,
    titleSize,
    lineHeight,
    0.6,
  );

  push(drafts, "Add title", `“${spec.title}”`, {
    ...textAction(spec.title, margin, titleY, {
      width: contentWidth,
      fontSize: titleSize,
      fill: spec.text,
      name: "Title",
      fontWeight: 700,
      lineHeight,
    }),
  });

  const subtitleY = round(titleY + titleHeight + h * 0.03);
  const subtitleWidth = round(contentWidth * (hasCode ? 0.76 : 0.9));
  const subtitleSize = clamp(round(w * 0.029), 17, 36);
  const subtitleHeight = estimateTextHeight(
    spec.subtitle,
    subtitleWidth,
    subtitleSize,
    1.38,
  );

  push(drafts, "Add subtitle", `“${spec.subtitle}”`, {
    ...textAction(spec.subtitle, margin, subtitleY, {
      width: subtitleWidth,
      fontSize: subtitleSize,
      fill: spec.muted,
      name: "Subtitle",
      lineHeight: 1.38,
    }),
  });

  if (spec.cta) {
    const dividerY = round(subtitleY + subtitleHeight + h * 0.045);
    push(drafts, "Add divider", "Short accent rule above call to action", {
      type: "create-rect",
      x: margin,
      y: dividerY,
      width: round(w * 0.085),
      height: Math.max(5, round(h * 0.005)),
      radius: 999,
      fill: spec.accent,
      name: "Divider",
    });

    const buttonWidth = clamp(round(w * 0.25), 190, 330);
    const buttonHeight = clamp(round(h * 0.05), 52, 82);
    const buttonY = round(dividerY + h * 0.05);
    const buttonTextSize = clamp(round(buttonHeight * 0.33), 15, 25);

    if (buttonY + buttonHeight < h - margin) {
      push(drafts, "Add call-to-action button", `“${spec.cta}”`, {
        type: "create-rect",
        x: margin,
        y: buttonY,
        width: buttonWidth,
        height: buttonHeight,
        radius: 999,
        fill: spec.accent,
        name: "CTA button",
      });

      push(drafts, "Add button label", `“${spec.cta}”`, {
        ...textAction(spec.cta, margin, round(buttonY + buttonHeight / 2 - buttonTextSize * 0.72), {
          width: buttonWidth,
          fontSize: buttonTextSize,
          fill: isDarkColor(spec.accent) ? "#ffffff" : "#0f172a",
          name: "CTA label",
          fontWeight: 700,
          align: "center",
        }),
      });
    }
  }

  if (hasCode) {
    const codeSize = clamp(round(w * 0.14), 118, 190);
    const codeX = round(w - margin - codeSize);
    const codeY = round(h - margin - codeSize);
    drafts.push(...codeTasks(spec, codeX, codeY, codeSize));
  }

  return drafts;
}

function invitationLayout(spec: DesignSpec): AgentDraft[] {
  const { width: w, height: h } = spec;
  const drafts: AgentDraft[] = [];
  const margin = round(w * 0.07);
  const inset = round(w * 0.04);
  const line = mixHex(spec.accent, spec.background, 0.25);

  push(drafts, "Set page", `${w} × ${h} px · ${spec.background} background`, {
    type: "set-page",
    width: w,
    height: h,
    background: spec.background,
  });

  for (const [name, x1, y1, x2, y2] of [
    ["Frame top", inset, inset, w - inset, inset],
    ["Frame bottom", inset, h - inset, w - inset, h - inset],
    ["Frame left", inset, inset, inset, h - inset],
    ["Frame right", w - inset, inset, w - inset, h - inset],
  ] as const) {
    push(drafts, `Add ${name.toLowerCase()}`, "Fine accent frame", {
      type: "create-line",
      x1: round(x1),
      y1: round(y1),
      x2: round(x2),
      y2: round(y2),
      stroke: line,
      strokeWidth: 2,
      name,
    });
  }

  push(drafts, "Add background orb", "Soft accent circle", {
    type: "create-ellipse",
    x: round(w - margin - w * 0.22),
    y: round(margin + h * 0.04),
    width: round(w * 0.28),
    height: round(w * 0.28),
    fill: spec.accent,
    opacity: 0.14,
    name: "Accent orb",
  });

  push(drafts, "Add top ornament", "Small accent pill", {
    type: "create-rect",
    x: round((w - w * 0.09) / 2),
    y: round(h * 0.15),
    width: round(w * 0.09),
    height: Math.max(5, round(h * 0.006)),
    radius: 999,
    fill: spec.accent,
    name: "Top ornament",
  });

  const contentWidth = w - margin * 2;
  const lineHeight = 1.08;
  const baseTitle = clamp(round(w * 0.09), 42, 108);
  const titleSize = fitFontSize(
    spec.title,
    contentWidth,
    baseTitle,
    round(h * 0.27),
    lineHeight,
    32,
  );
  const titleHeight = estimateTextHeight(
    spec.title,
    contentWidth,
    titleSize,
    lineHeight,
    0.6,
  );
  const titleY = round(h * 0.24);

  push(drafts, "Add title", `“${spec.title}”`, {
    ...textAction(spec.title, margin, titleY, {
      width: contentWidth,
      fontSize: titleSize,
      fill: spec.text,
      name: "Title",
      fontWeight: 700,
      fontFamily: SERIF_FONT,
      align: "center",
      lineHeight,
    }),
  });

  const dividerY = round(titleY + titleHeight + h * 0.035);
  push(drafts, "Add divider", "Centered accent rule", {
    type: "create-rect",
    x: round((w - w * 0.1) / 2),
    y: dividerY,
    width: round(w * 0.1),
    height: Math.max(4, round(h * 0.004)),
    radius: 999,
    fill: spec.accent,
    name: "Divider",
  });

  const subtitleY = round(dividerY + h * 0.05);
  const subtitleWidth = round(contentWidth * 0.82);
  const subtitleX = round((w - subtitleWidth) / 2);
  const subtitleSize = clamp(round(w * 0.028), 18, 34);
  const subtitleHeight = estimateTextHeight(
    spec.subtitle,
    subtitleWidth,
    subtitleSize,
    1.42,
  );

  push(drafts, "Add subtitle", `“${spec.subtitle}”`, {
    ...textAction(spec.subtitle, subtitleX, subtitleY, {
      width: subtitleWidth,
      fontSize: subtitleSize,
      fill: spec.muted,
      name: "Subtitle",
      align: "center",
      lineHeight: 1.42,
    }),
  });

  if (spec.cta) {
    const buttonWidth = clamp(round(w * 0.27), 190, 310);
    const buttonHeight = clamp(round(h * 0.052), 52, 76);
    const buttonX = round((w - buttonWidth) / 2);
    const buttonY = round(subtitleY + subtitleHeight + h * 0.06);
    const buttonTextSize = clamp(round(buttonHeight * 0.31), 15, 23);
    push(drafts, "Add call-to-action button", `“${spec.cta}”`, {
      type: "create-rect",
      x: buttonX,
      y: buttonY,
      width: buttonWidth,
      height: buttonHeight,
      radius: 999,
      fill: spec.accent,
      name: "CTA button",
    });
    push(drafts, "Add button label", `“${spec.cta}”`, {
      ...textAction(spec.cta, buttonX, round(buttonY + buttonHeight / 2 - buttonTextSize * 0.72), {
        width: buttonWidth,
        fontSize: buttonTextSize,
        fill: isDarkColor(spec.accent) ? "#ffffff" : "#0f172a",
        name: "CTA label",
        fontWeight: 700,
        align: "center",
      }),
    });
  }

  if (spec.wantsQr || spec.wantsBarcode) {
    const codeSize = clamp(round(w * 0.13), 110, 170);
    const codeX = round((w - codeSize) / 2);
    const codeY = round(h - margin - codeSize - h * 0.02);
    drafts.push(...codeTasks(spec, codeX, codeY, codeSize));
  }

  return drafts;
}

function squareOrStoryLayout(spec: DesignSpec, tall: boolean): AgentDraft[] {
  const { width: w, height: h } = spec;
  const drafts: AgentDraft[] = [];
  const margin = round(w * 0.085);
  const contentWidth = w - margin * 2;

  push(drafts, "Set page", `${w} × ${h} px · ${spec.background} background`, {
    type: "set-page",
    width: w,
    height: h,
    background: spec.background,
  });

  push(drafts, "Add accent orb", "Large soft circle behind the headline", {
    type: "create-ellipse",
    x: round(-w * 0.2),
    y: tall ? round(h * 0.3) : round(h * 0.5),
    width: round(w * 0.72),
    height: round(w * 0.72),
    fill: spec.accent,
    opacity: spec.dark ? 0.22 : 0.16,
    name: "Accent orb",
  });

  push(drafts, "Add corner shape", "Bold corner circle", {
    type: "create-ellipse",
    x: round(w * 0.64),
    y: round(tall ? -w * 0.13 : -w * 0.16),
    width: round(w * 0.52),
    height: round(w * 0.52),
    fill: spec.secondary,
    opacity: 0.92,
    name: "Corner shape",
  });

  push(drafts, "Add top marker", "Short accent pill", {
    type: "create-rect",
    x: round((w - w * 0.075) / 2),
    y: round(tall ? h * 0.08 : h * 0.1),
    width: round(w * 0.075),
    height: max8(round(w * 0.008)),
    radius: 999,
    fill: spec.accent,
    name: "Accent bar",
  });

  const lineHeight = 1.03;
  const titleY = round(h * (tall ? 0.32 : 0.28));
  const baseTitle = tall ? clamp(round(w * 0.115), 48, 132) : clamp(round(w * 0.1), 42, 116);
  const titleSize = fitFontSize(
    spec.title,
    contentWidth,
    baseTitle,
    round(h * (tall ? 0.25 : 0.3)),
    lineHeight,
    32,
  );
  const titleHeight = estimateTextHeight(
    spec.title,
    contentWidth,
    titleSize,
    lineHeight,
    0.6,
  );

  push(drafts, "Add title", `“${spec.title}”`, {
    ...textAction(spec.title, margin, titleY, {
      width: contentWidth,
      fontSize: titleSize,
      fill: spec.text,
      name: "Title",
      fontWeight: 800,
      align: "center",
      lineHeight,
    }),
  });

  const subtitleY = round(titleY + titleHeight + h * (tall ? 0.02 : 0.03));
  const subtitleWidth = round(contentWidth * 0.86);
  const subtitleX = round((w - subtitleWidth) / 2);
  const subtitleSize = clamp(round(w * 0.03), 17, 36);
  const subtitleHeight = estimateTextHeight(
    spec.subtitle,
    subtitleWidth,
    subtitleSize,
    1.4,
  );

  push(drafts, "Add subtitle", `“${spec.subtitle}”`, {
    ...textAction(spec.subtitle, subtitleX, subtitleY, {
      width: subtitleWidth,
      fontSize: subtitleSize,
      fill: spec.muted,
      name: "Subtitle",
      align: "center",
      lineHeight: 1.4,
    }),
  });

  if (spec.cta) {
    const buttonWidth = clamp(round(w * 0.28), 190, 320);
    const buttonHeight = clamp(round(h * (tall ? 0.045 : 0.068)), 52, 84);
    const buttonX = round((w - buttonWidth) / 2);
    const buttonY = round(subtitleY + subtitleHeight + h * (tall ? 0.045 : 0.055));
    const buttonTextSize = clamp(round(buttonHeight * 0.32), 15, 24);

    push(drafts, "Add call-to-action button", `“${spec.cta}”`, {
      type: "create-rect",
      x: buttonX,
      y: buttonY,
      width: buttonWidth,
      height: buttonHeight,
      radius: 999,
      fill: spec.accent,
      name: "CTA button",
    });

    push(drafts, "Add button label", `“${spec.cta}”`, {
      ...textAction(spec.cta, buttonX, round(buttonY + buttonHeight / 2 - buttonTextSize * 0.72), {
        width: buttonWidth,
        fontSize: buttonTextSize,
        fill: isDarkColor(spec.accent) ? "#ffffff" : "#0f172a",
        name: "CTA label",
        fontWeight: 700,
        align: "center",
      }),
    });
  }

  if (spec.wantsQr || spec.wantsBarcode) {
    const codeSize = clamp(round(w * 0.15), 118, 170);
    const codeX = round(w - margin - codeSize);
    const codeY = round(h - margin - codeSize - (tall ? h * 0.02 : 0));
    drafts.push(...codeTasks(spec, codeX, codeY, codeSize));
  }

  return drafts;
}

function max8(value: number): number {
  return Math.max(6, value);
}

function bannerLayout(spec: DesignSpec): AgentDraft[] {
  const { width: w, height: h } = spec;
  const drafts: AgentDraft[] = [];
  const margin = round(w * 0.06);
  const textWidth = round(w * 0.54);

  push(drafts, "Set page", `${w} × ${h} px · ${spec.background} background`, {
    type: "set-page",
    width: w,
    height: h,
    background: spec.background,
  });

  push(drafts, "Add accent circle", "Large circle anchoring the right side", {
    type: "create-ellipse",
    x: round(w - h * 0.9),
    y: round(-h * 0.25),
    width: round(h * 0.92),
    height: round(h * 0.92),
    fill: spec.accent,
    opacity: 0.92,
    name: "Accent circle",
  });

  push(drafts, "Add secondary circle", "Small accent detail", {
    type: "create-ellipse",
    x: round(w - margin - h * 0.34),
    y: round(h * 0.56),
    width: round(h * 0.38),
    height: round(h * 0.38),
    fill: spec.secondary,
    opacity: 0.95,
    name: "Secondary circle",
  });

  push(drafts, "Add accent bar", "Heading marker", {
    type: "create-rect",
    x: margin,
    y: round(h * 0.16),
    width: round(w * 0.055),
    height: Math.max(6, round(h * 0.014)),
    radius: 999,
    fill: spec.accent,
    name: "Accent bar",
  });

  const titleY = round(h * 0.25);
  const lineHeight = 1.04;
  const titleSize = fitFontSize(
    spec.title,
    textWidth,
    clamp(round(h * 0.135), 38, 88),
    round(h * 0.42),
    lineHeight,
    30,
  );
  const titleHeight = estimateTextHeight(
    spec.title,
    textWidth,
    titleSize,
    lineHeight,
    0.6,
  );

  push(drafts, "Add title", `“${spec.title}”`, {
    ...textAction(spec.title, margin, titleY, {
      width: textWidth,
      fontSize: titleSize,
      fill: spec.text,
      name: "Title",
      fontWeight: 800,
      lineHeight,
    }),
  });

  const subtitleY = round(titleY + titleHeight + h * 0.03);
  const subtitleSize = clamp(round(h * 0.047), 16, 30);
  const subtitleHeight = estimateTextHeight(
    spec.subtitle,
    textWidth,
    subtitleSize,
    1.38,
  );

  push(drafts, "Add subtitle", `“${spec.subtitle}”`, {
    ...textAction(spec.subtitle, margin, subtitleY, {
      width: round(textWidth * 0.9),
      fontSize: subtitleSize,
      fill: spec.muted,
      name: "Subtitle",
      lineHeight: 1.38,
    }),
  });

  if (spec.cta) {
    const buttonWidth = clamp(round(w * 0.19), 170, 250);
    const buttonHeight = clamp(round(h * 0.105), 46, 68);
    const buttonY = round(Math.min(subtitleY + subtitleHeight + h * 0.055, h - margin - buttonHeight));
    const buttonTextSize = clamp(round(buttonHeight * 0.33), 14, 22);

    push(drafts, "Add call-to-action button", `“${spec.cta}”`, {
      type: "create-rect",
      x: margin,
      y: buttonY,
      width: buttonWidth,
      height: buttonHeight,
      radius: 999,
      fill: spec.accent,
      name: "CTA button",
    });

    push(drafts, "Add button label", `“${spec.cta}”`, {
      ...textAction(spec.cta, margin, round(buttonY + buttonHeight / 2 - buttonTextSize * 0.72), {
        width: buttonWidth,
        fontSize: buttonTextSize,
        fill: isDarkColor(spec.accent) ? "#ffffff" : "#0f172a",
        name: "CTA label",
        fontWeight: 700,
        align: "center",
      }),
    });
  }

  if (spec.wantsQr || spec.wantsBarcode) {
    const codeSize = clamp(round(h * 0.28), 100, 160);
    const codeX = round(w - margin - codeSize);
    const codeY = round(h - margin - codeSize);
    drafts.push(...codeTasks(spec, codeX, codeY, codeSize));
  }

  return drafts;
}

function landscapeCardLayout(spec: DesignSpec, business: boolean): AgentDraft[] {
  const { width: w, height: h } = spec;
  const drafts: AgentDraft[] = [];
  const margin = round(w * 0.085);
  const hasCode = spec.wantsQr || spec.wantsBarcode;
  const textWidth = round(w * (hasCode ? 0.52 : 0.72));

  push(drafts, "Set page", `${w} × ${h} px · ${spec.background} background`, {
    type: "set-page",
    width: w,
    height: h,
    background: spec.background,
  });

  push(drafts, "Add accent edge", "Bold color strip", {
    type: "create-rect",
    x: 0,
    y: 0,
    width: round(w * 0.034),
    height: h,
    radius: 0,
    fill: spec.accent,
    name: "Accent edge",
  });

  push(drafts, "Add accent orb", "Soft corner circle", {
    type: "create-ellipse",
    x: round(w - h * 0.5),
    y: round(-h * 0.16),
    width: round(h * 0.52),
    height: round(h * 0.52),
    fill: spec.accent,
    opacity: 0.15,
    name: "Accent orb",
  });

  const lineHeight = 1.06;
  const titleY = business ? round(h * 0.27) : round(h * 0.24);
  const titleSize = fitFontSize(
    spec.title,
    textWidth,
    clamp(round(h * (business ? 0.115 : 0.12)), 34, 82),
    round(h * 0.34),
    lineHeight,
    28,
  );
  const titleHeight = estimateTextHeight(
    spec.title,
    textWidth,
    titleSize,
    lineHeight,
    0.6,
  );

  push(drafts, business ? "Add name" : "Add title", `“${spec.title}”`, {
    ...textAction(spec.title, margin, titleY, {
      width: textWidth,
      fontSize: titleSize,
      fill: spec.text,
      name: business ? "Name" : "Title",
      fontWeight: 700,
      fontFamily: business ? SANS_FONT : SERIF_FONT,
      lineHeight,
    }),
  });

  const subtitleY = round(titleY + titleHeight + h * 0.035);
  const subtitleSize = clamp(round(h * 0.05), 17, 31);
  const subtitleHeight = estimateTextHeight(
    spec.subtitle,
    textWidth,
    subtitleSize,
    1.35,
  );

  push(drafts, "Add subtitle", `“${spec.subtitle}”`, {
    ...textAction(spec.subtitle, margin, subtitleY, {
      width: textWidth,
      fontSize: subtitleSize,
      fill: business ? spec.accent : spec.muted,
      name: business ? "Role" : "Subtitle",
      fontWeight: business ? 600 : 400,
      lineHeight: 1.35,
    }),
  });

  let cursorY = round(subtitleY + subtitleHeight + h * 0.05);
  if (business) {
    push(drafts, "Add divider", "Short accent rule", {
      type: "create-rect",
      x: margin,
      y: cursorY,
      width: round(w * 0.06),
      height: Math.max(4, round(h * 0.008)),
      radius: 999,
      fill: spec.accent,
      name: "Divider",
    });
    cursorY = round(cursorY + h * 0.055);

    push(drafts, "Add contact details", "Editable email, phone and website", {
      ...textAction(spec.contact, margin, cursorY, {
        width: textWidth,
        fontSize: clamp(round(h * 0.036), 14, 22),
        fill: spec.muted,
        name: "Contact",
      }),
    });
  } else if (spec.cta) {
    const buttonWidth = clamp(round(w * 0.22), 180, 270);
    const buttonHeight = clamp(round(h * 0.11), 46, 68);
    const buttonY = round(Math.min(cursorY, h - margin - buttonHeight));
    const buttonTextSize = clamp(round(buttonHeight * 0.32), 14, 22);

    push(drafts, "Add call-to-action button", `“${spec.cta}”`, {
      type: "create-rect",
      x: margin,
      y: buttonY,
      width: buttonWidth,
      height: buttonHeight,
      radius: 999,
      fill: spec.accent,
      name: "CTA button",
    });
    push(drafts, "Add button label", `“${spec.cta}”`, {
      ...textAction(spec.cta, margin, round(buttonY + buttonHeight / 2 - buttonTextSize * 0.72), {
        width: buttonWidth,
        fontSize: buttonTextSize,
        fill: isDarkColor(spec.accent) ? "#ffffff" : "#0f172a",
        name: "CTA label",
        fontWeight: 700,
        align: "center",
      }),
    });
  }

  if (hasCode) {
    const codeSize = clamp(round(h * 0.3), 100, 170);
    const codeX = round(w - margin - codeSize);
    const codeY = business
      ? round(h * 0.5 - codeSize / 2)
      : round(h * 0.5 - codeSize / 2);
    drafts.push(...codeTasks(spec, codeX, codeY, codeSize));
  }

  return drafts;
}

/** Builds a complete composite design plan, or null for non-design prompts. */
export function buildDesignPlan(
  prompt: string,
  context: AgentContext,
  approvedBrief?: DesignBrief | null,
): AgentPlan | null {
  void context;
  const kind = approvedBrief?.kind ?? isCompositeDesignPrompt(prompt);
  if (!kind) return null;

  const { width, height } = approvedBrief
    ? { width: approvedBrief.width, height: approvedBrief.height }
    : resolveSize(prompt, kind);
  const palette = approvedBrief
    ? {
        background: approvedBrief.background,
        accent: approvedBrief.accent,
        secondary: mixHex(
          approvedBrief.accent,
          isDarkColor(approvedBrief.background) ? "#ffffff" : "#000000",
          0.28,
        ),
      }
    : resolveDesignPalette(prompt, kind);
  const { background, accent, secondary } = palette;
  const dark = isDarkColor(background);

  const rawTitle = extractTitle(prompt, kind);
  const quotedTitle = extractQuoted(prompt).some(
    (value) => value === rawTitle.title && !/^https?:\/\//i.test(value),
  );
  const title =
    approvedBrief?.title ?? formatTitle(rawTitle.title, quotedTitle, kind);
  const subtitle = approvedBrief
    ? approvedBrief.subtitle
    : extractSubtitle(prompt, kind, rawTitle.title);
  const cta = approvedBrief
    ? approvedBrief.cta
    : extractCta(prompt) ?? DEFAULT_CTAS[kind];
  const wantsQr =
    /\bqr(?:\s*codes?)?s?\b/i.test(prompt) || /\bscan\s+(?:to|me|this|for)\b/i.test(prompt);
  const wantsBarcode = /\bbarcodes?\b/i.test(prompt);
  const barcode = extractBarcode(prompt);
  const notes: string[] = [];
  if (barcode.note) notes.push(barcode.note);

  const spec: DesignSpec = {
    kind,
    width,
    height,
    title,
    subtitle,
    cta,
    background,
    accent,
    secondary,
    text: dark ? "#f8fafc" : "#0f172a",
    muted: mixHex(dark ? "#f8fafc" : "#0f172a", background, 0.38),
    dark,
    sansFont: SANS_FONT,
    serifFont: SERIF_FONT,
    wantsQr,
    qrData: extractQrData(prompt),
    wantsBarcode,
    barcodeData: barcode.data,
    barcodeFormat: barcode.format,
    contact: extractContact(prompt),
  };

  let drafts: AgentDraft[];
  if (kind === "invitation") {
    drafts = invitationLayout(spec);
  } else if (kind === "social" || kind === "story") {
    drafts = squareOrStoryLayout(spec, kind === "story");
  } else if (kind === "banner") {
    drafts = bannerLayout(spec);
  } else if (kind === "card" || kind === "business") {
    drafts = landscapeCardLayout(spec, kind === "business");
  } else {
    drafts = posterLayout(spec);
  }

  // An approved brief can intentionally clear the subtitle, so drop the empty
  // text layer instead of adding a blank row to the design.
  drafts = drafts.filter(
    (draft) =>
      !(draft.action.type === "create-text" && !draft.action.text.trim()),
  );

  if (drafts.length > 0) {
    push(drafts, "Group design layers", "Keep the generated layout together", {
      type: "group",
      target: { kind: "created" },
    });
  }

  const tasks = drafts.slice(0, 24).map((draft, index) => ({
    id: `task-${index + 1}`,
    ...draft,
  }));

  const label = kind === "business" ? "business card" : kind === "social" ? "social post" : kind;
  return {
    summary: `Design a ${label}: ${title} (${width} × ${height} px)`,
    tasks,
    ...(notes.length > 0 ? { notes } : {}),
    source: "local",
  };
}
