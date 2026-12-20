"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { Link2, Trash2, Type, Upload, X } from "lucide-react";
import {
  fontFormatMime,
  installCustomFontFile,
  installCustomFontFromUrl,
  removeCustomFont,
  useFontStore,
} from "@/lib/editor/fonts";
import { BUNDLED_FONT_COUNT } from "@/lib/editor/text";
import { useToastStore } from "@/lib/ui/toast";
import { useUiStore } from "@/lib/ui/store";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function FontsDialog() {
  const open = useUiStore((state) => state.fontsOpen);
  if (!open) return null;

  return <DialogBody />;
}

function DialogBody() {
  const close = useUiStore((state) => state.closeFonts);
  const fonts = useFontStore((state) => state.fonts);
  const ready = useFontStore((state) => state.ready);
  const pushToast = useToastStore((state) => state.push);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<"file" | "url" | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close]);

  const installFromFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    setBusy("file");
    try {
      const installed = await installCustomFontFile(file);
      pushToast(`Installed “${installed.label}”`, "success");
    } catch (installError) {
      const message =
        installError instanceof Error
          ? installError.message
          : "The font could not be installed.";
      setError(message);
      pushToast(message, "error");
    } finally {
      setBusy(null);
    }
  };

  const installFromUrl = async (event: FormEvent) => {
    event.preventDefault();
    if (!url.trim() || busy) return;

    setError(null);
    setBusy("url");
    try {
      const installed = await installCustomFontFromUrl(url);
      pushToast(`Installed “${installed.label}”`, "success");
      setUrl("");
    } catch (installError) {
      const message =
        installError instanceof Error
          ? installError.message
          : "The font could not be installed from that source.";
      setError(message);
      pushToast(message, "error");
    } finally {
      setBusy(null);
    }
  };

  const remove = async (id: string) => {
    const font = fonts.find((item) => item.id === id);
    if (!font) return;

    setError(null);
    setRemovingId(id);
    try {
      await removeCustomFont(id);
      pushToast(`Removed “${font.label}”`, "info");
    } catch {
      const message = "The font could not be removed.";
      setError(message);
      pushToast(message, "error");
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onPointerDown={close}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="fonts-dialog-title"
        onPointerDown={(event) => event.stopPropagation()}
        className="flex max-h-[min(720px,calc(100dvh-2rem))] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#14161c] shadow-2xl shadow-black/60"
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-white/5 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#ff6b57]/10 text-[#ff8f7f]">
              <Type className="size-4" strokeWidth={1.75} />
            </div>
            <div>
              <h2
                id="fonts-dialog-title"
                className="text-sm font-semibold text-zinc-100"
              >
                Fonts
              </h2>
              <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
                Add a font file from your computer or install one from a font
                source URL. VectorPilot ships {BUNDLED_FONT_COUNT} bundled
                fonts; installed fonts are saved in this browser and appear in
                the text font picker.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close fonts"
            className="grid size-7 shrink-0 place-items-center rounded-lg text-zinc-500 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="size-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <section>
            <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
              Install from file
            </h3>
            <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-white/5 bg-white/[0.02] p-3">
              <input
                ref={fileInputRef}
                type="file"
                accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
                onChange={installFromFile}
                aria-label="Choose font file"
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={busy !== null}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#ff6b57]/30 bg-[#ff6b57]/10 px-3 text-[11px] font-medium text-[#ff9a8c] transition-colors hover:border-[#ff6b57]/45 hover:bg-[#ff6b57]/15 hover:text-white disabled:pointer-events-none disabled:opacity-50"
              >
                <Upload className="size-3.5" strokeWidth={1.75} />
                {busy === "file" ? "Installing…" : "Choose font file"}
              </button>
              <p className="text-[10px] leading-relaxed text-zinc-500">
                Supports TTF, OTF, WOFF and WOFF2 files up to 15 MB.
              </p>
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
              Install from source URL
            </h3>
            <form
              onSubmit={installFromUrl}
              className="flex flex-col gap-2 sm:flex-row"
            >
              <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-white/5 bg-white/[0.03] px-2.5 transition-colors focus-within:border-[#ff6b57]/60">
                <Link2
                  className="size-3.5 shrink-0 text-zinc-500"
                  strokeWidth={1.75}
                />
                <input
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  placeholder="https://fonts.googleapis.com/css2?family=Pacifico"
                  aria-label="Font source URL"
                  spellCheck={false}
                  disabled={busy !== null}
                  className="h-8 min-w-0 flex-1 bg-transparent text-[11px] text-zinc-100 outline-none placeholder:text-zinc-600 disabled:opacity-50"
                />
              </label>
              <button
                type="submit"
                disabled={!url.trim() || busy !== null}
                className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-[11px] font-medium text-zinc-300 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white disabled:pointer-events-none disabled:opacity-40"
              >
                <Link2 className="size-3.5" strokeWidth={1.75} />
                {busy === "url" ? "Installing…" : "Install from URL"}
              </button>
            </form>
            <p className="mt-1.5 text-[10px] leading-relaxed text-zinc-500">
              Paste a direct font file URL or a CSS stylesheet link such as a
              Google Fonts URL. The host must allow cross-origin downloads.
            </p>
          </section>

          {error && (
            <p
              id={errorId}
              role="alert"
              className="rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2 text-[11px] leading-relaxed text-red-300"
            >
              {error}
            </p>
          )}

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                Installed fonts
              </h3>
              <span className="text-[10px] tabular-nums text-zinc-600">
                {fonts.length} {fonts.length === 1 ? "font" : "fonts"}
              </span>
            </div>

            {!ready ? (
              <p className="rounded-xl border border-white/5 bg-white/[0.02] px-3 py-4 text-center text-[11px] text-zinc-500">
                Loading installed fonts…
              </p>
            ) : fonts.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/10 px-3 py-5 text-center text-[11px] leading-relaxed text-zinc-500">
                No custom fonts yet. Install a font file or source URL above,
                then pick it from the Font menu while editing text.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {fonts.map((font) => (
                  <li
                    key={font.id}
                    className="flex items-center gap-3 rounded-xl border border-white/5 bg-white/[0.02] px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate text-sm text-zinc-100"
                        style={{ fontFamily: font.stack }}
                      >
                        {font.label}
                      </p>
                      <p
                        className="truncate text-[10px] text-zinc-500"
                        title={font.source}
                      >
                        {font.sourceKind === "file" ? "File" : "URL"} · {font.source}{" "}
                        · {fontFormatMime(font.format).replace("font/", "").toUpperCase()}{" "}
                        · {formatBytes(font.bytes.length)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void remove(font.id)}
                      disabled={removingId === font.id}
                      title={`Remove ${font.label}`}
                      aria-label={`Remove ${font.label}`}
                      className="grid size-7 shrink-0 place-items-center rounded-lg border border-white/5 text-zinc-500 transition-colors hover:border-red-500/25 hover:bg-red-500/10 hover:text-red-300 disabled:pointer-events-none disabled:opacity-40"
                    >
                      <Trash2 className="size-3.5" strokeWidth={1.75} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-[10px] leading-relaxed text-zinc-600">
              SVG and PNG exports embed installed fonts. PDF embeds TTF and WOFF
              fonts; WOFF2 and OTF files use a standard PDF fallback font.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
