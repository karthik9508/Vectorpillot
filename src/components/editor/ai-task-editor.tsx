"use client";

import { useId, useState } from "react";
import { Check } from "lucide-react";
import { sanitizeAgentAction } from "@/lib/ai/actions";
import type { AgentAction, AgentTask } from "@/lib/ai/types";
import {
  BARCODE_FORMATS,
  QR_ERROR_CORRECTION_OPTIONS,
  QR_MODULE_SHAPES,
} from "@/lib/editor/codes";
import { TEXT_FONT_OPTIONS } from "@/lib/editor/text";
import { ColorSwatches } from "./color-swatches";

type FieldKind =
  | "text"
  | "textarea"
  | "number"
  | "color"
  | "select"
  | "checkbox"
  | "font";

type SelectOption = { value: string; label: string };

type FieldDef = {
  key: string;
  label: string;
  kind: FieldKind;
  options?: SelectOption[];
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
  wide?: boolean;
};

type FieldValue = string | boolean;

const ALIGN_OPTIONS: SelectOption[] = [
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
  { value: "right", label: "Right" },
];

const FONT_STYLE_OPTIONS: SelectOption[] = [
  { value: "normal", label: "Normal" },
  { value: "italic", label: "Italic" },
];

const FONT_OPTIONS: SelectOption[] = TEXT_FONT_OPTIONS.map((option) => ({
  value: option.stack,
  label: option.label,
}));

const BARCODE_OPTIONS: SelectOption[] = BARCODE_FORMATS.map((option) => ({
  value: option.id,
  label: option.label,
}));

const QR_LEVEL_OPTIONS: SelectOption[] = QR_ERROR_CORRECTION_OPTIONS.map(
  (option) => ({ value: option.id, label: option.label }),
);

const QR_SHAPE_OPTIONS: SelectOption[] = QR_MODULE_SHAPES.map((option) => ({
  value: option.id,
  label: option.label,
}));

const ALIGN_MODE_OPTIONS: SelectOption[] = [
  { value: "left", label: "Left" },
  { value: "hcenter", label: "Horizontal center" },
  { value: "right", label: "Right" },
  { value: "top", label: "Top" },
  { value: "vcenter", label: "Vertical center" },
  { value: "bottom", label: "Bottom" },
];

const REORDER_OPTIONS: SelectOption[] = [
  { value: "front", label: "Bring to front" },
  { value: "forward", label: "Bring forward" },
  { value: "backward", label: "Send backward" },
  { value: "back", label: "Send to back" },
];

const TEXT_MODE_OPTIONS: SelectOption[] = [
  { value: "paragraph", label: "Paragraph (wraps)" },
  { value: "artistic", label: "Artistic (single line)" },
];

const BULK_KIND_OPTIONS: SelectOption[] = [
  { value: "qr", label: "QR codes" },
  { value: "barcode", label: "Barcodes" },
];

const BULK_DELIMITER_OPTIONS: SelectOption[] = [
  { value: ",", label: "Comma" },
  { value: "\t", label: "Tab" },
  { value: ";", label: "Semicolon" },
];

const TRACE_MODE_OPTIONS: SelectOption[] = [
  { value: "color", label: "Color" },
  { value: "silhouette", label: "Silhouette" },
];

const TRACE_DETAIL_OPTIONS: SelectOption[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "ultra", label: "Ultra" },
];

const TRACE_SMOOTHING_OPTIONS: SelectOption[] = [
  { value: "sharp", label: "Sharp" },
  { value: "balanced", label: "Balanced" },
  { value: "smooth", label: "Smooth" },
];

const PAGE_DIRECTION_OPTIONS: SelectOption[] = [
  { value: "up", label: "Earlier" },
  { value: "down", label: "Later" },
];

const VIEWPORT_MODE_OPTIONS: SelectOption[] = [
  { value: "fit", label: "Fit page" },
  { value: "actual", label: "Actual size (100%)" },
  { value: "zoom-in", label: "Zoom in" },
  { value: "zoom-out", label: "Zoom out" },
  { value: "zoom", label: "Set zoom" },
];

const THEME_OPTIONS: SelectOption[] = [
  { value: "dark", label: "Dark" },
  { value: "grey", label: "Grey" },
  { value: "light", label: "Light" },
];

const UNIT_OPTIONS: SelectOption[] = [
  { value: "px", label: "Pixels" },
  { value: "mm", label: "Millimetres" },
  { value: "cm", label: "Centimetres" },
  { value: "in", label: "Inches" },
];

