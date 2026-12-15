# Local contradiction detection • 15 December 2026

## Choosing a model

For English memories, **DeBERTa v3 small** uses a 181 MB download and caught more English contradictions here. For Vietnamese or mixed libraries choose **mDeBERTa v3 base XNLI** (355 MB). It made fewer false accusations across languages, but missed many real disagreements. Both run on a CPU. These are prompts for human review. Silence does not imply agreement.

## Reproduce

Use Node 24, the locked workspace dependencies and an empty absolute cache folder. From the repository root in PowerShell:

```powershell
pnpm install --frozen-lockfile
$cache = Join-Path $env:TEMP 'kepler-nli-evaluation'
$src = 'packages/backend/scripts/nli'
node "$src/download.mjs" $cache
node "$src/bench.mjs" $cache embed q8
foreach ($dtype in 'q8','fp32') {
  foreach ($kind in 'small','multi') { node "$src/bench.mjs" $cache $kind $dtype }
}
node "$src/report.mjs" $cache
```

Only the downloader needs the network. It pins revisions and maps the small model's AVX2 graph to the local q8 filename. Use a fresh directory after a bad transfer. See [fixtures](../../packages/backend/scripts/nli/pairs.mjs) and [measurements](../../packages/backend/scripts/nli/bench.mjs). Each run writes raw scores and timings to the cache. The [recorded scores](local-contradictions-scores.csv) use zero-based fixture indices and the first letter of each class. Forward and reverse are contradiction scores. Milliseconds include both orders. Report columns are TP, FP, FN, TN, binary accuracy, precision, recall, false positive rate and three-class accuracy. Undefined ratios are NaN. The policy rows give retrieved positives, then agent and notification metrics.

38 hand-labeled scenarios each have English, Vietnamese and English-to-Vietnamese pairs. The first 12 scenarios (36 pairs) are for calibration. The other 26 (78 pairs) have 10 contradictions, six entailments and ten neutral pairs per language group. No user data. Raw classification uses the highest logit in the forward direction and each checkpoint's own label order. Treat entailment and neutral as negative for binary metrics.

## Measured classification

Percentages rounded to one decimal. The last column is exact three-way accuracy. The small model's non-English rows are stress tests.

| Graph | Language | TP/FP/FN/TN | Accuracy | Precision | Recall | FPR | Three-way |
|---|---|---|---:|---:|---:|---:|---:|
| Small q8 | English | 10/3/0/13 | 88.5 | 76.9 | 100 | 18.8 | 88.5 |
| Small q8 | Vietnamese | 8/8/2/8 | 61.5 | 50 | 80 | 50 | 46.2 |
| Small q8 | Mixed | 8/14/2/2 | 38.5 | 36.4 | 80 | 87.5 | 34.6 |
| Small FP32 | English | 10/3/0/13 | 88.5 | 76.9 | 100 | 18.8 | 88.5 |
| Small FP32 | Vietnamese | 8/10/2/6 | 53.8 | 44.4 | 80 | 62.5 | 50 |
| Small FP32 | Mixed | 6/9/4/7 | 50 | 40 | 60 | 56.3 | 42.3 |
| Multi q8 | English | 8/4/2/12 | 76.9 | 66.7 | 80 | 25 | 73.1 |
| Multi q8 | Vietnamese | 5/2/5/14 | 73.1 | 71.4 | 50 | 12.5 | 73.1 |
| Multi q8 | Mixed | 6/1/4/15 | 80.8 | 85.7 | 60 | 6.3 | 73.1 |
| Multi FP32 | English | 9/4/1/12 | 80.8 | 69.2 | 90 | 25 | 80.8 |
| Multi FP32 | Vietnamese | 9/7/1/9 | 69.2 | 56.3 | 90 | 43.8 | 69.2 |
| Multi FP32 | Mixed | 8/8/2/8 | 61.5 | 50 | 80 | 50 | 57.7 |

| Graph, all languages | Negations caught /18 | Technical caught /12 | Historical false alarms /12 | Context false alarms /18 | Entailment false alarms /18 |
|---|---:|---:|---:|---:|---:|
| Small q8 | 15 | 11 | 6 | 14 | 5 |
| Small FP32 | 14 | 10 | 5 | 14 | 3 |
| Multi q8 | 12 | 7 | 1 | 6 | 0 |
| Multi FP32 | 14 | 12 | 5 | 13 | 1 |

## Runtime measurements

Windows x64, i7-11700F (8 cores, 16 threads), 16 GB installed class, Node 24.13.1, Transformers.js 4.3.2, ONNX Runtime Node 1.30.0 on CPU. One fresh process per graph. Two intra-op threads, one inter-op. Each timed pair includes tokenization and both orders. Median and 95th percentile across 114 pairs after one warm-up. Startup includes library import, tokenizer and local weights, then first inference in the second figure. CPU is process CPU time divided by elapsed scoring time and 16 logical CPUs. Peak RSS includes Node and loading, excludes other Kepler processes. Download is summed file bytes in decimal MB.

| Graph | MB | Startup / first result (s) | Median / p95 (ms) | CPU | Peak MiB |
|---|---:|---:|---:|---:|---:|
| Small q8 | 181.2 | 3.47 / 3.51 | 91 / 164 | 10.5% | 590 |
| Small FP32 | 576.7 | 4.75 / 4.78 | 91 / 195 | 10.5% | 1172 |
| Multi q8 | 355.0 | 6.68 / 6.72 | 115 / 207 | 10.2% | 937 |
| Multi FP32 | 1132.4 | 4.95 / 4.99 | 130 / 257 | 11.6% | 2180 |

