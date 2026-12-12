// The steps of first-run setup (core functionalities §10): four, always the same, each skippable.
// Plain data and a few functions, so the reducer (state/app-state.ts) and the screen agree on the
// order. The welcome is step 1 and shows no count; the card's steps say "Step N of 4".

export type SetupStep = "welcome" | "connect" | "smarter" | "done";

export const SETUP_STEPS: readonly SetupStep[] = ["welcome", "connect", "smarter", "done"];

/** The step after this one, or null after the last. */
export function nextStep(step: SetupStep): SetupStep | null {
  return SETUP_STEPS[SETUP_STEPS.indexOf(step) + 1] ?? null;
}

/** The step before this one, or null on the first. */
export function previousStep(step: SetupStep): SetupStep | null {
  const at = SETUP_STEPS.indexOf(step);
  return at > 0 ? (SETUP_STEPS[at - 1] ?? null) : null;
}

/** The step's number, from 1. */
export const stepNumber = (step: SetupStep): number => SETUP_STEPS.indexOf(step) + 1;

/**
 * Make it smarter offers the import only when it hasn't run (`importStep`, decided once when setup
 * starts, because queuing it sets `auto_summarize_since` and the row must not vanish under the
 * person) and Claude Code is on this PC (`claudeCode`: null while nobody knows yet, counted as
 * there).
 */
export function importApplies(importStep: boolean, claudeCode: boolean | null): boolean {
  return importStep && claudeCode !== false;
}
