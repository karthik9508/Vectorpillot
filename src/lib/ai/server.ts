/**
 * Server-side planning for the AI design agent.
 *
 * The deterministic multi-stage pipeline always works offline and handles
 * composite design prompts. An optional OpenAI-compatible model provider can
 * answer with the same constrained JSON plan; every model task is re-validated
 * with the shared sanitizer and deterministic quality checks, and the local
 * pipeline answers when the model is unavailable or fails.
 *
 * Environment variables (all optional):
 *   VECTORPILOT_AI_API_KEY (or OPENAI_API_KEY)
 *   VECTORPILOT_AI_BASE_URL (default https://api.openai.com/v1)
 *   VECTORPILOT_AI_MODEL (default gpt-4o-mini)
 *   VECTORPILOT_IMAGE_* (see image.ts)
 *   VECTORPILOT_REVIEW_* (see reviewer.ts)
 */

import { randomUUID } from "node:crypto";
import { openAiPrompt } from "./provider-prompt";
import { sanitizeAgentPlan } from "./actions";
import { sanitizeDesignBrief } from "./brief";
import { sanitizeAgentContext } from "./context";
import {
  attachPlanImages,
  getPublicImageProviderInfo,
} from "./image";
import { createLocalPlan } from "./planner";
import { classifyDesignKind } from "./design-intent";
import {
  runDesignPipelineCached,
  toVariationSummaries,
  validateModelPlan,
  type DesignPipelineResult,
} from "./pipeline";
import {
  mergeReviewerReport,
  readReviewerConfig,
  reviewPlan,
} from "./reviewer";
import {
  DEFAULT_AGENT_VARIATIONS,
  MAX_AGENT_VARIATIONS,
  MAX_PROMPT_LENGTH,
} from "./types";
import type { DesignBrief } from "./brief";
import type {
  AgentContext,
  AgentPlan,
  AgentPlanResponse,
  AgentPlanStage,
  AgentProviderInfo,
  AgentQualityReport,
  AgentVariationSummary,
  AgentPlanTelemetry,
} from "./types";

type ProviderConfig = {
  apiKey: string | null;
  baseUrl: string;
  model: string;
};

type PlanRequest = {
  prompt: string;
  context: AgentContext;
  /** User-approved design needs; absent for edits that need no brief. */
  brief?: DesignBrief;
  /** Requested design concepts (1-3). */
  variations?: number;
};

const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_MODEL = "gpt-4o-mini";
const MODEL_TIMEOUT_MS = 60_000;

function firstEnv(...names: string[]): string | null {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return null;
}

function readConfig(): ProviderConfig {
  const apiKey = firstEnv("VECTORPILOT_AI_API_KEY", "OPENAI_API_KEY");
  const baseUrl = (
    firstEnv("VECTORPILOT_AI_BASE_URL", "OPENAI_BASE_URL") ?? DEFAULT_BASE_URL
  ).replace(/\/+$/, "");
  const model =
    firstEnv("VECTORPILOT_AI_MODEL", "OPENAI_MODEL") ?? DEFAULT_MODEL;
  return { apiKey, baseUrl, model };
}

