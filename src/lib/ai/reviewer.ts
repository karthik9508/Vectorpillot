/**
 * Optional, env-gated AI design reviewer.
 *
 * The deterministic validator in `quality.ts` always runs first. When a review
 * key/model is configured this module asks an OpenAI-compatible model to
 * critique the validated plan and return structured, actionable issues. The
 * reviewer is advisory only: it never mutates actions or executes code, and
 * its findings are merged into the quality report as `reviewer` issues.
 *
 * Environment variables (all optional, server-only):
 *   VECTORPILOT_REVIEW_API_KEY (falls back to VECTORPILOT_AI_API_KEY when
 *     VECTORPILOT_REVIEW_ENABLED=1)
 *   VECTORPILOT_REVIEW_BASE_URL (default: VECTORPILOT_AI_BASE_URL / OpenAI)
 *   VECTORPILOT_REVIEW_MODEL (default: VECTORPILOT_AI_MODEL / gpt-4o-mini)
 *   VECTORPILOT_REVIEW_MAX_ATTEMPTS (1-3, default 1)
 */

import type { AgentPlan, AgentQualityIssue, AgentQualityReport } from "./types";

const REVIEW_TIMEOUT_MS = 30_000;

export type ReviewerConfig = {
  apiKey: string | null;
  baseUrl: string;
  model: string;
  maxAttempts: number;
  enabled: boolean;
};

export type ReviewerResult = {
  used: boolean;
  calls: number;
  issues: AgentQualityIssue[];
  summary?: string;
  error?: string;
  inputTokens?: number;
  outputTokens?: number;
};

function firstEnv(...names: string[]): string | null {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return null;
}

function clampAttempts(raw: string | null): number {
  const value = raw ? Number.parseInt(raw, 10) : 1;
  if (!Number.isFinite(value)) return 1;
  return Math.min(3, Math.max(1, value));
}

export function readReviewerConfig(): ReviewerConfig {
  const explicit = firstEnv("VECTORPILOT_REVIEW_API_KEY");
  const enabledFlag = firstEnv("VECTORPILOT_REVIEW_ENABLED");
  const aiKey = firstEnv("VECTORPILOT_AI_API_KEY", "OPENAI_API_KEY");
  const enabled =
    Boolean(explicit) ||
    (enabledFlag !== null && !/^(?:0|false|off|no)$/i.test(enabledFlag));
  const apiKey = explicit ?? (enabled ? aiKey : null);
  const baseUrl = (
    firstEnv("VECTORPILOT_REVIEW_BASE_URL", "VECTORPILOT_AI_BASE_URL", "OPENAI_BASE_URL") ??
    "https://api.openai.com/v1"
  ).replace(/\/+$/, "");
  const model =
    firstEnv("VECTORPILOT_REVIEW_MODEL", "VECTORPILOT_AI_MODEL", "OPENAI_MODEL") ??
    "gpt-4o-mini";
  return {
    apiKey,
    baseUrl,
    model,
    maxAttempts: clampAttempts(firstEnv("VECTORPILOT_REVIEW_MAX_ATTEMPTS")),
    enabled: enabled && Boolean(apiKey),
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function endpoint(baseUrl: string): string {
  const normalized = baseUrl.replace(/\/+$/, "");
  return /\/chat\/completions$/i.test(normalized)
    ? normalized
    : `${normalized}/chat/completions`;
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

function planSummary(plan: AgentPlan) {
  return {
    summary: plan.summary,
    notes: plan.notes ?? [],
    quality: plan.quality
      ? {
          score: plan.quality.score,
          metrics: plan.quality.metrics,
          issues: plan.quality.issues.map((issue) => ({
            code: issue.code,
            severity: issue.severity,
            message: issue.message,
          })),
        }
      : null,
    layers: plan.tasks.map((task) => {
      const action = task.action;
      const base = { title: task.title, type: action.type };
      if (action.type === "create-text") {
        return {
          ...base,
          text: action.text.slice(0, 160),
          x: action.x ?? null,
          y: action.y ?? null,
          width: action.width ?? null,
          fontSize: action.fontSize ?? null,
          align: action.align ?? null,
          fill: action.fill ?? null,
          fontFamily: action.fontFamily ?? null,
        };
      }
      if (
        action.type === "create-rect" ||
        action.type === "create-ellipse" ||
        action.type === "create-polygon" ||
        action.type === "create-star" ||
        action.type === "create-image"
      ) {
        return {
          ...base,
          name: action.name ?? null,
          x: action.x ?? null,
          y: action.y ?? null,
          width: action.width ?? null,
          height: action.height ?? null,
        };
      }
      if (action.type === "create-qr") {
        return {
          ...base,
          name: action.name ?? null,
          x: action.x ?? null,
          y: action.y ?? null,
          size: action.size ?? null,
        };
      }
      if (action.type === "create-barcode") {
        return {
          ...base,
          name: action.name ?? null,
          x: action.x ?? null,
          y: action.y ?? null,
          width: action.width ?? null,
          height: action.height ?? null,
        };
      }
      return base;
    }),
  };
}

function sanitizeIssues(raw: unknown): AgentQualityIssue[] {
  const record = asRecord(raw);
  const list = Array.isArray(record?.issues) ? record.issues : [];
  const issues: AgentQualityIssue[] = [];
  for (const item of list.slice(0, 8)) {
    const entry = asRecord(item);
    if (!entry) continue;
    const message =
      typeof entry.message === "string" ? entry.message.trim().slice(0, 300) : "";
    if (!message) continue;
    const rawSeverity =
      typeof entry.severity === "string" ? entry.severity.toLowerCase() : "warning";
    const severity =
      rawSeverity === "error"
        ? "error"
        : rawSeverity === "info"
          ? "info"
          : "warning";
    const code =
      typeof entry.code === "string" && entry.code.trim()
        ? entry.code.trim().slice(0, 48)
        : "reviewer";
    const suggestion =
      typeof entry.suggestion === "string" && entry.suggestion.trim()
        ? entry.suggestion.trim().slice(0, 300)
        : undefined;
    issues.push({
      code,
      severity,
      message,
      ...(suggestion ? { suggestion } : {}),
      source: "reviewer",
    });
  }
  return issues;
}

const REVIEW_SYSTEM_PROMPT = [
  "You are a senior graphic design reviewer for VectorPilot.",
  "Review the supplied editable design plan and deterministic quality metrics.",
  "Reply with ONE JSON object only:",
  '{"summary": string, "issues": [{"code": string, "severity": "error"|"warning"|"info", "message": string, "suggestion"?: string}]}',
  "Focus on real visual problems: hierarchy, crowding, unintended overlap, unreadable contrast, clipped or tiny text, missing user-supplied facts, awkward spacing, weak alignment or incomplete composition.",
  "Do not ask for a different tool, never invent facts (prices, dates, addresses, phone numbers) and do not suggest rasterizing or flattening the design.",
  "Return at most 6 concise, actionable issues. If the design is sound, return an empty issues array.",
].join("\n");

async function requestReview(
  config: ReviewerConfig,
  plan: AgentPlan,
  prompt: string,
): Promise<{
  issues: AgentQualityIssue[];
  summary?: string;
  inputTokens?: number;
  outputTokens?: number;
  error?: string;
}> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REVIEW_TIMEOUT_MS);
  try {
    const response = await fetch(endpoint(config.baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: REVIEW_SYSTEM_PROMPT },
          {
            role: "user",
            content: JSON.stringify({
              prompt,
              design: planSummary(plan),
            }),
          },
        ],
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      return {
        issues: [],
        error: `Reviewer returned HTTP ${response.status}.`,
      };
    }
    const payload = asRecord(await response.json());
    const usage = asRecord(payload?.usage);
    const choices = Array.isArray(payload?.choices) ? payload.choices : [];
    const message = asRecord(asRecord(choices[0])?.message);
    const content = typeof message?.content === "string" ? message.content : "";
    const parsed = asRecord(extractJson(content));
    const issues = sanitizeIssues(parsed);
    const summary =
      typeof parsed?.summary === "string"
        ? parsed.summary.trim().slice(0, 400)
        : undefined;
    return {
      issues,
      ...(summary ? { summary } : {}),
      inputTokens:
        typeof usage?.prompt_tokens === "number"
          ? usage.prompt_tokens
          : undefined,
      outputTokens:
        typeof usage?.completion_tokens === "number"
          ? usage.completion_tokens
          : undefined,
    };
  } catch (error) {
    return {
      issues: [],
      error:
        error instanceof Error && error.name === "AbortError"
          ? "Reviewer timed out."
          : "Could not reach the reviewer.",
    };
  } finally {
    clearTimeout(timeout);
  }
}

