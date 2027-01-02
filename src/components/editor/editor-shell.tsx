"use client";

import { useEffect, type MouseEvent as ReactMouseEvent } from "react";
import type { AuthUser } from "@/lib/auth/types";
import type { BillingStatus } from "@/lib/billing/plans";
import { useBillingStore } from "@/lib/billing/store";
import {
  hasFreshInternalClipboard,
  hasUnsavedChanges,
  noteInternalClipboardCopy,
  noteWindowBlur,
  pasteClipboardImages,
  saveCurrentDocument,
} from "@/lib/documents/actions";
import { getClipboardImageFiles } from "@/lib/documents/clipboard-image";
import { ALIGN_SHORTCUT_KEY_TO_MODE } from "@/lib/editor/arrange";
import { initCustomFonts, useFontStore } from "@/lib/editor/fonts";
import { useEditorStore } from "@/lib/editor/store";
import { useContextMenuStore } from "@/lib/ui/context-menu";
import { toggleAppFullscreen } from "@/lib/ui/fullscreen";
import { useUiStore } from "@/lib/ui/store";
import { AiAgentDialog } from "./ai-agent-dialog";
import { BulkCodesDialog } from "./bulk-codes-dialog";
import { Canvas } from "./canvas";
import { ContextMenu } from "./context-menu";
import { DocumentsDialog } from "./documents-dialog";
import { FontsDialog } from "./fonts-dialog";
import { Inspector } from "./inspector";
import { PageSetupDialog } from "./page-setup-dialog";
import { StatusBar } from "./status-bar";
import { Toaster } from "./toaster";
import { ToolRail } from "./tool-rail";
import { Toolbar } from "./toolbar";
import { UpgradeDialog } from "./upgrade-dialog";

export function EditorShell({
  user,
  billing,
}: {
  user: AuthUser;
  billing: BillingStatus;
}) {
  useEditorShortcuts();
  useClipboardImagePaste();
  useUnsavedWarning();
  useCustomFonts();
  useBillingSync(billing);
  useUpgradeDeepLink();

  /**
   * The studio owns right-click: canvas, shapes and layers open the custom
   * context menu, other chrome suppresses the browser menu, and real text
   * fields keep the native menu for copy/paste.
   */
  const handleContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest("input, textarea, select, [contenteditable='true']")
    ) {
      return;
    }
    event.preventDefault();
    useContextMenuStore.getState().closeContextMenu();
  };

  return (
    <div
      className="flex h-dvh min-h-0 flex-col overflow-hidden bg-[#0b0d11] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] text-zinc-200"
      onContextMenu={handleContextMenu}
    >
      <Toolbar user={user} />
      <div className="flex min-h-0 flex-1">
        <ToolRail />
        <main className="relative min-w-0 flex-1">
          <Canvas />
        </main>
        <Inspector />
      </div>
      <StatusBar />
      <DocumentsDialog />
      <PageSetupDialog />
      <BulkCodesDialog />
      <AiAgentDialog />
      <FontsDialog />
      <UpgradeDialog />
      <ContextMenu />
      <Toaster />
    </div>
  );
}

/** Seeds the client billing store from the server-rendered plan status. */
function useBillingSync(billing: BillingStatus) {
  useEffect(() => {
    useBillingStore.getState().setStatus(billing);
  }, [billing]);
}

/** Opens the upgrade dialog when landing on `/editor?upgrade=monthly|yearly`. */
function useUpgradeDeepLink() {
  const openUpgrade = useUiStore((state) => state.openUpgrade);

  useEffect(() => {
    const url = new URL(window.location.href);
    const value = url.searchParams.get("upgrade")?.toLowerCase();
    if (!value) return;

    if (value === "monthly" || value === "yearly") {
      openUpgrade("plans", value);
    } else if (value === "1" || value === "true" || value === "pro") {
      openUpgrade("plans");
    } else {
      return;
    }

    url.searchParams.delete("upgrade");
    window.history.replaceState(
      {},
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, [openUpgrade]);
}

/** Loads browser-installed fonts and re-renders text when faces finish loading. */
function useCustomFonts() {
  useFontStore((state) => state.revision);

  useEffect(() => {
    void initCustomFonts();
  }, []);
}

function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT" ||
      target.isContentEditable)
  );
}

/**
 * Handles browser paste events outside text fields. Clipboard images are
 * converted into image layers with their original pixels, while in-app shape
 * copies still paste through the internal clipboard.
 */
