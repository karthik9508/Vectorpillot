"use client";

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useState,
  type FormEvent,
} from "react";
import { ArrowLeftRight, Frame, X } from "lucide-react";
import {
  findPagePreset,
  formatSizeLabel,
  formatUnitValue,
  toPixels,
  MAX_PAGE_SIZE,
  MIN_PAGE_SIZE,
  PAGE_PRESETS,
  UNIT_OPTIONS,
  type PagePreset,
  type Unit,
} from "@/lib/editor/page-presets";
import { useEditorStore } from "@/lib/editor/store";
import { useToastStore } from "@/lib/ui/toast";
import { useUiStore } from "@/lib/ui/store";

// Group the presets once at module scope instead of filtering on every render.
const GROUPED_PRESETS = (["Print", "Screen & social"] as const).map((group) => ({
  group,
  presets: PAGE_PRESETS.filter((preset) => preset.group === group),
}));

/** Keeps only digits and a single decimal point in a size field. */
function sanitizeSizeInput(value: string): string {
  const cleaned = value.replace(/[^\d.]/g, "");
  const dot = cleaned.indexOf(".");
  return dot === -1
    ? cleaned
    : cleaned.slice(0, dot + 1) + cleaned.slice(dot + 1).replace(/\./g, "");
}

export function PageSetupDialog() {
  const open = useUiStore((state) => state.pageSetupOpen);
  if (!open) return null;

  return <DialogBody />;
}

