/**
 * Semantic, constraint-based layout engine for the AI design pipeline.
 *
 * Every archetype produces ordinary editable VectorPilot layers measured with
 * the deterministic typography engine. Text blocks are fitted to their allotted
 * regions, stacked without overlap, and kept inside safe margins; decorative
 * shapes stay behind the content in z-order. The quality stage validates the
 * result and corrects any residual overflow or contrast issue.
 */

import type { TextAlign } from "@/lib/editor/types";
import {
  addOrnamentDivider,
  addProductStage,
  decorateBackdrop,
  decorateFrame,
} from "./assets";
import type { DesignKind } from "./brief";
import { ensureContrast, minimumContrast } from "./color-intelligence";
import {
  categoryLabel,
  type DesignContent,
  type MenuRow,
} from "./content";
import type {
  DesignPalette,
  DesignSystem,
  LayoutArchetype,
  SpacingSystem,
  TypographySystem,
} from "./design-system";
import type { DesignIntent } from "./design-intent";
import type { AgentDraft } from "./planner-shared";
import { fitTextBlock, makeTextAction } from "./typography";

export type LayoutInput = {
  intent: DesignIntent;
  system: DesignSystem;
  content: DesignContent;
  archetype: LayoutArchetype;
  variation: number;
};

export type LayoutResult = {
  drafts: AgentDraft[];
  archetype: LayoutArchetype;
  content: DesignContent;
};

type Align = TextAlign;

type Ctx = {
  W: number;
  H: number;
  minDim: number;
  maxDim: number;
  vertical: boolean;
  wide: boolean;
  kind: DesignKind;
  style: DesignSystem["style"];
  intent: DesignIntent;
  system: DesignSystem;
  content: DesignContent;
  archetype: LayoutArchetype;
  variation: number;
  drafts: AgentDraft[];
  type: TypographySystem;
  space: SpacingSystem;
  /** Alias consumed by the shared asset helpers. */
  spacing: SpacingSystem;
  palette: DesignPalette;
};

