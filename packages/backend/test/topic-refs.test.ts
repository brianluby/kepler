// Secondary topics (issue #29): a memory has one home topic (topic_member) and up to 3 secondary
// topics (topic_ref). A secondary topic is navigation only: the memory is listed there too, and
// never copied. See docs/specs/2026-12-15-topic-secondary-references-design.md.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { describe, expect, it } from "vitest";
import { openStore, type Store } from "../src/db/open.js";
import { topicRows } from "../src/db/topics.js";
import { embedHandlers } from "../src/embed/handlers.js";
import { setEmbedderForTests } from "../src/embed/model.js";
import { drain } from "../src/jobs/worker.js";
import { mergeMemories } from "../src/ops/links.js";
import { forgetMemory, saveMemory, updateMemory } from "../src/ops/memory.js";
import { createProject } from "../src/ops/projects.js";
import { searchMemory } from "../src/ops/search.js";
import { saveSessionSummary } from "../src/ops/sessions.js";
import { editTopic, listTopics } from "../src/ops/topics.js";
import { deleteMemoryForever } from "../src/ops-app-only/memory.js";
import type { Caller } from "../src/types.js";
import { KEPLER_JS } from "./cli.js";
import { freshDataDir, freshStore, saved } from "./helpers.js";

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

describe("secondary topics", () => {
  async function setup(project?: string) {
    const store = freshStore();
    if (project) createProject(store, "user", { name: project });
    const m = await note(store, "Deploy fails on migration", "Deploy", project);
    await note(store, "Index the orders table", "Database", project);
    return { store, m, deploy: topicId(store, "Deploy"), database: topicId(store, "Database") };
  }
  const add = (store: Store, caller: Caller, ids: string[], destination: string) =>
    editTopic(store, caller, { action: "add_secondary", ids, destination });

  it("finds one memory from two topics without a copy", async () => {
    const { store, m, deploy, database } = await setup();
    const count = () => store.db.prepare("select count(*) from memory").pluck().get();
    const before = count();
    const r = add(store, "user", [m], database);
    expect(r.topicId).toBe(database);
    expect(count()).toBe(before);
    const entries = listTopics(store, "user", {}).memories.filter((x) => x.id === m);
    expect(entries).toEqual([
      { id: m, title: "Deploy fails on migration", topicId: deploy, also: [database] },
    ]);
  });

  it("lets an agent add a secondary topic without permission to name topics", async () => {
    const { store, m, database } = await setup();
    expect(add(store, "codex", [m], database).topicId).toBe(database);
    expect(refsOf(store, m)).toEqual([database]);
  });

  it.each([
    [
      "a loose memory",
      "File the memory under a topic first; a secondary topic needs a home topic.",
    ],
    ["its home topic", "That is already its home topic."],
    ["a memory in another project", "Only active memories in this project can be assigned."],
    ["an archived memory", "Only active memories in this project can be assigned."],
    ["a session summary", "Only active memories in this project can be assigned."],
    ["a fourth secondary topic", "A memory can be in at most 3 secondary topics."],
  ])("refuses %s", async (which, message) => {
    const { store, m, deploy, database } = await setup();
    let id = m;
    let destination = database;
    if (which === "a loose memory") id = await note(store, "Loose");
    if (which === "its home topic") destination = deploy;
    if (which === "a memory in another project") {
      createProject(store, "user", { name: "App" });
      id = await note(store, "Shaders", "Rendering", "App");
    }
    if (which === "an archived memory") forgetMemory(store, "user", { id: m });
    if (which === "a session summary")
      store.db.prepare("update memory set kind='session_summary' where id=?").run(m);
    if (which === "a fourth secondary topic") {
      for (const name of ["Ops", "Infra", "Incidents"]) {
        await note(store, `About ${name}`, name);
        add(store, "user", [m], topicId(store, name));
      }
    }
    expect(() => add(store, "user", [id], destination)).toThrow(message);
  });

  it("is idempotent", async () => {
    const { store, m, database } = await setup();
    add(store, "user", [m], database);
    add(store, "user", [m], database);
    expect(refsOf(store, m)).toEqual([database]);
    editTopic(store, "user", { action: "remove_secondary", ids: [m], destination: database });
    expect(() =>
      editTopic(store, "user", { action: "remove_secondary", ids: [m], destination: database }),
    ).not.toThrow();
    expect(refsOf(store, m)).toEqual([]);
  });

  it("undoes add_secondary and remove_secondary", async () => {
    const { store, m, database } = await setup();
    const added = add(store, "user", [m], database);
    editTopic(store, "user", { action: "undo", undoId: added.undoId ?? "" });
    expect(refsOf(store, m)).toEqual([]);
    add(store, "user", [m], database);
    const removed = editTopic(store, "user", {
      action: "remove_secondary",
      ids: [m],
      destination: database,
    });
    expect(refsOf(store, m)).toEqual([]);
    editTopic(store, "user", { action: "undo", undoId: removed.undoId ?? "" });
    expect(refsOf(store, m)).toEqual([database]);
  });

  it("works through MCP", async () => {
    const dataDir = freshDataDir();
    const store = openStore({ dataDir });
    const m = await note(store, "Deploy fails on migration", "Deploy");
    await note(store, "Index the orders table", "Database");
    const database = topicId(store, "Database");
    store.close();
    const client = new Client({ name: "qa-client", version: "1" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [KEPLER_JS, "mcp"],
        env: {
          ...(process.env as Record<string, string>),
          KEPLER_DATA_DIR: dataDir,
          KEPLER_CLIENT: "codex",
        },
      }),
    );
    try {
      const call = async (name: string, args: Record<string, unknown>) => {
        const r = await client.callTool({ name, arguments: args });
        const text = (r.content as { text?: string }[]).map((c) => c.text ?? "").join("");
        expect(r.isError, text).not.toBe(true);
        return JSON.parse(text);
      };
      await call("topic_edit", { action: "add_secondary", ids: [m], destination: database });
      const listed = await call("topic_list", {});
      expect(listed.memories.find((x: { id: string }) => x.id === m).also).toEqual([database]);
    } finally {
      await client.close();
    }
  });
});

