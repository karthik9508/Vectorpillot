/**
 * Stage 1–3 of the AI design pipeline: intent analysis, category
 * classification and structured brief/content extraction.
 *
 * Every extractor here is deterministic and conservative. User-supplied facts
 * (dates, times, venues, prices, contact details, menu items) are preserved
 * verbatim; missing facts become clearly editable placeholders rather than
 * invented values.
 */

import { encodeBarcode, validateQrContent } from "@/lib/editor/codes";
import { MAX_PAGE_SIZE, MIN_PAGE_SIZE } from "@/lib/editor/page-presets";
import type { BarcodeFormat, TextAlign } from "@/lib/editor/types";
import {
  DESIGN_BRIEF_LIMITS,
  type DesignBrief,
  type DesignKind,
  type DesignStyle,
} from "./brief";
import { STYLE_PROFILES, suggestPalette } from "./design-system";
import {
  colorAfterStylePreposition,
  extractBackgroundColor,
  extractQuoted,
  listColors,
  mixHex,
  parseDimensions,
  stripColorNoise,
  titleCaseWords,
} from "./planner-shared";

export type TextLanguage = "en" | "ta" | "mixed";

export type FactKind =
  | "date"
  | "time"
  | "venue"
  | "address"
  | "price"
  | "offer"
  | "size"
  | "custom"
  | "recipient"
  | "menu";

export type PromptFact = {
  kind: FactKind;
  value: string;
  label?: string;
  index: number;
};

export type QrIntent = {
  data: string;
  placeholder: boolean;
};

export type BarcodeIntent = {
  format: BarcodeFormat;
  data: string;
  placeholder: boolean;
};

export type DesignIntent = {
  prompt: string;
  kind: DesignKind;
  language: TextLanguage;
  width: number;
  height: number;
  style: DesignStyle;
  background: string;
  accent: string;
  explicitBackground: boolean;
  explicitAccent: boolean;
  title: string;
  titleFromPrompt: boolean;
  subtitle: string;
  subtitleFromPrompt: boolean;
  cta: string;
  ctaFromPrompt: boolean;
  facts: PromptFact[];
  details: string[];
  contact: string;
  contactParts: string[];
  hashtags: string[];
  socialHandle: string | null;
  recipient: string | null;
  menuItems: string[];
  wantsQr: boolean;
  qr: QrIntent | null;
  wantsBarcode: boolean;
  barcode: BarcodeIntent | null;
  barcodeNote?: string;
  wantsImage: boolean;
  imagePrompt: string | null;
  placeholderNotes: string[];
};

const DEFAULT_SIZES: Record<DesignKind, { width: number; height: number }> = {
  poster: { width: 1200, height: 1600 },
  flyer: { width: 794, height: 1123 },
  social: { width: 1080, height: 1080 },
  story: { width: 1080, height: 1920 },
  banner: { width: 1200, height: 630 },
  invitation: { width: 1080, height: 1350 },
  card: { width: 1050, height: 600 },
  business: { width: 1050, height: 600 },
  wedding: { width: 1080, height: 1350 },
  birthday: { width: 1080, height: 1350 },
  event: { width: 1200, height: 1600 },
  product: { width: 1080, height: 1080 },
  label: { width: 800, height: 800 },
  packaging: { width: 1000, height: 1400 },
  menu: { width: 794, height: 1123 },
  certificate: { width: 1123, height: 794 },
  announcement: { width: 1080, height: 1080 },
  custom: { width: 1080, height: 1080 },
};

const DEFAULT_TITLES: Record<DesignKind, string> = {
  poster: "[Headline]",
  flyer: "[Event Headline]",
  social: "[Headline]",
  story: "[Headline]",
  banner: "[Headline]",
  invitation: "You're Invited",
  card: "With Love",
  business: "[Your Name]",
  wedding: "[Couple Names]",
  birthday: "[Birthday Name]",
  event: "[Event Name]",
  product: "[Product Name]",
  label: "[Brand / Product Name]",
  packaging: "[Product Name]",
  menu: "Menu",
  certificate: "[Certificate Title]",
  announcement: "[Announcement Headline]",
  custom: "[Headline]",
};

const DEFAULT_CTAS: Partial<Record<DesignKind, string>> = {
  invitation: "RSVP",
  wedding: "RSVP",
  birthday: "RSVP",
};

const PRESET_SIZES: { pattern: RegExp; width: number; height: number }[] = [
  { pattern: /\ba4\b/i, width: 794, height: 1123 },
  { pattern: /\ba3\b/i, width: 1123, height: 1587 },
  { pattern: /\ba5\b/i, width: 559, height: 794 },
  { pattern: /\b(?:us\s+)?letter\b/i, width: 816, height: 1056 },
  { pattern: /\b(?:us\s+)?legal\b/i, width: 816, height: 1344 },
  { pattern: /\b(?:hd|1920)\b/i, width: 1920, height: 1080 },
  { pattern: /\b4k\b/i, width: 3840, height: 2160 },
  { pattern: /\b(?:1080p|full\s+hd)\b/i, width: 1920, height: 1080 },
];

const GENERIC_ADJECTIVES = new Set([
  "a", "an", "the", "bold", "modern", "minimal", "minimalist", "clean",
  "beautiful", "simple", "elegant", "dark", "light", "vibrant", "colorful",
  "colourful", "new", "fresh", "stunning", "eye", "catching", "professional",
  "creative", "awesome", "nice", "cool", "cute", "corporate", "luxury",
  "premium", "playful", "fun", "festive", "vintage", "retro", "editorial",
  "stylish", "attractive", "custom", "customized", "unique", "product",
  "business", "corporate", "launch", "promotional", "promo", "social", "media",
  "square", "instagram", "vertical", "horizontal", "portrait", "landscape",
]);

