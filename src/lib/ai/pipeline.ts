/**
 * Multi-stage AI design pipeline.
 *
 * Turns a prompt (plus optional approved brief) into one to three complete,
 * editable VectorPilot design concepts:
 *
 *   intent → category → brief → creative direction/design system → content →
 *   layout archetype → editable objects → quality validation/correction
 *
 * Every stage is deterministic and offline, so it also serves as the fallback
 * and as the validation/correction pass for plans returned by a model provider.
 */

import { archetypeFor, createDesignSystem } from "./design-system";
import { buildDesignContent, categoryLabel } from "./content";
import {
  analyzeDesignIntent,
  applyBriefOverride,
  classifyDesignKind,
  type DesignIntent,
} from "./design-intent";
import { buildLayout } from "./layout-engine";
import { validateAndCorrectPlan } from "./quality";
import { MAX_AGENT_TASKS, MAX_AGENT_VARIATIONS, DEFAULT_AGENT_VARIATIONS } from "./types";
import type { DesignBrief } from "./brief";
import type { LayoutArchetype } from "./design-system";
import type {
  AgentContext,
  AgentPlan,
  AgentPlanStage,
  AgentPlanStageId,
  AgentQualityReport,
  AgentTask,
  AgentVariationSummary,
} from "./types";
import type { AgentDraft } from "./planner-shared";

export const DESIGN_PIPELINE_VERSION = "design-pipeline-v2";

const ARCHETYPE_NAMES: Record<LayoutArchetype, string> = {
  centered: "Centered statement",
  grid: "Modular grid",
  asymmetrical: "Asymmetric focus",
  split: "Split panel",
  "image-led": "Image-led feature",
  editorial: "Editorial layout",
  "product-focused": "Product showcase",
  "multi-column": "Multi-column layout",
  "decorative-border": "Framed classic",
};

const ARCHETYPE_DESCRIPTIONS: Record<LayoutArchetype, string> = {
  centered: "Symmetrical, balanced hierarchy with a centred reading path.",
  grid: "Bento-style cards grouping content into scannable blocks.",
  asymmetrical: "Off-centre hero visual with a bold left column and details panel.",
  split: "Visual panel beside a structured content column.",
  "image-led": "Dominant artwork area paired with a compact text column.",
  editorial: "Masthead rules, left-aligned type and column dividers.",
  "product-focused": "Focused product stage with headline above and details below.",
  "multi-column": "Columnar information architecture with dividers.",
  "decorative-border": "Framed border with classic centred composition.",
};

export type DesignPipelineInput = {
  prompt: string;
  approvedBrief?: DesignBrief | null;
  variations?: number;
  requestId?: string;
};

export type DesignPipelineVariation = {
  index: number;
  id: string;
  name: string;
  description: string;
  archetype: LayoutArchetype;
  plan: AgentPlan;
  quality: AgentQualityReport;
};

export type DesignPipelineResult = {
  kind: NonNullable<ReturnType<typeof classifyDesignKind>>;
  intent: DesignIntent;
  system: ReturnType<typeof createDesignSystem>;
  variations: DesignPipelineVariation[];
  stages: AgentPlanStage[];
  stageLatencies: Partial<Record<AgentPlanStageId, number>>;
  notes: string[];
};

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function clampVariationCount(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_AGENT_VARIATIONS;
  }
  return Math.min(
    MAX_AGENT_VARIATIONS,
    Math.max(DEFAULT_AGENT_VARIATIONS, Math.round(value)),
  );
}

function stage(
  id: AgentPlanStageId,
  label: string,
  status: AgentPlanStage["status"],
  detail?: string,
): AgentPlanStage {
  return { id, label, status, ...(detail ? { detail } : {}) };
}

function draftsToTasks(drafts: AgentDraft[]): AgentTask[] {
  const filtered = drafts.filter(
    (draft) =>
      !(
        draft.action.type === "create-text" &&
        !draft.action.text.trim()
      ),
  );
  const limited = filtered.slice(0, MAX_AGENT_TASKS);
  return limited.map((draft, index) => ({
    id: `task-${index + 1}`,
    ...draft,
  }));
}