// Subjects a text carries as #tags, each text with an axis of its own (as in
// topic-governance.test.ts): two texts on one subject are 0.64 alike.
const SUBJECTS = ["deploy", "db"];
const own = new Map<string, number>();
async function angledEmbedder(_dir: string, texts: string[]): Promise<Float32Array[]> {
  return texts.map((t) => {
    const v = new Float32Array(384);
    const tags = SUBJECTS.filter((s) => t.includes(`#${s}`));
    for (const s of tags) v[SUBJECTS.indexOf(s)] = 0.8 / Math.sqrt(tags.length);
    if (!own.has(t)) own.set(t, 10 + own.size);
    v[own.get(t) as number] = 0.6;
    const norm = Math.hypot(...v);
    return v.map((x) => x / norm);
  });
}

describe("filing by meaning", () => {
  it("does not count secondary memories as evidence", async () => {
    setEmbedderForTests(angledEmbedder);
    try {
      const store = freshStore();
      // The secondary topic's own members are on another subject, so it could only tie with
      // the home topic if the memories referencing it counted as its evidence.
      const made = async (name: string, size: number, tag: string) => {
        const ids: string[] = [];
        for (let i = 0; i < size; i++)
          ids.push(
            saved(
              await saveMemory(store, "user", {
                title: `${name} ${i}`,
                body: `Fact ${i} for ${name} #${tag}`,
              }),
            ).id,
          );
        const { topicId: id } = editTopic(store, "user", { action: "new", name, ids });
        await drain({ store, handlers: embedHandlers });
        return { id: id as string, ids };
      };
      const home = await made("Database", 5, "db");
      const secondary = await made("Deploy", 2, "deploy");
      editTopic(store, "user", {
        action: "add_secondary",
        ids: home.ids,
        destination: secondary.id,
      });
      const r = await saveMemory(store, "codex", {
        title: "Another one",
        body: "One more fact #db",
      });
      expect(r.status === "saved" && r.topic).toMatchObject({
        status: "assigned",
        topicId: home.id,
        by: "meaning",
      });
    } finally {
      setEmbedderForTests(null);
    }
  });
});

