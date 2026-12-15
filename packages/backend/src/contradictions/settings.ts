import { z } from "zod";
import { type Store, writeTx } from "../db/open.js";
import { type ModelChoice, selectedModel } from "../db/reviews.js";
import { isModelPresent } from "../embed/model.js";
import { KeplerError } from "../errors.js";
import { cancelDownload, download, downloading, present } from "./model.js";

export function paused(store: Store) {
  return !!store.db.prepare("select 1 from meta where key='conflict_error'").get();
}
export function detectorStatus(store: Store) {
  return {
    model: selectedModel(store.db),
    small: present(store.dataDir, "small"),
    multi: present(store.dataDir, "multi"),
    running: downloading(store.dataDir),
    failed: paused(store),
    search: isModelPresent(store.dataDir),
    queued: store.db
      .prepare(
        "select count(*) from job where kind='check_conflicts' and status in ('queued','running')",
      )
      .pluck()
      .get() as number,
  };
}
export function configureDetector(store: Store, model: ModelChoice) {
  writeTx(store, () => {
    const { db } = store;
    const prior = selectedModel(db);
    db.prepare("insert or replace into meta(key,value) values('conflict_model',?)").run(model);
    db.exec(
      "delete from meta where key='conflict_error'; delete from job where kind='check_conflicts' and status='queued'",
    );
    if (prior !== model) db.exec("delete from conflict_review where state='possible'");
    if (model !== "off") {
      // One durable, low priority unit per memory. One statement rather than an enqueue scan per row.
      const now = new Date().toISOString();
      db.prepare(`insert into job(kind,payload,status,priority,run_after,created_at,updated_at)
 select 'check_conflicts',json_object('memoryId',id),'queued',1,?,?,?
 from memory where archived=0 and kind!='session_summary'`).run(now, now, now);
    }
  });
}
export async function selectDetector(store: Store, raw: { model: ModelChoice }) {
  const { model } = z.object({ model: z.enum(["off", "small", "multi"]) }).parse(raw);
  if (model === "off") cancelDownload(store.dataDir);
  else {
    if (!isModelPresent(store.dataDir))
      throw new KeplerError("invalid", "Download the search model first.");
    await download(store.dataDir, model);
  }
  configureDetector(store, model);
}
