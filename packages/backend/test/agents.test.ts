// The other coding agents (connect/agents.ts): Cursor, GitHub Copilot, Gemini CLI, Antigravity and Zed. Each is
// wired by Kepler's one entry in its own JSON config, edited in place: every other server, comment
// and indent stays; Disconnect takes out only Kepler's entry; a broken file is never touched.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import {
  agentPresent,
  agentsHome,
  CONFIG_AGENT_SPECS,
  planAgent,
  planAgentDisconnect,
  readAgentEntry,
} from "../src/connect/agents.js";
import { applyChanges } from "../src/connect/apply.js";
import { ConnectFailure } from "../src/connect/errors.js";
import { agentState } from "../src/connect/status.js";
import { verifyAgent } from "../src/connect/verify.js";
import { callerFor } from "../src/mcp/server.js";
import {
  createConnectRunner,
  planConnection,
  silentRepairAllowed,
} from "../src/ops-app-only/connect.js";
import { CONFIG_AGENTS, type ConfigAgent } from "../src/types.js";
import { freshDataDir, freshStore } from "./helpers.js";

const KEPLER_JS = fileURLToPath(new URL("../dist/kepler.js", import.meta.url));
const NOW = new Date(2026, 11, 12, 9, 0, 0);

let root: string;
let env: Record<string, string>;
let dataDir: string;
beforeEach(() => {
  root = freshDataDir();
  dataDir = join(root, "Kepler");
  mkdirSync(dataDir, { recursive: true });
  // The real profile's paths are set too, to prove KEPLER_AGENTS_HOME wins over them.
  env = {
    USERPROFILE: join(root, "real-profile"),
    APPDATA: join(root, "real-profile", "AppData", "Roaming"),
    COPILOT_HOME: join(root, "real-copilot"),
    KEPLER_AGENTS_HOME: join(root, "agents"),
  };
});

// Where an app keeps its own settings in the sandbox, on the machine running the tests.
const appFolder = (name: string) =>
  process.platform === "darwin"
    ? join(root, "agents", "Library", "Application Support", name)
    : join(root, "agents", "AppData", "Roaming", name);
const zedFolder = () =>
  process.platform === "win32"
    ? join(root, "agents", "AppData", "Roaming", "Zed")
    : join(root, "agents", ".config", "zed");
const pathOf = (agent: ConfigAgent) => CONFIG_AGENT_SPECS[agent].configPath(env);
const write = (agent: ConfigAgent, text: string) => {
  mkdirSync(dirname(pathOf(agent)), { recursive: true });
  writeFileSync(pathOf(agent), text);
};
const read = (agent: ConfigAgent) => readFileSync(pathOf(agent), "utf8");
const plan = (agent: ConfigAgent, keplerJs = KEPLER_JS) =>
  planAgent({ agent, env, nodeExe: process.execPath, keplerJs, dataDir });
const apply = (changes: ReturnType<typeof plan>) =>
  applyChanges(changes, { claude: null, now: NOW });

