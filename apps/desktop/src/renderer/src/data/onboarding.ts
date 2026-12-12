// The onboarding's small object in config.json (main/settings.ts `Onboarding`): when first-run
// setup ended, whether the Get started card was dismissed, and the items it has ticked. One store
// for the window: it reads once, applies each change at once (so two ticks in a row never lose
// each other), and writes the patch through the preload. A preload without the methods (an old
// one, or a test's stand-in) reads as {} and writes nothing.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useAppState } from "../state/app-state";

export type OnboardingState = Onboarding;

interface Snapshot {
  /** False until the first read has answered (or failed). */
  loaded: boolean;
  value: OnboardingState;
}

let snapshot: Snapshot = { loaded: false, value: {} };
let reading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const emit = (next: Snapshot) => {
  snapshot = next;
  for (const listener of listeners) listener();
};

function load(): void {
  if (reading || snapshot.loaded) return;
  const get = window.kepler?.getOnboarding;
  reading = (get ? get() : Promise.resolve({}))
    .catch(() => ({}))
    .then((stored) => {
      // A change made before the read answered wins over what was stored.
      emit({ loaded: true, value: merge(stored ?? {}, snapshot.value) });
    });
}

function merge(base: OnboardingState, patch: OnboardingState): OnboardingState {
  const next = { ...base, ...patch };
  if (base.checklistTicks || patch.checklistTicks) {
    next.checklistTicks = [
      ...new Set([...(base.checklistTicks ?? []), ...(patch.checklistTicks ?? [])]),
    ];
  }
  return next;
}

/** Applies `patch` now and writes it to config.json. A failed write is only logged: it's a nicety. */
export function updateOnboarding(patch: OnboardingState): void {
  emit({ ...snapshot, value: merge(snapshot.value, patch) });
  const set = window.kepler?.setOnboarding;
  if (!set) return;
  set(patch).catch((error: unknown) => {
    console.warn("[onboarding] couldn't save:", error);
  });
}

/**
 * Records that first-run setup has ended, once: the Get started card counts only what happens
 * after it. Kept if already set. Shell calls it when setup closes (useSetupFinishedMark), so
 * first-run code needn't, though calling it again is harmless.
 */
export function markSetupFinished(now: Date = new Date()): void {
  if (snapshot.value.setupFinishedAt) return;
  updateOnboarding({ setupFinishedAt: now.toISOString() });
}

/** The stored object, and whether it has been read yet. */
export function useOnboarding(): Snapshot {
  const value = useSyncExternalStore(subscribe, () => snapshot);
  useEffect(load, []);
  return value;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Marks setup finished when first-run setup closes in this window. */
export function useSetupFinishedMark(): void {
  const [state] = useAppState();
  const open = state.firstRun !== null;
  const was = useRef(open);
  useEffect(() => {
    if (was.current && !open) markSetupFinished();
    was.current = open;
  }, [open]);
}

/** Tests: forget what was read, so the next render reads again. */
export function resetOnboardingStore(): void {
  snapshot = { loaded: false, value: {} };
  reading = null;
}
