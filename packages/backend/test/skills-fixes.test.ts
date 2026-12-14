import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { getMeta, setMeta } from "../src/db/meta.js";
import { openStore, writeTx } from "../src/db/open.js";
import {
  getSkill,
  getSkillByIdentity,
  installsForSkill,
  installsForSource,
} from "../src/db/skill-rows.js";
import { MODEL_ID, setEmbedderForTests } from "../src/embed/model.js";
import { createHost } from "../src/host/host.js";
import { drain } from "../src/jobs/worker.js";
import { SKILL_CATEGORIES } from "../src/skills/categories.js";
import {
  anchorVectors,
  classifyVector,
  forgetAnchorsForTests,
  KEYWORD_BONUS,
  REVIEW_MARGIN,
  skillKeywordText,
} from "../src/skills/classify.js";
import { embedSkill } from "../src/skills/handlers.js";
import { listSkillSources } from "../src/skills/sources.js";
import { sourcesLinkedInto, syncSkills } from "../src/skills/sync.js";
import { freshDataDir, freshStore } from "./helpers.js";

afterEach(() => setEmbedderForTests(null));

const json = (path: string, value: unknown): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
};
const skill = (dir: string, name: string, body = "Body."): void => {
  mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, name, "SKILL.md"), `---\nname: ${name}\ndescription: d\n---\n${body}\n`);
};
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean, ms = 5_000): Promise<void> {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await wait(25);
}

function sandbox() {
  const root = mkdtempSync(join(tmpdir(), "skills-fixes-"));
  const claude = join(root, "claude");
  const env = {
    KEPLER_CLAUDE_HOME: claude,
    KEPLER_CODEX_HOME: join(root, "codex"),
    KEPLER_AGENTS_HOME: join(root, "agents"),
    KEPLER_CLAUDE_DATA_DIR: join(root, "Claude-Data"),
  };
  return {
    root,
    env,
    claudeSkills: join(claude, "skills"),
    agentsSkills: join(root, "agents", ".agents", "skills"),
    pluginDir: join(
      root,
      "Claude-Data",
      "claude_abc",
      "local-agent-mode-sessions",
      "skills-plugin",
      "org",
      "acct",
    ),
  };
}

// ---- 1. categories ----
const AXES = SKILL_CATEGORIES.filter((c) => c.anchors.length > 0);
async function axisEmbed(_dir: string, texts: string[]): Promise<Float32Array[]> {
  return texts.map((t) => {
    const v = new Float32Array(384);
    AXES.forEach((c, i) => {
      if (c.anchors.includes(t)) v[i] = 1;
      if (t.includes(`[${c.id}]`)) v[i] = 1;
    });
    if (v.every((x) => x === 0)) v[300] = 1;
    return v;
  });
}

describe("categories", () => {
  it("has Planning & workflow and Media & motion, each with several anchors; margin 0.03", () => {
    for (const id of ["planning-workflow", "media-motion"]) {
      const c = SKILL_CATEGORIES.find((x) => x.id === id);
      expect(c?.anchors.length).toBeGreaterThanOrEqual(3);
    }
    expect(SKILL_CATEGORIES.every((c) => c.id === "other" || c.anchors.length >= 3)).toBe(true);
    expect(REVIEW_MARGIN).toBe(0.03);
  });

  it("keywords in the name or description tip a near tie, never past the floor", () => {
    const unit = (i: number, w = 1): Float32Array => {
      const v = new Float32Array(4);
      v[i] = w;
      return v;
    };
    const anchors = new Map([
      ["media-motion", [unit(0)]],
      ["ui-design", [unit(1)]],
    ]);
    // Equidistant between the two anchors.
    const v = new Float32Array([0.7, 0.7, 0, 0]);
    expect(classifyVector(v, anchors).confidence).toBeCloseTo(0, 5);
    const text = skillKeywordText({ name: "gsap-core", description: "Tweens and easing." });
    const tipped = classifyVector(v, anchors, text);
    expect(tipped.category).toBe("media-motion");
    expect(tipped.confidence).toBeCloseTo(KEYWORD_BONUS, 5);
    // Far from every anchor: Other, whatever the words say.
    expect(classifyVector(unit(3), anchors, text).category).toBe("other");
  });

  it("sorts a planning skill and a media skill into the new categories", async () => {
    setEmbedderForTests(axisEmbed);
    const store = freshStore();
    const sb = sandbox();
    skill(sb.claudeSkills, "plan", "Plan first. [planning-workflow]");
    skill(sb.claudeSkills, "anim", "Animate. [media-motion]");
    await syncSkills(store, { env: sb.env });
    await drain({ store, handlers: { embed_skill: embedSkill } });
    expect(getSkillByIdentity(store.db, "", "plan")?.category).toBe("planning-workflow");
    expect(getSkillByIdentity(store.db, "", "anim")?.category).toBe("media-motion");
    store.close();
  });

  it("new anchors re-sort the model's skills from their stored vectors, and only those", async () => {
    setEmbedderForTests(axisEmbed);
    const store = freshStore();
    const sb = sandbox();
    for (const n of ["m", "h", "u"]) skill(sb.claudeSkills, n, "Plan first. [planning-workflow]");
    await syncSkills(store, { env: sb.env });
    await drain({ store, handlers: { embed_skill: embedSkill } });
    const id = (n: string) => (getSkillByIdentity(store.db, "", n) as { id: string }).id;
    writeTx(store, () => {
      const set = store.db.prepare(
        "update skill set category = 'coding', category_source = ?, reviewed_hash = content_hash where id = ?",
      );
      set.run("model", id("m")); // an old wrong guess
      set.run("haiku", id("h"));
      set.run("user", id("u"));
      // The anchors on file are from an older anchor set.
      setMeta(store.db, `skill_anchors:${MODEL_ID}`, JSON.stringify({ hash: "old", vectors: {} }));
    });
    forgetAnchorsForTests();
    await anchorVectors(store);
    const cat = (n: string) => getSkill(store.db, id(n))?.category;
    expect(cat("m")).toBe("planning-workflow");
    expect(cat("h")).toBe("coding");
    expect(cat("u")).toBe("coding");
    expect(getMeta(store.db, `skill_anchors:${MODEL_ID}`)).not.toContain('"hash":"old"');
    store.close();
  });
});

