import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { expect, it } from "vitest";
import { commitBinding, getPolicy, planBinding, savePolicy } from "../src/handoffs/access.js";
import { KEPLER_JS } from "./cli.js";
import { freshDataDir } from "./helpers.js";

async function connect(dir: string, name: string, key?: string) {
  const client = new Client({ name, version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [KEPLER_JS, "mcp"],
    env: {
      ...(process.env as Record<string, string>),
      KEPLER_DATA_DIR: dir,
      ...(key ? { KEPLER_HANDOFF_KEY: key } : {}),
    },
    stderr: "pipe",
  });
  await client.connect(transport);
  return client;
}
async function call(client: Client, tool: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name: "handoff_" + tool, arguments: args });
  return result.structuredContent as Record<string, unknown>;
}
it("continues across independent stdio clients, atomically claims work and respects revocation", async () => {
  const dir = freshDataDir(),
    binding = planBinding(dir, "test", dir, "Reader", "connect", undefined);
  if (!binding.change) throw Error();
  commitBinding(binding.change);
  const a = await connect(dir, "Writer"),
    b = await connect(dir, "Reviewer", binding.key);
  try {
    expect(await call(a, "create", { title: "No context", general: true })).toMatchObject({
      code: "invalid",
    });
    const { id } = await call(a, "create", {
      title: "Check notes",
      general: true,
      objective: "Cite sources",
    });
    expect(id).toBeTruthy();
    expect(await call(b, "list", { general: true, status: "open", limit: 1 })).toMatchObject({
      items: [{ id }],
    });
    expect(await call(b, "get", { id })).toMatchObject({ origin: { client: "Writer" } });
    const race = await Promise.all(
      [a, b].map((c) => call(c, "claim", { id, expected_version: 1 })),
    );
    const winner = race.findIndex((r) => r.claim_token);
    expect(race.filter((r) => r.claim_token)).toHaveLength(1);
    expect(race[1 - winner]?.code).toBe("changed_elsewhere");
    const owner = winner === 0 ? a : b;
    expect(
      await call(owner, "release", {
        id,
        expected_version: 2,
        claim_token: race[winner]?.claim_token,
      }),
    ).toMatchObject({ status: "open" });
    const claim = await call(b, "claim", { id, expected_version: 3 });
    expect(
      await call(b, "update", {
        id,
        expected_version: 4,
        claim_token: claim.claim_token,
        patch: { summary: "Source checked" },
      }),
    ).toMatchObject({ revision: 5 });
    expect(
      await call(b, "complete", { id, expected_version: 5, claim_token: claim.claim_token }),
    ).toMatchObject({ status: "completed" });
    const p = getPolicy(dir);
    savePolicy(dir, {
      ...p,
      connections: p.connections.map((c) => ({ ...c, all: false, general: false })),
    });
    expect(await call(b, "get", { id })).toMatchObject({ code: "not_found" });
    expect(await call(b, "list", {})).toMatchObject({ total: 0 });
  } finally {
    await Promise.all([a.close(), b.close()]);
  }
}, 30000);
