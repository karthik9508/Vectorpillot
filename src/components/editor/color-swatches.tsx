"use client";

import { Check } from "lucide-react";
import {
  DEFAULT_COLOR_PALETTE,
  normalizeSwatchHex,
} from "@/lib/editor/color-palette";

function isLightColor(hex: string): boolean {
  const red = parseInt(hex.slice(1, 3), 16);
  const green = parseInt(hex.slice(3, 5), 16);
  const blue = parseInt(hex.slice(5, 7), 16);
  const luminance = (0.299 * red + 0.587 * green + 0.114 * blue) / 255;
  return luminance > 0.68;
}

type ColorSwatchesProps = {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  /** Accessible group name, e.g. "Default background colors". */
  label?: string;
  size?: "sm" | "md";
  className?: string;
};

/** A compact grid of default colours that fills the field on click. */
export function ColorSwatches({
  value,
  onChange,
  disabled = false,
  label = "Default colors",
  size = "sm",
  className,
}: ColorSwatchesProps) {
  const current = normalizeSwatchHex(value);
  const buttonSize = size === "md" ? "size-5" : "size-4";
  const checkSize = size === "md" ? "size-3" : "size-2.5";

  return (
    <div
      role="group"
      aria-label={label}
      className={`flex flex-wrap items-center gap-1 ${className ?? ""}`}
    >
      {DEFAULT_COLOR_PALETTE.map((color) => {
        const active = current === color.hex;
        return (
          <button
            key={color.hex}
            type="button"
            title={`${color.name} ${color.hex}`}
            aria-label={`Use ${color.name} ${color.hex}`}
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onChange(color.hex)}
            className={`grid ${buttonSize} shrink-0 place-items-center rounded-md border transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff6b57]/70 disabled:pointer-events-none disabled:opacity-40 ${
              active
                ? "border-white ring-2 ring-[#ff6b57]/70"
                : "border-white/15"
            }`}
            style={{ backgroundColor: color.hex }}
          >
            {active && (
              <Check
                className={`${checkSize} ${
                  isLightColor(color.hex) ? "text-zinc-900" : "text-white"
                }`}
                strokeWidth={3}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
