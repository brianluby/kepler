// The coding agents Kepler connects through a JSON config file of their own: Cursor, GitHub Copilot
// (VS Code), Gemini CLI, Antigravity and Zed (added 2026-12-12). One table says where each keeps its MCP servers
// and what Kepler's entry looks like; one set of functions plans, removes, reads and checks it.
//
// Each file is edited as text with jsonc-parser: only Kepler's own entry is inserted, replaced or
// removed, and every other byte (the user's other servers, comments, formatting) stays as it was.
// A file that doesn't parse is never touched (`config_invalid`).
//
// Their sessions are not captured: they use the memory tools over MCP only.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  applyEdits,
  type FormattingOptions,
  format,
  modify,
  type ParseError,
  parse,
  printParseErrorCode,
} from "jsonc-parser";
import type { ConfigAgent } from "../types.js";
import { detectFormat, type FileChange, isPlainObject, type JsonObject } from "./apply.js";
import { RUN_AS_NODE } from "./claude-code.js";
import { ConnectFailure } from "./errors.js";
import type { McpCommand } from "./verify.js";

type Env = Record<string, string | undefined>;

/** The name of Kepler's entry in every agent's servers object. */
export const KEPLER_ENTRY = "kepler";

export interface ConfigAgentSpec {
  id: ConfigAgent;
  name: string;
  /** The official page this agent's path and format were checked against. */
  docs: string;
  /** Folders or files whose presence says the agent is on this PC (or was set up on it). */
  presence(env: Env, platform?: NodeJS.Platform): string[];
  /** The file Kepler's entry goes in. */
  configPath(env: Env, platform?: NodeJS.Platform): string;
  /** The keys down to the object that holds the servers, e.g. ["mcpServers"]. */
  serversKey: readonly string[];
  /** Kepler's entry for the command this build runs. */
  entry(cmd: Required<McpCommand>): JsonObject;
  /** What to tell the person once it is connected (see ConnectNext). */
  next: "new_session" | "restart_app";
}

/**
 * The user's home folder for these agents. KEPLER_AGENTS_HOME stands in for it (and for
 * %APPDATA%, as <it>\AppData\Roaming) in tests and sandboxed development builds, so nothing here
 * can reach the real files there.
 */
export function agentsHome(env: Env = process.env): string {
  const sandbox = env.KEPLER_AGENTS_HOME?.trim();
  return sandbox || env.USERPROFILE || env.HOME || homedir();
}

/** %APPDATA%, or the sandbox's own when KEPLER_AGENTS_HOME is set. */
function appData(env: Env): string {
  const sandbox = env.KEPLER_AGENTS_HOME?.trim();
  if (sandbox) return join(sandbox, "AppData", "Roaming");
  return env.APPDATA || join(agentsHome(env), "AppData", "Roaming");
}

/**
 * An app's own settings folder: %APPDATA%\<name> on Windows, ~/Library/Application Support/<name>
 * on a Mac (the VS Code family's layout, code.visualstudio.com/docs/configure/settings).
 */
function appSettings(env: Env, platform: NodeJS.Platform, name: string): string {
  return platform === "darwin"
    ? join(agentsHome(env), "Library", "Application Support", name)
    : join(appData(env), name);
}

/**
 * Zed's settings folder: %APPDATA%\Zed on Windows, ~/.config/zed on a Mac and Linux
 * (zed.dev/docs/configuring-zed: "~/.config/zed/settings.json").
 */
function zedFolder(env: Env, platform: NodeJS.Platform): string {
  return platform === "win32" ? join(appData(env), "Zed") : join(agentsHome(env), ".config", "zed");
}

/** Copilot's folder: COPILOT_HOME when set (never in a sandbox), else ~/.copilot. */
function copilotHome(env: Env): string {
  if (!env.KEPLER_AGENTS_HOME?.trim() && env.COPILOT_HOME?.trim()) return env.COPILOT_HOME.trim();
  return join(agentsHome(env), ".copilot");
}

const stdioEntry = (cmd: Required<McpCommand>): JsonObject => ({
  command: cmd.command,
  args: cmd.args,
  env: cmd.env,
});

