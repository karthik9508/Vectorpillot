/**
 * Bridge between the AI planner and the multi-stage design pipeline.
 *
 * The legacy template layouts that used to live here have been replaced by the
 * category-aware design system, typography fitting, layout archetypes and
 * deterministic quality validation in `pipeline.ts`. These exports keep the
 * existing planner/dialog call sites stable.
 */

import type { DesignBrief, DesignKind } from "./brief";
import type { AgentContext, AgentPlan } from "./types";
import {
  classifyDesignKind,
  createDesignBriefFromPrompt,
} from "./design-intent";
import { runDesignPipeline } from "./pipeline";

/** Returns the design category when a prompt asks for a new composite design. */
export function isCompositeDesignPrompt(prompt: string): DesignKind | null {
  return classifyDesignKind(prompt);
}

/** Infers editable design needs from a composite design prompt. */
export function inferDesignBrief(prompt: string): DesignBrief | null {
  return createDesignBriefFromPrompt(prompt);
}

/** Builds the primary editable design plan for a composite design prompt. */
export function buildDesignPlan(
  prompt: string,
  context: AgentContext,
  approvedBrief?: DesignBrief | null,
): AgentPlan | null {
  void context;
  const result = runDesignPipeline({
    prompt,
    approvedBrief: approvedBrief ?? null,
    variations: 1,
  });
  if (!result) return null;
  return result.variations[0]?.plan ?? null;
}