export function getPublicProviderInfo(): AgentProviderInfo {
  const config = readConfig();
  return config.apiKey
    ? { mode: "model", model: config.model }
    : { mode: "local", model: null };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function clampVariations(value: unknown): number | null {
  if (value === undefined || value === null) return DEFAULT_AGENT_VARIATIONS;
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  if (value < 1 || value > MAX_AGENT_VARIATIONS) return null;
  return value;
}

/** Validates an incoming plan request body before planning. */
export function parsePlanRequest(
  raw: unknown,
): { ok: true; value: PlanRequest } | { ok: false; error: string } {
  const record = asRecord(raw);
  if (!record) {
    return { ok: false, error: "The request body must be a JSON object." };
  }
  if (typeof record.prompt !== "string") {
    return { ok: false, error: "A prompt string is required." };
  }
  const prompt = record.prompt.trim();
  if (!prompt) {
    return { ok: false, error: "Describe the design you want to create or edit." };
  }
  if (prompt.length > MAX_PROMPT_LENGTH) {
    return {
      ok: false,
      error: `Keep the prompt under ${MAX_PROMPT_LENGTH} characters.`,
    };
  }
  let brief: DesignBrief | undefined;
  if (record.brief !== undefined && record.brief !== null) {
    const sanitized = sanitizeDesignBrief(record.brief);
    if (!sanitized) {
      return {
        ok: false,
        error: "The approved design needs are invalid. Review them and try again.",
      };
    }
    brief = sanitized;
  }
  const variations = clampVariations(record.variations);
  if (variations === null) {
    return {
      ok: false,
      error: `Choose between 1 and ${MAX_AGENT_VARIATIONS} design concepts.`,
    };
  }
  return {
    ok: true,
    value: {
      prompt,
      context: sanitizeAgentContext(record.context),
      ...(brief ? { brief } : {}),
      variations,
    },
  };
}

function extractJson(content: string): unknown {
  const trimmed = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

type ModelPlanResult =
  | {
      ok: true;
      plan: AgentPlan;
      apiCalls: number;
      inputTokens?: number;
      outputTokens?: number;
    }
  | { ok: false; reason: string; apiCalls: number };

function completionEndpoint(baseUrl: string): string {
  const normalized = baseUrl.replace(/\/+$/, "");
  return /\/chat\/completions$/i.test(normalized)
    ? normalized
    : `${normalized}/chat/completions`;
}

function providerFailureReason(status: number): string {
  if (status === 401 || status === 403) {
    return "The AI provider rejected the API key. Check VECTORPILOT_AI_API_KEY.";
  }
  if (status === 404) {
    return "The AI model or endpoint was not found. Check VECTORPILOT_AI_MODEL and VECTORPILOT_AI_BASE_URL.";
  }
  if (status === 429) {
    return "The AI provider rate-limited the request. Wait a moment and try again.";
  }
  if (status >= 500) {
    return "The AI provider is temporarily unavailable. Try again shortly.";
  }
  return `The AI provider rejected the request (HTTP ${status}). Check the model and endpoint settings.`;
}

async function requestModelPlan(
  config: ProviderConfig,
  request: PlanRequest,
  externalSignal?: AbortSignal,
): Promise<ModelPlanResult> {
  if (!config.apiKey) {
    return { ok: false, reason: "No AI provider API key is configured.", apiCalls: 0 };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS);
  const signal = externalSignal
    ? AbortSignal.any([controller.signal, externalSignal])
    : controller.signal;
  const messages = [
    { role: "system", content: openAiPrompt() },
    {
      role: "user",
      content: JSON.stringify({
        prompt: request.prompt,
        approvedNeeds: request.brief ?? null,
        document: request.context,
      }),
    },
  ];
  const endpoint = completionEndpoint(config.baseUrl);
  let apiCalls = 0;

  const send = (body: Record<string, unknown>) => {
    apiCalls += 1;
    return fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(body),
      signal,
    });
  };

  try {
    // Try JSON mode first. Some OpenAI-compatible providers or newer
    // reasoning models reject response_format/temperature, so retry once with
    // the minimal chat-completions payload before giving up.
    let response = await send({
      model: config.model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages,
    });

    if (!response.ok && (response.status === 400 || response.status === 422)) {
      const firstError = await response.text().catch(() => "");
      console.error(
        `AI provider returned HTTP ${response.status}; retrying with minimal payload`,
        firstError.slice(0, 300),
      );
      response = await send({ model: config.model, messages });
    }

    if (!response.ok) {
      const errorBody = await response.text().catch(() => "");
      console.error(
        `AI provider returned HTTP ${response.status}`,
        errorBody.slice(0, 300),
      );
      return {
        ok: false,
        reason: providerFailureReason(response.status),
        apiCalls,
      };
    }

    const payload = asRecord(await response.json());
    const usage = asRecord(payload?.usage);
    const choices = Array.isArray(payload?.choices) ? payload.choices : [];
    const firstChoice = asRecord(choices[0]);
    const message = asRecord(firstChoice?.message);
    const content =
      typeof message?.content === "string" ? message.content : null;
    if (!content) {
      return {
        ok: false,
        reason: "The AI model returned an empty response. Try again.",
        apiCalls,
      };
    }

    const plan = sanitizeAgentPlan(extractJson(content), "model");
    if (plan.tasks.length === 0) {
      return {
        ok: false,
        reason:
          "The AI model did not return a usable design plan. Try rephrasing the prompt.",
        apiCalls,
      };
    }
    return {
      ok: true,
      plan,
      apiCalls,
      ...(typeof usage?.prompt_tokens === "number"
        ? { inputTokens: usage.prompt_tokens }
        : {}),
      ...(typeof usage?.completion_tokens === "number"
        ? { outputTokens: usage.completion_tokens }
        : {}),
    };
  } catch (error) {
    if (externalSignal?.aborted) {
      return { ok: false, reason: "The request was cancelled.", apiCalls };
    }
    if (controller.signal.aborted) {
      return {
        ok: false,
        reason: "The AI model took too long to respond. Try again.",
        apiCalls,
      };
    }
    console.error(
      "AI provider request failed",
      error instanceof Error ? error.message : error,
    );
    return {
      ok: false,
      reason: "Could not reach the AI provider. Check the network and base URL.",
      apiCalls,
    };
  } finally {
    clearTimeout(timeout);
  }
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function elapsed(start: number): number {
  return Math.round((performance.now() - start) * 100) / 100;
}

function estimateCostUsd(
  model: string | null,
  inputTokens: number | undefined,
  outputTokens: number | undefined,
): number | null {
  if (!model) return 0;
  if (inputTokens === undefined && outputTokens === undefined) return null;
  const lower = model.toLowerCase();
  let rates: [number, number] | null = null;
  if (lower.includes("gpt-4o-mini")) rates = [0.15, 0.6];
  else if (lower.includes("gpt-4o")) rates = [2.5, 10];
  else if (lower.includes("gpt-4.1-mini")) rates = [0.4, 1.6];
  else if (lower.includes("gpt-4.1")) rates = [2, 8];
  if (!rates) return null;
  const cost =
    ((inputTokens ?? 0) / 1_000_000) * rates[0] +
    ((outputTokens ?? 0) / 1_000_000) * rates[1];
  return Math.round(cost * 1_000_000) / 1_000_000;
}

function stripImageTasks(plan: AgentPlan, note: string): AgentPlan {
  const imageTasks = plan.tasks.filter(
    (task) => task.action.type === "create-image",
  );
  if (imageTasks.length === 0) return plan;
  return {
    ...plan,
    tasks: plan.tasks.filter((task) => task.action.type !== "create-image"),
    notes: [...(plan.notes ?? []), note].slice(0, 8),
  };
}

function imageInterface(context: AgentContext, brief?: DesignBrief | null) {
  return {
    brief: brief ?? undefined,
    artboard: context.artboard,
  };
}

function modelStages(args: {
  quality: AgentQualityReport;
  hasImage: boolean;
  reviewerUsed: boolean;
  categories: string;
  styleNote?: string;
}): AgentPlanStage[] {
  const { quality, hasImage, reviewerUsed, categories } = args;
  const stages: AgentPlanStage[] = [
    {
      id: "intent",
      label: "Analyse intent",
      status: "done",
      detail: "Model plan checked against the request and approved needs.",
    },
    {
      id: "category",
      label: "Classify category",
      status: "done",
      detail: categories,
    },
    { id: "brief", label: "Build brief", status: "done" },
    {
      id: "direction",
      label: "Creative direction",
      status: "done",
      detail: args.styleNote ?? "Creative direction supplied by the model.",
    },
    { id: "content", label: "Structure content", status: "done" },
    { id: "layout", label: "Plan layout", status: "done" },
    {
      id: "assets",
      label: "Select assets",
      status: hasImage ? "done" : "skipped",
      detail: hasImage
        ? "Reserved a hero illustration slot."
        : "Editable vector shapes and text only.",
    },
    {
      id: "objects",
      label: "Generate editable objects",
      status: "done",
      detail: `${quality.metrics.tasks} validated editable layers.`,
    },
    {
      id: "render",
      label: "Canvas render plan",
      status: "done",
      detail: "Rendered as ordinary editable SVG layers — nothing flattened.",
    },
    {
      id: "quality",
      label: "Validate quality",
      status: quality.valid ? "done" : "warning",
      detail: `Score ${quality.score}/100${quality.corrections.length > 0 ? `, ${quality.corrections.length} automatic correction${quality.corrections.length === 1 ? "" : "s"}` : ", no corrections needed"}.`,
    },
  ];
  if (reviewerUsed) {
    stages.push({
      id: "review",
      label: "AI design review",
      status: "done",
      detail: "Structured reviewer feedback was merged into the quality report.",
    });
  }
  return stages;
}

async function applyReviewer(
  plan: AgentPlan,
  prompt: string,
  telemetry: AgentPlanTelemetry,
): Promise<{ plan: AgentPlan; report: AgentQualityReport | undefined }> {
  if (!plan.quality) return { plan, report: undefined };
  const review = await reviewPlan(plan, prompt);
  telemetry.reviewerCalls += review.calls;
  if (review.inputTokens) {
    telemetry.inputTokens = (telemetry.inputTokens ?? 0) + review.inputTokens;
  }
  if (review.outputTokens) {
    telemetry.outputTokens = (telemetry.outputTokens ?? 0) + review.outputTokens;
  }
  if (review.error) telemetry.errors.push(review.error);
  if (!review.used) return { plan, report: plan.quality };
  const merged = mergeReviewerReport(plan.quality, review);
  const stages = plan.stages
    ? [
        ...plan.stages.filter((item) => item.id !== "review"),
        {
          id: "review" as const,
          label: "AI design review",
          status: "done" as const,
          detail: review.issues.length
            ? `${review.issues.length} reviewer note${review.issues.length === 1 ? "" : "s"} added.`
            : "Reviewer found no additional issues.",
        },
      ]
    : plan.stages;
  return {
    plan: { ...plan, quality: merged, stages },
    report: merged,
  };
}

function responseFromPipeline(args: {
  result: DesignPipelineResult;
  request: PlanRequest;
  provider: AgentProviderInfo;
  requestId: string;
  start: number;
  cached: boolean;
  telemetry: AgentPlanTelemetry;
  primary?: AgentPlan;
}): AgentPlanResponse {
  const { result, request, provider, requestId, start, cached, telemetry } = args;
  const variations = result.variations;
  const primaryPlan = args.primary ?? variations[0].plan;
  const primaryQuality = primaryPlan.quality ?? variations[0].quality;
  const summaries: AgentVariationSummary[] = toVariationSummaries(variations);
  // Ensure the first entry always matches the primary plan.
  if (summaries.length > 0) {
    summaries[0] = {
      ...summaries[0],
      plan: primaryPlan,
      quality: primaryQuality,
    };
  }
  const primaryStages = primaryPlan.stages ?? result.stages;
  const response: AgentPlanResponse = {
    plan: primaryPlan,
    provider,
    ...(summaries.length > 1 ? { variations: summaries } : {}),
    quality: primaryQuality,
    stages: primaryStages,
    telemetry: {
      ...telemetry,
      requestId,
      latencyMs: elapsed(start),
      stageLatencies: result.stageLatencies,
      provider: provider.mode,
      cached,
      variationsRequested: request.variations ?? DEFAULT_AGENT_VARIATIONS,
      variationsReturned: summaries.length,
      estimatedCostUsd: estimateCostUsd(
        provider.model,
        telemetry.inputTokens,
        telemetry.outputTokens,
      ),
    },
  };
  return response;
}

/* -------------------------------------------------------------------------- */
/* Public planning entry                                                      */
/* -------------------------------------------------------------------------- */

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const error = new Error("The request was cancelled.");
  error.name = "AbortError";
  throw error;
}

