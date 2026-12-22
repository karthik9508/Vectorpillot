/**
 * Shared vocabulary for VectorPilot's AI design agent.
 *
 * A plan is a reviewable list of tasks. Each task carries one constrained,
 * JSON-serialisable action that the client executor can apply safely with a
 * single undo checkpoint. Both the built-in local planner and an optional
 * OpenAI-compatible model provider produce this same shape.
 */

import type { AlignMode, DistributeAxis } from "@/lib/editor/arrange";
import type {
  BarcodeFormat,
  FontSlant,
  QrErrorCorrection,
  QrModuleShape,
  ShapeType,
  TextAlign,
} from "@/lib/editor/types";

export const MAX_PROMPT_LENGTH = 2000;
export const MAX_AGENT_TASKS = 24;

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
      type: "create-text";
      text: string;
      x?: number;
      y?: number;
      width?: number;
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
  | { type: "duplicate-page" }
  | { type: "delete-page" }
  | { type: "rename-page"; name: string }
  | {
      /** Switches to a page by 1-based position in the page list. */
      type: "select-page";
      page: number;
    };

export type ReorderPosition = "front" | "back" | "forward" | "backward";

export type AgentTask = {
  id: string;
  title: string;
  detail: string;
  action: AgentAction;
};

export type AgentPlanSource = "local" | "model";

export type AgentPlan = {
  summary: string;
  tasks: AgentTask[];
  notes?: string[];
  source: AgentPlanSource;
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
};

export type AgentStatusResponse = {
  provider: AgentProviderInfo;
  image?: AgentImageProviderInfo;
};