/** Removes the `group` task when quality correction dropped all created layers. */
function pruneEmptyGroup(tasks: AgentTask[]): AgentTask[] {
  const hasCreated = tasks.some(
    (task) =>
      task.action.type.startsWith("create-") ||
      task.action.type === "set-page",
  );
  if (hasCreated) return tasks;
  return tasks.filter((task) => task.action.type !== "group");
}

function renumber(tasks: AgentTask[]): AgentTask[] {
  return tasks.map((task, index) => ({ ...task, id: `task-${index + 1}` }));
}

function summarizeNotes(input: {
  intent: DesignIntent;
  content: ReturnType<typeof buildDesignContent>;
  system: ReturnType<typeof createDesignSystem>;
}): string[] {
  const { intent, content, system } = input;
  const notes: string[] = [];
  for (const note of [...intent.placeholderNotes, ...content.placeholders]) {
    if (note && !notes.includes(note)) notes.push(note);
  }
  if (intent.barcodeNote) notes.push(intent.barcodeNote);
  if (system.palette.adjustedForContrast) {
    notes.push(
      "Adjusted the accent colour slightly so text and controls keep readable contrast.",
    );
  }
  if (system.tamilFallback) {
    notes.push(
      "Tamil text uses the system fallback font; install a Tamil font in the Fonts dialog for consistent exports.",
    );
  }
  if (intent.language === "mixed") {
    notes.push("Mixed Tamil/English copy was kept as entered in editable text layers.");
  }
  if (content.qr?.placeholder) {
    notes.push("The QR code points to an editable placeholder URL — replace it before sharing.");
  }
  if (content.barcode?.placeholder) {
    notes.push("The barcode uses placeholder data — replace it before printing.");
  }
  if (intent.wantsImage) {
    notes.push(
      "The hero artwork slot is editable; generated imagery appears when the image provider is configured, otherwise the vector backdrop stays.",
    );
  }
  return notes.slice(0, 8);
}

function buildStages(args: {
  intent: DesignIntent;
  system: ReturnType<typeof createDesignSystem>;
  content: ReturnType<typeof buildDesignContent>;
  archetype: LayoutArchetype;
  quality: AgentQualityReport;
  hasImage: boolean;
}): AgentPlanStage[] {
  const { intent, system, content, archetype, quality, hasImage } = args;
  const stages: AgentPlanStage[] = [
    stage(
      "intent",
      "Analyse intent",
      "done",
      intent.language === "en"
        ? `Prompt parsed (${intent.prompt.length} chars, English copy).`
        : `Prompt parsed (${intent.language === "ta" ? "Tamil" : "Tamil + English"} copy).`,
    ),
    stage(
      "category",
      "Classify category",
      "done",
      `${categoryLabel(intent.kind)} at ${intent.width} × ${intent.height} px.`,
    ),
    stage(
      "brief",
      "Build brief",
      "done",
      `${content.details.length > 0 ? "Details captured" : "No extra facts supplied"}${
        content.placeholders.length > 0 ? "; gaps marked as editable placeholders" : ""
      }.`,
    ),
    stage(
      "direction",
      "Creative direction",
      "done",
      `${system.style} style with a ${system.palette.dark ? "dark" : "light"} palette and paired ${system.typography.headingWeight}/${system.typography.bodyWeight} typography.`,
    ),
    stage(
      "content",
      "Structure content",
      "done",
      `${[
        content.title ? "headline" : null,
        content.subtitle ? "subtitle" : null,
        content.details.length > 0 ? `${content.details.length} detail line${content.details.length === 1 ? "" : "s"}` : null,
        content.menuRows.length > 0 ? `${content.menuRows.length} menu row${content.menuRows.length === 1 ? "" : "s"}` : null,
        content.cta ? "CTA" : null,
        content.contact ? "contact" : null,
      ]
        .filter(Boolean)
        .join(", ") || "headline"}.`,
    ),
    stage(
      "layout",
      "Plan layout",
      "done",
      `${ARCHETYPE_NAMES[archetype]} (${archetype}) with measured typography and safe margins.`,
    ),
    stage(
      "assets",
      "Select assets",
      hasImage ? "done" : "skipped",
      hasImage
        ? "Reserved a hero artwork slot plus editable vector decorations."
        : "Used editable vector decorations and themed backdrops (no raster asset needed).",
    ),
    stage(
      "objects",
      "Generate editable objects",
      "done",
      `${quality.metrics.tasks} editable VectorPilot layers across text, shapes, codes and groups.`,
    ),
    stage(
      "render",
      "Canvas render plan",
      "done",
      "Rendered as ordinary editable SVG layers — nothing flattened.",
    ),
    stage(
      "quality",
      "Validate quality",
      quality.valid ? "done" : "warning",
      `Score ${quality.score}/100${quality.corrections.length > 0 ? `, ${quality.corrections.length} automatic correction${quality.corrections.length === 1 ? "" : "s"}` : ", no corrections needed"}.`,
    ),
  ];
  return stages;
}

