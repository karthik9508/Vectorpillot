/**
 * Visual asset and decoration stage for the AI design pipeline.
 *
 * Every asset is an ordinary editable VectorPilot layer (rectangles,
 * ellipses, lines, polygons, stars) or a clearly labelled `create-image` slot.
 * Decorations are deterministic for a given design system + variation so
 * concept variations stay reproducible and cached plans render identically.
 */

import type { DesignKind, DesignStyle } from "./brief";
import type {
  DesignPalette,
  LayoutArchetype,
  SpacingSystem,
} from "./design-system";
import type { AgentDraft } from "./planner-shared";

export type DecorContext = {
  W: number;
  H: number;
  kind: DesignKind;
  style: DesignStyle;
  palette: DesignPalette;
  spacing: SpacingSystem;
};

type Push = (
  drafts: AgentDraft[],
  title: string,
  detail: string,
  action: AgentDraft["action"],
) => void;

function r(value: number): number {
  return Math.round(value * 100) / 100;
}

function add(
  drafts: AgentDraft[],
  title: string,
  detail: string,
  action: AgentDraft["action"],
) {
  // Local alias so helpers can share a single call signature without relying
  // on the exported push helper in the layout module.
  const push: Push = (list, taskTitle, taskDetail, taskAction) => {
    list.push({ title: taskTitle, detail: taskDetail, action: taskAction });
  };
  push(drafts, title, detail, action);
}

function seeded(seed: number, index: number): number {
  const value = Math.sin(seed * 97.13 + index * 41.71) * 10_000;
  return value - Math.floor(value);
}

/* -------------------------------------------------------------------------- */
/* Backdrops                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Adds style- and category-aware background shapes behind the layout. Called
 * right after `set-page` so these layers stay at the back of the z-order.
 */
