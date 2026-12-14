import { useEffect, useState } from "react";
import { platformWords } from "../../data/platform";
import { quality, useQuality } from "../../space/quality-store";
import { useAppState } from "../../state/app-state";
import { ErrorText, Rows, Section, SettingRow } from "./Section";
import styles from "./settings.module.css";

/** The space's quality tiers (space spec §11). The space reads the setting; it is only stored here. */
const TIERS: { value: GraphicsQuality; label: string; draws: string }[] = [
  {
    value: "auto",
    label: "Auto",
    draws: "Picks a tier from how smoothly the space draws, and steps down if it stutters.",
  },
  {
    value: "high",
    label: "High",
    draws: "Full sharpness on high-resolution screens and the finest moon detail.",
  },
  {
    value: "balanced",
    label: "Balanced",
    draws: "A little less sharpness and lighter moon detail.",
  },
  {
    value: "low",
    label: "Low",
    draws: "Plain resolution and lighter moon detail. Good for a laptop on battery.",
  },
];

export function GraphicsSection() {
  const [{ webgl }] = useAppState();
  const { setting, picked } = useQuality();
  const [error, setError] = useState<unknown>(null);

  // Fresh each time Settings opens, like the other sections.
  useEffect(() => {
    void quality.load();
  }, []);

  const choose = (value: GraphicsQuality) => {
    setError(null);
    window.kepler
      .setGraphicsQuality(value)
      // The space reads the store, so the pick is in effect the moment it is saved.
      .then(() => quality.setSetting(value))
      .catch(setError);
  };

  // While Auto is on, the tier it picked carries a small dot; the words are a tooltip and a spoken
  // status, not a line on the page.
  const autoOn = webgl && setting === "auto";
  const autoTier = TIERS.find((t) => t.value === picked)?.label;

  return (
    <Section id="graphics">
      <Rows>
        <SettingRow
          title="Quality"
          // The disabled state is the one thing worth a line: why the control is off.
          help={
            webgl
              ? undefined
              : `3D isn't available on ${platformWords().machine}. Kepler shows the List.`
          }
        >
          <fieldset className={styles.segmented} aria-label="Graphics quality" disabled={!webgl}>
            {TIERS.map((t) => (
              <label key={t.value} className={styles.option} title={t.draws}>
                <input
                  type="radio"
                  name="graphics-quality"
                  value={t.value}
                  checked={setting === t.value}
                  onChange={() => choose(t.value)}
                />
                <span>{t.label}</span>
                {autoOn && t.value === picked && (
                  <i
                    className={styles.pick}
                    aria-hidden="true"
                    title={`Auto is using ${t.label}`}
                    data-testid="auto-pick"
                  />
                )}
              </label>
            ))}
          </fieldset>
        </SettingRow>
      </Rows>
      {autoOn && (
        <p className={styles.srOnly} role="status">
          Auto is using {autoTier}.
        </p>
      )}
      <ErrorText error={error} />
    </Section>
  );
}
