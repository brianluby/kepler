import { existsSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import { type Store, writeTx } from "../db/open.js";
import { storage } from "../handoffs/attachments.js";
import { invalid, missing } from "../handoffs/core.js";
import { backupsDir, listBackups } from "./backup.js";

export type Retained = {
  id: string;
  filename: string;
  size: number;
  history: number;
  backups: number;
};
type Entry = Retained & { current: number };
// Read the finished snapshots themselves as manifests. A damaged backup must never authorize cleanup.
function entries(db: Database.Database) {
  if (!db.prepare("select 1 from sqlite_master where type='table' and name='attachment'").get())
    return [];
  return db
    .prepare(`select a.id,a.filename,a.size,count(l.attachment_id) history,
 count(case when l.attachment_id is not null and l.removed is null then 1 end) current
 from attachment a left join handoff_attachment l on a.id=l.attachment_id
 where a.kind='managed' group by a.id`)
    .all() as Entry[];
}
export function retained(store: Store): Retained[] {
  const root = storage(store.dataDir);
  const all = new Map(entries(store.db).map((e) => [e.id, { ...e, backups: 0 }]));
  for (const backup of listBackups(store.dataDir)) {
    const db = new Database(backup.path, { readonly: true, fileMustExist: true });
    try {
      for (const e of entries(db)) {
        if (!e.history) continue;
        const old = all.get(e.id) ?? { ...e, history: 0, current: 0, backups: 0 };
        old.backups++;
        all.set(e.id, old);
      }
    } finally {
      db.close();
    }
  }
  return [...all.values()].filter(
    (e) => !e.current && z.uuid().safeParse(e.id).success && existsSync(join(root, e.id)),
  );
}
export function purge(store: Store, id: string) {
  const key = z.uuid().parse(id);
  const root = storage(store.dataDir);
  return writeTx(store, () => {
    if (!retained(store).some((e) => e.id === key)) missing();
    if (
      store.db
        .prepare("select 1 from handoff_attachment where attachment_id=? and removed is null")
        .get(key)
    )
      invalid("Detach this file first.");
    const marker = join(root, `${key}.purged`);
    if (!existsSync(marker)) writeFileSync(marker, "purged", { flag: "wx", flush: true });
    rmSync(join(root, key), { force: true });
    return { id: key };
  });
}
// Run only following a successful backup and prune. A missing manifest or interrupted
// backup delays reclamation. Previously detached files stay pinned by revision links.
export function reclaim(store: Store) {
  const root = join(store.dataDir, "attachments");
  if (!existsSync(root)) return;
  const manifests = readdirSync(backupsDir(store.dataDir));
  if (
    manifests.some((f) => f.endsWith(".partial")) ||
    manifests.filter((f) => f.endsWith(".db")).length !== listBackups(store.dataDir).length
  )
    return;
  storage(store.dataDir);
  const candidates = retained(store).filter((e) => !e.history && !e.backups);
  writeTx(store, () => {
    for (const e of candidates) {
      if (store.db.prepare("select 1 from handoff_attachment where attachment_id=?").get(e.id))
        continue;
      rmSync(join(root, e.id), { force: true });
      store.db.prepare("delete from attachment where id=?").run(e.id);
    }
  });
  for (const name of readdirSync(root)) {
    if (!/^[0-9a-f]{64}\.part$/.test(name)) continue;
    const path = join(root, name);
    if (!existsSync(`${path}.lock`) && Date.now() - statSync(path).mtimeMs > 86400000)
      rmSync(path, { force: true });
  }
}
