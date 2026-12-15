import { randomUUID } from "node:crypto";
import { KeplerError } from "../errors.js";
import { decide, scoreTopics, unit } from "../search/topic-score.js";
import type { Caller } from "../types.js";
import type { Db } from "./connection.js";
import { foldProjectName, oneLine } from "./fold.js";

export interface Topic {
  id: string;
  projectId: string | null;
  name: string;
  slot: number;
  creator: string;
  /** Names the topic had before a rename or a merge. They still lead here. */
  aliases: string[];
}
export interface Membership {
  memoryId: string;
  topicId: string;
  actor: string;
}

/** Where Kepler put a new memory, and why. Returned by memory_save. */
export type TopicPlacement =
  | {
      status: "assigned";
      topicId: string;
      name: string;
      /** name or alias: the topic hint matched it. meaning: close to its memories. created: the user named a new topic. */
      by: "name" | "alias" | "meaning" | "created";
      score?: number;
    }
  | {
      status: "unassigned";
      /** no_topics: this scope has none. no_model: no topic has the hint's name and the search model isn't available to compare meaning. */
      reason: "no_topics" | "no_model" | "no_match" | "ambiguous" | "too_few_members";
      note: string;
    };

export function topicRows(db: Db, projectId?: string | null) {
  const clause = projectId === undefined ? "" : " where t.project_id is ?";
  const args = projectId === undefined ? [] : [projectId];
  const aliases = new Map<string, string[]>();
  for (const a of db
    .prepare(
      "select a.topic_id as topicId,a.name from topic_alias a join topic t on t.id=a.topic_id" +
        clause +
        " order by a.rowid",
    )
    .all(...args) as { topicId: string; name: string }[])
    aliases.set(a.topicId, [...(aliases.get(a.topicId) ?? []), a.name]);
  const topics = (
    db
      .prepare(
        "select t.id,t.project_id as projectId,t.name,t.slot,t.creator from topic t" +
          clause +
          " order by t.project_id,t.slot",
      )
      .all(...args) as Omit<Topic, "aliases">[]
  ).map((t) => ({ ...t, aliases: aliases.get(t.id) ?? [] }));
  const members = db
    .prepare(
      "select memory_id as memoryId,topic_id as topicId,actor from topic_member join topic t on t.id=topic_id" +
        clause +
        " order by memory_id",
    )
    .all(...args) as Membership[];
  return { topics, members };
}

/**
 * The key two topic names share when they name the same subject: folded like project names, and
 * blind to the separators people use differently ("Front-end", "front end", "frontend"). Symbols
 * that change the meaning stay ("C++" is not "C#").
 */
