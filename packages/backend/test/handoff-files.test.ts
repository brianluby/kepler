import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { addFile, readFilePart, removeFile, storage } from "../src/handoffs/attachments.js";
import { type Context, create } from "../src/handoffs/core.js";
import { backupNow, restoreBackup } from "../src/ops-app-only/backup.js";
import { purge, retained } from "../src/ops-app-only/handoff-storage.js";
import { freshDataDir, freshStore } from "./helpers.js";

function start() {
  const c: Context = {
    store: freshStore(),
    connection: "a",
    client: "Test",
    hours: 24,
    allows: () => true,
    grants: [],
  };
  const { id } = create(c, {
    title: "Paper",
    objective: "Check citations",
    general: true,
    status: "draft",
  });
  return { c, id };
}
it("retains detached evidence but never restores purged bytes", async () => {
  const { c, id } = start();
  const upload = {
    id,
    expected_version: 1,
    filename: "log.txt",
    kind: "managed",
    data: "b25l",
  } as const;
  const part = await addFile(c, { ...upload, final: false });
  if (!("upload_id" in part)) throw Error();
  await expect(addFile(c, { ...upload, ...part, offset: 1 })).rejects.toThrow();
  const end = await addFile(c, { ...upload, ...part });
  if (!("attachment_id" in end)) throw Error();
  const attachment_id = end.attachment_id;
  const input = { id, attachment_id, length: 6 };
  expect((await readFilePart(c, input)).data).toBe(Buffer.from("oneone").toString("base64"));
  expect(() => purge(c.store, attachment_id)).toThrow();
  const backup = await backupNow(c.store);
  removeFile(c, { id, attachment_id, expected_version: 2 });
  expect(retained(c.store)[0]).toMatchObject({ id: attachment_id, backups: 1 });
  await expect(readFilePart(c, input)).rejects.toThrow();
  expect((await readFilePart(c, { ...input, revision: 2 })).state).toBe("available");
  purge(c.store, attachment_id);
  await restoreBackup(c.store, backup);
  expect((await readFilePart(c, input)).state).toBe("purged");
});
it("enforces grants by scope, blocks arbitrary reads and leaves originals alone", async () => {
  const { c, id } = start(),
    root = freshDataDir(),
    path = join(root, "draft.md");
  writeFileSync(path, "Hello");
  const ref = { id, kind: "local", expected_version: 1, path } as const;
  await expect(addFile(c, { ...ref, path: "../bad" })).rejects.toThrow();
  const file = await addFile(c, ref);
  if (!("attachment_id" in file)) throw Error();
  const read = { id, attachment_id: file.attachment_id, length: 5 };
  expect((await readFilePart(c, read)).state).toBe("approval");
  c.grants = [{ path: root, folder: true, project: "other" }];
  expect((await readFilePart(c, read)).data).toBeUndefined();
  c.grants = [{ path: root, folder: true, project: null }];
  expect((await readFilePart(c, read)).data).toBe("SGVsbG8=");
  removeFile(c, { id, attachment_id: file.attachment_id, expected_version: 2 });
  expect(readFileSync(path, "utf8")).toBe("Hello");
  unlinkSync(path);
  expect((await readFilePart(c, { ...read, revision: 2 })).state).toBe("missing");
});
it("refuses corrupted bytes and unrelated attachment ids", async () => {
  const { c, id } = start();
  const file = await addFile(c, {
    id,
    kind: "managed",
    expected_version: 1,
    filename: "note",
    data: "YQ==",
  });
  if (!("attachment_id" in file)) throw Error();
  const other = create(c, { general: true, title: "Other", objective: "Verify" });
  await expect(
    readFilePart(c, { id: other.id, attachment_id: file.attachment_id }),
  ).rejects.toThrow();
  writeFileSync(join(storage(c.store.dataDir), file.attachment_id), "b");
  expect(await readFilePart(c, { id, attachment_id: file.attachment_id, length: 1 })).toMatchObject(
    { state: "changed" },
  );
});

it("checks authorization again before returning an open file", async () => {
  const { c, id } = start();
  const path = join(freshDataDir(), "notes.txt");
  writeFileSync(path, "sensitive");
  c.grants = [{ project: null, path, folder: false }];
  const r = await addFile(c, { id, expected_version: 1, kind: "local", path });
  if (!("attachment_id" in r)) throw Error();
  const revoked = { ...c, refresh: () => ({ ...c, grants: [] }) };
  await expect(
    readFilePart(revoked, { id, attachment_id: r.attachment_id, length: 9 }),
  ).rejects.toThrow();
});