function num(
  key: string,
  label: string,
  extra: Partial<FieldDef> = {},
): FieldDef {
  return { key, label, kind: "number", ...extra };
}

function text(
  key: string,
  label: string,
  extra: Partial<FieldDef> = {},
): FieldDef {
  return { key, label, kind: "text", ...extra };
}

function color(key: string, label: string): FieldDef {
  return { key, label, kind: "color", placeholder: "#ff6b57" };
}

function select(
  key: string,
  label: string,
  options: SelectOption[],
): FieldDef {
  return { key, label, kind: "select", options };
}

function font(key: string, label: string): FieldDef {
  return { key, label, kind: "font", options: FONT_OPTIONS };
}

const COMMON_PATCH_FIELDS: Record<string, FieldDef> = {
  name: text("name", "Layer name", { placeholder: "Optional" }),
  x: num("x", "X (px)", { step: 1 }),
  y: num("y", "Y (px)", { step: 1 }),
  width: num("width", "Width (px)", { min: 1, step: 1 }),
  height: num("height", "Height (px)", { min: 1, step: 1 }),
  fill: color("fill", "Fill"),
  stroke: color("stroke", "Stroke"),
  strokeWidth: num("strokeWidth", "Stroke width", { min: 0, step: 1 }),
  opacity: num("opacity", "Opacity", { min: 0, max: 1, step: 0.05 }),
  visible: { key: "visible", label: "Visible", kind: "checkbox" },
  radius: num("radius", "Corner radius", { min: 0, step: 1 }),
  x1: num("x1", "Start X", { step: 1 }),
  y1: num("y1", "Start Y", { step: 1 }),
  x2: num("x2", "End X", { step: 1 }),
  y2: num("y2", "End Y", { step: 1 }),
  closed: { key: "closed", label: "Closed path", kind: "checkbox" },
  mode: select("mode", "Text mode", TEXT_MODE_OPTIONS),
  text: {
    key: "text",
    label: "Text",
    kind: "textarea",
    wide: true,
  },
  fontSize: num("fontSize", "Font size", { min: 4, max: 500, step: 1 }),
  fontFamily: font("fontFamily", "Font"),
  fontWeight: num("fontWeight", "Font weight", {
    min: 100,
    max: 900,
    step: 100,
  }),
  fontStyle: select("fontStyle", "Font style", FONT_STYLE_OPTIONS),
  align: select("align", "Alignment", ALIGN_OPTIONS),
  lineHeight: num("lineHeight", "Line height", {
    min: 0.5,
    max: 4,
    step: 0.05,
  }),
  data: {
    key: "data",
    label: "Data",
    kind: "textarea",
    wide: true,
    placeholder: "Text, URL or value",
  },
  format: select("format", "Barcode format", BARCODE_OPTIONS),
  errorCorrection: select("errorCorrection", "Error correction", QR_LEVEL_OPTIONS),
  moduleShape: select("moduleShape", "Module shape", QR_SHAPE_OPTIONS),
  showText: { key: "showText", label: "Show text below", kind: "checkbox" },
  background: color("background", "Background"),
  quietZone: num("quietZone", "Quiet zone", { min: 0, max: 64, step: 1 }),
};

const PATCH_FIELD_ORDER: string[] = [
  "name",
  "x",
  "y",
  "width",
  "height",
  "radius",
  "x1",
  "y1",
  "x2",
  "y2",
  "closed",
  "mode",
  "fill",
  "stroke",
  "strokeWidth",
  "opacity",
  "visible",
  "text",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "align",
  "lineHeight",
  "data",
  "format",
  "showText",
  "background",
  "quietZone",
  "errorCorrection",
  "moduleShape",
];