export function topicKey(name: string): string {
  const folded = foldProjectName(name).normalize("NFKC");
  return folded.replace(/[\s\-_.·/\\'’]/gu, "") || folded;
}

/**
 * The topic a name leads to in one scope: its exact name, then an old name, then a name that
 * differs only in separators. Two different topics on the loose key is no answer.
 */
export function matchTopicName(
  topics: readonly Topic[],
  name: string,
): { topic: Topic; by: "name" | "alias" } | undefined {
  const folded = foldProjectName(name);
  const exact = topics.find((t) => foldProjectName(t.name) === folded);
  if (exact) return { topic: exact, by: "name" };
  const alias = topics.filter((t) => t.aliases.some((a) => foldProjectName(a) === folded));
  if (alias.length === 1 && alias[0]) return { topic: alias[0], by: "alias" };
  const key = topicKey(name);
  const loose = topics.filter(
    (t) => topicKey(t.name) === key || t.aliases.some((a) => topicKey(a) === key),
  );
  const only = loose[0];
  if (loose.length !== 1 || !only) return undefined;
  return { topic: only, by: topicKey(only.name) === key ? "name" : "alias" };
}

export function findTopic(db: Db, projectId: string | null, name: string) {
  return db
    .prepare("select id from topic where project_id is ? and folded=?")
    .get(projectId, foldProjectName(name)) as { id: string } | undefined;
}

export function insertTopic(
  db: Db,
  projectId: string | null,
  name: string,
  creator: string,
  original?: Partial<Topic> & Pick<Topic, "id" | "slot">,
) {
  const folded = foldProjectName(name);
  if (!folded) throw new KeplerError("invalid", "Choose a name for the topic.");
  if (findTopic(db, projectId, name))
    throw new KeplerError("conflict", "There is already a topic with that name.");
  const id = original?.id ?? randomUUID();
  const slot =
    original?.slot ??
    (
      db
        .prepare("select coalesce(max(slot),-1)+1 as slot from topic where project_id is ?")
        .get(projectId) as { slot: number }
    ).slot;
  db.prepare("insert into topic(id,project_id,name,folded,slot,creator) values(?,?,?,?,?,?)").run(
    id,
    projectId,
    oneLine(name),
    folded,
    slot,
    creator,
  );
  // An undo puts the old names back too (a snapshot from before migration 0010 has none).
  if (original?.aliases?.length) setAliases(db, { id, name }, original.aliases);
  return id;
}

/** Sets a topic's old names, without its current name and without repeats. */
export function setAliases(db: Db, topic: Pick<Topic, "id" | "name">, aliases: string[]) {
  const seen = new Set([foldProjectName(topic.name)]);
  db.prepare("delete from topic_alias where topic_id=?").run(topic.id);
  const insert = db.prepare("insert into topic_alias(topic_id,name,folded) values(?,?,?)");
  for (const alias of aliases.map(oneLine)) {
    const folded = foldProjectName(alias);
    if (!folded || seen.has(folded)) continue;
    seen.add(folded);
    insert.run(topic.id, alias, folded);
  }
}

/** Embedded vectors of a scope's active topic members, unit length. */
function memberVectors(db: Db, projectId: string | null) {
  const rows = db
    .prepare(`
    select tm.topic_id as topicId, v.embedding from topic_member tm
    join topic t on t.id=tm.topic_id
    join memory m on m.id=tm.memory_id
    cross join memory_vec v on v.rowid=m.rowid
    where t.project_id is ? and m.archived=0 and m.kind!='session_summary'
  `)
    .all(projectId) as { topicId: string; embedding: Buffer }[];
  const out: { topicId: string; vector: Float32Array }[] = [];
  for (const r of rows) {
    const vector = unit(new Float32Array(new Uint8Array(r.embedding).buffer));
    if (vector) out.push({ topicId: r.topicId, vector });
  }
  return out;
}

/** A stored memory vector, unit length, or null when it isn't embedded yet. */
export function storedVector(db: Db, memoryId: string): Float32Array | null {
  const row = db
    .prepare(
      "select v.embedding from memory m cross join memory_vec v on v.rowid=m.rowid where m.id=?",
    )
    .get(memoryId) as { embedding: Buffer } | undefined;
  return row ? unit(new Float32Array(new Uint8Array(row.embedding).buffer)) : null;
}

/**
 * Judges which existing topic a memory clearly belongs to by meaning, compared with the stored
 * vectors of each topic's members in one scope (never another project's). The members are read
 * once, so one judge can weigh many memories. See search/topic-score.ts.
 */
export function topicJudge(db: Db, projectId: string | null) {
  const members = memberVectors(db, projectId);
  return (vector: Float32Array) => {
    const target = unit(vector);
    return decide(target ? scoreTopics(target, members) : []);
  };
}

const NOTES = {
  no_topics: "Kept loose in the asteroid belt: there are no topics here yet.",
  no_model:
    "Kept loose in the asteroid belt: no topic has that name, and without the search model Kepler can only match topics by name.",
  no_match: "Kept loose in the asteroid belt: no existing topic fits it closely enough.",
  ambiguous: "Kept loose in the asteroid belt: it fits more than one topic about equally.",
  too_few_members:
    "Kept loose in the asteroid belt: the closest topic has too few memories to judge by meaning yet.",
} as const;
const unassigned = (reason: keyof typeof NOTES): TopicPlacement => ({
  status: "unassigned",
  reason,
  note: `${NOTES[reason]} Kepler never creates a topic when a memory is saved; the user organizes topics in the app.`,
});

/**
 * Files a just-saved memory under an existing topic, or leaves it in the asteroid belt (topic
 * governance, issue #28). Runs inside the save's transaction. The memory is already saved: this
 * only decides its place, so a failure here can never lose it.
 *
 * - The user (the app) keeps manual control: a topic name they give is found or created.
 * - Everyone else (every agent, the summarizer): the hint leads to a topic only by its name or an
 *   old name. Otherwise the memory's own vector, when the search model made one, is compared with
 *   the scope's topics. Kepler never creates a topic here.
 */
export function placeMemory(
  db: Db,
  p: {
    projectId: string | null;
    memoryId: string;
    hint?: string;
    vector: Float32Array | null;
    caller: Caller;
  },
): TopicPlacement {
  const assign = (topic: Pick<Topic, "id" | "name">, placement: TopicPlacement): TopicPlacement => {
    db.prepare("insert into topic_member(memory_id,topic_id,actor) values(?,?,?)").run(
      p.memoryId,
      topic.id,
      p.caller,
    );
    return placement;
  };
  const { topics } = topicRows(db, p.projectId);
  if (p.hint) {
    const named = matchTopicName(topics, p.hint);
    if (named)
      return assign(named.topic, {
        status: "assigned",
        topicId: named.topic.id,
        name: named.topic.name,
        by: named.by,
      });
    if (p.caller === "user") {
      const id = insertTopic(db, p.projectId, p.hint, p.caller);
      return assign(
        { id, name: oneLine(p.hint) },
        { status: "assigned", topicId: id, name: oneLine(p.hint), by: "created" },
      );
    }
  }
  if (p.caller === "user") return unassignedQuietly();
  if (!topics.length) return unassigned("no_topics");
  if (!p.vector) return unassigned("no_model");
  const placed = topicJudge(db, p.projectId)(p.vector);
  if (placed.topicId === null) return unassigned(placed.reason);
  const topic = topics.find((t) => t.id === placed.topicId) as Topic;
  return assign(topic, {
    status: "assigned",
    topicId: topic.id,
    name: topic.name,
    by: "meaning",
    score: Math.round(placed.score * 1000) / 1000,
  });
}

/** A memory the user saved without a topic stays where they put it: in the belt. */
function unassignedQuietly(): TopicPlacement {
  return { status: "unassigned", reason: "no_match", note: "Saved without a topic." };
}