describe("merge and move with secondary topics", () => {
  /** Topics by name, each with one seed memory, and the memory under test with its home. */
  async function topics(home: string, ...others: string[]) {
    const store = freshStore();
    const m = await note(store, "Deploy fails on migration", home);
    for (const name of others) await note(store, `Seed for ${name}`, name);
    const id = (name: string) => topicId(store, name);
    return { store, m, id };
  }
  const merge = (store: Store, source: string, destination: string) =>
    editTopic(store, "user", { action: "merge", id: source, destination });
  /** No secondary topic equals its memory's home, and each memory shows once per topic. */
  function consistent(store: Store) {
    expect(
      store.db
        .prepare(
          "select count(*) from topic_ref r join topic_member m using(memory_id) where r.topic_id=m.topic_id",
        )
        .pluck()
        .get(),
    ).toBe(0);
    for (const entry of listTopics(store, "user", {}).memories) {
      const all = [entry.topicId, ...entry.also].filter(Boolean);
      expect(new Set(all).size).toBe(all.length);
    }
  }

  it("ref in the source, home in the destination: one home, no ref", async () => {
    const { store, m, id } = await topics("Database", "Migrations");
    rawRef(store, m, id("Migrations"));
    merge(store, id("Migrations"), id("Database"));
    expect([homeOf(store, m), refsOf(store, m)]).toEqual([id("Database"), []]);
    consistent(store);
  });

  it("ref in the source, home elsewhere: the ref moves to the destination", async () => {
    const { store, m, id } = await topics("Deploy", "Migrations", "Database");
    rawRef(store, m, id("Migrations"));
    merge(store, id("Migrations"), id("Database"));
    expect([homeOf(store, m), refsOf(store, m)]).toEqual([id("Deploy"), [id("Database")]]);
    consistent(store);
  });

  it("refs in both source and destination become one", async () => {
    const { store, m, id } = await topics("Deploy", "Migrations", "Database");
    rawRef(store, m, id("Migrations"));
    rawRef(store, m, id("Database"));
    merge(store, id("Migrations"), id("Database"));
    expect(refsOf(store, m)).toEqual([id("Database")]);
    consistent(store);
  });

  it("home in the source, ref in the destination: the home moves, no ref", async () => {
    const { store, m, id } = await topics("Migrations", "Database");
    rawRef(store, m, id("Database"));
    merge(store, id("Migrations"), id("Database"));
    expect([homeOf(store, m), refsOf(store, m)]).toEqual([id("Database"), []]);
    consistent(store);
  });

  it("moving the home onto a secondary topic replaces it", async () => {
    const { store, m, id } = await topics("Deploy", "Database");
    rawRef(store, m, id("Database"));
    editTopic(store, "user", { action: "move", ids: [m], destination: id("Database") });
    expect([homeOf(store, m), refsOf(store, m)]).toEqual([id("Database"), []]);
    consistent(store);
  });

  it("moving the memory to the belt drops its secondary topics", async () => {
    const { store, m, id } = await topics("Deploy", "Database");
    rawRef(store, m, id("Database"));
    editTopic(store, "user", { action: "move", ids: [m], destination: null });
    expect(listTopics(store, "user", {}).memories.find((x) => x.id === m)).toMatchObject({
      topicId: null,
      also: [],
    });
    consistent(store);
  });

  it("splitting a memory into a new topic keeps its secondary topics", async () => {
    const { store, m, id } = await topics("Deploy", "Database");
    rawRef(store, m, id("Database"));
    const { topicId: split } = editTopic(store, "user", {
      action: "new",
      name: "Rollouts",
      ids: [m],
    });
    expect([homeOf(store, m), refsOf(store, m)]).toEqual([split, [id("Database")]]);
    consistent(store);
  });

  it("redirects many references in one merge", async () => {
    const { store, id } = await topics("Deploy", "Migrations", "Database");
    const p = await note(store, "P", "Deploy");
    const q = await note(store, "Q", "Deploy");
    const r = await note(store, "R", "Database");
    for (const x of [p, q, r]) rawRef(store, x, id("Migrations"));
    expect(refsOf(store, r)).toEqual([id("Migrations")]);
    merge(store, id("Migrations"), id("Database"));
    expect(refsOf(store, p)).toEqual([id("Database")]);
    expect(refsOf(store, q)).toEqual([id("Database")]);
    expect([homeOf(store, r), refsOf(store, r)]).toEqual([id("Database"), []]);
    consistent(store);
  });
});