export function decorateBackdrop(
  drafts: AgentDraft[],
  ctx: DecorContext,
  archetype: LayoutArchetype,
  variation: number,
) {
  const { W, H, palette, spacing, style, kind } = ctx;
  const minDim = Math.min(W, H);
  const accent = palette.accent;
  const soft = palette.accentSoft;
  const dark = palette.dark;
  const shift = (variation % 3) * 0.05;

  const addOrb = (
    name: string,
    x: number,
    y: number,
    size: number,
    fill: string,
    opacity: number,
  ) => {
    add(drafts, `Add ${name.toLowerCase()}`, "Soft background motif", {
      type: "create-ellipse",
      x: r(x),
      y: r(y),
      width: r(size),
      height: r(size),
      fill,
      opacity,
      name,
    });
  };

  const addRule = (
    name: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color = palette.border,
    width = spacing.borderWidth,
  ) => {
    add(drafts, `Add ${name.toLowerCase()}`, "Layout rule", {
      type: "create-line",
      x1: r(x1),
      y1: r(y1),
      x2: r(x2),
      y2: r(y2),
      stroke: color,
      strokeWidth: width,
      name,
    });
  };

  const addDot = (
    name: string,
    cx: number,
    cy: number,
    size: number,
    fill: string,
    opacity = 1,
  ) => {
    add(drafts, `Add ${name.toLowerCase()}`, "Decorative accent", {
      type: "create-ellipse",
      x: r(cx - size / 2),
      y: r(cy - size / 2),
      width: r(size),
      height: r(size),
      fill,
      opacity,
      name,
    });
  };

  const addStar = (
    name: string,
    cx: number,
    cy: number,
    size: number,
    fill: string,
    opacity = 1,
    points = 4,
  ) => {
    add(drafts, `Add ${name.toLowerCase()}`, "Decorative sparkle", {
      type: "create-star",
      x: r(cx - size / 2),
      y: r(cy - size / 2),
      width: r(size),
      height: r(size),
      points,
      innerRatio: 0.42,
      fill,
      opacity,
      name,
    });
  };

  const isInvitation =
    kind === "wedding" ||
    kind === "birthday" ||
    kind === "invitation" ||
    kind === "certificate" ||
    kind === "card";

  // Style-specific backdrops -------------------------------------------------
  if (style === "minimal") {
    addRule(
      "Accent bar",
      spacing.margin,
      spacing.margin * 0.62,
      spacing.margin + Math.min(W * 0.12, 140),
      spacing.margin * 0.62,
      palette.accent,
      Math.max(3, spacing.borderWidth * 2),
    );
    if (!isInvitation) {
      addOrb(
        "Soft backdrop",
        W - minDim * 0.38,
        H - minDim * 0.3,
        minDim * 0.5,
        soft,
        0.7,
      );
    }
  } else if (style === "modern") {
    addOrb(
      "Accent orb",
      W * (0.62 - shift),
      -minDim * (0.16 + shift),
      minDim * 0.68,
      accent,
      0.2,
    );
    addOrb(
      "Secondary orb",
      -minDim * 0.2,
      H * (0.72 + shift),
      minDim * 0.52,
      accent,
      0.13,
    );
  } else if (style === "bold") {
    addOrb("Accent disc", W * 0.6, -minDim * 0.18, minDim * 0.78, accent, 0.92);
    add(
      drafts,
      "Add bold polygon",
      "High-energy diagonal block",
      {
        type: "create-polygon",
        x: r(-W * 0.05),
        y: r(H * 0.78),
        width: r(W * 0.45),
        height: r(H * 0.3),
        sides: 4,
        fill: palette.accent,
        opacity: 0.16,
        name: "Bold accent block",
      },
    );
    addStar(
      "Spark accent",
      W * 0.84,
      H * 0.22,
      minDim * 0.12,
      palette.highlight,
      0.9,
      8,
    );
  } else if (style === "elegant" || style === "luxury") {
    addOrb(
      "Top corner glow",
      W - minDim * 0.32,
      -minDim * 0.2,
      minDim * 0.58,
      accent,
      style === "luxury" ? 0.16 : 0.1,
    );
    addOrb(
      "Bottom corner glow",
      -minDim * 0.24,
      H - minDim * 0.34,
      minDim * 0.52,
      accent,
      style === "luxury" ? 0.1 : 0.07,
    );
    if (style === "luxury") {
      addRule(
        "Gold hairline top",
        spacing.margin * 0.55,
        spacing.margin * 0.55,
        W - spacing.margin * 0.55,
        spacing.margin * 0.55,
        accent,
        Math.max(1, spacing.borderWidth * 0.8),
      );
      addRule(
        "Gold hairline bottom",
        spacing.margin * 0.55,
        H - spacing.margin * 0.55,
        W - spacing.margin * 0.55,
        H - spacing.margin * 0.55,
        accent,
        Math.max(1, spacing.borderWidth * 0.8),
      );
    }
  } else if (style === "playful") {
    const colors = [accent, palette.highlight, soft, palette.accent];
    for (let index = 0; index < 8; index += 1) {
      const x = W * (0.06 + seeded(variation + 3, index) * 0.88);
      const y = H * (0.05 + seeded(variation + 9, index) * 0.9);
      // Keep the middle text zone calmer.
      if (x > W * 0.2 && x < W * 0.8 && y > H * 0.22 && y < H * 0.78) continue;
      if (index % 3 === 0) {
        addStar(
          "Confetti star",
          x,
          y,
          minDim * 0.05,
          colors[index % colors.length],
          0.85,
          5,
        );
      } else {
        addDot(
          "Confetti dot",
          x,
          y,
          minDim * (0.025 + seeded(variation + 5, index) * 0.025),
          colors[index % colors.length],
          0.85,
        );
      }
    }
  } else if (style === "corporate") {
    add(
      drafts,
      "Add header band",
      "Corporate grid header block",
      {
        type: "create-rect",
        x: 0,
        y: 0,
        width: r(W),
        height: r(Math.max(10, H * 0.018)),
        fill: palette.accent,
        name: "Header band",
      },
    );
    for (let index = 1; index <= 2; index += 1) {
      addRule(
        "Grid guide",
        spacing.margin,
        H - spacing.margin * (0.4 + index * 0.16),
        W - spacing.margin,
        H - spacing.margin * (0.4 + index * 0.16),
        palette.surface,
        1,
      );
    }
    addOrb(
      "Corner accent panel",
      W - minDim * 0.24,
      H - minDim * 0.24,
      minDim * 0.36,
      accent,
      0.08,
    );
  } else if (style === "vintage") {
    // Dotted label texture and a badge-like seal.
    for (let row = 0; row < 3; row += 1) {
      for (let col = 0; col < 6; col += 1) {
        addDot(
          "Label dot",
          spacing.margin * 0.5 + col * (W - spacing.margin) / 6,
          spacing.margin * 0.45 + row * spacing.sm,
          Math.max(2, minDim * 0.006),
          palette.accent,
          0.35,
        );
      }
    }
    addOrb(
      "Vintage badge",
      W - minDim * 0.26,
      H - minDim * 0.26,
      minDim * 0.32,
      accent,
      0.12,
    );
  } else if (style === "festival") {
    // Arch ring, marigold dots and diyas drawn as editable vectors.
    addOrb(
      "Festival arch",
      W * 0.5 - minDim * 0.34,
      -minDim * 0.25,
      minDim * 0.68,
      accent,
      0.16,
    );
    addOrb(
      "Festival halo",
      W * 0.5 - minDim * 0.25,
      -minDim * 0.16,
      minDim * 0.5,
      palette.highlight,
      0.14,
    );
    for (let index = 0; index < 5; index += 1) {
      const x = W * 0.5 + (index - 2) * (minDim * 0.085);
      const y = H * 0.06 + (index % 2) * (minDim * 0.03);
      addDot("Marigold dot", x, y, minDim * 0.022, palette.highlight, 0.9);
    }
    // Two small diya lamps at the bottom corners.
    for (const side of [0, 1]) {
      const cx = side === 0 ? spacing.margin * 1.1 : W - spacing.margin * 1.1;
      const cy = H - spacing.margin * 1.25;
      const bowl = minDim * 0.07;
      add(drafts, "Add diya bowl", "Festival lamp bowl", {
        type: "create-ellipse",
        x: r(cx - bowl / 2),
        y: r(cy),
        width: r(bowl),
        height: r(bowl * 0.42),
        fill: palette.accent,
        opacity: 0.9,
        name: "Diya bowl",
      });
      add(drafts, "Add diya flame", "Festival lamp flame", {
        type: "create-ellipse",
        x: r(cx - bowl * 0.14),
        y: r(cy - bowl * 0.36),
        width: r(bowl * 0.28),
        height: r(bowl * 0.42),
        fill: palette.highlight,
        opacity: 0.95,
        name: "Diya flame",
      });
    }
    addStar(
      "Sparkle",
      W - spacing.margin * 1.9,
      spacing.margin * 1.5,
      minDim * 0.06,
      palette.highlight,
      0.85,
      4,
    );
  } else if (style === "editorial") {
    addRule(
      "Masthead rule",
      spacing.margin,
      spacing.margin * 0.72,
      W - spacing.margin,
      spacing.margin * 0.72,
      palette.text,
      Math.max(2, spacing.borderWidth * 1.2),
    );
    addRule(
      "Footer rule",
      spacing.margin,
      H - spacing.margin * 0.72,
      W - spacing.margin,
      H - spacing.margin * 0.72,
      palette.text,
      Math.max(1, spacing.borderWidth * 0.8),
    );
    if (archetype === "editorial") {
      add(
        drafts,
        "Add editorial sidebar",
        "Thin accent column marker",
        {
          type: "create-rect",
          x: 0,
          y: 0,
          width: r(Math.max(8, W * 0.012)),
          height: r(H),
          fill: palette.accent,
          name: "Editorial sidebar",
        },
      );
    }
  }

  // Category-level backdrops that should exist regardless of style.
  if (kind === "product" || kind === "label" || kind === "packaging") {
    if (palette.dark) {
      addOrb(
        "Product halo",
        W * 0.5 - minDim * 0.36,
        H * 0.42 - minDim * 0.36,
        minDim * 0.72,
        palette.surface,
        0.5,
      );
    }
  }
  if (isInvitation && style !== "luxury" && style !== "elegant") {
    addOrb(
      "Soft corner motif",
      W - minDim * 0.26,
      -minDim * 0.16,
      minDim * 0.44,
      soft,
      0.55,
    );
  }
  if (kind === "menu" && !dark) {
    add(
      drafts,
      "Add menu paper frame",
      "Subtle inner page panel",
      {
        type: "create-rect",
        x: r(spacing.margin * 0.45),
        y: r(spacing.margin * 0.45),
        width: r(W - spacing.margin * 0.9),
        height: r(H - spacing.margin * 0.9),
        radius: r(spacing.radius * 0.6),
        fill: palette.panel,
        opacity: 0.55,
        name: "Menu paper panel",
      },
    );
  }
}

