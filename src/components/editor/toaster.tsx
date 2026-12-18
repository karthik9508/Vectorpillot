"use client";

import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { useToastStore, type ToastTone } from "@/lib/ui/toast";

const TONE_STYLES: Record<
  ToastTone,
  { border: string; icon: string; Icon: typeof Info }
> = {
  success: {
    border: "border-emerald-400/20",
    icon: "text-emerald-300",
    Icon: CheckCircle2,
  },
  error: {
    border: "border-red-400/25",
    icon: "text-red-300",
    Icon: AlertTriangle,
  },
  info: {
    border: "border-white/10",
    icon: "text-sky-300",
    Icon: Info,
  },
};

export function Toaster() {
  const toasts = useToastStore((state) => state.toasts);
  const dismiss = useToastStore((state) => state.dismiss);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-12 z-[60] flex flex-col items-center gap-2 px-4"
    >
      {toasts.map((toast) => {
        const style = TONE_STYLES[toast.tone];
        const Icon = style.Icon;

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex max-w-md items-center gap-2.5 rounded-xl border ${style.border} bg-[#171a22]/95 px-3 py-2 text-[11px] text-zinc-200 shadow-2xl shadow-black/50 backdrop-blur`}
          >
            <Icon
              className={`size-3.5 shrink-0 ${style.icon}`}
              strokeWidth={1.75}
            />
            <span className="min-w-0">{toast.message}</span>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              aria-label="Dismiss notification"
              className="ml-1 grid size-4 shrink-0 place-items-center rounded text-zinc-500 hover:text-zinc-200"
            >
              <X className="size-3" strokeWidth={2} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