export const CONFIG_AGENT_SPECS: Record<ConfigAgent, ConfigAgentSpec> = {
  // https://cursor.com/docs/context/mcp (served as the "Grok Build" docs, checked 2026-12-12):
  // "Create ~/.cursor/mcp.json in your home directory for tools in every project". Top-level
  // `mcpServers`; a stdio server needs `type: "stdio"` and `command`, with optional `args` and `env`.
  cursor: {
    id: "cursor",
    name: "Cursor",
    docs: "https://cursor.com/docs/context/mcp",
    presence: (env) => [join(agentsHome(env), ".cursor")],
    configPath: (env) => join(agentsHome(env), ".cursor", "mcp.json"),
    serversKey: ["mcpServers"],
    entry: (cmd) => ({ type: "stdio", ...stdioEntry(cmd) }),
    next: "restart_app",
  },
  // https://code.visualstudio.com/docs/agents/reference/mcp-configuration (checked 2026-12-12):
  // "Use a server across your workspaces: $COPILOT_HOME/mcp-config.json, or ~/.copilot/mcp-config.json
  // when COPILOT_HOME is unset", with a top-level `mcpServers` and `type`, `command`, `args`, `env`,
  // `tools`. VS Code's profile mcp.json (the `servers` format) is the deprecated Local harness's, to
  // be removed in February 2027, so it is not written. The same file serves the Copilot CLI.
  copilot: {
    id: "copilot",
    name: "GitHub Copilot",
    docs: "https://code.visualstudio.com/docs/agents/reference/mcp-configuration",
    // VS Code's own settings folder (%APPDATA%\Code, code.visualstudio.com/docs/configure/settings)
    // counts too: its Copilot may not have made ~/.copilot yet.
    presence: (env, platform = process.platform) => [
      copilotHome(env),
      appSettings(env, platform, "Code"),
    ],
    configPath: (env) => join(copilotHome(env), "mcp-config.json"),
    serversKey: ["mcpServers"],
    entry: (cmd) => ({ type: "stdio", ...stdioEntry(cmd), tools: ["*"] }),
    next: "restart_app",
  },
  // https://github.com/google-gemini/gemini-cli/blob/main/docs/reference/configuration.md and
  // docs/tools/mcp-server.md (checked 2026-12-12): user settings at "~/.gemini/settings.json (where ~
  // is your home directory)"; "Add an mcpServers object to your settings.json file" with `command`,
  // `args`, `env`. Servers are found when Gemini CLI starts.
  "gemini-cli": {
    id: "gemini-cli",
    name: "Gemini CLI",
    docs: "https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md",
    // Its settings file, not ~/.gemini alone: Antigravity keeps its files in ~/.gemini too.
    presence: (env) => [join(agentsHome(env), ".gemini", "settings.json")],
    configPath: (env) => join(agentsHome(env), ".gemini", "settings.json"),
    serversKey: ["mcpServers"],
    entry: stdioEntry,
    next: "new_session",
  },
  // https://antigravity.google/docs/mcp (checked 2026-12-12): for the Antigravity app, IDE and CLI
  // alike, "The configuration file is located globally at ~/.gemini/config/mcp_config.json", with a
  // top-level `mcpServers` map; a local stdio server has `command`, `args` and `env`.
  antigravity: {
    id: "antigravity",
    name: "Antigravity",
    docs: "https://antigravity.google/docs/mcp",
    // Its config file, or the app's or the IDE's own %APPDATA% folder (seen on a Windows install;
    // not in the docs). Never ~/.gemini alone: Gemini CLI uses it too.
    presence: (env, platform = process.platform) => [
      join(agentsHome(env), ".gemini", "config", "mcp_config.json"),
      appSettings(env, platform, "Antigravity"),
      appSettings(env, platform, "Antigravity IDE"),
    ],
    configPath: (env) => join(agentsHome(env), ".gemini", "config", "mcp_config.json"),
    serversKey: ["mcpServers"],
    entry: stdioEntry,
    next: "restart_app",
  },
  // https://github.com/zed-industries/zed/blob/main/docs/src/configuring-zed.md ("Windows:
  // %APPDATA%\Zed\settings.json", "macOS: ~/.config/zed/settings.json", "JSON with support for //
  // comments") and docs/src/ai/mcp.md (checked 2026-12-12): `context_servers` with `command`,
  // `args`, `env`.
  zed: {
    id: "zed",
    name: "Zed",
    docs: "https://zed.dev/docs/ai/mcp",
    presence: (env, platform = process.platform) => [zedFolder(env, platform)],
    configPath: (env, platform = process.platform) =>
      join(zedFolder(env, platform), "settings.json"),
    serversKey: ["context_servers"],
    entry: stdioEntry,
    next: "restart_app",
  },
};

