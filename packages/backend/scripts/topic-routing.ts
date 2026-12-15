// Dev script (not bundled): measures topic routing with the model Kepler ships, to set
// ASSIGN_SIMILARITY and ASSIGN_MARGIN in src/search/topic-score.ts. It routes the labelled probes in
// topic-samples.json, every sample member held out of its own topic, and every member of the
// other project (which should all stay unassigned), then scores a grid of thresholds.
// A wrong filing is worse than a memory left in the belt, so the result to look for is the
// largest recall with no wrong filing, and a pair inside that safe region rather than on its edge.
// Run: KEPLER_DATA_DIR=<absolute data dir with the model> node packages/backend/scripts/topic-routing.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { env, pipeline } from "@huggingface/transformers";
import {
  ASSIGN_MARGIN,
  ASSIGN_SIMILARITY,
  decide,
  scoreTopics,
  TOPIC_EVIDENCE,
  type TopicScore,
} from "../src/search/topic-score.ts";

const dataDir = process.env.KEPLER_DATA_DIR;
if (!dataDir || !/^([a-z]:|\/)/i.test(dataDir))
  throw new Error("Set KEPLER_DATA_DIR to an absolute path.");
env.cacheDir = join(dataDir, "models");
env.localModelPath = join(dataDir, "models");
env.allowRemoteModels = false;

interface Samples {
  projects: Record<string, Record<string, string[]>>;
  probes: { project: string; expect: string | string[]; text: string }[];
}
/** How many closest members a topic's score averages; TOPIC_EVIDENCE unless TOPIC_K is set. */
const K = Number(process.env.TOPIC_K) || TOPIC_EVIDENCE;
const samples = JSON.parse(
  readFileSync(new URL("./topic-samples.json", import.meta.url), "utf8"),
) as Samples;

const extractor = await pipeline(
  "feature-extraction",
  "Xenova/paraphrase-multilingual-MiniLM-L12-v2",
  { dtype: "q8" },
);
const cache = new Map<string, Float32Array>();
const vec = async (t: string) => {
  let v = cache.get(t);
  if (!v) {
    v = Float32Array.from(
      (await extractor(t, { pooling: "mean", normalize: true })).data as Float32Array,
    );
    cache.set(t, v);
  }
  return v;
};

type Expect = string | string[]; // a topic, "none", or two acceptable topics (ambiguous)
interface Case {
  label: string;
  kind: "match" | "none" | "ambiguous";
  expect: Expect;
  scores: TopicScore[];
}
const kindOf = (e: Expect): Case["kind"] =>
  Array.isArray(e) ? "ambiguous" : e === "none" ? "none" : "match";

/**
 * Every case, with topics renamed by `merge` (topic -> merged topic). Merging makes larger topics,
 * whose top-3 mean runs higher: the check that the thresholds don't only hold for small topics.
 */
async function build(merge: Record<string, string> = {}): Promise<Case[]> {
  const as = (topic: string) => merge[topic] ?? topic;
  const relabel = (e: Expect): Expect => {
    if (!Array.isArray(e)) return e === "none" ? e : as(e);
    const both = [...new Set(e.map(as))];
    return both.length === 1 ? (both[0] as string) : both;
  };
  async function members(project: string, skip?: string) {
    const out: { topicId: string; vector: Float32Array }[] = [];
    for (const [topicId, texts] of Object.entries(samples.projects[project] ?? {}))
      for (const t of texts)
        if (t !== skip) out.push({ topicId: as(topicId), vector: await vec(t) });
    return out;
  }
  const cases: Case[] = [];
  for (const p of samples.probes) {
    const expect = relabel(p.expect);
    cases.push({
      label: p.text.split("\n")[0] ?? "",
      kind: kindOf(expect),
      expect,
      scores: scoreTopics(await vec(p.text), await members(p.project), K),
    });
  }
  const names = Object.keys(samples.projects);
  for (const project of names) {
    for (const [topicId, texts] of Object.entries(samples.projects[project] ?? {})) {
      for (const t of texts) {
        cases.push({
          label: `held out: ${t.split("\n")[0]}`,
          kind: "match",
          expect: as(topicId),
          scores: scoreTopics(await vec(t), await members(project, t), K),
        });
        for (const other of names.filter((n) => n !== project)) {
          cases.push({
            label: `other project: ${t.split("\n")[0]}`,
            kind: "none",
            expect: "none",
            scores: scoreTopics(await vec(t), await members(other), K),
          });
        }
      }
    }
  }
  return cases;
}

const cases = await build();
// The first two topics of each project merged into one twice as large.
const merged = await build(
  Object.fromEntries(
    Object.values(samples.projects).flatMap((topics) => {
      const [a, b] = Object.keys(topics);
      return a && b
        ? [
            [a, `${a}+${b}`],
            [b, `${a}+${b}`],
          ]
        : [];
    }),
  ),
);
await extractor.dispose();