const KIND_PATTERNS: { kind: DesignKind; pattern: RegExp }[] = [
  {
    kind: "business",
    pattern: /\bbusiness\s+cards?\b|\bvisiting\s+card\b|வணிக\s*அட்டை|பிசினஸ்\s*கார்டு/i,
  },
  {
    kind: "menu",
    pattern:
      /\b(?:restaurant|food|cafe|café|coffee\s+shop|bakery|bar|drinks?|dinner|lunch|breakfast|brunch|tasting)?\s*menu(?:\s+(?:design|board|card|layout))?\b|\bmenu\s+(?:design|for)\b|உணவு\s*பட்டியல்|மெனு/i,
  },
  {
    kind: "certificate",
    pattern:
      /\bcertificates?\b|\b(?:award|appreciation|completion|participation|excellence|merit)\s+certificate\b|\bcertificate\s+of\b|சான்றிதழ்/i,
  },
  {
    kind: "packaging",
    pattern:
      /\bpackaging(?:\s+(?:design|label|box|pouch|bag))?\b|\b(?:package|box|pouch|bottle|jar|pack)\s+design\b|\bdesign\s+(?:a|the)\s+(?:package|box|pouch|bottle|jar|pack)\b|பேக்கேஜிங்|பொதி\s*வடிவமைப்பு/i,
  },
  {
    kind: "label",
    pattern:
      /\b(?:product|bottle|jar|packaging|sticker|wine|cosmetic|food|beverage|tea|coffee|honey|oil|spice)\s+labels?\b|\blabel\s+design\b|\bdesign\s+(?:a|the)\s+label\b|\bproduct\s+label(?:ling)?\b|லேபிள்|சிட்டை/i,
  },
  {
    kind: "wedding",
    pattern:
      /\bwedding\s+(?:invitation|invite|card|stationery)\b|\b(?:shaadi|marriage|bridal)\s+(?:invitation|invite|card)\b|திருமண\s*(?:அழைப்பிதழ்|அழைப்பு|அட்டை)|கல்யாண\s*அழைப்பிதழ்/i,
  },
  {
    kind: "birthday",
    pattern:
      /\bbirthday\s+(?:invitation|invite|card|graphic|poster)\b|\bbday\s+(?:invitation|invite|card)\b|பிறந்தநாள்\s*(?:அழைப்பிதழ்|அழைப்பு|அட்டை|வாழ்த்து)/i,
  },
  {
    kind: "announcement",
    pattern:
      /\b(?:corporate|company|business|office|press|media|hiring|product|service|store|launch|public|official|special)?\s*announcement\b|\bpress\s+release\s+(?:graphic|poster|design|post)\b|\bwe(?:'|’)?re\s+hiring\b.*\b(?:poster|graphic|post|design)\b|அறிவிப்பு/i,
  },
  {
    kind: "event",
    pattern:
      /\bevent\s+(?:poster|flyer|banner|graphic|invite|invitation)\b|\b(?:concert|music|festival|conference|summit|workshop|party|gala|show|expo|sports|match|marathon|tech)\s+(?:poster|flyer|banner|graphic)\b|நிகழ்ச்சி\s*(?:சுவரொட்டி|அழைப்பிதழ்)/i,
  },
  {
    kind: "product",
    pattern:
      /\bproduct\s+(?:advertisement|advert|ad|poster|promo|promotion|launch|graphic|banner|social|post)\b|\b(?:advertisement|advert|ad)\s+for\b|\bpromo(?:tional)?\s+(?:poster|graphic|post|banner|flyer)\b|தயாரிப்பு\s*(?:விளம்பரம்|போஸ்டர்)/i,
  },
  {
    kind: "invitation",
    pattern: /\binvitations?\b|\binvite\b|அழைப்பிதழ்/i,
  },
  {
    kind: "story",
    pattern: /\b(?:instagram\s+|ig\s+|social\s+media\s+)?stor(?:y|ies)\b|ஸ்டோரி/i,
  },
  {
    kind: "social",
    pattern:
      /\b(?:instagram|insta|social(?:\s+media)?|square|facebook|linkedin|twitter|x)\s+(?:social\s+)?(?:post|graphic|image|creative|banner)\b|\bsocial\s+media\b|சமூக\s*ஊடக\s*(?:பதிவு|வடிவமைப்பு)/i,
  },
  {
    kind: "banner",
    pattern:
      /\bbanners?\b|\b(?:youtube|facebook|linkedin|web|website|email|profile)\s+(?:cover|banner|header)\b|பேனர்/i,
  },
  {
    kind: "card",
    pattern:
      /\b(?:greeting|holiday|christmas|new\s+year|thank\s+you|diwali|pongal|eid|rakhi|festival)\s+cards?\b|\bgreeting\s+card\b|வாழ்த்து\s*அட்டை/i,
  },
  { kind: "flyer", pattern: /\bflyers?\b|\bleaflets?\b|துண்டுப்பிரசுரம்|ஃபிளையர்/i },
  { kind: "poster", pattern: /\bposters?\b|சுவரொட்டி|போஸ்டர்/i },
  { kind: "custom", pattern: /\bcustom\s+(?:design|graphic|layout|visual|artwork)\b/i },
];

function detectKind(prompt: string): DesignKind | null {
  for (const item of KIND_PATTERNS) {
    if (item.pattern.test(prompt)) return item.kind;
  }
  if (
    /\b(?:design|graphic|layout|visual|creative)\b/i.test(prompt) ||
    /(?:உருவாக்கு|வடிவமை)/.test(prompt)
  ) {
    return "poster";
  }
  return null;
}

/** Returns null when the prompt is a plain edit command, not a new design. */
export function classifyDesignKind(prompt: string): DesignKind | null {
  const kind = detectKind(prompt);
  if (!kind) return null;
  const trimmed = prompt.trim();

  const newDesignNoun =
    /\b(?:poster|flyer|invitation|greeting\s+card|holiday\s+card|birthday\s+(?:card|invitation)|wedding\s+(?:card|invitation)|business\s+card|visiting\s+card|banner|story|social\s+post|menu|certificate|announcement|product\s+(?:ad|advertisement|label|poster)|packaging|label\s+design|event\s+poster)\b/i;

  if (/^(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:add|insert)\b/i.test(trimmed)) {
    return newDesignNoun.test(trimmed) ? kind : null;
  }

  if (
    /^(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:select|set|change|move|delete|remove|align|center|centre|group|ungroup|duplicate|copy|clone|hide|show|rename|retitle|name|fill|resize|scale|rotate|flip|edit|update|bring|send|put|take|switch|go|open|view|sort|reorder|distribute|space|nudge|shift|bold|italic|round|turn|make\s+(?:it|the|this|that|selected))\b/i.test(
      trimmed,
    )
  ) {
    return null;
  }
  return kind;
}

export function detectTextLanguage(text: string): TextLanguage {
  const hasTamil = /[\u0b80-\u0bff]/.test(text);
  const hasLatin = /[a-z]/i.test(text);
  if (hasTamil && hasLatin) return "mixed";
  if (hasTamil) return "ta";
  return "en";
}

/* -------------------------------------------------------------------------- */
/* Extraction helpers                                                         */
/* -------------------------------------------------------------------------- */

const COLOR_WORDS =
  "red|blue|green|black|white|cream|ivory|gold|golden|pink|rose|purple|violet|orange|yellow|teal|navy|maroon|brown|beige|gray|grey|silver|mint|coral|burgundy|peach|lavender|emerald|indigo|cyan|magenta|charcoal|pastel|neon|dark|light";

function cutAtDelimiters(value: string): string {
  const delimiter = new RegExp(
    `\\s+(?:with|using|featuring|plus|subtitle|tagline|cta|button|background|qr|barcode|in\\s+(?:#|${COLOR_WORDS}|a\\b|the\\b)|on\\s+(?:a\\b|the\\b|#|${COLOR_WORDS})|portrait|landscape|dark|light|minimal|modern|for\\s+(?:a|an|the)\\s+(?:\\d|event|sale|launch))\\b|[.,;](?=\\s|$)`,
    "i",
  );
  return value.split(delimiter)[0]?.replace(/^[\s\-–—:]+|[\s\-–—:]+$/g, "").trim() ?? "";
}

function cleanPhrase(value: string): string {
  return value
    .replace(/^[\s,;:.!?—–-]+|[\s,;:.!?—–-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function stripOuterQuotes(value: string): string {
  return value.replace(/^["“”'‘’]+|["“”'‘’]+$/g, "").trim();
}

function extractCta(prompt: string): string | null {
  // 1. Quoted button/CTA labels: 'with a "Shop now" button' or 'cta: "Buy"'.
  const quotedCta =
    /["“']([^"“”']{1,40})["”']\s*(?:as\s+(?:the\s+)?)?(?:button|cta|call\s+to\s+action)\b/i.exec(
      prompt,
    ) ??
    /\b(?:cta|call\s+to\s+action|button(?:\s+(?:label|text))?)\s*(?:saying|reading|text|label|that\s+says)\s*[:\-]?\s*["“']([^"“”']{1,40})["”']/i.exec(
      prompt,
    );
  if (quotedCta?.[1]) {
    const value = cleanPhrase(quotedCta[1]);
    if (value) return value.slice(0, DESIGN_BRIEF_LIMITS.cta);
  }

  // 2. Explicit labels: 'cta: Shop now', 'button label: Get started',
  //    'button that says Learn more'. A bare trailing 'button' matches nothing.
  const labelled =
    /\b(?:cta|call\s+to\s+action|button\s+(?:label|text|saying|reading|that\s+says))\s*[:\-]?\s*(.+)$/i.exec(
      prompt,
    );
  if (labelled?.[1]) {
    const quoted = extractQuoted(labelled[1]);
    if (quoted[0]) return quoted[0].slice(0, DESIGN_BRIEF_LIMITS.cta);
    const phrase = cutAtDelimiters(labelled[1])
      .split(/\s+(?:and|with|plus|qr|barcode)\b/i)[0];
    if (phrase && !/^(?:a|an|the)$/i.test(phrase)) {
      return stripOuterQuotes(cleanPhrase(phrase)).slice(0, DESIGN_BRIEF_LIMITS.cta);
    }
  }

  // 3. Words immediately before 'button'/'cta' in the same clause:
  //    'with a Shop now button' → 'Shop now', 'and a Get started button' → 'Get started'.
  const buttonWord = /\b(?:button|cta)\b/i.exec(prompt);
  if (buttonWord && buttonWord.index > 0) {
    const before = prompt.slice(0, buttonWord.index);
    const clause = before.split(/[.!?;\n]/).pop() ?? before;
    const segment =
      clause
        .split(/\s+(?:with|featuring|using|plus|and)\s+/i)
        .pop() ?? "";
    const candidate = stripOuterQuotes(
      cleanPhrase(segment.replace(/^(?:a|an|the|my|our|your)\s+/i, "")),
    );
    const words = candidate.split(/\s+/).filter(Boolean);
    const label =
      words.length > 4 ? words.slice(-4).join(" ") : words.join(" ");
    if (
      label &&
      label.length >= 2 &&
      label.length <= 40 &&
      !/^(?:a|an|the|call|action|cta|button|no|with|without)$/i.test(label) &&
      !/\b(?:design|create|make|poster|flyer|social\s+post|banner)\b/i.test(label)
    ) {
      return label.slice(0, DESIGN_BRIEF_LIMITS.cta);
    }
  }
  return null;
}

function isCtaQuote(prompt: string, value: string): boolean {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    `["“']${escaped}["”']?\\s+(?:button|cta)\\b|\\b(?:button|cta)\\b[^.!?]{0,24}["“']${escaped}["”']|\\b(?:button|cta)\\s+(?:saying|reading|label|text)?\\s*[:=-]?\\s*["“']${escaped}["”']`,
    "i",
  ).test(prompt);
}

function extractRecipient(prompt: string): string | null {
  const labelled =
    /\b(?:awarded\s+to|presented\s+to|in\s+honou?r\s+of|recipient|name\s+on\s+certificate)\s*[:\-]?\s*([^,.;\n]+)/i.exec(
      prompt,
    );
  if (!labelled) return null;
  const value = cleanPhrase(labelled[1]).replace(
    /\s+(?:for|on|at|with|by)\b.*$/i,
    "",
  );
  return value ? value.slice(0, 90) : null;
}

function extractTitle(
  prompt: string,
  kind: DesignKind,
  recipient: string | null,
): { title: string; fromPrompt: boolean } {
  if (kind === "certificate") {
    const certOf = /\bcertificate\s+of\s+([^,.;\n]+?)(?=\s+(?:awarded|presented|for|to|with|in)\b|[,.;\n]|$)/i.exec(
      prompt,
    );
    if (certOf) {
      const value = cleanPhrase(certOf[1]);
      if (value) {
        return {
          title: `Certificate of ${titleCaseWords(value)}`.slice(0, DESIGN_BRIEF_LIMITS.title),
          fromPrompt: true,
        };
      }
    }
  }

  const quoted = extractQuoted(prompt).filter(
    (value) =>
      !/^https?:\/\//i.test(value) &&
      !isCtaQuote(prompt, value) &&
      !/\b(?:qr|barcode)\b/i.test(value),
  );
  if (quoted[0]) {
    return { title: quoted[0].slice(0, DESIGN_BRIEF_LIMITS.title), fromPrompt: true };
  }

  const labelled =
    /\b(?:titled|title|headline|headlined|called|named|that\s+says|saying|reading)\s*[:=-]?\s*(.+)$/i.exec(
      prompt,
    );
  if (labelled) {
    const quotedLabel = extractQuoted(labelled[1]);
    if (quotedLabel[0]) {
      return {
        title: quotedLabel[0].slice(0, DESIGN_BRIEF_LIMITS.title),
        fromPrompt: true,
      };
    }
    const cut = cutAtDelimiters(labelled[1]);
    if (cut && !/^(?:a|an|the)$/i.test(cut)) {
      return { title: cut.slice(0, DESIGN_BRIEF_LIMITS.title), fromPrompt: true };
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
      if (name) return { title: name.slice(0, DESIGN_BRIEF_LIMITS.title), fromPrompt: true };
    }
  }

  if (kind === "certificate" && recipient) {
    return { title: DEFAULT_TITLES.certificate, fromPrompt: false };
  }

  const forSubject = /\b(?:for|about)\s+(.+)$/i.exec(prompt);
  if (forSubject) {
    let cut = cutAtDelimiters(forSubject[1]);
    cut = cut.replace(/^(?:a|an|the|my|our|your)\s+/i, "");
    if (cut && !/^(?:a|an|the|my|our|your)$/i.test(cut)) {
      return { title: cut.slice(0, DESIGN_BRIEF_LIMITS.title), fromPrompt: true };
    }
  }

  const beforeKind =
    /\b(?:a|an|the)\s+([a-z0-9\u0b80-\u0bff][a-z0-9\u0b80-\u0bff &'’-]{1,60}?)\s+(?:poster|flyer|social\s+post|instagram\s+post|story|banner|invitation|greeting\s+card|business\s+card|menu|certificate|announcement|label|packaging|card)\b/i.exec(
      prompt,
    );
  if (beforeKind) {
    const words = cleanPhrase(beforeKind[1])
      .split(/\s+/)
      .filter(
        (word) =>
          !GENERIC_ADJECTIVES.has(word.toLowerCase()) && !/^#/.test(word),
      );
    if (words.length > 0) {
      return {
        title: words.join(" ").slice(0, DESIGN_BRIEF_LIMITS.title),
        fromPrompt: true,
      };
    }
  }

  return { title: DEFAULT_TITLES[kind], fromPrompt: false };
}

function formatTitle(title: string, quotedOrRaw: boolean, kind: DesignKind): string {
  if (quotedOrRaw) return title;
  if (title.startsWith("[") || title === "Menu" || title.startsWith("Certificate")) {
    return title;
  }
  const cased = titleCaseWords(title);
  if (
    kind === "invitation" ||
    kind === "wedding" ||
    kind === "birthday" ||
    kind === "card" ||
    kind === "business" ||
    kind === "certificate" ||
    kind === "menu" ||
    kind === "label" ||
    kind === "packaging"
  ) {
    return cased;
  }
  return cased.toLocaleUpperCase();
}

function extractSubtitle(
  prompt: string,
  kind: DesignKind,
  title: string,
): string {
  const quoted = extractQuoted(prompt).filter(
    (value) =>
      value !== title &&
      !isCtaQuote(prompt, value) &&
      !/^https?:\/\//i.test(value) &&
      !/\b(?:qr|barcode)\b/i.test(value),
  );
  const labelled =
    /\b(?:subtitle|subhead|subheading|tagline|tag\s+line|description)\s*(?:saying|reading|text)?\s*[:\-]?\s*(.+)$/i.exec(
      prompt,
    );
  if (labelled) {
    const quotedLabel = extractQuoted(labelled[1]);
    if (quotedLabel[0]) return quotedLabel[0].slice(0, DESIGN_BRIEF_LIMITS.subtitle);
    const cut = cutAtDelimiters(labelled[1]).split(
      /\s+(?:and|with|plus|qr|barcode|cta|button)\b/i,
    )[0];
    if (cut) return cut.slice(0, DESIGN_BRIEF_LIMITS.subtitle);
  }

  const otherQuote = quoted.find((value) => value !== title);
  if (otherQuote) return otherQuote.slice(0, DESIGN_BRIEF_LIMITS.subtitle);

  if (kind === "business") {
    const roleMatch =
      /,\s*([^,.;]+?)(?=\s+(?:at|from|with|and|qr|barcode)\b|[,.;]|$)/i.exec(
        prompt,
      );
    if (roleMatch) {
      const role = cleanPhrase(roleMatch[1]).replace(/^(?:a|an|the)\s+/i, "");
      if (role && role.toLowerCase() !== title.toLowerCase()) {
        return role.slice(0, DESIGN_BRIEF_LIMITS.subtitle);
      }
    }
    return "[Role / Company]";
  }

  return "";
}

/* -------------------------------------------------------------------------- */
/* Fact extraction                                                            */
/* -------------------------------------------------------------------------- */

type LocatedValue = { value: string; index: number };

function collectMatches(text: string, pattern: RegExp, max = 4): LocatedValue[] {
  const found: LocatedValue[] = [];
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  const re = new RegExp(pattern.source, flags);
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) && found.length < max) {
    const value = cleanPhrase(match[0]);
    if (!value) continue;
    found.push({ value, index: match.index });
    if (match[0].length === 0) re.lastIndex += 1;
  }
  return found;
}

function overlapsEarlier(value: string, index: number, existing: LocatedValue[]): boolean {
  const end = index + value.length;
  return existing.some(
    (item) => index < item.index + item.value.length && end > item.index,
  );
}

function extractFacts(prompt: string, kind: DesignKind): {
  facts: PromptFact[];
  details: string[];
  recipient: string | null;
  menuItems: string[];
} {
  const facts: PromptFact[] = [];
  const recipient = kind === "certificate" ? extractRecipient(prompt) : null;
  const menuItems = extractMenuItems(prompt, kind);

  const labelledPatterns: {
    kind: FactKind;
    pattern: RegExp;
    label?: string;
  }[] = [
    { kind: "date", pattern: /\bdate\s*[:\-]\s*([^\n,.;]+)/i, label: "Date" },
    { kind: "time", pattern: /\btime\s*[:\-]\s*([^\n,.;]+)/i, label: "Time" },
    { kind: "venue", pattern: /\b(?:venue|location)\s*[:\-]\s*([^\n,.;]+)/i, label: "Venue" },
    { kind: "address", pattern: /\baddress\s*[:\-]\s*([^\n;]+)/i, label: "Address" },
  ];

  const labelled: LocatedValue[] = [];
  for (const item of labelledPatterns) {
    const match = item.pattern.exec(prompt);
    if (!match?.[1]) continue;
    const value = cleanPhrase(match[1]);
    if (!value) continue;
    const index = match.index;
    facts.push({ kind: item.kind, value, label: item.label, index });
    labelled.push({ value, index });
  }

  // Dates such as "12 November 2026", "Nov 12, 2026" or "12/11/2026".
  const month =
    "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
  const datePatterns = [
    new RegExp(
      `\\b(?:\\d{1,2}(?:st|nd|rd|th)?\\s+)?${month}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*\\d{2,4})?\\b`,
      "gi",
    ),
    new RegExp(
      `\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${month}\\.?(?:\\s+\\d{2,4})?\\b`,
      "gi",
    ),
    /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g,
  ];
  const dates: LocatedValue[] = [];
  for (const pattern of datePatterns) {
    for (const item of collectMatches(prompt, pattern)) {
      if (!overlapsEarlier(item.value, item.index, [...labelled, ...dates])) {
        dates.push(item);
      }
    }
  }
  for (const item of dates.slice(0, 2)) {
    facts.push({ kind: "date", value: item.value, label: "Date", index: item.index });
  }

  const times = collectMatches(
    prompt,
    /\b(?:at\s+)?\d{1,2}(?::\d{2})?(?:\s*[ap]\.?m\.?)(?:\s*[-–]\s*\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?)?\b/gi,
  );
  for (const item of times.slice(0, 2)) {
    const value = cleanPhrase(item.value.replace(/^at\s+/i, ""));
    if (value) facts.push({ kind: "time", value, label: "Time", index: item.index });
  }

  if (!labelled.some(() => facts.some((fact) => fact.kind === "venue"))) {
    const venueMatch =
      /\b(?:at|@)\s+((?:the\s+)?[A-Z][A-Za-z0-9'’&.-]*(?:\s+[A-Z][A-Za-z0-9'’&.-]*){0,5})(?=\s+(?:on|from|at|with|for|and|by|in)\b|[,.;\n]|$)/.exec(
        prompt,
      );
    if (venueMatch?.[1]) {
      const value = cleanPhrase(venueMatch[1]).replace(/^the\s+/i, "");
      if (
        value &&
        !/^(?:am|pm|the|a|an)$/i.test(value) &&
        !facts.some((fact) => fact.kind === "venue")
      ) {
        facts.push({ kind: "venue", value, label: "Venue", index: venueMatch.index });
      }
    }
  }

  if (!labelled.some(() => facts.some((fact) => fact.kind === "address"))) {
    const street =
      /\b\d{1,5}\s+[A-Za-z0-9.'’ -]{2,40}\b(?:Street|St\.?|Road|Rd\.?|Avenue|Ave\.?|Lane|Ln\.?|Boulevard|Blvd\.?|Nagar|Colony|Drive|Dr\.?|Way|Cross|Main)\b(?:,?\s*[A-Za-z .'-]{2,30})?/i.exec(
        prompt,
      );
    if (street?.[0]) {
      facts.push({
        kind: "address",
        value: cleanPhrase(street[0]),
        label: "Address",
        index: street.index,
      });
    }
  }

  const prices = collectMatches(
    prompt,
    /(?:₹|Rs\.?|INR|\$|€|£)\s?\d[\d,]*(?:\.\d{1,2})?|\b\d[\d,]*(?:\.\d{1,2})?\s?(?:INR|rupees?|rs\.?)\b/gi,
    3,
  );
  for (const item of prices) {
    const value = cleanPhrase(item.value);
    if (/\d/.test(value)) {
      facts.push({ kind: "price", value, label: "Price", index: item.index });
    }
  }

  // Product quantities/sizes such as "30ml", "500 g" or "1kg".
  const sizes = collectMatches(
    prompt,
    /\b\d+(?:\.\d+)?\s?(?:ml|mL|ML|fl\s?oz|kg|mg|gm|oz|l|g)\b/gi,
    2,
  );
  for (const item of sizes) {
    const value = cleanPhrase(item.value);
    if (value && !overlapsEarlier(value, item.index, [...prices, ...labelled])) {
      facts.push({ kind: "size", value, label: "Size", index: item.index });
    }
  }

  const offers = collectMatches(
    prompt,
    /\b\d{1,3}\s?%\s*(?:off|discount)\b|\bbuy\s+\d+\s+get\s+\d+(?:\s+free)?\b|\bfree\s+(?:entry|shipping|delivery|gift|consultation)\b/gi,
    2,
  );
  for (const item of offers) {
    facts.push({ kind: "offer", value: cleanPhrase(item.value), label: "Offer", index: item.index });
  }

  // Free-form details entered after "details:" / "info:" / "note:".
  const custom =
    /\b(?:details?|information|info|note|highlights?|includes?)\s*[:\-]\s*([^\n]+)$/i.exec(
      prompt,
    );
  if (custom?.[1]) {
    const value = cleanPhrase(
      custom[1].split(
        /\s+(?:and\s+)?(?:with\s+)?(?:a\s+)?(?:qr|barcode|cta|button)\b/i,
      )[0],
    );
    if (value && value.length >= 2) {
      facts.push({ kind: "custom", value: value.slice(0, 240), label: "", index: custom.index });
    }
  }

  if (recipient) {
    facts.push({
      kind: "recipient",
      value: recipient,
      label: "Awarded to",
      index: prompt.search(/\b(?:awarded\s+to|presented\s+to|in\s+honou?r\s+of|recipient)\b/i),
    });
  }

  if (menuItems.length > 0) {
    facts.push({
      kind: "menu",
      value: menuItems.join(" · "),
      label: "",
      index: prompt.search(/\b(?:menu|dishes|items|serves|serving|offerings)\b/i),
    });
  }

  facts.sort((a, b) => a.index - b.index);

  // Build readable detail lines without duplicating or inventing anything.
  const details: string[] = [];
  const date = facts.filter((fact) => fact.kind === "date").map((fact) => fact.value);
  const time = facts.filter((fact) => fact.kind === "time").map((fact) => fact.value);
  if (date.length > 0 || time.length > 0) {
    details.push([...new Set([...date, ...time])].join(" · "));
  }
  for (const fact of facts) {
    if (fact.kind === "date" || fact.kind === "time") continue;
    if (fact.kind === "menu") continue;
    const line = fact.kind === "recipient"
      ? `${fact.label}: ${fact.value}`
      : fact.value;
    if (line && !details.some((existing) => existing.includes(line))) {
      details.push(line);
    }
  }

  return { facts, details, recipient, menuItems };
}

function extractMenuItems(prompt: string, kind: DesignKind): string[] {
  if (kind !== "menu" && !/\b(?:dishes|menu\s+items|serves|serving|offerings)\b/i.test(prompt)) {
    return [];
  }
  const labelled =
    /\b(?:menu\s+items?|dishes|items|serves|serving|offerings|menu\s*[:=-])\s*[:\-]?\s*(.+)$/i.exec(
      prompt,
    );
  let raw = labelled?.[1] ?? "";
  if (!raw) {
    const withPart = /\bwith\s+(.+)$/i.exec(prompt);
    raw = withPart?.[1] ?? "";
  }
  raw = raw
    .split(
      /\s+(?:and\s+)?(?:a\s+|an\s+)?(?:qr(?:\s+code)?|barcode|cta|button|footer|in\s+(?:#|the|a)?\s*[a-z]+\s+(?:color|colour|theme|style)|on\s+(?:a\s+)?(?:#|dark|light|cream|white|black|navy|[a-z]+\s+background))\b/i,
    )[0]
    .replace(/\s+(?:details?|subtitle|tagline)\s*[:\-].*$/i, "")
    .trim();
  if (!raw) return [];

  const items = raw
    .split(/\s*(?:,|;|\n|·|\band\b)\s*/i)
    .map((item) => cleanPhrase(item.replace(/^(?:and|with|dishes?|items?)\s+/i, "")))
    .filter((item) => {
      if (item.length < 2 || item.length > 80) return false;
      if (
        /\b(?:button|cta|qr|barcode|serif|sans|style|theme|background|colou?r|font|minimal|modern|elegant|luxury|bold|vibrant|playful|festival|vintage|editorial|dark\s+(?:blue|green|red|grey|gray|purple)|light\s+(?:blue|green|pink|cream)|portrait|landscape|square|poster|flyer|menu\s+design)\b/i.test(
          item,
        )
      ) {
        return false;
      }
      return true;
    });

  return [...new Set(items)].slice(0, 12);
}

function extractContact(prompt: string): {
  contact: string;
  parts: string[];
  socialHandle: string | null;
  hashtags: string[];
  qrUrl: string | null;
} {
  const qrContext = /\bqr(?:\s+code)?s?\b|\bscan\s+(?:to|me|this|for)\b/i;
  const qrMatch = qrContext.exec(prompt);
  const qrZoneStart = qrMatch?.index ?? -1;

  const emails = collectMatches(prompt, /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, 2).map(
    (item) => item.value,
  );
  let rest = prompt.replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, " ");

  const urls = collectMatches(rest, /\bhttps?:\/\/[^\s,"'<>]+/gi, 3);
  const bareSites = collectMatches(
    rest.replace(/\bhttps?:\/\/[^\s,"'<>]+/gi, " "),
    /\b(?:www\.)?[a-z0-9-]+\.(?:com|studio|design|co|io|net|org|tech|shop|store|in)(?:\/[^\s,]*)?\b/gi,
    2,
  );

  let qrUrl: string | null = null;
  const siteParts: string[] = [];
  for (const url of [...urls, ...bareSites]) {
    const looksQrRelated =
      (qrZoneStart >= 0 &&
        url.index >= qrZoneStart &&
        url.index - qrZoneStart <= 120) ||
      /\bqr(?:\s+code)?\b/i.test(
        rest.slice(Math.max(0, url.index - 30), url.index),
      );
    // Bare domains inside email addresses were already removed.
    if (looksQrRelated && !qrUrl) {
      qrUrl = url.value.replace(/[).,;!]+$/, "");
      continue;
    }
    const cleaned = url.value.replace(/[).,;!]+$/, "");
    if (!siteParts.includes(cleaned) && siteParts.length < 1) siteParts.push(cleaned);
  }

  const phoneMatches = collectMatches(
    rest.replace(/[a-z0-9-]+\.(?:com|studio|design|co|io|net|org|tech|shop|store|in)\b/gi, " "),
    /(?:\+?\d[\d ()-]{7,}\d)/g,
    2,
  );
  const phones = phoneMatches
    .map((item) => cleanPhrase(item.value))
    .filter((value) => (value.match(/\d/g)?.length ?? 0) >= 8)
    .map((value) => value.replace(/\s{2,}/g, " "));
  if (phones[0]) {
    const phone = phones[0];
    rest = rest.replace(phone, " ");
  }

  const handleMatch = /(?:^|\s)@([a-z0-9._]{2,30})\b/i.exec(
    rest.replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, " "),
  );
  const socialHandle = handleMatch ? `@${handleMatch[1]}` : null;
  const hashtags = [
    ...new Set(
      [...prompt.matchAll(/(?:^|\s)(#[a-z0-9_][a-z0-9_-]{1,40})/gi)].map(
        (match) => match[1],
      ),
    ),
  ].slice(0, 5);

  const parts = [
    phones[0],
    emails[0],
    siteParts[0],
    socialHandle,
  ].filter((value): value is string => Boolean(value));

  return {
    contact: parts.join(" · "),
    parts,
    socialHandle,
    hashtags,
    qrUrl,
  };
}

function extractQr(prompt: string, kind: DesignKind, qrUrl: string | null): {
  wantsQr: boolean;
  qr: QrIntent | null;
} {
  const wantsQr =
    /\bqr(?:\s*codes?)?s?\b/i.test(prompt) ||
    /\bscan\s+(?:to|me|this|for)\b/i.test(prompt);
  if (!wantsQr) return { wantsQr: false, qr: null };

  let candidate: string | null = qrUrl;
  if (!candidate) {
    const phrase =
      /\bqr(?:\s+code)?s?\b[^.]*?\b(?:for|to|with|encoding|content|data|link)\s+([^\n]+)$/i.exec(
        prompt,
      );
    if (phrase) {
      const quoted = extractQuoted(phrase[1]);
      const raw = quoted[0] ?? cutAtDelimiters(phrase[1]);
      const cleaned = cleanPhrase(
        raw.replace(/\s+(?:in|with|using|at|size|color|colour)\b.*$/i, ""),
      );
      if (cleaned && validateQrContent(cleaned, "M") === null) candidate = cleaned;
    }
  }
  if (!candidate) {
    const quoted = extractQuoted(prompt).find(
      (value) => !/^https?:\/\//i.test(value) && /\.[a-z]{2,}/i.test(value),
    );
    if (quoted && validateQrContent(quoted, "M") === null) candidate = quoted;
  }
  if (candidate && validateQrContent(candidate, "M") !== null) candidate = null;

  if (!candidate) {
    return {
      wantsQr: true,
      qr: { data: "https://example.com", placeholder: true },
    };
  }
  void kind;
  return { wantsQr: true, qr: { data: candidate.slice(0, 300), placeholder: false } };
}

function extractBarcode(prompt: string): {
  wantsBarcode: boolean;
  barcode: BarcodeIntent | null;
  note?: string;
} {
  if (!/\bbarcodes?\b/i.test(prompt)) {
    return { wantsBarcode: false, barcode: null };
  }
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
    code128: "SAMPLE-0001",
    code39: "SAMPLE-0001",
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
      return {
        wantsBarcode: true,
        barcode: { format, data: candidate, placeholder: false },
      };
    }
  }

  return {
    wantsBarcode: true,
    barcode: { format, data: defaults[format], placeholder: true },
    ...(candidates.length > 0
      ? {
          note: `"${String(candidates[0]).slice(0, 60)}" is not valid for ${format.toUpperCase()}, so a clearly editable sample barcode value was used instead.`,
        }
      : {
          note: `No barcode value was provided, so a sample ${format.toUpperCase()} code was inserted — replace it with your real value.`,
        }),
  };
}

function extractImageIntent(
  prompt: string,
  kind: DesignKind,
  title: string,
): { wantsImage: boolean; imagePrompt: string | null } {
  const explicit =
    /\b(?:photo(?:graph)?|photorealistic|realistic|illustration|artwork|mascot|hero\s+image|background\s+image|product\s+(?:photo|shot|photography)|cover\s+image|picture\s+of|image\s+of|visual\s+of|showing)\b/i.test(
      prompt,
    ) ||
    /\b(?:create|add|include|generate|use)\s+(?:an?\s+)?(?:image|picture|illustration|artwork|photo|graphic)\b/i.test(
      prompt,
    );
  if (!explicit) return { wantsImage: false, imagePrompt: null };

  const subjectMatch =
    /\b(?:photo(?:graph)?|picture|image|illustration|artwork|visual|shot|mascot|drawing)\s+(?:of|showing|featuring)\s+([^,.;\n]+)/i.exec(
      prompt,
    ) ??
    /\b(?:with|including|featuring)\s+(?:an?\s+)?(?:photo(?:graph)?|picture|image|illustration|artwork|visual|mascot)\s+(?:of\s+)?([^,.;\n]+)/i.exec(
      prompt,
    );
  let subject = subjectMatch?.[1]
    ? cleanPhrase(
        subjectMatch[1]
          .replace(/\s+(?:in|with|using|at|on|for|as|that)\b.*$/i, "")
          .replace(/^(?:a|an|the)\s+/i, ""),
      )
    : "";
  subject = subject
    .replace(/\b(?:photo(?:graph)?|illustration|artwork|image|picture)\b/gi, "")
    .trim();
  if (!subject) {
    const cleanTitle = title.replace(/^\[|\]$/g, "");
    subject = cleanTitle && !cleanTitle.startsWith("Add ")
      ? cleanTitle
      : kind === "product" || kind === "label" || kind === "packaging"
        ? "the product"
        : "a tasteful abstract hero visual";
  }
  return { wantsImage: true, imagePrompt: subject.slice(0, 400) };
}

function resolveStyle(prompt: string): DesignStyle {
  if (/\b(?:luxury|premium|high[- ]end|glamou?r|gold\s+foil|black\s+gold)\b|ஆடம்பர|லக்சுரி/i.test(prompt)) {
    return "luxury";
  }
  if (/\b(?:vintage|retro|old[- ]school|classic|heritage|rustic|antique|sepia|retro\s+label)\b|பாரம்பரிய|வின்டேஜ்/i.test(prompt)) {
    return "vintage";
  }
  if (/\b(?:festival|festive|diwali|deepavali|pongal|christmas|eid|holi|navratri|durga\s+puja|onam|celebration|sankranti|ugadi)\b|பண்டிகை|தீபாவளி|பொங்கல்/i.test(prompt)) {
    return "festival";
  }
  if (/\b(?:editorial|magazine|newspaper|journal|lookbook|minimal\s+editorial|swiss)\b/i.test(prompt)) {
    return "editorial";
  }
  if (/\b(?:elegant|refined|classy|serif|wedding|romantic|bridal|invitation)\b|நேர்த்தியான|அழகான|திருமண/i.test(prompt)) {
    if (!/\b(?:fun|playful|cute|kids?)\b|வேடிக்கையான/i.test(prompt)) return "elegant";
  }
  if (/\b(?:playful|fun|cute|friendly|kids?|party|birthday|cheerful)\b|வேடிக்கையான|பிறந்தநாள்/i.test(prompt)) {
    return "playful";
  }
  if (/\b(?:corporate|professional|business|formal|enterprise|company|office)\b|வணிக|நிறுவன/i.test(prompt)) {
    return "corporate";
  }
  if (/\b(?:bold|vibrant|dramatic|striking|impactful|loud|punchy)\b|தைரியமான/i.test(prompt)) {
    return "bold";
  }
  if (/\b(?:minimal(?:ist(?:ic)?)?|clean|simple|quiet|sparse|understated)\b|எளிய|குறைந்தபட்ச/i.test(prompt)) {
    return "minimal";
  }
  if (/நவீன/i.test(prompt)) {
    return "modern";
  }
  return "modern";
}

function resolveSize(prompt: string, kind: DesignKind): { width: number; height: number } {
  let size = DEFAULT_SIZES[kind];
  const dims = parseDimensions(prompt);
  if (
    dims &&
    dims.width >= MIN_PAGE_SIZE &&
    dims.height >= MIN_PAGE_SIZE &&
    dims.width <= MAX_PAGE_SIZE &&
    dims.height <= MAX_PAGE_SIZE &&
    dims.width >= 120 &&
    dims.height >= 120
  ) {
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

function resolvePalette(
  prompt: string,
  kind: DesignKind,
  style: DesignStyle,
): {
  background: string;
  accent: string;
  explicitBackground: boolean;
  explicitAccent: boolean;
} {
  const stylePrompt = stripColorNoise(prompt);
  const suggested = suggestPalette(kind, style);
  const allColors = listColors(stylePrompt);

  const bgKeyword = extractBackgroundColor(stylePrompt);
  const bgPreposition = colorAfterStylePreposition(stylePrompt);
  const darkColorPhrase =
    /\b(?:dark|deep|light|soft|pastel|bright|muted)\s+(?:[a-z]+\s+)?([a-z]+)\b/i.exec(
      stylePrompt,
    );
  let explicitBg = bgKeyword ?? bgPreposition;
  if (!explicitBg && darkColorPhrase) {
    const candidate = allColors.find(
      (color) =>
        color.index <= darkColorPhrase.index + darkColorPhrase[0].length &&
        darkColorPhrase.index <= color.index + color.length,
    );
    if (candidate) {
      // Honour modifiers such as "dark blue" / "soft cream" instead of
      // collapsing them to the plain colour name.
      const modifier = darkColorPhrase[0].toLowerCase();
      const adjusted = /^(?:dark|deep)\b/.test(modifier)
        ? mixHex(candidate.color, "#000000", 0.38)
        : /^(?:light|soft|pastel)\b/.test(modifier)
          ? mixHex(candidate.color, "#ffffff", 0.5)
          : candidate.color;
      explicitBg = { ...candidate, color: adjusted };
    }
  }
  if (!explicitBg) {
    // "navy poster", "black background" or "blue social post": a colour right
    // before the format noun usually describes the background.
    const colorBeforeFormat =
      /\b(black|navy|white|cream|ivory|dark|light|colou?rful)\s+(?:square\s+|social\s+|instagram\s+|restaurant\s+|business\s+|product\s+)?(?:poster|flyer|social\s+post|story|banner|invitation|card|menu|certificate|label|packaging|graphic|design)\b/i.exec(
        stylePrompt,
      );
    if (colorBeforeFormat) {
      const candidate = allColors.find(
        (color) => color.index === colorBeforeFormat.index,
      );
      if (candidate) explicitBg = candidate;
    }
  }

  const background = explicitBg?.color ?? suggested.background;
  const accentCandidates = allColors.filter(
    (color) =>
      color.color !== background &&
      (!explicitBg || color.index !== explicitBg.index),
  );
  let accent = accentCandidates[0]?.color ?? suggested.accent;
  let explicitAccent = Boolean(accentCandidates[0]);

  // If the only supplied colours matched the suggested background/accent,
  // keep the explicit flag accurate so UI brief behaviour is predictable.
  if (!explicitAccent && allColors.length > 0) {
    const first = allColors[0];
    if (first.color !== background) {
      accent = first.color;
      explicitAccent = true;
    }
  }
  if (accent === background) {
    accent = suggested.accent === background ? STYLE_PROFILES[style].palette.accent : suggested.accent;
  }

  return {
    background,
    accent,
    explicitBackground: Boolean(explicitBg),
    explicitAccent,
  };
}

/**
 * Runs intent analysis and extracts all content for a design prompt. When an
 * approved brief is present the caller overrides brief fields afterwards.
 */
export function analyzeDesignIntent(
  prompt: string,
  kindOverride?: DesignKind | null,
): DesignIntent {
  const kind = kindOverride ?? classifyDesignKind(prompt) ?? "poster";
  const style = resolveStyle(prompt);
  const size = resolveSize(prompt, kind);
  const palette = resolvePalette(prompt, kind, style);
  const language = detectTextLanguage(prompt);

  const contactInfo = extractContact(prompt);
  const facts = extractFacts(prompt, kind);
  const recipient =
    kind === "certificate" ? extractRecipient(prompt) ?? facts.recipient : facts.recipient;
  const rawTitle = extractTitle(prompt, kind, recipient);
  const quotedTitle = extractQuoted(prompt).some(
    (value) => value === rawTitle.title && !/^https?:\/\//i.test(value),
  );
  const title = formatTitle(rawTitle.title, quotedTitle, kind);
  const subtitle = extractSubtitle(prompt, kind, rawTitle.title);
  const subtitleFromPrompt = subtitle.length > 0;
  const ctaExtracted = extractCta(prompt);
  const cta = ctaExtracted ?? DEFAULT_CTAS[kind] ?? "";
  const ctaFromPrompt = Boolean(ctaExtracted);

  const qrInfo = extractQr(prompt, kind, contactInfo.qrUrl);
  const barcodeInfo = extractBarcode(prompt);
  const imageInfo = extractImageIntent(prompt, kind, title);

  const placeholderNotes: string[] = [];
  if (!rawTitle.fromPrompt) {
    placeholderNotes.push(
      `No headline was supplied, so "${DEFAULT_TITLES[kind]}" is used as an editable placeholder.`,
    );
  }
  if (title.includes("[") || detailsHasPlaceholder(facts.details)) {
    // Detail placeholders are noted once by the content stage.
  }
  if (qrInfo.qr?.placeholder) {
    placeholderNotes.push(
      "A QR code was requested without a link, so a placeholder QR pointing to https://example.com was added — replace it with your real URL.",
    );
  }
  if (barcodeInfo.note) placeholderNotes.push(barcodeInfo.note);
  if (contactInfo.contact) {
    // Contact facts were found; no note needed.
  }
  if (language !== "en") {
    placeholderNotes.push(
      "Tamil text uses the system fallback font. Install a Tamil font in the Fonts dialog for consistent canvas/export rendering.",
    );
  }

  return {
    prompt,
    kind,
    language,
    width: size.width,
    height: size.height,
    style,
    background: palette.background,
    accent: palette.accent,
    explicitBackground: palette.explicitBackground,
    explicitAccent: palette.explicitAccent,
    title,
    titleFromPrompt: rawTitle.fromPrompt,
    subtitle,
    subtitleFromPrompt,
    cta,
    ctaFromPrompt,
    facts: facts.facts,
    details: facts.details,
    contact: contactInfo.contact,
    contactParts: contactInfo.parts,
    hashtags: contactInfo.hashtags,
    socialHandle: contactInfo.socialHandle,
    recipient,
    menuItems: facts.menuItems,
    wantsQr: qrInfo.wantsQr,
    qr: qrInfo.qr,
    wantsBarcode: barcodeInfo.wantsBarcode,
    barcode: barcodeInfo.barcode,
    barcodeNote: barcodeInfo.note,
    wantsImage: imageInfo.wantsImage,
    imagePrompt: imageInfo.imagePrompt,
    placeholderNotes,
  };
}

function detailsHasPlaceholder(details: string[]): boolean {
  return details.some((line) => /\[[^\]]+\]/.test(line));
}

/** Infers editable design needs from a composite design prompt. */
export function createDesignBriefFromPrompt(prompt: string): DesignBrief | null {
  const kind = classifyDesignKind(prompt);
  if (!kind) return null;
  return designIntentToBrief(analyzeDesignIntent(prompt, kind));
}

/** Converts an analysed intent into the user-editable brief shape. */
export function designIntentToBrief(intent: DesignIntent): DesignBrief {
  const details = [
    ...intent.details,
    ...(intent.menuItems.length > 0 ? [`Menu items: ${intent.menuItems.join(" · ")}`] : []),
  ].filter(Boolean);
  return {
    kind: intent.kind,
    width: intent.width,
    height: intent.height,
    style: intent.style,
    background: intent.background,
    accent: intent.accent,
    title: intent.title,
    subtitle: intent.subtitle,
    cta: intent.cta,
    ...(details.length > 0
      ? { details: details.join("\n").slice(0, DESIGN_BRIEF_LIMITS.details) }
      : {}),
    ...(intent.contact
      ? { contact: intent.contact.slice(0, DESIGN_BRIEF_LIMITS.contact) }
      : {}),
  };
}

/** Applies user-approved brief fields on top of the analysed prompt facts. */
export function applyBriefOverride(
  intent: DesignIntent,
  brief: DesignBrief,
): DesignIntent {
  const detailsLines = (brief.details ?? "")
    .split(/\n+/)
    .map((line) => cleanPhrase(line))
    .filter(Boolean);
  const approvedDetails = (brief.details ?? "").trim();
  const approvedContact = (brief.contact ?? "").trim();
  const detailsChanged = approvedDetails !== intent.details.join("\n");
  const contactChanged = approvedContact !== intent.contact;

  // If the user edited the details/contact fields, treat those as authority
  // while still keeping QR/barcode/image intent from the original prompt.
  const next: DesignIntent = {
    ...intent,
    kind: brief.kind,
    width: brief.width,
    height: brief.height,
    style: brief.style,
    background: brief.background,
    accent: brief.accent,
    title: brief.title,
    titleFromPrompt: brief.title !== DEFAULT_TITLES[brief.kind],
    subtitle: brief.subtitle,
    subtitleFromPrompt: brief.subtitle.length > 0,
    cta: brief.cta,
    ctaFromPrompt: brief.cta.length > 0,
    details: approvedDetails
      ? detailsLines
      : intent.details,
    contact: approvedContact || intent.contact,
    placeholderNotes: [...intent.placeholderNotes],
  };

  if (brief.kind !== intent.kind) {
    next.facts = intent.facts;
    next.menuItems = brief.kind === "menu" ? intent.menuItems : [];
  }

  if (detailsChanged && approvedDetails) {
    // Recover menu items from free-form details when present ("Menu items: ...").
    const menuLine = detailsLines.find((line) => /^menu items?\s*:/i.test(line));
    if (menuLine) {
      next.menuItems = menuLine
        .replace(/^menu items?\s*:\s*/i, "")
        .split(/\s*(?:·|,|;|\band\b)\s*/i)
        .map((item) => cleanPhrase(item))
        .filter(Boolean)
        .slice(0, 12);
    } else if (brief.kind === "menu" && next.menuItems.length === 0) {
      next.menuItems = detailsLines
        .filter((line) => !/^(?:awarded to|date|time|venue|address|price)\s*:/i.test(line))
        .slice(0, 12);
    }
  }

  if (contactChanged) {
    next.contactParts = approvedContact
      ? approvedContact.split(/\s*·\s*/).map((part) => part.trim()).filter(Boolean)
      : [];
    next.hashtags = intent.hashtags;
  }

  // Keep placeholder messaging consistent with the approved brief.
  next.placeholderNotes = next.placeholderNotes.filter(
    (note) =>
      !(brief.title !== DEFAULT_TITLES[brief.kind] && note.includes("No headline was supplied")),
  );
  if (brief.title.startsWith("[") && !next.placeholderNotes.some((note) => note.includes("editable placeholder"))) {
    next.placeholderNotes.unshift(
      `The headline "${brief.title}" is an editable placeholder — replace it with your own wording.`,
    );
  }
  if (brief.kind === "business" && !next.contact) {
    // Placeholder note is added by the content stage when it inserts contact.
  }
  return next;
}

/** Formats detail facts into lines for a text layer. */
export function formatFactsForDisplay(intent: DesignIntent): string[] {
  const lines = [...intent.details];
  if (intent.hashtags.length > 0) lines.push(intent.hashtags.join("  "));
  return lines;
}

/** Explicit align helper kept near layout defaults for reuse by tests. */
export function defaultTextAlign(kind: DesignKind): TextAlign {
  if (
    kind === "wedding" ||
    kind === "birthday" ||
    kind === "invitation" ||
    kind === "certificate"
  ) {
    return "center";
  }
  return "left";
}