export function isConfigAgent(client: string): client is ConfigAgent {
  return Object.hasOwn(CONFIG_AGENT_SPECS, client);
}

/** The agent is on this PC: one of its folders or files exists. */
export function agentPresent(agent: ConfigAgent, env: Env = process.env): boolean {
  return CONFIG_AGENT_SPECS[agent].presence(env).some((dir) => existsSync(dir));
}

// --- Reading -----------------------------------------------------------------------------------

interface ReadText {
  /** The file's text without a BOM; "" when missing. */
  text: string;
  /** The file's bytes as read, null when it did not exist. */
  raw: string | null;
  bom: boolean;
}

function readText(path: string): ReadText {
  if (!existsSync(path)) return { text: "", raw: null, bom: false };
  const raw = readFileSync(path, "utf8");
  const bom = raw.startsWith("﻿");
  return { text: bom ? raw.slice(1) : raw, raw, bom };
}

const PARSE_OPTIONS = { allowTrailingComma: true, disallowComments: false } as const;

/** The file as a value, comments and trailing commas allowed. Throws `config_invalid` when it doesn't parse or isn't an object. */
export function parseAgentConfig(text: string, path: string): JsonObject {
  if (!text.trim()) return {};
  const errors: ParseError[] = [];
  const value = parse(text, errors, PARSE_OPTIONS) as unknown;
  if (errors.length > 0) {
    const first = errors[0] as ParseError;
    throw new ConnectFailure(
      "config_invalid",
      `${path} can't be read (${printParseErrorCode(first.error)} at offset ${first.offset}). Nothing was changed.`,
      { path },
    );
  }
  if (!isPlainObject(value))
    throw new ConnectFailure(
      "config_invalid",
      `${path} does not hold a JSON object. Nothing was changed.`,
      { path },
    );
  return value;
}

/** The servers object at `serversKey`, {} when absent. Throws `config_invalid` when it is something else. */
function serversIn(config: JsonObject, spec: ConfigAgentSpec, path: string): JsonObject {
  let node: unknown = config;
  for (const key of spec.serversKey) {
    node = isPlainObject(node) ? node[key] : undefined;
    if (node === undefined) return {};
  }
  if (!isPlainObject(node))
    throw new ConnectFailure(
      "config_invalid",
      `"${spec.serversKey.join(".")}" in ${path} is not an object. Nothing was changed.`,
      { path },
    );
  return node;
}

/** Kepler's entry in an agent's config, or null (no file, no entry, or a file that can't be read). */
export function readAgentEntry(agent: ConfigAgent, env: Env = process.env): JsonObject | null {
  const spec = CONFIG_AGENT_SPECS[agent];
  const path = spec.configPath(env);
  try {
    const entry = serversIn(parseAgentConfig(readText(path).text, path), spec, path)[KEPLER_ENTRY];
    return isPlainObject(entry) ? entry : null;
  } catch {
    return null;
  }
}

/** Kepler's entry without the parts a JSONC edit never changes: for comparing two configs. */
export function withoutKeplerEntry(text: string, serversKey: readonly string[]): string {
  const value = parse(text.replace(/^﻿/, ""), [], PARSE_OPTIONS) as unknown;
  if (!isPlainObject(value)) return JSON.stringify(value);
  let parent: unknown = value;
  for (const key of serversKey.slice(0, -1)) parent = isPlainObject(parent) ? parent[key] : null;
  const last = serversKey.at(-1) as string;
  if (isPlainObject(parent) && isPlainObject(parent[last])) {
    const { [KEPLER_ENTRY]: _kepler, ...rest } = parent[last];
    if (Object.keys(rest).length === 0) delete parent[last];
    else parent[last] = rest;
  }
  return JSON.stringify(value);
}

// --- Planning ----------------------------------------------------------------------------------

export interface AgentPlanInput {
  agent: ConfigAgent;
  env: Env;
  nodeExe: string;
  electronAsNode?: boolean;
  keplerJs: string;
  dataDir: string;
  handoffKey?: string;
}

