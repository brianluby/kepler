// How strongly a new memory belongs to each existing topic, and whether that is enough to file it
// there (topic governance, issue #28). Pure and import-free, so the calibration script
// (scripts/topic-routing.ts) measures exactly the code the back end runs.

/**
 * A topic's score is the mean similarity of its closest members: this many, or its closest tenth
 * when that is more (EVIDENCE_SHARE). One stray member can't carry a topic, a broad topic isn't
 * diluted the way a centroid would be, and a large topic doesn't win just because more members
 * means a closer best few. A topic with fewer embedded members than this can't receive a memory
 * by meaning (its score rests on one or two memories and runs high), but it still competes as the
 * runner-up, so a memory that resembles it is never pushed into a larger neighbour.
 */
export const TOPIC_EVIDENCE = 3;
export const EVIDENCE_SHARE = 0.1;

/**
 * Initial values, not a proven accuracy. Measured 2026-12-15 with the shipped model
 * (paraphrase-multilingual-MiniLM-L12-v2) by scripts/topic-routing.ts on scripts/topic-samples.json:
 * 125 cases in English and Vietnamese (69 that belong to a topic, 51 that belong to none, 5 that
 * straddle two). Whole memories score low with this model: right topics 0.22 to 0.57 (median 0.39),
 * no topic at most 0.27, and the top-scoring topic is right only 58 times in 69. At 0.425 and 0.06
 * nothing was filed wrongly and 18 of 69 (26%) were filed; the rest stay in the asteroid belt. With
 * topics twice as large (two merged per project) still nothing was filed wrongly (21 of 70), nor
 * with one topic of 20 to 25 members per project, where the margin never applies (31 of 74; the
 * best unrelated score rose from 0.27 to 0.30). Larger topics weren't measured: EVIDENCE_SHARE
 * keeps their score from drifting up with size.
 * Looser fails: 0.375 with a 0.03 margin files two wrongly, and so does a 0.02 margin. On an
 * earlier sample set 0.375 failed even with this margin. Re-run the script before changing them.
 */
export const ASSIGN_SIMILARITY = 0.425;
/** The best topic must beat the runner-up by this much, or the memory is ambiguous. */
export const ASSIGN_MARGIN = 0.06;

export interface TopicScore {
  topicId: string;
  score: number;
  /** Members that had a vector. */
  evidence: number;
}

export type Placement =
  | { topicId: string; score: number }
  | { topicId: null; reason: "no_match" | "ambiguous" | "too_few_members"; score: number | null };

const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] ?? 0) * (b[i] ?? 0);
  return sum;
};

/** A unit-length copy, or null for a zero vector. */
export function unit(v: ArrayLike<number>): Float32Array | null {
  const length = Math.sqrt(dot(v, v));
  if (!length) return null;
  return Float32Array.from(v, (n) => n / length);
}

/** Every topic with at least one member, best first (ties by id, so the order is stable). Vectors must be unit length. */
export function scoreTopics(
  vector: ArrayLike<number>,
  members: readonly { topicId: string; vector: ArrayLike<number> }[],
  evidence = TOPIC_EVIDENCE,
  share = EVIDENCE_SHARE,
): TopicScore[] {
  const sims = new Map<string, number[]>();
  for (const m of members) {
    const list = sims.get(m.topicId) ?? [];
    list.push(dot(vector, m.vector));
    sims.set(m.topicId, list);
  }
  return [...sims]
    .map(([topicId, list]) => {
      const best = list
        .sort((a, b) => b - a)
        .slice(0, Math.max(evidence, Math.ceil(list.length * share)));
      return {
        topicId,
        score: best.reduce((s, x) => s + x, 0) / best.length,
        evidence: list.length,
      };
    })
    .sort((a, b) => b.score - a.score || a.topicId.localeCompare(b.topicId));
}

/**
 * File under the best topic only when it is close enough, clearly ahead of the next one, and
 * has enough embedded members to be judged.
 */
export function decide(
  scores: readonly TopicScore[],
  assign = ASSIGN_SIMILARITY,
  margin = ASSIGN_MARGIN,
  evidence = TOPIC_EVIDENCE,
): Placement {
  const [best, next] = scores;
  // No topic has an embedded member yet: nothing to judge by.
  if (!best) return { topicId: null, reason: "too_few_members", score: null };
  if (best.score < assign) return { topicId: null, reason: "no_match", score: best.score };
  if (next && best.score - next.score < margin)
    return { topicId: null, reason: "ambiguous", score: best.score };
  if (best.evidence < evidence)
    return { topicId: null, reason: "too_few_members", score: best.score };
  return { topicId: best.topicId, score: best.score };
}
