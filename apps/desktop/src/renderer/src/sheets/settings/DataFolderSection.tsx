import { useState } from "react";
import controls from "../../components/controls.module.css";
import { DataFolderIcon } from "../../components/icons";
import { ErrorText, Rows, Section, SettingRow } from "./Section";
import styles from "./settings.module.css";
import { DATA_FOLDER_COPY } from "./settings-copy";
import { openFolderOrSay, useAppInfo } from "./useAppInfo";

/**
 * Where Kepler keeps everything. The page says so in a sentence and offers to open the folder: the
 * location itself is Kepler's own, not something to read, so it is never printed.
 */
export function DataFolderSection() {
  const info = useAppInfo();
  const [error, setError] = useState<unknown>(null);
  const dir = info.data?.dataDir;

  return (
    <Section id="data-folder">
      <p className={styles.lead}>{DATA_FOLDER_COPY.lead}</p>
      <Rows>
        <SettingRow
          icon={<DataFolderIcon />}
          title={DATA_FOLDER_COPY.title}
          help={DATA_FOLDER_COPY.help}
        >
          <button
            type="button"
            className={controls.secondary}
            disabled={!dir}
            onClick={() => {
              setError(null);
              if (dir) openFolderOrSay(dir, setError);
            }}
          >
            {DATA_FOLDER_COPY.open}
          </button>
        </SettingRow>
      </Rows>
      <ErrorText error={error} />
    </Section>
  );
}
