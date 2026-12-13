import controls from "../../components/controls.module.css";
import {
  ActivityIcon,
  ClockIcon,
  FailedIcon,
  SummariesIcon,
  UpdateIcon,
  WaitingIcon,
} from "../../components/icons";
import { useHostMutation } from "../../data/mutations";
import { useJobStatus, useRefreshSettings } from "../../data/queries";
import { ErrorText, Rows, Section, SettingRow } from "./Section";
import styles from "./settings.module.css";
import { BACKGROUND_COPY } from "./settings-copy";

/** The job queue: what waits, runs and failed, with Retry failed and Pause. Polled every 5 s. */
/** One glyph for each count: lined up, being worked on, stopped, held for Claude. */
const COUNT_ICONS = {
  waiting: <WaitingIcon />,
  running: <ActivityIcon />,
  failed: <FailedIcon />,
  waitingForClaude: <ClockIcon />,
} as const;

export function BackgroundWorkSection() {
  const status = useJobStatus();
  const refresh = useRefreshSettings();
  const retry = useHostMutation("retryFailedJobs");
  const pause = useHostMutation("setSummariesPaused");
  const s = status.data;

  return (
    <Section id="background-work">
      <p className={styles.lead}>{BACKGROUND_COPY.lead}</p>
      {s && (
        <Rows>
          {BACKGROUND_COPY.counts.map(({ key, title, help }) => (
            <SettingRow key={key} icon={COUNT_ICONS[key]} title={title} help={help}>
              <span className={styles.rowNumber}>{s[key].toLocaleString()}</span>
            </SettingRow>
          ))}
        </Rows>
      )}
      {s && s.failed > 0 && (s.failedReasons ?? []).length > 0 && (
        <div className={styles.block}>
          <p className={styles.text}>{BACKGROUND_COPY.whyFailed}</p>
          <ul className={styles.list}>
            {(s.failedReasons ?? []).map((r) => (
              <li key={r.reason}>
                <span className={styles.what}>
                  {r.reason}
                  {r.count > 1 && <span className={styles.size}>{` ${r.count} jobs`}</span>}
                </span>
              </li>
            ))}
          </ul>
          <p className={styles.hint}>{BACKGROUND_COPY.failedHint}</p>
        </div>
      )}
      {s && (
        <Rows>
          {/* Retry also wakes summaries that wait for Claude, so it stays on while any do. */}
          <SettingRow
            icon={<UpdateIcon />}
            title={BACKGROUND_COPY.retryTitle}
            help={BACKGROUND_COPY.retryHelp}
          >
            <button
              type="button"
              className={controls.secondary}
              aria-disabled={
                retry.isPending || (s.failed === 0 && s.waitingForClaude === 0) || undefined
              }
              onClick={() => {
                if (retry.isPending || (s.failed === 0 && s.waitingForClaude === 0)) return;
                retry.mutate({}, { onSuccess: () => refresh("jobStatus") });
              }}
            >
              Retry failed
            </button>
          </SettingRow>
          <SettingRow
            icon={<SummariesIcon />}
            title="Summaries"
            help={s.paused ? BACKGROUND_COPY.pausedHelp : BACKGROUND_COPY.runningHelp}
          >
            <button
              type="button"
              className={controls.secondary}
              aria-disabled={pause.isPending || undefined}
              onClick={() => {
                if (pause.isPending) return;
                pause.mutate({ paused: !s.paused }, { onSuccess: () => refresh("jobStatus") });
              }}
            >
              {s.paused ? "Resume summaries" : "Pause summaries"}
            </button>
          </SettingRow>
        </Rows>
      )}
      <ErrorText error={retry.error ?? pause.error ?? status.error} />
    </Section>
  );
}
