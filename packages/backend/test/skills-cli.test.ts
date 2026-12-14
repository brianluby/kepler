import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runKepler } from "./cli.js";
import { freshDataDir } from "./helpers.js";

function writeSkill(root: string, rel: string, name: string): void {
  mkdirSync(join(root, rel), { recursive: true });
  writeFileSync(join(root, rel, "SKILL.md"), `---\nname: ${name}\ndescription: D\n---\nBody\n`);
}

describe("kepler skills", () => {
  it("sync then list, from the sandboxed agent folders", () => {
    const home = mkdtempSync(join(tmpdir(), "skills-home-"));
    const env = {
      KEPLER_CLAUDE_HOME: join(home, ".claude"),
      KEPLER_CODEX_HOME: join(home, ".codex"),
      KEPLER_AGENTS_HOME: home,
    };
    writeSkill(join(home, ".claude", "skills"), "alpha", "alpha");
    writeSkill(join(home, ".agents", "skills"), "synced/b/alpha", "alpha");
    writeSkill(join(home, ".codex", "skills"), ".system/skill-creator", "skill-creator");
    const dataDir = freshDataDir();

    const sync = runKepler(["skills", "sync"], { dataDir, env });
    expect(sync.stderr).toBe("");
    expect(sync.code).toBe(0);
    expect(sync.stdout).toContain("Scanned 3 skill folders (0 not found).");
    expect(sync.stdout).toContain("2 new skills");

    const list = runKepler(["skills", "list"], { dataDir, env });
    expect(list.code).toBe(0);
    expect(list.stdout).toBe("alpha  (claude-code, shared)\nskill-creator  (codex)\n2 skills.\n");

    const json = runKepler(["skills", "list", "--json"], { dataDir, env });
    expect(JSON.parse(json.stdout).map((r: { name: string }) => r.name)).toEqual([
      "alpha",
      "skill-creator",
    ]);

    const again = runKepler(["skills", "sync"], { dataDir, env });
    expect(again.stdout).toContain("0 new skills, 0 changed texts, 0 renames.");
  });

  it("refuses unknown arguments", () => {
    const r = runKepler(["skills", "sync", "--json"], { dataDir: freshDataDir() });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('Unknown argument "--json"');
  });
});