describe("also_topics on save", () => {
  async function scope(...names: string[]) {
    const store = freshStore();
    for (const name of names) await note(store, `Seed for ${name}`, name);
    return store;
  }
  const save = async (
    store: Store,
    caller: Caller,
    extra: { topic?: string; also_topics?: string[] },
  ) => {
    const r = await saveMemory(store, caller, {
      title: "Deploy fails on migration",
      body: "The deploy stops when a migration locks the orders table",
      force: true,
      ...extra,
    });
    if (r.status !== "saved") throw new Error("expected a save");
    return r;
  };

  it("files the home and a secondary topic in one save", async () => {
    const store = await scope("Deploy", "Database");
    const r = await save(store, "codex", { topic: "Deploy", also_topics: ["Database"] });
    expect(r.topic).toMatchObject({ status: "assigned", topicId: topicId(store, "Deploy") });
    expect(r.also).toEqual({
      filed: [{ topicId: topicId(store, "Database"), name: "Database", by: "name" }],
      skipped: [],
    });
    expect(listTopics(store, "codex", {}).memories.find((m) => m.id === r.memory.id)?.also).toEqual(
      [topicId(store, "Database")],
    );
  });

  it("leaves also out when no secondary topic was asked for", async () => {
    const store = await scope("Deploy");
    const r = await save(store, "codex", { topic: "Deploy" });
    expect("also" in r).toBe(false);
  });

  it("matches an old name", async () => {
    const store = await scope("Deploy", "Database");
    editTopic(store, "user", {
      action: "rename",
      id: topicId(store, "Database"),
      name: "Data store",
    });
    const r = await save(store, "codex", { topic: "Deploy", also_topics: ["Database"] });
    expect(r.also?.filed).toEqual([
      { topicId: topicId(store, "Data store"), name: "Data store", by: "alias" },
    ]);
  });

  it("never creates a topic, even for the user", async () => {
    const store = await scope("Deploy");
    const count = () => store.db.prepare("select count(*) from topic").pluck().get();
    const before = count();
    const r = await save(store, "user", { topic: "Deploy", also_topics: ["Brand new"] });
    expect(r.also).toEqual({ filed: [], skipped: [{ hint: "Brand new", reason: "no_match" }] });
    expect(count()).toBe(before);
  });

  it("skips the home and repeats", async () => {
    const store = await scope("Deploy", "Database");
    const r = await save(store, "codex", {
      topic: "Deploy",
      also_topics: ["deploy", "Database", "database"],
    });
    expect(r.also).toEqual({
      filed: [{ topicId: topicId(store, "Database"), name: "Database", by: "name" }],
      skipped: [{ hint: "deploy", reason: "home" }],
    });
  });

  it("caps at three", async () => {
    const names = ["Database", "Ops", "Infra", "Incidents", "Releases"];
    const store = await scope("Deploy", ...names);
    const r = await save(store, "codex", { topic: "Deploy", also_topics: names });
    expect(r.also?.filed.map((f) => f.name)).toEqual(["Database", "Ops", "Infra"]);
    expect(r.also?.skipped).toEqual([
      { hint: "Incidents", reason: "limit" },
      { hint: "Releases", reason: "limit" },
    ]);
  });

  it("skips every secondary topic while the memory stays loose", async () => {
    const store = await scope("Deploy", "Database");
    const r = await save(store, "codex", { topic: "Nothing like it", also_topics: ["Database"] });
    expect(r.topic.status).toBe("unassigned");
    expect(r.also).toEqual({ filed: [], skipped: [{ hint: "Database", reason: "no_home" }] });
    expect(refsOf(store, r.memory.id)).toEqual([]);
  });

  it("keeps the memory and its home when secondary filing fails", async () => {
    const store = await scope("Deploy", "Database");
    store.db.exec("drop table topic_ref"); // any error inside secondary filing
    const r = await save(store, "codex", { topic: "Deploy", also_topics: ["Database"] });
    expect(r.topic).toMatchObject({ status: "assigned", topicId: topicId(store, "Deploy") });
    expect(r.also).toEqual({ filed: [], skipped: [{ hint: "Database", reason: "failed" }] });
    const log = join(store.dataDir, "logs", "topics.log");
    expect(existsSync(log) && readFileSync(log, "utf8")).toContain(r.memory.id);
  });
});

