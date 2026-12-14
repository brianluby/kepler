import controls from "../../components/controls.module.css";
import { IgnoredFolderIcon } from "../../components/icons";
import { useHostMutation } from "../../data/mutations";
import { useIgnoredPaths, useRefreshSettings } from "../../data/queries";
import { ErrorText, fileName, Rows, Section, SettingRow } from "./Section";
import styles from "./settings.module.css";
import { IGNORED_COPY } from "./settings-copy";

/**
 * Folders marked "not a project". Un-ignore lets Claude Code ask about the folder again. They are
 * the person's own folders, so each one is shown by its name with its full location as the line:
 * that is content, not a Kepler file. The page itself is the rarely visited part, so its list
 * is not folded away again behind More options.
 */
export function IgnoredFoldersSection() {
  const ignored = useIgnoredPaths();
  const refresh = useRefreshSettings();
  const unignore = useHostMutation("unignorePath");
  const paths = ignored.data ?? [];

  return (
    <Section id="ignored-folders">
      <p className={styles.lead}>{IGNORED_COPY.lead}</p>
      {ignored.isSuccess && paths.length === 0 && (
        <p className={styles.empty}>{IGNORED_COPY.empty}</p>
      )}
      {paths.length > 0 && (
        <Rows>
          {paths.map((p) => (
            <SettingRow
              key={p.path}
              icon={<IgnoredFolderIcon />}
              title={fileName(p.path)}
              help={p.path}
            >
              <button
                type="button"
                className={controls.secondary}
                disabled={unignore.isPending}
                onClick={() =>
                  unignore.mutate({ path: p.path }, { onSuccess: () => refresh("ignoredPaths") })
                }
              >
                Un-ignore
              </button>
            </SettingRow>
          ))}
        </Rows>
      )}
      <ErrorText error={unignore.error ?? ignored.error} />
    </Section>
  );
}
