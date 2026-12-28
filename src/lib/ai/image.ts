/**
 * Server-side AI image generation for occasional image layers.
 *
 * Planning models such as DeepSeek only return text plans. When a plan contains
 * a `create-image` action, this module asks an OpenAI-compatible
 * `/images/generations` provider for one small minimalist image, validates the
 * result into a self-contained data URL and attaches it to the action.
 *
 * Before the request, the model/planner's subject prompt is enriched with the
 * approved design needs (design type, style, palette, title and canvas) and an
 * output size is picked from the image slot's aspect ratio, so the generated
 * image stays relevant and proportionate to the design it is dropped into.
 *
 * Environment variables (all optional):
 *   VECTORPILOT_IMAGE_API_KEY (or OPENAI_IMAGE_API_KEY / OPENAI_API_KEY)
 *   VECTORPILOT_IMAGE_BASE_URL (default https://api.openai.com/v1)
 *   VECTORPILOT_IMAGE_MODEL (default gpt-image-2)
 *   VECTORPILOT_IMAGE_SIZE (default auto: square, portrait or landscape from the slot)
 *   VECTORPILOT_IMAGE_QUALITY (default low for gpt-image models)
 */

import type { DesignBrief, DesignStyle } from "./brief";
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
  /** Explicit env size, or null to derive one from the image slot. */
  size: string | null;
  quality: string | null;
};

type ImageResult = { ok: true; dataUrl: string } | { ok: false; reason: string };

/** Extra design context used to make a generated image fit the document. */
export type ImageDesignContext = {
  brief?: DesignBrief | null;
  artboard?: { width: number; height: number; background?: string } | null;
};

const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_MODEL = "gpt-image-2";
const IMAGE_TIMEOUT_MS = 90_000;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE_PROMPT_CHARS = 1200;
const MAX_PROMPT_SUBJECT_CHARS = 500;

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
  const size = firstEnv("VECTORPILOT_IMAGE_SIZE");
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

const STYLE_DIRECTIONS: Record<DesignStyle, string> = {
  minimal: "minimalist composition with generous negative space and restrained details",
  modern: "modern contemporary composition with crisp geometry and balanced layout",
  bold: "bold graphic composition with strong shapes, high contrast and energetic colour",
  elegant: "elegant refined composition with graceful details and sophisticated mood",
  playful: "playful friendly composition with rounded shapes and cheerful energy",
  corporate: "professional corporate composition that feels polished and trustworthy",
  luxury: "luxurious premium composition with rich refined finish and subtle highlights",
  vintage: "vintage inspired composition with nostalgic texture, warm muted tones and classic ornament",
  festival: "festive celebratory composition with vibrant colours, decorative lights, motifs and joyful energy",
  editorial: "editorial art-directed composition with confident framing, dramatic negative space and magazine-quality finish",
};

const KIND_NOUNS: Record<DesignBrief["kind"], string> = {
  poster: "poster",
  flyer: "flyer",
  social: "social post",
  story: "story",
  banner: "banner",
  invitation: "invitation",
  card: "greeting card",
  business: "business card",
  wedding: "wedding invitation",
  birthday: "birthday invitation",
  event: "event poster",
  product: "product advertisement",
  label: "product label",
  packaging: "packaging design",
  menu: "restaurant menu",
  certificate: "certificate",
  announcement: "corporate announcement",
  custom: "graphic design",
};

