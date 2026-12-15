import { existsSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { readAgentEntry } from "../src/connect/agents.js";
import { applyChanges, type Change } from "../src/connect/apply.js";
import { codexConfigPath, codexHandoffKey } from "../src/connect/codex.js";
import { ConnectFailure } from "../src/connect/errors.js";
import { type PlanChangesInput, planChanges, renderChange } from "../src/connect/plan.js";
import { KeplerError } from "../src/errors.js";
import { accessFor, getPolicy, isLocalGrantPath, savePolicy } from "../src/handoffs/access.js";
import { createMcpServer } from "../src/mcp/server.js";
import { backupNow, restoreBackup } from "../src/ops-app-only/backup.js";
import { CONFIG_AGENTS } from "../src/types.js";
import { freshDataDir, freshStore } from "./helpers.js";

function desktop(dataDir: string, name = "client"): PlanChangesInput {
  return {
    client: "claude-desktop",
    action: "connect",
    dataDir,
    desktopConfig: join(dataDir, `${name}.json`),
    keplerJs: join(dataDir, "kepler.js"),
    nodeExe: process.execPath,
  };
}
const apply = (changes: Change[]) => applyChanges(changes, { now: new Date(), claude: null });
function readKey(input: PlanChangesInput): string {
  return JSON.parse(readFileSync(input.desktopConfig as string, "utf8")).mcpServers.kepler.env
    .KEPLER_HANDOFF_KEY;
}
const using = (key: string) => ({ KEPLER_HANDOFF_KEY: key, KEPLER_CLIENT: "same-name" });

describe("Handoff permissions", () => {
  it("rejects remote and relative grant paths before resolving files", () => {
    for (const path of [
      "https://example.test",
      "//example.test/share",
      "\\\\server\\share",
      "relative",
      "/folder/../other",
    ]) {
      expect(isLocalGrantPath(path)).toBe(false);
    }
  });
  it("blocks an unbound MCP session on the first restriction and keeps Memory and Skills running", async () => {
    const store = freshStore();
    const server = createMcpServer({ store, env: {} });
    const [front, back] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "claude-desktop", version: "1" });
    await server.connect(back);
    await client.connect(front);
    const call = (name: string) => client.callTool({ name, arguments: {} });
    try {
      expect((await call("handoff_list")).isError).toBeFalsy();
      await apply(planChanges(desktop(store.dataDir)));
      const policy = getPolicy(store.dataDir);
      savePolicy(store.dataDir, {
        ...policy,
        connections: policy.connections.map((c) => ({ ...c, all: false, general: false })),
      });
      expect((await call("handoff_list")).structuredContent).toMatchObject({ code: "denied" });
      expect((await call("memory_stats")).isError).toBeFalsy();
      expect((await call("skill_list")).isError).toBeFalsy();
    } finally {
      await client.close();
      await server.close();
    }
  });
  it("makes distinct bindings even for two same-name clients and keeps local grants private", async () => {
    const dir = freshDataDir();
    const one = desktop(dir, "one"),
      two = desktop(dir, "two");
    const changes = planChanges(one);
    expect(existsSync(join(dir, "handoff-access.json"))).toBe(false);
    expect(accessFor(dir, {})).toMatchObject({ all: true, grants: [] });
    expect(() => accessFor(dir, using(""))).toThrow(KeplerError);
    expect(() => accessFor(dir, using("unrecognized"))).toThrow(KeplerError);
    await apply(changes);
    await apply(planChanges(two));
    const key = readKey(one);
    const other = readKey(two);
    expect(key).not.toBe(other);
    expect(changes.map(renderChange).join("")).not.toContain(key);
    const error = new ConnectFailure("verify_failed", key, { detail: key });
    expect(error.message + error.detail).not.toContain(key);
    const data = getPolicy(dir);
    expect(JSON.stringify(data)).not.toContain(key);
    expect(readFileSync(join(dir, "handoff-access.json"), "utf8")).not.toContain(key);
    const [a, b] = data.connections;
    if (!a || !b) throw new Error("missing connections");
    expect(a.name).toBe(b.name);
    expect(a.id).not.toBe(b.id);
    expect(accessFor(dir, using(key))).toEqual(a);
    expect(accessFor(dir, using(other))).toEqual(b);
    a.all = false;
    a.general = false;
    a.projects = ["project-1"];
    const file = join(dir, "source.txt");
    writeFileSync(file, "example");
    a.grants = [{ project: "project-1", path: file, folder: false }];
    b.grants = [{ project: null, path: dir, folder: true }];
    data.hours = 6;
    const saved = savePolicy(dir, data);
    expect(saved.restricted).toBe(true);
    expect(getPolicy(dir).hours).toBe(6);
    expect(accessFor(dir, using(key))).toEqual({
      ...a,
      grants: [{ project: "project-1", path: realpathSync.native(file), folder: false }],
    });
    expect(accessFor(dir, using(other)).grants).toEqual([
      { project: null, path: realpathSync.native(dir), folder: true },
    ]);
    expect(() => accessFor(dir, { KEPLER_CLIENT: "claude-desktop" })).toThrow(KeplerError);
    a.grants = [];
    a.all = true;
    savePolicy(dir, data);
    expect(accessFor(dir, using(key)).grants).toEqual([]);
    expect(() => accessFor(dir, {})).toThrow(KeplerError);
  });
  it("keeps a binding on repair and rotates missing credentials without losing restrictions", async () => {
    const dir = freshDataDir();
    const input = desktop(dir);
    await apply(planChanges(input));
    const old = readKey(input);
    const policy = getPolicy(dir);
    const c = policy.connections[0];
    if (!c) throw new Error("missing binding");
    c.all = false;
    c.general = false;
    savePolicy(dir, policy);
    expect(planChanges(input)).toEqual([]);
    const repair = planChanges({ ...input, keplerJs: join(dir, "updated.js") });
    expect(repair.map(renderChange).join("")).not.toContain(old);
    await apply(repair);
    expect(readKey(input)).toBe(old);
    writeFileSync(input.desktopConfig as string, "{}");
    await apply(planChanges(input));
    const next = readKey(input);
    expect(next).not.toBe(old);
    expect(() => accessFor(dir, using(old))).toThrow(KeplerError);
    expect(accessFor(dir, using(next))).toEqual(c);
    const disconnect = planChanges({ ...input, action: "disconnect" });
    expect(disconnect.map(renderChange).join("")).not.toContain(next);
    await apply(disconnect);
    expect(() => accessFor(dir, using(next))).toThrow(KeplerError);
    expect(getPolicy(dir).connections).toEqual([]);
    await apply(planChanges(input));
    expect(readKey(input)).not.toBe(next);
    expect(() => accessFor(dir, using(next))).toThrow(KeplerError);
    writeFileSync(input.desktopConfig as string, "{}");
    await apply(planChanges({ ...input, action: "disconnect" }));
    expect(getPolicy(dir).connections).toEqual([]);
  });
  it("rejects credential, name, grant and stale ID edits without damaging the saved policy", async () => {
    const dir = freshDataDir();
    await apply(planChanges(desktop(dir)));
    const policy = getPolicy(dir);
    const c = policy.connections[0];
    if (!c) throw new Error("missing binding");
    for (const edit of [
      { connections: [] },
      { hours: 0 },
      { connections: [c, c] },
      { connections: [{ ...c, digest: "fake" }] },
      { connections: [{ ...c, name: "wrong" }] },
      { connections: [{ ...c, grants: [{ project: null, path: dir, folder: false }] }] },
      { connections: [{ ...c, grants: [{ project: null, path: "relative", folder: false }] }] },
    ])
      expect(() => savePolicy(dir, { ...policy, ...edit })).toThrow(KeplerError);
    expect(getPolicy(dir)).toEqual(policy);
  });
  it("denies corrupt settings and refuses a missing restricted policy even after a restore", async () => {
    const store = freshStore();
    const dir = store.dataDir;
    const input = desktop(dir);
    await apply(planChanges(input));
    const key = readKey(input);
    const backup = await backupNow(store);
    const data = getPolicy(dir);
    const c = data.connections[0];
    if (!c) throw new Error("missing binding");
    c.all = false;
    savePolicy(dir, data);
    await restoreBackup(store, backup);
    expect(accessFor(dir, using(key))).toEqual(c);
    const file = join(dir, "handoff-access.json");
    for (const broken of ["{", "{}", JSON.stringify(data)]) {
      writeFileSync(file, broken);
      expect(() => accessFor(dir, {})).toThrow(KeplerError);
      expect(() => accessFor(dir, using(key))).toThrow(KeplerError);
      expect(() => savePolicy(dir, data)).toThrow(KeplerError);
    }
    unlinkSync(file);
    expect(() => accessFor(dir, {})).toThrow(KeplerError);
  });
  it("binds the Codex TOML server, Claude plugin and JSONC agents only through their launch environments", async () => {
    const dataDir = freshDataDir();
    const env = {
      KEPLER_CODEX_HOME: join(dataDir, "codex"),
      KEPLER_CLAUDE_HOME: join(dataDir, "claude"),
      KEPLER_AGENTS_HOME: join(dataDir, "agents"),
    };
    for (const client of ["codex", "claude-code", ...CONFIG_AGENTS] as const) {
      const input = { ...desktop(dataDir), client, env };
      const changes = planChanges(input);
      await apply(changes);
      const key =
        client === "codex"
          ? codexHandoffKey(codexConfigPath(env))
          : client === "claude-code"
            ? JSON.parse(
                readFileSync(
                  join(dataDir, "claude-plugin", "plugins", "kepler", ".mcp.json"),
                  "utf8",
                ),
              ).mcpServers.kepler.env.KEPLER_HANDOFF_KEY
            : (readAgentEntry(client, env)?.env as Record<string, string> | undefined)
                ?.KEPLER_HANDOFF_KEY;
      expect(key).toMatch(/^kh1_[a-f0-9]{64}$/);
      expect(changes.map(renderChange).join("")).not.toContain(key);
      expect(accessFor(dataDir, using(key)).all).toBe(true);
      if (client !== "claude-code") expect(planChanges(input)).toEqual([]);
      await apply(planChanges({ ...input, action: "disconnect" }));
      expect(() => accessFor(dataDir, using(key))).toThrow(KeplerError);
    }
  });
});
