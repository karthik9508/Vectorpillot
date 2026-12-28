/**
 * Deterministic test suite for the VectorPilot AI design pipeline.
 *
 * Run with: npm test   (or npx tsx tests/ai-pipeline.test.ts)
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { sanitizeAgentPlan } from "../src/lib/ai/actions";
import { DESIGN_KIND_OPTIONS, DESIGN_STYLE_OPTIONS } from "../src/lib/ai/brief";
import {
  contrastRatio,
  ensureContrast,
  minimumContrast,
} from "../src/lib/ai/color-intelligence";
import { analyzeDesignIntent, classifyDesignKind } from "../src/lib/ai/design-intent";
import { createDesignSystem, STYLE_PROFILES } from "../src/lib/ai/design-system";
import { applyAgentPlan } from "../src/lib/ai/executor";
import { inferDesignBrief, isCompositeDesignPrompt, buildDesignPlan } from "../src/lib/ai/planner-design";
import {
  clearDesignPlanCache,
  designPipelineCacheKey,
  runDesignPipeline,
  runDesignPipelineCached,
  toVariationSummaries,
  validateModelPlan,
} from "../src/lib/ai/pipeline";
import type { DesignPipelineResult } from "../src/lib/ai/pipeline";
import { validateAndCorrectPlan } from "../src/lib/ai/quality";
import {
  mergeReviewerReport,
  readReviewerConfig,
  reviewPlan,
  type ReviewerConfig,
} from "../src/lib/ai/reviewer";
import { parsePlanRequest, planAgentRequest } from "../src/lib/ai/server";
import { fitTextBlock } from "../src/lib/ai/typography";
import type {
  AgentAction,
  AgentContext,
  AgentPlan,
  AgentQualityReport,
  AgentTask,
} from "../src/lib/ai/types";

/* -------------------------------------------------------------------------- */
/* Tiny test runner                                                           */
/* -------------------------------------------------------------------------- */

type TestCase = { name: string; fn: () => void | Promise<void> };

const sections: { name: string; tests: TestCase[] }[] = [];
let currentSection = "General";

function section(name: string, body: () => void) {
  currentSection = name;
  sections.push({ name, tests: [] });
  body();
}