function fieldsForAction(action: AgentAction): FieldDef[] {
  switch (action.type) {
    case "set-page":
      return [
        num("width", "Width (px)", { min: 1, step: 1 }),
        num("height", "Height (px)", { min: 1, step: 1 }),
        color("background", "Background"),
      ];
    case "create-rect":
      return [
        text("name", "Layer name", { placeholder: "Optional" }),
        num("x", "X (px)", { step: 1 }),
        num("y", "Y (px)", { step: 1 }),
        num("width", "Width (px)", { min: 1, step: 1 }),
        num("height", "Height (px)", { min: 1, step: 1 }),
        num("radius", "Corner radius", { min: 0, step: 1 }),
        color("fill", "Fill"),
        num("opacity", "Opacity", { min: 0, max: 1, step: 0.05 }),
      ];
    case "create-ellipse":
      return [
        text("name", "Layer name", { placeholder: "Optional" }),
        num("x", "X (px)", { step: 1 }),
        num("y", "Y (px)", { step: 1 }),
        num("width", "Width (px)", { min: 1, step: 1 }),
        num("height", "Height (px)", { min: 1, step: 1 }),
        color("fill", "Fill"),
        num("opacity", "Opacity", { min: 0, max: 1, step: 0.05 }),
      ];
    case "create-line":
      return [
        text("name", "Layer name", { placeholder: "Optional" }),
        num("x1", "Start X", { step: 1 }),
        num("y1", "Start Y", { step: 1 }),
        num("x2", "End X", { step: 1 }),
        num("y2", "End Y", { step: 1 }),
        color("stroke", "Stroke"),
        num("strokeWidth", "Stroke width", { min: 0, step: 1 }),
      ];
    case "create-polygon":
      return [
        text("name", "Layer name", { placeholder: "Optional" }),
        num("x", "X (px)", { step: 1 }),
        num("y", "Y (px)", { step: 1 }),
        num("width", "Width (px)", { min: 1, step: 1 }),
        num("height", "Height (px)", { min: 1, step: 1 }),
        num("sides", "Sides", { min: 3, max: 24, step: 1 }),
        color("fill", "Fill"),
        color("stroke", "Stroke"),
        num("strokeWidth", "Stroke width", { min: 0, step: 1 }),
        num("opacity", "Opacity", { min: 0, max: 1, step: 0.05 }),
      ];
    case "create-star":
      return [
        text("name", "Layer name", { placeholder: "Optional" }),
        num("x", "X (px)", { step: 1 }),
        num("y", "Y (px)", { step: 1 }),
        num("width", "Width (px)", { min: 1, step: 1 }),
        num("height", "Height (px)", { min: 1, step: 1 }),
        num("points", "Points", { min: 3, max: 24, step: 1 }),
        num("innerRatio", "Inner radius ratio", {
          min: 0.1,
          max: 0.9,
          step: 0.05,
        }),
        color("fill", "Fill"),
        color("stroke", "Stroke"),
        num("strokeWidth", "Stroke width", { min: 0, step: 1 }),
        num("opacity", "Opacity", { min: 0, max: 1, step: 0.05 }),
      ];
    case "create-path":
      return [
        text("name", "Layer name", { placeholder: "Optional" }),
        { key: "closed", label: "Closed path", kind: "checkbox" },
        color("fill", "Fill"),
        color("stroke", "Stroke"),
        num("strokeWidth", "Stroke width", { min: 0, step: 1 }),
        num("opacity", "Opacity", { min: 0, max: 1, step: 0.05 }),
      ];
    case "create-text":
      return [
        {
          key: "text",
          label: "Text",
          kind: "textarea",
          wide: true,
          placeholder: "Headline, subtitle or label",
        },
        text("name", "Layer name", { placeholder: "Optional" }),
        num("x", "X (px)", { step: 1 }),
        num("y", "Y (px)", { step: 1 }),
        num("width", "Wrap width (px)", { min: 24, step: 1 }),
        select("mode", "Text mode", TEXT_MODE_OPTIONS),
        font("fontFamily", "Font"),
        num("fontSize", "Font size", { min: 4, max: 500, step: 1 }),
        num("fontWeight", "Font weight", {
          min: 100,
          max: 900,
          step: 100,
        }),
        select("fontStyle", "Font style", FONT_STYLE_OPTIONS),
        select("align", "Alignment", ALIGN_OPTIONS),
        num("lineHeight", "Line height", {
          min: 0.5,
          max: 4,
          step: 0.05,
        }),
        color("fill", "Fill"),
        num("opacity", "Opacity", { min: 0, max: 1, step: 0.05 }),
      ];
    case "create-qr":
      return [
        {
          key: "data",
          label: "QR content",
          kind: "textarea",
          wide: true,
          placeholder: "Text or URL to encode",
        },
        text("name", "Layer name", { placeholder: "Optional" }),
        num("x", "X (px)", { step: 1 }),
        num("y", "Y (px)", { step: 1 }),
        num("size", "Size (px)", { min: 64, max: 4000, step: 1 }),
        color("fill", "Foreground"),
        color("background", "Background"),
        num("quietZone", "Quiet zone", { min: 0, max: 64, step: 1 }),
        select("errorCorrection", "Error correction", QR_LEVEL_OPTIONS),
        select("moduleShape", "Module shape", QR_SHAPE_OPTIONS),
      ];
    case "create-barcode":
      return [
        {
          key: "data",
          label: "Barcode data",
          kind: "textarea",
          wide: true,
          placeholder: "Text or number to encode",
        },
        select("format", "Format", BARCODE_OPTIONS),
        text("name", "Layer name", { placeholder: "Optional" }),
        num("x", "X (px)", { step: 1 }),
        num("y", "Y (px)", { step: 1 }),
        num("width", "Width (px)", { min: 80, max: 4000, step: 1 }),
        num("height", "Height (px)", { min: 48, max: 4000, step: 1 }),
        { key: "showText", label: "Show text below", kind: "checkbox" },
        num("fontSize", "Font size", { min: 6, max: 96, step: 1 }),
        color("fill", "Bars"),
        color("background", "Background"),
        num("quietZone", "Quiet zone", { min: 0, max: 64, step: 1 }),
      ];
    case "create-image":
      return [
        text("name", "Layer name", { placeholder: "Optional" }),
        num("x", "X (px)", { step: 1 }),
        num("y", "Y (px)", { step: 1 }),
        num("width", "Width (px)", { min: 1, step: 1 }),
        num("height", "Height (px)", { min: 1, step: 1 }),
        num("opacity", "Opacity", { min: 0, max: 1, step: 0.05 }),
      ];
    case "create-bulk-codes":
      return [
        select("kind", "Code type", BULK_KIND_OPTIONS),
        {
          key: "data",
          label: "Data (CSV/TSV)",
          kind: "textarea",
          wide: true,
          placeholder: "One row per code",
        },
        text("template", "Template", { placeholder: "{{1}}" }),
        select("delimiter", "Delimiter", BULK_DELIMITER_OPTIONS),
        { key: "hasHeader", label: "First row is a header", kind: "checkbox" },
        { key: "autoGrid", label: "Auto-fit grid", kind: "checkbox" },
        num("columns", "Columns", { min: 1, max: 50, step: 1 }),
        num("rows", "Rows", { min: 1, max: 50, step: 1 }),
        num("margin", "Margin (px)", { min: 0, step: 1 }),
        num("gapX", "Horizontal gap (px)", { min: 0, step: 1 }),
        num("gapY", "Vertical gap (px)", { min: 0, step: 1 }),
        num("page", "Page number", { min: 1, max: 100, step: 1 }),
        num("width", "Code width (px)", { min: 48, step: 1 }),
        num("height", "Code height (px)", { min: 48, step: 1 }),
        color("fill", "Foreground"),
        color("background", "Background"),
        num("quietZone", "Quiet zone", { min: 0, max: 64, step: 1 }),
        select("format", "Barcode format", BARCODE_OPTIONS),
        { key: "showText", label: "Show text below", kind: "checkbox" },
        num("fontSize", "Font size", { min: 6, max: 96, step: 1 }),
        select("errorCorrection", "Error correction", QR_LEVEL_OPTIONS),
        select("moduleShape", "Module shape", QR_SHAPE_OPTIONS),
      ];
    case "trace-image":
      return [
        select("mode", "Trace mode", TRACE_MODE_OPTIONS),
        num("colors", "Colors", { min: 2, max: 24, step: 1 }),
        select("detail", "Detail", TRACE_DETAIL_OPTIONS),
        select("smoothing", "Smoothing", TRACE_SMOOTHING_OPTIONS),
        {
          key: "removeBackground",
          label: "Remove solid background",
          kind: "checkbox",
        },
        { key: "hideOriginal", label: "Hide original image", kind: "checkbox" },
      ];
    case "update-target": {
      const patch = action.patch as Record<string, unknown>;
      return PATCH_FIELD_ORDER.filter((key) => key in patch).map((key) => ({
        ...COMMON_PATCH_FIELDS[key],
        key: `patch.${key}`,
      }));
    }
    case "move-target":
      return [
        num("dx", "Move X by", { step: 1 }),
        num("dy", "Move Y by", { step: 1 }),
        num("x", "Move to X", { step: 1 }),
        num("y", "Move to Y", { step: 1 }),
      ];
    case "duplicate-target":
      return [
        num("dx", "Offset X", { step: 1 }),
        num("dy", "Offset Y", { step: 1 }),
        num("count", "Copies", { min: 1, max: 20, step: 1 }),
      ];
    case "align":
      return [
        select("mode", "Align mode", ALIGN_MODE_OPTIONS),
        { key: "toPage", label: "Align to page", kind: "checkbox" },
      ];
    case "distribute":
      return [
        select("axis", "Axis", [
          { value: "horizontal", label: "Horizontal" },
          { value: "vertical", label: "Vertical" },
        ]),
      ];
    case "reorder-target":
      return [select("position", "Stacking order", REORDER_OPTIONS)];
    case "rename-document":
      return [text("name", "Name", { placeholder: "New name" })];
    case "rename-page":
      return [
        text("name", "Name", { placeholder: "New name" }),
        num("page", "Page number", { min: 1, max: 100, step: 1 }),
      ];
    case "duplicate-page":
    case "delete-page":
      return [num("page", "Page number", { min: 1, max: 100, step: 1 })];
    case "move-page":
      return [
        num("page", "Page number", { min: 1, max: 100, step: 1 }),
        select("direction", "Direction", PAGE_DIRECTION_OPTIONS),
        num("steps", "Steps", { min: 1, max: 99, step: 1 }),
      ];
    case "select-page":
      return [num("page", "Page number", { min: 1, max: 100, step: 1 })];
    case "viewport":
      return [
        select("mode", "Viewport action", VIEWPORT_MODE_OPTIONS),
        num("zoom", "Zoom factor", { min: 0.05, max: 16, step: 0.05 }),
      ];
    case "pan-viewport":
      return [
        num("dx", "Pan X by", { step: 1 }),
        num("dy", "Pan Y by", { step: 1 }),
      ];
    case "set-preferences":
      return [
        { key: "snapping", label: "Snapping", kind: "checkbox" },
        select("theme", "Canvas theme", THEME_OPTIONS),
        select("unit", "Size unit", UNIT_OPTIONS),
      ];
    case "add-page":
    case "delete-target":
    case "group":
    case "ungroup":
    case "select":
    case "select-all":
    case "deselect":
    case "copy-selection":
    case "cut-selection":
    case "paste-clipboard":
      return [];
  }
}

