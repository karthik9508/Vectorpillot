/**
 * Shared vocabulary for VectorPilot's AI design agent.
 *
 * A plan is a reviewable list of tasks. Each task carries one constrained,
 * JSON-serialisable action that the client executor can apply safely with a
 * single undo checkpoint. Both the built-in local planner and an optional
 * OpenAI-compatible model provider produce this same shape.
 */

import type { AlignMode, DistributeAxis } from "@/lib/editor/arrange";
import type { LayoutArchetype } from "./design-system";
import type { CanvasTheme } from "@/lib/editor/canvas-theme";
import type { Unit } from "@/lib/editor/page-presets";
import type {
  BarcodeFormat,
  FontSlant,
  PathNode,
  QrErrorCorrection,
  QrModuleShape,
  ShapeType,
  TextAlign,
  TextMode,
} from "@/lib/editor/types";

export const MAX_PROMPT_LENGTH = 2000;
export const MAX_AGENT_TASKS = 64;
export const MAX_AGENT_VARIATIONS = 3;
export const DEFAULT_AGENT_VARIATIONS = 1;

export type AgentTarget =
  | { kind: "selection" }
  | { kind: "last" }
  | { kind: "all" }
  /** Layers created earlier in the same plan run. */
  | { kind: "created" }
  | { kind: "name"; value: string }
  /** Several existing layers matched by name in one task. */
  | { kind: "names"; values: string[] }
  | { kind: "type"; value: ShapeType };

export type AgentPatch = Partial<{
  name: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
  opacity: number;
  visible: boolean;
  radius: number;
  x: number;
  y: number;
  width: number;
  height: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  nodes: PathNode[];
  holes: PathNode[][];
  closed: boolean;
  mode: TextMode;
  text: string;
  fontSize: number;
  fontFamily: string;
  fontWeight: number;
  fontStyle: FontSlant;
  align: TextAlign;
  lineHeight: number;
  data: string;
  format: BarcodeFormat;
  errorCorrection: QrErrorCorrection;
  moduleShape: QrModuleShape;
  showText: boolean;
  background: string;
  quietZone: number;
}>;

