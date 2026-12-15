import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { openStore, type Store } from "../src/db/open.js";
import { linkMemories } from "../src/ops/links.js";
import {
  forgetMemory,
  memoryHistory,
  restoreMemory,
  saveMemory,
  updateMemory,
} from "../src/ops/memory.js";
import { createProject } from "../src/ops/projects.js";
import { editTopic, listTopics } from "../src/ops/topics.js";
import { spaceScene } from "../src/ops-app-only/space.js";
import type { Caller } from "../src/types.js";
import { freshDataDir, freshStore, saved } from "./helpers.js";

// The user (the app) may name a new topic when saving; agents can't (topic-governance.test.ts).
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
      body: "Details about " + title,
      project,
      topic,
      force: true,
    }),
  ).id;
}

it("sends secondary topics to the space for active memories only", async () => {
  const store = freshStore();
  const a = await note(store, "Deploy fails on migration", "Deploy");
  const b = await note(store, "Rollback the deploy", "Deploy");
  await note(store, "Index the orders table", "Database");
  const dbId = listTopics(store, "user", {}).topics.find((t) => t.name === "Database")?.id ?? "";
  editTopic(store, "user", { action: "add_secondary", ids: [a, b], destination: dbId });
  forgetMemory(store, "user", { id: b });
  expect(spaceScene(store).galaxy?.refs).toEqual([{ memoryId: a, topicId: dbId, actor: "user" }]);
});

it("reuses names per project and preserves the same star, topic and memory references on restart", async () => {
  const dataDir = freshDataDir();
  let store = openStore({ dataDir });
  try {
    const { id: project } = createProject(store, "user", { name: "Garden" });
    const a = await note(store, "Soil acidity", "Soil", "Garden");
    // An agent's hint reaches the same topic by name, whatever its case.
    const b = await note(store, "Compost", "soil", project, "codex");
    const c = await note(store, "Garden plans", undefined, project);
    const d = await note(store, "Home", "Soil");
    const initial = listTopics(store, "user", { project });
    expect(initial.topics).toHaveLength(1);
    const t = initial.topics[0];
    expect(t).toMatchObject({ name: "Soil", projectId: project, creator: "user" });
    expect(initial.memories.find((m) => m.id === c)?.topicId).toBeNull();
    expect(listTopics(store, "codex", {}).topics[0]?.id).not.toBe(t?.id);
    expect(spaceScene(store).galaxy?.links).toEqual([]);
    linkMemories(store, "user", { from: a, to: d, kind: "related" });
    linkMemories(store, "codex", { from: d, to: a, kind: "related" });
    store.close();
    store = openStore({ dataDir });
    expect(listTopics(store, "codex", { project })).toEqual(initial);
    const data = spaceScene(store).galaxy;
    expect(data?.links).toEqual([[a, d].sort()]);
    expect(
      data?.members
        .filter((m) => m.topicId === t?.id)
        .map((m) => m.memoryId)
        .sort(),
    ).toEqual([a, b].sort());
    forgetMemory(store, "user", { id: a });
    expect(spaceScene(store).galaxy?.links).toEqual([]);
    expect(spaceScene(store).galaxy?.members.some((m) => m.memoryId === a)).toBe(false);
    restoreMemory(store, "user", { id: a });
    expect(listTopics(store, "user", { project })).toEqual(initial);
    updateMemory(store, "user", { id: a, project: null });
    expect(listTopics(store, "user", {}).memories.find((m) => m.id === a)?.topicId).toBeNull();
  } finally {
    store.close();
  }
});

