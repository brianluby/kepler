// Secondary topics (issue #29): a memory has one home topic (topic_member) and up to 3 secondary
// topics (topic_ref). A secondary topic is navigation only: the memory is listed there too, and
// never copied. See docs/specs/2026-12-15-topic-secondary-references-design.md.
import { describe, expect, it } from "vitest";
import type { Store } from "../src/db/open.js";
import { forgetMemory, saveMemory, updateMemory } from "../src/ops/memory.js";
import { createProject } from "../src/ops/projects.js";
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