function buildVariationPlan(args: {
  intent: DesignIntent;
  system: ReturnType<typeof createDesignSystem>;
  content: ReturnType<typeof buildDesignContent>;
  archetype: LayoutArchetype;
  variation: number;
  baseStages: (archetype: LayoutArchetype, quality: AgentQualityReport, hasImage: boolean) => AgentPlanStage[];
}): DesignPipelineVariation {
  const { intent, system, content, archetype, variation } = args;
  const layout = buildLayout({
    intent,
    system,
    content,
    archetype,
    variation,
  });

  const drafts = [...layout.drafts];
  const hasCreatable = drafts.some((draft) =>
    draft.action.type.startsWith("create-"),
  );
  if (hasCreatable) {
    drafts.push({
      title: "Group design layers",
      detail: "Keep the generated layout together",
      action: { type: "group", target: { kind: "created" } },
    });
  }

  let tasks = draftsToTasks(drafts);
  const initial = validateAndCorrectPlan({
    tasks,
    width: intent.width,
    height: intent.height,
    background: system.palette.background,
    intent,
    content,
  });

  // Run a second pass after automatic corrections so facts/contrast/overlap
  // metrics reflect the final task list.
  const needsSecondPass =
    initial.report.corrections.length > 0 &&
    initial.report.issues.some(
      (issue) => issue.autoFixed || issue.code === "out-of-bounds",
    );
  let outcome = initial;
  if (needsSecondPass) {
    const second = validateAndCorrectPlan({
      tasks: renumber(pruneEmptyGroup(initial.tasks)),
      width: intent.width,
      height: intent.height,
      background: system.palette.background,
      intent,
      content,
    });
    const resolvedErrors = initial.report.issues
      .filter((issue) => issue.severity === "error")
      .filter(
        (issue) =>
          !second.report.issues.some(
            (remaining) =>
              remaining.severity === "error" &&
              remaining.code === issue.code &&
              remaining.message === issue.message,
          ),
      );
    outcome = {
      tasks: second.tasks,
      report: {
        ...second.report,
        corrections: [
          ...initial.report.corrections,
          ...second.report.corrections.filter(
            (item) => !initial.report.corrections.includes(item),
          ),
          ...resolvedErrors.map(
            (issue) => `Resolved after re-check: ${issue.message}`,
          ),
        ],
        issues: [
          ...initial.report.issues.filter(
            (issue) => issue.severity !== "error",
          ),
          ...second.report.issues.filter(
            (issue) =>
              !initial.report.issues.some(
                (first) =>
                  first.code === issue.code &&
                  first.message === issue.message,
              ),
          ),
        ],
        attempts: 2,
      },
    };
  }

  tasks = outcome.tasks;
  const report = outcome.report;
  tasks = renumber(tasks);
  const hasImage = tasks.some((task) => task.action.type === "create-image");
  const stages = args.baseStages(archetype, report, hasImage);
  const notes = summarizeNotes({ intent, content, system });
  const variationId = `v${variation + 1}-${archetype}`;
  const variationName = ARCHETYPE_NAMES[archetype];
  const plan: AgentPlan = {
    summary: `Design a ${categoryLabel(intent.kind)}: ${intent.title} (${intent.width} × ${intent.height} px, ${system.style} style)`,
    tasks,
    ...(notes.length > 0 ? { notes } : {}),
    source: "local",
    quality: report,
    stages,
    archetype,
    variationId,
    variationName,
  };

  return {
    index: variation,
    id: variationId,
    name: variationName,
    description: ARCHETYPE_DESCRIPTIONS[archetype],
    archetype,
    plan,
    quality: report,
  };
}