it("supports split, rename, release, merge and undo without rewriting a memory", async () => {
  const store = freshStore();
  const a = await note(store, "Draft", "Writing");
  const b = await note(store, "Copy edits", "Writing");
  const history = memoryHistory(store, "user", { id: b });
  const list = () => listTopics(store, "user", {});
  const home = list().topics[0]?.id;
  const { topicId: id } = editTopic(store, "user", {
    action: "new",
    name: "Proofs",
    id: home,
    ids: [b],
  });
  expect(list().memories.find((m) => m.id === a)?.topicId).toBe(home);
  expect(list().memories.find((m) => m.id === b)?.topicId).toBe(id);
  editTopic(store, "user", { action: "rename", id, name: "Editing" });
  const before = list();
  expect(before.topics[1]).toMatchObject({ id, name: "Editing", slot: 1 });
  const merge = editTopic(store, "user", { action: "merge", id, destination: home });
  expect(list().topics).toHaveLength(1);
  expect(list().memories.every((m) => m.topicId === home)).toBe(true);
  editTopic(store, "user", { action: "undo", undoId: merge.undoId ?? "" });
  expect(list()).toEqual(before);
  editTopic(store, "user", { action: "move", id, ids: [b], destination: null });
  expect(list().memories.find((m) => m.id === b)?.topicId).toBeNull();
  editTopic(store, "user", { action: "move", id: null, ids: [b], destination: id });
  expect(list()).toEqual(before);
  expect(memoryHistory(store, "user", { id: b })).toEqual(history);
});

it("rejects stale changes, mixed scopes and invalid edits atomically", async () => {
  const store = freshStore();
  const a = await note(store, "Parts", "Parts");
  const { id: project } = createProject(store, "user", { name: "Garden" });
  const b = await note(store, "Tools", "Equipment", project);
  const list = () => listTopics(store, "user", {});
  const original = list();
  const id = original.topics[0]?.id;
  const foreign = listTopics(store, "codex", { project }).topics[0]?.id;
  expect(() => editTopic(store, "user", { action: "new", name: "Mixed", ids: [a, b] })).toThrow();
  expect(() => editTopic(store, "user", { action: "new", name: "parts" })).toThrow();
  expect(() =>
    editTopic(store, "user", { action: "move", ids: [a], destination: foreign }),
  ).toThrow();
  expect(() => editTopic(store, "user", { action: "move", ids: [a], id: null })).toThrow();
  expect(list()).toEqual(original);
  const change = editTopic(store, "user", { action: "rename", id, name: "Supplies" });
  // Another client's later edit: an agent rename, which needs the user's permission.
  writeFileSync(
    join(store.dataDir, "config.json"),
    JSON.stringify({ topics: { agentsMayCreate: true } }),
  );
  const undo = { action: "undo" as const, undoId: change.undoId ?? "" };
  expect(() => editTopic(store, "codex", undo)).toThrow();
  editTopic(store, "codex", { action: "rename", id, name: "Inventory" });
  expect(() => editTopic(store, "user", undo)).toThrow();
  expect(list().topics[0]?.name).toBe("Inventory");
});

it("suggests only unassigned, mutually similar memories and never writes on discovery", async () => {
  const store = freshStore();
  const project = createProject(store, "user", { name: "Garden" }).id;
  const ids = await Promise.all(
    ["a", "b", "c", "unrelated", "archived"].map((title) => note(store, title)),
  );
  const filed = await note(store, "Already filed", "Personal");
  const other = await note(store, "Project note", undefined, project);
  const suggest = () => listTopics(store, "codex", { suggest: true });
  expect(suggest().suggestions).toEqual([]);
  const put = store.db.prepare("insert into memory_vec(rowid,embedding) values(?,?)");
  for (const id of [...ids, filed, other]) {
    const row = store.db.prepare("select rowid from memory where id=?").get(id) as {
      rowid: number;
    };
    const vec = new Float32Array(384);
    vec[id === ids[3] ? 1 : 0] = 1;
    put.run(BigInt(row.rowid), Buffer.from(vec.buffer));
  }
  forgetMemory(store, "user", { id: ids[4]! });
  const old = listTopics(store, "user", {});
  const groups = suggest().suggestions;
  expect(groups).toHaveLength(1);
  expect(groups[0]?.sort()).toEqual(ids.slice(0, 3).sort());
  expect(listTopics(store, "user", {})).toEqual(old);
  editTopic(store, "user", { action: "new", name: "Shared subject", ids: groups[0], id: null });
  expect(suggest().suggestions).toEqual([]);
});