/** Reviews one validated plan. Returns merged issues without mutating actions. */
export async function reviewPlan(
  plan: AgentPlan,
  prompt: string,
  configOverride?: ReviewerConfig,
): Promise<ReviewerResult> {
  const config = configOverride ?? readReviewerConfig();
  if (!config.enabled || !config.apiKey) {
    return { used: false, calls: 0, issues: [] };
  }

  let calls = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  const collected: AgentQualityIssue[] = [];
  let summary: string | undefined;
  let error: string | undefined;

  // `maxAttempts` bounds how many reviewer passes run for a request. We stop
  // early when a pass finds no new issues.
  for (let attempt = 0; attempt < config.maxAttempts; attempt += 1) {
    calls += 1;
    const result = await requestReview(config, plan, prompt);
    if (result.inputTokens) inputTokens += result.inputTokens;
    if (result.outputTokens) outputTokens += result.outputTokens;
    if (result.error) {
      error = result.error;
      break;
    }
    if (result.summary) summary = result.summary;
    let added = 0;
    for (const issue of result.issues) {
      if (
        !collected.some(
          (existing) =>
            existing.code === issue.code && existing.message === issue.message,
        )
      ) {
        collected.push(issue);
        added += 1;
      }
    }
    if (added === 0) break;
  }

  return {
    used: calls > 0,
    calls,
    issues: collected.slice(0, 8),
    ...(summary ? { summary } : {}),
    ...(error ? { error } : {}),
    ...(inputTokens > 0 ? { inputTokens } : {}),
    ...(outputTokens > 0 ? { outputTokens } : {}),
  };
}

/** Merges reviewer findings into a deterministic quality report. */
export function mergeReviewerReport(
  report: AgentQualityReport,
  review: ReviewerResult,
): AgentQualityReport {
  if (!review.used || review.issues.length === 0) {
    return review.used
      ? { ...report, reviewerUsed: true, attempts: review.calls }
      : report;
  }
  const existing = new Set(
    report.issues.map((issue) => `${issue.code}|${issue.message}`),
  );
  const added = review.issues.filter(
    (issue) => !existing.has(`${issue.code}|${issue.message}`),
  );
  const issues = [...report.issues, ...added];
  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warnings = issues.filter((issue) => issue.severity === "warning").length;
  const score = Math.max(
    0,
    Math.min(100, Math.round(100 - errors * 20 - warnings * 4)),
  );
  return {
    ...report,
    score,
    valid: errors === 0,
    issues,
    metrics: {
      ...report.metrics,
      errors,
      warnings,
    },
    reviewerUsed: true,
    attempts: review.calls,
  };
}
