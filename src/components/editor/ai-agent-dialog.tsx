"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  History,
  Loader2,
  Pencil,
  Play,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import { actionKind, applyAgentPlan } from "@/lib/ai/executor";
import { buildAgentContext } from "@/lib/ai/context";
import { createLocalPlan } from "@/lib/ai/planner";
import { inferDesignBrief } from "@/lib/ai/planner-design";
import type { DesignBrief } from "@/lib/ai/brief";
import {
  MAX_PROMPT_LENGTH,
  type AgentAction,
  type AgentApplyOutcome,
  type AgentImageProviderInfo,
  type AgentPlan,
  type AgentPlanResponse,
  type AgentPlanTelemetry,
  type AgentProviderInfo,
  type AgentStatusResponse,
  type AgentTaskResult,
  type AgentVariationSummary,
} from "@/lib/ai/types";
import { useEditorStore } from "@/lib/editor/store";
import { useToastStore } from "@/lib/ui/toast";
import { useUiStore } from "@/lib/ui/store";
import {
  AiNeedsForm,
  AI_NEEDS_FORM_ID,
  type AiNeedsApproval,
} from "./ai-needs-form";
import {
  AiTaskEditor,
  describeTaskAction,
  hasEditableTaskFields,
} from "./ai-task-editor";

const HISTORY_KEY = "vectorpilot:ai-history";
const MAX_HISTORY = 5;
const PIPELINE_PROGRESS = [
  "Analysing intent",
  "Classifying category",
  "Building brief",
  "Choosing creative direction",
  "Structuring content",
  "Planning layout",
  "Selecting assets",
  "Generating editable layers",
  "Validating quality",
  "Finalising concepts",
];
const EXAMPLE_CHIPS = [
  "Create a VectorPilot launch poster with the title “Launch Day” and a QR code",
  "Design a dark blue square social post for a summer sale with a “Shop now” button",
  "Make a wedding invitation with the title “Maya & Arjun” in cream and serif type",
  "Create a business card for Jane Doe, Creative Director, with email jane@studio.com",
  "Create a restaurant menu for Cafe Mocha with Masala Dosa ₹120, Filter Coffee ₹80 and Idli ₹60",
  "Design a certificate of achievement for Priya in a gold decorative border",
  "Create a Diwali festival flyer with 30% off and a QR code",
  "Add a red rectangle 320x180 at 100, 120, then duplicate it to the right with a 40px gap",
  "Center the title on the page and bring the card to the front",
  "Align the selected layers to the top and make them blue",
  "Add a 6-point star 180x180 in gold and a hexagon 220x220 with a navy outline",
  "Trace the selected image with 6 colors and high detail",
];

function readHistory(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .slice(0, MAX_HISTORY);
  } catch {
    return [];
  }
}

function writeHistory(entries: string[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(entries));
  } catch {
    // History is a convenience only.
  }
}

function actionLabel(type: ReturnType<typeof actionKind>): string {
  switch (type) {
    case "create-rect":
      return "Rectangle";
    case "create-ellipse":
      return "Ellipse";
    case "create-line":
      return "Line";
    case "create-polygon":
      return "Polygon";
    case "create-star":
      return "Star";
    case "create-path":
      return "Path";
    case "create-text":
      return "Text";
    case "create-qr":
      return "QR code";
    case "create-barcode":
      return "Barcode";
    case "create-image":
      return "Image";
    case "create-bulk-codes":
      return "Bulk codes";
    case "trace-image":
      return "Trace";
    case "update-target":
      return "Edit";
    case "delete-target":
      return "Delete";
    case "duplicate-target":
      return "Duplicate";
    case "move-target":
      return "Move";
    case "align":
      return "Align";
    case "distribute":
      return "Distribute";
    case "reorder-target":
      return "Order";
    case "group":
      return "Group";
    case "ungroup":
      return "Ungroup";
    case "select":
      return "Select";
    case "set-page":
      return "Page";
    case "rename-document":
      return "Document";
    case "add-page":
    case "duplicate-page":
    case "delete-page":
    case "rename-page":
    case "move-page":
    case "select-page":
      return "Pages";
    case "viewport":
    case "pan-viewport":
      return "Viewport";
    case "select-all":
    case "deselect":
      return "Selection";
    case "copy-selection":
    case "cut-selection":
    case "paste-clipboard":
      return "Clipboard";
    case "set-preferences":
      return "Workspace";
  }
}

export function AiAgentDialog() {
  const open = useUiStore((state) => state.aiAgentOpen);
  if (!open) return null;
  return <DialogBody />;
}

