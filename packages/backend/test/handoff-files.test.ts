import { readFileSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { addFile, readFilePart, removeFile, storage } from "../src/handoffs/attachments.js";
import { type Context, change, create, deleteArchived } from "../src/handoffs/core.js";
import { backupNow, restoreBackup } from "../src/ops-app-only/backup.js";
import { purge, retained } from "../src/ops-app-only/handoff-storage.js";
import { handoff } from "../src/ops-app-only/handoffs.js";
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
  await expect(readFilePart(revoked, { id, attachment_id: r.attachment_id })).rejects.toThrow();
  await expect(
    readFilePart(revoked, { id, attachment_id: r.attachment_id, length: 9 }),
  ).rejects.toThrow();
});

it("verifies resumed ranges again after same-size corruption", async () => {
  const { c, id } = start();
  const file = await addFile(c, {
    id,
    expected_version: 1,
    kind: "managed",
    filename: "note",
    data: "YWJj",
  });
  if (!("attachment_id" in file)) throw Error();
  const range = { id, attachment_id: file.attachment_id, length: 1 };
  expect((await readFilePart(c, range)).data).toBe("YQ==");
  expect((await readFilePart(c, { ...range, offset: 1 })).data).toBe("Yg==");
  const path = join(storage(c.store.dataDir), file.attachment_id);
  writeFileSync(path, "axc");
  utimesSync(path, 1, 1);
  const result = await readFilePart(c, { ...range, offset: 1 });
  expect(result.state).toBe("changed");
  expect(result.data).toBeUndefined();
});

it("deletes current and detached reference metadata but leaves originals and retained files", async () => {
  const { c, id } = start();
  c.desktop = true;
  const path = join(freshDataDir(), "notes.txt");
  writeFileSync(path, "original");
  const local = await addFile(c, { id, expected_version: 1, kind: "local", path });
  if (!("attachment_id" in local)) throw Error();
  removeFile(c, { id, expected_version: 2, attachment_id: local.attachment_id });
  await addFile(c, { id, expected_version: 3, kind: "url", url: "https://example.test/notes" });
  await addFile(c, { id, expected_version: 4, kind: "managed", filename: "note", data: "YQ==" });
  change(c, "archive", { id, expected_version: 5 });
  deleteArchived(c, { id, expected_version: 6 });
  expect(c.store.db.prepare("select kind from attachment").pluck().all()).toEqual(["managed"]);
  expect(readFileSync(path, "utf8")).toBe("original");
});

it("detects an invalidated desktop claim on reading the restored snapshot", async () => {
  const { c } = start();
  const { store } = c;
  const { id } = create(c, { title: "Open", objective: "Review", general: true });
  const claimed = await handoff(store, { action: "claim", input: { id, expected_version: 1 } });
  if (!("claim_token" in claimed)) throw Error();
  const read = () =>
    handoff(store, { action: "get", input: { id, claim_token: claimed.claim_token } });
  expect(await read()).toMatchObject({ ownsClaim: true });
  const backup = await backupNow(store);
  await restoreBackup(store, backup);
  expect(await read()).toMatchObject({ ownsClaim: false, status: "in_progress" });
});