function r(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function push(
  ctx: Ctx,
  title: string,
  detail: string,
  action: AgentDraft["action"],
): void {
  ctx.drafts.push({ title, detail, action });
}

function line(
  ctx: Ctx,
  name: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  stroke: string,
  width = ctx.space.borderWidth,
): void {
  push(ctx, `Add ${name.toLowerCase()}`, "Layout rule", {
    type: "create-line",
    x1: r(x1),
    y1: r(y1),
    x2: r(x2),
    y2: r(y2),
    stroke,
    strokeWidth: Math.max(1, width),
    name,
  });
}

function card(
  ctx: Ctx,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  radius = ctx.space.radius,
  opacity = 1,
): void {
  push(ctx, `Add ${name.toLowerCase()}`, "Layout panel", {
    type: "create-rect",
    x: r(x),
    y: r(y),
    width: r(Math.max(1, w)),
    height: r(Math.max(1, h)),
    radius: r(Math.max(0, radius)),
    fill,
    opacity,
    name,
  });
}

function circle(
  ctx: Ctx,
  name: string,
  cx: number,
  cy: number,
  size: number,
  fill: string,
  opacity = 1,
): void {
  push(ctx, `Add ${name.toLowerCase()}`, "Decorative shape", {
    type: "create-ellipse",
    x: r(cx - size / 2),
    y: r(cy - size / 2),
    width: r(Math.max(1, size)),
    height: r(Math.max(1, size)),
    fill,
    opacity,
    name,
  });
}

function star(
  ctx: Ctx,
  name: string,
  cx: number,
  cy: number,
  size: number,
  fill: string,
  points = 5,
  opacity = 1,
): void {
  push(ctx, `Add ${name.toLowerCase()}`, "Decorative motif", {
    type: "create-star",
    x: r(cx - size / 2),
    y: r(cy - size / 2),
    width: r(size),
    height: r(size),
    points,
    innerRatio: 0.44,
    fill,
    opacity,
    name,
  });
}

/* -------------------------------------------------------------------------- */
/* Content primitives                                                         */
/* -------------------------------------------------------------------------- */

type AddTextArgs = {
  name: string;
  text: string;
  x: number;
  y: number;
  width: number;
  maxHeight: number;
  size: number;
  minSize?: number;
  font?: "heading" | "body";
  weight?: number;
  color: string;
  align: Align;
  lineHeight?: number;
  uppercase?: boolean;
  italic?: boolean;
  on?: string;
  opacity?: number;
  detail?: string;
};

type PlacedText = {
  height: number;
  fontSize: number;
  bottom: number;
  width: number;
};

function addText(ctx: Ctx, args: AddTextArgs): PlacedText {
  const y = args.y;
  if (!args.text.trim() || args.width <= 0 || args.maxHeight <= 0) {
    return { height: 0, fontSize: 0, bottom: y, width: 0 };
  }
  const font = args.font ?? "body";
  const weight =
    args.weight ??
    (font === "heading" ? ctx.type.headingWeight : ctx.type.bodyWeight);
  const family =
    font === "heading" ? ctx.type.headingFont : ctx.type.bodyFont;
  const lineHeight =
    args.lineHeight ??
    (font === "heading"
      ? ctx.type.titleLineHeight
      : ctx.type.bodyLineHeight);
  const displayText = args.uppercase
    ? args.text.toLocaleUpperCase()
    : args.text;
  const width = Math.max(24, args.width);
  const baseSize = clamp(Math.round(args.size), 8, 500);
  const fit = fitTextBlock({
    text: displayText,
    width,
    maxHeight: Math.max(lineHeight * 8, args.maxHeight),
    baseSize,
    minSize: Math.min(
      baseSize,
      Math.max(8, Math.round(args.minSize ?? Math.min(baseSize, 12))),
    ),
    absoluteMinSize: 8,
    fontWeight: weight,
    fontFamily: family,
    lineHeight,
    uppercase: false,
  });
  const on = args.on ?? ctx.palette.background;
  const fill = ensureContrast(
    args.color,
    on,
    Math.min(7, minimumContrast(fit.fontSize, weight)),
  );
  const action = makeTextAction({
    name: args.name,
    x: r(args.x),
    y: r(y),
    width: r(width),
    fontSize: fit.fontSize,
    fontFamily: family,
    fontWeight: weight,
    fontStyle: args.italic ? "italic" : "normal",
    fill,
    align: args.align,
    lineHeight,
    mode: "paragraph",
    ...(args.opacity !== undefined ? { opacity: args.opacity } : {}),
    text: displayText,
  });
  push(
    ctx,
    `Add ${args.name.toLowerCase()}`,
    args.detail ?? "Editable text layer",
    action,
  );
  return {
    height: fit.height,
    fontSize: fit.fontSize,
    bottom: y + fit.height,
    width: fit.width,
  };
}

function addEyebrow(
  ctx: Ctx,
  text: string,
  x: number,
  y: number,
  width: number,
  align: Align,
  maxHeight = ctx.type.captionSize * 3,
): PlacedText {
  return addText(ctx, {
    name: "Eyebrow label",
    text,
    x,
    y,
    width,
    maxHeight,
    size: Math.max(ctx.type.captionSize + 1, 11),
    minSize: 9,
    font: "heading",
    weight: 700,
    color: ctx.palette.accentInk,
    align,
    lineHeight: 1.3,
    uppercase: true,
    detail: "Category or invitation label",
  });
}

function addSubtitle(
  ctx: Ctx,
  x: number,
  y: number,
  width: number,
  align: Align,
  maxHeight: number,
  color = ctx.palette.mutedText,
  on?: string,
): PlacedText {
  return addText(ctx, {
    name: "Subtitle",
    text: ctx.content.subtitle,
    x,
    y,
    width,
    maxHeight,
    size: ctx.type.subheadingSize,
    minSize: 11,
    font: "body",
    weight: 500,
    color,
    align,
    lineHeight: 1.32,
    on,
    detail: "Supporting line",
  });
}

function addDetails(
  ctx: Ctx,
  x: number,
  y: number,
  width: number,
  align: Align,
  maxHeight: number,
  color = ctx.palette.text,
  on?: string,
  size?: number,
  name = "Details",
): PlacedText {
  if (ctx.content.details.length === 0) {
    return { height: 0, fontSize: 0, bottom: y, width: 0 };
  }
  return addText(ctx, {
    name,
    text: ctx.content.details.join("\n"),
    x,
    y,
    width,
    maxHeight,
    size: size ?? ctx.type.bodySize + 1,
    minSize: 10,
    font: "body",
    weight: 500,
    color,
    align,
    lineHeight: ctx.type.bodyLineHeight,
    on,
    detail: "Event, offer or product facts",
  });
}

function addContact(
  ctx: Ctx,
  x: number,
  y: number,
  width: number,
  align: Align,
  maxHeight: number,
  color = ctx.palette.mutedText,
  on?: string,
  weight = 500,
): PlacedText {
  return addText(ctx, {
    name: "Contact details",
    text: ctx.content.contact,
    x,
    y,
    width,
    maxHeight,
    size: ctx.type.bodySize,
    minSize: 9,
    font: "body",
    weight,
    color,
    align,
    lineHeight: 1.35,
    on,
    detail: "Contact information",
  });
}

function addHashtags(
  ctx: Ctx,
  x: number,
  y: number,
  width: number,
  align: Align,
  maxHeight: number,
  on?: string,
): PlacedText {
  return addText(ctx, {
    name: "Hashtags",
    text: ctx.content.hashtags,
    x,
    y,
    width,
    maxHeight,
    size: ctx.type.captionSize + 1,
    minSize: 9,
    font: "body",
    weight: 600,
    color: ctx.palette.accentInk,
    align,
    lineHeight: 1.35,
    on,
    detail: "Social hashtags",
  });
}

type CtaOptions = {
  align: "left" | "center" | "right";
  maxHeight?: number;
  on?: string;
};

function addCta(
  ctx: Ctx,
  text: string,
  x: number,
  y: number,
  width: number,
  opts: CtaOptions,
): { height: number; width: number; x: number; bottom: number } {
  const trimmed = text.trim();
  if (!trimmed) {
    return { height: 0, width: 0, x, bottom: y };
  }
  const size = clamp(Math.round(ctx.type.subheadingSize * 0.92), 12, 32);
  const padX = clamp(Math.round(size * 0.95), 14, 42);
  const padY = clamp(Math.round(size * 0.52), 8, 20);
  const maxHeight = opts.maxHeight ?? size * 2.8;
  const fit = fitTextBlock({
    text: trimmed,
    width: Math.max(24, width - padX * 2),
    maxHeight: Math.max(16, maxHeight - padY * 2),
    baseSize: size,
    minSize: 11,
    absoluteMinSize: 8,
    fontWeight: 700,
    fontFamily: ctx.type.bodyFont,
    lineHeight: 1.2,
  });
  const buttonWidth = Math.min(
    width,
    Math.max(72, fit.maxLineWidth + padX * 2 + 6),
  );
  const buttonHeight = fit.height + padY * 2;
  const bx =
    opts.align === "left"
      ? x
      : opts.align === "right"
        ? x + width - buttonWidth
        : x + (width - buttonWidth) / 2;
  const radius = Math.max(6, Math.min(buttonHeight / 2, ctx.space.radius + 4));
  card(
    ctx,
    "Call-to-action button",
    bx,
    y,
    buttonWidth,
    buttonHeight,
    ctx.palette.accent,
    radius,
  );
  addText(ctx, {
    name: "Call-to-action label",
    text: trimmed,
    x: bx + padX,
    y: y + padY,
    width: Math.max(24, buttonWidth - padX * 2),
    maxHeight: Math.max(14, buttonHeight - padY * 2),
    size: fit.fontSize,
    minSize: 8,
    font: "body",
    weight: 700,
    color: ctx.palette.onAccent,
    align: "center",
    lineHeight: 1.2,
    on: ctx.palette.accent,
    detail: "Call-to-action button label",
  });
  return {
    height: buttonHeight,
    width: buttonWidth,
    x: bx,
    bottom: y + buttonHeight,
  };
}

/* -------------------------------------------------------------------------- */
/* QR / barcode placement                                                     */
/* -------------------------------------------------------------------------- */

type CodePlan = {
  qr: number;
  barW: number;
  barH: number;
  hasQr: boolean;
  hasBar: boolean;
  stacked: boolean;
  width: number;
  height: number;
};

function codePlan(ctx: Ctx, maxWidth: number, maxHeight?: number): CodePlan {
  const hasQr = Boolean(ctx.content.qr);
  const hasBar = Boolean(ctx.content.barcode);
  if (!hasQr && !hasBar) {
    return {
      qr: 0,
      barW: 0,
      barH: 0,
      hasQr,
      hasBar,
      stacked: false,
      width: 0,
      height: 0,
    };
  }
  const gap = Math.max(6, ctx.space.sm * 1.2);
  const qrTarget = clamp(
    Math.min(ctx.minDim * 0.24, ctx.W * 0.28, 230),
    64,
    230,
  );
  const qr = hasQr
    ? Math.max(64, Math.min(qrTarget, Math.max(64, maxWidth)))
    : 0;
  const barTarget = clamp(Math.min(ctx.W * 0.42, 340), 96, 320);
  const barW = hasBar
    ? Math.max(80, Math.min(barTarget, Math.max(80, maxWidth)))
    : 0;
  let barH = hasBar ? clamp(barW * 0.34, 48, 120) : 0;
  let qrSize = qr;
  if (hasQr && hasBar) {
    if (maxWidth >= qr + gap + barW) {
      const stacked = false;
      const height = Math.max(qr, barH);
      if (maxHeight !== undefined && height > maxHeight) {
        const scale = Math.max(0.55, maxHeight / height);
        qrSize = Math.max(64, qr * scale);
        const nextBarW = Math.max(80, barW * scale);
        barH = Math.max(48, barH * scale);
        const nextStacked = maxWidth < qrSize + gap + nextBarW;
        return {
          qr: qrSize,
          barW: nextBarW,
          barH,
          hasQr,
          hasBar,
          stacked: nextStacked,
          width: nextStacked
            ? Math.max(qrSize, nextBarW)
            : qrSize + gap + nextBarW,
          height: nextStacked
            ? qrSize + gap + barH
            : Math.max(qrSize, barH),
        };
      }
      return {
        qr: qrSize,
        barW,
        barH,
        hasQr,
        hasBar,
        stacked,
        width: qrSize + gap + barW,
        height,
      };
    }
    const stacked = true;
    const height = qr + gap + barH;
    if (maxHeight !== undefined && height > maxHeight) {
      const scale = Math.max(0.55, maxHeight / height);
      qrSize = Math.max(64, qr * scale);
      barH = Math.max(48, barH * scale);
    }
    return {
      qr: qrSize,
      barW,
      barH,
      hasQr,
      hasBar,
      stacked,
      width: Math.max(qrSize, barW),
      height: qrSize + gap + barH,
    };
  }
  if (hasQr) {
    if (maxHeight !== undefined && qr > maxHeight) {
      qrSize = Math.max(64, Math.min(qr, maxHeight));
    }
    return {
      qr: qrSize,
      barW: 0,
      barH: 0,
      hasQr,
      hasBar,
      stacked: false,
      width: qrSize,
      height: qrSize,
    };
  }
  if (maxHeight !== undefined && barH > maxHeight) {
    barH = Math.max(48, maxHeight);
    return {
      qr: 0,
      barW,
      barH,
      hasQr,
      hasBar,
      stacked: false,
      width: barW,
      height: barH,
    };
  }
  return {
    qr: 0,
    barW,
    barH,
    hasQr,
    hasBar,
    stacked: false,
    width: barW,
    height: barH,
  };
}

type PlaceCodesOptions = {
  x: number;
  y: number;
  width: number;
  align: "left" | "center" | "right";
  maxHeight?: number;
};

function placeCodes(
  ctx: Ctx,
  opts: PlaceCodesOptions,
): { width: number; height: number; bottom: number } {
  const plan = codePlan(ctx, opts.width, opts.maxHeight);
  if (plan.width <= 0 || plan.height <= 0) {
    return { width: 0, height: 0, bottom: opts.y };
  }
  const gap = Math.max(6, ctx.space.sm * 1.2);
  const pad = clamp(Math.round(ctx.space.xs * 1.6), 5, 12);
  const originX =
    opts.align === "left"
      ? opts.x
      : opts.align === "right"
        ? opts.x + opts.width - plan.width
        : opts.x + (opts.width - plan.width) / 2;
  let qrX = originX;
  let barX = originX;
  let barY = opts.y;
  if (plan.hasQr && plan.hasBar) {
    if (plan.stacked) {
      qrX = originX + (plan.width - plan.qr) / 2;
      barX = originX + (plan.width - plan.barW) / 2;
      barY = opts.y + plan.qr + gap;
    } else {
      qrX = originX;
      barX = originX + plan.qr + gap;
      barY = opts.y + (plan.height - plan.barH) / 2;
    }
  } else if (plan.hasQr) {
    qrX = originX;
  } else {
    barX = originX;
  }
  const radius = Math.max(4, ctx.space.radius * 0.5);

  if (plan.hasQr && ctx.content.qr) {
    card(
      ctx,
      "QR card backing",
      qrX - pad,
      opts.y - pad,
      plan.qr + pad * 2,
      plan.qr + pad * 2,
      "#ffffff",
      radius,
    );
    push(ctx, "Add QR code", "Scannable QR code layer", {
      type: "create-qr",
      data: ctx.content.qr.data,
      x: r(qrX),
      y: r(opts.y),
      size: r(plan.qr),
      fill: "#111827",
      background: "#ffffff",
      quietZone: 4,
      errorCorrection: "M",
      name: "QR code",
    });
  }
  if (plan.hasBar && ctx.content.barcode) {
    card(
      ctx,
      "Barcode card backing",
      barX - pad,
      barY - pad,
      plan.barW + pad * 2,
      plan.barH + pad * 2,
      "#ffffff",
      radius,
    );
    push(ctx, "Add barcode", "Editable barcode layer", {
      type: "create-barcode",
      data: ctx.content.barcode.data,
      format: ctx.content.barcode.format,
      x: r(barX),
      y: r(barY),
      width: r(plan.barW),
      height: r(plan.barH),
      showText: true,
      fontSize: clamp(Math.round(plan.barH * 0.16), 8, 18),
      fill: "#111827",
      background: "#ffffff",
      quietZone: 8,
      name: "Barcode",
    });
  }
  return {
    width: plan.width + pad * 2,
    height: plan.height + pad * 2,
    bottom: opts.y + plan.height + pad,
  };
}

/* -------------------------------------------------------------------------- */
/* Visual stage helpers                                                       */
/* -------------------------------------------------------------------------- */

/** Draws an editable vector hero panel and, when requested, an image slot. */
function addHeroVisual(
  ctx: Ctx,
  box: { x: number; y: number; width: number; height: number },
  variant = 0,
): void {
  const { x, y, width, height } = box;
  if (width < 24 || height < 24) return;
  const radius = Math.max(0, ctx.space.radius);
  const productKind =
    ctx.kind === "product" ||
    ctx.kind === "label" ||
    ctx.kind === "packaging";
  const panelFill = ctx.palette.dark
    ? ctx.palette.surface
    : ctx.palette.accentSoft;
  card(ctx, "Visual panel", x, y, width, height, panelFill, radius);
  const minSide = Math.min(width, height);
  const cx = x + width * (variant % 2 === 0 ? 0.56 : 0.44);
  const cy = y + height * 0.5;

  if (productKind) {
    addProductStage(ctx.drafts, ctx, cx, cy, minSide * 0.86);
  } else {
    // Editorial/abstract geometric scene kept strictly inside the panel.
    const big = minSide * 0.62;
    const bx = clamp(cx - big / 2, x + width * 0.08, x + width - big - width * 0.04);
    const by = clamp(cy - big / 2, y + height * 0.1, y + height - big - height * 0.06);
    push(ctx, "Add hero motif", "Editable vector illustration", {
      type: "create-ellipse",
      x: r(bx),
      y: r(by),
      width: r(big),
      height: r(big),
      fill: ctx.palette.accent,
      opacity: ctx.palette.dark ? 0.45 : 0.72,
      name: "Hero motif disc",
    });
    const inner = big * 0.62;
    push(ctx, "Add hero motif ring", "Editable vector illustration", {
      type: "create-ellipse",
      x: r(bx + (big - inner) / 2),
      y: r(by + (big - inner) / 2),
      width: r(inner),
      height: r(inner),
      fill: panelFill,
      name: "Hero motif ring",
    });
    const spark =
      ctx.style === "playful" || ctx.style === "festival"
        ? 5
        : 4;
    const sparkle = minSide * 0.16;
    star(
      ctx,
      "Hero sparkle",
      clamp(bx + big * 0.86, x + sparkle / 2 + 4, x + width - sparkle / 2 - 4),
      clamp(by + big * 0.12, y + sparkle / 2 + 4, y + height - sparkle / 2 - 4),
      sparkle,
      ctx.palette.highlight,
      spark,
    );
    const blockW = width * 0.34;
    const blockH = height * 0.22;
    push(ctx, "Add hero block", "Editable geometric shape", {
      type: "create-rect",
      x: r(x + width * 0.07),
      y: r(y + height - blockH - height * 0.09),
      width: r(blockW),
      height: r(blockH),
      radius: r(Math.min(blockH / 2, radius + 4)),
      fill: ctx.palette.highlight,
      opacity: 0.85,
      name: "Hero accent block",
    });
    for (let index = 0; index < 3; index += 1) {
      const dot = minSide * 0.035;
      circle(
        ctx,
        "Hero dot",
        x + width * (0.14 + index * 0.09),
        y + height * 0.14 + (index % 2) * dot * 1.6,
        dot,
        ctx.palette.accent,
        0.85,
      );
    }
  }

  if (ctx.content.imagePrompt) {
    const inset = clamp(minSide * 0.035, 4, 16);
    push(ctx, "Add generated hero image", "AI-generated image slot", {
      type: "create-image",
      prompt: ctx.content.imagePrompt,
      x: r(x + inset),
      y: r(y + inset),
      width: r(width - inset * 2),
      height: r(height - inset * 2),
      opacity: 1,
      name: "Hero image",
    });
  }
}

function addCertificateSeal(ctx: Ctx, cx: number, cy: number, size: number): void {
  const outer = ctx.palette.accent;
  const inner = ctx.palette.panel;
  circle(ctx, "Certificate seal outer", cx, cy, size, outer);
  circle(ctx, "Certificate seal inner", cx, cy, size * 0.82, inner);
  star(ctx, "Certificate seal star", cx, cy, size * 0.58, outer, 12);
  circle(ctx, "Certificate seal core", cx, cy, size * 0.16, inner);
}

function addSignatures(
  ctx: Ctx,
  x: number,
  y: number,
  width: number,
  maxHeight: number,
): number {
  const gap = ctx.space.lg;
  const colW = (width - gap) / 2;
  const captionSize = Math.max(9, ctx.type.captionSize);
  const captionH = Math.min(maxHeight * 0.45, captionSize * 2);
  if (captionH < 8) return y;
  const lineY = y + 1;
  line(ctx, "Signature line left", x, lineY, x + colW, lineY, ctx.palette.mutedText, 1);
  line(
    ctx,
    "Signature line right",
    x + colW + gap,
    lineY,
    x + width,
    lineY,
    ctx.palette.mutedText,
    1,
  );
  const captionY = lineY + Math.max(4, ctx.space.xs);
  const left = addText(ctx, {
    name: "Signatory label",
    text: "Authorised Signatory",
    x,
    y: captionY,
    width: colW,
    maxHeight: captionH,
    size: captionSize,
    minSize: 8,
    color: ctx.palette.mutedText,
    align: "center",
    lineHeight: 1.25,
  });
  addText(ctx, {
    name: "Date label",
    text: "Date",
    x: x + colW + gap,
    y: captionY,
    width: colW,
    maxHeight: captionH,
    size: captionSize,
    minSize: 8,
    color: ctx.palette.mutedText,
    align: "center",
    lineHeight: 1.25,
  });
  return Math.max(y, left.bottom);
}

/* -------------------------------------------------------------------------- */
/* Menu rows                                                                  */
/* -------------------------------------------------------------------------- */

function addMenuRows(
  ctx: Ctx,
  box: { x: number; y: number; width: number; height: number },
  rows: MenuRow[],
  columns: number,
  opts: { panel?: boolean } = {},
): void {
  if (rows.length === 0 || box.width <= 0 || box.height <= 0) return;
  const cols = Math.max(1, Math.min(columns, rows.length, box.width >= 420 ? 2 : 1));
  const gap = Math.max(8, ctx.space.lg);
  const colW = (box.width - gap * (cols - 1)) / cols;
  const perCol = Math.ceil(rows.length / cols);
  const rowGap = Math.max(4, ctx.space.sm * 0.65);
  const availablePerRow = (box.height - rowGap * (perCol - 1)) / perCol;
  const natural = clamp(ctx.type.bodySize * 1.9, 20, 54);
  const rowH = Math.max(12, Math.min(natural, availablePerRow));
  const totalH = perCol * rowH + (perCol - 1) * rowGap;
  const startY = box.y + Math.max(0, (box.height - totalH) / 2);
  const hasPrices = ctx.content.hasPrices;
  const priceW = hasPrices ? clamp(colW * 0.24, 42, 110) : 0;
  const priceGap = hasPrices ? Math.max(8, ctx.space.sm) : 0;
  const nameW = Math.max(24, colW - priceW - priceGap);
  const baseSize = clamp(Math.min(ctx.type.bodySize * 1.22, rowH / 1.55), 8, 34);

  if (cols > 1) {
    for (let c = 1; c < cols; c += 1) {
      const gx = box.x + c * colW + (c - 1) * gap + gap / 2;
      line(
        ctx,
        "Menu column divider",
        gx,
        startY + rowH * 0.15,
        gx,
        startY + totalH - rowH * 0.15,
        ctx.palette.border,
        1,
      );
    }
  }

  rows.slice(0, cols * perCol).forEach((row, index) => {
    const col = Math.floor(index / perCol);
    const rowIndex = index % perCol;
    const x = box.x + col * (colW + gap);
    const y = startY + rowIndex * (rowH + rowGap);
    addText(ctx, {
      name: `Menu item ${index + 1}`,
      text: row.name,
      x,
      y,
      width: nameW,
      maxHeight: rowH,
      size: baseSize,
      minSize: 8,
      font: "body",
      weight: 600,
      color: ctx.palette.text,
      align: "left",
      lineHeight: 1.2,
      detail: "Editable menu item",
    });
    if (hasPrices && row.price) {
      addText(ctx, {
        name: `Menu price ${index + 1}`,
        text: row.price,
        x: x + colW - priceW,
        y,
        width: priceW,
        maxHeight: rowH,
        size: baseSize,
        minSize: 8,
        font: "body",
        weight: 700,
        color: ctx.palette.accentInk,
        align: "right",
        lineHeight: 1.2,
        detail: "Editable menu price",
      });
    }
  });
  void opts;
}

function shiftDrafts(ctx: Ctx, fromIndex: number, dy: number): void {
  if (!dy) return;
  for (let index = fromIndex; index < ctx.drafts.length; index += 1) {
    const action = ctx.drafts[index].action;
    if ("y" in action && typeof action.y === "number") {
      action.y = r(action.y + dy);
    }
    if ("y1" in action && typeof action.y1 === "number") {
      action.y1 = r(action.y1 + dy);
    }
    if ("y2" in action && typeof action.y2 === "number") {
      action.y2 = r(action.y2 + dy);
    }
  }
}

type StackOptions = {
  x: number;
  y: number;
  width: number;
  bottomLimit: number;
  align: Align;
  header?: boolean;
  eyebrow?: boolean;
  titleScale?: number;
  titleMaxHeight?: number;
  titleMinSize?: number;
  detailsSize?: number;
  ctaAlign?: "left" | "center" | "right";
  ornament?: boolean;
  compact?: boolean;
  on?: string;
  contactWeight?: number;
  skipDetails?: boolean;
};

/** Stacks semantic content blocks inside a vertical region without overlap. */
function addStack(ctx: Ctx, opts: StackOptions): number {
  const { x, width, align, bottomLimit } = opts;
  const gap = opts.compact
    ? Math.max(4, ctx.space.sm * 0.65)
    : Math.max(7, ctx.space.sm);
  let cursor = opts.y;
  const ctaBase = clamp(Math.round(ctx.type.subheadingSize * 0.92), 12, 32);
  const ctaReserve = ctx.content.cta
    ? clamp(ctaBase * 2.4, 30, 78)
    : 0;
  const contactReserve = ctx.content.contact ? ctx.type.bodySize * 2.1 : 0;
  const tagReserve = ctx.content.hashtags ? ctx.type.captionSize * 2.2 : 0;
  const footerReserve =
    (ctaReserve ? ctaReserve + gap * 0.8 : 0) +
    (contactReserve ? contactReserve + gap * 0.6 : 0) +
    tagReserve;

  if (opts.header !== false) {
    if (
      opts.eyebrow !== false &&
      ctx.content.eyebrow &&
      ctx.kind !== "menu" &&
      bottomLimit - cursor > 10
    ) {
      const placed = addEyebrow(
        ctx,
        ctx.content.eyebrow,
        x,
        cursor,
        width,
        align,
        Math.max(10, Math.min(ctx.type.captionSize * 2.5, bottomLimit - cursor)),
      );
      if (placed.height > 0) cursor = placed.bottom + gap * 0.55;
    }

    if (cursor < bottomLimit - 8) {
      const hasLower = Boolean(
        ctx.content.subtitle ||
          ctx.content.details.length > 0 ||
          ctx.content.cta ||
          ctx.content.contact ||
          ctx.content.hashtags,
      );
      const remaining = bottomLimit - cursor;
      const cap = Math.min(
        opts.titleMaxHeight ?? ctx.H * 0.36,
        ctx.H * 0.38 * (opts.titleScale ?? 1),
      );
      const titleMax = Math.max(
        18,
        Math.min(cap, remaining * (hasLower ? 0.52 : 0.92)),
      );
      const titleBase = clamp(
        Math.round(ctx.type.displaySize * (opts.titleScale ?? 1)),
        16,
        240,
      );
      const title = addText(ctx, {
        name: "Headline",
        text: ctx.content.title,
        x,
        y: cursor,
        width,
        maxHeight: titleMax,
        size: titleBase,
        minSize: Math.max(
          12,
          opts.titleMinSize ??
            Math.round(Math.max(12, ctx.type.subheadingSize * 0.72)),
        ),
        font: "heading",
        weight: ctx.type.headingWeight,
        color: ctx.palette.text,
        align,
        lineHeight: ctx.type.titleLineHeight,
        on: opts.on,
        detail: "Primary headline",
      });
      if (title.height > 0) cursor = title.bottom + gap;
    }

    if (ctx.content.subtitle && cursor < bottomLimit - 8) {
      const maxH = Math.max(
        12,
        Math.min(ctx.H * 0.14, (bottomLimit - cursor) * 0.4),
      );
      const sub = addSubtitle(
        ctx,
        x,
        cursor,
        width,
        align,
        maxH,
        ctx.palette.mutedText,
        opts.on,
      );
      if (sub.height > 0) cursor = sub.bottom + gap * 0.8;
    }

    if (opts.ornament && cursor < bottomLimit - 22) {
      const divH = addOrnamentDivider(
        ctx.drafts,
        ctx,
        ctx.W / 2,
        cursor + 4,
        Math.min(width * 0.36, 190),
      );
      cursor += divH + gap * 0.45;
    }
  }

  if (
    !opts.skipDetails &&
    ctx.content.details.length > 0 &&
    cursor < bottomLimit - 6
  ) {
    const maxH = Math.max(12, bottomLimit - cursor - footerReserve);
    const placed = addDetails(
      ctx,
      x,
      cursor,
      width,
      align,
      maxH,
      ctx.palette.text,
      opts.on,
      opts.detailsSize ?? ctx.type.bodySize + 1,
    );
    if (placed.height > 0) cursor = placed.bottom + gap * 0.8;
  }

  if (ctx.content.cta && cursor < bottomLimit - 18) {
    const placement = addCta(ctx, ctx.content.cta, x, cursor, width, {
      align: opts.ctaAlign ?? (align === "center" ? "center" : align === "right" ? "right" : "left"),
      maxHeight: Math.min(
        clamp(ctaBase * 2.6, 32, 86),
        Math.max(30, bottomLimit - cursor),
      ),
    });
    if (placement.height > 0) cursor = placement.bottom + gap * 0.6;
  }

  if (ctx.content.contact && cursor < bottomLimit - 6) {
    const maxH = Math.max(
      10,
      Math.min(ctx.H * 0.14, bottomLimit - cursor - tagReserve),
    );
    const placed = addContact(
      ctx,
      x,
      cursor,
      width,
      align,
      maxH,
      ctx.palette.mutedText,
      opts.on,
      opts.contactWeight ?? 500,
    );
    if (placed.height > 0) cursor = placed.bottom + gap * 0.45;
  }

  if (ctx.content.hashtags && cursor < bottomLimit - 6) {
    const placed = addHashtags(
      ctx,
      x,
      cursor,
      width,
      align,
      Math.max(10, Math.min(ctx.H * 0.08, bottomLimit - cursor)),
      opts.on,
    );
    if (placed.height > 0) cursor = placed.bottom;
  }

  return cursor;
}

/* -------------------------------------------------------------------------- */
/* Archetype: centered                                                        */
/* -------------------------------------------------------------------------- */

function addCenteredColumn(
  ctx: Ctx,
  x: number,
  y: number,
  width: number,
  bottomLimit: number,
  ornament: boolean,
): number {
  const align: Align = "center";
  const gap = Math.max(6, ctx.space.sm * 0.9);
  let cursor = y;

  if (ctx.kind === "certificate") {
    const seal = clamp(ctx.minDim * 0.12, 46, 116);
    if (bottomLimit - cursor > seal + gap * 2) {
      addCertificateSeal(ctx, ctx.W / 2, cursor + seal / 2, seal);
      cursor += seal + gap * 1.15;
    }
  }

  if (ctx.content.eyebrow && ctx.kind !== "menu") {
    const placed = addEyebrow(
      ctx,
      ctx.content.eyebrow,
      x,
      cursor,
      width,
      align,
      Math.max(10, Math.min(ctx.type.captionSize * 2.5, bottomLimit - cursor)),
    );
    if (placed.height > 0) cursor = placed.bottom + gap * 0.6;
  }

  if (cursor < bottomLimit - 8) {
    const remaining = bottomLimit - cursor;
    const titleMax = Math.max(22, Math.min(ctx.H * 0.3, remaining * 0.5));
    const title = addText(ctx, {
      name: "Headline",
      text: ctx.content.title,
      x,
      y: cursor,
      width,
      maxHeight: titleMax,
      size: ctx.type.displaySize,
      minSize: Math.max(14, Math.round(ctx.type.subheadingSize * 0.8)),
      font: "heading",
      weight: ctx.type.headingWeight,
      color: ctx.palette.text,
      align,
      lineHeight: ctx.type.titleLineHeight,
      detail: "Primary headline",
    });
    if (title.height > 0) cursor = title.bottom + gap;
  }

  if (ctx.content.subtitle && cursor < bottomLimit - 8) {
    const placed = addSubtitle(
      ctx,
      x,
      cursor,
      width,
      align,
      Math.max(12, Math.min(ctx.H * 0.13, (bottomLimit - cursor) * 0.34)),
    );
    if (placed.height > 0) cursor = placed.bottom + gap * 0.8;
  }

  if (ornament && cursor < bottomLimit - 32) {
    const divH = addOrnamentDivider(
      ctx.drafts,
      ctx,
      ctx.W / 2,
      cursor + 4,
      Math.min(width * 0.34, 190),
    );
    cursor += divH + gap * 0.45;
  }

  const isFormal =
    ctx.kind === "certificate" ||
    ctx.kind === "wedding" ||
    ctx.kind === "invitation" ||
    ctx.kind === "birthday";
  const footerReserve =
    (ctx.content.cta ? clamp(ctx.type.subheadingSize * 2.5, 32, 78) + gap * 0.7 : 0) +
    (ctx.content.contact ? ctx.type.bodySize * 2.1 + gap * 0.5 : 0) +
    (ctx.content.hashtags ? ctx.type.captionSize * 2.2 : 0) +
    (ctx.kind === "certificate" ? ctx.type.captionSize * 3.4 + gap : 0);

  if (ctx.content.details.length > 0 && cursor < bottomLimit - 6) {
    const placed = addDetails(
      ctx,
      x,
      cursor,
      width,
      align,
      Math.max(12, bottomLimit - cursor - footerReserve),
      ctx.palette.text,
      undefined,
      isFormal
        ? Math.max(ctx.type.bodySize + 1, ctx.type.subheadingSize * 0.88)
        : ctx.type.bodySize + 1,
    );
    if (placed.height > 0) cursor = placed.bottom + gap * 0.8;
  }

  if (ctx.content.cta && cursor < bottomLimit - 18) {
    const placed = addCta(ctx, ctx.content.cta, x, cursor, width, {
      align: "center",
      maxHeight: Math.min(
        clamp(ctx.type.subheadingSize * 2.9, 34, 84),
        bottomLimit - cursor,
      ),
    });
    if (placed.height > 0) cursor = placed.bottom + gap * 0.65;
  }

  if (ctx.content.contact && cursor < bottomLimit - 6) {
    const placed = addContact(
      ctx,
      x,
      cursor,
      width,
      align,
      Math.max(10, Math.min(ctx.H * 0.11, bottomLimit - cursor)),
    );
    if (placed.height > 0) cursor = placed.bottom + gap * 0.4;
  }

  if (ctx.content.hashtags && cursor < bottomLimit - 6) {
    const placed = addHashtags(
      ctx,
      x,
      cursor,
      width,
      align,
      Math.max(10, Math.min(ctx.H * 0.07, bottomLimit - cursor)),
    );
    if (placed.height > 0) cursor = placed.bottom;
  }

  if (ctx.kind === "certificate" && cursor < bottomLimit - 14) {
    const sigMax = Math.min(ctx.type.captionSize * 3.4, bottomLimit - cursor);
    if (sigMax > 12) {
      const placedBottom = addSignatures(
        ctx,
        x,
        cursor + gap * 0.4,
        width,
        sigMax,
      );
      cursor = Math.max(cursor, placedBottom);
    }
  }
  return cursor;
}

function layoutCentered(ctx: Ctx): void {
  const m = ctx.space.margin;
  const x = m;
  const width = ctx.W - 2 * m;
  const pad = clamp(Math.round(ctx.space.xs * 1.6), 5, 12);
  const plan = codePlan(ctx, width, Math.min(ctx.H * 0.2, 170));
  const codeBlockH = plan.height > 0 ? plan.height + pad * 2 : 0;
  const codesTop = ctx.H - m - codeBlockH;
  const bottomLimit = codesTop - (codeBlockH > 0 ? ctx.space.sm : 0);
  const startIndex = ctx.drafts.length;
  const top = m + ctx.space.sm;
  const contentBottom = addCenteredColumn(ctx, x, top, width, bottomLimit, true);
  const leftover = bottomLimit - contentBottom;
  if (leftover > 0) {
    shiftDrafts(ctx, startIndex, Math.min(leftover * 0.42, leftover));
  }
  if (plan.height > 0) {
    placeCodes(ctx, {
      x,
      y: codesTop + pad,
      width,
      align: "center",
      maxHeight: Math.min(ctx.H * 0.2, 170),
    });
  }
}

/* -------------------------------------------------------------------------- */
/* Archetype: decorative border                                               */
/* -------------------------------------------------------------------------- */

function layoutDecorativeBorder(ctx: Ctx): void {
  if (ctx.kind === "menu") {
    layoutMenu(ctx, true);
    return;
  }
  const outer = Math.max(ctx.space.margin * 0.82, ctx.minDim * 0.045);
  const inset = decorateFrame(ctx.drafts, ctx, outer);
  const m = Math.max(ctx.space.margin, inset);
  const x = m;
  const width = ctx.W - 2 * m;
  const pad = clamp(Math.round(ctx.space.xs * 1.6), 5, 12);
  const plan = codePlan(ctx, width, Math.min(ctx.H * 0.17, 150));
  const codeBlockH = plan.height > 0 ? plan.height + pad * 2 : 0;
  const codesTop = ctx.H - m - codeBlockH;
  const bottomLimit = codesTop - (codeBlockH > 0 ? ctx.space.sm * 0.8 : 0);
  const startIndex = ctx.drafts.length;
  const contentBottom = addCenteredColumn(
    ctx,
    x,
    m + ctx.space.sm,
    width,
    bottomLimit,
    ctx.kind !== "certificate" && ctx.style !== "minimal",
  );
  const leftover = bottomLimit - contentBottom;
  if (leftover > 0) shiftDrafts(ctx, startIndex, leftover * 0.4);
  if (plan.height > 0) {
    placeCodes(ctx, {
      x,
      y: codesTop + pad,
      width,
      align: "center",
      maxHeight: Math.min(ctx.H * 0.17, 150),
    });
  }
}

/* -------------------------------------------------------------------------- */
/* Menu category layouts (multi-column / editorial / decorative border)       */
/* -------------------------------------------------------------------------- */

function layoutMenu(ctx: Ctx, framed: boolean): void {
  let m = ctx.space.margin;
  if (framed) {
    const inset = decorateFrame(
      ctx.drafts,
      ctx,
      Math.max(ctx.space.margin * 0.8, ctx.minDim * 0.045),
    );
    m = Math.max(m, inset);
  }
  const x = m;
  const width = ctx.W - 2 * m;
  const align: Align = "center";
  const gap = Math.max(6, ctx.space.sm);
  const pad = clamp(Math.round(ctx.space.xs * 1.6), 5, 12);
  const plan = codePlan(ctx, width, Math.min(ctx.H * 0.17, 150));
  const codeBlockH = plan.height > 0 ? plan.height + pad * 2 : 0;
  const hasFooterText =
    ctx.content.details.length > 0 || Boolean(ctx.content.contact);
  const footerTextH = hasFooterText
    ? Math.min(
        ctx.H * 0.14,
        (ctx.content.details.length > 0 ? ctx.type.bodySize * 2.1 : 0) +
          (ctx.content.contact ? ctx.type.bodySize * 2 : 0) +
          gap,
      )
    : 0;
  const footerReserve =
    codeBlockH + footerTextH + (footerReserveGap(codeBlockH, hasFooterText) ? gap : 0);
  const menuTop = m + ctx.space.sm;
  let cursor = menuTop;

  if (ctx.content.eyebrow) {
    const placed = addEyebrow(
      ctx,
      ctx.content.eyebrow,
      x,
      cursor,
      width,
      align,
      ctx.type.captionSize * 2.4,
    );
    if (placed.height > 0) cursor = placed.bottom + gap * 0.5;
  }

  const titleScale = ctx.archetype === "editorial" ? 1.15 : 0.95;
  const titleMax = Math.max(
    22,
    Math.min(ctx.H * 0.18, (ctx.H - footerReserve - cursor) * 0.36),
  );
  const title = addText(ctx, {
    name: "Headline",
    text: ctx.content.title,
    x,
    y: cursor,
    width,
    maxHeight: titleMax,
    size: Math.max(ctx.type.headingSize, ctx.type.displaySize * titleScale),
    minSize: Math.max(14, Math.round(ctx.type.subheadingSize * 0.8)),
    font: "heading",
    weight: ctx.type.headingWeight,
    color: ctx.palette.text,
    align,
    lineHeight: ctx.type.titleLineHeight,
    detail: "Menu title",
  });
  if (title.height > 0) cursor = title.bottom + gap * 0.5;

  if (ctx.content.subtitle) {
    const placed = addSubtitle(
      ctx,
      x,
      cursor,
      width,
      align,
      Math.max(12, Math.min(ctx.H * 0.08, (ctx.H * 0.7 - cursor) * 0.35)),
    );
    if (placed.height > 0) cursor = placed.bottom + gap * 0.5;
  }

  if (ctx.archetype === "editorial") {
    line(
      ctx,
      "Masthead underline",
      x,
      cursor,
      x + width,
      cursor,
      ctx.palette.text,
      Math.max(2, ctx.space.borderWidth * 1.3),
    );
    cursor += gap * 0.6;
  } else if (cursor < ctx.H - footerReserve - 30) {
    const divH = addOrnamentDivider(
      ctx.drafts,
      ctx,
      ctx.W / 2,
      cursor + 3,
      Math.min(width * 0.3, 150),
    );
    cursor += divH + gap * 0.5;
  }

  const footerTop = ctx.H - m - footerReserve;
  const menuBox = {
    x,
    y: cursor + gap * 0.4,
    width,
    height: Math.max(24, footerTop - cursor - gap * 1.1),
  };
  const columns =
    ctx.archetype === "decorative-border"
      ? width >= 560 && ctx.content.menuRows.length > 4
        ? 2
        : 1
      : ctx.archetype === "multi-column"
        ? 2
        : 1;
  if (ctx.archetype === "multi-column") {
    card(
      ctx,
      "Menu panel",
      menuBox.x,
      menuBox.y - gap * 0.4,
      menuBox.width,
      menuBox.height + gap * 0.8,
      ctx.palette.panel,
      Math.max(0, ctx.space.radius),
      0.72,
    );
  }
  addMenuRows(ctx, menuBox, ctx.content.menuRows, columns);

  // Footer anchored to the bottom inside the safe area.
  const codesY = ctx.H - m - codeBlockH;
  let footerY = codesY - (codeBlockH > 0 ? gap * 0.7 : 0) - footerTextH;
  if (ctx.content.details.length > 0 && footerY < ctx.H - m) {
    const maxH = ctx.content.contact
      ? Math.max(12, footerTextH - ctx.type.bodySize * 2.1)
      : footerTextH;
    const placed = addDetails(
      ctx,
      x,
      footerY,
      width,
      align,
      Math.max(12, maxH),
      ctx.palette.text,
      undefined,
      ctx.type.bodySize,
    );
    if (placed.height > 0) footerY = placed.bottom + gap * 0.35;
  }
  if (ctx.content.contact && footerY < ctx.H - m - 6) {
    addContact(
      ctx,
      x,
      footerY,
      width,
      align,
      Math.max(10, ctx.H - m - footerY),
      ctx.palette.mutedText,
    );
  }
  if (plan.height > 0) {
    placeCodes(ctx, {
      x,
      y: codesY + pad,
      width,
      align: "center",
      maxHeight: Math.min(ctx.H * 0.17, 150),
    });
  }
}

function footerReserveGap(codeBlockH: number, hasFooterText: boolean): boolean {
  return (codeBlockH > 0 && hasFooterText) || codeBlockH > 0;
}

/* -------------------------------------------------------------------------- */
/* Archetype: split                                                           */
/* -------------------------------------------------------------------------- */

function layoutSplit(ctx: Ctx): void {
  const m = ctx.space.margin;
  const gap = Math.max(10, ctx.space.lg);
  const horizontal = ctx.W >= ctx.H * 1.02 && ctx.W >= 520;
  let visualBox: { x: number; y: number; width: number; height: number };
  let contentBox: { x: number; y: number; width: number; height: number };

  if (horizontal) {
    const visualW = Math.min(
      ctx.W * 0.42,
      Math.max(90, (ctx.H - 2 * m) * 0.94),
    );
    const contentW = Math.max(100, ctx.W - 2 * m - gap - visualW);
    contentBox = { x: m, y: m, width: contentW, height: ctx.H - 2 * m };
    visualBox = {
      x: m + contentW + gap,
      y: m,
      width: visualW,
      height: ctx.H - 2 * m,
    };
  } else {
    const maxVisualH = Math.max(70, (ctx.H - 2 * m) * 0.44);
    const visualH = clamp(ctx.H * 0.36, Math.min(84, maxVisualH), maxVisualH);
    visualBox = {
      x: m,
      y: m,
      width: ctx.W - 2 * m,
      height: visualH,
    };
    contentBox = {
      x: m,
      y: m + visualH + gap,
      width: ctx.W - 2 * m,
      height: Math.max(60, ctx.H - m - (m + visualH + gap)),
    };
  }

  addHeroVisual(ctx, visualBox, ctx.variation);
  const pad = clamp(Math.round(ctx.space.xs * 1.6), 5, 12);
  const maxCodeH = clamp(contentBox.height * 0.28, 64, 170);
  const plan = codePlan(ctx, contentBox.width, maxCodeH);
  const codeBlockH = plan.height > 0 ? plan.height + pad * 2 : 0;
  const codesTop = contentBox.y + contentBox.height - codeBlockH;
  const bottomLimit = codesTop - (codeBlockH > 0 ? ctx.space.sm : 0);
  const contentStart = ctx.drafts.length;
  const contentBottom = addStack(ctx, {
    x: contentBox.x,
    y: contentBox.y,
    width: contentBox.width,
    bottomLimit,
    align: "left",
    titleScale: 0.9,
    contactWeight: ctx.kind === "business" ? 600 : 500,
  });
  const leftover = bottomLimit - contentBottom;
  if (leftover > 0) {
    shiftDrafts(ctx, contentStart, Math.min(leftover * 0.3, leftover));
  }
  if (plan.height > 0) {
    placeCodes(ctx, {
      x: contentBox.x,
      y: codesTop + pad,
      width: contentBox.width,
      align: "left",
      maxHeight: maxCodeH,
    });
  }
}

/* -------------------------------------------------------------------------- */
/* Archetype: asymmetrical                                                    */
/* -------------------------------------------------------------------------- */

function layoutAsymmetrical(ctx: Ctx): void {
  const m = ctx.space.margin;
  const gap = Math.max(6, ctx.space.sm * 0.9);
  const w = ctx.W - 2 * m;
  const align: Align = "left";
  const visualW = clamp(ctx.W * 0.34, 88, Math.max(88, w * 0.42));
  const visualH = clamp(
    Math.min(visualW * 1.08, ctx.H * 0.32),
    78,
    Math.max(78, ctx.H * 0.36),
  );
  const visualBox = {
    x: ctx.W - m - visualW,
    y: m + ctx.H * 0.03,
    width: visualW,
    height: visualH,
  };
  addHeroVisual(ctx, visualBox, ctx.variation + 1);

  const titleW = Math.max(72, visualBox.x - m - gap);
  const bottomLimit = ctx.H - m;
  let cursor = m + ctx.space.xs;

  if (ctx.content.eyebrow && ctx.kind !== "menu") {
    const placed = addEyebrow(
      ctx,
      ctx.content.eyebrow,
      m,
      cursor,
      titleW,
      align,
      ctx.type.captionSize * 2.4,
    );
    if (placed.height > 0) cursor = placed.bottom + gap * 0.6;
  }

  if (cursor < bottomLimit - 10) {
    const title = addText(ctx, {
      name: "Headline",
      text: ctx.content.title,
      x: m,
      y: cursor,
      width: titleW,
      maxHeight: Math.max(24, Math.min(ctx.H * 0.27, ctx.H * 0.42 - cursor + m)),
      size: Math.round(ctx.type.displaySize * 1.02),
      minSize: Math.max(13, Math.round(ctx.type.subheadingSize * 0.75)),
      font: "heading",
      weight: ctx.type.headingWeight,
      color: ctx.palette.text,
      align,
      lineHeight: ctx.type.titleLineHeight,
      detail: "Primary headline",
    });
    if (title.height > 0) cursor = title.bottom + gap * 0.8;
  }

  if (ctx.content.subtitle && cursor < bottomLimit - 8) {
    const placed = addSubtitle(
      ctx,
      m,
      cursor,
      titleW,
      align,
      Math.max(12, Math.min(ctx.H * 0.1, (bottomLimit - cursor) * 0.28)),
    );
    if (placed.height > 0) cursor = placed.bottom + gap * 0.6;
  }

  // Lower-left details panel with facts and CTA.
  const pad = clamp(Math.round(ctx.space.md), 8, 24);
  const innerW = Math.max(32, titleW - pad * 2);
  const panelTop = cursor + gap * 0.6;
  const maxLower = bottomLimit - panelTop;
  const ctaBase = clamp(Math.round(ctx.type.subheadingSize * 0.92), 12, 32);
  const ctaH = ctx.content.cta ? clamp(ctaBase * 2.5, 30, 78) + gap : 0;
  const contactH = ctx.content.contact
    ? ctx.type.bodySize * 2.2 + gap * 0.6
    : 0;
  const tagsH = ctx.content.hashtags ? ctx.type.captionSize * 2.3 : 0;
  const hasLower =
    ctx.content.details.length > 0 ||
    Boolean(ctx.content.cta || ctx.content.contact || ctx.content.hashtags);

  if (hasLower && maxLower > 24) {
    let detailsHeight = 0;
    if (ctx.content.details.length > 0) {
      const fit = fitTextBlock({
        text: ctx.content.details.join("\n"),
        width: innerW,
        maxHeight: Math.max(12, maxLower - ctaH - contactH - tagsH - pad * 2),
        baseSize: ctx.type.bodySize + 1,
        minSize: 10,
        absoluteMinSize: 8,
        fontWeight: 500,
        fontFamily: ctx.type.bodyFont,
        lineHeight: ctx.type.bodyLineHeight,
      });
      detailsHeight = fit.height;
    }
    const natural = detailsHeight + ctaH + contactH + tagsH + pad * 2;
    const panelH = clamp(natural, Math.min(44, maxLower), maxLower);
    card(
      ctx,
      "Details panel",
      m,
      panelTop,
      titleW,
      panelH,
      ctx.palette.panel,
      Math.max(0, ctx.space.radius),
    );
    addStack(ctx, {
      x: m + pad,
      y: panelTop + pad,
      width: innerW,
      bottomLimit: panelTop + panelH - pad,
      align: "left",
      header: false,
      compact: true,
      on: ctx.palette.panel,
      ctaAlign: "left",
      contactWeight: ctx.kind === "business" ? 600 : 500,
    });
  }

  // Right column: QR/barcode anchored to the bottom below the hero visual.
  const padCode = clamp(Math.round(ctx.space.xs * 1.6), 5, 12);
  const maxCodeH = clamp(ctx.H * 0.2, 64, 180);
  const plan = codePlan(ctx, visualW, maxCodeH);
  if (plan.height > 0) {
    const codeBlockH = plan.height + padCode * 2;
    placeCodes(ctx, {
      x: visualBox.x,
      y: ctx.H - m - codeBlockH + padCode,
      width: visualW,
      align: "center",
      maxHeight: maxCodeH,
    });
  }
}

/* -------------------------------------------------------------------------- */
/* Archetype: grid / bento                                                   */
/* -------------------------------------------------------------------------- */

type GridCard =
  | { kind: "visual" }
  | { kind: "codes" }
  | { kind: "cta" }
  | {
      kind: "text";
      name: string;
      text: string;
      weight: number;
      size: number;
      color?: string;
    };

function layoutGrid(ctx: Ctx): void {
  const m = ctx.space.margin;
  const x = m;
  const width = ctx.W - 2 * m;
  const gap = Math.max(7, ctx.space.md);
  const align: Align = "left";
  const bottomLimit = ctx.H - m;
  let cursor = m + ctx.space.xs;

  if (ctx.content.eyebrow && ctx.kind !== "menu") {
    const placed = addEyebrow(
      ctx,
      ctx.content.eyebrow,
      x,
      cursor,
      width,
      align,
      ctx.type.captionSize * 2.3,
    );
    if (placed.height > 0) cursor = placed.bottom + gap * 0.45;
  }

  if (cursor < bottomLimit - 20) {
    const titleMax = Math.max(20, Math.min(ctx.H * 0.25, (bottomLimit - cursor) * 0.5));
    const title = addText(ctx, {
      name: "Headline",
      text: ctx.content.title,
      x,
      y: cursor,
      width,
      maxHeight: titleMax,
      size: Math.round(ctx.type.displaySize * 0.92),
      minSize: Math.max(13, Math.round(ctx.type.subheadingSize * 0.75)),
      font: "heading",
      weight: ctx.type.headingWeight,
      color: ctx.palette.text,
      align,
      lineHeight: ctx.type.titleLineHeight,
      detail: "Primary headline",
    });
    if (title.height > 0) cursor = title.bottom + gap * 0.55;
  }

  if (ctx.content.subtitle && cursor < bottomLimit - 16) {
    const placed = addSubtitle(
      ctx,
      x,
      cursor,
      width,
      align,
      Math.max(12, Math.min(ctx.H * 0.1, (bottomLimit - cursor) * 0.32)),
    );
    if (placed.height > 0) cursor = placed.bottom + gap * 0.45;
  }

  const gridTop = cursor + gap * 0.4;
  const gridHeight = bottomLimit - gridTop;
  if (gridHeight < 30) return;

  const productKind =
    ctx.kind === "product" ||
    ctx.kind === "label" ||
    ctx.kind === "packaging";
  const cards: GridCard[] = [];
  if (
    ctx.content.imagePrompt ||
    productKind ||
    (ctx.content.details.length === 0 &&
      !ctx.content.cta &&
      !ctx.content.contact &&
      !ctx.content.qr &&
      !ctx.content.barcode)
  ) {
    cards.push({ kind: "visual" });
  }
  if (ctx.content.details.length > 0) {
    cards.push({
      kind: "text",
      name: "Details",
      text: ctx.content.details.join("\n"),
      weight: 500,
      size: ctx.type.bodySize + 1,
    });
  }
  if (ctx.content.contact) {
    cards.push({
      kind: "text",
      name: "Contact details",
      text: ctx.content.contact,
      weight: 600,
      size: ctx.type.bodySize,
    });
  }
  if (ctx.content.hashtags) {
    cards.push({
      kind: "text",
      name: "Hashtags",
      text: ctx.content.hashtags,
      weight: 600,
      size: ctx.type.captionSize + 1,
      color: ctx.palette.accentInk,
    });
  }
  if (ctx.content.cta) cards.push({ kind: "cta" });
  if (ctx.content.qr || ctx.content.barcode) cards.push({ kind: "codes" });
  if (cards.length < 2 && !cards.some((item) => item.kind === "visual")) {
    cards.unshift({ kind: "visual" });
  }
  if (cards.length === 0) return;

  const count = cards.length;
  const cols =
    count === 1
      ? 1
      : width >= 760
        ? count >= 5
          ? 3
          : 2
        : width >= 380
          ? 2
          : 1;
  const rows = Math.ceil(count / cols);
  const cellGap = Math.max(8, ctx.space.md);
  const cellW = (width - cellGap * (cols - 1)) / cols;
  const cellH = (gridHeight - cellGap * (rows - 1)) / rows;
  if (cellW < 24 || cellH < 24) return;

  cards.forEach((item, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const cx = x + col * (cellW + cellGap);
    const cy = gridTop + row * (cellH + cellGap);
    const pad = clamp(Math.round(Math.min(cellW, cellH) * 0.1), 6, 20);

    if (item.kind === "visual") {
      addHeroVisual(
        ctx,
        { x: cx, y: cy, width: cellW, height: cellH },
        ctx.variation + index,
      );
      return;
    }

    if (item.kind === "codes") {
      card(
        ctx,
        "Code card",
        cx,
        cy,
        cellW,
        cellH,
        ctx.palette.panel,
        Math.max(0, ctx.space.radius),
      );
      const innerW = Math.max(24, cellW - pad * 2);
      const innerH = Math.max(24, cellH - pad * 2);
      const plan = codePlan(ctx, innerW, innerH);
      const codePad = clamp(Math.round(ctx.space.xs * 1.6), 5, 12);
      if (plan.height > 0) {
        const top = cy + Math.max(codePad, (cellH - plan.height) / 2);
        placeCodes(ctx, {
          x: cx + pad,
          y: top,
          width: innerW,
          align: "center",
          maxHeight: innerH,
        });
      }
      return;
    }

    if (item.kind === "cta" && ctx.content.cta) {
      card(
        ctx,
        "Call-to-action card",
        cx,
        cy,
        cellW,
        cellH,
        ctx.palette.accent,
        Math.max(0, ctx.space.radius),
      );
      const innerW = Math.max(24, cellW - pad * 2);
      const innerH = Math.max(12, cellH - pad * 2);
      const size = clamp(Math.round(ctx.type.subheadingSize), 12, 34);
      const fit = fitTextBlock({
        text: ctx.content.cta,
        width: innerW,
        maxHeight: innerH,
        baseSize: size,
        minSize: 10,
        absoluteMinSize: 8,
        fontWeight: 700,
        fontFamily: ctx.type.bodyFont,
        lineHeight: 1.22,
      });
      const textY = cy + Math.max(pad, (cellH - fit.height) / 2);
      addText(ctx, {
        name: "Call-to-action label",
        text: ctx.content.cta,
        x: cx + pad,
        y: textY,
        width: innerW,
        maxHeight: innerH,
        size: size,
        minSize: 8,
        font: "body",
        weight: 700,
        color: ctx.palette.onAccent,
        align: "left",
        lineHeight: 1.22,
        on: ctx.palette.accent,
        detail: "Call-to-action label",
      });
      return;
    }

    if (item.kind === "text") {
      card(
        ctx,
        `${item.name} card`,
        cx,
        cy,
        cellW,
        cellH,
        ctx.palette.panel,
        Math.max(0, ctx.space.radius),
      );
      const innerW = Math.max(24, cellW - pad * 2);
      const innerH = Math.max(12, cellH - pad * 2);
      const size = clamp(Math.round(item.size), 10, 30);
      const lineHeight = item.name === "Details" ? ctx.type.bodyLineHeight : 1.3;
      const fit = fitTextBlock({
        text: item.text,
        width: innerW,
        maxHeight: innerH,
        baseSize: size,
        minSize: 10,
        absoluteMinSize: 8,
        fontWeight: item.weight,
        fontFamily: ctx.type.bodyFont,
        lineHeight,
      });
      const textY = cy + Math.max(pad, (cellH - fit.height) / 2);
      addText(ctx, {
        name: item.name,
        text: item.text,
        x: cx + pad,
        y: textY,
        width: innerW,
        maxHeight: innerH,
        size: size,
        minSize: 8,
        font: "body",
        weight: item.weight,
        color: item.color ?? ctx.palette.text,
        align: "left",
        lineHeight,
        on: ctx.palette.panel,
        detail: "Editable content card",
      });
    }
  });
}

/* -------------------------------------------------------------------------- */
/* Archetype: image-led                                                       */
/* -------------------------------------------------------------------------- */

function layoutImageLed(ctx: Ctx): void {
  const m = ctx.space.margin;
  const gap = Math.max(10, ctx.space.md);
  const horizontal = ctx.W > ctx.H * 1.15;
  let visualBox: { x: number; y: number; width: number; height: number };
  let textBox: { x: number; y: number; width: number; height: number };

  if (horizontal) {
    const visualW = clamp((ctx.W - 2 * m) * 0.44, 100, ctx.W * 0.46);
    visualBox = { x: m, y: m, width: visualW, height: ctx.H - 2 * m };
    const textX = m + visualW + gap;
    textBox = {
      x: textX,
      y: m,
      width: Math.max(80, ctx.W - m - textX),
      height: ctx.H - 2 * m,
    };
  } else {
    const maxVisualH = Math.max(70, (ctx.H - 2 * m) * 0.5);
    const visualH = clamp(
      (ctx.H - 2 * m) * 0.46,
      Math.min(90, maxVisualH),
      maxVisualH,
    );
    visualBox = { x: m, y: m, width: ctx.W - 2 * m, height: visualH };
    textBox = {
      x: m,
      y: m + visualH + gap,
      width: ctx.W - 2 * m,
      height: Math.max(60, ctx.H - m - (m + visualH + gap)),
    };
  }

  addHeroVisual(ctx, visualBox, ctx.variation);
  const pad = clamp(Math.round(ctx.space.xs * 1.6), 5, 12);
  const maxCodeH = clamp(textBox.height * 0.32, 64, 170);
  const plan = codePlan(ctx, textBox.width, maxCodeH);
  const codeBlockH = plan.height > 0 ? plan.height + pad * 2 : 0;
  const codesTop = textBox.y + textBox.height - codeBlockH;
  const bottomLimit = codesTop - (codeBlockH > 0 ? ctx.space.sm : 0);
  const textStart = ctx.drafts.length;
  const contentBottom = addStack(ctx, {
    x: textBox.x,
    y: textBox.y,
    width: textBox.width,
    bottomLimit,
    align: "left",
    titleScale: 0.92,
    contactWeight: ctx.kind === "business" ? 600 : 500,
  });
  const leftover = bottomLimit - contentBottom;
  if (leftover > 0) {
    shiftDrafts(ctx, textStart, Math.min(leftover * 0.28, leftover));
  }
  if (plan.height > 0) {
    placeCodes(ctx, {
      x: textBox.x,
      y: codesTop + pad,
      width: textBox.width,
      align: "left",
      maxHeight: maxCodeH,
    });
  }
}

/* -------------------------------------------------------------------------- */
/* Archetype: product-focused                                                 */
/* -------------------------------------------------------------------------- */

function layoutProductFocused(ctx: Ctx): void {
  const m = ctx.space.margin;
  const x = m;
  const width = ctx.W - 2 * m;
  const gap = Math.max(6, ctx.space.sm * 0.8);
  const align: Align = "center";
  const pad = clamp(Math.round(ctx.space.xs * 1.6), 5, 12);
  const maxCodeH = clamp(ctx.H * 0.15, 64, 150);
  const plan = codePlan(ctx, width, maxCodeH);
  const codeBlockH = plan.height > 0 ? plan.height + pad * 2 : 0;
  const codesTop = ctx.H - m - codeBlockH;
  const bottomLimit = codesTop - (codeBlockH > 0 ? ctx.space.sm : 0);

  const stageSize = clamp(
    Math.min(ctx.W * 0.48, ctx.H * 0.36),
    92,
    480,
  );
  const cx = ctx.W / 2;
  const cy = ctx.H * (ctx.kind === "packaging" ? 0.46 : 0.45);
  const stageTop = cy - stageSize * 0.48;
  const stageBottom = cy + stageSize * 0.45;

  if (ctx.content.imagePrompt) {
    const boxH = stageSize * 0.88;
    addHeroVisual(
      ctx,
      { x: cx - stageSize / 2, y: cy - boxH / 2, width: stageSize, height: boxH },
      ctx.variation,
    );
  } else {
    addProductStage(ctx.drafts, ctx, cx, cy, stageSize);
  }

  let cursor = m + ctx.space.xs;
  const topLimit = stageTop - gap;
  if (ctx.content.eyebrow && ctx.kind !== "menu") {
    const placed = addEyebrow(
      ctx,
      ctx.content.eyebrow,
      x,
      cursor,
      width,
      align,
      Math.max(10, Math.min(ctx.type.captionSize * 2.3, topLimit - cursor)),
    );
    if (placed.height > 0) cursor = placed.bottom + gap * 0.5;
  }
  if (cursor < topLimit - 10) {
    const titleMax = Math.max(
      18,
      Math.min(ctx.H * 0.2, (topLimit - cursor) * 0.62),
    );
    const title = addText(ctx, {
      name: "Product headline",
      text: ctx.content.title,
      x,
      y: cursor,
      width,
      maxHeight: titleMax,
      size: Math.round(ctx.type.displaySize * 0.88),
      minSize: Math.max(13, Math.round(ctx.type.subheadingSize * 0.75)),
      font: "heading",
      weight: ctx.type.headingWeight,
      color: ctx.palette.text,
      align,
      lineHeight: ctx.type.titleLineHeight,
      detail: "Primary product/brand name",
    });
    if (title.height > 0) cursor = title.bottom + gap * 0.45;
  }
  if (ctx.content.subtitle && cursor < topLimit - 8) {
    const placed = addSubtitle(
      ctx,
      x,
      cursor,
      width,
      align,
      Math.max(12, Math.min(ctx.H * 0.08, topLimit - cursor)),
    );
    if (placed.height > 0) cursor = placed.bottom;
  }

  const bottomTop = Math.max(stageBottom + gap, cursor + gap * 0.4);
  if (bottomTop < bottomLimit - 8) {
    addStack(ctx, {
      x,
      y: bottomTop,
      width,
      bottomLimit,
      align,
      header: false,
      compact: true,
      ctaAlign: "center",
      contactWeight: 600,
    });
  }
  if (plan.height > 0) {
    placeCodes(ctx, {
      x,
      y: codesTop + pad,
      width,
      align: "center",
      maxHeight: maxCodeH,
    });
  }
}

/* -------------------------------------------------------------------------- */
/* Archetype: editorial                                                       */
/* -------------------------------------------------------------------------- */

function layoutEditorial(ctx: Ctx): void {
  const m = ctx.space.margin;
  const x = m;
  const width = ctx.W - 2 * m;
  const gap = Math.max(7, ctx.space.sm);
  const align: Align = "left";
  const label = ctx.content.eyebrow || categoryLabel(ctx.kind).toUpperCase();
  const labelPlaced = addText(ctx, {
    name: "Masthead label",
    text: label,
    x,
    y: m,
    width: width * 0.7,
    maxHeight: ctx.type.captionSize * 2.4,
    size: Math.max(ctx.type.captionSize + 1, 11),
    minSize: 9,
    font: "heading",
    weight: 700,
    color: ctx.palette.accentInk,
    align: "left",
    lineHeight: 1.2,
    uppercase: true,
    detail: "Masthead label",
  });
  let cursor =
    m + Math.max(labelPlaced.height, ctx.type.captionSize * 1.4) + gap * 0.5;
  line(
    ctx,
    "Masthead rule",
    x,
    cursor,
    x + width,
    cursor,
    ctx.palette.text,
    Math.max(2, ctx.space.borderWidth * 1.3),
  );
  cursor += gap * 0.8;

  const titleMax = Math.max(
    22,
    Math.min(
      ctx.H * (ctx.wide ? 0.4 : 0.28),
      (ctx.H - m - cursor) * 0.55,
    ),
  );
  const title = addText(ctx, {
    name: "Headline",
    text: ctx.content.title,
    x,
    y: cursor,
    width,
    maxHeight: titleMax,
    size: Math.round(ctx.type.displaySize * 1.04),
    minSize: Math.max(14, Math.round(ctx.type.subheadingSize * 0.75)),
    font: "heading",
    weight: ctx.type.headingWeight,
    color: ctx.palette.text,
    align,
    lineHeight: ctx.type.titleLineHeight,
    detail: "Primary headline",
  });
  if (title.height > 0) cursor = title.bottom + gap * 0.55;

  if (ctx.content.subtitle && cursor < ctx.H - m - 36) {
    const placed = addSubtitle(
      ctx,
      x,
      cursor,
      width,
      align,
      Math.max(12, Math.min(ctx.H * 0.1, (ctx.H - m - cursor) * 0.32)),
    );
    if (placed.height > 0) cursor = placed.bottom + gap * 0.5;
  }

  if (cursor < ctx.H - m - 36) {
    line(
      ctx,
      "Section rule",
      x,
      cursor,
      x + width,
      cursor,
      ctx.palette.border,
      1,
    );
    cursor += gap * 0.7;
  }

  const lowerTop = cursor;
  const lowerBottom = ctx.H - m;
  if (lowerTop >= lowerBottom - 20) return;
  const pad = clamp(Math.round(ctx.space.xs * 1.6), 5, 12);
  const twoCols =
    width >= 620 &&
    ctx.content.details.length > 0 &&
    lowerBottom - lowerTop > 90;

  if (twoCols) {
    const colGap = Math.max(16, ctx.space.xl);
    const leftW = (width - colGap) * 0.56;
    const rightX = x + leftW + colGap;
    const rightW = width - leftW - colGap;
    line(
      ctx,
      "Column divider",
      rightX - colGap / 2,
      lowerTop,
      rightX - colGap / 2,
      lowerBottom,
      ctx.palette.border,
      1,
    );

    let rightTop = lowerTop;
    if (ctx.content.imagePrompt) {
      const vh = clamp(
        Math.min(rightW * 0.8, (lowerBottom - lowerTop) * 0.32),
        80,
        260,
      );
      if (rightTop + vh < lowerBottom - 60) {
        addHeroVisual(
          ctx,
          { x: rightX, y: rightTop, width: rightW, height: vh },
          ctx.variation,
        );
        rightTop += vh + gap;
      }
    }
    if (ctx.kind === "certificate") {
      const seal = clamp(ctx.minDim * 0.1, 42, 96);
      if (rightTop + seal < lowerBottom - 50) {
        addCertificateSeal(
          ctx,
          rightX + rightW - seal / 2,
          rightTop + seal / 2,
          seal,
        );
        rightTop += seal + gap * 0.5;
      }
    }
    const maxCodeH = clamp((lowerBottom - rightTop) * 0.35, 64, 170);
    const plan = codePlan(ctx, rightW, maxCodeH);
    const codeBlockH = plan.height > 0 ? plan.height + pad * 2 : 0;
    const codesTop = lowerBottom - codeBlockH;
    const rightBottomLimit = codesTop - (codeBlockH > 0 ? gap * 0.6 : 0);
    if (rightTop < rightBottomLimit - 8) {
      addStack(ctx, {
        x: rightX,
        y: rightTop,
        width: rightW,
        bottomLimit: rightBottomLimit,
        align: "left",
        header: false,
        skipDetails: true,
        compact: true,
        ctaAlign: "left",
        contactWeight: ctx.kind === "business" ? 600 : 500,
      });
    }
    if (plan.height > 0) {
      placeCodes(ctx, {
        x: rightX,
        y: codesTop + pad,
        width: rightW,
        align: "left",
        maxHeight: maxCodeH,
      });
    }

    const certSigH =
      ctx.kind === "certificate"
        ? Math.max(ctx.type.captionSize * 3.2, 34)
        : 0;
    const detailsMax = Math.max(
      14,
      lowerBottom - lowerTop - (certSigH ? certSigH + gap : 0),
    );
    addDetails(
      ctx,
      x,
      lowerTop,
      leftW,
      align,
      detailsMax,
      ctx.palette.text,
      undefined,
      Math.max(
        ctx.type.bodySize + 1,
        Math.round(ctx.type.subheadingSize * 0.78),
      ),
    );
    if (certSigH > 0) {
      addSignatures(ctx, x, lowerBottom - certSigH, leftW, certSigH);
    }
  } else {
    const maxCodeH = clamp((lowerBottom - lowerTop) * 0.3, 64, 150);
    const plan = codePlan(ctx, width, maxCodeH);
    const codeBlockH = plan.height > 0 ? plan.height + pad * 2 : 0;
    const codesTop = lowerBottom - codeBlockH;
    const bottomLimit = codesTop - (codeBlockH > 0 ? gap * 0.7 : 0);
    const contentStart = ctx.drafts.length;
    const contentBottom = addStack(ctx, {
      x,
      y: lowerTop,
      width,
      bottomLimit,
      align,
      header: false,
      ctaAlign: "left",
      contactWeight: ctx.kind === "business" ? 600 : 500,
    });
    const leftover = bottomLimit - contentBottom;
    if (leftover > 0) {
      shiftDrafts(ctx, contentStart, Math.min(leftover * 0.2, leftover));
    }
    if (plan.height > 0) {
      placeCodes(ctx, {
        x,
        y: codesTop + pad,
        width,
        align: "left",
        maxHeight: maxCodeH,
      });
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Archetype: multi-column                                                    */
/* -------------------------------------------------------------------------- */

function layoutMultiColumn(ctx: Ctx): void {
  if (ctx.kind === "menu") {
    layoutMenu(ctx, ctx.archetype === "decorative-border");
    return;
  }
  const m = ctx.space.margin;
  const x = m;
  const width = ctx.W - 2 * m;
  const gap = Math.max(7, ctx.space.sm);
  const align: Align = "left";
  let cursor = m + ctx.space.xs;

  if (ctx.content.eyebrow) {
    const placed = addEyebrow(
      ctx,
      ctx.content.eyebrow,
      x,
      cursor,
      width,
      align,
      ctx.type.captionSize * 2.3,
    );
    if (placed.height > 0) cursor = placed.bottom + gap * 0.5;
  }
  if (cursor < ctx.H - m - 30) {
    const title = addText(ctx, {
      name: "Headline",
      text: ctx.content.title,
      x,
      y: cursor,
      width,
      maxHeight: Math.max(
        20,
        Math.min(ctx.H * 0.22, (ctx.H - m - cursor) * 0.5),
      ),
      size: Math.round(ctx.type.displaySize * 0.9),
      minSize: Math.max(13, Math.round(ctx.type.subheadingSize * 0.75)),
      font: "heading",
      weight: ctx.type.headingWeight,
      color: ctx.palette.text,
      align,
      lineHeight: ctx.type.titleLineHeight,
      detail: "Primary headline",
    });
    if (title.height > 0) cursor = title.bottom + gap * 0.55;
  }
  if (ctx.content.subtitle && cursor < ctx.H - m - 30) {
    const placed = addSubtitle(
      ctx,
      x,
      cursor,
      width,
      align,
      Math.max(12, Math.min(ctx.H * 0.09, (ctx.H - m - cursor) * 0.3)),
    );
    if (placed.height > 0) cursor = placed.bottom + gap * 0.4;
  }

  const lowerTop = cursor + gap * 0.5;
  const lowerBottom = ctx.H - m;
  if (lowerTop >= lowerBottom - 24) return;
  const cols = width >= 860 ? 3 : width >= 560 ? 2 : 1;

  if (cols === 1) {
    const pad = clamp(Math.round(ctx.space.xs * 1.6), 5, 12);
    const maxCodeH = clamp((lowerBottom - lowerTop) * 0.3, 64, 150);
    const plan = codePlan(ctx, width, maxCodeH);
    const codeBlockH = plan.height > 0 ? plan.height + pad * 2 : 0;
    const codesTop = lowerBottom - codeBlockH;
    const bottomLimit = codesTop - (codeBlockH > 0 ? gap * 0.7 : 0);
    addStack(ctx, {
      x,
      y: lowerTop,
      width,
      bottomLimit,
      align,
      header: false,
      compact: true,
      ctaAlign: "left",
    });
    if (plan.height > 0) {
      placeCodes(ctx, {
        x,
        y: codesTop + pad,
        width,
        align: "left",
        maxHeight: maxCodeH,
      });
    }
    return;
  }

  const colGap = Math.max(12, ctx.space.xl);
  const colW = (width - colGap * (cols - 1)) / cols;
  for (let c = 1; c < cols; c += 1) {
    const dx = x + c * (colW + colGap) - colGap / 2;
    line(ctx, "Column divider", dx, lowerTop, dx, lowerBottom, ctx.palette.border, 1);
  }

  if (cols === 2) {
    addStack(ctx, {
      x,
      y: lowerTop,
      width: colW,
      bottomLimit: lowerBottom,
      align,
      header: false,
      compact: true,
      ctaAlign: "left",
      contactWeight: ctx.kind === "business" ? 600 : 500,
    });
  } else {
    addDetails(
      ctx,
      x,
      lowerTop,
      colW,
      align,
      Math.max(14, lowerBottom - lowerTop),
      ctx.palette.text,
      undefined,
      ctx.type.bodySize + 1,
    );
    addStack(ctx, {
      x: x + colW + colGap,
      y: lowerTop,
      width: colW,
      bottomLimit: lowerBottom,
      align,
      header: false,
      skipDetails: true,
      compact: true,
      ctaAlign: "left",
      contactWeight: ctx.kind === "business" ? 600 : 500,
    });
  }

  // Right column: optional visual plus QR/barcode anchored bottom.
  const rightX = x + (cols - 1) * (colW + colGap);
  let rightTop = lowerTop;
  const productKind =
    ctx.kind === "product" ||
    ctx.kind === "label" ||
    ctx.kind === "packaging";
  if (ctx.content.imagePrompt || productKind) {
    const vh = clamp(
      Math.min(colW * 0.9, (lowerBottom - lowerTop) * 0.36),
      80,
      260,
    );
    addHeroVisual(
      ctx,
      { x: rightX, y: rightTop, width: colW, height: vh },
      ctx.variation,
    );
    rightTop += vh + gap * 0.6;
  }
  const pad = clamp(Math.round(ctx.space.xs * 1.6), 5, 12);
  const maxCodeH = clamp((lowerBottom - rightTop) * 0.4, 64, 170);
  const plan = codePlan(ctx, colW, maxCodeH);
  if (plan.height > 0) {
    const codeBlockH = plan.height + pad * 2;
    placeCodes(ctx, {
      x: rightX,
      y: lowerBottom - codeBlockH + pad,
      width: colW,
      align: "left",
      maxHeight: maxCodeH,
    });
  }
}

/* -------------------------------------------------------------------------- */
/* Public entry                                                               */
/* -------------------------------------------------------------------------- */

export function buildLayout(input: LayoutInput): LayoutResult {
  const { intent, system, content, archetype, variation } = input;
  const W = intent.width;
  const H = intent.height;
  const ctx: Ctx = {
    W,
    H,
    minDim: Math.min(W, H),
    maxDim: Math.max(W, H),
    vertical: H >= W,
    wide: W > H * 1.18,
    kind: intent.kind,
    style: system.style,
    intent,
    system,
    content,
    archetype,
    variation,
    drafts: [],
    type: system.typography,
    space: system.spacing,
    spacing: system.spacing,
    palette: system.palette,
  };
  push(ctx, "Set page", "Canvas size and background", {
    type: "set-page",
    width: W,
    height: H,
    background: system.palette.background,
  });
  decorateBackdrop(ctx.drafts, ctx, archetype, variation);

  if (ctx.kind === "menu") {
    layoutMenu(ctx, archetype === "decorative-border");
  } else {
    switch (archetype) {
      case "centered":
        layoutCentered(ctx);
        break;
      case "grid":
        layoutGrid(ctx);
        break;
      case "asymmetrical":
        layoutAsymmetrical(ctx);
        break;
      case "split":
        layoutSplit(ctx);
        break;
      case "image-led":
        layoutImageLed(ctx);
        break;
      case "editorial":
        layoutEditorial(ctx);
        break;
      case "product-focused":
        layoutProductFocused(ctx);
        break;
      case "multi-column":
        layoutMultiColumn(ctx);
        break;
      case "decorative-border":
        layoutDecorativeBorder(ctx);
        break;
    }
  }
  return { drafts: ctx.drafts, archetype, content };
}