/* -------------------------------------------------------------------------- */
/* Frames & ornaments                                                          */
/* -------------------------------------------------------------------------- */

/**
 * Draws a double hairline decorative frame with corner accents. Returns the
 * inner inset that content should respect.
 */
export function decorateFrame(
  drafts: AgentDraft[],
  ctx: DecorContext,
  inset: number,
): number {
  const { W, H, palette, spacing, style, kind } = ctx;
  const outer = Math.max(8, inset);
  const inner = outer + Math.max(5, spacing.sm * 0.9);
  const stroke = palette.accent;
  const lineWidth = Math.max(1, Math.min(4, spacing.borderWidth * 0.9));

  const addFrameLines = (offset: number, width: number, name: string) => {
    add(drafts, `Add ${name}`, "Decorative border", {
      type: "create-line",
      x1: r(offset),
      y1: r(offset),
      x2: r(W - offset),
      y2: r(offset),
      stroke,
      strokeWidth: width,
      name: `${name} top`,
    });
    add(drafts, `Add ${name}`, "Decorative border", {
      type: "create-line",
      x1: r(offset),
      y1: r(H - offset),
      x2: r(W - offset),
      y2: r(H - offset),
      stroke,
      strokeWidth: width,
      name: `${name} bottom`,
    });
    add(drafts, `Add ${name}`, "Decorative border", {
      type: "create-line",
      x1: r(offset),
      y1: r(offset),
      x2: r(offset),
      y2: r(H - offset),
      stroke,
      strokeWidth: width,
      name: `${name} left`,
    });
    add(drafts, `Add ${name}`, "Decorative border", {
      type: "create-line",
      x1: r(W - offset),
      y1: r(offset),
      x2: r(W - offset),
      y2: r(H - offset),
      stroke,
      strokeWidth: width,
      name: `${name} right`,
    });
  };

  addFrameLines(outer, lineWidth, "Outer frame line");
  if (style !== "minimal" || kind === "certificate") {
    addFrameLines(inner, Math.max(1, lineWidth * 0.55), "Inner frame line");
  }

  const cornerInset = outer + (inner - outer) / 2;
  const cornerSize = Math.max(6, Math.min(18, Math.min(W, H) * 0.014));
  const corners: Array<[number, number]> = [
    [cornerInset, cornerInset],
    [W - cornerInset, cornerInset],
    [cornerInset, H - cornerInset],
    [W - cornerInset, H - cornerInset],
  ];
  corners.forEach(([cx, cy], index) => {
    if (style === "festival") {
      add(drafts, "Add corner marigold", "Corner motif", {
        type: "create-ellipse",
        x: r(cx - cornerSize / 2),
        y: r(cy - cornerSize / 2),
        width: r(cornerSize),
        height: r(cornerSize),
        fill: palette.highlight,
        name: `Corner marigold ${index + 1}`,
      });
    } else if (style === "playful") {
      add(drafts, "Add corner star", "Corner motif", {
        type: "create-star",
        x: r(cx - cornerSize / 2),
        y: r(cy - cornerSize / 2),
        width: r(cornerSize),
        height: r(cornerSize),
        points: 5,
        innerRatio: 0.45,
        fill: palette.accent,
        name: `Corner star ${index + 1}`,
      });
    } else {
      add(drafts, "Add corner ornament", "Corner motif", {
        type: "create-ellipse",
        x: r(cx - cornerSize * 0.35),
        y: r(cy - cornerSize * 0.35),
        width: r(cornerSize * 0.7),
        height: r(cornerSize * 0.7),
        fill: palette.accent,
        name: `Corner ornament ${index + 1}`,
      });
    }
  });

  return inner + spacing.md;
}

