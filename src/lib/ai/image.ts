/**
 * Server-side AI image generation for occasional image layers.
 *
 * Planning models such as DeepSeek only return text plans. When a plan contains
 * a `create-image` action, this module asks an OpenAI-compatible
 * `/images/generations` provider for one small minimalist image, validates the
 * result into a self-contained data URL and attaches it to the action.
 *
 * Environment variables (all optional):
 *   VECTORPILOT_IMAGE_API_KEY (or OPENAI_IMAGE_API_KEY / OPENAI_API_KEY)
 *   VECTORPILOT_IMAGE_BASE_URL (default https://api.openai.com/v1)
 *   VECTORPILOT_IMAGE_MODEL (default gpt-image-1)
 *   VECTORPILOT_IMAGE_SIZE (default 1024x1024)
 *   VECTORPILOT_IMAGE_QUALITY (default low for gpt-image models)
 */

import type {
  AgentAction,
  AgentImageProviderInfo,
  AgentPlan,
  AgentTask,
} from "./types";

type ImageProviderConfig = {
  apiKey: string | null;
  baseUrl: string;
  model: string;
  size: string;
  quality: string | null;
};

type ImageResult = { ok: true; dataUrl: string } | { ok: false; reason: string };

const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_MODEL = "gpt-image-1";
const DEFAULT_SIZE = "1024x1024";
const IMAGE_TIMEOUT_MS = 90_000;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** One image per plan keeps image usage occasional and focused. */
export const MAX_IMAGES_PER_PLAN = 1;

function firstEnv(...names: string[]): string | null {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return null;
}

function readImageConfig(): ImageProviderConfig {
  const apiKey = firstEnv(
    "VECTORPILOT_IMAGE_API_KEY",
    "OPENAI_IMAGE_API_KEY",
    "OPENAI_API_KEY",
  );
  const baseUrl = (
    firstEnv(
      "VECTORPILOT_IMAGE_BASE_URL",
      "OPENAI_IMAGE_BASE_URL",
      "OPENAI_BASE_URL",
    ) ?? DEFAULT_BASE_URL
  ).replace(/\/+$/, "");
  const model =
    firstEnv("VECTORPILOT_IMAGE_MODEL", "OPENAI_IMAGE_MODEL") ?? DEFAULT_MODEL;
  const size = firstEnv("VECTORPILOT_IMAGE_SIZE") ?? DEFAULT_SIZE;
  const quality =
    firstEnv("VECTORPILOT_IMAGE_QUALITY") ??
    (/gpt-image/i.test(model) ? "low" : null);
  return { apiKey, baseUrl, model, size, quality };
}

export function getPublicImageProviderInfo(): AgentImageProviderInfo {
  const config = readImageConfig();
  return config.apiKey
    ? { mode: "image", model: config.model }
    : { mode: "none", model: null };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function imagesEndpoint(baseUrl: string): string {
  const normalized = baseUrl.replace(/\/+$/, "");
  return /\/images\/generations$/i.test(normalized)
    ? normalized
    : `${normalized}/images/generations`;
}

function imageFailureReason(status: number): string {
  if (status === 401 || status === 403) {
    return "The image provider rejected the API key. Check VECTORPILOT_IMAGE_API_KEY.";
  }
  if (status === 404) {
    return "The image model or endpoint was not found. Check VECTORPILOT_IMAGE_MODEL and VECTORPILOT_IMAGE_BASE_URL.";
  }
  if (status === 429) {
    return "The image provider rate-limited the request or the quota is used up. Try again later.";
  }
  if (status === 400 || status === 422) {
    return "The image provider rejected the image prompt. Try a simpler description.";
  }
  if (status >= 500) {
    return "The image provider is temporarily unavailable. Try again shortly.";
  }
  return `The image provider rejected the request (HTTP ${status}).`;
}

function sniffImageMime(bytes: Buffer): string | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 6 &&
    bytes.subarray(0, 4).toString("ascii") === "GIF8"
  ) {
    return bytes.subarray(4, 6).toString("ascii") === "7a" ||
      bytes.subarray(4, 6).toString("ascii") === "9a"
      ? "image/gif"
      : null;
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

function bytesToDataUrl(bytes: Buffer): ImageResult {
  if (bytes.length === 0) {
    return { ok: false, reason: "The image provider returned an empty image." };
  }
  if (bytes.length > MAX_IMAGE_BYTES) {
    return {
      ok: false,
      reason: "The generated image is too large to store safely.",
    };
  }
  const mime = sniffImageMime(bytes);
  if (!mime) {
    return {
      ok: false,
      reason: "The image provider returned an unsupported image format.",
    };
  }
  return {
    ok: true,
    dataUrl: `data:${mime};base64,${bytes.toString("base64")}`,
  };
}

function normalizeBase64Image(value: string): ImageResult {
  const cleaned = value.replace(/\s+/g, "");
  if (!cleaned || !/^[a-z0-9+/]+={0,2}$/i.test(cleaned)) {
    return {
      ok: false,
      reason: "The image provider returned invalid image data.",
    };
  }
  let bytes: Buffer;
  try {
    bytes = Buffer.from(cleaned, "base64");
  } catch {
    return {
      ok: false,
      reason: "The image provider returned invalid image data.",
    };
  }
  return bytesToDataUrl(bytes);
}

async function downloadImage(
  url: string,
  signal: AbortSignal,
): Promise<ImageResult> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, reason: "The image provider returned an invalid image URL." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, reason: "The image provider returned an invalid image URL." };
  }

  try {
    const response = await fetch(parsed.toString(), { signal });
    if (!response.ok) {
      return {
        ok: false,
        reason: `Could not download the generated image (HTTP ${response.status}).`,
      };
    }
    const declaredLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_BYTES) {
      return {
        ok: false,
        reason: "The generated image is too large to store safely.",
      };
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    return bytesToDataUrl(buffer);
  } catch {
    return {
      ok: false,
      reason: "Could not download the generated image from the provider.",
    };
  }
}

