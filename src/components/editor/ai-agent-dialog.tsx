"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  History,
  Loader2,
  Play,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import { actionKind, applyAgentPlan } from "@/lib/ai/executor";
import { buildAgentContext } from "@/lib/ai/context";
import { createLocalPlan } from "@/lib/ai/planner";
import {
  MAX_PROMPT_LENGTH,
  type AgentApplyOutcome,
  type AgentPlan,
  type AgentPlanResponse,
  type AgentProviderInfo,
  type AgentStatusResponse,
  type AgentTaskResult,
} from "@/lib/ai/types";
import { useEditorStore } from "@/lib/editor/store";
import { useToastStore } from "@/lib/ui/toast";
import { useUiStore } from "@/lib/ui/store";

const HISTORY_KEY = "vectorpilot:ai-history";
const MAX_HISTORY = 5;
const EXAMPLE_CHIPS = [
  "Create a VectorPilot launch poster with the title “Launch Day” and a QR code",
  "Design a dark blue square social post for a summer sale with a “Shop now” button",
  "Make an invitation with the title “Maya & Arjun” in cream and serif type",
  "Create a business card for Jane Doe, Creative Director, with email jane@studio.com",
  "Add a red rectangle 320x180 at 100, 120, then duplicate it to the right with a 40px gap",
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
    case "create-text":
      return "Text";
    case "create-qr":
      return "QR code";
    case "create-barcode":
      return "Barcode";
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
    case "group":
      return "Group";
    case "ungroup":
      return "Ungroup";
    case "select":
      return "Select";
    case "set-page":
      return "Page";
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
  const [loading, setLoading] = useState(false);
  const [plan, setPlan] = useState<AgentPlan | null>(null);
  const [provider, setProvider] = useState<AgentProviderInfo>({
    mode: "local",
    model: null,
  });
  const [fallback, setFallback] = useState(false);
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);
  const [autoApply, setAutoApply] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<AgentApplyOutcome | null>(null);
  const [history, setHistory] = useState<string[]>(() => readHistory());
  const [statusLoading, setStatusLoading] = useState(true);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const requestIdRef = useRef(0);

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
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close]);

  const resultById = useMemo(() => {
    const map = new Map<string, AgentTaskResult>();
    for (const result of outcome?.results ?? []) map.set(result.taskId, result);
    return map;
  }, [outcome]);

  const resetPlan = () => {
    setPlan(null);
    setOutcome(null);
    setError(null);
    setFallback(false);
    setFallbackReason(null);
  };

  const updatePrompt = (value: string) => {
    setPrompt(value);
    if (plan || outcome) resetPlan();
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

  const applyPlanTasks = (target: AgentPlan) => {
    if (target.tasks.length === 0) return;
    const result = applyAgentPlan(target);
    setOutcome(result);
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
  };

  const generate = async (rawPrompt?: string) => {
    const value = (rawPrompt ?? prompt).trim();
    if (!value || loading) return;
    if (value.length > MAX_PROMPT_LENGTH) {
      setError(`Keep the prompt under ${MAX_PROMPT_LENGTH} characters.`);
      return;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    const shouldAutoApply = autoApply;
    setLoading(true);
    setError(null);
    setOutcome(null);
    setPlan(null);
    setFallback(false);
    setFallbackReason(null);

    const state = useEditorStore.getState();
    const context = buildAgentContext({
      documentName: state.documentName,
      artboard: state.artboard,
      shapes: state.shapes,
      selectedIds: state.selectedIds,
      groups: state.groups,
    });

    try {
      const response = await fetch("/api/ai/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: value, context }),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (requestId !== requestIdRef.current) return;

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
      setPlan(data.plan);
      if (data.provider) setProvider(data.provider);
      setFallback(Boolean(data.fallback));
      setFallbackReason(data.fallbackReason ?? null);
      rememberPrompt(value);
      if (data.plan.tasks.length === 0) {
        pushToast("No matching design tasks found", "info");
      } else if (shouldAutoApply) {
        applyPlanTasks(data.plan);
      }
    } catch {
      if (requestId !== requestIdRef.current) return;
      // Keep the agent useful even if the local API route is unreachable.
      const localPlan = createLocalPlan(value, context);
      const fallbackPlan: AgentPlan = {
        ...localPlan,
        notes: [
          "The planner service was unreachable, so the built-in planner handled this request.",
          ...(localPlan.notes ?? []),
        ].slice(0, 6),
      };
      setPlan(fallbackPlan);
      setProvider({ mode: "local", model: null });
      setFallback(true);
      setFallbackReason(
        "Could not reach the planner service. Check that the server is running.",
      );
      rememberPrompt(value);
      if (shouldAutoApply && fallbackPlan.tasks.length > 0) {
        applyPlanTasks(fallbackPlan);
      }
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  };

  const applyPlan = () => {
    if (!plan || plan.tasks.length === 0 || loading || outcome) return;
    applyPlanTasks(plan);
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
      onPointerDown={close}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") close();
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
                Describe a design or edit in plain language. Generate editable
                layers in the workspace, applied as one undo step; turn off
                auto-apply to review tasks first.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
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
                void generate();
              }
            }}
            maxLength={MAX_PROMPT_LENGTH}
            rows={3}
            placeholder="e.g. Create a VectorPilot launch poster with the title “Launch Day”, a subtitle, a “Get started” button and a QR code for https://vectorpilot.app"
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
                Apply to workspace automatically
              </label>
              <span>
                Ctrl/⌘ + Enter · {prompt.length}/{MAX_PROMPT_LENGTH}
              </span>
            </div>
            <button
              type="button"
              disabled={!prompt.trim() || loading}
              onClick={() => void generate()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#ff6b57] px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#ff7d6b] disabled:pointer-events-none disabled:opacity-40"
            >
              {loading ? (
                <Loader2 className="size-3.5 animate-spin" strokeWidth={2} />
              ) : (
                <Sparkles className="size-3.5" strokeWidth={2} />
              )}
              {loading
                ? autoApply
                  ? "Generating…"
                  : "Planning…"
                : autoApply
                  ? plan
                    ? "Regenerate"
                    : "Generate design"
                  : plan
                    ? "Re-plan"
                    : "Plan tasks"}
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
                  <li>• Compose posters, flyers, social posts, stories, banners, invitations and cards.</li>
                  <li>• Add or edit text, rectangles, ellipses, lines, QR codes and barcodes.</li>
                  <li>• Restyle, move, resize, rename or delete selected layers.</li>
                  <li>• Align, distribute, group, duplicate and update page size or background.</li>
                </ul>
                <p className="mt-2 text-[10px] leading-relaxed text-zinc-600">
                  Everything is added as normal editable vector layers. Set
                  VECTORPILOT_AI_API_KEY on the server (and restart) to use an
                  OpenAI-compatible AI model; without a key, the deterministic
                  built-in planner handles prompts locally.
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
                      Review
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
              </div>

              {plan.tasks.length === 0 ? (
                <div className="rounded-xl border border-white/5 bg-white/[0.02] p-4 text-center text-[11px] text-zinc-500">
                  Nothing to apply yet. Try rephrasing and planning again.
                </div>
              ) : (
                <ol className="space-y-1.5">
                  {plan.tasks.map((task, index) => {
                    const result = resultById.get(task.id);
                    return (
                      <li
                        key={task.id}
                        className={`flex items-start gap-3 rounded-xl border px-3 py-2.5 ${
                          result?.status === "failed"
                            ? "border-red-400/20 bg-red-400/[0.06]"
                            : result?.status === "done"
                              ? "border-emerald-400/15 bg-emerald-400/[0.04]"
                              : "border-white/5 bg-white/[0.02]"
                        }`}
                      >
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
                          </div>
                          {task.detail && (
                            <p className="mt-0.5 break-words text-[10px] leading-relaxed text-zinc-500">
                              {task.detail}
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
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-white/5 px-5 py-3">
          <p className="text-[10px] leading-relaxed text-zinc-600">
            {outcome
              ? outcome.applied > 0
                ? "Applied as one history step. Press Ctrl/⌘+Z to undo the whole design."
                : "No changes were applied. Review the task messages above."
              : autoApply
                ? "Generated layers are added to the workspace as one undoable step."
                : "Review the plan first; applying adds normal layers as one undo step."}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={close}
              className="h-8 rounded-lg border border-white/10 bg-white/[0.03] px-3 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white"
            >
              Close
            </button>
            <button
              type="button"
              onClick={applyPlan}
              disabled={!plan || plan.tasks.length === 0 || loading || Boolean(outcome)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#ff6b57] px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#ff7d6b] disabled:pointer-events-none disabled:opacity-40"
            >
              <Play className="size-3.5" strokeWidth={2} />
              {outcome
                ? outcome.applied > 0
                  ? "Applied"
                  : "Nothing applied"
                : "Apply plan"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
