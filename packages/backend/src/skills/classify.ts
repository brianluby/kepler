// Sorting skills into the fixed categories (categories.ts) with the local embedding model, and the
// category writes everyone shares. Precedence: user > haiku > model. A job never overwrites a
// higher source; a Haiku category holds while the skill's text is the one Haiku read
// (reviewed_hash), so a model change re-embeds without undoing it.
import { createHash } from "node:crypto";
import { readConfig } from "../config.js";
import type { Db } from "../db/connection.js";
import { getMeta, setMeta } from "../db/meta.js";
import { type Store, writeTx } from "../db/open.js";
import type { SkillRow } from "../db/skill-rows.js";
import { embed, MODEL_ID } from "../embed/model.js";
import { enqueue } from "../jobs/queue.js";
import { isSkillCategory, OTHER_CATEGORY, SKILL_CATEGORIES } from "./categories.js";
import { parseSkillFile } from "./frontmatter.js";

/** How much of a skill's body (after the front matter) is embedded with its name and description. */
export const EMBED_BODY_CHARS = 1_000;
/** Below this best similarity nothing matches: the skill is Other. Tune on the real set. */
export const SIMILARITY_FLOOR = 0.2;
/** A best match ahead of the runner-up by less than this is uncertain: Haiku is asked. Tune on the real set. */
export const REVIEW_MARGIN = 0.05;

/** The text the model embeds for a skill. */
export function skillEmbedText(skill: Pick<SkillRow, "name" | "description" | "body">): string {
  const body = parseSkillFile(skill.body).body.trim().slice(0, EMBED_BODY_CHARS);
  return [skill.name, skill.description, body].filter((s) => s.trim() !== "").join("\n");
}

export type AnchorVectors = Map<string, Float32Array[]>;

const ANCHORS_HASH = createHash("sha256")
  .update(JSON.stringify(SKILL_CATEGORIES.map((c) => [c.id, c.anchors])))
  .digest("hex")
  .slice(0, 16);
const anchorsKey = (): string => `skill_anchors:${MODEL_ID}`;

const toB64 = (v: Float32Array): string =>
  Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64");
const fromB64 = (s: string): Float32Array => {
  const b = Buffer.from(s, "base64");
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};

const memo = new Map<string, AnchorVectors>();

/**
 * The anchor sentences' vectors, embedded once per model and anchor text and kept in `meta`
 * (and in memory for this process). Needs the model.
 */
export async function anchorVectors(store: Store): Promise<AnchorVectors> {
  const memoKey = `${store.dataDir}\0${MODEL_ID}\0${ANCHORS_HASH}`;
  const hit = memo.get(memoKey);
  if (hit) return hit;
  const stored = readStoredAnchors(getMeta(store.db, anchorsKey()));
  if (stored) {
    memo.set(memoKey, stored);
    return stored;
  }
  const anchored = SKILL_CATEGORIES.filter((c) => c.anchors.length > 0);
  const vectors = await embed(
    store.dataDir,
    anchored.flatMap((c) => c.anchors),
    "passage",
  );
  const out: AnchorVectors = new Map();
  let i = 0;
  for (const c of anchored) {
    out.set(
      c.id,
      c.anchors.map(() => vectors[i++] as Float32Array),
    );
  }
  const json = JSON.stringify({
    hash: ANCHORS_HASH,
    vectors: Object.fromEntries([...out].map(([id, vs]) => [id, vs.map(toB64)])),
  });
  writeTx(store, () => setMeta(store.db, anchorsKey(), json));
  memo.set(memoKey, out);
  return out;
}

function readStoredAnchors(raw: string | undefined): AnchorVectors | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { hash?: unknown; vectors?: Record<string, unknown> };
    if (parsed.hash !== ANCHORS_HASH || typeof parsed.vectors !== "object" || !parsed.vectors)
      return null;
    const out: AnchorVectors = new Map();
    for (const c of SKILL_CATEGORIES) {
      if (c.anchors.length === 0) continue;
      const vs = parsed.vectors[c.id];
      if (!Array.isArray(vs) || vs.length !== c.anchors.length) return null;
      out.set(
        c.id,
        vs.map((s) => fromB64(String(s))),
      );
    }
    return out;
  } catch {
    return null;
  }
}

function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i] as number;
    const y = b[i] as number;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

export interface Classification {
  category: string;
  /** The best match's lead over the runner-up (top-1 minus top-2 similarity). */
  confidence: number;
  /** The best match's similarity. */
  top: number;
}