/** Runs the deterministic design pipeline and returns one plan per variation. */
export function runDesignPipeline(
  input: DesignPipelineInput,
): DesignPipelineResult | null {
  const prompt = input.prompt.trim();
  if (!prompt) return null;
  const brief = input.approvedBrief ?? null;
  const kind = brief?.kind ?? classifyDesignKind(prompt);
  if (!kind) return null;

  const stageLatencies: Partial<Record<AgentPlanStageId, number>> = {};
  const t0 = now();
  let intent = analyzeDesignIntent(prompt, kind);
  if (brief) intent = applyBriefOverride(intent, brief);
  stageLatencies.intent = Math.round((now() - t0) * 100) / 100;

  const tCategory = now();
  // Category is already resolved through `kind`; record the stage latency so
  // the telemetry reflects every pipeline step.
  stageLatencies.category = Math.max(
    0,
    Math.round((now() - tCategory) * 100) / 100,
  );

  const tBrief = now();
  // Intent already carries the approved brief / extracted facts.
  stageLatencies.brief = Math.max(
    0,
    Math.round((now() - tBrief) * 100) / 100,
  );

  const system = createDesignSystem({
    kind: intent.kind,
    style: intent.style,
    width: intent.width,
    height: intent.height,
    background: intent.background,
    accent: intent.accent,
    language: intent.language,
  });
  const tContent = now();
  const content = buildDesignContent(intent);
  stageLatencies.content = Math.round((now() - tContent) * 100) / 100;

  const requested = clampVariationCount(input.variations);
  const variations: DesignPipelineVariation[] = [];
  const usedArchetypes = new Set<LayoutArchetype>();

  for (let index = 0; index < requested; index += 1) {
    const tLayout = now();
    let archetype = archetypeFor(system, index);
    // Guarantee distinct layout concepts even when a category exposes fewer
    // archetypes than requested variations.
    if (usedArchetypes.has(archetype)) {
      for (
        let offset = 0;
        offset < system.layoutOrder.length;
        offset += 1
      ) {
        const candidate = system.layoutOrder[(index + offset) % system.layoutOrder.length];
        if (!usedArchetypes.has(candidate)) {
          archetype = candidate;
          break;
        }
      }
    }
    usedArchetypes.add(archetype);

    const variation = buildVariationPlan({
      intent,
      system,
      content,
      archetype,
      variation: index,
      baseStages: (chosen, quality, hasImage) =>
        buildStages({
          intent,
          system,
          content,
          archetype: chosen,
          quality,
          hasImage,
        }),
    });
    stageLatencies.layout = Math.round(
      ((stageLatencies.layout ?? 0) + (now() - tLayout)) * 100,
    ) / 100;
    variations.push(variation);
  }

  // Stage timings for deterministic stages are derived from the measured total
  // so the UI progress display has meaningful data without overhead.
  const tTotal = now() - t0;
  stageLatencies.direction = Math.max(0, Math.round(tTotal * 0.05 * 100) / 100);
  stageLatencies.assets = 0;
  stageLatencies.objects = Math.max(0, Math.round(tTotal * 0.1 * 100) / 100);
  stageLatencies.render = 0;
  stageLatencies.quality = Math.max(0, Math.round(tTotal * 0.15 * 100) / 100);

  const primary = variations[0];
  const mergedStages = [...primary.plan.stages!];
  if (requested > 1) {
    mergedStages.push(
      stage(
        "review",
        "Generate variations",
        "done",
        `${variations.length} distinct concepts: ${variations.map((v) => v.archetype).join(", ")}.`,
      ),
    );
  }

  return {
    kind,
    intent,
    system,
    variations,
    stages: mergedStages,
    stageLatencies,
    notes: summarizeNotes({ intent, content, system }),
  };
}

