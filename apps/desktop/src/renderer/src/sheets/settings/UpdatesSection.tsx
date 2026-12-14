import { type ReactNode, useEffect, useId, useState } from "react";
import {
  allowsPrerelease,
  describeUpdate,
  releasePageUrl,
  type UpdateSnapshot,
} from "../../../../shared/updates";
import controls from "../../components/controls.module.css";
import {
  FailedIcon,
  PrivacyIcon,
  SummarizedIcon,
  UpdateIcon,
  WaitingIcon,
} from "../../components/icons";
import { useUpdates } from "../../updates/useUpdates";
import { ExternalLink } from "./AboutSection";
import { ErrorText, formatWhen, Rows, Section, SettingRow } from "./Section";
import styles from "./settings.module.css";
import { UPDATES_COPY } from "./settings-copy";
import { useAppInfo } from "./useAppInfo";

/**
 * Updates: a status card. The version this build runs, large; under it what the updater is doing,
 * in words (state is never colour alone), with a glyph that says the same; one button on the
 * right: Check for updates, Download on a Mac once a version is found (it opens the release page),
 * or Restart to update once a version is ready. A download shows its progress in a track. A sunken
 * strip below says which releases this build takes, how often it checks, when it last found
 * nothing newer, and how a new version installs. Below the card, the opt-in anonymous usage count
 * (main/usage-ping.ts).
 */
export function UpdatesSection() {
  const { snapshot, check, restart, download } = useUpdates();
  const info = useAppInfo();
  const [error, setError] = useState<unknown>(null);
  const status = snapshot?.state.status;
  const busy = status === "checking" || status === "downloading" || status === "restarting";
  const answered = snapshot !== null && status !== "idle";
  const version = snapshot?.current ?? info.data?.version;
  const state = snapshot?.state;

  let action: ReactNode = null;
  if (snapshot && status !== "unavailable") {
    action =
      status === "available" ? (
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
          aria-disabled={busy || undefined}
          onClick={() => {
            if (busy) return;
            setError(null);
            check().catch(setError);
          }}
        >
          Check for updates
        </button>
      );
  }

  return (
    <Section id="updates">
      <div className={styles.update} data-status={status ?? "idle"}>
        <div className={styles.updateTop}>
          <span className={styles.updateGlyph} aria-hidden="true">
            <StatusGlyph status={status} />
          </span>
          <div className={styles.updateWords}>
            <p className={styles.updateVersion}>
              <span className={styles.updateName}>Kepler</span>
              {version && <span className={styles.updateNumber}>{version}</span>}
            </p>
            <p className={styles.updateStatus} role={answered ? "status" : undefined}>
              {answered ? describeUpdate(snapshot) : UPDATES_COPY.idle}
            </p>
          </div>
          {action && <div className={styles.updateAction}>{action}</div>}
        </div>
        {state?.status === "downloading" && (
          <div
            className={styles.updateTrack}
            role="progressbar"
            aria-label={`Downloading Kepler ${state.version}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={state.percent}
          >
            <span className={styles.updateFill} style={{ width: `${state.percent}%` }} />
          </div>
        )}
        {snapshot && status !== "unavailable" && <UpdateFacts snapshot={snapshot} />}
      </div>
      <ErrorText error={error} />
      <UsageCountRow />
    </Section>
  );
}

/** The glyph beside the version: what the updater is doing, repeated in the words beside it. */
function StatusGlyph({ status }: { status: string | undefined }) {
  if (status === "up-to-date") return <SummarizedIcon />;
  if (status === "checking" || status === "downloading" || status === "restarting")
    return <WaitingIcon />;
  if (status === "error") return <FailedIcon />;
  return <UpdateIcon />;
}

/**
 * Which releases, how often, when last, and how it installs: a sunken strip of facts. Not shown
 * for a build that never checks: its status line says so, and there is nothing else to tell.
 */
function UpdateFacts({ snapshot }: { snapshot: UpdateSnapshot }) {
  const last =
    snapshot.state.status === "up-to-date" ? snapshot.state.checkedAt : snapshot.lastUpToDate;
  // The notes worth reading: the new version's once one is found, else this build's own.
  const notes = "version" in snapshot.state ? snapshot.state.version : snapshot.current;
  return (
    <>
      <dl className={styles.updateFacts}>
        <div>
          <dt>Releases</dt>
          <dd>{allowsPrerelease(snapshot.current) ? "Betas included" : "Stable only"}</dd>
        </div>
        <div>
          <dt>Checks</dt>
          <dd>At start, then every 4 hours</dd>
        </div>
        <div>
          <dt>Last up to date</dt>
          <dd>{last ? formatWhen(last) : "Not yet"}</dd>
        </div>
        <div>
          <dt>Installs</dt>
          <dd>{snapshot.mode === "notify" ? "From the disk image" : "When you restart"}</dd>
        </div>
      </dl>
      <p className={styles.updateNotes}>
        <ExternalLink href={releasePageUrl(notes)}>{`What's new in ${notes}`}</ExternalLink>
      </p>
    </>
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
              aria-disabled={saving || undefined}
              onChange={(event) => {
                if (!saving) change(event.target.checked);
              }}
            />
          </SettingRow>
        </Rows>
      )}
      <ErrorText error={error} />
    </>
  );
}
