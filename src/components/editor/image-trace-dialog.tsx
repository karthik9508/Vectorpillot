"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ImageIcon,
  Loader2,
  PenTool,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { createPathShape } from "@/lib/editor/factories";
import {
  TRACE_PRESETS,
  traceImagePreview,
  traceImageShape,
  traceWorkingSize,
  type TraceDetail,
  type TraceMode,
  type TraceOptions,
  type TracePreviewResult,
  type TracePreset,
  type TraceSmoothing,
} from "@/lib/editor/trace";
import type { ImageShape } from "@/lib/editor/types";
import { useEditorStore } from "@/lib/editor/store";
import { useToastStore } from "@/lib/ui/toast";

type ImageTraceDialogProps = {
  shape: ImageShape;
  onClose: () => void;
  onTraced: (summary: string) => void;
};

const TRACE_COLOR_OPTIONS = [2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24];
const TRACE_DETAIL_OPTIONS: ReadonlyArray<{
  value: TraceDetail;
  label: string;
  hint: string;
}> = [
  { value: "low", label: "Low", hint: "fast, simple shapes" },
  { value: "medium", label: "Medium", hint: "balanced detail" },
  { value: "high", label: "High", hint: "crisp detail" },
  { value: "ultra", label: "Ultra", hint: "maximum detail" },
];
const TRACE_SMOOTHING_OPTIONS: ReadonlyArray<{
  value: TraceSmoothing;
  label: string;
}> = [
  { value: "sharp", label: "Sharp — keep corners" },
  { value: "balanced", label: "Balanced" },
  { value: "smooth", label: "Smooth — rounder curves" },
];
const TRACE_TOLERANCE_OPTIONS = [
  { value: 25, label: "Tight — only near-identical colours" },
  { value: 50, label: "Standard" },
  { value: 75, label: "Broad — also remove soft shadows" },
];

const SELECT_CLASS =
  "w-full cursor-pointer rounded-lg border border-white/10 bg-[#0e1014] px-2 py-1.5 text-[11px] font-medium text-zinc-200 outline-none transition-colors hover:border-white/20 focus:border-[#ff6b57]/60 disabled:cursor-wait disabled:opacity-60";

const CHECKER_STYLE = {
  backgroundColor: "#0e1014",
  backgroundImage:
    "linear-gradient(45deg, rgba(255,255,255,0.06) 25%, transparent 25%), linear-gradient(-45deg, rgba(255,255,255,0.06) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.06) 75%), linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.06) 75%)",
  backgroundSize: "16px 16px",
  backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0",
};

type TraceSetupState = {
  mode: TraceMode;
  colors: number;
  detail: TraceDetail;
  smoothing: TraceSmoothing;
  removeBackground: boolean;
  backgroundTolerance: number;
  hideOriginal: boolean;
};

const DEFAULT_SETUP: TraceSetupState = {
  mode: "color",
  colors: 8,
  detail: "high",
  smoothing: "balanced",
  removeBackground: false,
  backgroundTolerance: 50,
  hideOriginal: true,
};

function presetMatches(
  setup: TraceSetupState,
  preset: TracePreset,
): boolean {
  return (
    setup.mode === preset.options.mode &&
    setup.colors === preset.options.colors &&
    setup.detail === preset.options.detail &&
    setup.smoothing === preset.options.smoothing &&
    setup.removeBackground === preset.options.removeBackground &&
    setup.backgroundTolerance === preset.options.backgroundTolerance
  );
}

