/**
 * Stage 5 of the AI design pipeline: content structure.
 *
 * Converts the analysed design intent into semantic content blocks, inserting
 * clearly editable placeholders only for content the category genuinely needs
 * (for example date/venue on an invitation, or menu items on a menu). Missing
 * facts are never invented.
 */

import type { DesignKind } from "./brief";
import type { DesignSystem } from "./design-system";
import type { DesignIntent, QrIntent, BarcodeIntent } from "./design-intent";

export type MenuRow = { name: string; price: string | null };

export type DesignContent = {
  eyebrow: string;
  title: string;
  subtitle: string;
  details: string[];
  menuRows: MenuRow[];
  hasPrices: boolean;
  contact: string;
  cta: string;
  hashtags: string;
  qr: QrIntent | null;
  barcode: BarcodeIntent | null;
  imagePrompt: string | null;
  placeholders: string[];
};

const KIND_EYEBROWS: Partial<Record<DesignKind, string>> = {
  menu: "MENU",
  wedding: "YOU'RE INVITED",
  birthday: "YOU'RE INVITED",
  invitation: "YOU'RE INVITED",
  certificate: "CERTIFICATE",
  announcement: "ANNOUNCEMENT",
  event: "EVENT",
};

/** Splits a menu entry such as "Masala Dosa ₹80" into name and price. */
export function splitMenuRow(raw: string): MenuRow {
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (!cleaned) return { name: "", price: null };
  const currencyMatch =
    /\s*[-–—:|·]?\s*((?:₹|Rs\.?|INR|\$|€|£)\s?\d[\d,]*(?:\.\d{1,2})?)\s*$/i.exec(
      cleaned,
    );
  if (currencyMatch?.[1]) {
    const name = cleaned.slice(0, currencyMatch.index).trim();
    if (name) return { name, price: currencyMatch[1].trim() };
  }
  const trailingNumber =
    /\s+[-–—:|·]\s*(\d[\d,]*(?:\.\d{1,2})?)\s*$/.exec(cleaned);
  if (trailingNumber?.[1]) {
    const name = cleaned.slice(0, trailingNumber.index).trim();
    if (name) return { name, price: trailingNumber[1].trim() };
  }
  return { name: cleaned, price: null };
}