/** Short centred rule with a diamond/star motif; returns its height. */
export function addOrnamentDivider(
  drafts: AgentDraft[],
  ctx: DecorContext,
  cx: number,
  y: number,
  width: number,
): number {
  const { palette, spacing, style } = ctx;
  const gap = Math.max(6, spacing.sm * 0.8);
  const half = width / 2;
  const stroke = palette.accent;
  add(drafts, "Add ornament rule", "Decorative divider", {
    type: "create-line",
    x1: r(cx - half),
    y1: r(y),
    x2: r(cx - gap),
    y2: r(y),
    stroke,
    strokeWidth: Math.max(1, spacing.borderWidth * 0.7),
    name: "Ornament rule left",
  });
  add(drafts, "Add ornament rule", "Decorative divider", {
    type: "create-line",
    x1: r(cx + gap),
    y1: r(y),
    x2: r(cx + half),
    y2: r(y),
    stroke,
    strokeWidth: Math.max(1, spacing.borderWidth * 0.7),
    name: "Ornament rule right",
  });
  const size = Math.max(5, Math.min(14, spacing.sm * 1.1));
  if (style === "playful" || style === "festival") {
    add(drafts, "Add ornament star", "Decorative motif", {
      type: "create-star",
      x: r(cx - size / 2),
      y: r(y - size / 2),
      width: r(size),
      height: r(size),
      points: 4,
      innerRatio: 0.4,
      fill: palette.accent,
      name: "Ornament star",
    });
  } else {
    add(drafts, "Add ornament diamond", "Decorative motif", {
      type: "create-ellipse",
      x: r(cx - size * 0.32),
      y: r(y - size * 0.32),
      width: r(size * 0.64),
      height: r(size * 0.64),
      fill: palette.accent,
      name: "Ornament dot",
    });
  }
  return Math.max(size, spacing.sm);
}

