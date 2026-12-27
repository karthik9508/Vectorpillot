import { create } from "zustand";
import type { BillingInterval } from "@/lib/billing/plans";
import type { BulkCodeKind } from "@/lib/editor/bulk-codes";

export type UpgradeReason = "plans" | "limit";

type UiState = {
  documentsOpen: boolean;
  pageSetupOpen: boolean;
  bulkCodesOpen: boolean;
  bulkCodesKind: BulkCodeKind | null;
  aiAgentOpen: boolean;
  fontsOpen: boolean;
  upgradeOpen: boolean;
  upgradeReason: UpgradeReason;
  upgradeInterval: BillingInterval | null;
  openDocuments: () => void;
  closeDocuments: () => void;
  openUpgrade: (
    reason?: UpgradeReason,
    interval?: BillingInterval | null,
  ) => void;
  closeUpgrade: () => void;
  openPageSetup: () => void;
  closePageSetup: () => void;
  openBulkCodes: (kind?: BulkCodeKind) => void;
  closeBulkCodes: () => void;
  openAiAgent: () => void;
  closeAiAgent: () => void;
  openFonts: () => void;
  closeFonts: () => void;
};

export const useUiStore = create<UiState>()((set) => ({
  documentsOpen: false,
  pageSetupOpen: false,
  bulkCodesOpen: false,
  bulkCodesKind: null,
  aiAgentOpen: false,
  fontsOpen: false,
  upgradeOpen: false,
  upgradeReason: "plans",
  upgradeInterval: null,
  openDocuments: () => set({ documentsOpen: true }),
  closeDocuments: () => set({ documentsOpen: false }),
  openUpgrade: (reason = "plans", interval = null) =>
    set({
      upgradeOpen: true,
      upgradeReason: reason,
      upgradeInterval: interval,
    }),
  closeUpgrade: () => set({ upgradeOpen: false }),
  openPageSetup: () => set({ pageSetupOpen: true }),
  closePageSetup: () => set({ pageSetupOpen: false }),
  openBulkCodes: (kind) =>
    set({ bulkCodesOpen: true, bulkCodesKind: kind ?? null }),
  closeBulkCodes: () => set({ bulkCodesOpen: false, bulkCodesKind: null }),
  openAiAgent: () => set({ aiAgentOpen: true }),
  closeAiAgent: () => set({ aiAgentOpen: false }),
  openFonts: () => set({ fontsOpen: true }),
  closeFonts: () => set({ fontsOpen: false }),
}));