function cleanLines(lines: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of lines) {
    const cleaned = line.replace(/\s+/g, " ").trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

/**
 * Builds ordered content blocks and placeholder notes. The layout stage is the
 * only consumer, so visual roles stay semantic rather than positional.
 */
export function buildDesignContent(intent: DesignIntent): DesignContent {
  const placeholders: string[] = [];
  const details = cleanLines(
    intent.details.filter(
      (line) => !(intent.kind === "menu" && /^menu items?\s*:/i.test(line)),
    ),
  );

  let menuRows: MenuRow[] = [];
  if (intent.kind === "menu") {
    const items = intent.menuItems.length > 0
      ? intent.menuItems
      : details.filter((line) => !/^(?:date|time|venue|address|price)\s*:/i.test(line));
    menuRows = items
      .map(splitMenuRow)
      .filter((row) => row.name.length > 0)
      .slice(0, 16);
    if (menuRows.length === 0) {
      menuRows = [
        { name: "[Add menu item]", price: null },
        { name: "[Add menu item]", price: null },
        { name: "[Add menu item]", price: null },
      ];
      placeholders.push(
        "No dishes were supplied, so editable menu-item placeholders were added.",
      );
    }
  }

  let finalDetails = details;
  if (intent.kind === "menu") {
    finalDetails = details.filter(
      (line) =>
        !/^(?:dishes?|items?|serves|serving|offerings)\b/i.test(line) &&
        !menuRows.some(
          (row) =>
            (row.price !== null && line === row.price) ||
            (row.name.length > 0 &&
              line.toLowerCase().includes(row.name.toLowerCase())),
        ),
    );
  }

  // Category-required placeholders (only where leaving the space empty would
  // make the design incomplete).
  const needsDetailPlaceholder =
    finalDetails.length === 0 &&
    (intent.kind === "wedding" ||
      intent.kind === "birthday" ||
      intent.kind === "invitation" ||
      intent.kind === "event" ||
      intent.kind === "flyer" ||
      intent.kind === "certificate" ||
      intent.kind === "product" ||
      intent.kind === "label" ||
      intent.kind === "packaging");

  if (needsDetailPlaceholder) {
    const guidelinePlaceholder = {
      wedding: "[Add date, time and venue]",
      birthday: "[Add date, time and venue]",
      invitation: "[Add date, time and venue]",
      event: "[Add date, time and venue]",
      flyer: "[Add date, time and venue]",
      certificate: "[Add course or award details]",
      product: "[Add product benefit or offer]",
      label: "[Add product details]",
      packaging: "[Add variant or pack details]",
    }[intent.kind as
      | "wedding"
      | "birthday"
      | "invitation"
      | "event"
      | "flyer"
      | "certificate"
      | "product"
      | "label"
      | "packaging"];
    finalDetails = [guidelinePlaceholder];
    placeholders.push(
      `Missing details are shown as "${guidelinePlaceholder}" so you can edit them before exporting.`,
    );
  }

  if (intent.kind === "certificate") {
    const hasRecipient = intent.recipient
      ? finalDetails.some((line) =>
          line.toLowerCase().includes(intent.recipient!.toLowerCase()),
        )
      : false;
    if (!intent.recipient) {
      finalDetails = ["Awarded to: [Recipient Name]", ...finalDetails];
      placeholders.push(
        'No recipient was supplied, so "Awarded to: [Recipient Name]" is an editable placeholder.',
      );
    } else if (!hasRecipient) {
      finalDetails = [`Awarded to: ${intent.recipient}`, ...finalDetails];
    }
  }

  let contact = intent.contact.trim();
  if (!contact && (intent.kind === "business" || intent.kind === "card")) {
    contact = "[email · phone · website]";
    placeholders.push(
      "Contact details are editable placeholders — replace them with real contact information.",
    );
  } else if (!contact && (intent.kind === "label" || intent.kind === "packaging")) {
    contact = "[Add brand / contact details]";
    placeholders.push(
      "Brand/contact details are editable placeholders — replace them with the real details.",
    );
  }

  const subtitle = intent.subtitle.trim();
  if (!subtitle && intent.kind === "business") {
    // Business cards fall back to the intent subtitle extraction already; if it
    // is still empty, the role line is the placeholder.
  }

  const hashtags = intent.hashtags.join("  ");
  const eyebrow =
    KIND_EYEBROWS[intent.kind] ?? "";

  return {
    eyebrow,
    title: intent.title,
    subtitle,
    details: finalDetails,
    menuRows,
    hasPrices: menuRows.some((row) => row.price !== null),
    contact,
    cta: intent.cta.trim(),
    hashtags,
    qr: intent.wantsQr ? intent.qr : null,
    barcode: intent.wantsBarcode ? intent.barcode : null,
    imagePrompt: intent.wantsImage ? intent.imagePrompt : null,
    placeholders,
  };
}

/** Human-readable category label used in plan summaries and UI copy. */
export function categoryLabel(kind: DesignKind): string {
  switch (kind) {
    case "business":
      return "business card";
    case "social":
      return "social post";
    case "story":
      return "story";
    case "poster":
      return "marketing poster";
    case "flyer":
      return "flyer";
    case "banner":
      return "banner";
    case "wedding":
      return "wedding invitation";
    case "birthday":
      return "birthday invitation";
    case "invitation":
      return "invitation";
    case "event":
      return "event poster";
    case "product":
      return "product advertisement";
    case "label":
      return "product label";
    case "packaging":
      return "packaging design";
    case "menu":
      return "restaurant menu";
    case "certificate":
      return "certificate";
    case "announcement":
      return "corporate announcement";
    case "card":
      return "greeting card";
    case "custom":
      return "design";
  }
}

export function contentIsSparse(system: DesignSystem): boolean {
  return system.style === "minimal" || system.kind === "certificate";
}