/** True when the task exposes at least one editable action property. */
export function hasEditableTaskFields(action: AgentAction): boolean {
  return fieldsForAction(action).length > 0;
}

function shortNumber(value: number): string {
  return Number.isInteger(value)
    ? String(value)
    : String(Math.round(value * 100) / 100);
}

function truncate(value: string, max = 48): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** Concise summary of an edited action's current values for the task row. */
export function describeTaskAction(action: AgentAction): string {
  switch (action.type) {
    case "set-page": {
      const parts: string[] = [];
      if (action.width !== undefined || action.height !== undefined) {
        parts.push(
          `${action.width !== undefined ? action.width : "current"} × ${
            action.height !== undefined ? action.height : "current"
          } px`,
        );
      }
      if (action.background) parts.push(`${action.background} background`);
      return parts.join(" · ");
    }
    case "create-rect":
    case "create-ellipse": {
      const parts: string[] = [];
      if (
        action.x !== undefined ||
        action.y !== undefined ||
        action.width !== undefined ||
        action.height !== undefined
      ) {
        parts.push(
          `${action.x !== undefined ? shortNumber(action.x) : "auto"}, ${
            action.y !== undefined ? shortNumber(action.y) : "auto"
          } · ${
            action.width !== undefined ? shortNumber(action.width) : "auto"
          } × ${
            action.height !== undefined ? shortNumber(action.height) : "auto"
          } px`,
        );
      }
      if (action.fill) parts.push(action.fill);
      if (action.opacity !== undefined) {
        parts.push(`${shortNumber(action.opacity * 100)}% opacity`);
      }
      return parts.join(" · ");
    }
    case "create-line": {
      const parts: string[] = [];
      if (
        action.x1 !== undefined ||
        action.y1 !== undefined ||
        action.x2 !== undefined ||
        action.y2 !== undefined
      ) {
        parts.push(
          `(${action.x1 ?? "auto"}, ${action.y1 ?? "auto"}) → (${
            action.x2 ?? "auto"
          }, ${action.y2 ?? "auto"})`,
        );
      }
      if (action.stroke) parts.push(action.stroke);
      if (action.strokeWidth !== undefined) {
        parts.push(`${shortNumber(action.strokeWidth)} px stroke`);
      }
      return parts.join(" · ");
    }
    case "create-polygon":
    case "create-star": {
      const parts: string[] = [];
      if (action.type === "create-polygon" && action.sides !== undefined) {
        parts.push(`${action.sides} sides`);
      }
      if (action.type === "create-star" && action.points !== undefined) {
        parts.push(`${action.points} points`);
      }
      if (action.width !== undefined || action.height !== undefined) {
        parts.push(
          `${action.width !== undefined ? shortNumber(action.width) : "auto"} × ${
            action.height !== undefined ? shortNumber(action.height) : "auto"
          } px`,
        );
      }
      if (action.fill) parts.push(action.fill);
      return parts.join(" · ");
    }
    case "create-path": {
      const parts = [`${action.nodes.length} nodes`];
      if (action.closed) parts.push("closed");
      if (action.fill) parts.push(action.fill);
      if (action.stroke) parts.push(action.stroke);
      return parts.join(" · ");
    }
    case "create-text": {
      const parts = [`“${truncate(action.text)}”`];
      if (action.mode) parts.push(action.mode);
      if (action.fontSize !== undefined) {
        parts.push(`${shortNumber(action.fontSize)} px`);
      }
      if (action.fill) parts.push(action.fill);
      return parts.join(" · ");
    }
    case "create-qr": {
      const parts = [truncate(action.data)];
      if (action.size !== undefined) {
        parts.push(`${shortNumber(action.size)} px`);
      }
      if (action.fill) parts.push(action.fill);
      return parts.join(" · ");
    }
    case "create-barcode": {
      const parts = [truncate(action.data)];
      if (action.format) parts.push(action.format);
      if (action.width !== undefined || action.height !== undefined) {
        parts.push(
          `${action.width !== undefined ? shortNumber(action.width) : "auto"} × ${
            action.height !== undefined ? shortNumber(action.height) : "auto"
          } px`,
        );
      }
      return parts.join(" · ");
    }
    case "create-image": {
      const parts: string[] = [`“${truncate(action.prompt)}”`];
      if (action.width !== undefined || action.height !== undefined) {
        parts.push(
          `${action.width !== undefined ? shortNumber(action.width) : "auto"} × ${
            action.height !== undefined ? shortNumber(action.height) : "auto"
          } px`,
        );
      }
      if (action.opacity !== undefined) {
        parts.push(`${shortNumber(action.opacity * 100)}% opacity`);
      }
      return parts.join(" · ");
    }
    case "create-bulk-codes": {
      const parts = [
        action.kind === "qr" ? "QR codes" : "barcodes",
        `${action.data.split(/\r?\n/).filter((line) => line.trim()).length} rows`,
      ];
      if (action.template) parts.push(`template ${action.template}`);
      if (action.page !== undefined) parts.push(`page ${action.page}`);
      return parts.join(" · ");
    }
    case "trace-image": {
      const parts: string[] = [action.mode ?? "color"];
      if (action.colors !== undefined) parts.push(`${action.colors} colors`);
      if (action.detail) parts.push(`${action.detail} detail`);
      if (action.smoothing) parts.push(`${action.smoothing} smoothing`);
      if (action.hideOriginal) parts.push("hide original");
      return parts.join(" · ");
    }
    case "update-target": {
      const keys = Object.keys(action.patch);
      return keys.length > 0 ? `Updates: ${keys.join(", ")}` : "";
    }
    case "move-target": {
      const parts: string[] = [];
      if (action.dx !== undefined) parts.push(`dx ${shortNumber(action.dx)}`);
      if (action.dy !== undefined) parts.push(`dy ${shortNumber(action.dy)}`);
      if (action.x !== undefined) parts.push(`x ${shortNumber(action.x)}`);
      if (action.y !== undefined) parts.push(`y ${shortNumber(action.y)}`);
      return parts.join(" · ");
    }
    case "duplicate-target": {
      const parts: string[] = [];
      if (action.dx !== undefined) parts.push(`dx ${shortNumber(action.dx)}`);
      if (action.dy !== undefined) parts.push(`dy ${shortNumber(action.dy)}`);
      if (action.count !== undefined) parts.push(`${action.count} copies`);
      return parts.join(" · ");
    }
    case "align":
      return `${action.mode}${action.toPage ? " · to page" : ""}`;
    case "distribute":
      return action.axis;
    case "reorder-target": {
      const labels = {
        front: "Bring to front",
        forward: "Bring forward",
        backward: "Send backward",
        back: "Send to back",
      } as const;
      return labels[action.position];
    }
    case "rename-document":
      return `“${truncate(action.name)}”`;
    case "rename-page":
      return `Page ${action.page ?? "current"} → “${truncate(action.name)}”`;
    case "select-page":
      return `Page ${action.page}`;
    case "add-page":
      return "Add blank page after current";
    case "duplicate-page":
      return action.page !== undefined
        ? `Duplicate page ${action.page}`
        : "Duplicate current page";
    case "delete-page":
      return action.page !== undefined
        ? `Delete page ${action.page}`
        : "Delete current page";
    case "move-page":
      return `Page ${action.page ?? "current"} ${
        action.direction === "up" ? "earlier" : "later"
      }${action.steps && action.steps > 1 ? ` by ${action.steps}` : ""}`;
    case "viewport":
      return action.mode === "zoom"
        ? `Zoom to ${Math.round((action.zoom ?? 1) * 100)}%`
        : action.mode;
    case "pan-viewport": {
      const parts: string[] = [];
      if (action.dx !== undefined) parts.push(`dx ${shortNumber(action.dx)}`);
      if (action.dy !== undefined) parts.push(`dy ${shortNumber(action.dy)}`);
      return parts.join(" · ");
    }
    case "select-all":
      return "Select every layer on the page";
    case "deselect":
      return "Clear selection";
    case "copy-selection":
      return "Copy to clipboard";
    case "cut-selection":
      return "Cut to clipboard";
    case "paste-clipboard":
      return "Paste from clipboard";
    case "set-preferences": {
      const parts: string[] = [];
      if (action.snapping !== undefined) {
        parts.push(`snapping ${action.snapping ? "on" : "off"}`);
      }
      if (action.theme) parts.push(`${action.theme} theme`);
      if (action.unit) parts.push(`${action.unit} units`);
      return parts.join(" · ");
    }
    case "delete-target":
    case "group":
    case "ungroup":
    case "select":
      return "";
  }
}