function DialogBody() {
  const close = useUiStore((state) => state.closePageSetup);
  const artboard = useEditorStore((state) => state.artboard);
  const preferredUnit = useEditorStore((state) => state.unit);
  const setArtboardSize = useEditorStore((state) => state.setArtboardSize);
  const pushToast = useToastStore((state) => state.push);

  // Width/height are plain numbers typed by the user. The unit dropdown
  // decides how those numbers are interpreted, and the values are converted
  // when the unit changes so the physical page size stays the same. It starts
  // from the editor's display unit so the dialog feels connected.
  const [unit, setUnit] = useState<Unit>(preferredUnit);
  const [width, setWidth] = useState(() =>
    formatUnitValue(artboard.width, preferredUnit),
  );
  const [height, setHeight] = useState(() =>
    formatUnitValue(artboard.height, preferredUnit),
  );
  const [error, setError] = useState<string | null>(null);

  const hintId = useId();
  const errorId = useId();

  // Close on Escape even when focus has escaped the dialog (e.g. on the body).
  // While focus is inside, the dialog handles Escape itself so page shortcuts
  // never see the key.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close]);

  // ------------------------------------------------------------------
  // Derived values (all artboard sizes are stored in pixels at 96 DPI)
  // ------------------------------------------------------------------
  const parsedWidth = Number.parseFloat(width);
  const parsedHeight = Number.parseFloat(height);

  const widthPx = Number.isFinite(parsedWidth) ? toPixels(parsedWidth, unit) : NaN;
  const heightPx = Number.isFinite(parsedHeight) ? toPixels(parsedHeight, unit) : NaN;

  const validWidth =
    Number.isFinite(widthPx) && widthPx >= MIN_PAGE_SIZE && widthPx <= MAX_PAGE_SIZE;
  const validHeight =
    Number.isFinite(heightPx) && heightPx >= MIN_PAGE_SIZE && heightPx <= MAX_PAGE_SIZE;

  const activePreset = validWidth && validHeight
    ? findPagePreset(widthPx, heightPx)
    : null;

  const previewWidth = validWidth ? widthPx : artboard.width;
  const previewHeight = validHeight ? heightPx : artboard.height;
  const previewScale = Math.min(
    64 / Math.max(1, previewWidth),
    64 / Math.max(1, previewHeight),
  );

  // Stable across width/height keystrokes so memoized preset cards can skip
  // re-rendering while the user types.
  const choosePreset = useCallback(
    (preset: PagePreset) => {
      setWidth(formatUnitValue(preset.width, unit));
      setHeight(formatUnitValue(preset.height, unit));
      setError(null);
    },
    [unit],
  );

  const changeUnit = (next: Unit) => {
    if (next === unit) return;

    // Keep the physical size the same when switching units.
    const nextWidth = Number.isFinite(widthPx) ? formatUnitValue(widthPx, next) : width;
    const nextHeight = Number.isFinite(heightPx) ? formatUnitValue(heightPx, next) : height;

    setUnit(next);
    setWidth(nextWidth);
    setHeight(nextHeight);
    setError(null);
  };

  const swap = () => {
    const [w, h] = [width, height];
    setWidth(h);
    setHeight(w);
    setError(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();

    if (!Number.isFinite(parsedWidth) || !Number.isFinite(parsedHeight)) {
      setError("Enter a width and height.");
      return;
    }

    if (!validWidth || !validHeight) {
      setError(
        `Enter a size between ${formatUnitValue(MIN_PAGE_SIZE, unit)} and ${formatUnitValue(MAX_PAGE_SIZE, unit)} ${unit}.`,
      );
      return;
    }

    if (widthPx === artboard.width && heightPx === artboard.height) {
      close();
      return;
    }

    setArtboardSize(widthPx, heightPx);
    pushToast(
      `Page size set to ${formatSizeLabel(widthPx, heightPx, unit)}`,
      "success",
    );
    close();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onPointerDown={close}
      onKeyDown={(event) => {
        // Keep tool shortcuts from leaking to the editor while modal.
        event.stopPropagation();
        if (event.key === "Escape") close();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="page-setup-title"
        onSubmit={submit}
        onPointerDown={(event) => event.stopPropagation()}
        className="flex max-h-[min(680px,calc(100dvh-2rem))] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#14161c] shadow-2xl shadow-black/60"
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-white/5 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#ff6b57]/10 text-[#ff8f7f]">
              <Frame className="size-4" strokeWidth={1.75} />
            </div>
            <div>
              <h2
                id="page-setup-title"
                className="text-sm font-semibold text-zinc-100"
              >
                Page setup
              </h2>
              <p className="mt-0.5 text-[11px] text-zinc-500">
                Pick a preset or set a custom page size for the current page.
                Choose a unit, then enter the width and height in that unit.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close page setup"
            className="grid size-7 shrink-0 place-items-center rounded-lg text-zinc-500 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="size-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {GROUPED_PRESETS.map(({ group, presets }) => (
            <section key={group}>
              <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                {group}
              </h3>
              <div className="grid grid-cols-2 gap-1.5">
                {presets.map((preset) => (
                  <PresetCard
                    key={preset.id}
                    preset={preset}
                    active={activePreset?.id === preset.id}
                    onSelect={choosePreset}
                  />
                ))}
              </div>
            </section>
          ))}

          <section>
            <div className="mb-2 flex items-center justify-between gap-3">
              <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                Custom size
              </h3>
              <label className="flex items-center gap-2">
                <span className="text-[10px] text-zinc-500">Unit</span>
                <select
                  value={unit}
                  onChange={(event) => changeUnit(event.target.value as Unit)}
                  aria-label="Page size unit"
                  className="rounded-lg border border-white/10 bg-[#0e1014] px-2 py-1 text-[11px] font-medium text-zinc-200 outline-none transition-colors hover:border-white/20 focus:border-[#ff6b57]/60"
                >
                  {UNIT_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
              <div className="flex items-center gap-3">
                <div className="grid size-20 shrink-0 place-items-center rounded-lg border border-white/5 bg-[#0e1014]">
                  <div
                    className="rounded-[3px] border border-[#ff6b57]/60 bg-[#ff6b57]/10"
                    style={{
                      width: Math.max(4, Math.round(previewWidth * previewScale)),
                      height: Math.max(4, Math.round(previewHeight * previewScale)),
                    }}
                  />
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                    <label className="space-y-1">
                      <span className="block text-[10px] font-medium uppercase tracking-wide text-zinc-500">
                        Width
                      </span>
                      <span className="flex items-center gap-1 rounded-lg border border-white/5 bg-white/[0.03] px-2 py-1.5 transition-colors focus-within:border-[#ff6b57]/60">
                        <input
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          spellCheck={false}
                          value={width}
                          autoFocus
                          onFocus={(event) => event.currentTarget.select()}
                          onChange={(event) => {
                            setWidth(sanitizeSizeInput(event.target.value));
                            setError(null);
                          }}
                          aria-label="Page width"
                          aria-invalid={error ? true : undefined}
                          aria-describedby={error ? `${hintId} ${errorId}` : hintId}
                          className="min-w-0 flex-1 bg-transparent text-right text-xs font-medium text-zinc-100 outline-none"
                        />
                        <span className="text-[10px] text-zinc-500">
                          {unit === "px" ? "px" : unit.toUpperCase()}
                        </span>
                      </span>
                    </label>

                    <button
                      type="button"
                      onClick={swap}
                      title="Swap width and height"
                      aria-label="Swap width and height"
                      className="mb-0.5 grid size-7 place-items-center rounded-lg border border-white/5 bg-white/[0.03] text-zinc-400 transition-colors hover:border-white/10 hover:bg-white/[0.07] hover:text-white"
                    >
                      <ArrowLeftRight className="size-3.5" strokeWidth={1.75} />
                    </button>

                    <label className="space-y-1">
                      <span className="block text-[10px] font-medium uppercase tracking-wide text-zinc-500">
                        Height
                      </span>
                      <span className="flex items-center gap-1 rounded-lg border border-white/5 bg-white/[0.03] px-2 py-1.5 transition-colors focus-within:border-[#ff6b57]/60">
                        <input
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          spellCheck={false}
                          value={height}
                          onFocus={(event) => event.currentTarget.select()}
                          onChange={(event) => {
                            setHeight(sanitizeSizeInput(event.target.value));
                            setError(null);
                          }}
                          aria-label="Page height"
                          aria-invalid={error ? true : undefined}
                          aria-describedby={error ? `${hintId} ${errorId}` : hintId}
                          className="min-w-0 flex-1 bg-transparent text-right text-xs font-medium text-zinc-100 outline-none"
                        />
                        <span className="text-[10px] text-zinc-500">
                          {unit === "px" ? "px" : unit.toUpperCase()}
                        </span>
                      </span>
                    </label>
                  </div>

                  <p id={hintId} className="text-[10px] text-zinc-500">
                    {validWidth && validHeight
                      ? `≈ ${widthPx} × ${heightPx} px at 96 DPI · 1 in = 96 px, 1 cm = 37.8 px, 1 mm = 3.78 px`
                      : "Enter a width and height in the selected unit."}
                  </p>
                  {error && (
                    <p id={errorId} role="alert" className="text-[10px] text-red-300">
                      {error}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/5 px-4 py-3">
          <p className="text-[10px] text-zinc-600">
            Layers keep their positions. Page size changes apply to this page
            and can be undone.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={close}
              className="rounded-lg px-3 py-1.5 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-white/5 hover:text-zinc-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-gradient-to-b from-[#ff7d69] to-[#f25843] px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-lg shadow-[#ff6b57]/20 transition-opacity hover:opacity-90"
            >
              Apply page size
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

const PresetCard = memo(function PresetCard({
  preset,
  active,
  onSelect,
}: {
  preset: PagePreset;
  active: boolean;
  onSelect: (preset: PagePreset) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(preset)}
      aria-pressed={active}
      className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors ${
        active
          ? "border-[#ff6b57]/45 bg-[#ff6b57]/10"
          : "border-white/5 bg-white/[0.02] hover:border-white/10 hover:bg-white/[0.05]"
      }`}
    >
      <PresetThumb width={preset.width} height={preset.height} active={active} />
      <span className="min-w-0">
        <span
          className={`block truncate text-[11px] font-medium ${
            active ? "text-[#ff9c8f]" : "text-zinc-200"
          }`}
        >
          {preset.label}
        </span>
        <span className="mt-0.5 block truncate text-[10px] text-zinc-500">
          {preset.width} × {preset.height} · {preset.detail}
        </span>
      </span>
    </button>
  );
});

const PresetThumb = memo(function PresetThumb({
  width,
  height,
  active,
}: {
  width: number;
  height: number;
  active: boolean;
}) {
  const scale = Math.min(22 / width, 22 / height);

  return (
    <span className="grid size-8 shrink-0 place-items-center rounded-md bg-[#0e1014]">
      <span
        className={`rounded-[2px] border ${
          active
            ? "border-[#ff8f7f] bg-[#ff6b57]/25"
            : "border-zinc-600 bg-white/5"
        }`}
        style={{
          width: Math.max(4, Math.round(width * scale)),
          height: Math.max(4, Math.round(height * scale)),
        }}
      />
    </span>
  );
});