export function ImageTraceDialog({
  shape,
  onClose,
  onTraced,
}: ImageTraceDialogProps) {
  const [setup, setSetup] = useState<TraceSetupState>(DEFAULT_SETUP);
  const [showOriginal, setShowOriginal] = useState(false);
  const [preview, setPreview] = useState<TracePreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(true);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  const { mode, colors, detail, smoothing, removeBackground, backgroundTolerance, hideOriginal } =
    setup;

  const options = useMemo<TraceOptions>(
    () => ({
      mode,
      colors,
      detail,
      smoothing,
      removeBackground: mode === "color" && removeBackground,
      backgroundTolerance,
    }),
    [mode, colors, detail, smoothing, removeBackground, backgroundTolerance],
  );

  const activePreset = TRACE_PRESETS.find((preset) =>
    presetMatches(setup, preset),
  );

  const workingSize = preview
    ? { width: preview.traceWidth, height: preview.traceHeight }
    : traceWorkingSize(shape.naturalWidth, shape.naturalHeight, detail);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void traceImagePreview(shape, options)
        .then((result) => {
          if (cancelled) return;
          setPreview(result);
          setPreviewError(null);
        })
        .catch((traceError) => {
          if (cancelled) return;
          setPreview(null);
          setPreviewError(
            traceError instanceof Error
              ? traceError.message
              : "Could not render a preview for this setup.",
          );
        })
        .finally(() => {
          if (!cancelled) setPreviewLoading(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [shape, options]);

  const requestClose = () => {
    if (loading) return;
    onClose();
  };

  const update = <Key extends keyof TraceSetupState>(
    key: Key,
    value: TraceSetupState[Key],
  ) => {
    setSetup((current) => ({ ...current, [key]: value }));
    setPreviewLoading(true);
    setPreviewError(null);
    setError(null);
  };

  const applyPreset = (preset: TracePreset) => {
    if (loading) return;
    setSetup((current) => ({
      ...current,
      ...preset.options,
    }));
    setPreviewLoading(true);
    setPreviewError(null);
    setError(null);
  };

  const runTrace = async () => {
    if (loading) return;
    setLoading(true);
    setProgress(0);
    setError(null);
    try {
      const result = await traceImageShape(shape, {
        ...options,
        onProgress: (value) => setProgress(value),
      });
      if (result.paths.length === 0) {
        setError(
          "No vector paths could be traced from this image. Try another preset, detail level or colour count.",
        );
        return;
      }

      const newShapes = result.paths.map((path, index) =>
        createPathShape(
          path.nodes,
          true,
          `${shape.name} ${mode === "silhouette" ? "silhouette" : "trace"} ${index + 1}`,
          {
            fill: path.color,
            stroke: "transparent",
            strokeWidth: 0,
            holes: path.holes,
          },
        ),
      );

      const store = useEditorStore.getState();
      const groupName = `${shape.name} trace`;

      store.runHistoryBatch(() => {
        store.checkpoint();
        if (hideOriginal) store.updateShape(shape.id, { visible: false });
        store.addShapes(newShapes, groupName);
      });

      const count = newShapes.length;
      const summary = `${count} ${count === 1 ? "path" : "paths"} · ${result.palette.length} ${
        result.palette.length === 1 ? "colour" : "colours"
      } · ${result.nodeCount.toLocaleString()} anchors${
        result.truncated
          ? " · simplified to keep the file light"
          : ""
      }`;
      useToastStore
        .getState()
        .push(
          `Traced ${shape.name} into ${count} vector ${count === 1 ? "path" : "paths"}`,
          "success",
        );
      onTraced(summary);
    } catch (traceError) {
      setError(
        traceError instanceof Error
          ? traceError.message
          : "Could not trace this image.",
      );
    } finally {
      setLoading(false);
    }
  };

  const backgroundNote = preview
    ? preview.usedTransparency
      ? mode === "color" && removeBackground
        ? "Image already has transparency; solid-background pass was skipped."
        : "Transparent areas preserved as cut-outs."
      : preview.backgroundRemoved
        ? "Solid border background removed."
        : mode === "silhouette"
          ? "No solid border background detected; tracing opaque foreground."
          : "No border background removed."
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onPointerDown={requestClose}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") requestClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="image-trace-setup-title"
        tabIndex={-1}
        onPointerDown={(event) => event.stopPropagation()}
        className="flex max-h-[min(780px,calc(100dvh-2rem))] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#14161c] shadow-2xl shadow-black/60 outline-none"
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-white/5 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#ff6b57]/10 text-[#ff8f7f]">
              <SlidersHorizontal className="size-4" strokeWidth={1.75} />
            </div>
            <div>
              <h2
                id="image-trace-setup-title"
                className="text-sm font-semibold text-zinc-100"
              >
                Image trace setup
              </h2>
              <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
                Set up the palette, detail and background removal, check the
                processed preview, then generate editable vector paths for{" "}
                <span className="text-zinc-300">{shape.name}</span>.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={loading}
            aria-label="Close image trace setup"
            className="grid size-7 shrink-0 place-items-center rounded-lg text-zinc-500 transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-40"
          >
            <X className="size-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="grid md:grid-cols-[minmax(0,1fr)_330px]">
            <div className="space-y-4 p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                  Preview
                </span>
                <div className="flex rounded-lg border border-white/5 bg-white/[0.02] p-0.5">
                  {(
                    [
                      { value: false, label: "Traced preview" },
                      { value: true, label: "Original" },
                    ] as const
                  ).map((option) => {
                    const active = showOriginal === option.value;
                    return (
                      <button
                        key={option.label}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setShowOriginal(option.value)}
                        className={`rounded-md px-2 py-1 text-[10px] font-medium transition-colors ${
                          active
                            ? "bg-white/10 text-zinc-100"
                            : "text-zinc-500 hover:text-zinc-300"
                        }`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="relative flex min-h-[240px] items-center justify-center overflow-hidden rounded-xl border border-white/5 p-3"
                style={CHECKER_STYLE}
              >
                {showOriginal ? (
                  // eslint-disable-next-line @next/next/no-img-element -- data-URL editor source, not a page asset
                  <img
                    src={shape.src}
                    alt={`Original ${shape.name}`}
                    className="max-h-[320px] w-auto max-w-full rounded-md object-contain shadow-lg shadow-black/30"
                  />
                ) : preview ? (
                  // eslint-disable-next-line @next/next/no-img-element -- generated data-URL preview
                  <img
                    src={preview.dataUrl}
                    alt={`Processed trace preview for ${shape.name}`}
                    className="max-h-[320px] w-auto max-w-full rounded-md object-contain shadow-lg shadow-black/30"
                  />
                ) : previewError ? (
                  <div className="flex max-w-xs flex-col items-center gap-2 text-center">
                    <ImageIcon className="size-6 text-zinc-600" strokeWidth={1.5} />
                    <p className="text-[11px] leading-relaxed text-zinc-400">
                      {previewError}
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2 text-zinc-500">
                    <Loader2 className="size-5 animate-spin" strokeWidth={1.75} />
                    <span className="text-[10px]">Preparing preview…</span>
                  </div>
                )}

                {!showOriginal && previewLoading && (
                  <span
                    role="status"
                    className="absolute right-2 top-2 flex items-center gap-1.5 rounded-full border border-white/10 bg-[#0e1014]/90 px-2 py-1 text-[9px] font-medium text-zinc-300"
                  >
                    <Loader2 className="size-3 animate-spin" strokeWidth={2} />
                    Updating
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 text-[10px]">
                <div className="rounded-lg border border-white/5 bg-white/[0.02] px-2.5 py-2">
                  <span className="block text-zinc-500">Source</span>
                  <span className="mt-0.5 block tabular-nums text-zinc-300">
                    {shape.naturalWidth} × {shape.naturalHeight} px
                  </span>
                </div>
                <div className="rounded-lg border border-white/5 bg-white/[0.02] px-2.5 py-2">
                  <span className="block text-zinc-500">Trace resolution</span>
                  <span className="mt-0.5 block tabular-nums text-zinc-300">
                    {workingSize.width} × {workingSize.height} px
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                    {preview ? `${preview.palette.length} colour palette` : "Palette"}
                  </span>
                  {backgroundNote && (
                    <span className="text-right text-[9px] leading-snug text-zinc-500">
                      {backgroundNote}
                    </span>
                  )}
                </div>
                <div className="flex min-h-[22px] flex-wrap gap-1">
                  {preview?.palette.map((color) => (
                    <span
                      key={color}
                      title={color}
                      className="size-5 rounded-md border border-white/15 shadow-inner"
                      style={{ backgroundColor: color }}
                    />
                  ))}
                  {!preview && (
                    <span className="text-[10px] text-zinc-600">
                      Palette appears here after previewing.
                    </span>
                  )}
                </div>
                <p className="text-[10px] leading-relaxed text-zinc-600">
                  Preview runs the same background removal, palette
                  quantisation and edge cleanup as the trace at up to 360 px.
                  The final trace uses the resolution shown above.
                </p>
              </div>
            </div>

            <div className="space-y-4 border-t border-white/5 bg-white/[0.015] p-5 md:border-l md:border-t-0">
              <section>
                <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                  Quick presets
                </h3>
                <div className="grid grid-cols-2 gap-1.5">
                  {TRACE_PRESETS.map((preset) => {
                    const active = activePreset?.id === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={loading}
                        aria-pressed={active}
                        title={preset.description}
                        onClick={() => applyPreset(preset)}
                        className={`rounded-lg border px-2 py-1.5 text-left transition-colors disabled:pointer-events-none disabled:opacity-50 ${
                          active
                            ? "border-[#ff6b57] bg-[#ff6b57]/15 text-zinc-100"
                            : "border-white/5 bg-white/[0.02] text-zinc-300 hover:border-white/10 hover:bg-white/[0.05]"
                        }`}
                      >
                        <span className="flex items-center gap-1 text-[10px] font-semibold">
                          {active && (
                            <Check className="size-3 text-[#ff8f7f]" strokeWidth={2.25} />
                          )}
                          {preset.label}
                        </span>
                        <span className="mt-0.5 block line-clamp-2 text-[9px] leading-snug text-zinc-500">
                          {preset.description}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {!activePreset && (
                  <p className="mt-1.5 text-[9px] text-zinc-600">
                    Custom setup — pick a preset above for a tuned starting
                    point.
                  </p>
                )}
              </section>

              <section className="space-y-3">
                <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                  Trace settings
                </h3>

                <div>
                  <span className="mb-1 block text-[10px] text-zinc-500">
                    Mode
                  </span>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        { value: "color", label: "Color layers" },
                        { value: "silhouette", label: "Silhouette" },
                      ] as const
                    ).map((option) => {
                      const active = mode === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          disabled={loading}
                          aria-pressed={active}
                          onClick={() => update("mode", option.value)}
                          className={`h-7 rounded-lg border text-[10px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 ${
                            active
                              ? "border-[#ff6b57] bg-[#ff6b57] text-white"
                              : "border-white/5 bg-white/[0.02] text-zinc-400 hover:border-white/10 hover:bg-white/[0.07] hover:text-white"
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {mode === "color" && (
                    <label className="space-y-1">
                      <span className="block text-[10px] text-zinc-500">
                        Colors
                      </span>
                      <select
                        value={colors}
                        disabled={loading}
                        onChange={(event) =>
                          update("colors", Number(event.target.value))
                        }
                        aria-label="Trace color count"
                        className={SELECT_CLASS}
                      >
                        {TRACE_COLOR_OPTIONS.map((count) => (
                          <option key={count} value={count}>
                            {count} colors
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label
                    className={
                      mode === "color" ? "space-y-1" : "col-span-2 space-y-1"
                    }
                  >
                    <span className="block text-[10px] text-zinc-500">
                      Detail
                    </span>
                    <select
                      value={detail}
                      disabled={loading}
                      onChange={(event) =>
                        update("detail", event.target.value as TraceDetail)
                      }
                      aria-label="Trace detail"
                      className={SELECT_CLASS}
                    >
                      {TRACE_DETAIL_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label} ({option.hint})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="block text-[10px] text-zinc-500">
                    Smoothing
                  </span>
                  <select
                    value={smoothing}
                    disabled={loading}
                    onChange={(event) =>
                      update("smoothing", event.target.value as TraceSmoothing)
                    }
                    aria-label="Trace smoothing"
                    className={SELECT_CLASS}
                  >
                    {TRACE_SMOOTHING_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>

                {mode === "color" ? (
                  <label className="flex items-start gap-2 text-[11px] text-zinc-400">
                    <input
                      type="checkbox"
                      checked={removeBackground}
                      disabled={loading}
                      onChange={(event) =>
                        update("removeBackground", event.target.checked)
                      }
                      aria-label="Remove solid background before tracing"
                      className="mt-0.5 size-3.5 accent-[#ff6b57]"
                    />
                    <span>
                      Remove solid background
                      <span className="block text-[9px] leading-snug text-zinc-600">
                        Drops a uniform border colour so it becomes a
                        transparent cut-out.
                      </span>
                    </span>
                  </label>
                ) : (
                  <p className="rounded-lg border border-white/5 bg-white/[0.02] px-2.5 py-2 text-[10px] leading-relaxed text-zinc-500">
                    Silhouette mode traces the subject in one dominant
                    foreground colour. Transparency and a solid image border
                    are removed automatically.
                  </p>
                )}

                {(mode === "silhouette" ||
                  (mode === "color" && removeBackground)) && (
                  <label className="block space-y-1">
                    <span className="block text-[10px] text-zinc-500">
                      Background tolerance
                    </span>
                    <select
                      value={backgroundTolerance}
                      disabled={loading}
                      onChange={(event) =>
                        update(
                          "backgroundTolerance",
                          Number(event.target.value),
                        )
                      }
                      aria-label="Background removal tolerance"
                      className={SELECT_CLASS}
                    >
                      {TRACE_TOLERANCE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="flex items-center gap-2 text-[11px] text-zinc-400">
                  <input
                    type="checkbox"
                    checked={hideOriginal}
                    disabled={loading}
                    onChange={(event) =>
                      update("hideOriginal", event.target.checked)
                    }
                    aria-label="Hide original image after tracing"
                    className="size-3.5 accent-[#ff6b57]"
                  />
                  Hide original image after tracing
                </label>
              </section>
            </div>
          </div>
        </div>

        <div className="shrink-0 space-y-2 border-t border-white/5 px-5 py-3">
          {error && (
            <p
              role="alert"
              className="rounded-lg border border-red-400/20 bg-red-400/10 px-2.5 py-1.5 text-[10px] leading-relaxed text-red-200"
            >
              {error}
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <p className="hidden text-[10px] leading-relaxed text-zinc-500 sm:block">
              Paths are grouped, selected and placed over the image, and undo as
              one step.
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={requestClose}
                disabled={loading}
                className="h-8 rounded-lg border border-white/10 px-3 text-[11px] font-medium text-zinc-300 transition-colors hover:border-white/20 hover:bg-white/5 disabled:pointer-events-none disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void runTrace()}
                className="flex h-8 min-w-[132px] items-center justify-center gap-1.5 rounded-lg bg-[#ff6b57] px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#ff7d6b] disabled:cursor-wait disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="size-3.5 animate-spin" strokeWidth={2} />
                ) : (
                  <PenTool className="size-3.5" strokeWidth={2} />
                )}
                {loading ? `Tracing… ${progress}%` : "Trace image"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
