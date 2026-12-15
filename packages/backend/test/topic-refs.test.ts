// Secondary topics (issue #29): a memory has one home topic (topic_member) and up to 3 secondary
// topics (topic_ref). A secondary topic is navigation only: the memory is listed there too, and
// never copied. See docs/specs/2026-12-15-topic-secondary-references-design.md.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Store } from "../src/db/open.js";
import { topicRows } from "../src/db/topics.js";
import { forgetMemory, saveMemory, updateMemory } from "../src/ops/memory.js";
import { createProject } from "../src/ops/projects.js";
import { editTopic } from "../src/ops/topics.js";
import { deleteMemoryForever } from "../src/ops-app-only/memory.js";
import type { Caller } from "../src/types.js";
import { freshStore, saved } from "./helpers.js";

/** A memory saved by the user. A topic name the user gives is found or created. */
async function note(
  store: Store,
  title: string,
  topic?: string,
  project?: string,
  caller: Caller = "user",
) {
  return saved(
    await saveMemory(store, caller, {
      title,
      body: `Details about ${title}`,
      project,
      topic,
      force: true,
    }),
  ).id;
}
const topicId = (store: Store, name: string) =>
  store.db.prepare("select id from topic where name=?").pluck().get(name) as string;
const refsOf = (store: Store, memoryId: string) =>
  store.db
    .prepare("select topic_id from topic_ref where memory_id=? order by topic_id")
    .pluck()
    .all(memoryId) as string[];
const homeOf = (store: Store, memoryId: string) =>
  (store.db.prepare("select topic_id from topic_member where memory_id=?").pluck().get(memoryId) as
    | string
    | undefined) ?? null;
const rawRef = (store: Store, memoryId: string, topic: string) =>
  store.db
    .prepare("insert into topic_ref(memory_id,topic_id,actor) values(?,?,?)")
    .run(memoryId, topic, "user");

describe("topic_ref triggers", () => {
  async function homeAndOther(store: Store, project?: string) {
    const m = await note(store, "Deploy fails on migration", "Deploy", project);
    await note(store, "Index the orders table", "Database", project);
    return { m, deploy: topicId(store, "Deploy"), database: topicId(store, "Database") };
  }

  it("ignores a reference for a memory with no home", async () => {
    const store = freshStore();
    await note(store, "Index the orders table", "Database");
    const loose = await note(store, "A loose memory");
    rawRef(store, loose, topicId(store, "Database"));
    expect(refsOf(store, loose)).toEqual([]);
  });

  it("ignores a reference equal to the home", async () => {
    const store = freshStore();
    const { m, deploy } = await homeAndOther(store);
    rawRef(store, m, deploy);
    expect(refsOf(store, m)).toEqual([]);
  });

  it("refuses a reference across scopes", async () => {
    const store = freshStore();
    createProject(store, "user", { name: "App" });
    const { m } = await homeAndOther(store);
    await note(store, "Shaders", "Rendering", "App");
    expect(() => rawRef(store, m, topicId(store, "Rendering"))).toThrow(/topic_ref scope/);
  });

  it("drops the reference when the home moves onto it", async () => {
    const store = freshStore();
    const { m, database } = await homeAndOther(store);
    rawRef(store, m, database);
    expect(refsOf(store, m)).toEqual([database]);
    store.db.prepare("update topic_member set topic_id=? where memory_id=?").run(database, m);
    expect(refsOf(store, m)).toEqual([]);
  });

  it("drops references when the memory goes to the belt", async () => {
    const store = freshStore();
    const { m, database } = await homeAndOther(store);
    rawRef(store, m, database);
    store.db.prepare("delete from topic_member where memory_id=?").run(m);
    expect(refsOf(store, m)).toEqual([]);
  });

  it("drops references when the memory moves to another project", async () => {
    const store = freshStore();
    createProject(store, "user", { name: "App" });
    const { m, database } = await homeAndOther(store);
    rawRef(store, m, database);
    updateMemory(store, "user", { id: m, project: "App" });
    expect(refsOf(store, m)).toEqual([]);
  });

  it("drops references when the memory becomes a session summary", async () => {
    const store = freshStore();
    const { m, database } = await homeAndOther(store);
    rawRef(store, m, database);
    store.db.prepare("update memory set kind='session_summary' where id=?").run(m);
    expect(refsOf(store, m)).toEqual([]);
  });

  it("cascades on Delete forever and when the topic is deleted", async () => {
    const store = freshStore();
    const { m, database } = await homeAndOther(store);
    const other = await note(store, "Rollback the deploy", "Deploy");
    rawRef(store, m, database);
    rawRef(store, other, database);
    forgetMemory(store, "user", { id: m });
    deleteMemoryForever(store, { id: m });
    expect(refsOf(store, m)).toEqual([]);
    store.db.prepare("delete from topic where id=?").run(database);
    expect(refsOf(store, other)).toEqual([]);
  });

  it("logs a topic change for the referenced topic", async () => {
    const store = freshStore();
    const { m, database } = await homeAndOther(store);
    const before = store.db.prepare("select max(rowid) from change_log").pluck().get() as number;
    rawRef(store, m, database);
    const logged = store.db
      .prepare("select tbl,row_id,op from change_log where rowid>?")
      .all(before) as { tbl: string; row_id: string; op: string }[];
    expect(logged).toContainEqual({ tbl: "topic", row_id: database, op: "update" });
  });
});