async function generateImage(
  config: ImageProviderConfig,
  prompt: string,
): Promise<ImageResult> {
  if (!config.apiKey) {
    return { ok: false, reason: "No image provider API key is configured." };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), IMAGE_TIMEOUT_MS);
  const endpoint = imagesEndpoint(config.baseUrl);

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
    let response = await send({
      model: config.model,
      prompt,
      n: 1,
      size: config.size,
      ...(config.quality ? { quality: config.quality } : {}),
    });

    if (!response.ok && (response.status === 400 || response.status === 422)) {
      const firstError = await response.text().catch(() => "");
      console.error(
        `Image provider returned HTTP ${response.status}; retrying with minimal payload`,
        firstError.slice(0, 300),
      );
      response = await send({ model: config.model, prompt, n: 1 });
    }

    if (!response.ok) {
      const errorBody = await response.text().catch(() => "");
      console.error(
        `Image provider returned HTTP ${response.status}`,
        errorBody.slice(0, 300),
      );
      return { ok: false, reason: imageFailureReason(response.status) };
    }

    const payload = asRecord(await response.json());
    const entries = Array.isArray(payload?.data) ? payload.data : [];
    const first = asRecord(entries[0]);
    if (!first) {
      return {
        ok: false,
        reason: "The image provider returned no image data.",
      };
    }
    if (typeof first.b64_json === "string") {
      return normalizeBase64Image(first.b64_json);
    }
    if (typeof first.url === "string") {
      return downloadImage(first.url, controller.signal);
    }
    return { ok: false, reason: "The image provider returned no image data." };
  } catch (error) {
    if (controller.signal.aborted) {
      return {
        ok: false,
        reason: "The image provider took too long to respond. Try again.",
      };
    }
    console.error(
      "Image provider request failed",
      error instanceof Error ? error.message : error,
    );
    return {
      ok: false,
      reason: "Could not reach the image provider. Check the network and base URL.",
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Generates and attaches data URLs for a plan's image tasks. Only one image is
 * generated per plan; extra or failed image tasks are skipped with a note so
 * the rest of the design still applies cleanly.
 */
export async function attachPlanImages(plan: AgentPlan): Promise<AgentPlan> {
  const imageTasks = plan.tasks.filter(
    (
      task,
    ): task is AgentTask & {
      action: Extract<AgentAction, { type: "create-image" }>;
    } => task.action.type === "create-image",
  );
  if (imageTasks.length === 0) return plan;

  const notes = [...(plan.notes ?? [])];
  const config = readImageConfig();

  if (!config.apiKey) {
    notes.push(
      "Skipped the AI image task because VECTORPILOT_IMAGE_API_KEY is not configured.",
    );
    return {
      ...plan,
      tasks: plan.tasks.filter((task) => task.action.type !== "create-image"),
      notes: notes.slice(0, 6),
    };
  }

  let tasks = [...plan.tasks];
  const selected = imageTasks.slice(0, MAX_IMAGES_PER_PLAN);
  if (imageTasks.length > selected.length) {
    const skipped = new Set(
      imageTasks.slice(MAX_IMAGES_PER_PLAN).map((task) => task.id),
    );
    tasks = tasks.filter((task) => !skipped.has(task.id));
    notes.push("Kept one AI image per plan to keep image usage minimal.");
  }

  for (const task of selected) {
    const result = await generateImage(config, task.action.prompt);
    if (result.ok) {
      const action: AgentAction = { ...task.action, src: result.dataUrl };
      tasks = tasks.map((item) =>
        item.id === task.id ? { ...item, action } : item,
      );
    } else {
      tasks = tasks.filter((item) => item.id !== task.id);
      notes.push(`Image task skipped: ${result.reason}`);
    }
  }

  return {
    ...plan,
    tasks,
    notes: notes.slice(0, 6),
  };
}