function evaluate(assign: number, margin: number, set: Case[] = cases) {
  let wrong = 0,
    right = 0,
    matches = 0,
    ambiguousFiled = 0;
  const errors: string[] = [];
  for (const c of set) {
    const d = decide(c.scores, assign, margin);
    if (c.kind === "match") matches++;
    if (!d.topicId) continue;
    if (c.kind === "match" && d.topicId === c.expect) right++;
    else if (c.kind === "ambiguous" && (c.expect as string[]).includes(d.topicId)) ambiguousFiled++;
    else {
      wrong++;
      errors.push(`${c.label} -> ${d.topicId} (${d.score.toFixed(3)})`);
    }
  }
  return { wrong, right, matches, ambiguousFiled, errors };
}

const fmt = (n: number) => n.toFixed(3);
console.log(`cases: ${cases.length}, topic score = mean of the ${K} closest members`);
for (const kind of ["match", "none", "ambiguous"] as const) {
  const best = cases
    .filter((c) => c.kind === kind)
    .map((c) => ({
      best: c.scores[0]?.score ?? 0,
      gap: (c.scores[0]?.score ?? 0) - (c.scores[1]?.score ?? 0),
      right: c.scores[0]?.topicId === c.expect,
    }));
  const sorted = (xs: number[]) => xs.sort((a, b) => a - b);
  const b = sorted(best.map((x) => x.best));
  const g = sorted(best.map((x) => x.gap));
  const q = (xs: number[], f: number) => fmt(xs[Math.floor(f * (xs.length - 1))] ?? 0);
  console.log(
    `${kind.padEnd(9)} n=${best.length} best score min/median/max ${q(b, 0)}/${q(b, 0.5)}/${q(b, 1)}  gap min/median/max ${q(g, 0)}/${q(g, 0.5)}/${q(g, 1)}` +
      (kind === "match" ? `  top-1 right ${best.filter((x) => x.right).length}` : ""),
  );
}

console.log("\nassign margin  right/matches  wrong  ambiguous-filed");
const safe: { assign: number; margin: number; right: number }[] = [];
for (let a = 0.3; a <= 0.801; a += 0.025) {
  for (let m = 0; m <= 0.151; m += 0.01) {
    const r = evaluate(a, m);
    if (r.wrong === 0) safe.push({ assign: a, margin: m, right: r.right });
  }
}
const top = [...safe].sort((x, y) => y.right - x.right || x.assign - y.assign).slice(0, 12);
for (const s of top) {
  const r = evaluate(s.assign, s.margin);
  console.log(
    `${fmt(s.assign)}  ${fmt(s.margin)}   ${r.right}/${r.matches}        ${r.wrong}      ${r.ambiguousFiled}`,
  );
}
// TOPIC_ASSIGN and TOPIC_MARGIN try a pair other than the shipped one.
const assign = Number(process.env.TOPIC_ASSIGN) || ASSIGN_SIMILARITY;
const margin = Number(process.env.TOPIC_MARGIN) || ASSIGN_MARGIN;
const current = evaluate(assign, margin);
console.log(
  `\nchosen ${assign}/${margin}: right ${current.right}/${current.matches} (${((100 * current.right) / current.matches).toFixed(0)}%), wrong ${current.wrong}, ambiguous filed ${current.ambiguousFiled}`,
);
// What goes wrong one step past the chosen pair: the memories closest to being misfiled.
for (const e of evaluate(assign - 0.05, margin - 0.03).errors)
  console.log(`  wrong at ${fmt(assign - 0.05)}/${fmt(margin - 0.03)}: ${e}`);
// Show how a small step either way changes the outcome, so the shipped pair isn't on a cliff.
for (const [da, dm] of [
  [-0.025, 0],
  [-0.05, 0],
  [0.025, 0],
  [0, -0.02],
  [0, -0.04],
  [0, 0.02],
]) {
  const r = evaluate(assign + da, margin + dm);
  console.log(
    `  ${fmt(assign + da)}/${fmt(margin + dm)}: right ${r.right}, wrong ${r.wrong}, ambiguous filed ${r.ambiguousFiled}`,
  );
}
// The worst case for size: each project's topics merged into one (20-25 members), so the margin
// rule never applies and an unrelated memory meets the largest pool of near members.
const single = await build(
  Object.fromEntries(
    Object.entries(samples.projects).flatMap(([project, topics]) =>
      Object.keys(topics).map((t) => [t, `all of ${project}`]),
    ),
  ),
);
const one = evaluate(assign, margin, single);
console.log(
  `\nwith one topic per project, at ${assign}/${margin}: right ${one.right}/${one.matches}, wrong ${one.wrong}`,
);
for (const e of one.errors) console.log(`  wrong: ${e}`);
const noneTop = single
  .filter((c) => c.kind === "none")
  .map((c) => c.scores[0]?.score ?? 0)
  .sort((a, b) => b - a);
console.log(`  belongs-to-none best scores, highest: ${noneTop.slice(0, 5).map(fmt).join(", ")}`);
const big = evaluate(assign, margin, merged);
console.log(
  `\nwith larger topics (two per project merged), at ${assign}/${margin}: right ${big.right}/${big.matches}, wrong ${big.wrong}, ambiguous filed ${big.ambiguousFiled}`,
);
for (const e of big.errors) console.log(`  wrong: ${e}`);