describe("search and memory merge", () => {
  it("search and topic browsing return the same memory id", async () => {
    const store = freshStore();
    const m = await note(store, "Deploy fails on migration", "Deploy");
    await note(store, "Index the orders table", "Database");
    editTopic(store, "user", {
      action: "add_secondary",
      ids: [m],
      destination: topicId(store, "Database"),
    });
    const hits = await searchMemory(store, "user", { query: "Deploy fails on migration" });
    const hit = hits.find((h) => h.id === m);
    expect(hit).toMatchObject({
      type: "memory",
      topic: { id: topicId(store, "Deploy"), name: "Deploy" },
      alsoIn: [{ id: topicId(store, "Database"), name: "Database" }],
    });
    const listed = listTopics(store, "user", {}).memories.filter((x) => x.id === m);
    expect(listed.map((x) => [x.id, x.topicId, x.also])).toEqual([
      [m, topicId(store, "Deploy"), [topicId(store, "Database")]],
    ]);
  });

  it("names a loose memory's topic as null and leaves alsoIn out", async () => {
    const store = freshStore();
    const m = await note(store, "A loose memory about kites");
    const hit = (await searchMemory(store, "user", { query: "kites" })).find((h) => h.id === m);
    expect(hit?.topic).toBeNull();
    expect(hit && "alsoIn" in hit).toBe(false);
  });

  it("leaves topic fields off session hits", async () => {
    const store = freshStore();
    saveSessionSummary(store, "claude-code", {
      title: "Kite flying session",
      summary: "Worked on kites.",
    });
    const hits = await searchMemory(store, "user", { query: "kites" });
    const session = hits.find((h) => h.type === "session");
    expect(session).toBeDefined();
    expect(session && ("topic" in session || "alsoIn" in session)).toBe(false);
  });

  it("merging two memories keeps the archived one's topics as secondary topics", async () => {
    const store = freshStore();
    const x = await note(store, "Deploy fails on migration", "Deploy");
    const y = await note(store, "Migration locks the orders table", "Database");
    await note(store, "Seed for Incidents", "Incidents");
    editTopic(store, "user", {
      action: "add_secondary",
      ids: [y],
      destination: topicId(store, "Incidents"),
    });
    mergeMemories(store, "user", { keep: x, other: y });
    expect(homeOf(store, x)).toBe(topicId(store, "Deploy"));
    expect(refsOf(store, x)).toEqual(
      [topicId(store, "Database"), topicId(store, "Incidents")].sort(),
    );
  });

  it("a loose kept memory takes the archived one's home", async () => {
    const store = freshStore();
    const x = await note(store, "Deploy fails on migration");
    const y = await note(store, "Migration locks the orders table", "Database");
    await note(store, "Seed for Incidents", "Incidents");
    editTopic(store, "user", {
      action: "add_secondary",
      ids: [y],
      destination: topicId(store, "Incidents"),
    });
    mergeMemories(store, "user", { keep: x, other: y });
    expect(homeOf(store, x)).toBe(topicId(store, "Database"));
    expect(refsOf(store, x)).toEqual([topicId(store, "Incidents")]);
  });

  it("merging across scopes adds no secondary topic", async () => {
    const store = freshStore();
    createProject(store, "user", { name: "App" });
    const x = await note(store, "Deploy fails on migration", "Deploy");
    const y = await note(store, "Shaders compile slowly", "Rendering", "App");
    mergeMemories(store, "user", { keep: x, other: y });
    expect(homeOf(store, x)).toBe(topicId(store, "Deploy"));
    expect(refsOf(store, x)).toEqual([]);
  });
});