export type AgentAction =
  | {
      type: "create-rect";
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      radius?: number;
      fill?: string;
      opacity?: number;
      name?: string;
    }
  | {
      type: "create-ellipse";
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      fill?: string;
      opacity?: number;
      name?: string;
    }
  | {
      type: "create-line";
      x1?: number;
      y1?: number;
      x2?: number;
      y2?: number;
      stroke?: string;
      strokeWidth?: number;
      name?: string;
    }
  | {
      type: "create-polygon";
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      sides?: number;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
      opacity?: number;
      name?: string;
    }
  | {
      type: "create-star";
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      points?: number;
      innerRatio?: number;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
      opacity?: number;
      name?: string;
    }
  | {
      type: "create-path";
      nodes: PathNode[];
      closed?: boolean;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
      opacity?: number;
      name?: string;
    }
  | {
      type: "create-text";
      text: string;
      x?: number;
      y?: number;
      width?: number;
      mode?: TextMode;
      fontSize?: number;
      fontFamily?: string;
      fontWeight?: number;
      fontStyle?: FontSlant;
      align?: TextAlign;
      lineHeight?: number;
      fill?: string;
      opacity?: number;
      name?: string;
    }
  | {
      type: "create-qr";
      data: string;
      x?: number;
      y?: number;
      size?: number;
      fill?: string;
      background?: string;
      quietZone?: number;
      errorCorrection?: QrErrorCorrection;
      moduleShape?: QrModuleShape;
      name?: string;
    }
  | {
      type: "create-barcode";
      data: string;
      format?: BarcodeFormat;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      showText?: boolean;
      fontSize?: number;
      fill?: string;
      background?: string;
      quietZone?: number;
      name?: string;
    }
  | {
      /**
       * Minimal AI-generated image layer. The planner supplies `prompt`; the
       * server attaches the validated `src` data URL after generation.
       */
      type: "create-image";
      prompt: string;
      src?: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      opacity?: number;
      name?: string;
    }
  | {
      /** Variable-data sheet of QR codes or barcodes built from CSV/TSV text. */
      type: "create-bulk-codes";
      kind: "qr" | "barcode";
      data: string;
      template?: string;
      hasHeader?: boolean;
      delimiter?: "," | "\t" | ";";
      autoGrid?: boolean;
      columns?: number;
      rows?: number;
      margin?: number;
      gapX?: number;
      gapY?: number;
      page?: number;
      width?: number;
      height?: number;
      fill?: string;
      background?: string;
      quietZone?: number;
      format?: BarcodeFormat;
      showText?: boolean;
      fontSize?: number;
      errorCorrection?: QrErrorCorrection;
      moduleShape?: QrModuleShape;
    }
  | {
      /** Client-side vector trace of one or more image layers. */
      type: "trace-image";
      target?: AgentTarget;
      mode?: "color" | "silhouette";
      colors?: number;
      detail?: "low" | "medium" | "high" | "ultra";
      smoothing?: "sharp" | "balanced" | "smooth";
      removeBackground?: boolean;
      hideOriginal?: boolean;
    }
  | { type: "update-target"; target?: AgentTarget; patch: AgentPatch }
  | { type: "delete-target"; target?: AgentTarget }
  | {
      type: "duplicate-target";
      target?: AgentTarget;
      dx?: number;
      dy?: number;
      count?: number;
    }
  | {
      type: "move-target";
      target?: AgentTarget;
      dx?: number;
      dy?: number;
      x?: number;
      y?: number;
    }
  | {
      type: "align";
      mode: AlignMode;
      target?: AgentTarget;
      toPage?: boolean;
    }
  | { type: "distribute"; axis: DistributeAxis; target?: AgentTarget }
  | {
      /** Z-order changes for existing layers. */
      type: "reorder-target";
      position: ReorderPosition;
      target?: AgentTarget;
    }
  | { type: "group"; target?: AgentTarget }
  | { type: "ungroup"; target?: AgentTarget }
  | { type: "select"; target: AgentTarget }
  | { type: "set-page"; width?: number; height?: number; background?: string }
  | { type: "rename-document"; name: string }
  | { type: "add-page" }
  | { type: "duplicate-page"; page?: number }
  | { type: "delete-page"; page?: number }
  | { type: "rename-page"; name: string; page?: number }
  | {
      /** Moves a page earlier or later in the page list. */
      type: "move-page";
      page?: number;
      direction: "up" | "down";
      steps?: number;
    }
  | {
      /** Switches to a page by 1-based position in the page list. */
      type: "select-page";
      page: number;
    }
  | {
      type: "viewport";
      mode: "fit" | "actual" | "zoom-in" | "zoom-out" | "zoom";
      /** Zoom factor for mode "zoom" (1 = 100%). */
      zoom?: number;
    }
  | { type: "pan-viewport"; dx?: number; dy?: number }
  | { type: "select-all" }
  | { type: "deselect" }
  | { type: "copy-selection"; target?: AgentTarget }
  | { type: "cut-selection"; target?: AgentTarget }
  | { type: "paste-clipboard" }
  | {
      /** Editor-only workspace preferences; never saved into documents. */
      type: "set-preferences";
      snapping?: boolean;
      theme?: CanvasTheme;
      unit?: Unit;
    };

export type ReorderPosition = "front" | "back" | "forward" | "backward";

export type AgentTask = {
  id: string;
  title: string;
  detail: string;
  action: AgentAction;
};

export type AgentPlanSource = "local" | "model";

export type AgentLayoutArchetype = LayoutArchetype;

export type AgentPlanStageId =
  | "intent"
  | "category"
  | "brief"
  | "direction"
  | "content"
  | "layout"
  | "assets"
  | "objects"
  | "render"
  | "quality"
  | "review"
  | "images";

