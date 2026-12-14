// `kepler skills sync` and `kepler skills list`: the skill library from the command line. They
// call skills/ directly (the CLI never imports ops-app-only).
import { openStore } from "../db/open.js";
import { listSkillRows } from "../db/skill-rows.js";
import { syncSkills } from "./sync.js";

export const SKILLS_USAGE = "Usage: kepler skills <sync | list [--json]>\n";

export interface SkillsCommandDeps {
  dataDir?: string;
  env?: Record<string, string | undefined>;
  out?: (text: string) => void;
  err?: (text: string) => void;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export async function runSkillsCommand(
  argv: string[],
  deps: SkillsCommandDeps = {},
): Promise<number> {
  const out = deps.out ?? ((t: string) => process.stdout.write(t));
  const err = deps.err ?? ((t: string) => process.stderr.write(t));
  const [sub, ...rest] = argv;
  const json = rest.includes("--json");
  const allowed = sub === "list" ? ["--json"] : [];
  const unknown = rest.find((a) => !allowed.includes(a));
  if ((sub !== "sync" && sub !== "list") || unknown !== undefined) {
    err(unknown !== undefined ? `Unknown argument "${unknown}".\n${SKILLS_USAGE}` : SKILLS_USAGE);
    return 1;
  }

  const store = openStore(deps.dataDir ? { dataDir: deps.dataDir } : {});
  try {
    if (sub === "sync") {
      const r = await syncSkills(store, deps.env ? { env: deps.env } : {});
      const found = r.sources.filter((s) => s.status !== "not_found").length;
      const lines = [
        `Scanned ${plural(found, "skill folder")} (${r.sources.length - found} not found).`,
        `${plural(r.created, "new skill")}, ${plural(r.textChanged, "changed text")}, ${plural(r.renamed, "rename")}.`,
        `${plural(r.candidates, "install")} not seen, ${plural(r.missing, "install")} now missing, ${plural(r.returned, "install")} back.`,
        `${plural(r.removed, "skill")} no longer installed, ${plural(r.restored, "skill")} installed again.`,
      ];
      out(`${lines.join("\n")}\n`);
      return 0;
    }

    const rows = listSkillRows(store.db);
    if (json) {
      out(`${JSON.stringify(rows, null, 2)}\n`);
      return 0;
    }
    if (rows.length === 0) {
      out("No skills yet. Run kepler skills sync.\n");
      return 0;
    }
    for (const r of rows) {
      const name = r.namespace ? `${r.namespace}:${r.name}` : r.name;
      const where = r.removed_at ? "no longer installed" : (r.agents ?? "").split(",").join(", ");
      out(`${name}  (${where})\n`);
    }
    out(`${plural(rows.length, "skill")}.\n`);
    return 0;
  } finally {
    store.close();
  }
}
