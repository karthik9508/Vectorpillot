"use client";

import { useState } from "react";
import { Loader2, PenTool } from "lucide-react";
import { createPathShape } from "@/lib/editor/factories";
import {
  traceImageShape,
  type TraceDetail,
  type TraceMode,
  type TraceSmoothing,
} from "@/lib/editor/trace";
import type { ImageShape } from "@/lib/editor/types";
import { useEditorStore } from "@/lib/editor/store";
import { useToastStore } from "@/lib/ui/toast";

type ImageTracePanelProps = {
  shape: ImageShape;
};

const TRACE_COLOR_OPTIONS = [2, 3, 4, 5, 6, 8, 10, 12, 16];
const TRACE_DETAIL_OPTIONS: ReadonlyArray<{
  value: TraceDetail;
  label: string;
}> = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "ultra", label: "Ultra" },
];
const TRACE_SMOOTHING_OPTIONS: ReadonlyArray<{
  value: TraceSmoothing;
  label: string;
}> = [
  { value: "sharp", label: "Sharp" },
  { value: "balanced", label: "Balanced" },
  { value: "smooth", label: "Smooth" },
];

const SELECT_CLASS =
  "rounded-lg border border-white/10 bg-[#0e1014] px-2 py-1 text-[11px] font-medium text-zinc-200 outline-none transition-colors hover:border-white/20 focus:border-[#ff6b57]/60";

export function ImageTracePanel({ shape }: ImageTracePanelProps) {
  const [mode, setMode] = useState<TraceMode>("color");
  const [colors, setColors] = useState(8);
  const [detail, setDetail] = useState<TraceDetail>("high");
  const [smoothing, setSmoothing] = useState<TraceSmoothing>("balanced");
  const [removeBackground, setRemoveBackground] = useState(false);
  const [hideOriginal, setHideOriginal] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);

  const runTrace = async () => {
    if (loading) return;
    setLoading(true);
    setError(null);
    setSummary(null);
    try {
      const result = await traceImageShape(shape, {
        mode,
        colors,
        detail,
        smoothing,
        removeBackground: mode === "color" && removeBackground,
      });
      if (result.paths.length === 0) {
        setError(
          "No vector paths could be traced from this image. Try another mode or detail level.",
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
      useToastStore
        .getState()
        .push(
          `Traced ${shape.name} into ${count} vector ${count === 1 ? "path" : "paths"}`,
          "success",
        );
      setSummary(
        `${count} ${count === 1 ? "path" : "paths"} · ${result.palette.length} ${
          result.palette.length === 1 ? "colour" : "colours"
        }${result.truncated ? " · simplified to keep the file light" : ""}`,
      );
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

  return (
    <div className="space-y-3">
      <p className="text-[11px] leading-relaxed text-zinc-500">
        Convert this bitmap into smooth, editable vector Bézier paths placed
        over the image. The original layer is kept unless you hide it below.
      </p>

      <div>
        <span className="mb-1 block text-[10px] text-zinc-500">Mode</span>
        <div className="grid grid-cols-2 gap-1">
          {(
            [
              { value: "color", label: "Color" },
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
                onClick={() => {
                  setMode(option.value);
                  setError(null);
                  setSummary(null);
                }}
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
            <span className="block text-[10px] text-zinc-500">Colors</span>
            <select
              value={colors}
              disabled={loading}
              onChange={(event) => setColors(Number(event.target.value))}
              aria-label="Trace color count"
              className={`${SELECT_CLASS} w-full cursor-pointer`}
            >
              {TRACE_COLOR_OPTIONS.map((count) => (
                <option key={count} value={count}>
                  {count} colors
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={mode === "color" ? "space-y-1" : "col-span-2 space-y-1"}>
          <span className="block text-[10px] text-zinc-500">Detail</span>
          <select
            value={detail}
            disabled={loading}
            onChange={(event) =>
              setDetail(event.target.value as TraceDetail)
            }
            aria-label="Trace detail"
            className={`${SELECT_CLASS} w-full cursor-pointer`}
          >
            {TRACE_DETAIL_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="col-span-2 space-y-1">
          <span className="block text-[10px] text-zinc-500">Smoothing</span>
          <select
            value={smoothing}
            disabled={loading}
            onChange={(event) =>
              setSmoothing(event.target.value as TraceSmoothing)
            }
            aria-label="Trace smoothing"
            className={`${SELECT_CLASS} w-full cursor-pointer`}
          >
            {TRACE_SMOOTHING_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {mode === "color" && (
        <label className="flex items-center gap-2 text-[11px] text-zinc-400">
          <input
            type="checkbox"
            checked={removeBackground}
            disabled={loading}
            onChange={(event) => setRemoveBackground(event.target.checked)}
            aria-label="Remove solid background before tracing"
            className="size-3.5 accent-[#ff6b57]"
          />
          Ignore solid background
        </label>
      )}

      {mode === "silhouette" && (
        <p className="text-[10px] leading-relaxed text-zinc-500">
          Traces the subject as a single-colour silhouette using its dominant
          foreground colour. Transparent backgrounds and solid image borders are
          detected automatically.
        </p>
      )}

      <label className="flex items-center gap-2 text-[11px] text-zinc-400">
        <input
          type="checkbox"
          checked={hideOriginal}
          disabled={loading}
          onChange={(event) => setHideOriginal(event.target.checked)}
          aria-label="Hide original image after tracing"
          className="size-3.5 accent-[#ff6b57]"
        />
        Hide original image after tracing
      </label>

      <button
        type="button"
        disabled={loading}
        onClick={() => void runTrace()}
        className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[#ff6b57] px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#ff7d6b] disabled:cursor-wait disabled:opacity-60"
      >
        {loading ? (
          <Loader2 className="size-3.5 animate-spin" strokeWidth={2} />
        ) : (
          <PenTool className="size-3.5" strokeWidth={2} />
        )}
        {loading ? "Tracing image…" : "Trace image"}
      </button>

      {summary && (
        <p
          role="status"
          className="rounded-lg border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1.5 text-[10px] leading-relaxed text-emerald-200"
        >
          {summary}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-red-400/20 bg-red-400/10 px-2.5 py-1.5 text-[10px] leading-relaxed text-red-200"
        >
          {error}
        </p>
      )}
    </div>
  );
}
