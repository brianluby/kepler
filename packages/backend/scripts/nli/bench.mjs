import { writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { join } from "node:path";
import { pairs } from "./pairs.mjs";

const [root, kind, dtype = "q8"] = process.argv.slice(2);
const started = performance.now();
const { AutoTokenizer, AutoModelForSequenceClassification, env, pipeline } = await import(
  "@huggingface/transformers"
);
env.allowRemoteModels = false;
env.localModelPath = `${root}/`;
env.useFSCache = false;
const save = (x) => writeFileSync(join(root, `${kind}-${dtype}.json`), JSON.stringify(x, null, 2));
const session_options = { intraOpNumThreads: 2, interOpNumThreads: 1 };
if (kind === "embed") {
  const f = await pipeline("feature-extraction", "Xenova/paraphrase-multilingual-MiniLM-L12-v2", {
    dtype,
    session_options,
  });
  const pool = [...new Set(pairs.flatMap((p) => [p.left, p.right]))];
  const v = new Map();
  for (let i = 0; i < pool.length; i += 8) {
    const part = pool.slice(i, i + 8);
    const rows = (await f(part, { pooling: "mean", normalize: true })).tolist();
    part.forEach((x, j) => {
      v.set(x, rows[j]);
    });
  }
  save(
    pairs.map(({ left, right }) => {
      const dot = (x) => v.get(left).reduce((n, k, j) => n + k * v.get(x)[j], 0);
      const sim = dot(right);
      return { sim, rank: 1 + pool.filter((x) => x !== left && dot(x) > sim).length };
    }),
  );
  await f.dispose();
} else {
  const id =
    kind === "small"
      ? "cross-encoder/nli-deberta-v3-small"
      : "MoritzLaurer/mDeBERTa-v3-base-mnli-xnli";
  const tokenizer = await AutoTokenizer.from_pretrained(id);
  const model = await AutoModelForSequenceClassification.from_pretrained(id, {
    dtype,
    session_options,
  });
  const load = performance.now() - started;
  async function score(left, right) {
    const inputs = tokenizer(left, { text_pair: right });
    const exp = Array.from((await model(inputs)).logits.data, Math.exp);
    const sum = exp.reduce((a, b) => a + b);
    const labels = model.config.id2label;
    return {
      label: labels[exp.indexOf(Math.max(...exp))][0],
      c: exp[Object.values(labels).indexOf("contradiction")] / sum,
    };
  }
  await score("The service is online.", "The service is offline.");
  const cold = performance.now() - started;
  const rows = [];
  const cpu = process.cpuUsage(),
    start = performance.now();
  for (const p of pairs) {
    const t = performance.now();
    const a = await score(p.left, p.right),
      b = await score(p.right, p.left);
    rows.push({ ...a, reverse: b.c, ms: performance.now() - t });
  }
  const usage = process.cpuUsage(cpu);
  const elapsed = performance.now() - start;
  const times = rows.map((r) => r.ms).sort((a, b) => a - b);
  const perf = {
    load,
    cold,
    elapsed,
    median: times[Math.floor(times.length / 2)],
    p95: times[Math.ceil(times.length * 0.95) - 1],
    cpu: (usage.user + usage.system) / 10 / elapsed / cpus().length,
    peakMiB: process.resourceUsage().maxRSS / 1024,
  };
  console.log(kind, dtype, perf);
  save({ perf, rows });
  await model.dispose();
}
