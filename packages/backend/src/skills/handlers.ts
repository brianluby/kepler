// The skill jobs: `embed_skill` (local model: vector and category) and `review_skill` (headless
// Haiku for the uncertain few). Both re-check the skill before writing, so a stale job writes nothing.
import { type Store, writeTx } from "../db/open.js";
import { getSkill, type SkillRow } from "../db/skill-rows.js";
import { embed, embedderAvailable } from "../embed/model.js";
import { countReview, reviewBlocked } from "../jobs/skill-rules.js";
import { claudeNotReadyUntil, clearClaudeNotReady, markClaudeNotReady } from "../jobs/state.js";
import type { JobHandler } from "../jobs/worker.js";
import { appendLog } from "../logs.js";
import {
  anchorVectors,
  applyModelCategory,
  applyReviewCategory,
  classifyVector,
  markReviewed,
  skillEmbedText,
  skillKeywordText,
} from "./classify.js";
import { parseReview, type RunReviewOptions, runReview } from "./review-claude.js";

const vec = (v: Float32Array): Buffer => Buffer.from(v.buffer, v.byteOffset, v.byteLength);

/** The text the job read is still the skill's text (name and description are embedded too). */
const sameText = (a: SkillRow, b: SkillRow): boolean =>
  a.content_hash === b.content_hash && a.name === b.name && a.description === b.description;

function skillIdOf(payload: unknown): string {
  const id = (payload as { skillId?: unknown } | null)?.skillId;
  if (typeof id !== "string" || id === "") throw new Error("skill job has no skillId.");
  return id;
}

export const embedSkill: JobHandler = async (store, payload) => {
  const skillId = skillIdOf(payload);
  const skill = getSkill(store.db, skillId);
  if (!skill) return "done"; // deleted: its vector went with it, by trigger
  if (!embedderAvailable(store.dataDir)) return "wait";
  const anchors = await anchorVectors(store);
  const [v] = await embed(store.dataDir, [skillEmbedText(skill)], "passage");
  const result = classifyVector(v as Float32Array, anchors, skillKeywordText(skill));
  const rowid = (
    store.db.prepare("select rowid from skill where id = ?").get(skillId) as
      | { rowid: number }
      | undefined
  )?.rowid;
  writeTx(store, () => {
    // The text may have changed while embedding: a newer job is queued then, so write nothing.
    const now = getSkill(store.db, skillId);
    if (!now || rowid === undefined || !sameText(now, skill)) return;
    // vec0 takes rowids as BigInt and has no reliable upsert: delete, then insert.
    store.db.prepare("delete from skill_vec where rowid = ?").run(BigInt(rowid));
    store.db
      .prepare("insert into skill_vec (rowid, embedding) values (?, ?)")
      .run(BigInt(rowid), vec(v as Float32Array));
    applyModelCategory(store.db, store.dataDir, now, result);
  });
  return "done";
};

export interface ReviewHandlerOptions {
  env?: RunReviewOptions["env"];
  resolveBin?: RunReviewOptions["resolveBin"];
  now?: () => Date;
}

const nextUtcDay = (now: Date): Date =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));

/**
 * The `review_skill` handler. "done" when reviewed, stale or not needed (a bad answer included:
 * the text is marked as read, so it is never sent again); a wait while Claude isn't ready or
 * today's cap is reached; throws when the run itself failed (a counted attempt).
 */
export function reviewSkillHandler(options: ReviewHandlerOptions = {}): JobHandler {
  const clock = options.now ?? (() => new Date());
  return async (store: Store, payload) => {
    const skillId = skillIdOf(payload);
    const contentHash = (payload as { contentHash?: unknown }).contentHash;
    const log = (line: string) =>
      appendLog(store.dataDir, "skills.log", `review skill=${skillId} ${line}`);
    const skill = getSkill(store.db, skillId);
    if (!skill || skill.content_hash !== contentHash) return "done"; // stale: a newer embed decides
    if (skill.category_source === "user" || skill.reviewed_hash === skill.content_hash)
      return "done";

    const now = clock();
    switch (reviewBlocked(store, now)) {
      case "off":
        return "done"; // turned off: the model's guess stays
      case "paused":
        return "wait";
      case "not_ready":
        return {
          waitUntil: claudeNotReadyUntil(store.db, now) ?? new Date(now.getTime() + 60_000),
        };
      case "cap":
        return { waitUntil: nextUtcDay(now) };
      default:
    }

    const run = await runReview({
      store,
      skill,
      ...(options.env ? { env: options.env } : {}),
      ...(options.resolveBin ? { resolveBin: options.resolveBin } : {}),
    });
    const { outcome } = run;
    if (
      outcome.kind === "not_installed" ||
      outcome.kind === "not_logged_in" ||
      outcome.kind === "limited" ||
      outcome.kind === "offline"
    ) {
      // The same mark the summarizer sets: the kick and the drain stop trying until then.
      writeTx(store, () => markClaudeNotReady(store.db, outcome.retryAt));
      return { waitUntil: outcome.retryAt };
    }
    // Claude ran: it counts against today's cap, whatever it answered.
    writeTx(store, () => {
      clearClaudeNotReady(store.db);
      countReview(store.db, clock());
    });
    if (outcome.kind === "error") throw new Error(outcome.message);

    const review = parseReview(run.text);
    if (!review.ok) log(`unusable answer: ${review.why}`);
    writeTx(store, () => {
      const current = getSkill(store.db, skillId);
      if (!current || current.content_hash !== skill.content_hash) return; // changed meanwhile
      if (review.ok) applyReviewCategory(store.db, current, review);
      else markReviewed(store.db, skillId, current.content_hash);
    });
    return "done";
  };
}

export const skillHandlers = {
  embed_skill: embedSkill,
  review_skill: reviewSkillHandler(),
};
