"use client";

import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { ImageTraceDialog } from "./image-trace-dialog";
import type { ImageShape } from "@/lib/editor/types";

type ImageTracePanelProps = {
  shape: ImageShape;
};

export function ImageTracePanel({ shape }: ImageTracePanelProps) {
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);

  return (
    <div className="space-y-3">
      <p className="text-[11px] leading-relaxed text-zinc-500">
        Convert this bitmap into smooth, editable vector Bézier paths. Open the
        trace setup to pick a preset, tune colours, detail and background
        removal, and preview the processed result before tracing.
      </p>

      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[#ff6b57] px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#ff7d6b]"
      >
        <SlidersHorizontal className="size-3.5" strokeWidth={2} />
        Set up &amp; preview trace
      </button>

      {summary && (
        <p
          role="status"
          className="rounded-lg border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1.5 text-[10px] leading-relaxed text-emerald-200"
        >
          Last trace: {summary}
        </p>
      )}

      {open && (
        <ImageTraceDialog
          shape={shape}
          onClose={() => setOpen(false)}
          onTraced={(resultSummary) => {
            setSummary(resultSummary);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}