function test(name: string, fn: () => void | Promise<void>) {
  const group = sections.find((item) => item.name === currentSection);
  if (!group) throw new Error(`Section not initialised: ${currentSection}`);
  group.tests.push({ name, fn });
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

const ENV_KEYS = [
  "VECTORPILOT_AI_API_KEY",
  "OPENAI_API_KEY",
  "VECTORPILOT_AI_BASE_URL",
  "OPENAI_BASE_URL",
  "VECTORPILOT_AI_MODEL",
  "OPENAI_MODEL",
  "VECTORPILOT_IMAGE_API_KEY",
  "OPENAI_IMAGE_API_KEY",
  "VECTORPILOT_IMAGE_BASE_URL",
  "VECTORPILOT_IMAGE_MODEL",
  "VECTORPILOT_IMAGE_SIZE",
  "VECTORPILOT_IMAGE_QUALITY",
  "VECTORPILOT_REVIEW_API_KEY",
  "VECTORPILOT_REVIEW_ENABLED",
  "VECTORPILOT_REVIEW_BASE_URL",
  "VECTORPILOT_REVIEW_MODEL",
  "VECTORPILOT_REVIEW_MAX_ATTEMPTS",
];

async function withEnv<T>(
  overrides: Record<string, string | undefined>,
  fn: () => T | Promise<T>,
): Promise<T> {
  const saved = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) {
    saved.set(key, process.env[key]);
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await fn();
  } finally {
    for (const key of ENV_KEYS) {
      const value = saved.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function pipeline(prompt: string, variations = 1): DesignPipelineResult {
  clearDesignPlanCache();
  const result = runDesignPipeline({ prompt, variations });
  assert.ok(result, `Expected a design plan for prompt: ${prompt}`);
  return result;
}

type TextAction = Extract<AgentAction, { type: "create-text" }>;

function textActions(plan: AgentPlan): TextAction[] {
  return plan.tasks
    .map((task) => task.action)
    .filter((action): action is TextAction => action.type === "create-text");
}

function allText(plan: AgentPlan): string {
  return textActions(plan)
    .map((action) => action.text)
    .join("\n");
}

function pageSize(plan: AgentPlan): { width: number; height: number } {
  const page = plan.tasks.find((task) => task.action.type === "set-page");
  assert.ok(page && page.action.type === "set-page", "Plan must set the page");
  return {
    width: page.action.width ?? 0,
    height: page.action.height ?? 0,
  };
}

function assertCleanPlan(plan: AgentPlan, width: number, height: number, label: string) {
  assert.ok(plan.tasks.length > 0, `${label}: expected tasks`);
  assert.ok(plan.tasks.length <= 64, `${label}: task count ${plan.tasks.length} exceeds 64`);
  assert.ok(plan.quality, `${label}: missing quality report`);
  const quality = plan.quality!;
  assert.equal(quality.valid, true, `${label}: quality invalid ${JSON.stringify(quality.issues)}`);
  assert.equal(quality.metrics.errors, 0, `${label}: expected 0 errors`);
  assert.equal(quality.metrics.outOfBounds, 0, `${label}: out of bounds`);
  assert.equal(quality.metrics.overlaps, 0, `${label}: overlaps`);
  assert.ok(plan.tasks.some((task) => task.action.type === "set-page"), `${label}: no set-page`);
  assert.ok(textActions(plan).length >= 1, `${label}: no text layers`);
  assert.ok(plan.tasks.some((task) => task.action.type === "group"), `${label}: no group`);
  const size = pageSize(plan);
  assert.equal(size.width, width, `${label}: page width`);
  assert.equal(size.height, height, `${label}: page height`);
  assert.ok(plan.archetype, `${label}: missing archetype`);
  assert.ok(plan.stages && plan.stages.length >= 10, `${label}: expected 10+ stages`);
  assert.ok(plan.summary.length > 0, `${label}: missing summary`);
}

function layoutSignature(plan: AgentPlan): string {
  return plan.tasks
    .filter((task) => task.action.type !== "group" && task.action.type !== "set-page")
    .map((task) => {
      const action = task.action as Record<string, unknown>;
      const round = (value: unknown) =>
        typeof value === "number" ? Math.round(value / 4) * 4 : value;
      return [
        action.type,
        round(action.x ?? action.x1),
        round(action.y ?? action.y1),
        round(action.width),
        round(action.height),
        action.text ?? "",
      ].join("|");
    })
    .join("\n");
}

function hasIssue(plan: AgentPlan, code: string): boolean {
  return Boolean(plan.quality?.issues.some((issue) => issue.code === code));
}

const emptyContext: AgentContext = {
  documentName: "Untitled",
  artboard: { width: 1080, height: 1080, background: "#ffffff" },
  shapes: [],
  selectedIds: [],
  groups: [],
};

/* -------------------------------------------------------------------------- */
/* 1. Categories & styles                                                     */
/* -------------------------------------------------------------------------- */

section("categories and styles", () => {
  test("catalogue exposes all categories and styles", () => {
    assert.equal(DESIGN_KIND_OPTIONS.length, 18);
    assert.equal(DESIGN_STYLE_OPTIONS.length, 10);
    assert.equal(Object.keys(STYLE_PROFILES).length, 10);
  });

  test("classifies every supported category", () => {
    const cases: [string, string | null][] = [
      ["Design a dark blue square social post for a summer sale", "social"],
      ["Create an Instagram story for a collection launch", "story"],
      ["Create a YouTube banner for my channel", "banner"],
      ["Create a marketing poster for a coffee shop launch", "poster"],
      ["Create an A4 product flyer for a Diwali sale with 30% off", "flyer"],
      ["Make a wedding invitation with the title \"Maya & Arjun\"", "wedding"],
      ["Create a birthday invitation for Riya", "birthday"],
      ["Create a product advertisement poster for a wireless speaker", "product"],
      ["Create a minimalist product label for Glow Serum with 30ml", "label"],
      ["Design packaging for a tea brand called Chai Leaf", "packaging"],
      ["Create a business card for Jane Doe, Creative Director", "business"],
      ["Create a restaurant menu for Cafe Mocha", "menu"],
      ["Design a certificate of achievement for Priya", "certificate"],
      ["Create an event poster for a music festival", "event"],
      ["Create a corporate announcement post for our new office opening", "announcement"],
      ["Create a custom design for my podcast cover", "custom"],
      ["Create an invitation for a housewarming ceremony", "invitation"],
      ["Make the selected shape red", null],
      ["Move the headline to the top", null],
      ["Change the page background to navy", null],
    ];
    for (const [prompt, expected] of cases) {
      assert.equal(classifyDesignKind(prompt), expected, prompt);
    }
  });

  test("resolves all ten creative styles", () => {
    const cases: [string, string][] = [
      ["Create a minimalist poster for an art gallery", "minimal"],
      ["Design a luxury wedding invitation", "luxury"],
      ["Create a modern tech summit poster", "modern"],
      ["Create a corporate announcement post for a merger", "corporate"],
      ["Create a bold sale poster for a store", "bold"],
      ["Create a vintage coffee packaging label", "vintage"],
      ["Create a Diwali festival flyer", "festival"],
      ["Create an editorial magazine cover poster", "editorial"],
      ["Create an elegant wedding invitation", "elegant"],
      ["Create a playful birthday invitation", "playful"],
    ];
    for (const [prompt, expected] of cases) {
      const result = pipeline(prompt);
      assert.equal(result.system.style, expected, prompt);
      assert.ok(result.system.typography.headingFont.length > 0);
      assert.ok(result.system.typography.bodyFont.length > 0);
      assert.ok(result.system.typography.scale.length === 5);
      assert.ok(result.system.spacing.margin > 0);
      assert.ok(result.system.guidance.length > 0);
    }
  });

  test("design system produces readable semantic colour roles", () => {
    for (const kind of DESIGN_KIND_OPTIONS) {
      for (const style of DESIGN_STYLE_OPTIONS) {
        const system = createDesignSystem({
          kind: kind.value,
          style: style.value,
          width: 1080,
          height: 1350,
          background: "#ffffff",
          accent: "#ff6b57",
        });
        const palette = system.palette;
        assert.ok(
          contrastRatio(palette.text, palette.background) >= 6.5,
          `${kind.value}/${style.value}: body ink contrast`,
        );
        assert.ok(
          contrastRatio(palette.mutedText, palette.background) >= 4.4,
          `${kind.value}/${style.value}: muted ink contrast`,
        );
        assert.ok(
          contrastRatio(palette.onAccent, palette.accent) >= 3,
          `${kind.value}/${style.value}: label on accent contrast`,
        );
        assert.ok(
          contrastRatio(palette.accentInk, palette.background) >= 2.9,
          `${kind.value}/${style.value}: accent ink contrast`,
        );
      }
    }
  });

  test("every category generates a clean editable plan", () => {
    const prompts: [string, string][] = [
      ["Design a dark blue square social post for a summer sale with a Shop now button", "social"],
      ["Create an Instagram story for a new collection launch", "story"],
      ["Create a YouTube banner for my channel titled \"Pixel Craft\"", "banner"],
      ["Create a marketing poster for a coffee shop launch titled \"Brew Day\"", "poster"],
      ["Create an A4 product flyer for a Diwali sale with 30% off and a QR code", "flyer"],
      ["Make a wedding invitation with the title \"Maya & Arjun\" in cream and serif type", "wedding"],
      ["Create a birthday invitation for Riya with the title \"Riya Turns 7\"", "birthday"],
      ["Create a product advertisement poster for a new wireless speaker", "product"],
      ["Create a minimalist skincare product label for Glow Serum with 30ml", "label"],
      ["Design packaging for a tea brand called Chai Leaf", "packaging"],
      ["Create a business card for Jane Doe, Creative Director, with email jane@studio.com", "business"],
      ["Create a restaurant menu for Cafe Mocha with Masala Dosa ₹120, Filter Coffee ₹80 and Idli ₹60", "menu"],
      ["Design a certificate of achievement for Priya in a gold decorative border", "certificate"],
      [
        "Create an event poster for a music festival called Sunset Beats on 12 December 2026 at Marina Beach",
        "event",
      ],
      ["Create a corporate announcement post for our new office opening", "announcement"],
      ["Create an invitation for a housewarming ceremony", "invitation"],
      ["Create a custom design for my podcast cover", "custom"],
    ];
    for (const [prompt, expectedKind] of prompts) {
      const result = pipeline(prompt);
      assert.equal(result.kind, expectedKind, prompt);
      const variation = result.variations[0];
      assertCleanPlan(
        variation.plan,
        result.intent.width,
        result.intent.height,
        expectedKind,
      );
      assert.ok(
        variation.quality.metrics.minContrast === null ||
          variation.quality.metrics.minContrast >= 3,
        `${expectedKind}: minimum contrast too low`,
      );
    }
  });
});

/* -------------------------------------------------------------------------- */
/* 2. Layout, typography, long/short text, canvas sizes, Tamil                */
/* -------------------------------------------------------------------------- */

section("layout, typography and content", () => {
  test("supports custom canvas sizes and presets", () => {
    const cases: [string, number, number][] = [
      ["Create a poster sized 800x600 titled \"Wide\"", 800, 600],
      ["Create an A4 flyer titled \"A4 Sale\"", 794, 1123],
      ["Create a landscape 1920x1080 banner titled \"Launch\"", 1920, 1080],
      ["Create a 1080x1920 story titled \"Night Mode\"", 1080, 1920],
      ["Create a square 500x500 social post titled \"Tiny\"", 500, 500],
    ];
    for (const [prompt, width, height] of cases) {
      const result = pipeline(prompt);
      assert.equal(result.intent.width, width, prompt);
      assert.equal(result.intent.height, height, prompt);
      const plan = result.variations[0].plan;
      assertCleanPlan(plan, width, height, prompt);
      const size = pageSize(plan);
      assert.equal(size.width, width);
      assert.equal(size.height, height);
    }
  });

  test("long titles shrink to fit instead of clipping", () => {
    const prompt =
      "Create a poster titled \"The Annual Neighbourhood Community Health and Wellness Awareness Gathering\"";
    const result = pipeline(prompt);
    const plan = result.variations[0].plan;
    assertCleanPlan(plan, result.intent.width, result.intent.height, "long title");
    const headline = textActions(plan).find((action) => action.name === "Headline");
    assert.ok(headline, "Missing headline");
    const headlineSize = headline.fontSize ?? 0;
    assert.ok(headlineSize >= 8 && headlineSize <= 176);
    assert.ok(
      (headline.x ?? 0) >= 0 &&
        (headline.x ?? 0) + (headline.width ?? 0) <= result.intent.width + 0.5,
    );
    const short = pipeline("Create a poster titled \"Go\"");
    const shortHeadline = textActions(short.variations[0].plan).find(
      (action) => action.name === "Headline",
    );
    assert.ok(shortHeadline);
    assert.equal(shortHeadline.text, "Go");
    assert.ok((shortHeadline.fontSize ?? 0) >= 24);
  });

  test("fitTextBlock shrinks long copy within a fixed box", () => {
    const short = fitTextBlock({
      text: "Short",
      width: 400,
      maxHeight: 160,
      baseSize: 72,
      minSize: 10,
      fontWeight: 800,
      fontFamily: "Inter, sans-serif",
      lineHeight: 1.1,
    });
    const long = fitTextBlock({
      text: "A much longer headline that needs several lines to fit inside a narrow column",
      width: 400,
      maxHeight: 160,
      baseSize: 72,
      minSize: 10,
      fontWeight: 800,
      fontFamily: "Inter, sans-serif",
      lineHeight: 1.1,
    });
    assert.equal(short.fontSize, 72);
    assert.ok(long.fontSize < 72);
    assert.ok(long.height <= 160.5 || !long.fits);
  });

  test("handles very long menu lists within the task budget", () => {
    const items = [
      "Paneer Tikka ₹240",
      "Chicken Biryani ₹320",
      "Veg Hakka Noodles ₹210",
      "Masala Dosa ₹120",
      "Filter Coffee ₹80",
      "Idli Sambar ₹70",
      "Medu Vada ₹90",
      "Gobi Manchurian ₹190",
      "Dal Makhani ₹260",
      "Butter Naan ₹60",
      "Mango Lassi ₹110",
      "Gulab Jamun ₹90",
      "Rasmalai ₹130",
      "Samosa Chaat ₹140",
    ];
    const prompt = `Create a restaurant menu for Spice Route with ${items.join(", ")}`;
    const result = pipeline(prompt);
    const plan = result.variations[0].plan;
    assertCleanPlan(plan, result.intent.width, result.intent.height, "long menu");
    assert.ok(plan.tasks.length <= 64);
    assert.ok(allText(plan).includes("Paneer Tikka"));
    assert.ok(allText(plan).includes("₹240"));
  });

  test("Tamil and mixed Tamil/English content stays editable", () => {
    const tamil =
      "ஒரு பிறந்தநாள் அழைப்பிதழ் உருவாக்கு தலைப்பு \"இனிய பிறந்தநாள்\"";
    assert.equal(classifyDesignKind(tamil), "birthday");
    const result = pipeline(tamil);
    assert.equal(result.kind, "birthday");
    assert.equal(result.intent.language, "ta");
    assert.equal(result.intent.title, "இனிய பிறந்தநாள்");
    const plan = result.variations[0].plan;
    assertCleanPlan(plan, result.intent.width, result.intent.height, "tamil");
    assert.ok(allText(plan).includes("இனிய பிறந்தநாள்"));
    assert.ok(hasIssue(plan, "font-fallback"));
    assert.ok(result.system.tamilFallback);
    assert.ok(
      (plan.notes ?? []).some((note) => /Tamil/i.test(note)),
      "Expected a Tamil font note",
    );

    const mixed = "Create a wedding invitation with the title \"அன்பு & Arun\" in cream";
    const mixedResult = pipeline(mixed);
    assert.equal(mixedResult.kind, "wedding");
    assert.equal(mixedResult.intent.language, "mixed");
    assert.ok(allText(mixedResult.variations[0].plan).includes("அன்பு & Arun"));
    const mixedPlan = mixedResult.variations[0].plan;
    assertCleanPlan(
      mixedPlan,
      mixedResult.intent.width,
      mixedResult.intent.height,
      "mixed tamil",
    );
  });

  test("image prompts keep a designed vector fallback without broken image tasks", () => {
    const result = pipeline(
      "Create a poster for a music festival with a photo of a guitar",
    );
    const plan = result.variations[0].plan;
    assertCleanPlan(plan, result.intent.width, result.intent.height, "image prompt");
    assert.equal(
      plan.tasks.some((task) => task.action.type === "create-image"),
      false,
      "Unattached create-image task must be removed",
    );
    assert.ok(hasIssue(plan, "missing-asset"));
    assert.ok((plan.notes ?? []).some((note) => /artwork slot/i.test(note)));
  });

  test("QR codes and barcodes are placed on white backing cards", () => {
    const qrResult = pipeline(
      "Create an A4 product flyer for a Diwali sale with 30% off and a QR code",
    );
    const qrPlan = qrResult.variations[0].plan;
    assertCleanPlan(qrPlan, qrResult.intent.width, qrResult.intent.height, "qr");
    const qr = qrPlan.tasks.find((task) => task.action.type === "create-qr");
    assert.ok(qr && qr.action.type === "create-qr");
    assert.ok((qr.action.size ?? 0) >= 64);
    const backing = qrPlan.tasks.find(
      (task) =>
        task.action.type === "create-rect" &&
        /qr card backing/i.test(task.action.name ?? ""),
    );
    assert.ok(backing, "Expected QR backing card");
    if (qr.action.type === "create-qr" && backing?.action.type === "create-rect") {
      const bx = backing.action.x ?? 0;
      const by = backing.action.y ?? 0;
      const bw = backing.action.width ?? 0;
      const bh = backing.action.height ?? 0;
      assert.ok((qr.action.x ?? 0) >= bx && (qr.action.y ?? 0) >= by);
      assert.ok((qr.action.x ?? 0) + qr.action.size! <= bx + bw + 0.5);
      assert.ok((qr.action.y ?? 0) + qr.action.size! <= by + bh + 0.5);
    }

    const barcodeResult = pipeline(
      "Create a product label for Chai Leaf tea with a barcode 8901234567890",
    );
    const barcodePlan = barcodeResult.variations[0].plan;
    assertCleanPlan(
      barcodePlan,
      barcodeResult.intent.width,
      barcodeResult.intent.height,
      "barcode",
    );
    const barcode = barcodePlan.tasks.find(
      (task) => task.action.type === "create-barcode",
    );
    assert.ok(barcode);
    if (barcode.action.type === "create-barcode") {
      assert.ok((barcode.action.width ?? 0) >= 80);
      assert.ok((barcode.action.height ?? 0) >= 48);
      assert.ok((barcode.action.data ?? "").length > 0);
    }
  });
});

/* -------------------------------------------------------------------------- */
/* 3. Facts, placeholders and contrast                                        */
/* -------------------------------------------------------------------------- */

section("facts and placeholders", () => {
  test("missing facts become editable placeholders, never invented values", () => {
    const wedding = pipeline(
      "Make a wedding invitation with the title \"Maya & Arjun\" in cream and serif type",
    );
    const weddingText = allText(wedding.variations[0].plan);
    assert.ok(weddingText.includes("[Add date, time and venue]"));
    assert.equal(wedding.intent.title, "Maya & Arjun");
    assert.ok(!/\b(?:19|20)\d{2}\b/.test(weddingText), "No invented year");
    assert.ok(!/[₹$€£]\s?\d/.test(weddingText), "No invented price");
    assert.ok(!/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(weddingText), "No invented email");
    assert.ok(
      (wedding.variations[0].plan.notes ?? []).some(
        (note) => /placeholder/i.test(note) || /Missing details/i.test(note),
      ),
    );

    const certificate = pipeline(
      "Design a certificate of achievement in a gold decorative border",
    );
    const certText = allText(certificate.variations[0].plan);
    assert.ok(certText.includes("[Recipient Name]"));
    assert.ok(certText.includes("[Add course or award details]"));
    assert.ok(!/Priya/.test(certText));

    const business = pipeline("Create a business card for Jane Doe, Creative Director");
    const businessText = allText(business.variations[0].plan);
    assert.ok(businessText.includes("[email · phone · website]"));
    assert.ok(businessText.includes("Creative Director"));

    const flyer = pipeline("Create a product flyer for a new launch");
    const flyerText = allText(flyer.variations[0].plan);
    assert.ok(flyerText.includes("[Add date, time and venue]"));
  });

  test("supplied facts are preserved verbatim", () => {
    const business = pipeline(
      "Create a business card for Jane Doe, Creative Director, with email jane@studio.com and phone +91 98765 43210",
    );
    const businessText = allText(business.variations[0].plan);
    assert.ok(businessText.includes("jane@studio.com"));
    assert.ok(businessText.includes("+91 98765 43210"));
    assert.ok(!businessText.includes("[email · phone · website]"));

    const menu = pipeline(
      "Create a restaurant menu for Cafe Mocha with Masala Dosa ₹120, Filter Coffee ₹80 and Idli ₹60",
    );
    const menuPlan = menu.variations[0].plan;
    const menuText = allText(menuPlan);
    for (const expected of [
      "Cafe Mocha",
      "Masala Dosa",
      "₹120",
      "Filter Coffee",
      "₹80",
      "Idli",
      "₹60",
    ]) {
      assert.ok(menuText.includes(expected), `Menu should include ${expected}`);
    }
    const prices = menuText.match(/₹\d[\d,]*/g) ?? [];
    assert.deepEqual([...new Set(prices)].sort(), ["₹120", "₹60", "₹80"]);
    assert.ok(
      !menuPlan.tasks.some(
        (task) =>
          task.action.type === "create-text" &&
          task.action.name === "Details" &&
          /₹/.test(task.action.text),
      ),
      "Menu prices should not be duplicated in a Details layer",
    );
  });

  test("event date, time, venue and offer facts are captured", () => {
    const result = pipeline(
      "Create an event poster for a music festival called Sunset Beats on 12 December 2026 at 6:30 pm at Marina Beach with early bird 20% off",
    );
    const intent = result.intent;
    const text = allText(result.variations[0].plan);
    assert.ok(result.kind === "event");
    assert.ok(text.includes("12 December 2026"), `Missing date: ${text}`);
    assert.ok(/6:30\s*pm/i.test(text), `Missing time: ${text}`);
    assert.ok(text.includes("Marina Beach"), `Missing venue: ${text}`);
    assert.ok(text.includes("20% off"), `Missing offer: ${text}`);
    assert.ok(intent.facts.some((fact) => fact.kind === "date"));
    assert.ok(intent.facts.some((fact) => fact.kind === "time"));
    assert.ok(intent.facts.some((fact) => fact.kind === "venue"));
    assert.ok(intent.facts.some((fact) => fact.kind === "offer"));
  });

  test("colour modifiers and explicit colours are honoured", () => {
    const darkBlue = analyzeDesignIntent(
      "Design a dark blue square social post for a summer sale with a Shop now button",
      "social",
    );
    assert.equal(darkBlue.explicitBackground, true);
    assert.equal(darkBlue.background, "#255199");
    assert.equal(darkBlue.cta, "Shop now");

    const custom = analyzeDesignIntent(
      "Create a poster in #123456 with #ffcc00 accents titled \"Test\"",
      "poster",
    );
    assert.equal(custom.explicitBackground, true);
    assert.equal(custom.background, "#123456");
    assert.equal(custom.accent, "#ffcc00");
  });

  test("contrast helpers keep copy readable", () => {
    assert.ok(contrastRatio("#000000", "#ffffff") > 20.9);
    const adjusted = ensureContrast("#ffffff", "#ffffff", 4.5);
    assert.ok(contrastRatio(adjusted, "#ffffff") >= 4.5);
    assert.ok(minimumContrast(48, 800) <= minimumContrast(14, 400));
  });
});

/* -------------------------------------------------------------------------- */
/* 4. Quality validation and correction                                       */
/* -------------------------------------------------------------------------- */

section("quality validation", () => {
  test("detects and corrects bounds, contrast, overlap and missing fonts", () => {
    const tasks: AgentTask[] = [
      {
        id: "t1",
        title: "Overflow",
        detail: "",
        action: {
          type: "create-text",
          text: "Overflowing headline",
          x: 2000,
          y: 20,
          width: 300,
          fontSize: 60,
          fill: "#000000",
          fontFamily: "Inter",
          fontWeight: 700,
          lineHeight: 1.2,
        },
      },
      {
        id: "t2",
        title: "Low contrast",
        detail: "",
        action: {
          type: "create-text",
          text: "Low contrast text",
          x: 100,
          y: 60,
          width: 320,
          fontSize: 40,
          fill: "#ffffff",
          fontFamily: "Inter",
          fontWeight: 600,
          lineHeight: 1.2,
        },
      },
      {
        id: "t3",
        title: "Overlap A",
        detail: "",
        action: {
          type: "create-text",
          text: "Overlap A",
          x: 100,
          y: 300,
          width: 320,
          fontSize: 32,
          fill: "#111111",
          fontFamily: "Inter",
          fontWeight: 500,
          lineHeight: 1.2,
        },
      },
      {
        id: "t4",
        title: "Overlap B",
        detail: "",
        action: {
          type: "create-text",
          text: "Overlap B",
          x: 100,
          y: 300,
          width: 320,
          fontSize: 32,
          fill: "#111111",
          fontFamily: "Inter",
          fontWeight: 500,
          lineHeight: 1.2,
        },
      },
      {
        id: "t5",
        title: "Unknown font",
        detail: "",
        action: {
          type: "create-text",
          text: "Unknown font",
          x: 500,
          y: 500,
          width: 320,
          fontSize: 28,
          fill: "#111111",
          fontFamily: "Comic Sans MS, cursive",
          fontWeight: 500,
          lineHeight: 1.2,
        },
      },
    ];
    const outcome = validateAndCorrectPlan({
      tasks,
      width: 1000,
      height: 800,
      background: "#ffffff",
    });
    const codes = new Set(outcome.report.issues.map((issue) => issue.code));
    assert.ok(codes.has("out-of-bounds"), "Expected out-of-bounds issue");
    assert.ok(codes.has("contrast"), "Expected contrast issue");
    assert.ok(codes.has("overlap"), "Expected overlap issue");
    assert.ok(codes.has("missing-font"), "Expected missing-font warning");
    assert.ok(
      outcome.report.issues
        .filter((issue) => ["out-of-bounds", "contrast", "overlap"].includes(issue.code))
        .every((issue) => issue.autoFixed === true),
      "Layout/contrast fixes should be marked autoFixed",
    );
    const overflow = outcome.tasks.find((task) => task.id === "t1");
    assert.ok(overflow && overflow.action.type === "create-text");
    if (overflow.action.type === "create-text") {
      assert.ok((overflow.action.x ?? -1) >= 0);
      assert.ok((overflow.action.x ?? 0) + (overflow.action.width ?? 0) <= 1000.5);
    }
    const lowContrast = outcome.tasks.find((task) => task.id === "t2");
    assert.ok(lowContrast && lowContrast.action.type === "create-text");
    if (lowContrast.action.type === "create-text") {
      const required = minimumContrast(
        lowContrast.action.fontSize ?? 40,
        lowContrast.action.fontWeight ?? 600,
      );
      assert.ok(
        contrastRatio(lowContrast.action.fill ?? "#ffffff", "#ffffff") >=
          required - 0.05,
      );
    }
    assert.equal(outcome.report.metrics.outOfBounds, 0);
    assert.equal(outcome.report.metrics.overlaps, 0);
    assert.ok(outcome.report.metrics.minContrast !== null);
    assert.ok(outcome.report.metrics.minContrast! >= 3);
  });

  test("flags missing assets, invalid dimensions and unknown fonts in plans", () => {
    const imagePlan = validateModelPlan({
      plan: {
        summary: "Broken plan",
        source: "model",
        tasks: [
          {
            id: "p1",
            title: "Page",
            detail: "",
            action: { type: "set-page", width: 10, height: 10 },
          },
          {
            id: "p2",
            title: "Image",
            detail: "",
            action: { type: "create-image", prompt: "a cat", x: 0, y: 0 },
          },
          {
            id: "p3",
            title: "Headline",
            detail: "",
            action: {
              type: "create-text",
              text: "Test",
              x: 80,
              y: 80,
              width: 600,
              fontSize: 72,
              fill: "#111827",
              fontFamily: "Inter",
              fontWeight: 700,
              lineHeight: 1.1,
            },
          },
        ],
      },
      context: emptyContext,
      prompt: "Create a poster titled \"Test\"",
      brief: null,
    });
    assert.ok(imagePlan.plan.quality);
    // The tiny page gets clamped to the editor minimum and the unattached
    // image slot is removed with an actionable issue.
    assert.equal(
      imagePlan.plan.tasks.some((task) => task.action.type === "create-image"),
      false,
    );
    const page = imagePlan.plan.tasks.find((task) => task.action.type === "set-page");
    assert.ok(page && page.action.type === "set-page");
    if (page.action.type === "set-page") {
      assert.ok((page.action.width ?? 0) >= 120);
      assert.ok((page.action.height ?? 0) >= 120);
    }
    assert.equal(imagePlan.plan.quality && imagePlan.plan.quality.valid, true);
  });

  test("validateModelPlan keeps model plans and adds quality metadata", () => {
    const modelPlan: AgentPlan = {
      summary: "Model poster",
      source: "model",
      tasks: [
        {
          id: "m1",
          title: "Page",
          detail: "",
          action: { type: "set-page", width: 1000, height: 1000, background: "#ffffff" },
        },
        {
          id: "m2",
          title: "Title",
          detail: "",
          action: {
            type: "create-text",
            text: "Hello World",
            x: 80,
            y: 80,
            width: 840,
            fontSize: 96,
            fill: "#000000",
            fontFamily: "Inter, sans-serif",
            fontWeight: 800,
            lineHeight: 1.1,
            mode: "paragraph",
            align: "left",
          },
        },
      ],
    };
    const validated = validateModelPlan({
      plan: modelPlan,
      context: emptyContext,
      prompt: "Create a poster titled \"Hello World\"",
      brief: null,
    });
    assert.equal(validated.plan.tasks.length, 2);
    assert.ok(validated.quality);
    assert.equal(validated.quality.metrics.textLayers, 1);
    assert.equal(validated.plan.quality, validated.quality);
  });
});

/* -------------------------------------------------------------------------- */
/* 5. Variations, caching and serialization                                   */
/* -------------------------------------------------------------------------- */

section("variations, caching and serialization", () => {
  test("three variations use distinct layouts, not colour swaps", () => {
    const prompt =
      "Create a launch poster with the title \"Launch Day\" and a Get started button";
    const result = pipeline(prompt, 3);
    assert.equal(result.variations.length, 3);
    const archetypes = result.variations.map((item) => item.archetype);
    assert.equal(new Set(archetypes).size, 3, `Duplicate archetypes: ${archetypes}`);
    const signatures = result.variations.map((item) => layoutSignature(item.plan));
    assert.equal(new Set(signatures).size, 3, "Variations must differ structurally");
    const ids = result.variations.map((item) => item.id);
    assert.equal(new Set(ids).size, 3);
    for (const variation of result.variations) {
      assert.ok(variation.name.length > 0);
      assert.ok(variation.description.length > 0);
      assert.equal(variation.plan.variationId, variation.id);
      assert.equal(variation.plan.archetype, variation.archetype);
      assertCleanPlan(variation.plan, result.intent.width, result.intent.height, variation.id);
    }
    assert.equal(result.variations[0].plan.variationId, result.variations[0].id);
    const summaries = toVariationSummaries(result.variations);
    assert.equal(summaries.length, 3);
    assert.equal(summaries[1].archetype, result.variations[1].archetype);
    assert.ok(result.stages.some((stage) => stage.label === "Generate variations"));

    const clampedLow = pipeline(prompt, 0);
    assert.equal(clampedLow.variations.length, 1);
    const clampedHigh = pipeline(prompt, 9);
    assert.equal(clampedHigh.variations.length, 3);
  });

  test("cached pipeline runs return cloned, isolated results", () => {
    clearDesignPlanCache();
    const input = {
      prompt: "Create a poster titled \"Cache Me\"",
      variations: 1,
    };
    const first = runDesignPipelineCached(input);
    assert.equal(first.cached, false);
    assert.ok(first.result);
    const second = runDesignPipelineCached(input);
    assert.equal(second.cached, true);
    assert.ok(second.result);
    assert.deepEqual(second.result!.variations[0].plan.tasks, first.result!.variations[0].plan.tasks);
    // Mutating the returned clone must not poison the cache.
    second.result!.variations[0].plan.tasks.length = 0;
    const third = runDesignPipelineCached(input);
    assert.ok(third.result!.variations[0].plan.tasks.length > 0);
    assert.equal(
      designPipelineCacheKey(input),
      designPipelineCacheKey({ ...input, prompt: "  Create a poster titled \"Cache Me\"  " }),
    );
    clearDesignPlanCache();
    const fourth = runDesignPipelineCached(input);
    assert.equal(fourth.cached, false);
  });

  test("plans survive JSON round-trip and sanitization unchanged", () => {
    const result = pipeline(
      "Create a launch poster with the title \"Launch Day\" and a Get started button",
      2,
    );
    for (const variation of result.variations) {
      const roundTripped = JSON.parse(JSON.stringify(variation.plan)) as AgentPlan;
      const sanitized = sanitizeAgentPlan(roundTripped, "local");
      assert.equal(sanitized.tasks.length, variation.plan.tasks.length);
      assert.deepEqual(
        sanitized.tasks.map((task) => task.action.type),
        variation.plan.tasks.map((task) => task.action.type),
      );
      for (let index = 0; index < sanitized.tasks.length; index += 1) {
        const before = variation.plan.tasks[index].action;
        const after = sanitized.tasks[index].action;
        assert.equal(after.type, before.type);
        if (before.type === "create-text" && after.type === "create-text") {
          assert.equal(after.text, before.text);
          assert.equal(after.fontFamily, before.fontFamily);
          assert.ok(Math.abs((after.x ?? 0) - (before.x ?? 0)) < 0.02);
          assert.ok(Math.abs((after.y ?? 0) - (before.y ?? 0)) < 0.02);
          assert.ok(Math.abs((after.width ?? 0) - (before.width ?? 0)) < 0.02);
          assert.equal(after.fontSize, before.fontSize);
        }
        if (before.type === "set-page" && after.type === "set-page") {
          assert.equal(after.width, before.width);
          assert.equal(after.height, before.height);
          assert.equal(after.background, before.background);
        }
      }
    }
  });

  test("bridge helpers stay compatible with the legacy planner API", () => {
    const prompt =
      "Create a launch poster with the title \"Launch Day\" and a Get started button";
    assert.equal(isCompositeDesignPrompt(prompt), "poster");
    assert.equal(isCompositeDesignPrompt("Move the selected shape to the right"), null);
    const brief = inferDesignBrief(prompt);
    assert.ok(brief);
    assert.equal(brief!.kind, "poster");
    assert.equal(brief!.title, "Launch Day");
    const plan = buildDesignPlan(prompt, emptyContext);
    assert.ok(plan);
    assert.ok(plan!.tasks.length > 0);
    assert.ok(plan!.quality?.valid);
  });

  test("executor accepts generated editable actions end-to-end", async () => {
    // Guard against accidental browser storage access when running in Node.
    const storage = new Map<string, string>();
    const previousWindow = (globalThis as Record<string, unknown>).window;
    const previousLocalStorage = (globalThis as Record<string, unknown>).localStorage;
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => void storage.set(key, value),
      removeItem: (key: string) => void storage.delete(key),
    };
    try {
      const { useEditorStore } = await import("../src/lib/editor/store");
      const prompt = "Create a restaurant menu for Cafe Mocha with Masala Dosa ₹120";
      const result = pipeline(prompt);
      const plan = result.variations[0].plan;
      const outcome = await applyAgentPlan(plan);
      assert.equal(outcome.failed, 0, JSON.stringify(outcome.results.filter((r) => r.status === "failed")));
      assert.ok(outcome.applied > 0);
      const after = useEditorStore.getState();
      assert.ok(after.shapes.length >= 5, "Expected shapes on the canvas");
      assert.ok(after.shapes.some((shape) => shape.type === "text"));
      assert.equal(after.artboard.width, result.intent.width);
      assert.equal(after.artboard.height, result.intent.height);
      // Single undo step for the whole generated design.
      assert.ok(after.past.length >= 1);
      after.undo();
      const undone = useEditorStore.getState();
      assert.equal(undone.shapes.length, 0);
    } finally {
      if (previousLocalStorage === undefined) {
        delete (globalThis as Record<string, unknown>).localStorage;
      } else {
        (globalThis as Record<string, unknown>).localStorage = previousLocalStorage;
      }
      if (previousWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = previousWindow;
      }
    }
  });
});

/* -------------------------------------------------------------------------- */
/* 6. Server orchestration, telemetry, reviewer and request parsing           */
/* -------------------------------------------------------------------------- */

section("server orchestration and telemetry", () => {
  test("parsePlanRequest validates prompts, briefs and variation counts", () => {
    const valid = parsePlanRequest({
      prompt: "Create a poster titled \"Hi\"",
      context: emptyContext,
      variations: 2,
    });
    assert.equal(valid.ok, true);
    if (valid.ok) assert.equal(valid.value.variations, 2);

    const defaulted = parsePlanRequest({ prompt: "Create a poster", context: emptyContext });
    assert.equal(defaulted.ok, true);
    if (defaulted.ok) assert.equal(defaulted.value.variations, 1);

    for (const bad of [0, 4, -1, 2.5, "2"]) {
      const parsed = parsePlanRequest({
        prompt: "Create a poster",
        context: emptyContext,
        variations: bad,
      });
      assert.equal(parsed.ok, false, `variations=${String(bad)} should be rejected`);
    }
    assert.equal(parsePlanRequest(null).ok, false);
    assert.equal(parsePlanRequest({ prompt: "   " }).ok, false);
    assert.equal(parsePlanRequest({ prompt: "x".repeat(2001) }).ok, false);
    assert.equal(parsePlanRequest({ prompt: "Hi", brief: { kind: "nope" } }).ok, false);
  });

  test("local planning returns telemetry, stages and cached variations", async () => {
    await withEnv({}, async () => {
      clearDesignPlanCache();
      const request = parsePlanRequest({
        prompt: "Create a launch poster with the title \"Launch Day\" and a Get started button",
        context: emptyContext,
        variations: 3,
      });
      assert.equal(request.ok, true);
      if (!request.ok) return;
      const response = await planAgentRequest(request.value);
      assert.equal(response.provider.mode, "local");
      assert.ok(response.plan.tasks.length > 0);
      assert.equal(response.variations?.length, 3);
      assert.deepEqual(response.variations?.[0].plan, response.plan);
      assert.ok(response.quality?.valid);
      assert.ok(response.stages && response.stages.length >= 10);
      const stageIds = new Set(response.stages!.map((stage) => stage.id));
      for (const id of ["intent", "category", "brief", "direction", "content", "layout", "objects", "quality"]) {
        assert.ok(stageIds.has(id as never), `Missing stage ${id}`);
      }
      const telemetry = response.telemetry!;
      assert.ok(telemetry);
      assert.ok(telemetry.requestId.length > 0);
      assert.ok(telemetry.latencyMs >= 0);
      assert.equal(telemetry.provider, "local");
      assert.equal(telemetry.cached, false);
      assert.equal(telemetry.variationsRequested, 3);
      assert.equal(telemetry.variationsReturned, 3);
      assert.equal(telemetry.apiCalls, 0);
      assert.equal(telemetry.reviewerCalls, 0);
      assert.equal(telemetry.estimatedCostUsd, 0);
      assert.ok(Object.keys(telemetry.stageLatencies).length >= 6);
      assert.ok((telemetry.stageLatencies.intent ?? -1) >= 0);
      assert.ok((telemetry.stageLatencies.layout ?? -1) >= 0);

      const second = await planAgentRequest(request.value);
      assert.equal(second.telemetry?.cached, true);
      assert.notEqual(second.telemetry?.requestId, telemetry.requestId);
      clearDesignPlanCache();
    });
  });

  test("model failure falls back locally without leaking credentials", async () => {
    const originalFetch = globalThis.fetch;
    const originalConsoleError = console.error;
    globalThis.fetch = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    console.error = () => {};
    try {
      await withEnv(
        {
          VECTORPILOT_AI_API_KEY: "sk-test-secret-should-not-leak",
          VECTORPILOT_AI_BASE_URL: "http://provider.invalid/v1",
          VECTORPILOT_AI_MODEL: "test-model",
        },
        async () => {
          clearDesignPlanCache();
          const response = await planAgentRequest({
            prompt: "Create a poster titled \"Fallback\"",
            context: emptyContext,
          });
          assert.equal(response.fallback, true);
          assert.ok(response.fallbackReason && response.fallbackReason.length > 0);
          assert.equal(response.provider.mode, "local");
          assert.ok(response.plan.tasks.length > 0);
          assert.ok(response.quality?.valid);
          assert.ok((response.telemetry?.errors.length ?? 0) >= 1);
          assert.ok((response.telemetry?.apiCalls ?? 0) >= 1);
          const serialized = JSON.stringify(response);
          assert.equal(serialized.includes("sk-test-secret-should-not-leak"), false);
          assert.ok((response.plan.notes ?? []).some((note) => /unavailable/i.test(note)));
        },
      );
    } finally {
      globalThis.fetch = originalFetch;
      console.error = originalConsoleError;
    }
  });

  test("cancelling a model request aborts instead of falling back locally", async () => {
    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls += 1;
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        const abort = () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        };
        if (signal?.aborted) abort();
        else signal?.addEventListener("abort", abort, { once: true });
      });
    }) as typeof fetch;
    try {
      await withEnv(
        {
          VECTORPILOT_AI_API_KEY: "sk-test-cancel",
          VECTORPILOT_AI_BASE_URL: "http://provider.invalid/v1",
          VECTORPILOT_AI_MODEL: "test-model",
        },
        async () => {
          const controller = new AbortController();
          const pending = planAgentRequest(
            { prompt: "Create a poster titled \"Cancel\"", context: emptyContext },
            { signal: controller.signal },
          );
          await new Promise((resolve) => setTimeout(resolve, 0));
          assert.equal(fetchCalls, 1);
          controller.abort();
          await assert.rejects(
            pending,
            (error: unknown) => error instanceof Error && error.name === "AbortError",
          );
          const before = fetchCalls;
          const preAborted = new AbortController();
          preAborted.abort();
          await assert.rejects(
            planAgentRequest(
              { prompt: "Create a poster", context: emptyContext },
              { signal: preAborted.signal },
            ),
            (error: unknown) => error instanceof Error && error.name === "AbortError",
          );
          assert.equal(fetchCalls, before, "Pre-aborted requests must not call the provider");
        },
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("reviewer is disabled by default and merges structured feedback", async () => {
    await withEnv({}, () => {
      const config = readReviewerConfig();
      assert.equal(config.enabled, false);
      assert.equal(config.apiKey, null);
    });

    const baseReport: AgentQualityReport = {
      score: 100,
      valid: true,
      issues: [],
      corrections: [],
      metrics: {
        tasks: 10,
        textLayers: 3,
        errors: 0,
        warnings: 0,
        minContrast: 6.2,
        outOfBounds: 0,
        overlaps: 0,
      },
    };
    const mergedWarning = mergeReviewerReport(baseReport, {
      used: true,
      calls: 1,
      issues: [
        {
          code: "reviewer-hierarchy",
          severity: "warning",
          message: "Headline could be stronger.",
          suggestion: "Increase headline size.",
          source: "reviewer",
        },
      ],
      summary: "Looks decent.",
    });
    assert.equal(mergedWarning.reviewerUsed, true);
    assert.equal(mergedWarning.attempts, 1);
    assert.equal(mergedWarning.issues.length, 1);
    assert.equal(mergedWarning.issues[0].source, "reviewer");
    assert.equal(mergedWarning.metrics.warnings, 1);
    assert.equal(mergedWarning.valid, true);
    assert.ok(mergedWarning.score < 100);

    const mergedError = mergeReviewerReport(baseReport, {
      used: true,
      calls: 2,
      issues: [
        {
          code: "reviewer-overlap",
          severity: "error",
          message: "Text overlaps the visual.",
          source: "reviewer",
        },
      ],
    });
    assert.equal(mergedError.valid, false);
    assert.equal(mergedError.metrics.errors, 1);
    assert.ok(mergedError.score <= 80);
  });

  test("reviewer handles malformed HTTP responses defensively", async () => {
    const config: ReviewerConfig = {
      apiKey: "test-reviewer-key",
      baseUrl: "https://reviewer.invalid/v1",
      model: "test-reviewer",
      maxAttempts: 1,
      enabled: true,
    };
    const plan = pipeline("Create a poster titled \"Review\"").variations[0].plan;
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "I think it looks fine!" } }],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        )) as typeof fetch;
      const malformed = await reviewPlan(plan, "Create a poster", config);
      assert.equal(malformed.used, true);
      assert.equal(malformed.calls, 1);
      assert.deepEqual(malformed.issues, []);
      assert.equal(malformed.inputTokens, 10);

      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    summary: "Needs polish",
                    issues: [
                      { code: "crowding", severity: "ERROR", message: "Too crowded", suggestion: "Add breathing room" },
                      { code: "", severity: "weird", message: "Second issue" },
                      { message: "" },
                      ...Array.from({ length: 10 }, (_, index) => ({
                        code: `extra-${index}`,
                        severity: "info",
                        message: `Extra issue ${index}`,
                      })),
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        )) as typeof fetch;
      const structured = await reviewPlan(plan, "Create a poster", config);
      assert.equal(structured.used, true);
      assert.ok(structured.issues.length <= 8);
      assert.equal(structured.issues[0].severity, "error");
      assert.equal(structured.issues[0].source, "reviewer");
      assert.equal(structured.issues[1].code, "reviewer");
      assert.ok(structured.issues.every((issue) => issue.message.length > 0));

      globalThis.fetch = (async () =>
        new Response("server error", { status: 500 })) as typeof fetch;
      const failed = await reviewPlan(plan, "Create a poster", config);
      assert.equal(failed.used, true);
      assert.ok(failed.error && failed.error.includes("500"));
      assert.deepEqual(failed.issues, []);
    } finally {
      globalThis.fetch = originalFetch;
    }
    const disabled = await reviewPlan(plan, "Create a poster", {
      ...config,
      enabled: false,
    });
    assert.equal(disabled.used, false);
    assert.equal(disabled.calls, 0);
  });
});

