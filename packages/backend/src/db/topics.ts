import { randomUUID } from "node:crypto";
import { KeplerError } from "../errors.js";
import type { Caller } from "../types.js";
import type { Db } from "./connection.js";
import { foldProjectName, oneLine } from "./fold.js";

export interface Topic {
  id: string;
  projectId: string | null;
  name: string;
  slot: number;
  creator: string;
}
export interface Membership {
  memoryId: string;
  topicId: string;
  actor: string;
}

export function topicRows(db: Db, projectId?: string | null) {
  const clause = projectId === undefined ? "" : " where t.project_id is ?";
  const args = projectId === undefined ? [] : [projectId];
  const topics = db
    .prepare(
      "select t.id,t.project_id as projectId,t.name,t.slot,t.creator from topic t" +
        clause +
        " order by t.project_id,t.slot",
    )
    .all(...args) as Topic[];
  const members = db
    .prepare(
      "select memory_id as memoryId,topic_id as topicId,actor from topic_member join topic t on t.id=topic_id" +
        clause +
        " order by memory_id",
    )
    .all(...args) as Membership[];
  return { topics, members };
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
  original?: Topic,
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
  return id;
}

export function fileNewMemory(
  db: Db,
  projectId: string | null,
  memoryId: string,
  name: string,
  actor: Caller,
) {
  const id = findTopic(db, projectId, name)?.id ?? insertTopic(db, projectId, name, actor);
  db.prepare("insert into topic_member(memory_id,topic_id,actor) values(?,?,?)").run(
    memoryId,
    id,
    actor,
  );
}