/**
 * Abstract product stage used when no generated image is requested for a
 * product/label/packaging concept. Everything stays editable vector shapes.
 */
export function addProductStage(
  drafts: AgentDraft[],
  ctx: DecorContext,
  cx: number,
  cy: number,
  size: number,
) {
  const { palette, spacing, kind } = ctx;
  const radius = size / 2;
  add(drafts, "Add product halo", "Product stage backdrop", {
    type: "create-ellipse",
    x: r(cx - radius),
    y: r(cy - radius),
    width: r(size),
    height: r(size),
    fill: palette.accentSoft,
    name: "Product halo",
  });
  // Pedestal ellipse
  add(drafts, "Add pedestal", "Product stage base", {
    type: "create-ellipse",
    x: r(cx - radius * 0.86),
    y: r(cy + radius * 0.52),
    width: r(radius * 1.72),
    height: r(radius * 0.34),
    fill: palette.accent,
    opacity: 0.35,
    name: "Pedestal",
  });

  if (kind === "packaging") {
    // Abstract box / pouch silhouette.
    add(drafts, "Add pack silhouette", "Abstract packaging shape", {
      type: "create-rect",
      x: r(cx - radius * 0.38),
      y: r(cy - radius * 0.36),
      width: r(radius * 0.76),
      height: r(radius * 0.92),
      radius: r(spacing.radius * 0.5),
      fill: palette.panel,
      opacity: 0.95,
      name: "Pack silhouette",
    });
    add(drafts, "Add pack band", "Packaging label band", {
      type: "create-rect",
      x: r(cx - radius * 0.38),
      y: r(cy + radius * 0.02),
      width: r(radius * 0.76),
      height: r(radius * 0.16),
      fill: palette.accent,
      opacity: 0.9,
      name: "Pack band",
    });
  } else {
    // Bottle-like label motif: rounded body with a cap.
    add(drafts, "Add product silhouette", "Abstract product shape", {
      type: "create-rect",
      x: r(cx - radius * 0.3),
      y: r(cy - radius * 0.16),
      width: r(radius * 0.6),
      height: r(radius * 0.7),
      radius: r(Math.min(radius * 0.22, spacing.radius * 2)),
      fill: palette.panel,
      opacity: 0.96,
      name: "Product silhouette",
    });
    add(drafts, "Add product cap", "Product silhouette cap", {
      type: "create-rect",
      x: r(cx - radius * 0.16),
      y: r(cy - radius * 0.4),
      width: r(radius * 0.32),
      height: r(radius * 0.26),
      radius: r(spacing.radius * 0.4),
      fill: palette.accent,
      opacity: 0.9,
      name: "Product cap",
    });
    add(drafts, "Add label band", "Product label detail", {
      type: "create-rect",
      x: r(cx - radius * 0.24),
      y: r(cy + radius * 0.08),
      width: r(radius * 0.48),
      height: r(radius * 0.12),
      fill: palette.accent,
      opacity: 0.85,
      name: "Label band",
    });
  }

  const sparkle = Math.max(12, size * 0.075);
  add(drafts, "Add sparkle", "Product stage highlight", {
    type: "create-star",
    x: r(cx + radius * 0.46),
    y: r(cy - radius * 0.55),
    width: r(sparkle),
    height: r(sparkle),
    points: 4,
    innerRatio: 0.42,
    fill: palette.accent,
    opacity: 0.9,
    name: "Stage sparkle",
  });
}
