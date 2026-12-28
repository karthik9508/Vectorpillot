"use client";

import { useId, useState } from "react";
import type { FormEvent } from "react";
import { AlertTriangle } from "lucide-react";
import {
  DESIGN_BRIEF_LIMITS,
  DESIGN_KIND_OPTIONS,
  DESIGN_STYLE_OPTIONS,
  sanitizeDesignBrief,
  type DesignBrief,
  type DesignKind,
  type DesignStyle,
} from "@/lib/ai/brief";
import {
  DEFAULT_AGENT_VARIATIONS,
  MAX_AGENT_VARIATIONS,
  MAX_PROMPT_LENGTH,
} from "@/lib/ai/types";
import { MAX_PAGE_SIZE, MIN_PAGE_SIZE } from "@/lib/editor/page-presets";
import { ColorSwatches } from "./color-swatches";

export const AI_NEEDS_FORM_ID = "ai-needs-form";

type DesignFormState = {
  kind: DesignKind;
  style: DesignStyle;
  width: string;
  height: string;
  background: string;
  accent: string;
  title: string;
  subtitle: string;
  cta: string;
  details: string;
  contact: string;
  variations: number;
};

export type AiNeedsApproval = {
  prompt: string;
  brief?: DesignBrief;
  variations?: number;
};

type AiNeedsFormProps = {
  prompt: string;
  brief: DesignBrief | null;
  loading: boolean;
  error: string | null;
  selectedCount: number;
  shapeCount: number;
  onEdit: () => void;
  onSubmit: (approval: AiNeedsApproval) => void;
};

const inputClass =
  "h-8 w-full rounded-lg border border-white/10 bg-[#0f1115] px-2.5 text-[11px] text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-[#ff6b57]/50 disabled:cursor-not-allowed disabled:opacity-60";