function readRawValue(
  action: AgentAction,
  key: string,
): unknown {
  const record = action as unknown as Record<string, unknown>;
  if (key.startsWith("patch.")) {
    const patch = record.patch as Record<string, unknown> | undefined;
    return patch?.[key.slice("patch.".length)];
  }
  return record[key];
}

function initialValues(
  action: AgentAction,
  fields: FieldDef[],
): Record<string, FieldValue> {
  const values: Record<string, FieldValue> = {};
  for (const field of fields) {
    const raw = readRawValue(action, field.key);
    if (field.kind === "checkbox") values[field.key] = raw === true;
    else values[field.key] = raw === undefined || raw === null ? "" : String(raw);
  }
  return values;
}

function buildAction(
  action: AgentAction,
  fields: FieldDef[],
  values: Record<string, FieldValue>,
): AgentAction {
  const raw: Record<string, unknown> = {
    ...(action as unknown as Record<string, unknown>),
  };
  if (raw.patch && typeof raw.patch === "object") {
    raw.patch = { ...(raw.patch as Record<string, unknown>) };
  }

  for (const field of fields) {
    const key = field.key.startsWith("patch.")
      ? field.key.slice("patch.".length)
      : field.key;
    const target = field.key.startsWith("patch.")
      ? (raw.patch as Record<string, unknown>)
      : raw;
    const value = values[field.key];

    if (field.kind === "checkbox") {
      target[key] = Boolean(value);
      continue;
    }

    const stringValue = typeof value === "string" ? value : "";
    if (stringValue === "") {
      delete target[key];
      continue;
    }

    if (field.kind === "number") {
      const parsed = Number(stringValue);
      if (!Number.isFinite(parsed)) {
        throw new Error(`Enter a valid number for ${field.label}.`);
      }
      target[key] = parsed;
    } else {
      target[key] = stringValue;
    }
  }

  const sanitized = sanitizeAgentAction(raw);
  if (!sanitized) {
    throw new Error(
      "Some values are missing or out of range. Check the fields and try again.",
    );
  }
  return sanitized;
}

