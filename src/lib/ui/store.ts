import { create } from "zustand";

type UiState = {
  documentsOpen: boolean;
  pageSetupOpen: boolean;
  bulkCodesOpen: boolean;
  aiAgentOpen: boolean;
  fontsOpen: boolean;
  openDocuments: () => void;
  closeDocuments: () => void;
  openPageSetup: () => void;
  closePageSetup: () => void;
  openBulkCodes: () => void;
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
  aiAgentOpen: false,
  fontsOpen: false,
  openDocuments: () => set({ documentsOpen: true }),
  closeDocuments: () => set({ documentsOpen: false }),
  openPageSetup: () => set({ pageSetupOpen: true }),
  closePageSetup: () => set({ pageSetupOpen: false }),
  openBulkCodes: () => set({ bulkCodesOpen: true }),
  closeBulkCodes: () => set({ bulkCodesOpen: false }),
  openAiAgent: () => set({ aiAgentOpen: true }),
  closeAiAgent: () => set({ aiAgentOpen: false }),
  openFonts: () => set({ fontsOpen: true }),
  closeFonts: () => set({ fontsOpen: false }),
}));
