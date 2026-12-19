"use client";

import { useEditorStore } from "@/lib/editor/store";

export function DocumentTitle() {
  const documentName = useEditorStore((state) => state.documentName);
  const setDocumentName = useEditorStore((state) => state.setDocumentName);
  const saveState = useEditorStore((state) => state.saveState);
  const revision = useEditorStore((state) => state.revision);
  const savedRevision = useEditorStore((state) => state.savedRevision);
  const lastSavedAt = useEditorStore((state) => state.lastSavedAt);
  const documentId = useEditorStore((state) => state.documentId);

  const dirty = revision !== savedRevision;

  let label = "Not saved yet";
  let dot = "bg-zinc-500";

  if (saveState === "saving") {
    label = "Saving…";
    dot = "bg-sky-400";
  } else if (saveState === "error") {
    label = "Save failed";
    dot = "bg-red-400";
  } else if (dirty) {
    label = "Unsaved changes";
    dot = "bg-amber-400";
  } else if (documentId) {
    label = "Saved";
    dot = "bg-emerald-400";
  }

  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <input
        value={documentName}
        onChange={(event) => setDocumentName(event.target.value)}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={() => {
          if (!documentName.trim()) setDocumentName("Untitled canvas");
        }}
        aria-label="Document name"
        spellCheck={false}
        className="w-36 min-w-0 truncate rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-zinc-100 outline-none transition-colors hover:border-white/10 focus:border-[#ff6b57]/60 focus:bg-white/[0.03] sm:w-48 lg:w-60"
      />

      <span
        title={
          lastSavedAt
            ? `Last saved ${new Date(lastSavedAt).toLocaleString()}`
            : "This document hasn't been saved yet"
        }
        className="inline-flex shrink-0 items-center gap-1.5 text-[10px] text-zinc-500"
      >
        <span className={`size-1.5 rounded-full ${dot}`} />
        <span className="hidden xl:inline">{label}</span>
      </span>
    </div>
  );
}