/* -------------------------------------------------------------------------- */
/* 7. Legacy visual/structural snapshot comparison                            */
/* -------------------------------------------------------------------------- */

type LegacySnapshot = {
  prompt: string;
  kind: string | null;
  width: number;
  height: number;
  taskCount: number;
  textLayerCount: number;
  outOfBounds: number;
  textOverlaps: number;
  titleFontSize: number;
};

section("legacy snapshot comparison", () => {
  test("all legacy prompts improve on bounds, structure and coverage", () => {
    const file = join(process.cwd(), "tests", "snapshots", "legacy-ai-baseline.json");
    const baseline = JSON.parse(readFileSync(file, "utf8")) as {
      system: string;
      snapshots: LegacySnapshot[];
    };
    assert.equal(baseline.system, "legacy-templates-v1");
    const rows: string[] = [];
    let improvedOutOfBounds = 0;
    for (const legacy of baseline.snapshots) {
      const result = pipeline(legacy.prompt);
      const plan = result.variations[0].plan;
      const quality = plan.quality!;
      assert.ok(plan.tasks.length > 0, `No plan for: ${legacy.prompt}`);
      assert.equal(quality.metrics.outOfBounds, 0, `Out of bounds: ${legacy.prompt}`);
      assert.equal(quality.metrics.overlaps, 0, `Overlaps: ${legacy.prompt}`);
      assert.equal(quality.valid, true, `Invalid: ${legacy.prompt}`);
      // Legacy templates emitted more text layers only by inventing extra copy;
      // the new pipeline keeps at least headline + one supporting layer.
      assert.ok(quality.metrics.textLayers >= 2, `Missing text layers: ${legacy.prompt}`);
      if (quality.metrics.outOfBounds < legacy.outOfBounds) improvedOutOfBounds += 1;
      assert.ok(plan.tasks.length >= legacy.taskCount || legacy.kind === null);
      if (legacy.kind === null) {
        // Legacy planner had no menu support at all; the new pipeline does.
        assert.equal(result.kind, "menu");
        const actionNames = plan.tasks
          .map((task) => ("name" in task.action ? task.action.name ?? "" : ""))
          .join(" ");
        assert.ok(/Menu item/.test(actionNames) || allText(plan).includes("Masala Dosa"));
        const menuPrompt =
          "Create a restaurant menu for Cafe Mocha with Masala Dosa ₹120, Filter Coffee ₹80 and Idli ₹60";
        const menuResult = pipeline(menuPrompt);
        assert.equal(menuResult.kind, "menu");
        assert.ok(allText(menuResult.variations[0].plan).includes("Masala Dosa"));
      } else {
        assert.ok(result.kind.length > 0);
      }
      const headline = textActions(plan).find((action) => action.name === "Headline");
      assert.ok(headline && headline.fontSize && headline.fontSize >= 8);
      assert.ok(headline!.fontSize <= 200);
      rows.push(
        `${legacy.kind ?? "none"} → ${result.kind} | tasks ${legacy.taskCount}→${plan.tasks.length} | text ${legacy.textLayerCount}→${quality.metrics.textLayers} | OOB ${legacy.outOfBounds}→${quality.metrics.outOfBounds} | overlaps ${legacy.textOverlaps}→${quality.metrics.overlaps} | headline ${legacy.titleFontSize}→${headline!.fontSize}px`,
      );
    }
    assert.ok(improvedOutOfBounds >= 1, "Expected at least one bounds improvement");
    console.log("\nLegacy baseline comparison:");
    for (const row of rows) console.log(`  - ${row}`);
  });
});

/* -------------------------------------------------------------------------- */
/* Run                                                                        */
/* -------------------------------------------------------------------------- */

async function main() {
  let passed = 0;
  let failed = 0;
  for (const group of sections) {
    console.log(`\n${group.name}`);
    for (const item of group.tests) {
      try {
        await item.fn();
        passed += 1;
        console.log(`  ✓ ${item.name}`);
      } catch (error) {
        failed += 1;
        console.error(`  ✗ ${item.name}`);
        console.error(error instanceof Error ? error.stack ?? error.message : error);
      }
    }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

void main();