// ---- 2. mirror ----
describe("synced mirror", () => {
  const bucket = (sb: ReturnType<typeof sandbox>) => join(sb.claudeSkills, "synced", "b1");

  it("a synced skill the skills-plugin lists joins the plugin's skill; others stay bare", async () => {
    const sb = sandbox();
    const store = freshStore();
    skill(join(sb.pluginDir, "skills"), "pdf", "Same text.");
    json(join(sb.pluginDir, "manifest.json"), { skills: [{ skillId: "pdf", enabled: true }] });
    skill(bucket(sb), "pdf", "Same text.");
    skill(bucket(sb), "my-upload", "Mine.");
    skill(join(sb.agentsSkills, "synced", "b1"), "pdf", "Same text.");
    await syncSkills(store, { env: sb.env });

    const pdf = getSkillByIdentity(store.db, "anthropic-skills", "pdf");
    expect(pdf).toBeDefined();
    expect(getSkillByIdentity(store.db, "", "pdf")).toBeUndefined();
    expect(getSkillByIdentity(store.db, "", "my-upload")).toBeDefined();
    const sources = installsForSkill(store.db, (pdf as { id: string }).id).map((i) => i.source);
    expect(sources.sort()).toEqual(
      ["claude-code", "plugin:desktop-skills:org/acct", "shared"].sort(),
    );
    store.close();
  });

  it("keeps them bare when no manifest is found", async () => {
    const sb = sandbox();
    const store = freshStore();
    skill(bucket(sb), "pdf", "Text.");
    expect(listSkillSources(store.db, sb.env)[0]?.mirror).toBeUndefined();
    await syncSkills(store, { env: sb.env });
    expect(getSkillByIdentity(store.db, "", "pdf")).toBeDefined();
    expect(getSkillByIdentity(store.db, "anthropic-skills", "pdf")).toBeUndefined();
    store.close();
  });

  it("a manifest that appears later moves the install to the plugin's skill", async () => {
    const sb = sandbox();
    const store = freshStore();
    skill(bucket(sb), "pdf", "Text.");
    await syncSkills(store, { env: sb.env });
    const bare = getSkillByIdentity(store.db, "", "pdf");
    expect(bare).toBeDefined();

    json(join(sb.pluginDir, "manifest.json"), { skills: [{ skillId: "pdf", enabled: true }] });
    skill(join(sb.pluginDir, "skills"), "pdf", "Text.");
    await syncSkills(store, { env: sb.env });
    const ns = getSkillByIdentity(store.db, "anthropic-skills", "pdf") as { id: string };
    expect(
      installsForSkill(store.db, ns.id)
        .map((i) => i.source)
        .sort(),
    ).toEqual(["claude-code", "plugin:desktop-skills:org/acct"]);
    // The install moved away: the bare skill has none left and is removed.
    expect(installsForSkill(store.db, (bare as { id: string }).id)).toHaveLength(0);
    expect(getSkill(store.db, (bare as { id: string }).id)?.removed_at).not.toBeNull();
    store.close();
  });
});

