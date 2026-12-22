"use client";

import { create } from "zustand";
import type { BillingStatus } from "./plans";

type BillingStoreState = {
  status: BillingStatus | null;
  setStatus: (status: BillingStatus | null) => void;
  refresh: () => Promise<BillingStatus | null>;
};

/**
 * Client-side cache of the signed-in account's plan and monthly export usage.
 * The server component seeds it from `getBillingStatus`, and every billing API
 * response refreshes it so the editor UI stays in sync.
 */
export const useBillingStore = create<BillingStoreState>()((set) => ({
  status: null,
  setStatus: (status) => set({ status }),
  refresh: async () => {
    try {
      const response = await fetch("/api/billing/status", {
        cache: "no-store",
      });
      if (!response.ok) return null;
      const next = (await response.json()) as BillingStatus;
      if (!next || typeof next !== "object" || !next.usage) return null;
      set({ status: next });
      return next;
    } catch {
      return null;
    }
  },
}));