export type AgentPlanStage = {
  id: AgentPlanStageId;
  label: string;
  status: "done" | "skipped" | "warning";
  detail?: string;
};

export type AgentQualitySeverity = "error" | "warning" | "info";

export type AgentQualityIssue = {
  code: string;
  severity: AgentQualitySeverity;
  message: string;
  taskIds?: string[];
  suggestion?: string;
  autoFixed?: boolean;
  source?: "deterministic" | "reviewer";
};

export type AgentQualityReport = {
  score: number;
  valid: boolean;
  issues: AgentQualityIssue[];
  corrections: string[];
  metrics: {
    tasks: number;
    textLayers: number;
    errors: number;
    warnings: number;
    minContrast: number | null;
    outOfBounds: number;
    overlaps: number;
  };
  attempts?: number;
  reviewerUsed?: boolean;
};

export type AgentPlanTelemetry = {
  requestId: string;
  latencyMs: number;
  stageLatencies: Partial<Record<AgentPlanStageId, number>>;
  provider: "local" | "model";
  cached: boolean;
  variationsRequested: number;
  variationsReturned: number;
  apiCalls: number;
  imageModelCalls: number;
  reviewerCalls: number;
  inputTokens?: number;
  outputTokens?: number;
  estimatedCostUsd?: number | null;
  errors: string[];
};

export type AgentPlan = {
  summary: string;
  tasks: AgentTask[];
  notes?: string[];
  source: AgentPlanSource;
  /** Deterministic quality report for this plan, when validated. */
  quality?: AgentQualityReport;
  /** Pipeline stages completed for this plan. */
  stages?: AgentPlanStage[];
  /** Layout archetype chosen for this concept. */
  archetype?: AgentLayoutArchetype;
  variationId?: string;
  variationName?: string;
};

export type AgentVariationSummary = {
  id: string;
  name: string;
  description: string;
  archetype: AgentLayoutArchetype;
  plan: AgentPlan;
  quality: AgentQualityReport;
};

export type AgentShapeSummary = {
  id: string;
  name: string;
  type: ShapeType;
  groupId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type AgentPageSummary = {
  id: string;
  name: string;
  shapeCount: number;
};

export type AgentContext = {
  documentName: string;
  artboard: { width: number; height: number; background: string };
  shapes: AgentShapeSummary[];
  selectedIds: string[];
  groups: { id: string; name: string }[];
  /** Ordered page list for multi-page documents. */
  pages?: AgentPageSummary[];
  activePageId?: string;
};

export type AgentTaskStatus = "done" | "failed" | "skipped";

export type AgentTaskResult = {
  taskId: string;
  status: AgentTaskStatus;
  message?: string;
};

export type AgentApplyOutcome = {
  results: AgentTaskResult[];
  applied: number;
  failed: number;
  skipped: number;
};

export type AgentProviderInfo = {
  mode: "local" | "model";
  model: string | null;
};

export type AgentImageProviderInfo = {
  mode: "none" | "image";
  model: string | null;
};

export type AgentPlanResponse = {
  plan: AgentPlan;
  provider: AgentProviderInfo;
  /** Present when a configured model failed and the local planner answered. */
  fallback?: boolean;
  /** Friendly reason shown when the configured model failed and fell back. */
  fallbackReason?: string;
  /** Requested design concepts; the first entry always matches `plan`. */
  variations?: AgentVariationSummary[];
  /** Quality report for `plan`. */
  quality?: AgentQualityReport;
  /** Pipeline stages completed for `plan`. */
  stages?: AgentPlanStage[];
  /** Latency, call counts and cost information for this request. */
  telemetry?: AgentPlanTelemetry;
};

export type AgentStatusResponse = {
  provider: AgentProviderInfo;
  image?: AgentImageProviderInfo;
};
