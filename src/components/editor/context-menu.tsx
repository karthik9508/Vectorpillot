"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BringToFront,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Frame,
  Group as GroupIcon,
  LayoutGrid,
  Maximize2,
  Redo2,
  Scan,
  Scissors,
  SendToBack,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  Ungroup,
  type LucideIcon,
} from "lucide-react";
import { pasteFromClipboard } from "@/lib/documents/actions";
import { useEditorStore } from "@/lib/editor/store";
import {
  EDIT_SHAPE_EVENT,
  useContextMenuStore,
} from "@/lib/ui/context-menu";
import { useUiStore } from "@/lib/ui/store";

type MenuAction = {
  label: string;
  icon: LucideIcon;
  shortcut?: string;
  disabled?: boolean;
  danger?: boolean;
  onSelect: () => void;
};

type MenuEntry = MenuAction | "separator";

const MENU_MARGIN = 8;

/**
 * App-level right-click menu for the studio. Replaces the browser context
 * menu on the canvas, shapes and layer rows with clipboard, ordering, group
 * and canvas actions.
 */
export function ContextMenu() {
  const menu = useContextMenuStore((state) => state.menu);
  const closeContextMenu = useContextMenuStore((state) => state.closeContextMenu);
  const shapes = useEditorStore((state) => state.shapes);
  const selectedIds = useEditorStore((state) => state.selectedIds);
  const clipboard = useEditorStore((state) => state.clipboard);
  const pastLength = useEditorStore((state) => state.past.length);
  const futureLength = useEditorStore((state) => state.future.length);
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ x: 0, y: 0 });

  useLayoutEffect(() => {
    if (!menu) return;
    const element = menuRef.current;
    if (!element) return;

    element.focus({ preventScroll: true });
    const rect = element.getBoundingClientRect();
    const maxX = Math.max(MENU_MARGIN, window.innerWidth - rect.width - MENU_MARGIN);
    const maxY = Math.max(MENU_MARGIN, window.innerHeight - rect.height - MENU_MARGIN);
    setPosition({
      x: Math.max(MENU_MARGIN, Math.min(menu.x, maxX)),
      y: Math.max(MENU_MARGIN, Math.min(menu.y, maxY)),
    });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;

    const onPointerDown = (event: PointerEvent) => {
      const element = menuRef.current;
      if (
        element &&
        event.target instanceof Node &&
        element.contains(event.target)
      ) {
        return;
      }
      closeContextMenu();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeContextMenu();
      }
    };

    const onDismiss = () => closeContextMenu();

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", onDismiss);
    window.addEventListener("resize", onDismiss);
    window.addEventListener("wheel", onDismiss, { passive: true });
    window.addEventListener("scroll", onDismiss, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", onDismiss);
      window.removeEventListener("resize", onDismiss);
      window.removeEventListener("wheel", onDismiss);
      window.removeEventListener("scroll", onDismiss, true);
    };
  }, [menu, closeContextMenu]);

  if (!menu) return null;

  const run = (action: () => void) => () => {
    closeContextMenu();
    action();
  };

  const selectedShapes = shapes.filter((shape) =>
    selectedIds.includes(shape.id),
  );
  const hasSelection = selectedShapes.length > 0;
  const editableShape =
    selectedShapes.length === 1 &&
    (selectedShapes[0].type === "text" ||
      selectedShapes[0].type === "barcode" ||
      selectedShapes[0].type === "qr")
      ? selectedShapes[0]
      : null;
  const hasInternalClipboard = Boolean(clipboard && clipboard.shapes.length > 0);
  const canReadSystemClipboard =
    typeof navigator !== "undefined" &&
    typeof navigator.clipboard?.read === "function";
  const canPaste = hasInternalClipboard || canReadSystemClipboard;

  const shapeEntries = (): MenuEntry[] => {
    const entries: MenuEntry[] = [
      {
        label: "Cut",
        icon: Scissors,
        shortcut: "Ctrl/⌘ X",
        disabled: !hasSelection,
        onSelect: run(() => useEditorStore.getState().cutSelected()),
      },
      {
        label: "Copy",
        icon: Copy,
        shortcut: "Ctrl/⌘ C",
        disabled: !hasSelection,
        onSelect: run(() => useEditorStore.getState().copySelected()),
      },
      {
        label: "Paste",
        icon: ClipboardPaste,
        shortcut: "Ctrl/⌘ V",
        disabled: !canPaste,
        onSelect: run(() => void pasteFromClipboard()),
      },
      {
        label: "Duplicate",
        icon: CopyPlus,
        shortcut: "Ctrl/⌘ D",
        disabled: !hasSelection,
        onSelect: run(() => useEditorStore.getState().duplicateSelected()),
      },
      {
        label: "Delete",
        icon: Trash2,
        shortcut: "Delete",
        disabled: !hasSelection,
        danger: true,
        onSelect: run(() => useEditorStore.getState().deleteSelected()),
      },
      "separator",
      {
        label: "Bring to front",
        icon: BringToFront,
        shortcut: "Ctrl/⌘ ⇧ ]",
        disabled: !hasSelection,
        onSelect: run(() => useEditorStore.getState().bringToFront()),
      },
      {
        label: "Bring forward",
        icon: ChevronUp,
        shortcut: "Ctrl/⌘ ]",
        disabled: !hasSelection,
        onSelect: run(() => useEditorStore.getState().bringForward()),
      },
      {
        label: "Send backward",
        icon: ChevronDown,
        shortcut: "Ctrl/⌘ [",
        disabled: !hasSelection,
        onSelect: run(() => useEditorStore.getState().sendBackward()),
      },
      {
        label: "Send to back",
        icon: SendToBack,
        shortcut: "Ctrl/⌘ ⇧ [",
        disabled: !hasSelection,
        onSelect: run(() => useEditorStore.getState().sendToBack()),
      },
      "separator",
      {
        label: "Group",
        icon: GroupIcon,
        shortcut: "Ctrl/⌘ G",
        disabled: selectedShapes.length < 2,
        onSelect: run(() => useEditorStore.getState().groupSelected()),
      },
      {
        label: "Ungroup",
        icon: Ungroup,
        shortcut: "Ctrl/⌘ ⇧ G",
        disabled: !selectedShapes.some((shape) => shape.groupId),
        onSelect: run(() => useEditorStore.getState().ungroupSelected()),
      },
    ];

    if (editableShape) {
      entries.push(
        "separator",
        {
          label: editableShape.type === "text" ? "Edit text" : "Edit code",
          icon: Type,
          shortcut: "Double-click",
          onSelect: run(() =>
            window.dispatchEvent(
              new CustomEvent(EDIT_SHAPE_EVENT, { detail: editableShape.id }),
            ),
          ),
        },
      );
    }

    return entries;
  };

  const canvasEntries = (): MenuEntry[] => {
    const ui = useUiStore.getState();
    return [
      {
        label: "Paste",
        icon: ClipboardPaste,
        shortcut: "Ctrl/⌘ V",
        disabled: !canPaste,
        onSelect: run(() => void pasteFromClipboard()),
      },
      {
        label: "Select all",
        icon: Copy,
        shortcut: "Ctrl/⌘ A",
        disabled: shapes.length === 0,
        onSelect: run(() => useEditorStore.getState().selectAll()),
      },
      "separator",
      {
        label: "Undo",
        icon: Undo2,
        shortcut: "Ctrl/⌘ Z",
        disabled: pastLength === 0,
        onSelect: run(() => useEditorStore.getState().undo()),
      },
      {
        label: "Redo",
        icon: Redo2,
        shortcut: "Ctrl/⌘ ⇧ Z",
        disabled: futureLength === 0,
        onSelect: run(() => useEditorStore.getState().redo()),
      },
      "separator",
      {
        label: "Fit artboard",
        icon: Maximize2,
        shortcut: "0",
        onSelect: run(() => useEditorStore.getState().fitView()),
      },
      {
        label: "Actual size",
        icon: Scan,
        shortcut: "1",
        onSelect: run(() => useEditorStore.getState().actualSize()),
      },
      {
        label: "Page setup…",
        icon: Frame,
        onSelect: run(() => ui.openPageSetup()),
      },
      {
        label: "AI design agent…",
        icon: Sparkles,
        onSelect: run(() => ui.openAiAgent()),
      },
      {
        label: "Bulk codes…",
        icon: LayoutGrid,
        onSelect: run(() => ui.openBulkCodes()),
      },
    ];
  };

  const entries = menu.target.kind === "canvas" ? canvasEntries() : shapeEntries();

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={
        menu.target.kind === "canvas" ? "Canvas actions" : "Selection actions"
      }
      tabIndex={-1}
      className="fixed z-[70] w-60 max-w-[calc(100vw-1rem)] rounded-xl border border-white/10 bg-[#151821]/95 p-1.5 text-xs text-zinc-200 shadow-2xl shadow-black/60 outline-none ring-1 ring-black/40 backdrop-blur-xl"
      style={{ left: position.x, top: position.y }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {entries.map((entry, index) =>
        entry === "separator" ? (
          <div
            key={`separator-${index}`}
            role="separator"
            className="my-1 h-px bg-white/[0.06]"
          />
        ) : (
          <MenuButton key={entry.label} item={entry} />
        ),
      )}
    </div>,
    document.body,
  );
}

function MenuButton({ item }: { item: MenuAction }) {
  const Icon = item.icon;

  return (
    <button
      type="button"
      role="menuitem"
      disabled={item.disabled}
      onClick={item.onSelect}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[12px] outline-none transition-colors disabled:pointer-events-none disabled:opacity-35 ${
        item.danger
          ? "text-red-300 hover:bg-red-500/15 hover:text-red-200 focus-visible:bg-red-500/15"
          : "text-zinc-300 hover:bg-white/[0.07] hover:text-white focus-visible:bg-white/[0.07] focus-visible:text-white"
      }`}
    >
      <Icon
        className={`size-3.5 shrink-0 ${
          item.danger ? "text-red-400" : "text-zinc-500"
        }`}
        strokeWidth={1.75}
      />
      <span className="truncate">{item.label}</span>
      {item.shortcut && (
        <span className="ml-auto shrink-0 pl-5 font-sans text-[10px] tabular-nums text-zinc-600">
          {item.shortcut}
        </span>
      )}
    </button>
  );
}
