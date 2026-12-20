/**
 * Server-side planning for the AI design agent.
 *
 * The built-in deterministic planner always works offline. When an
 * OpenAI-compatible API key is configured through the environment, the route
 * asks that model for the same constrained JSON plan, validates every action
 * with the shared sanitizer, and falls back to the local planner on failure.
 *
 * Environment variables (all optional):
 *   VECTORPILOT_AI_API_KEY (or OPENAI_API_KEY)
 *   VECTORPILOT_AI_BASE_URL (default https://api.openai.com/v1)
 *   VECTORPILOT_AI_MODEL (default gpt-4o-mini)
 */

import { openAiPrompt } from "./provider-prompt";
import {
  sanitizeAgentPlan,
} from "./actions";
import { sanitizeDesignBrief } from "./brief";
import { sanitizeAgentContext } from "./context";
import { attachPlanImages } from "./image";
import { createLocalPlan } from "./planner";
import { MAX_PROMPT_LENGTH } from "./types";
import type { DesignBrief } from "./brief";
import type {
  AgentContext,
  AgentPlan,
  AgentPlanResponse,
  AgentProviderInfo,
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
  return {
    ok: true,
    value: {
      prompt,
      context: sanitizeAgentContext(record.context),
      ...(brief ? { brief } : {}),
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
  | { ok: true; plan: AgentPlan }
  | { ok: false; reason: string };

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
): Promise<ModelPlanResult> {
  if (!config.apiKey) {
    return { ok: false, reason: "No AI provider API key is configured." };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS);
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

  const send = (body: Record<string, unknown>) =>
    fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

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
      return { ok: false, reason: providerFailureReason(response.status) };
    }

    const payload = asRecord(await response.json());
    const choices = Array.isArray(payload?.choices) ? payload.choices : [];
    const firstChoice = asRecord(choices[0]);
    const message = asRecord(firstChoice?.message);
    const content =
      typeof message?.content === "string" ? message.content : null;
    if (!content) {
      return {
        ok: false,
        reason: "The AI model returned an empty response. Try again.",
      };
    }

    const plan = sanitizeAgentPlan(extractJson(content), "model");
    if (plan.tasks.length === 0) {
      return {
        ok: false,
        reason: "The AI model did not return a usable design plan. Try rephrasing the prompt.",
      };
    }
    return { ok: true, plan };
  } catch (error) {
    if (controller.signal.aborted) {
      return {
        ok: false,
        reason: "The AI model took too long to respond. Try again.",
      };
    }
    console.error(
      "AI provider request failed",
      error instanceof Error ? error.message : error,
    );
    return {
      ok: false,
      reason: "Could not reach the AI provider. Check the network and base URL.",
    };
  } finally {
    clearTimeout(timeout);
  }
}

/** Plans a prompt with the configured model when available, else locally. */
export async function planAgentRequest(
  request: PlanRequest,
  options: { useModel?: boolean } = {},
): Promise<AgentPlanResponse> {
  const config = readConfig();
  const modelEnabled = options.useModel !== false;
  const imageDesign = {
    brief: request.brief,
    artboard: request.context.artboard,
  };

  if (modelEnabled && config.apiKey) {
    const modelResult = await requestModelPlan(config, request);
    if (modelResult.ok) {
      return {
        plan: await attachPlanImages(modelResult.plan, imageDesign),
        provider: { mode: "model", model: config.model },
      };
    }

    const localPlan = createLocalPlan(
      request.prompt,
      request.context,
      request.brief,
    );
    return {
      plan: await attachPlanImages(
        {
          ...localPlan,
          notes: [
            "The configured model was unavailable, so the built-in planner handled this request.",
            ...(localPlan.notes ?? []),
          ].slice(0, 6),
        },
        imageDesign,
      ),
      provider: { mode: "local", model: null },
      fallback: true,
      fallbackReason: modelResult.reason,
    };
  }

  return {
    plan: await attachPlanImages(
      createLocalPlan(request.prompt, request.context, request.brief),
      imageDesign,
    ),
    provider: { mode: "local", model: null },
  };
}