export function AiNeedsForm({
  prompt,
  brief,
  loading,
  error,
  selectedCount,
  shapeCount,
  onEdit,
  onSubmit,
}: AiNeedsFormProps) {
  const formIdPrefix = useId();
  const [design, setDesign] = useState<DesignFormState | null>(() =>
    brief
      ? {
          kind: brief.kind,
          style: brief.style,
          width: String(brief.width),
          height: String(brief.height),
          background: brief.background,
          accent: brief.accent,
          title: brief.title,
          subtitle: brief.subtitle,
          cta: brief.cta,
          details: brief.details ?? "",
          contact: brief.contact ?? "",
          variations: DEFAULT_AGENT_VARIATIONS,
        }
      : null,
  );
  const [instructions, setInstructions] = useState(prompt);
  const [localError, setLocalError] = useState<string | null>(null);

  const fieldId = (name: string) => `${formIdPrefix}-${name}`;

  const updateDesign = <Key extends keyof DesignFormState>(
    key: Key,
    value: DesignFormState[Key],
  ) => {
    setDesign((current) => (current ? { ...current, [key]: value } : current));
    if (localError) setLocalError(null);
    onEdit();
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading) return;

    if (design) {
      const width = Number(design.width);
      const height = Number(design.height);
      if (
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width < MIN_PAGE_SIZE ||
        height < MIN_PAGE_SIZE ||
        width > MAX_PAGE_SIZE ||
        height > MAX_PAGE_SIZE
      ) {
        setLocalError(
          `Width and height must be between ${MIN_PAGE_SIZE} and ${MAX_PAGE_SIZE} px.`,
        );
        return;
      }
      if (!design.title.trim()) {
        setLocalError("Add a headline so the design has a clear main message.");
        return;
      }
      const sanitized = sanitizeDesignBrief({
        ...design,
        width: Math.round(width),
        height: Math.round(height),
      });
      if (!sanitized) {
        setLocalError(
          "Check the design needs. Colours should be hex values like #0f172a.",
        );
        return;
      }
      setLocalError(null);
      onSubmit({
        prompt,
        brief: sanitized,
        variations: Math.min(
          MAX_AGENT_VARIATIONS,
          Math.max(1, Math.round(design.variations)),
        ),
      });
      return;
    }

    const value = instructions.trim();
    if (!value) {
      setLocalError("Describe what the agent should change.");
      return;
    }
    if (value.length > MAX_PROMPT_LENGTH) {
      setLocalError(`Keep the prompt under ${MAX_PROMPT_LENGTH} characters.`);
      return;
    }
    setLocalError(null);
    onSubmit({ prompt: value });
  };

  const shownError = localError ?? error;

  return (
    <form
      id={AI_NEEDS_FORM_ID}
      onSubmit={submit}
      noValidate
      className="mt-4 space-y-4"
    >
      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-zinc-100">
              {design ? "Confirm design needs" : "Confirm what to do"}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
              {design
                ? "Review what the agent understood. Edit anything that is off, then approve to start generating the design."
                : "Review the request before the agent processes it. You can fine-tune the wording here."}
            </p>
          </div>
          <span className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[9px] font-medium uppercase tracking-wide text-zinc-400">
            Step 2 of 2
          </span>
        </div>

        {design ? (
          <>
            <div className="mt-3 rounded-lg border border-white/5 bg-[#0f1115] p-2.5">
              <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-zinc-600">
                From your request
              </p>
              <p className="mt-1 break-words text-[11px] leading-relaxed text-zinc-300">
                {prompt}
              </p>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor={fieldId("kind")}
                  className="mb-1 block text-[10px] text-zinc-500"
                >
                  Design type
                </label>
                <select
                  id={fieldId("kind")}
                  value={design.kind}
                  disabled={loading}
                  onChange={(event) =>
                    updateDesign("kind", event.target.value as DesignKind)
                  }
                  className={`${inputClass} cursor-pointer`}
                >
                  {DESIGN_KIND_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor={fieldId("style")}
                  className="mb-1 block text-[10px] text-zinc-500"
                >
                  Style
                </label>
                <select
                  id={fieldId("style")}
                  value={design.style}
                  disabled={loading}
                  onChange={(event) =>
                    updateDesign("style", event.target.value as DesignStyle)
                  }
                  className={`${inputClass} cursor-pointer`}
                >
                  {DESIGN_STYLE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor={fieldId("width")}
                  className="mb-1 block text-[10px] text-zinc-500"
                >
                  Width (px)
                </label>
                <input
                  id={fieldId("width")}
                  type="number"
                  min={MIN_PAGE_SIZE}
                  max={MAX_PAGE_SIZE}
                  step={1}
                  inputMode="numeric"
                  value={design.width}
                  disabled={loading}
                  onChange={(event) =>
                    updateDesign("width", event.target.value)
                  }
                  className={inputClass}
                />
              </div>
              <div>
                <label
                  htmlFor={fieldId("height")}
                  className="mb-1 block text-[10px] text-zinc-500"
                >
                  Height (px)
                </label>
                <input
                  id={fieldId("height")}
                  type="number"
                  min={MIN_PAGE_SIZE}
                  max={MAX_PAGE_SIZE}
                  step={1}
                  inputMode="numeric"
                  value={design.height}
                  disabled={loading}
                  onChange={(event) =>
                    updateDesign("height", event.target.value)
                  }
                  className={inputClass}
                />
              </div>
              <div>
                <label
                  htmlFor={fieldId("background")}
                  className="mb-1 block text-[10px] text-zinc-500"
                >
                  Background
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    aria-label="Background colour picker"
                    value={
                      /^#[0-9a-f]{6}$/i.test(design.background)
                        ? design.background
                        : "#000000"
                    }
                    disabled={loading}
                    onChange={(event) =>
                      updateDesign("background", event.target.value)
                    }
                    className="h-8 w-9 shrink-0 cursor-pointer rounded-lg border border-white/10 bg-transparent p-0.5 disabled:cursor-not-allowed disabled:opacity-60"
                  />
                  <input
                    id={fieldId("background")}
                    type="text"
                    value={design.background}
                    disabled={loading}
                    onChange={(event) =>
                      updateDesign("background", event.target.value)
                    }
                    placeholder="#0f172a"
                    className={inputClass}
                  />
                </div>
                <ColorSwatches
                  value={design.background}
                  onChange={(color) => updateDesign("background", color)}
                  disabled={loading}
                  label="Default background colors"
                  size="md"
                  className="mt-1.5"
                />
              </div>
              <div>
                <label
                  htmlFor={fieldId("accent")}
                  className="mb-1 block text-[10px] text-zinc-500"
                >
                  Accent
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    aria-label="Accent colour picker"
                    value={
                      /^#[0-9a-f]{6}$/i.test(design.accent)
                        ? design.accent
                        : "#000000"
                    }
                    disabled={loading}
                    onChange={(event) =>
                      updateDesign("accent", event.target.value)
                    }
                    className="h-8 w-9 shrink-0 cursor-pointer rounded-lg border border-white/10 bg-transparent p-0.5 disabled:cursor-not-allowed disabled:opacity-60"
                  />
                  <input
                    id={fieldId("accent")}
                    type="text"
                    value={design.accent}
                    disabled={loading}
                    onChange={(event) =>
                      updateDesign("accent", event.target.value)
                    }
                    placeholder="#ff6b57"
                    className={inputClass}
                  />
                </div>
                <ColorSwatches
                  value={design.accent}
                  onChange={(color) => updateDesign("accent", color)}
                  disabled={loading}
                  label="Default accent colors"
                  size="md"
                  className="mt-1.5"
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor={fieldId("title")}
                  className="mb-1 block text-[10px] text-zinc-500"
                >
                  Headline
                </label>
                <input
                  id={fieldId("title")}
                  type="text"
                  value={design.title}
                  maxLength={DESIGN_BRIEF_LIMITS.title}
                  disabled={loading}
                  onChange={(event) => updateDesign("title", event.target.value)}
                  placeholder="Main title or headline"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor={fieldId("subtitle")}
                  className="mb-1 block text-[10px] text-zinc-500"
                >
                  Subtitle
                </label>
                <input
                  id={fieldId("subtitle")}
                  type="text"
                  value={design.subtitle}
                  maxLength={DESIGN_BRIEF_LIMITS.subtitle}
                  disabled={loading}
                  onChange={(event) =>
                    updateDesign("subtitle", event.target.value)
                  }
                  placeholder="Optional supporting line"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor={fieldId("cta")}
                  className="mb-1 block text-[10px] text-zinc-500"
                >
                  Button label
                </label>
                <input
                  id={fieldId("cta")}
                  type="text"
                  value={design.cta}
                  maxLength={DESIGN_BRIEF_LIMITS.cta}
                  disabled={loading}
                  onChange={(event) => updateDesign("cta", event.target.value)}
                  placeholder="Optional call to action, e.g. Get tickets"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor={fieldId("details")}
                  className="mb-1 block text-[10px] text-zinc-500"
                >
                  Facts &amp; details{" "}
                  <span className="text-zinc-600">
                    (dates, prices, menu items, venue — one per line)
                  </span>
                </label>
                <textarea
                  id={fieldId("details")}
                  value={design.details}
                  maxLength={DESIGN_BRIEF_LIMITS.details}
                  rows={2}
                  disabled={loading}
                  onChange={(event) =>
                    updateDesign("details", event.target.value)
                  }
                  placeholder={"Optional: only facts you supply are used; gaps become editable placeholders."}
                  className="w-full resize-y rounded-lg border border-white/10 bg-[#0f1115] px-2.5 py-1.5 text-[11px] leading-relaxed text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-[#ff6b57]/50 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor={fieldId("contact")}
                  className="mb-1 block text-[10px] text-zinc-500"
                >
                  Contact line
                </label>
                <input
                  id={fieldId("contact")}
                  type="text"
                  value={design.contact}
                  maxLength={DESIGN_BRIEF_LIMITS.contact}
                  disabled={loading}
                  onChange={(event) =>
                    updateDesign("contact", event.target.value)
                  }
                  placeholder="Optional: email · phone · website (leave empty for a placeholder)"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <span className="mb-1 block text-[10px] text-zinc-500">
                  Design concepts
                </span>
                <div className="flex gap-1.5" role="group" aria-label="Design concepts">
                  {Array.from({ length: MAX_AGENT_VARIATIONS }, (_, index) => index + 1).map(
                    (count) => (
                      <button
                        key={count}
                        type="button"
                        disabled={loading}
                        aria-pressed={design.variations === count}
                        onClick={() => updateDesign("variations", count)}
                        className={`h-8 flex-1 rounded-lg border px-2 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                          design.variations === count
                            ? "border-[#ff6b57]/50 bg-[#ff6b57]/10 text-[#ff9a8c]"
                            : "border-white/10 bg-white/[0.03] text-zinc-400 hover:bg-white/[0.07] hover:text-white"
                        }`}
                      >
                        {count} {count === 1 ? "concept" : "concepts"}
                      </button>
                    ),
                  )}
                </div>
                <p className="mt-1 text-[10px] leading-relaxed text-zinc-600">
                  Multiple concepts use distinct layouts (never colour-only swaps) and
                  are generated with one model call.
                </p>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="mt-3">
              <label
                htmlFor={fieldId("instructions")}
                className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500"
              >
                Instructions
              </label>
              <textarea
                id={fieldId("instructions")}
                value={instructions}
                maxLength={MAX_PROMPT_LENGTH}
                rows={4}
                disabled={loading}
                onChange={(event) => {
                  setInstructions(event.target.value);
                  if (localError) setLocalError(null);
                  onEdit();
                }}
                placeholder="Describe the layers to add or change"
                className="w-full resize-y rounded-lg border border-white/10 bg-[#0f1115] px-2.5 py-2 text-[11px] leading-relaxed text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-[#ff6b57]/50 disabled:cursor-not-allowed disabled:opacity-60"
              />
              <p className="mt-1 text-[10px] text-zinc-600">
                {instructions.length}/{MAX_PROMPT_LENGTH} · Current page{" "}
                {shapeCount} {shapeCount === 1 ? "layer" : "layers"}
                {selectedCount > 0
                  ? ` · ${selectedCount} selected`
                  : " · no selection"}
              </p>
            </div>
          </>
        )}
      </div>

      {shownError && (
        <div className="flex items-start gap-2 rounded-xl border border-red-400/20 bg-red-400/10 p-3 text-[11px] leading-relaxed text-red-200">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} />
          <span>{shownError}</span>
        </div>
      )}
    </form>
  );
}