/** Plans a prompt with the configured model when available, else locally. */
export async function planAgentRequest(
  request: PlanRequest,
  options: { useModel?: boolean; signal?: AbortSignal } = {},
): Promise<AgentPlanResponse> {
  throwIfAborted(options.signal);
  const start = performance.now();
  const requestId = randomUUID();
  const config = readConfig();
  const modelEnabled = options.useModel !== false;
  const variationsRequested = request.variations ?? DEFAULT_AGENT_VARIATIONS;
  const imageDesign = imageInterface(request.context, request.brief);
  const telemetry: AgentPlanTelemetry = {
    requestId,
    latencyMs: 0,
    stageLatencies: {},
    provider: "local",
    cached: false,
    variationsRequested,
    variationsReturned: 0,
    apiCalls: 0,
    imageModelCalls: 0,
    reviewerCalls: 0,
    estimatedCostUsd: null,
    errors: [],
  };
  const isDesignPrompt =
    Boolean(request.brief) || classifyDesignKind(request.prompt) !== null;

  if (modelEnabled && config.apiKey) {
    const modelResult = await requestModelPlan(config, request, options.signal);
    throwIfAborted(options.signal);
    telemetry.apiCalls += modelResult.apiCalls;
    if (modelResult.ok) {
      if (modelResult.inputTokens !== undefined) {
        telemetry.inputTokens = modelResult.inputTokens;
      }
      if (modelResult.outputTokens !== undefined) {
        telemetry.outputTokens = modelResult.outputTokens;
      }

      // Run the local pipeline for intent/system/content and (when requested)
      // extra layout concepts. The model plan remains the primary concept.
      const pipeline = isDesignPrompt
        ? runDesignPipelineCached({
            prompt: request.prompt,
            approvedBrief: request.brief ?? null,
            variations: variationsRequested,
            requestId,
          }).result
        : null;

      const validated = validateModelPlan({
        plan: modelResult.plan,
        context: request.context,
        prompt: request.prompt,
        brief: request.brief ?? null,
      });
      let primary = validated.plan;
      const hasImageBefore = primary.tasks.some(
        (task) => task.action.type === "create-image",
      );
      const imageProviderAvailable =
        getPublicImageProviderInfo().mode === "image";
      primary = await attachPlanImages(primary, imageDesign);
      if (hasImageBefore && imageProviderAvailable) {
        telemetry.imageModelCalls += 1;
      }
      const quality0 = primary.quality ?? validated.quality;
      const categorized = request.brief?.kind ?? classifyDesignKind(request.prompt);
      primary = {
        ...primary,
        stages: modelStages({
          quality: quality0,
          hasImage: primary.tasks.some((task) => task.action.type === "create-image"),
          reviewerUsed: false,
          categories: categorized
            ? `${categorized.replace(/_/g, " ")} design validated at ${request.context.artboard.width} × ${request.context.artboard.height} px (brief-driven).`
            : `Custom edit at ${request.context.artboard.width} × ${request.context.artboard.height} px.`,
        }),
      };
      const reviewed = await applyReviewer(primary, request.prompt, telemetry);
      primary = reviewed.plan;
      const finalQuality = primary.quality ?? quality0;

      if (pipeline) {
        // Keep extra concepts from the local engine with distinct layouts.
        const localVariations = pipeline.variations;
        if (localVariations.length > 1) {
          const extras = localVariations.slice(1).map((variation) => {
            const stripped = stripImageTasks(
              variation.plan,
              "This variation keeps the editable vector backdrop to avoid extra image generation.",
            );
            return {
              ...variation,
              plan: { ...stripped, source: "local" as const, variationName: variation.name },
              quality: stripped.quality ?? variation.quality,
            };
          });
          // Make sure extra archetypes do not duplicate the primary archetype.
          const mergedVariations = [
            {
              ...localVariations[0],
              plan: primary,
              quality: finalQuality,
            },
            ...extras,
          ];
          const resultForResponse: DesignPipelineResult = {
            ...pipeline,
            variations: mergedVariations,
          };
          return responseFromPipeline({
            result: resultForResponse,
            request,
            provider: { mode: "model", model: config.model },
            requestId,
            start,
            cached: false,
            telemetry,
            primary,
          });
        }
        // Single concept requested: still return pipeline metadata for stages.
        return {
          plan: primary,
          provider: { mode: "model", model: config.model },
          quality: finalQuality,
          stages: primary.stages,
          telemetry: {
            ...telemetry,
            requestId,
            latencyMs: elapsed(start),
            stageLatencies: pipeline.stageLatencies,
            provider: "model",
            cached: false,
            variationsRequested,
            variationsReturned: 1,
            estimatedCostUsd: estimateCostUsd(
              config.model,
              telemetry.inputTokens,
              telemetry.outputTokens,
            ),
          },
        };
      }

      return {
        plan: primary,
        provider: { mode: "model", model: config.model },
        quality: finalQuality,
        stages: primary.stages,
        telemetry: {
          ...telemetry,
          requestId,
          latencyMs: elapsed(start),
          provider: "model",
          cached: false,
          variationsRequested,
          variationsReturned: 1,
          estimatedCostUsd: estimateCostUsd(
            config.model,
            telemetry.inputTokens,
            telemetry.outputTokens,
          ),
        },
      };
    }

    // Model failed: fall back to the deterministic local planner/pipeline.
    telemetry.errors.push(modelResult.reason);
    const fallback = await planLocal(request, {
      requestId,
      start,
      telemetry,
      imageDesign,
      fallbackReason: modelResult.reason,
    });
    return fallback;
  }

  return planLocal(request, {
    requestId,
    start,
    telemetry,
    imageDesign,
  });
}