/** The closest category (best anchor per category); Other below the similarity floor. */
export function classifyVector(v: Float32Array, anchors: AnchorVectors): Classification {
  const scores = [...anchors]
    .map(([id, vs]) => ({ id, score: Math.max(...vs.map((a) => cosine(v, a))) }))
    .sort((a, b) => b.score - a.score);
  const first = scores[0];
  if (!first) return { category: OTHER_CATEGORY, confidence: 0, top: 0 };
  const second = scores[1]?.score ?? 0;
  const confidence = first.score - second;
  const category = first.score < SIMILARITY_FLOOR ? OTHER_CATEGORY : first.id;
  return { category, confidence, top: first.score };
}

/** Whether a model result is uncertain enough to ask Haiku. */
export const uncertain = (c: Classification): boolean =>
  c.confidence < REVIEW_MARGIN || c.category === OTHER_CATEGORY;

/** A Haiku category that still matches the skill's text. */
const haikuHolds = (s: Pick<SkillRow, "category_source" | "reviewed_hash" | "content_hash">) =>
  s.category_source === "haiku" && s.reviewed_hash === s.content_hash;

/**
 * Writes the model's category unless a higher source holds, and queues a Haiku review when the
 * result is uncertain and Haiku hasn't read this text. Call inside the caller's writeTx with the
 * skill as it is now. True when it queued a review.
 */
export function applyModelCategory(
  db: Db,
  dataDir: string,
  skill: SkillRow,
  result: Classification,
): boolean {
  if (skill.category_source === "user" || haikuHolds(skill)) return false;
  if (
    skill.category !== result.category ||
    skill.category_source !== "model" ||
    skill.category_confidence !== result.confidence
  ) {
    db.prepare(
      "update skill set category = ?, category_source = 'model', category_confidence = ? where id = ?",
    ).run(result.category, result.confidence, skill.id);
  }
  if (!uncertain(result) || skill.reviewed_hash === skill.content_hash) return false;
  if (!readConfig(dataDir).skills.haikuReview) return false;
  return enqueue(db, "review_skill", { skillId: skill.id, contentHash: skill.content_hash });
}

/**
 * Haiku's answer for the text it read. Ignored when the user's choice holds. Call inside the
 * caller's writeTx, after checking the text is still `contentHash`.
 */
export function applyReviewCategory(
  db: Db,
  skill: SkillRow,
  review: { category: string; summary: string | null },
): void {
  if (skill.category_source === "user") {
    db.prepare("update skill set reviewed_hash = ?, summary = ? where id = ?").run(
      skill.content_hash,
      review.summary,
      skill.id,
    );
    return;
  }
  db.prepare(
    `update skill set category = ?, category_source = 'haiku', reviewed_hash = ?, summary = ?
     where id = ?`,
  ).run(review.category, skill.content_hash, review.summary, skill.id);
}

/** Haiku read this text but its answer was unusable: no change, and no second review of the same text. */
export function markReviewed(db: Db, skillId: string, contentHash: string): void {
  db.prepare("update skill set reviewed_hash = ? where id = ?").run(contentHash, skillId);
}

/**
 * The user's (or Claude's, through MCP) choice of category: it wins over every job until cleared.
 * Call inside the caller's writeTx. False when there is no such skill. Throws for a category not
 * in the list.
 */
export function setSkillCategory(db: Db, skillId: string, category: string): boolean {
  if (!isSkillCategory(category)) throw new Error(`Unknown skill category: ${category}`);
  return (
    db
      .prepare(
        "update skill set category = ?, category_source = 'user', category_confidence = null where id = ?",
      )
      .run(category, skillId).changes > 0
  );
}

/**
 * Clears a user's choice and hands the skill back to the jobs: it shows as Unsorted until its
 * embed job runs again (queued here), which may ask Haiku again (the user's choice replaced its
 * answer, so reviewed_hash is cleared too). A skill without a user choice is left as it is. Call
 * inside the caller's writeTx. False when there is no such skill.
 */
export function clearSkillCategory(db: Db, skillId: string): boolean {
  const row = db.prepare("select category_source from skill where id = ?").get(skillId) as
    | { category_source: string | null }
    | undefined;
  if (!row) return false;
  if (row.category_source !== "user") return true;
  db.prepare(
    `update skill set category = null, category_source = null, category_confidence = null,
       reviewed_hash = null where id = ?`,
  ).run(skillId);
  enqueue(db, "embed_skill", { skillId });
  return true;
}
