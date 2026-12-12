import { useEffect, useId, useState } from "react";
import { describeUpdate } from "../../../../shared/updates";
import controls from "../../components/controls.module.css";
import { PrivacyIcon, UpdateIcon } from "../../components/icons";
import { useUpdates } from "../../updates/useUpdates";
import { ErrorText, Rows, Section, SettingRow } from "./Section";
import styles from "./settings.module.css";
import { UPDATES_COPY } from "./settings-copy";

/**
 * Updates: one row and one button. Check for updates, Download on a Mac once a version is found
 * (it opens the release page), or Restart to update once a version is ready. The line under the
 * title answers the check in words (state is never colour alone). Below it, the opt-in anonymous
 * usage count (main/usage-ping.ts).
 */
export function UpdatesSection() {
  const { snapshot, check, restart, download } = useUpdates();
  const [error, setError] = useState<unknown>(null);
  const status = snapshot?.state.status;
  const busy = status === "checking" || status === "downloading" || status === "restarting";

  return (
    <Section id="updates">
      <Rows>
        <SettingRow
          icon={<UpdateIcon />}
          title={UPDATES_COPY.title}
          help={snapshot && status !== "idle" ? describeUpdate(snapshot) : UPDATES_COPY.idle}
          helpProps={{ role: snapshot && status !== "idle" ? "status" : undefined }}
        >
          {snapshot &&
            status !== "unavailable" &&
            (status === "available" ? (
              <button
                type="button"
                className={controls.primary}
                onClick={() => {
                  setError(null);
                  download().catch(setError);
                }}
              >
                Download
              </button>
            ) : status === "ready" ? (
              <button
                type="button"
                className={controls.primary}
                onClick={() => {
                  setError(null);
                  restart().catch(setError);
                }}
              >
                Restart to update
              </button>
            ) : (
              <button
                type="button"
                className={controls.secondary}
                disabled={busy}
                onClick={() => {
                  setError(null);
                  check().catch(setError);
                }}
              >
                Check for updates
              </button>
            ))}
        </SettingRow>
      </Rows>
      <ErrorText error={error} />
      <UsageCountRow />
    </Section>
  );
}

/** "Share an anonymous daily usage count": off until the person turns it on. */
function UsageCountRow() {
  const id = useId();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const bridge = typeof window === "undefined" ? undefined : window.kepler;
  const get = bridge?.getUsagePing;
  const set = bridge?.setUsagePing;

  useEffect(() => {
    if (!get) return;
    let live = true;
    get()
      .then((value) => {
        if (live) setEnabled(value === true);
      })
      .catch(setError);
    return () => {
      live = false;
    };
  }, [get]);

  if (!get || !set) return null;

  const change = (value: boolean) => {
    setError(null);
    setSaving(true);
    set(value)
      .then(() => setEnabled(value))
      .catch(setError)
      .finally(() => setSaving(false));
  };

  return (
    <>
      {enabled !== null && (
        <Rows>
          <SettingRow
            icon={<PrivacyIcon />}
            title={UPDATES_COPY.usageTitle}
            titleFor={id}
            help={UPDATES_COPY.usageHelp}
            helpProps={{ id: `${id}-help` }}
          >
            <input
              id={id}
              type="checkbox"
              className={styles.check}
              aria-describedby={`${id}-help`}
              checked={enabled}
              disabled={saving}
              onChange={(event) => change(event.target.checked)}
            />
          </SettingRow>
        </Rows>
      )}
      <ErrorText error={error} />
    </>
  );
}
