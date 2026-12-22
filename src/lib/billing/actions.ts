"use client";

import { useEditorStore } from "@/lib/editor/store";
import { useUiStore } from "@/lib/ui/store";
import type { BillingStatus, ExportDecision } from "./plans";
import { useBillingStore } from "./store";

/** Stable key for the current workspace: saved document id or draft id. */
export function currentDesignKey(): string {
  const state = useEditorStore.getState();
  return state.documentId
    ? `doc:${state.documentId}`
    : `draft:${state.draftId}`;
}

/**
 * Asks the server whether this design may be exported and records it towards
 * the Free plan's monthly distinct-design quota. Pro accounts are unlimited.
 */
export async function authorizeDesignExport(): Promise<ExportDecision> {
  const designKey = currentDesignKey();
  try {
    const response = await fetch("/api/billing/export", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ designKey }),
    });
    const payload = (await response.json().catch(() => null)) as
      | {
          allowed?: boolean;
          code?: string;
          error?: string;
          status?: BillingStatus;
        }
      | null;

    if (payload?.status) {
      useBillingStore.getState().setStatus(payload.status);
    }

    if (response.status === 402) {
      return {
        allowed: false,
        status: payload?.status ?? useBillingStore.getState().status,
        code: "export_limit_reached",
        error: payload?.error,
      };
    }

    if (!response.ok || payload?.allowed !== true) {
      return {
        allowed: false,
        status: payload?.status ?? useBillingStore.getState().status,
        code: "request_failed",
        error:
          payload?.error ??
          "Your export limit could not be checked. Please try again.",
      };
    }

    return {
      allowed: true,
      status: payload.status ?? useBillingStore.getState().status,
    };
  } catch {
    return {
      allowed: false,
      status: useBillingStore.getState().status,
      code: "request_failed",
      error: "Your export limit could not be checked. Please try again.",
    };
  }
}

/**
 * Opens the upgrade dialog for a reached limit, or returns a message to toast
 * for transient failures. Returns null when the UI handled the decision.
 */
export function reportExportDenied(decision: ExportDecision): string | null {
  if (decision.code === "export_limit_reached") {
    useUiStore.getState().openUpgrade("limit");
    return null;
  }
  return (
    decision.error ??
    "Your export limit could not be checked. Please try again."
  );
}

/**
 * Renames a draft's export usage rows to the saved document key after its
 * first save, so the same design is not counted twice in one month.
 */
export async function transferDraftDesignKey(
  fromKey: string,
  toKey: string,
): Promise<void> {
  if (!fromKey || !toKey || fromKey === toKey) return;
  try {
    await fetch("/api/billing/transfer-key", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fromKey, toKey }),
    });
  } catch {
    // Best effort: the export still works, it may just count separately.
  }
}