// ---- 3. follow-up scan, 4. link rescan ----
describe("host: removal follow-up and linked sources", () => {
  const sourceState = (store: ReturnType<typeof freshStore>, id: string) =>
    installsForSource(store.db, id).map((r) => r.missing_state);

  it("a watched removal is confirmed by one follow-up scan, which stops on close", async () => {
    const sb = sandbox();
    skill(sb.claudeSkills, "keep", "K.");
    skill(sb.claudeSkills, "gone", "G.");
    const store = openStore({ dataDir: freshDataDir() });
    let skew = 0;
    const host = createHost(store, {
      onError: () => {},
      kickWorker: () => true,
      skills: {
        scanDelayMs: 20,
        debounceMs: 60,
        everyMs: 600_000,
        followUpMs: 400,
        env: sb.env,
        now: () => new Date(Date.now() + skew),
      },
    });
    try {
      await until(() => installsForSource(store.db, "claude-code").length === 2);
      rmSync(join(sb.claudeSkills, "gone"), { recursive: true });
      await until(() => sourceState(store, "claude-code").includes("candidate"));
      expect(sourceState(store, "claude-code")).toContain("candidate");
      skew = 20_000; // past the 10 s the rule waits; only the follow-up scan can use it
      await until(() => sourceState(store, "claude-code").includes("missing"));
      expect(sourceState(store, "claude-code")).toContain("missing");
    } finally {
      host.close();
    }
    store.close();
  });

  it("closing the host drops a pending follow-up", async () => {
    const sb = sandbox();
    skill(sb.claudeSkills, "gone", "G.");
    const store = openStore({ dataDir: freshDataDir() });
    let skew = 0;
    const host = createHost(store, {
      onError: () => {},
      kickWorker: () => true,
      skills: {
        scanDelayMs: 20,
        debounceMs: 60,
        everyMs: 600_000,
        followUpMs: 300,
        env: sb.env,
        now: () => new Date(Date.now() + skew),
      },
    });
    await until(() => installsForSource(store.db, "claude-code").length === 1);
    rmSync(join(sb.claudeSkills, "gone"), { recursive: true });
    await until(() => sourceState(store, "claude-code").includes("candidate"));
    host.close();
    skew = 20_000;
    await wait(700);
    expect(sourceState(store, "claude-code")).toEqual(["candidate"]);
    store.close();
  });

  it("matches linked source roots in either direction without matching partial paths", async (ctx) => {
    const sb = sandbox();
    skill(sb.agentsSkills, "real", "R.");
    mkdirSync(sb.env.KEPLER_CLAUDE_HOME, { recursive: true });
    try {
      symlinkSync(sb.agentsSkills, sb.claudeSkills, "junction");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EPERM") throw error;
      return ctx.skip();
    }
    const store = freshStore();
    try {
      await syncSkills(store, { env: sb.env });
      expect(sourcesLinkedInto(store.db, sb.agentsSkills, "shared")).toEqual(["claude-code"]);
      expect(sourcesLinkedInto(store.db, sb.claudeSkills, "claude-code")).toEqual(["shared"]);
      expect(sourcesLinkedInto(store.db, join(sb.agentsSkills, "rea"), "x")).toEqual([]);
    } finally {
      store.close();
    }
  });

  it("a change under ~/.agents also rescans claude-code, whose link no watcher sees", async () => {
    const sb = sandbox();
    skill(sb.agentsSkills, "real", "One.");
    mkdirSync(sb.claudeSkills, { recursive: true });
    try {
      symlinkSync(join(sb.agentsSkills, "real"), join(sb.claudeSkills, "real"), "junction");
    } catch {
      return;
    }
    const store = openStore({ dataDir: freshDataDir() });
    const host = createHost(store, {
      onError: () => {},
      kickWorker: () => true,
      skills: { scanDelayMs: 20, debounceMs: 60, everyMs: 600_000, env: sb.env },
    });
    try {
      await until(
        () =>
          installsForSource(store.db, "claude-code").length === 1 &&
          installsForSource(store.db, "shared").length === 1,
      );
      const before = installsForSource(store.db, "claude-code")[0]?.content_hash;
      writeFileSync(
        join(sb.agentsSkills, "real", "SKILL.md"),
        "---\nname: real\ndescription: d\n---\nTwo, longer.\n",
      );
      await until(() => installsForSource(store.db, "claude-code")[0]?.content_hash !== before);
      const a = installsForSource(store.db, "claude-code")[0]?.content_hash;
      const b = installsForSource(store.db, "shared")[0]?.content_hash;
      expect(a).not.toBe(before);
      expect(a).toBe(b);
    } finally {
      host.close();
    }
    store.close();
  });
});
