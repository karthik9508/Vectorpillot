"use client";

import { useSyncExternalStore } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import {
  isAppFullscreen,
  isFullscreenSupported,
  subscribeFullscreenChange,
  toggleAppFullscreen,
} from "@/lib/ui/fullscreen";
import { useToastStore } from "@/lib/ui/toast";

const subscribeNoop = () => () => {};

/** Toolbar button that switches the studio into browser fullscreen (no tabs). */
export function FullscreenToggle() {
  const supported = useSyncExternalStore(
    subscribeNoop,
    isFullscreenSupported,
    () => false,
  );
  const fullscreen = useSyncExternalStore(
    subscribeFullscreenChange,
    isAppFullscreen,
    () => false,
  );

  if (!supported) return null;

  const toggle = async () => {
    const wasFullscreen = isAppFullscreen();
    await toggleAppFullscreen();
    if (!wasFullscreen && !isAppFullscreen()) {
      useToastStore
        .getState()
        .push("Fullscreen is not available in this browser.", "error");
    }
  };

  return (
    <button
      type="button"
      onClick={() => void toggle()}
      title={fullscreen ? "Exit fullscreen (Esc)" : "Fullscreen (F)"}
      aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
      aria-pressed={fullscreen}
      className="flex h-8 items-center gap-1.5 rounded-lg border border-white/5 bg-white/[0.03] px-2.5 text-[11px] text-zinc-400 transition-colors hover:border-white/10 hover:bg-white/[0.07] hover:text-white"
    >
      {fullscreen ? (
        <Minimize2 className="size-3.5" strokeWidth={1.75} />
      ) : (
        <Maximize2 className="size-3.5" strokeWidth={1.75} />
      )}
      <span className="hidden xl:inline">
        {fullscreen ? "Exit full" : "Fullscreen"}
      </span>
    </button>
  );
}
