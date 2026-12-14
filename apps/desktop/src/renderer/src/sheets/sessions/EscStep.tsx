import { useBackStep } from "../../shell/back-steps";

/**
 * While shown, Esc that would close the sheet runs `onEsc` instead, wherever the focus is in the
 * sheet. The newest one shown runs first, so the Sessions sheet steps back in this order: the
 * agents panel, the find in the transcript, the search, and only then the sheet closes.
 */
export function EscStep({ onEsc }: { onEsc(): void }) {
  useBackStep(onEsc);
  return null;
}