describe("undo with references", () => {
  it("restores references after undoing a merge", async () => {
    const store = freshStore();
    const m = await note(store, "Deploy fails on migration", "Deploy");
    await note(store, "Index the orders table", "Database");
    await note(store, "Migrations run in order", "Migrations");
    const [deploy, database, migrations] = ["Deploy", "Database", "Migrations"].map((n) =>
      topicId(store, n),
    );
    rawRef(store, m, migrations as string);
    const { undoId } = editTopic(store, "user", {
      action: "merge",
      id: migrations,
      destination: database,
    });
    editTopic(store, "user", { action: "undo", undoId: undoId ?? "" });
    expect(homeOf(store, m)).toBe(deploy);
    expect(refsOf(store, m)).toEqual([migrations]);
    expect(topicId(store, "Migrations")).toBe(migrations);
  });

  it("restores references after undoing a move to the belt", async () => {
    const store = freshStore();
    const m = await note(store, "Deploy fails on migration", "Deploy");
    await note(store, "Index the orders table", "Database");
    const [deploy, database] = ["Deploy", "Database"].map((n) => topicId(store, n));
    rawRef(store, m, database as string);
    const { undoId } = editTopic(store, "user", { action: "move", ids: [m], destination: null });
    expect([homeOf(store, m), refsOf(store, m)]).toEqual([null, []]);
    editTopic(store, "user", { action: "undo", undoId: undoId ?? "" });
    expect(homeOf(store, m)).toBe(deploy);
    expect(refsOf(store, m)).toEqual([database]);
  });

  // Regression guards: a token from before 0012 has no refs in its snapshot or its hash.
  const pre0012 = (state: ReturnType<typeof topicRows>) => ({
    topics: state.topics.map(({ aliases, ...t }) => (aliases?.length ? { ...t, aliases } : t)),
    members: state.members,
  });
  it("accepts an undo token issued before 0012", async () => {
    const store = freshStore();
    const m = await note(store, "Deploy fails on migration", "Deploy");
    await note(store, "Index the orders table", "Database");
    const { undoId } = editTopic(store, "user", {
      action: "move",
      ids: [m],
      destination: topicId(store, "Database"),
    });
    store.db.prepare("update topic_undo set after_hash=? where id=?").run(
      createHash("sha256")
        .update(JSON.stringify(pre0012(topicRows(store.db, null))))
        .digest("hex"),
      undoId,
    );
    editTopic(store, "user", { action: "undo", undoId: undoId ?? "" });
    expect(homeOf(store, m)).toBe(topicId(store, "Deploy"));
  });

  it("accepts a snapshot without a refs field", async () => {
    const store = freshStore();
    const m = await note(store, "Deploy fails on migration", "Deploy");
    await note(store, "Index the orders table", "Database");
    const { undoId } = editTopic(store, "user", {
      action: "move",
      ids: [m],
      destination: topicId(store, "Database"),
    });
    const row = store.db.prepare("select snapshot from topic_undo where id=?").get(undoId) as {
      snapshot: string;
    };
    const { refs: _none, ...old } = JSON.parse(row.snapshot) as Record<string, unknown>;
    store.db
      .prepare("update topic_undo set snapshot=? where id=?")
      .run(JSON.stringify(old), undoId);
    editTopic(store, "user", { action: "undo", undoId: undoId ?? "" });
    expect(homeOf(store, m)).toBe(topicId(store, "Deploy"));
  });
});