function cleanPromptText(value: string, maxLength: number): string {
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function wantsPhotographic(prompt: string): boolean {
  return /\b(?:photo(?:graph|graphic)?|realistic|photorealistic|real[- ]life|dslr|camera shot)\b/i.test(
    prompt,
  );
}

/**
 * Rewrites a planner's short subject prompt into a design-aware image prompt.
 * Approved needs (style, kind, palette, title and size) take priority so the
 * generated artwork matches the design instead of drifting to a generic image.
 */
export function buildDesignImagePrompt(
  subjectPrompt: string,
  action: { width?: number; height?: number },
  design?: ImageDesignContext,
): string {
  const brief = design?.brief ?? null;
  const subject = cleanPromptText(
    subjectPrompt || brief?.title || "minimal abstract artwork",
    MAX_PROMPT_SUBJECT_CHARS,
  );
  const photographic = wantsPhotographic(subject);
  const medium = photographic
    ? "high-quality photographic image"
    : "clean minimalist vector-style illustration";
  const lines: string[] = [];

  if (brief) {
    lines.push(
      `Create one ${medium} for a ${brief.style} ${KIND_NOUNS[brief.kind]} design titled "${cleanPromptText(brief.title, 120)}".`,
      `Subject: ${subject}.`,
      `Art direction: ${STYLE_DIRECTIONS[brief.style]}.`,
      `Match the approved palette: use ${brief.accent} as the main accent colour and ${brief.background} for background tones or negative space, with harmonious complementary neutrals.`,
      `The image will sit inside a ${brief.width}x${brief.height}px ${brief.kind} alongside editable text layers, so keep a clear focal subject and uncluttered edges.`,
    );
  } else {
    lines.push(`Create one ${medium}. Subject: ${subject}.`);
    if (design?.artboard) {
      const width = Math.round(design.artboard.width);
      const height = Math.round(design.artboard.height);
      lines.push(
        `It will be placed on a ${width}x${height}px design canvas${
          design.artboard.background
            ? ` with background ${design.artboard.background}`
            : ""
        }; keep the composition focused and easy to blend into the layout.`,
      );
    }
  }

  // The slot aspect ratio is already chosen via the output size; keep the
  // framing guidance qualitative so a wide or tall crop still reads well.
  const slotRatio =
    action.width && action.height && action.width > 0 && action.height > 0
      ? action.width / action.height
      : null;
  if (slotRatio !== null) {
    lines.push(
      slotRatio >= 1.25
        ? "Frame the composition for a wide landscape image slot."
        : slotRatio <= 0.8
          ? "Frame the composition for a tall portrait image slot."
          : "Frame the composition for a square image slot.",
    );
  }

  lines.push(
    photographic
      ? "Keep the composition natural and uncluttered with balanced negative space and a clear focal subject."
      : "Keep the composition flat, clean and modern with balanced negative space and a centered focal subject.",
    "Do not include any text, letters, numbers, logos, watermarks, signatures, UI elements or borders.",
  );

  return lines.join(" ").slice(0, MAX_IMAGE_PROMPT_CHARS);
}

type ImageAspect = "square" | "portrait" | "landscape";

function imageSlotRatio(
  action: { width?: number; height?: number },
  design?: ImageDesignContext,
): number {
  if (
    action.width &&
    action.height &&
    action.width > 0 &&
    action.height > 0
  ) {
    return action.width / action.height;
  }
  if (design?.brief && design.brief.width > 0 && design.brief.height > 0) {
    return design.brief.width / design.brief.height;
  }
  if (
    design?.artboard &&
    design.artboard.width > 0 &&
    design.artboard.height > 0
  ) {
    return design.artboard.width / design.artboard.height;
  }
  return 1;
}

function aspectFromRatio(ratio: number): ImageAspect {
  if (ratio >= 1.25) return "landscape";
  if (ratio <= 0.8) return "portrait";
  return "square";
}

function supportedSizeForModel(
  model: string,
  aspect: ImageAspect,
): string | null {
  if (/dall-e-3/i.test(model)) {
    return aspect === "landscape"
      ? "1792x1024"
      : aspect === "portrait"
        ? "1024x1792"
        : "1024x1024";
  }
  if (/gpt-image/i.test(model)) {
    return aspect === "landscape"
      ? "1536x1024"
      : aspect === "portrait"
        ? "1024x1536"
        : "1024x1024";
  }
  return null;
}

/** Uses an explicit env size, otherwise picks an orientation that fits the slot. */
function resolveImageSize(
  config: ImageProviderConfig,
  action: { width?: number; height?: number },
  design?: ImageDesignContext,
): string | null {
  if (config.size) return config.size;
  const aspect = aspectFromRatio(imageSlotRatio(action, design));
  return supportedSizeForModel(config.model, aspect) ?? "1024x1024";
}

async function generateImage(
  config: ImageProviderConfig,
  prompt: string,
  size: string | null,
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
      ...(size ? { size } : {}),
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
 * the rest of the design still applies cleanly. The effective request prompt
 * and output size are derived from the approved design needs and the image
 * layer's slot so the artwork fits the design.
 */
export async function attachPlanImages(
  plan: AgentPlan,
  design?: ImageDesignContext,
): Promise<AgentPlan> {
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
    const prompt = buildDesignImagePrompt(task.action.prompt, task.action, design);
    const size = resolveImageSize(config, task.action, design);
    const result = await generateImage(config, prompt, size);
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