function DialogBody() {
  const close = useUiStore((state) => state.closeAiAgent);
  const pushToast = useToastStore((state) => state.push);

  const documentName = useEditorStore((state) => state.documentName);
  const artboard = useEditorStore((state) => state.artboard);
  const shapeCount = useEditorStore((state) => state.shapes.length);
  const selectedIds = useEditorStore((state) => state.selectedIds);

  const [prompt, setPrompt] = useState("");
  const [needs, setNeeds] = useState<{
    id: number;
    prompt: string;
    brief: DesignBrief | null;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [plan, setPlan] = useState<AgentPlan | null>(null);
  const [variations, setVariations] = useState<AgentVariationSummary[]>([]);
  const [activeVariationId, setActiveVariationId] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<AgentPlanTelemetry | null>(null);
  const [progressIndex, setProgressIndex] = useState(0);
  const [provider, setProvider] = useState<AgentProviderInfo>({
    mode: "local",
    model: null,
  });
  const [imageProvider, setImageProvider] = useState<AgentImageProviderInfo>({
    mode: "none",
    model: null,
  });
  const [fallback, setFallback] = useState(false);
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);
  const [autoApply, setAutoApply] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<AgentApplyOutcome | null>(null);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editedTaskIds, setEditedTaskIds] = useState<string[]>([]);
  const [history, setHistory] = useState<string[]>(() => readHistory());
  const [statusLoading, setStatusLoading] = useState(true);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const requestIdRef = useRef(0);
  const needsIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const appliedRevertRef = useRef<{
    past: unknown;
    revision: number;
    canUndo: boolean;
  } | null>(null);

  const closeDialog = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    requestIdRef.current += 1;
    close();
  };

  useEffect(() => {
    if (!loading || plan) return;
    const timer = window.setInterval(() => {
      setProgressIndex((index) =>
        Math.min(PIPELINE_PROGRESS.length - 1, index + 1),
      );
    }, 420);
    return () => window.clearInterval(timer);
  }, [loading, plan]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fetch("/api/ai/status", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Status unavailable");
        const payload = (await response.json()) as AgentStatusResponse;
        if (!active) return;
        if (payload?.provider?.mode === "model") {
          setProvider(payload.provider);
        }
        if (payload?.image?.mode === "image") {
          setImageProvider(payload.image);
        }
      })
      .catch(() => {
        // Keep the local indicator when status can't be read.
      })
      .finally(() => {
        if (active) setStatusLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeDialog();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const resultById = useMemo(() => {
    const map = new Map<string, AgentTaskResult>();
    for (const result of outcome?.results ?? []) map.set(result.taskId, result);
    return map;
  }, [outcome]);

  const resetPlan = () => {
    setPlan(null);
    setVariations([]);
    setActiveVariationId(null);
    setTelemetry(null);
    setOutcome(null);
    setError(null);
    setFallback(false);
    setFallbackReason(null);
    setEditingTaskId(null);
    setEditedTaskIds([]);
    appliedRevertRef.current = null;
  };

  const cancelPending = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    requestIdRef.current += 1;
    setLoading(false);
  };

  const selectVariation = (id: string) => {
    if (outcome || loading) return;
    const variant = variations.find((item) => item.id === id);
    if (!variant) return;
    setActiveVariationId(id);
    setPlan(variant.plan);
    setEditingTaskId(null);
    setEditedTaskIds([]);
  };

  const updatePrompt = (value: string) => {
    setPrompt(value);
    if (plan || outcome) resetPlan();
  };

  const reviewNeeds = () => {
    const value = prompt.trim();
    if (!value || loading) return;
    if (value.length > MAX_PROMPT_LENGTH) {
      setError(`Keep the prompt under ${MAX_PROMPT_LENGTH} characters.`);
      return;
    }
    const brief = inferDesignBrief(value);
    needsIdRef.current += 1;
    resetPlan();
    setNeeds({
      id: needsIdRef.current,
      prompt: value,
      brief,
    });
  };

  const rememberPrompt = (value: string) => {
    const trimmed = value.trim().slice(0, MAX_PROMPT_LENGTH);
    if (!trimmed) return;
    const next = [trimmed, ...history.filter((item) => item !== trimmed)].slice(
      0,
      MAX_HISTORY,
    );
    setHistory(next);
    writeHistory(next);
  };

  const applyPlanTasks = async (
    target: AgentPlan,
  ): Promise<AgentApplyOutcome | null> => {
    if (target.tasks.length === 0) return null;
    const before = useEditorStore.getState();
    const pastBefore = before.past;
    const result = await applyAgentPlan(target);
    const after = useEditorStore.getState();
    // Remember whether the plan created its own undo checkpoint so task edits
    // can revert it safely, but only while it is still the latest change.
    appliedRevertRef.current =
      result.applied > 0
        ? {
            past: after.past,
            revision: after.revision,
            canUndo: after.past !== pastBefore && after.past.length > 0,
          }
        : null;
    setOutcome(result);
    setEditingTaskId(null);
    if (result.applied > 0 && result.failed === 0) {
      pushToast(
        `Applied ${result.applied} AI ${result.applied === 1 ? "task" : "tasks"}`,
        "success",
      );
    } else if (result.applied > 0) {
      pushToast(
        `Applied ${result.applied} tasks, ${result.failed} failed`,
        "info",
      );
    } else if (result.failed > 0) {
      pushToast("The AI plan could not be applied", "error");
    }
    return result;
  };

  const startEditTask = (taskId: string) => {
    if (outcome) {
      const revert = appliedRevertRef.current;
      if (revert?.canUndo) {
        const current = useEditorStore.getState();
        if (
          current.past !== revert.past ||
          current.revision !== revert.revision
        ) {
          pushToast(
            "The workspace changed after this plan was applied. Undo those changes first, or regenerate with auto-apply off.",
            "error",
          );
          return;
        }
        current.undo();
        pushToast(
          "Reverted the applied design so you can edit tasks. Apply plan to add it again.",
          "info",
        );
      }
      appliedRevertRef.current = null;
      setOutcome(null);
    }
    setEditingTaskId(taskId);
  };

  const saveTaskEdit = (taskId: string, action: AgentAction) => {
    setPlan((current) =>
      current
        ? {
            ...current,
            tasks: current.tasks.map((task) =>
              task.id === taskId ? { ...task, action } : task,
            ),
          }
        : current,
    );
    setVariations((current) =>
      current.map((variant) =>
        variant.id === activeVariationId
          ? {
              ...variant,
              plan: {
                ...variant.plan,
                tasks: variant.plan.tasks.map((task) =>
                  task.id === taskId ? { ...task, action } : task,
                ),
              },
            }
          : variant,
      ),
    );
    setEditedTaskIds((current) =>
      current.includes(taskId) ? current : [...current, taskId],
    );
    setEditingTaskId(null);
  };

  const generate = async (approval: AiNeedsApproval) => {
    const value = approval.prompt.trim();
    const brief = approval.brief;
    const requestedVariations = approval.variations ?? 1;
    if (!value || loading) return;
    if (value.length > MAX_PROMPT_LENGTH) {
      setError(`Keep the prompt under ${MAX_PROMPT_LENGTH} characters.`);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    const shouldAutoApply = autoApply;
    setLoading(true);
    setProgressIndex(0);
    setError(null);
    setOutcome(null);
    setPlan(null);
    setVariations([]);
    setActiveVariationId(null);
    setTelemetry(null);
    setFallback(false);
    setFallbackReason(null);
    setEditingTaskId(null);
    setEditedTaskIds([]);
    appliedRevertRef.current = null;

    const state = useEditorStore.getState();
    const context = buildAgentContext({
      documentName: state.documentName,
      artboard: state.artboard,
      shapes: state.shapes,
      selectedIds: state.selectedIds,
      groups: state.groups,
      pages: state.pages,
      activePageId: state.activePageId,
    });

    try {
      const response = await fetch("/api/ai/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: value,
          context,
          variations: requestedVariations,
          ...(brief ? { brief } : {}),
        }),
        signal: controller.signal,
      });
      const payload: unknown = await response.json().catch(() => null);
      if (requestId !== requestIdRef.current || controller.signal.aborted) return;

      if (!response.ok) {
        const message =
          typeof (payload as { error?: unknown } | null)?.error === "string"
            ? (payload as { error: string }).error
            : "The planner could not build a plan.";
        setError(message);
        return;
      }

      const data = payload as AgentPlanResponse;
      if (!data?.plan || !Array.isArray(data.plan.tasks)) {
        setError("The planner returned an unexpected response.");
        return;
      }
      const returnedVariations = Array.isArray(data.variations)
        ? data.variations
        : [];
      setVariations(returnedVariations);
      setActiveVariationId(
        data.plan.variationId ?? returnedVariations[0]?.id ?? null,
      );
      setTelemetry(data.telemetry ?? null);
      setPlan(data.plan);
      setNeeds(null);
      if (data.provider) setProvider(data.provider);
      setFallback(Boolean(data.fallback));
      setFallbackReason(data.fallbackReason ?? null);
      rememberPrompt(value);
      const reviewConcepts = returnedVariations.length > 1;
      if (data.plan.tasks.length === 0) {
        pushToast("No matching design tasks found", "info");
      } else if (reviewConcepts) {
        pushToast(
          `${returnedVariations.length} design concepts are ready — pick one and apply`,
          "info",
        );
      } else if (shouldAutoApply) {
        const result = await applyPlanTasks(data.plan);
        if (requestId !== requestIdRef.current) return;
        if (result && result.applied > 0 && result.failed === 0) closeDialog();
      }
    } catch (error) {
      if (
        requestId !== requestIdRef.current ||
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === "AbortError")
      ) {
        return;
      }
      // Keep the agent useful even if the local API route is unreachable.
      const localPlan = createLocalPlan(value, context, brief);
      const fallbackPlan: AgentPlan = {
        ...localPlan,
        notes: [
          "The planner service was unreachable, so the built-in planner handled this request.",
          ...(localPlan.notes ?? []),
        ].slice(0, 8),
      };
      setPlan(fallbackPlan);
      setVariations([]);
      setActiveVariationId(null);
      setTelemetry(null);
      setNeeds(null);
      setProvider({ mode: "local", model: null });
      setFallback(true);
      setFallbackReason(
        "Could not reach the planner service. Check that the server is running.",
      );
      rememberPrompt(value);
      if (shouldAutoApply && fallbackPlan.tasks.length > 0) {
        const result = await applyPlanTasks(fallbackPlan);
        if (requestId !== requestIdRef.current) return;
        if (result && result.applied > 0 && result.failed === 0) closeDialog();
      }
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const applyPlan = async () => {
    if (!plan || plan.tasks.length === 0 || loading || outcome) return;
    setLoading(true);
    try {
      const result = await applyPlanTasks(plan);
      if (result && result.applied > 0 && result.failed === 0) closeDialog();
    } finally {
      setLoading(false);
    }
  };

  const applyExample = (example: string) => {
    updatePrompt(example);
    textareaRef.current?.focus();
  };

  const providerLabel = statusLoading
    ? "Checking planner…"
    : provider.mode === "model" && provider.model
      ? `Model · ${provider.model}`
      : "Built-in local planner";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onPointerDown={closeDialog}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") closeDialog();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-agent-title"
        onPointerDown={(event) => event.stopPropagation()}
        className="flex max-h-[min(860px,calc(100dvh-2rem))] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#14161c] shadow-2xl shadow-black/60"
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-white/5 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#ff6b57]/10 text-[#ff8f7f]">
              <Sparkles className="size-4" strokeWidth={1.75} />
            </div>
            <div>
              <h2
                id="ai-agent-title"
                className="text-sm font-semibold text-zinc-100"
              >
                AI design agent
              </h2>
              <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
                Describe a design or edit, confirm the needs, then generate
                editable layers. Approved designs apply as one undo step and
                close this window.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeDialog}
            aria-label="Close AI design agent"
            className="grid size-7 shrink-0 place-items-center rounded-lg text-zinc-500 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="size-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="mb-3 flex flex-wrap items-center gap-2 text-[10px]">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-medium ${
                provider.mode === "model"
                  ? "border-sky-400/20 bg-sky-400/10 text-sky-200"
                  : "border-white/10 bg-white/[0.04] text-zinc-400"
              }`}
            >
              <span
                className={`size-1.5 rounded-full ${
                  provider.mode === "model" ? "bg-sky-300" : "bg-[#ff8f7f]"
                }`}
              />
              {providerLabel}
            </span>
            {imageProvider.mode === "image" && imageProvider.model && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/20 bg-amber-400/10 px-2 py-0.5 font-medium text-amber-200">
                <span className="size-1.5 rounded-full bg-amber-300" />
                Images · {imageProvider.model}
              </span>
            )}
            <span className="rounded-full border border-white/5 bg-white/[0.02] px-2 py-0.5 text-zinc-500">
              {documentName} · {artboard.width} × {artboard.height} px ·{" "}
              {shapeCount} {shapeCount === 1 ? "layer" : "layers"}
            </span>
            {selectedIds.length > 0 && (
              <span className="rounded-full border border-white/5 bg-white/[0.02] px-2 py-0.5 text-zinc-500">
                {selectedIds.length} selected
              </span>
            )}
          </div>

          {loading && !plan && (
            <div className="mb-3 rounded-xl border border-[#ff6b57]/20 bg-[#ff6b57]/[0.04] p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#ffb3a8]">
                  <Loader2 className="size-3.5 animate-spin" strokeWidth={2} />
                  Building editable design layers…
                </p>
                <button
                  type="button"
                  onClick={cancelPending}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 text-[10px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white"
                >
                  <X className="size-3" strokeWidth={2} />
                  Cancel
                </button>
              </div>
              <ul className="mt-2 grid gap-1 text-[10px] sm:grid-cols-2">
                {PIPELINE_PROGRESS.map((label, index) => {
                  const state =
                    index < progressIndex
                      ? "done"
                      : index === progressIndex
                        ? "active"
                        : "pending";
                  return (
                    <li
                      key={label}
                      className={`flex items-center gap-1.5 ${
                        state === "done"
                          ? "text-zinc-400"
                          : state === "active"
                            ? "text-[#ffb3a8]"
                            : "text-zinc-600"
                      }`}
                    >
                      {state === "done" ? (
                        <Check className="size-3 shrink-0 text-emerald-300" strokeWidth={2} />
                      ) : state === "active" ? (
                        <Loader2 className="size-3 shrink-0 animate-spin" strokeWidth={2} />
                      ) : (
                        <span className="size-3 shrink-0 rounded-full border border-white/10" />
                      )}
                      {label}
                    </li>
                  );
                })}
              </ul>
              <p className="mt-2 text-[10px] leading-relaxed text-zinc-500">
                The current document stays untouched until you approve a finished plan. Cancel keeps your workspace as it is.
              </p>
            </div>
          )}

          {needs ? (
            <AiNeedsForm
              key={needs.id}
              prompt={needs.prompt}
              brief={needs.brief}
              loading={loading}
              error={error}
              selectedCount={selectedIds.length}
              shapeCount={shapeCount}
              onEdit={() => {
                if (error) setError(null);
              }}
              onSubmit={(approval) => void generate(approval)}
            />
          ) : (
            <>
          <label
            htmlFor="ai-agent-prompt"
            className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500"
          >
            Prompt
          </label>
          <textarea
            id="ai-agent-prompt"
            ref={textareaRef}
            value={prompt}
            onChange={(event) => updatePrompt(event.target.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault();
                reviewNeeds();
              }
            }}
            maxLength={MAX_PROMPT_LENGTH}
            rows={3}
            placeholder="e.g. Create a VectorPilot launch poster with the title “Launch Day”, a subtitle, a “Get started” button and a QR code — or edit the current canvas, like “Align the title to the right and send the card to the back”"
            className="mt-1.5 w-full resize-y rounded-xl border border-white/10 bg-[#0f1115] px-3 py-2.5 text-xs leading-relaxed text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-[#ff6b57]/50"
          />
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-zinc-600">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-zinc-400">
                <input
                  type="checkbox"
                  checked={autoApply}
                  onChange={(event) => setAutoApply(event.target.checked)}
                  disabled={loading}
                  className="size-3 accent-[#ff6b57]"
                />
                Apply and close after generating
              </label>
              <span>
                Ctrl/⌘ + Enter · {prompt.length}/{MAX_PROMPT_LENGTH}
              </span>
            </div>
            <button
              type="button"
              disabled={!prompt.trim() || loading}
              onClick={reviewNeeds}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#ff6b57] px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#ff7d6b] disabled:pointer-events-none disabled:opacity-40"
            >
              <Sparkles className="size-3.5" strokeWidth={2} />
              {plan ? "Review changes" : "Review design needs"}
            </button>
          </div>

          {error && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-400/20 bg-red-400/10 p-3 text-[11px] leading-relaxed text-red-200">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} />
              <span>{error}</span>
            </div>
          )}

          {fallback && fallbackReason && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-400/20 bg-amber-400/10 p-3 text-[11px] leading-relaxed text-amber-100">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} />
              <span>
                {fallbackReason} The built-in planner handled this request
                instead.
              </span>
            </div>
          )}

          {!plan && !loading && (
            <div className="mt-4 space-y-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                  Try an example
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {EXAMPLE_CHIPS.map((example) => (
                    <button
                      key={example}
                      type="button"
                      onClick={() => applyExample(example)}
                      className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-left text-[10px] leading-snug text-zinc-400 transition-colors hover:border-[#ff6b57]/40 hover:bg-[#ff6b57]/10 hover:text-zinc-200"
                    >
                      {example}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                  What the agent can do
                </p>
                <ul className="mt-2 grid gap-1.5 text-[11px] leading-relaxed text-zinc-500 sm:grid-cols-2">
                  <li>• Compose posters, flyers, social posts, stories, banners, invitations, menus, certificates, labels, packaging, product ads, announcements and cards.</li>
                  <li>• Use 10 styles, measured typography, contrast-safe palettes and 9 layout archetypes — including Tamil and English copy.</li>
                  <li>• Generate up to 3 distinct design concepts and validate every plan before applying.</li>
                  <li>• Add or edit text, rectangles, ellipses, lines, paths, QR codes and barcodes.</li>
                  <li>• Generate one minimalist AI image when asked for a photo, illustration or artwork.</li>
                  <li>• Restyle, move, resize, rename, align, group, duplicate or delete layers.</li>
                </ul>
                <p className="mt-2 text-[10px] leading-relaxed text-zinc-600">
                  Everything is added as normal editable layers. Set
                  VECTORPILOT_AI_API_KEY on the server (and restart) to use an
                  OpenAI-compatible AI model; without a key, the deterministic
                  built-in planner handles prompts locally. AI image layers
                  need an OpenAI image key in VECTORPILOT_IMAGE_API_KEY.
                </p>
              </div>

              {history.length > 0 && (
                <div>
                  <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                    <History className="size-3" strokeWidth={1.75} />
                    Recent prompts
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {history.map((entry) => (
                      <button
                        key={entry}
                        type="button"
                        onClick={() => updatePrompt(entry)}
                        title={entry}
                        className="max-w-full truncate rounded-lg border border-white/5 bg-white/[0.02] px-2.5 py-1.5 text-[10px] text-zinc-500 transition-colors hover:border-white/10 hover:text-zinc-200"
                      >
                        {entry}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {plan && (
            <div className="mt-4 space-y-3">
              <div className="rounded-xl border border-white/5 bg-white/[0.03] p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-zinc-200">
                      {plan.summary}
                    </p>
                    <p className="mt-0.5 text-[10px] text-zinc-500">
                      {plan.tasks.length}{" "}
                      {plan.tasks.length === 1 ? "task" : "tasks"} ·{" "}
                      {fallback
                        ? "built-in planner fallback"
                        : plan.source === "model"
                          ? `model plan${provider.model ? ` (${provider.model})` : ""}`
                          : "built-in local planner"}
                    </p>
                  </div>
                  {outcome ? (
                    <span className="rounded-full bg-emerald-400/10 px-2 py-0.5 text-[9px] font-medium uppercase tracking-wide text-emerald-300">
                      {outcome.applied} applied
                      {outcome.failed > 0 ? ` · ${outcome.failed} failed` : ""}
                    </span>
                  ) : (
                    <span className="rounded-full bg-[#ff6b57]/10 px-2 py-0.5 text-[9px] font-medium uppercase tracking-wide text-[#ff9a8c]">
                      {editedTaskIds.length > 0 ? "Edited" : "Review"}
                    </span>
                  )}
                </div>
                {plan.notes && plan.notes.length > 0 && (
                  <ul className="mt-2 space-y-1 border-t border-white/5 pt-2 text-[10px] leading-relaxed text-zinc-500">
                    {plan.notes.map((note) => (
                      <li key={note}>• {note}</li>
                    ))}
                  </ul>
                )}
                {plan.quality && (
                  <div className="mt-2 border-t border-white/5 pt-2">
                    <div className="flex flex-wrap items-center gap-2 text-[10px]">
                      <span
                        className={`rounded-full px-2 py-0.5 font-medium ${
                          plan.quality.valid
                            ? "bg-emerald-400/10 text-emerald-300"
                            : "bg-amber-400/10 text-amber-200"
                        }`}
                      >
                        Quality {plan.quality.score}/100
                      </span>
                      <span className="text-zinc-500">
                        {plan.quality.metrics.textLayers} text layer
                        {plan.quality.metrics.textLayers === 1 ? "" : "s"} ·{" "}
                        {plan.quality.metrics.errors} error
                        {plan.quality.metrics.errors === 1 ? "" : "s"} ·{" "}
                        {plan.quality.metrics.warnings} warning
                        {plan.quality.metrics.warnings === 1 ? "" : "s"}
                        {plan.quality.metrics.minContrast !== null
                          ? ` · min contrast ${plan.quality.metrics.minContrast.toFixed(2)}:1`
                          : ""}
                      </span>
                      {plan.quality.reviewerUsed && (
                        <span className="rounded-full border border-sky-400/20 bg-sky-400/10 px-2 py-0.5 font-medium text-sky-200">
                          AI reviewed
                        </span>
                      )}
                    </div>
                    {plan.quality.issues.length > 0 && (
                      <ul className="mt-2 space-y-1">
                        {plan.quality.issues.slice(0, 6).map((issue, index) => (
                          <li
                            key={`${issue.code}-${index}`}
                            className="flex items-start gap-1.5 text-[10px] leading-relaxed"
                          >
                            <span
                              className={`mt-px shrink-0 rounded px-1 py-0.5 text-[8px] font-semibold uppercase tracking-wide ${
                                issue.severity === "error"
                                  ? "bg-red-400/10 text-red-300"
                                  : issue.severity === "warning"
                                    ? "bg-amber-400/10 text-amber-200"
                                    : "bg-white/[0.06] text-zinc-400"
                              }`}
                            >
                              {issue.severity === "error"
                                ? "Error"
                                : issue.severity === "warning"
                                  ? "Review"
                                  : "Info"}
                            </span>
                            <span className="text-zinc-400">
                              {issue.message}
                              {issue.suggestion ? ` — ${issue.suggestion}` : ""}
                              {issue.autoFixed ? " (auto-fixed)" : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {plan.quality.corrections.length > 0 && (
                      <details className="mt-1.5 text-[10px] text-zinc-500">
                        <summary className="cursor-pointer select-none hover:text-zinc-300">
                          Automatic corrections ({plan.quality.corrections.length})
                        </summary>
                        <ul className="mt-1 space-y-0.5 pl-3">
                          {plan.quality.corrections.map((correction, index) => (
                            <li key={`${correction}-${index}`}>• {correction}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                )}
                {plan.stages && plan.stages.length > 0 && (
                  <details className="mt-2 text-[10px] text-zinc-500">
                    <summary className="cursor-pointer select-none hover:text-zinc-300">
                      Pipeline stages ({plan.stages.length})
                    </summary>
                    <ul className="mt-1.5 grid gap-1 sm:grid-cols-2">
                      {plan.stages.map((item) => (
                        <li key={`${item.id}-${item.label}`} className="leading-relaxed">
                          <span
                            className={
                              item.status === "warning"
                                ? "text-amber-300"
                                : item.status === "skipped"
                                  ? "text-zinc-600"
                                  : "text-emerald-300"
                            }
                          >
                            {item.status === "warning"
                              ? "!"
                              : item.status === "skipped"
                                ? "–"
                                : "✓"}
                          </span>{" "}
                          {item.label}
                          {item.detail ? (
                            <span className="text-zinc-600"> — {item.detail}</span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {telemetry && (
                  <p className="mt-1.5 text-[10px] text-zinc-600">
                    {telemetry.latencyMs} ms · {telemetry.apiCalls} AI call
                    {telemetry.apiCalls === 1 ? "" : "s"} ·{" "}
                    {telemetry.variationsReturned} concept
                    {telemetry.variationsReturned === 1 ? "" : "s"}
                    {telemetry.cached ? " · cached" : ""}
                    {telemetry.estimatedCostUsd
                      ? ` · est. $${telemetry.estimatedCostUsd}`
                      : ""}
                  </p>
                )}
              </div>

              {variations.length > 1 && (
                <div className="rounded-xl border border-white/5 bg-white/[0.02] p-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                    Design concepts · pick one to apply
                  </p>
                  <div className="mt-1.5 grid gap-1.5 sm:grid-cols-3">
                    {variations.map((variant, index) => {
                      const active = variant.id === activeVariationId;
                      return (
                        <button
                          key={variant.id}
                          type="button"
                          disabled={Boolean(outcome) || loading}
                          aria-pressed={active}
                          onClick={() => selectVariation(variant.id)}
                          className={`rounded-lg border px-2.5 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                            active
                              ? "border-[#ff6b57]/50 bg-[#ff6b57]/10"
                              : "border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]"
                          }`}
                        >
                          <span className="flex items-center justify-between gap-1 text-[11px] font-medium text-zinc-200">
                            <span>
                              {index + 1}. {variant.name}
                            </span>
                            {active && (
                              <Check
                                className="size-3 shrink-0 text-[#ff9a8c]"
                                strokeWidth={2}
                              />
                            )}
                          </span>
                          <span className="mt-0.5 block text-[10px] leading-snug text-zinc-500">
                            {variant.description}
                          </span>
                          <span className="mt-1 block text-[9px] text-zinc-600">
                            {variant.plan.tasks.length} layers · quality{" "}
                            {variant.quality.score}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {plan.tasks.length === 0 ? (
                <div className="rounded-xl border border-white/5 bg-white/[0.02] p-4 text-center text-[11px] text-zinc-500">
                  Nothing to apply yet. Try rephrasing and planning again.
                </div>
              ) : (
                <ol className="space-y-1.5">
                  {plan.tasks.map((task, index) => {
                    const result = resultById.get(task.id);
                    const editing = editingTaskId === task.id;
                    const edited = editedTaskIds.includes(task.id);
                    const detail = edited
                      ? describeTaskAction(task.action)
                      : task.detail;
                    return (
                      <li
                        key={task.id}
                        className={`rounded-xl border px-3 py-2.5 ${
                          result?.status === "failed"
                            ? "border-red-400/20 bg-red-400/[0.06]"
                            : result?.status === "done"
                              ? "border-emerald-400/15 bg-emerald-400/[0.04]"
                              : editing
                                ? "border-[#ff6b57]/30 bg-[#ff6b57]/[0.04]"
                                : "border-white/5 bg-white/[0.02]"
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md bg-white/[0.05] text-[10px] tabular-nums text-zinc-500">
                            {index + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="text-[11px] font-medium text-zinc-200">
                                {task.title}
                              </p>
                              <span className="rounded border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-zinc-500">
                                {actionLabel(actionKind(task))}
                              </span>
                              {edited && (
                                <span className="rounded bg-amber-400/10 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-amber-300">
                                  Edited
                                </span>
                              )}
                            </div>
                            {detail && (
                              <p className="mt-0.5 break-words text-[10px] leading-relaxed text-zinc-500">
                                {detail}
                              </p>
                            )}
                            {result?.message && (
                              <p
                                className={`mt-1 text-[10px] ${
                                  result.status === "failed"
                                    ? "text-red-300"
                                    : "text-emerald-300"
                                }`}
                              >
                                {result.message}
                              </p>
                            )}
                          </div>
                          {hasEditableTaskFields(task.action) && (
                            <button
                              type="button"
                              onClick={() => startEditTask(task.id)}
                              aria-label={`Edit task: ${task.title}`}
                              title={
                                outcome && !editing
                                  ? "Edit task (reverts the applied design so you can re-apply it)"
                                  : "Edit task"
                              }
                              className={`grid size-6 shrink-0 place-items-center rounded-md border transition-colors ${
                                editing
                                  ? "border-[#ff6b57]/40 bg-[#ff6b57]/10 text-[#ff9a8c]"
                                  : "border-white/10 bg-white/[0.03] text-zinc-500 hover:bg-white/[0.07] hover:text-white"
                              }`}
                            >
                              <Pencil className="size-3" strokeWidth={1.75} />
                            </button>
                          )}
                          {result?.status === "done" && (
                            <Check
                              className="mt-0.5 size-3.5 shrink-0 text-emerald-300"
                              strokeWidth={2}
                            />
                          )}
                          {result?.status === "failed" && (
                            <XCircle
                              className="mt-0.5 size-3.5 shrink-0 text-red-300"
                              strokeWidth={2}
                            />
                          )}
                        </div>
                        {editing && (
                          <AiTaskEditor
                            key={`${task.id}:${JSON.stringify(task.action)}`}
                            task={task}
                            onSave={(action) => saveTaskEdit(task.id, action)}
                            onCancel={() => setEditingTaskId(null)}
                          />
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          )}
            </>
          )}
        </div>

        {needs ? (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-white/5 px-5 py-3">
            <p className="text-[10px] leading-relaxed text-zinc-600">
              {loading
                ? "Generating editable layers. Cancel keeps the current document untouched."
                : "Nothing is generated until you approve these needs."}
            </p>
            <div className="flex items-center gap-2">
              {loading ? (
                <button
                  type="button"
                  onClick={cancelPending}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white"
                >
                  <X className="size-3.5" strokeWidth={2} />
                  Cancel
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setNeeds(null);
                    setError(null);
                    textareaRef.current?.focus();
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white"
                >
                  <ArrowLeft className="size-3.5" strokeWidth={2} />
                  Back
                </button>
              )}
              <button
                type="submit"
                form={AI_NEEDS_FORM_ID}
                disabled={loading}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#ff6b57] px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#ff7d6b] disabled:pointer-events-none disabled:opacity-40"
              >
                {loading ? (
                  <Loader2 className="size-3.5 animate-spin" strokeWidth={2} />
                ) : (
                  <Check className="size-3.5" strokeWidth={2} />
                )}
                {loading ? "Creating design…" : "Approve & generate"}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-white/5 px-5 py-3">
            <p className="text-[10px] leading-relaxed text-zinc-600">
              {outcome
                ? outcome.applied > 0
                  ? "Applied as one history step. Press Ctrl/⌘+Z to undo the whole design."
                  : "No changes were applied. Review the task messages above."
                : plan
                  ? autoApply
                    ? "Review the result above, or close the window and keep editing."
                    : "Review or edit plan tasks; applying adds layers as one undo step and closes this window."
                  : autoApply
                    ? "You'll confirm the design needs first, then the design is applied and this window closes."
                    : "You'll confirm the design needs first, then review the tasks before applying."}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={closeDialog}
                className="h-8 rounded-lg border border-white/10 bg-white/[0.03] px-3 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => void applyPlan()}
                disabled={!plan || plan.tasks.length === 0 || loading || Boolean(outcome)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#ff6b57] px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#ff7d6b] disabled:pointer-events-none disabled:opacity-40"
              >
                {loading ? (
                  <Loader2 className="size-3.5 animate-spin" strokeWidth={2} />
                ) : (
                  <Play className="size-3.5" strokeWidth={2} />
                )}
                {outcome
                  ? outcome.applied > 0
                    ? "Applied"
                    : "Nothing applied"
                  : loading
                    ? "Applying…"
                    : "Apply plan"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