/** The command an agent's entry runs: this build's Kepler, saving into `dataDir`, saying which agent it is. */
export function agentCommand({
  agent,
  nodeExe,
  electronAsNode,
  keplerJs,
  dataDir,
  handoffKey,
}: Omit<AgentPlanInput, "env">): Required<McpCommand> {
  return {
    command: nodeExe,
    args: [keplerJs, "mcp"],
    env: {
      ...(electronAsNode ? { [RUN_AS_NODE]: "1" } : {}),
      KEPLER_DATA_DIR: dataDir,
      KEPLER_CLIENT: agent,
      ...(handoffKey ? { KEPLER_HANDOFF_KEY: handoffKey } : {}),
    },
  };
}

function formattingOf(text: string): FormattingOptions {
  const format = detectFormat(text);
  const tabs = format.indent.includes("\t");
  return {
    insertSpaces: !tabs,
    tabSize: tabs ? 1 : Math.max(1, format.indent.length),
    eol: format.eol,
    insertFinalNewline: format.finalNewline,
  };
}

function changeOf(
  spec: ConfigAgentSpec,
  path: string,
  read: ReadText,
  after: string,
): FileChange[] {
  // The file's own bytes, BOM included, as Codex's are: the write checks `before` against the file.
  const full = `${read.bom ? "﻿" : ""}${after}`;
  if (read.raw !== null && full === read.raw) return [];
  return [
    {
      kind: "file",
      path,
      label: `${spec.name} config`,
      before: read.raw,
      after: full,
      text: full,
      raw: true,
      servers: spec.serversKey,
    },
  ];
}

/** Sets Kepler's entry in the agent's servers object. Empty when the file already has exactly that. */
export function planAgent(input: AgentPlanInput): FileChange[] {
  const spec = CONFIG_AGENT_SPECS[input.agent];
  const path = spec.configPath(input.env);
  const read = readText(path);
  const config = parseAgentConfig(read.text, path);
  serversIn(config, spec, path); // refuses a servers value that isn't an object
  const entry = spec.entry(agentCommand(input));
  const current = serversIn(config, spec, path)[KEPLER_ENTRY];
  if (JSON.stringify(current) === JSON.stringify(entry)) return [];
  // An empty or missing file is written whole; anything else is edited in place.
  const hasComments = /\/\/|\/\*/.test(read.text);
  if (Object.keys(config).length === 0 && !hasComments) {
    let fresh: JsonObject = { [KEPLER_ENTRY]: entry };
    for (const key of [...spec.serversKey].reverse()) fresh = { [key]: fresh };
    const { eol, indent } = detectFormat(read.text);
    const body = JSON.stringify(fresh, null, indent).replaceAll("\n", eol);
    return changeOf(spec, path, read, `${body}${eol}`);
  }
  return changeOf(
    spec,
    path,
    read,
    setInPlace(read.text, [...spec.serversKey, KEPLER_ENTRY], entry),
  );
}

/**
 * The text with `value` set at `path`, only the new value laid out in the file's own indentation:
 * the lines around it (another server written on one line, say) stay exactly as they were.
 */
function setInPlace(text: string, path: string[], value: unknown): string {
  const edits = modify(text, path, value, {});
  const out = applyEdits(text, edits);
  if (edits.length !== 1) return out;
  const edit = edits[0] as { offset: number; content: string };
  const range = { offset: edit.offset, length: edit.content.length };
  return applyEdits(out, format(out, range, formattingOf(text)));
}

/** Removes Kepler's entry, and the servers object when that leaves it empty. Never another server. */
export function planAgentDisconnect({
  agent,
  env,
}: Pick<AgentPlanInput, "agent" | "env">): FileChange[] {
  const spec = CONFIG_AGENT_SPECS[agent];
  const path = spec.configPath(env);
  const read = readText(path);
  if (read.raw === null) return [];
  const config = parseAgentConfig(read.text, path);
  const servers = serversIn(config, spec, path);
  if (!(KEPLER_ENTRY in servers)) return [];
  const alone = Object.keys(servers).length === 1;
  const target = alone ? [...spec.serversKey] : [...spec.serversKey, KEPLER_ENTRY];
  const after = applyEdits(read.text, modify(read.text, target, undefined, {}));
  return changeOf(spec, path, read, after);
}
