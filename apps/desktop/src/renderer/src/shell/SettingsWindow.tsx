import { SettingsSheet } from "../sheets/SettingsSheet";
import { useAppState } from "../state/app-state";
import styles from "./SettingsWindow.module.css";
import { useLinger } from "./useLinger";

/** How long the window takes to close (--dur: one step faster than it opens). */
const CLOSE_MS = 160;

/**
 * Settings, a full sheet over the space like the others, kept apart so the stage's sheet stays
 * mounted behind it. It fades in as it opens and out as it closes.
 */
export function SettingsWindow() {
  const [state] = useAppState();
  const open = state.sheet === "settings";
  const shown = useLinger(open ? "settings" : null, CLOSE_MS);
  if (!shown) return null;

  return (
    <div className={styles.place} data-open={open ? "" : undefined}>
      <section className={styles.window} inert={!open}>
        <SettingsSheet />
      </section>
    </div>
  );
}
