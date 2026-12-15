import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pairs } from "./pairs.mjs";

const load = (name) => JSON.parse(readFileSync(join(process.argv[2], name + ".json"), "utf8"));
const vec = load("embed-q8");
const pct = (n) => Math.round(n * 1000) / 10;
for (const kind of ["small", "multi"])
  for (const dtype of ["q8", "fp32"]) {
    const name = kind + "-" + dtype;
    const { perf, rows } = load(name);
    console.log(name, Object.fromEntries(Object.entries(perf).map(([k, v]) => [k, +v.toFixed(2)])));
    const data = pairs.map((p, i) => ({
      ...p,
      ...vec[i],
      ...rows[i],
      truth: p.label === "c",
      correct: rows[i].label === p.label,
      positive: rows[i].label === "c",
      score: Math.min(rows[i].c, rows[i].reverse),
    }));
    function report(set, pred) {
      const count = (f) => set.filter(f).length;
      const tp = count((p) => p.truth && pred(p)),
        fp = count((p) => !p.truth && pred(p)),
        n = count((p) => p.truth);
      return [
        tp,
        fp,
        n - tp,
        set.length - n - fp,
        pct((tp + set.length - n - fp) / set.length),
        pct(tp / (tp + fp)),
        pct(tp / n),
        pct(fp / (set.length - n)),
        pct(count((p) => p.correct) / set.length),
      ].join(" ");
    }
    for (const split of ["cal", "test"]) {
      const set = data.filter((p) => p.split === split);
      if (split === "test")
        for (const key of ["en", "vi", "mixed", "neg", "tech", "time", "context", "same", "all"]) {
          const part = set.filter((p) => key === "all" || p.language === key || p.category === key);
          console.log(
            key,
            report(part, (p) => p.positive),
          );
        }
      console.log(
        split,
        "retrieval misses",
        set.filter((p) => p.truth && (p.rank > 8 || p.sim < 0.4)).length,
      );
      if (dtype === "q8") {
        const target = set.filter((p) => kind === "multi" || p.language === "en");
        const retrieved = (p) => p.rank <= 8 && p.sim >= (kind === "small" ? 0.4 : 0.25);
        const warn = (p) =>
          retrieved(p) && (kind === "small" ? p.score >= 0.95 : (p.c + p.reverse) / 2 >= 0.6);
        const alert = (p) =>
          warn(p) &&
          p.sim >= (kind === "small" ? 0.75 : 0.4) &&
          p.score >= (kind === "small" ? 0.99 : 0.95);
        for (const lang of ["all", "en", "vi", "mixed"]) {
          const subset = target.filter((p) => lang === "all" || p.language === lang);
          if (subset.length)
            console.log(
              "policy",
              lang,
              subset.filter((p) => p.truth && retrieved(p)).length,
              report(subset, warn),
              report(subset, alert),
            );
        }
      }
      for (const threshold of [0.6, 0.8, 0.9, 0.95, 0.98, 0.99, 0.995, 0.999]) {
        const pred = (p) => p.rank <= 8 && p.sim >= 0.4 && p.score >= threshold;
        console.log(
          threshold,
          report(set, pred),
          "strong",
          report(set, (p) => pred(p) && p.sim >= 0.75),
        );
      }
      console.log(
        "FP",
        set
          .filter((p) => !p.truth && p.score >= 0.6)
          .map((p) => [p.i, p.language, +p.score.toFixed(4), +p.sim.toFixed(2)]),
      );
    }
  }
