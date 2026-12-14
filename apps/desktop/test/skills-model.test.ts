import type { SkillEntry, SkillHit } from "@kepler/backend/protocol";
import { describe, expect, it } from "vitest";
import {
  folderOf,
  groupSkills,
  inPlace,
  lineDiff,
  matchRanges,
  parseInline,
  parseMarkdown,
  readingView,
  splitHits,
} from "../src/renderer/src/sheets/skills/model";

const skill = (over: Partial<SkillEntry>): SkillEntry => ({
  id: over.name ?? "x",
  namespace: "",
  name: "x",
  ref: over.name ?? "x",
  description: "",
  summary: null,
  category: "coding",
  categoryLabel: "Coding",
  categorySource: "model",
  agents: ["claude-code"],
  removed: false,
  archived: false,
  updatedAt: "2026-12-14T00:00:00Z",
  ...over,
});

describe("skills model", () => {
  it("shows archived skills only under Archived and removed ones only under Removed", () => {
    const live = skill({ name: "live" });
    const gone = skill({ name: "gone", removed: true, agents: [] });
    const filed = skill({ name: "filed", archived: true });
    const all = [live, gone, filed];
    expect(all.filter((s) => inPlace(s, { type: "all" }))).toEqual([live]);
    expect(all.filter((s) => inPlace(s, { type: "removed" }))).toEqual([gone]);
    expect(all.filter((s) => inPlace(s, { type: "archived" }))).toEqual([filed]);
  });

  it("puts a skill with no category under Not sorted yet", () => {
    const s = skill({ category: null, categoryLabel: "", categorySource: null });
    expect(inPlace(s, { type: "category", id: "unsorted" })).toBe(true);
    expect(inPlace(s, { type: "category", id: "coding" })).toBe(false);
  });

  it("groups by category in the categories' order, names A to Z", () => {
    const groups = groupSkills(
      [
        skill({ name: "b", category: "coding" }),
        skill({ name: "z", category: "ui-design" }),
        skill({ name: "a", category: "coding" }),
      ],
      { type: "all" },
    );
    expect(groups.map((g) => g.key)).toEqual(["ui-design", "coding"]);
    expect(groups[1]?.items.map((s) => s.name)).toEqual(["a", "b"]);
  });

  it("groups inside a category by where the skill came from, your own first", () => {
    const groups = groupSkills(
      [skill({ name: "p", namespace: "superpowers" }), skill({ name: "mine" })],
      { type: "category", id: "coding" },
    );
    expect(groups.map((g) => g.label)).toEqual(["Your skills", "superpowers"]);
  });

  it("keeps only the hits near the top score as close", () => {
    const hit = (id: string, score: number) => ({ id, score }) as SkillHit;
    const both = splitHits([hit("a", 0.032), hit("b", 0.03), hit("c", 0.016)]);
    expect(both.close.map((h) => h.id)).toEqual(["a", "b"]);
    expect(both.weak.map((h) => h.id)).toEqual(["c"]);
    // Found one way only, even the best hit is not close.
    expect(splitHits([hit("a", 0.016)]).close).toEqual([]);
  });

  it("finds the query's words for marking", () => {
    expect(matchRanges("Review UI code", "ui review")).toEqual([
      [0, 6],
      [7, 9],
    ]);
    expect(matchRanges("anything", "a")).toEqual([]);
  });

  it("drops a heading and first paragraph that repeat the name and description", () => {
    const body =
      "---\nname: lint\ndescription: Lints code.\nlicense: MIT\n---\n# lint\nLints code.\n\nRun it.";
    const view = readingView(body, "lint", "Lints code.");
    expect(view.front).toEqual([["license", "MIT"]]);
    expect(view.text.trim()).toBe("Run it.");
  });

  it("reads Markdown as blocks without any HTML", () => {
    const blocks = parseMarkdown("## Steps\n- one\n- two\n\n<script>x</script>\n```\ncode\n```");
    expect(blocks).toEqual([
      { type: "heading", level: 2, text: "Steps" },
      { type: "list", ordered: false, items: ["one", "two"] },
      { type: "paragraph", text: "<script>x</script>" },
      { type: "code", text: "code" },
    ]);
    expect(parseInline("use `rg` **now**")).toEqual([
      { type: "text", text: "use " },
      { type: "code", text: "rg" },
      { type: "text", text: " " },
      { type: "strong", text: "now" },
    ]);
  });

  it("diffs two texts line by line", () => {
    expect(lineDiff("a\nb\nc", "a\nc\nd")).toEqual([
      { sign: " ", text: "a" },
      { sign: "−", text: "b" },
      { sign: " ", text: "c" },
      { sign: "+", text: "d" },
    ]);
  });

  it("opens the folder a skill file is in", () => {
    expect(folderOf("C:\\Users\\me\\.claude\\skills\\lint\\SKILL.md")).toBe(
      "C:\\Users\\me\\.claude\\skills\\lint",
    );
  });
});
