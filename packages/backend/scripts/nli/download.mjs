import { createWriteStream } from "node:fs";
import { mkdir, rename, stat } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";

const models = [
  [
    "cross-encoder/nli-deberta-v3-small",
    "fa2804872c3b4bd748f38c0185cc85775361e735",
    "model_quint8_avx2.onnx",
  ],
  [
    "MoritzLaurer/mDeBERTa-v3-base-mnli-xnli",
    "8adb042d524ecd5c26d3e3ba0e3fbcf7e2d0864c",
    "model_quantized.onnx",
  ],
  [
    "Xenova/paraphrase-multilingual-MiniLM-L12-v2",
    "2c4055b12046f11709e9df2c122e59ffbdc2f900",
    "model_quantized.onnx",
  ],
];
const root = process.argv[2];
if (!root) throw Error("Specify a cache directory");
await Promise.all(
  models.map(async ([id, rev, q], i) => {
    const dir = join(root, id);
    await mkdir(join(dir, "onnx"), { recursive: true });
    for (const file of [
      "config.json",
      "tokenizer_config.json",
      "tokenizer.json",
      "onnx/" + q,
      ...(i === 2 ? [] : ["onnx/model.onnx"]),
    ]) {
      const path = join(dir, file.replace(q, "model_quantized.onnx"));
      if (await stat(path).catch(() => null)) continue;
      for (let n = 0; n < 3; n++)
        try {
          const res = await fetch(
            "https://huggingface.co/" + id + "/resolve/" + rev + "/" + file + "?download=true",
            { signal: AbortSignal.timeout(900000) },
          );
          if (!res.ok) throw Error(String(res.status));
          await pipeline(res.body, createWriteStream(path + ".tmp"));
          await rename(path + ".tmp", path);
          console.log(id, file, (await stat(path)).size);
          break;
        } catch (e) {
          console.error(id, file, e.message, e.cause?.code);
          if (n === 2) process.exitCode = 1;
        }
    }
  }),
);