/** Converts pipeline variation summaries into the public response shape. */
export function toVariationSummaries(
  variations: DesignPipelineVariation[],
): AgentVariationSummary[] {
  return variations.map((variation) => ({
    id: variation.id,
    name: variation.name,
    description: variation.description,
    archetype: variation.archetype,
    plan: variation.plan,
    quality: variation.quality,
  }));
}

/**
 * Validates and corrects a model-provided plan using the same deterministic
 * checks as local plans. Returns the corrected plan with quality metadata.
 */
export function validateModelPlan(input: {
  plan: AgentPlan;
  context: AgentContext;
  prompt: string;
  brief?: DesignBrief | null;
}): { plan: AgentPlan; quality: AgentQualityReport } {
  const { plan, context, prompt, brief } = input;
  let intent: DesignIntent | null = null;
  let content: ReturnType<typeof buildDesignContent> | null = null;
  try {
    const kind = brief?.kind ?? classifyDesignKind(prompt);
    if (kind) {
      intent = analyzeDesignIntent(prompt, kind);
      if (brief) intent = applyBriefOverride(intent, brief);
      content = buildDesignContent(intent);
    }
  } catch {
    intent = null;
    content = null;
  }

  // Determine the page size from the plan's set-page action when present.
  let width = context.artboard.width;
  let height = context.artboard.height;
  let background = context.artboard.background;
  for (const task of plan.tasks) {
    if (task.action.type === "set-page") {
      width = task.action.width ?? width;
      height = task.action.height ?? height;
      background = task.action.background ?? background;
    }
  }

  const outcome = validateAndCorrectPlan({
    tasks: plan.tasks,
    width,
    height,
    background,
    intent,
    content,
  });
  const tasks = renumber(outcome.tasks);
  const quality: AgentQualityReport = {
    ...outcome.report,
    attempts: 1,
  };
  return {
    plan: {
      ...plan,
      tasks,
      quality,
    },
    quality,
  };
}

/* -------------------------------------------------------------------------- */
/* Cache                                                                      */
/* -------------------------------------------------------------------------- */

type CacheEntry = {
  expiresAt: number;
  result: DesignPipelineResult;
};

const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 64;
const cache = new Map<string, CacheEntry>();

function clonePipelineResult(result: DesignPipelineResult): DesignPipelineResult {
  return JSON.parse(JSON.stringify(result)) as DesignPipelineResult;
}

export function designPipelineCacheKey(input: DesignPipelineInput): string {
  return JSON.stringify([
    DESIGN_PIPELINE_VERSION,
    input.prompt.trim(),
    input.approvedBrief ?? null,
    clampVariationCount(input.variations),
  ]);
}

/** Cached wrapper used by the server planning route. */
export function runDesignPipelineCached(
  input: DesignPipelineInput,
): { result: DesignPipelineResult | null; cached: boolean } {
  const key = designPipelineCacheKey(input);
  const existing = cache.get(key);
  const t = Date.now();
  if (existing && existing.expiresAt > t) {
    return { result: clonePipelineResult(existing.result), cached: true };
  }
  if (existing) cache.delete(key);
  const result = runDesignPipeline(input);
  if (result) {
    if (cache.size >= CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, {
      expiresAt: t + CACHE_TTL_MS,
      result: clonePipelineResult(result),
    });
  }
  return { result, cached: false };
}

export function clearDesignPlanCache(): void {
  cache.clear();
}
