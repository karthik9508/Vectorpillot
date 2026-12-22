/**
 * Shared SEO copy, keyword targets and structured-data builders for the
 * public landing page. The visible FAQ section and the FAQPage JSON-LD both
 * read from `LANDING_FAQ` so they never drift apart.
 */

import { BILLING_PRICING } from "@/lib/billing/plans";

export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://vectorpilot.tech"
).replace(/\/+$/, "");

export const SITE_NAME = "VectorPilot";

export const SITE_TITLE =
  "VectorPilot — Online Graphic Design & AI Vector Design App";

export const SITE_DESCRIPTION =
  "Free online graphic design app with an AI design agent. Create vector designs, posters, logos, social graphics, QR codes and barcodes — export SVG, PNG or PDF.";

export const SITE_KEYWORDS = [
  "graphic design",
  "online graphic design",
  "vector design app",
  "vector designs app",
  "AI graphic design",
  "AI graphic design generator",
  "online graphic design tool",
  "vector graphic design software",
  "free online design app",
  "poster maker online",
  "social media graphic design",
  "QR code generator",
  "barcode generator",
  "SVG editor online",
];

export const LANDING_FAQ = [
  {
    question: "What is VectorPilot?",
    answer:
      "VectorPilot is an online graphic design app for vector designs. It runs in your browser and combines a full vector canvas — shapes, Bézier paths, text, groups, multi-page documents, QR codes and barcodes — with an AI graphic design agent that turns a prompt into editable layers.",
  },
  {
    question: "Can I do graphic design online for free?",
    answer:
      "Yes. Create an account and start designing free. The Free plan includes every drawing, text, QR and barcode tool plus the AI design agent, with 3 distinct design exports per month. Pro removes the monthly export limit.",
  },
  {
    question: "How does the AI graphic design agent work?",
    answer:
      "Describe the poster, banner, invitation or edit you want. The AI graphic design agent turns your request into a readable plan of editor actions, asks you to confirm the design brief first, and applies the whole plan as a single undoable step. Every result stays editable layer by layer.",
  },
  {
    question: "Is VectorPilot a vector design app?",
    answer:
      "Yes. VectorPilot is built around editable vector layers. Shapes, paths, text and codes stay vector in the editor and export as clean SVG or PDF, and you can also download 2× PNG images or .vectorpilot files to keep editing later.",
  },
  {
    question: "What design files can I export?",
    answer:
      "Export the active page as SVG, PNG or PDF (all pages), save reusable .vectorpilot files, or generate bulk QR and barcode PDF sheets. Free accounts can export 3 distinct designs per month and re-download those same designs at no extra cost.",
  },
  {
    question: "Can I create QR codes and barcodes for print?",
    answer:
      "Yes. Create styled QR codes with error-correction levels and module styles, plus Code 128, Code 39, EAN-13, EAN-8, UPC-A and ITF barcodes with live validation. Everything exports as vectors for print, and bulk code sheets generate variable-data PDF pages.",
  },
  {
    question: "Do I need to install anything to use VectorPilot?",
    answer:
      "No. VectorPilot is a browser-based online graphic design tool with no download and no install. Sign in from any modern desktop or tablet browser to pick up your saved documents.",
  },
] as const;

/** Structured data for the landing page (Organization, WebSite, app, FAQ). */
export function buildLandingJsonLd() {
  const organizationId = `${SITE_URL}/#organization`;
  const websiteId = `${SITE_URL}/#website`;
  const appId = `${SITE_URL}/#software`;
  const faqId = `${SITE_URL}/#faq`;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": organizationId,
        name: SITE_NAME,
        url: SITE_URL,
        logo: `${SITE_URL}/icons/icon-512.png`,
        description: SITE_DESCRIPTION,
      },
      {
        "@type": "WebSite",
        "@id": websiteId,
        name: SITE_NAME,
        url: SITE_URL,
        description: SITE_DESCRIPTION,
        inLanguage: "en",
        publisher: { "@id": organizationId },
      },
      {
        "@type": "SoftwareApplication",
        "@id": appId,
        name: SITE_NAME,
        url: SITE_URL,
        description: SITE_DESCRIPTION,
        applicationCategory: "DesignApplication",
        applicationSubCategory: "Graphic Design",
        operatingSystem: "Web browser",
        browserRequirements: "Requires a modern browser with JavaScript.",
        isAccessibleForFree: true,
        offers: [
          {
            "@type": "Offer",
            name: "Free",
            price: "0",
            priceCurrency: BILLING_PRICING.currency,
            description:
              "All design tools with 3 distinct design exports per month.",
          },
          {
            "@type": "Offer",
            name: "Pro Monthly",
            price: String(BILLING_PRICING.monthly),
            priceCurrency: BILLING_PRICING.currency,
            description: "Unlimited design exports, billed monthly.",
          },
          {
            "@type": "Offer",
            name: "Pro Yearly",
            price: String(BILLING_PRICING.yearly),
            priceCurrency: BILLING_PRICING.currency,
            description: "Unlimited design exports, billed yearly.",
          },
        ],
        featureList: [
          "Online graphic design editor",
          "Vector design app with editable shapes, paths and text",
          "AI graphic design agent with reviewable action plans",
          "QR code and barcode generator",
          "Multi-page documents and PDF import",
          "SVG, PNG, PDF and .vectorpilot export",
        ],
        publisher: { "@id": organizationId },
        isPartOf: { "@id": websiteId },
      },
      {
        "@type": "FAQPage",
        "@id": faqId,
        mainEntity: LANDING_FAQ.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.answer,
          },
        })),
      },
    ],
  };
}

/** Serializes JSON-LD safely for inline `<script>` tags. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