async function planLocal(
  request: PlanRequest,
  options: {
    requestId: string;
    start: number;
    telemetry: AgentPlanTelemetry;
    imageDesign: ReturnType<typeof imageInterface>;
    fallbackReason?: string;
  },
): Promise<AgentPlanResponse> {
  const { requestId, start, telemetry, imageDesign, fallbackReason } = options;
  const variationsRequested = request.variations ?? DEFAULT_AGENT_VARIATIONS;

  const cachedRun = runDesignPipelineCached({
    prompt: request.prompt,
    approvedBrief: request.brief ?? null,
    variations: variationsRequested,
    requestId,
  });

  if (cachedRun.result) {
    const result = cachedRun.result;
    const primaryBase = result.variations[0];
    const hasImageBefore = primaryBase.plan.tasks.some(
      (task) => task.action.type === "create-image",
    );
    const imageAvailable = getPublicImageProviderInfo().mode === "image";
    let primary = await attachPlanImages(primaryBase.plan, imageDesign);
    if (hasImageBefore && imageAvailable) telemetry.imageModelCalls += 1;

    if (fallbackReason) {
      primary = {
        ...primary,
        notes: [
          "The configured model was unavailable, so the built-in planner handled this request.",
          ...(primary.notes ?? []),
        ].slice(0, 8),
      };
    }
    if (primary.quality) {
      const reviewed = await applyReviewer(primary, request.prompt, telemetry);
      primary = reviewed.plan;
    }

    const variations = result.variations.map((variation, index) => {
      if (index === 0) {
        return {
          ...variation,
          plan: primary,
          quality: primary.quality ?? variation.quality,
        };
      }
      const stripped = stripImageTasks(
        variation.plan,
        "This variation keeps the editable vector backdrop to limit image generation.",
      );
      return {
        ...variation,
        plan: stripped,
        quality: stripped.quality ?? variation.quality,
      };
    });
    const response = responseFromPipeline({
      result: { ...result, variations },
      request,
      provider: { mode: "local", model: null },
      requestId,
      start,
      cached: cachedRun.cached,
      telemetry,
      primary,
    });
    if (fallbackReason) {
      response.fallback = true;
      response.fallbackReason = fallbackReason;
    }
    return response;
  }

  // Non-design prompts (edits, page actions, bulk codes, etc.).
  let plan = createLocalPlan(request.prompt, request.context, request.brief);
  if (plan.tasks.some((task) => task.action.type === "create-image")) {
    const hasImageBefore = true;
    plan = await attachPlanImages(plan, imageDesign);
    if (hasImageBefore && getPublicImageProviderInfo().mode === "image") {
      telemetry.imageModelCalls += 1;
    }
  }
  if (fallbackReason) {
    plan = {
      ...plan,
      notes: [
        "The configured model was unavailable, so the built-in planner handled this request.",
        ...(plan.notes ?? []),
      ].slice(0, 8),
    };
  }
  const response: AgentPlanResponse = {
    plan,
    provider: { mode: "local", model: null },
    telemetry: {
      ...telemetry,
      requestId,
      latencyMs: elapsed(start),
      stageLatencies: {},
      provider: "local",
      cached: false,
      variationsRequested,
      variationsReturned: 1,
      estimatedCostUsd: 0,
    },
  };
  if (fallbackReason) {
    response.fallback = true;
    response.fallbackReason = fallbackReason;
  }
  return response;
}

/** Exposed for diagnostics/tests — reports reviewer configuration state. */
export function getPublicReviewerInfo(): { enabled: boolean; model: string | null } {
  const config = readReviewerConfig();
  return config.enabled
    ? { enabled: true, model: config.model }
    : { enabled: false, model: null };
}