describe("where each agent's config is", () => {
  it("every path is inside KEPLER_AGENTS_HOME, never the real profile or COPILOT_HOME", () => {
    for (const agent of CONFIG_AGENTS) {
      expect(pathOf(agent).startsWith(join(root, "agents"))).toBe(true);
    }
    expect(pathOf("cursor")).toBe(join(root, "agents", ".cursor", "mcp.json"));
    expect(pathOf("copilot")).toBe(join(root, "agents", ".copilot", "mcp-config.json"));
    expect(pathOf("gemini-cli")).toBe(join(root, "agents", ".gemini", "settings.json"));
    expect(pathOf("antigravity")).toBe(
      join(root, "agents", ".gemini", "config", "mcp_config.json"),
    );
    expect(pathOf("zed")).toBe(join(zedFolder(), "settings.json"));
  });

  it("on a Mac: Zed in ~/.config/zed, VS Code and Antigravity in Application Support", () => {
    const mac = { HOME: "/Users/u" };
    const zed = CONFIG_AGENT_SPECS.zed;
    expect(zed.configPath(mac, "darwin")).toBe(join("/Users/u", ".config", "zed", "settings.json"));
    expect(zed.presence(mac, "darwin")).toEqual([join("/Users/u", ".config", "zed")]);
    const support = join("/Users/u", "Library", "Application Support");
    expect(CONFIG_AGENT_SPECS.copilot.presence(mac, "darwin")).toContain(join(support, "Code"));
    expect(CONFIG_AGENT_SPECS.antigravity.presence(mac, "darwin")).toEqual(
      expect.arrayContaining([join(support, "Antigravity"), join(support, "Antigravity IDE")]),
    );
    for (const agent of CONFIG_AGENTS) {
      for (const path of [
        CONFIG_AGENT_SPECS[agent].configPath(mac, "darwin"),
        ...CONFIG_AGENT_SPECS[agent].presence(mac, "darwin"),
      ]) {
        expect(path).not.toContain("AppData");
      }
    }
  });

  it("on a Mac with the sandbox: still inside KEPLER_AGENTS_HOME", () => {
    for (const agent of CONFIG_AGENTS) {
      expect(
        CONFIG_AGENT_SPECS[agent].configPath(env, "darwin").startsWith(join(root, "agents")),
      ).toBe(true);
    }
  });

  it("without the sandbox: the user's profile, %APPDATA% and COPILOT_HOME", () => {
    const real = { USERPROFILE: "C:\\Users\\u", APPDATA: "C:\\Users\\u\\AppData\\Roaming" };
    expect(agentsHome(real)).toBe("C:\\Users\\u");
    expect(CONFIG_AGENT_SPECS.cursor.configPath(real, "win32")).toBe(
      join("C:\\Users\\u", ".cursor", "mcp.json"),
    );
    expect(CONFIG_AGENT_SPECS.zed.configPath(real, "win32")).toBe(
      join("C:\\Users\\u\\AppData\\Roaming", "Zed", "settings.json"),
    );
    expect(
      CONFIG_AGENT_SPECS.copilot.configPath({ ...real, COPILOT_HOME: "D:\\cp" }, "win32"),
    ).toBe(join("D:\\cp", "mcp-config.json"));
  });

  it("an agent is on this PC when one of its folders exists", () => {
    expect(agentPresent("cursor", env)).toBe(false);
    mkdirSync(join(root, "agents", ".cursor"), { recursive: true });
    expect(agentPresent("cursor", env)).toBe(true);
    // Copilot: VS Code's settings folder counts before ~/.copilot exists.
    expect(agentPresent("copilot", env)).toBe(false);
    mkdirSync(appFolder("Code"), { recursive: true });
    expect(agentPresent("copilot", env)).toBe(true);
  });

  it("~/.gemini alone is neither Gemini CLI nor Antigravity: each has its own sign", () => {
    mkdirSync(join(root, "agents", ".gemini"), { recursive: true });
    expect(agentPresent("gemini-cli", env)).toBe(false);
    expect(agentPresent("antigravity", env)).toBe(false);
    // Antigravity: its app's own settings folder (or its own config file).
    mkdirSync(appFolder("Antigravity"), { recursive: true });
    expect(agentPresent("antigravity", env)).toBe(true);
    expect(agentPresent("gemini-cli", env)).toBe(false);
    // Gemini CLI: its settings file.
    writeFileSync(join(root, "agents", ".gemini", "settings.json"), "{}\n");
    expect(agentPresent("gemini-cli", env)).toBe(true);
  });

  it("Antigravity's entry goes in ~/.gemini/config/mcp_config.json next to the user's servers", async () => {
    const dir = join(root, "agents", ".gemini", "config");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "mcp_config.json"),
      '{\n  "mcpServers": {\n    "other": { "serverUrl": "https://example.com/mcp/" }\n  }\n}\n',
    );
    await apply(plan("antigravity"));
    const config = JSON.parse(readFileSync(join(dir, "mcp_config.json"), "utf8"));
    expect(config.mcpServers.other).toEqual({ serverUrl: "https://example.com/mcp/" });
    expect(config.mcpServers.kepler).toMatchObject({
      command: process.execPath,
      env: { KEPLER_CLIENT: "antigravity" },
    });
    expect(config.mcpServers.kepler).not.toHaveProperty("type");
  });
});