Both q8 checkpoints are viable within their stated language limits. Both FP32 graphs ran successfully but the extra footprint brought no English gain for small and many more false alarms for multilingual. Offer only q8. The small checkpoint is English only. Skip visibly non-English scripts and accented letters conservatively. Plain ASCII is no guarantee of English.

## Alert policy and limitations

Retrieve at most eight neighbors in the same scope. For this simulation, rank the right sentence among all distinct other sentences in the fixture using normalized MiniLM q8 cosine similarity. The app also embeds titles. A retrieved pair must pass the contradiction score rule. Scores are softmax outputs, not estimates of truth.

| Model | Agent warning | Additional notification requirements |
|---|---|---|
| Small, English | Cosine ≥ 0.40 and both directions ≥ 0.95 | Cosine ≥ 0.75 and both ≥ 0.99 |
| Multilingual | Cosine ≥ 0.25 and mean of both directions ≥ 0.60 | Cosine ≥ 0.40 and both ≥ 0.95 |

Only notify for an important memory (a pinned item, decision or preference), or a dispute the user confirms. This importance filter is a product choice and was not simulated. Other candidates remain available for review. The higher cutoffs favor precision because an unsolicited interruption costs more than context during a relevant lookup.

On calibration examples the small rule warned on 4 true and 0 false pairs, the multilingual rule on 8 true and 1 false. The stricter cutoffs left 1 and 2 true pairs respectively with zero false positives. For multilingual, requiring 0.95 in both directions for every warning missed ten of twelve calibration positives. For small, 0.90 admitted a contextual false alarm. We inspected several thresholds and evaluation results during development. These are exploratory findings, not an independent validation study.

| Test subset | Contradictions retrieved | Warnings true / false | Strong true / false |
|---|---:|---:|---:|
| Small English | 10/10 | 10 / 2 | 4 / 0 |
| Multi English | 10/10 | 6 / 1 | 4 / 0 |
| Multi Vietnamese | 8/10 | 4 / 0 | 2 / 0 |
| Multi mixed | 6/10 | 3 / 0 | 0 / 0 |

Multilingual warnings achieved 92.9% precision, 43.3% recall and 2.1% FPR in this simulation. No observed strong false alarms in this small sample does **not** imply a zero production rate. Short translated statements share structure, real disputes are rarer, and titles, long bodies, time and environment qualifiers can change outcomes. Single runs on a busy machine include filesystem cache and scheduling variance. Test larger independent data before claiming broader coverage.

## Save latency during a scan

In a separate integration probe on the same PC, one SQLite connection scored 32 local multilingual pairs in 1.70 seconds while another saved ordinary notes. For 40 saves per condition, median time was 4.71 ms with detection off and 5.95 ms during scoring. The 95th percentile rose from 5.82 ms to 27.09 ms. The probe started with 512 synthetic memories, used identical synthetic vectors to exercise the eight-neighbor limit and loaded the real multilingual model before timing. Writes used the desktop save path without inline vector duplicate checking.

This short, single-process stress probe includes contention on the JavaScript event loop. Production runs inference in a separate worker process. The second set has more rows, and background scheduling and disk caching vary. Do not extrapolate to a whole library scan. The separate Electron test starts two MCP clients, saves opposite claims concurrently, activates detection on existing memories and checks that both clients see the result.

To reproduce those integration checks, use the same files as above under a data folder's `models` subfolder. For example, choose `$cache = Join-Path $env:TEMP 'kepler-nli-evaluation/models'` before the download. The tests use disposable stores. The test commands below run sequentially because the back end suite rebuilds the CLI during setup.

```powershell
$env:KEPLER_TEST_NLI_CACHE = Split-Path $cache -Parent
$env:KEPLER_NLI_TIMINGS = '1'
pnpm --filter @kepler/backend exec vitest run test/contradictions.test.ts --reporter=verbose --silent=false --maxWorkers=1
pnpm build
pnpm --filter @kepler/desktop exec playwright test conflicts.spec.ts
```

## Hardware guidance (estimates)

Allow headroom for the embedding model, OS and desktop apps. Only the machine above was measured. These are suggested starting points for Windows x64 with AVX2, not verified minimums.

| Tier | Suggested minimum | Recommended | Fit |
|---|---|---|---|
| Low-end | 2 cores, 8 GB RAM | 4 cores, 12 GB | Small for English. Leave off under memory pressure. |
| Standard | 4 cores, 12 GB | 6 cores, 16 GB | Either q8 model. Choose multilingual for Vietnamese. |
| High-performance | 8 cores, 16 GB | 8+ cores, 32 GB | Either model alongside other busy applications. |

Allow roughly 1 GB free for downloads and replacement files in addition to the search model. No GPU is required for the tested configuration.

## Sources and redistribution

The [small checkpoint, tokenizer and ONNX exports](https://huggingface.co/cross-encoder/nli-deberta-v3-small/tree/fa2804872c3b4bd748f38c0185cc85775361e735) declare [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0). Commercial distribution is allowed subject to the license, including a copy of the terms, preservation of applicable notices, marking changes and carrying forward relevant NOTICE content. The [multilingual checkpoint, tokenizer and ONNX exports](https://huggingface.co/MoritzLaurer/mDeBERTa-v3-base-mnli-xnli/tree/8adb042d524ecd5c26d3e3ba0e3fbcf7e2d0864c) declare [MIT](https://opensource.org/license/mit). Commercial distribution requires retaining the copyright and permission notice. These are repository declarations, not a separate audit of training datasets or third-party rights. Kepler downloads from the publishers on request and ships no model weights. Recheck all notices and terms before bundling or mirroring.