type TaskEditorProps = {
  task: AgentTask;
  onSave: (action: AgentAction) => void;
  onCancel: () => void;
};

export function AiTaskEditor({ task, onSave, onCancel }: TaskEditorProps) {
  const fields = fieldsForAction(task.action);
  const [values, setValues] = useState<Record<string, FieldValue>>(() =>
    initialValues(task.action, fields),
  );
  const [error, setError] = useState<string | null>(null);
  const formId = useId();

  const setValue = (key: string, value: FieldValue) => {
    setValues((current) => ({ ...current, [key]: value }));
    if (error) setError(null);
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      const nextAction = buildAction(task.action, fields, values);
      onSave(nextAction);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not update this task.",
      );
    }
  };

  const inputClass =
    "h-7 w-full rounded-md border border-white/10 bg-[#14161c] px-2 text-[11px] text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-[#ff6b57]/50";

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={`Edit task: ${task.title}`}
      className="mt-2.5 rounded-lg border border-white/10 bg-[#0f1115] p-3"
    >
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
        Edit task
      </p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {fields.map((field, index) => {
          const id = `${formId}-${field.key.replace(/\./g, "-")}`;
          const value = values[field.key];
          const wide = field.kind === "textarea" || field.wide;

          if (field.kind === "checkbox") {
            return (
              <label
                key={field.key}
                htmlFor={id}
                className="flex h-7 cursor-pointer items-center gap-1.5 self-end text-[11px] text-zinc-300"
              >
                <input
                  id={id}
                  type="checkbox"
                  checked={value === true}
                  onChange={(event) =>
                    setValue(field.key, event.target.checked)
                  }
                  className="size-3 accent-[#ff6b57]"
                />
                {field.label}
              </label>
            );
          }

          const stringValue = typeof value === "string" ? value : "";
          const colorValue =
            field.kind === "color" && /^#[0-9a-f]{6}$/i.test(stringValue)
              ? stringValue.toLowerCase()
              : "#000000";

          return (
            <div
              key={field.key}
              className={wide ? "sm:col-span-2" : undefined}
            >
              <label
                htmlFor={id}
                className="mb-0.5 block text-[10px] text-zinc-500"
              >
                {field.label}
              </label>
              {field.kind === "textarea" ? (
                <textarea
                  id={id}
                  value={stringValue}
                  onChange={(event) => setValue(field.key, event.target.value)}
                  placeholder={field.placeholder}
                  rows={2}
                  className={`${inputClass} h-auto resize-y py-1.5 leading-relaxed`}
                />
              ) : field.kind === "select" || field.kind === "font" ? (
                <select
                  id={id}
                  value={stringValue}
                  onChange={(event) => setValue(field.key, event.target.value)}
                  className={`${inputClass} cursor-pointer`}
                >
                  {!field.options?.some(
                    (option) => option.value === stringValue,
                  ) && (
                    <option value={stringValue}>
                      {stringValue || "Default"}
                    </option>
                  )}
                  {field.options?.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              ) : field.kind === "color" ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      aria-label={`${field.label} colour picker`}
                      value={colorValue}
                      onChange={(event) =>
                        setValue(field.key, event.target.value)
                      }
                      className="h-7 w-8 shrink-0 cursor-pointer rounded-md border border-white/10 bg-transparent p-0.5"
                    />
                    <input
                      id={id}
                      type="text"
                      value={stringValue}
                      onChange={(event) =>
                        setValue(field.key, event.target.value)
                      }
                      placeholder={field.placeholder}
                      className={inputClass}
                    />
                  </div>
                  <ColorSwatches
                    value={stringValue}
                    onChange={(color) => setValue(field.key, color)}
                    label={`Default ${field.label.toLowerCase()} colors`}
                  />
                </div>
              ) : (
                <input
                  id={id}
                  type={field.kind === "number" ? "number" : "text"}
                  value={stringValue}
                  min={field.min}
                  max={field.max}
                  step={
                    field.kind === "number"
                      ? field.step === 1
                        ? "any"
                        : field.step
                      : undefined
                  }
                  inputMode={field.kind === "number" ? "decimal" : undefined}
                  onChange={(event) => setValue(field.key, event.target.value)}
                  placeholder={field.placeholder}
                  autoFocus={index === 0}
                  className={inputClass}
                />
              )}
            </div>
          );
        })}
      </div>

      {error && (
        <p className="mt-2 text-[10px] leading-relaxed text-red-300">
          {error}
        </p>
      )}

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <p className="text-[10px] text-zinc-600">
          Values are re-validated before applying.
        </p>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onCancel}
            className="h-7 rounded-md border border-white/10 bg-white/[0.03] px-2.5 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="inline-flex h-7 items-center gap-1 rounded-md bg-[#ff6b57] px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#ff7d6b] disabled:pointer-events-none disabled:opacity-40"
          >
            <Check className="size-3.5" strokeWidth={2} />
            Save task
          </button>
        </div>
      </div>
    </form>
  );
}