function useClipboardImagePaste() {
  useEffect(() => {
    const unsubscribe = useEditorStore.subscribe((state, previous) => {
      if (state.clipboard && state.clipboard !== previous.clipboard) {
        noteInternalClipboardCopy();
      }
    });

    const onBlur = () => noteWindowBlur();
    const onPaste = (event: ClipboardEvent) => {
      if (isEditableTarget(event.target)) return;
      const data = event.clipboardData;
      if (!data) return;

      const images = getClipboardImageFiles(data);
      const state = useEditorStore.getState();
      const hasInternal = Boolean(
        state.clipboard && state.clipboard.shapes.length > 0,
      );

      if (images.length > 0 && !hasFreshInternalClipboard()) {
        event.preventDefault();
        void pasteClipboardImages(images);
        return;
      }

      if (hasInternal) {
        event.preventDefault();
        state.pasteClipboard();
      }
    };

    window.addEventListener("blur", onBlur);
    window.addEventListener("paste", onPaste);
    return () => {
      unsubscribe();
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("paste", onPaste);
    };
  }, []);
}

/** Warns before closing the tab when the design has unsaved edits. */
function useUnsavedWarning() {
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (hasUnsavedChanges()) {
        event.preventDefault();
        event.returnValue = "";
      }
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);
}

function useEditorShortcuts() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      if (mod && key === "s") {
        event.preventDefault();
        void saveCurrentDocument();
        return;
      }

      if (mod && key === "o") {
        event.preventDefault();
        useUiStore.getState().openDocuments();
        return;
      }

      if (isEditableTarget(event.target)) return;

      const state = useEditorStore.getState();

      if (mod && key === "z") {
        event.preventDefault();
        if (event.shiftKey) state.redo();
        else state.undo();
        return;
      }

      if (mod && key === "y") {
        event.preventDefault();
        state.redo();
        return;
      }

      if (mod && key === "a") {
        event.preventDefault();
        state.selectAll();
        return;
      }

      if (mod && key === "c") {
        if (state.selectedIds.length > 0) {
          event.preventDefault();
          state.copySelected();
        }
        return;
      }

      if (mod && key === "x") {
        if (state.selectedIds.length > 0) {
          event.preventDefault();
          state.cutSelected();
        }
        return;
      }

      if (mod && key === "d") {
        event.preventDefault();
        state.duplicateSelected();
        return;
      }

      if (mod && event.code === "BracketRight") {
        event.preventDefault();
        if (event.shiftKey) state.bringToFront();
        else state.bringForward();
        return;
      }

      if (mod && event.code === "BracketLeft") {
        event.preventDefault();
        if (event.shiftKey) state.sendToBack();
        else state.sendBackward();
        return;
      }

      if (mod && key === "g") {
        event.preventDefault();
        if (event.shiftKey) state.ungroupSelected();
        else state.groupSelected();
        return;
      }

      if (mod) return;

      // Alignment shortcuts take precedence over tool letters while layers are
      // selected (T/B/V still switch tools with nothing selected; C is align only).
      if (
        state.selectedIds.length > 0 &&
        !event.altKey &&
        Object.prototype.hasOwnProperty.call(ALIGN_SHORTCUT_KEY_TO_MODE, key)
      ) {
        const mode = ALIGN_SHORTCUT_KEY_TO_MODE[key];
        if (mode) {
          event.preventDefault();
          state.alignSelected(mode);
          return;
        }
      }

      switch (key) {
        case "v":
          state.setTool("select");
          break;
        case "h":
          state.setTool("hand");
          break;
        case "r":
          state.setTool("rect");
          break;
        case "o":
          state.setTool("ellipse");
          break;
        case "l":
          state.setTool("line");
          break;
        case "y":
          state.setTool("polygon");
          break;
        case "s":
          state.setTool("star");
          break;
        case "t":
          state.setTool("text");
          break;
        case "p":
          state.setTool("pen");
          break;
        case "n":
          state.setTool("pencil");
          break;
        case "b":
          state.setTool("barcode");
          break;
        case "q":
          state.setTool("qr");
          break;
        case "f":
          event.preventDefault();
          void toggleAppFullscreen();
          break;
        case "delete":
        case "backspace":
          if (state.selectedIds.length > 0) {
            event.preventDefault();
            state.deleteSelected();
          }
          break;
        case "escape":
          if (state.tool !== "select") state.setTool("select");
          else state.selectShape(null);
          break;
        case "0":
          event.preventDefault();
          state.fitView();
          break;
        case "1":
          event.preventDefault();
          state.actualSize();
          break;
        case "+":
        case "=":
          state.zoomIn();
          break;
        case "-":
          state.zoomOut();
          break;
        case "arrowleft":
          event.preventDefault();
          state.nudgeSelected(event.shiftKey ? -10 : -1, 0);
          break;
        case "arrowright":
          event.preventDefault();
          state.nudgeSelected(event.shiftKey ? 10 : 1, 0);
          break;
        case "arrowup":
          event.preventDefault();
          state.nudgeSelected(0, event.shiftKey ? -10 : -1);
          break;
        case "arrowdown":
          event.preventDefault();
          state.nudgeSelected(0, event.shiftKey ? 10 : 1);
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
