import { describe, expect, it, vi } from "vitest";
import { openStore } from "../src/db/open.js";
import {
  type Context,
  change,
  create,
  deleteArchived,
  get,
  history,
  list,
} from "../src/handoffs/core.js";
import { saveMemory } from "../src/ops/memory.js";
import { createProject } from "../src/ops/projects.js";
import { freshStore } from "./helpers.js";

function context(): Context {
  return {
    store: freshStore(),
    hours: 24,
    client: "Writer",
    connection: "a",
    grants: [],
    allows: () => true,
  };
}
const work = {
  general: true,
  title: "Field notes",
  objective: "Review interviews",
  tasks: [{ text: "Compare notes" }],
} as const;
const base = { ...work, tasks: [...work.tasks] };
describe("handoffs", () => {
  it("requires useful context, validates edits and preserves the original revision", () => {
    const a = context();
    for (const body of [{}, { objective: "  " }, { tasks: [{ text: "Done", done: true }] }])
      expect(() => create(a, { general: true, title: "Title", ...body })).toThrow();
    const { id } = create(a, { ...base, objective: undefined, status: "draft" });
    expect(() =>
      change(a, "update", { id, expected_version: 1, patch: { title: "  " } }),
    ).toThrow();
    change(a, "update", { id, expected_version: 1, patch: { title: "Published" }, publish: true });
    expect(get(a, { id })).toMatchObject({
      title: "Published",
      objective: "Compare notes",
      status: "open",
      revision: 2,
    });
    expect(history(a, { id, revision: 1 }).snapshot?.title).toBe("Field notes");
    expect(() => change(a, "claim", { id, expected_version: 1 })).toThrow(/changed/);
  });
  it("isolates General, project, memory and direct history access", async () => {
    const a = context(),
      project = createProject(a.store, "user", { name: "Research" });
    const b = { ...a, allows: (p: string | null) => p === project.id };
    const memory = await saveMemory(a.store, "user", {
      title: "Field",
      body: "Remember to consent",
      kind: "note",
      project: project.id,
    });
    if (memory.status !== "saved") throw Error("Expected saved memory");
    const { id } = create(a, base);
    expect(() => create(a, { ...base, memories: [memory.memory.id] })).toThrow();
    const p = create(b, {
      ...base,
      general: undefined,
      project: "Research",
      memories: [memory.memory.id],
    });
    expect(get(b, p).resources[0]?.state).toBe("current");
    expect(list(b, {}).total).toBe(1);
    expect(list(a, { general: true }).items.map((r) => r.id)).toEqual([id]);
    expect(() => get(b, { id })).toThrow();
    expect(() => history(b, { id })).toThrow();
    expect(() => change(b, "claim", { id, expected_version: 1 })).toThrow();
    expect(() => create(b, base)).toThrow();
    expect(() => list(a, { project: project.id, general: true })).toThrow();
  });
  it("recovers a stale claim at the boundary, rejects old tokens and keeps provenance across restart", () => {
    const a = context(),
      b = { ...a, client: "Researcher", connection: "b" };
    const { id } = create(a, base);
    const start = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(start);
    try {
      const first = change(a, "claim", { id, expected_version: 1 });
      vi.setSystemTime(start + 86400000 - 1);
      expect(() => change(b, "claim", { id, expected_version: 2, takeover: true })).toThrow();
      vi.setSystemTime(start + 86400000);
      expect(list(b, { eligible: true }).total).toBe(1);
      const second = change(b, "claim", { id, expected_version: 2, takeover: true });
      expect(() =>
        change(a, "complete", { id, expected_version: 3, claim_token: first.claim_token }),
      ).toThrow();
      change(b, "complete", { id, expected_version: 3, claim_token: second.claim_token });
      const store = openStore({ dataDir: a.store.dataDir });
      try {
        expect(get({ ...b, store }, { id }).status).toBe("completed");
        expect(history({ ...b, store }, { id }).items.map((x) => x.actor.client)).toEqual([
          "Researcher",
          "Researcher",
          "Writer",
          "Writer",
        ]);
      } finally {
        store.close();
      }
    } finally {
      vi.useRealTimers();
    }
  });
  it("publishes exactly one successor and rolls both sides back on failure", () => {
    const a = context(),
      first = create(a, base);
    const claim = change(a, "claim", { id: first.id, expected_version: 1 });
    const child = {
      ...base,
      parent_id: first.id,
      parent_expected_version: 2,
      claim_token: claim.claim_token,
    };
    expect(() => create(a, { ...child, objective: undefined, tasks: [] })).toThrow();
    expect(get(a, first).status).toBe("in_progress");
    const next = create(a, child);
    expect(get(a, first)).toMatchObject({ status: "archived", successor_id: next.id });
    expect(() => create(a, child)).toThrow();
    expect(list(a, {}).items.map((r) => r.id)).toEqual([next.id]);
    deleteArchived({ ...a, desktop: true }, { id: first.id, expected_version: 3 });
    expect(get(a, next).parent_id).toBe(first.id);
  });
});