describe("connect writes Kepler's one entry", () => {
  it.each(CONFIG_AGENTS)(
    "%s: a missing file is created with the entry, which names the agent",
    async (agent) => {
      const changes = plan(agent);
      expect(changes).toHaveLength(1);
      expect(changes[0]).toMatchObject({ kind: "file", path: pathOf(agent), before: null });
      await apply(changes);
      const entry = readAgentEntry(agent, env);
      expect(entry).toMatchObject({
        command: process.execPath,
        args: [KEPLER_JS, "mcp"],
        env: { KEPLER_DATA_DIR: dataDir, KEPLER_CLIENT: agent },
      });
      const key = CONFIG_AGENT_SPECS[agent].serversKey[0] as string;
      expect(Object.keys(JSON.parse(read(agent)))).toEqual([key]);
      // Connecting again changes nothing.
      expect(plan(agent)).toEqual([]);
    },
  );

  it("Cursor and Copilot entries say stdio; Copilot's offers every tool", () => {
    expect(CONFIG_AGENT_SPECS.cursor.entry({ command: "n", args: [], env: {} })).toMatchObject({
      type: "stdio",
    });
    expect(CONFIG_AGENT_SPECS.copilot.entry({ command: "n", args: [], env: {} })).toMatchObject({
      type: "stdio",
      tools: ["*"],
    });
    expect(
      CONFIG_AGENT_SPECS["gemini-cli"].entry({ command: "n", args: [], env: {} }),
    ).not.toHaveProperty("type");
  });

  it("keeps the user's other servers, settings, comments and tabs byte for byte (Zed)", async () => {
    const before = [
      "// Zed settings",
      "{",
      '\t"theme": "One Dark", // my theme',
      '\t"context_servers": {',
      '\t\t"other": { "command": "x" }',
      "\t}",
      "}",
      "",
    ].join("\n");
    write("zed", before);
    await apply(plan("zed"));
    const after = read("zed");
    expect(after).toContain("// Zed settings");
    expect(after).toContain('"theme": "One Dark", // my theme');
    expect(after).toContain('\t\t"other": { "command": "x" }');
    expect(after).toMatch(/\n\t\t"kepler": \{/);
    // Disconnect puts the file back exactly as it was.
    await apply(planAgentDisconnect({ agent: "zed", env }));
    expect(read("zed")).toBe(before);
  });

  it("keeps CRLF line ends and a BOM", async () => {
    write("gemini-cli", '\uFEFF{\r\n  "theme": "Default"\r\n}\r\n');
    await apply(plan("gemini-cli"));
    const after = read("gemini-cli");
    expect(after.startsWith("\uFEFF")).toBe(true);
    expect(after.replace(/\r\n/g, "")).not.toContain("\n");
    expect(readAgentEntry("gemini-cli", env)).not.toBeNull();
  });

  it("backs up the file it changes", async () => {
    write("cursor", '{ "mcpServers": { "other": { "command": "x" } } }\n');
    const result = await apply(plan("cursor"));
    expect(result.backupFolders).toEqual([dirname(pathOf("cursor"))]);
    const backups = readdirSync(dirname(pathOf("cursor"))).filter((f) => f !== "mcp.json");
    expect(backups.length).toBe(1);
  });

  it("a file that can't be read is never touched (config_invalid, with its path)", () => {
    write("cursor", "{ not json");
    let error: unknown;
    try {
      plan("cursor");
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ConnectFailure);
    expect(error).toMatchObject({ code: "config_invalid" });
    expect((error as ConnectFailure).info().path).toBe(pathOf("cursor"));
    expect(read("cursor")).toBe("{ not json");
  });

  it("a servers value that isn't an object is refused", () => {
    write("copilot", '{ "mcpServers": [] }');
    expect(() => plan("copilot")).toThrow(ConnectFailure);
  });
});

describe("disconnect takes out only Kepler's entry", () => {
  it("leaves the other servers", async () => {
    write("cursor", '{ "mcpServers": { "other": { "command": "x" } } }\n');
    await apply(plan("cursor"));
    await apply(planAgentDisconnect({ agent: "cursor", env }));
    expect(JSON.parse(read("cursor"))).toEqual({ mcpServers: { other: { command: "x" } } });
  });

  it("drops the servers object it leaves empty, and nothing else", async () => {
    write("gemini-cli", '{ "theme": "Default" }\n');
    await apply(plan("gemini-cli"));
    await apply(planAgentDisconnect({ agent: "gemini-cli", env }));
    expect(JSON.parse(read("gemini-cli"))).toEqual({ theme: "Default" });
  });

  it("is empty when there is nothing of Kepler's (or no file)", () => {
    expect(planAgentDisconnect({ agent: "zed", env })).toEqual([]);
    write("zed", '{ "context_servers": { "other": {} } }');
    expect(planAgentDisconnect({ agent: "zed", env })).toEqual([]);
  });
});

describe("status and the check", () => {
  it("not connected, connected, then out of date when the kepler.js is gone", async () => {
    expect(agentState("cursor", dataDir, env)).toBe("not_connected");
    await apply(plan("cursor"));
    expect(agentState("cursor", dataDir, env)).toBe("connected");
    await apply(plan("cursor", join(root, "gone", "kepler.js")));
    expect(agentState("cursor", dataDir, env)).toBe("out_of_date");
  });

  it("the check fails without an entry, and runs the entry the file holds", async () => {
    expect(await verifyAgent("zed", env)).toMatchObject({ ok: false, code: "verify_failed" });
    await apply(plan("zed", join(root, "gone", "kepler.js")));
    expect(await verifyAgent("zed", env)).toMatchObject({ ok: false, code: "program_missing" });
  });

  it("Kepler's MCP server records each agent by the KEPLER_CLIENT its entry sets", () => {
    for (const agent of CONFIG_AGENTS)
      expect(callerFor("some-editor", { KEPLER_CLIENT: agent })).toBe(agent);
    expect(callerFor(undefined, { KEPLER_CLIENT: "not-an-agent" })).toBe("claude-desktop");
  });
});

describe("the app's connect for the agents", () => {
  it("a development build may connect them only inside KEPLER_AGENTS_HOME", async () => {
    const { KEPLER_AGENTS_HOME: _sandbox, ...unsandboxed } = env;
    await expect(
      planConnection({
        client: "cursor",
        action: "connect",
        keplerJs: KEPLER_JS,
        nodeExe: process.execPath,
        dataDir,
        env: unsandboxed,
        claude: null,
      }),
    ).rejects.toMatchObject({ details: { code: "dev_build" } });
    expect(existsSync(join(root, "real-profile", ".cursor"))).toBe(false);
    const ok = await planConnection({
      client: "cursor",
      action: "connect",
      keplerJs: KEPLER_JS,
      nodeExe: process.execPath,
      dataDir,
      env,
      claude: null,
    });
    expect(ok.changes[0]?.path).toBe(pathOf("cursor"));
  });

  it("the one tap connects an agent asked for by name, checks it, and the status lists it", async () => {
    mkdirSync(join(root, "agents", ".gemini"), { recursive: true });
    const checked: string[] = [];
    const r = createConnectRunner({
      store: freshStore(),
      target: { keplerJs: KEPLER_JS, nodeExe: process.execPath, env },
      locate: async () => null,
      registryGitDirs: async () => [],
      verify: {
        agent: async (agent) => {
          checked.push(agent);
          return { ok: true };
        },
      },
      now: () => NOW,
    });
    r.start({ clients: ["gemini-cli", "cursor"] });
    const done = await r.settled();
    expect(done?.clients.map((c) => [c.client, c.state, c.next])).toEqual([
      ["gemini-cli", "connected", "new_session"],
      ["cursor", "connected", "restart_app"],
    ]);
    expect(checked).toEqual(["gemini-cli", "cursor"]);
    const status = await r.status();
    expect(status.agents?.["gemini-cli"]).toMatchObject({ present: true, state: "connected" });
    // Cursor's folder was made by connecting it.
    expect(status.agents?.cursor).toMatchObject({ present: true, state: "connected" });
    expect(status.agents?.zed).toMatchObject({ present: false, state: "not_connected" });
  });

  it("the default tap still means the Claude apps only", async () => {
    mkdirSync(join(root, "agents", ".cursor"), { recursive: true });
    const r = createConnectRunner({
      store: freshStore(),
      target: { keplerJs: KEPLER_JS, nodeExe: process.execPath, env },
      locate: async () => null,
      registryGitDirs: async () => [],
      now: () => NOW,
    });
    r.start();
    const done = await r.settled();
    expect(done?.clients.map((c) => c.client)).toEqual(["claude-code", "claude-desktop"]);
    expect(existsSync(pathOf("cursor"))).toBe(false);
  });

  it("after an update, repair rewrites an agent's entry without a tap, keeping its other servers", async () => {
    const install = join(root, "Programs", "Kepler");
    mkdirSync(join(install, "resources", "kepler"), { recursive: true });
    const keplerJs = join(install, "resources", "kepler", "kepler.js");
    const exe = join(install, "Kepler.exe");
    writeFileSync(keplerJs, "");
    writeFileSync(exe, "");
    write("zed", '{\n  // mine\n  "context_servers": { "other": { "command": "x" } }\n}\n');
    const r = createConnectRunner({
      store: freshStore(),
      target: { keplerJs, nodeExe: exe, electronAsNode: true, env },
      locate: async () => null,
      registryGitDirs: async () => [],
      verify: { agent: async () => ({ ok: true }) },
      now: () => NOW,
    });
    r.start({ clients: ["zed"] });
    await r.settled();
    expect((await r.status()).agents?.zed?.state).toBe("connected");
    // An older build wrote an older env: same kepler.js, so only a plan can tell.
    write(
      "zed",
      read("zed").replace('"KEPLER_CLIENT": "zed"', '"KEPLER_CLIENT": "zed", "OLD": "1"'),
    );
    expect((await r.status()).agents?.zed).toMatchObject({ state: "out_of_date", matches: false });
    const repaired = await r.repair({ packaged: true });
    expect(repaired?.clients.map((c) => [c.client, c.state])).toEqual([["zed", "connected"]]);
    expect(read("zed")).toContain("// mine");
    expect(read("zed")).not.toContain('"OLD"');
    expect(readAgentEntry("zed", env)).not.toHaveProperty("env.OLD");
  });

  it("a silent repair is refused when the plan would touch more than Kepler's entry", () => {
    const base = {
      packaged: true,
      state: "out_of_date" as const,
      entryPaths: [process.execPath],
      entryDataDirs: [dataDir],
      installDirs: [dirname(process.execPath)],
      dataDir,
    };
    const change = (before: string, after: string) => ({
      kind: "file" as const,
      path: "x",
      label: "x",
      before,
      after,
      text: after,
      raw: true as const,
      servers: ["mcpServers"],
    });
    expect(
      silentRepairAllowed({
        ...base,
        changes: [
          change(
            '{ "mcpServers": { "kepler": { "command": "a" } } }',
            '{ "mcpServers": { "kepler": { "command": "b" } } }',
          ),
        ],
      }).allowed,
    ).toBe(true);
    expect(
      silentRepairAllowed({
        ...base,
        changes: [
          change(
            '{ "mcpServers": { "kepler": { "command": "a" }, "other": {} } }',
            '{ "mcpServers": { "kepler": { "command": "b" } } }',
          ),
        ],
      }).allowed,
    ).toBe(false);
  });
});
