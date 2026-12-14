// Skill library operations only the app can do. The MCP server must never import this folder (a
// test enforces it): Claude reads and sorts skills, only the user archives, rescans or deletes for good.
// Kepler never writes into an agent's folders, so none of this touches a skill file.
import { z } from "zod";
import { type Store, writeTx } from "../db/open.js";
import { findSkill, type SkillRow } from "../db/skill-rows.js";
import { KeplerError } from "../errors.js";
import { enqueue } from "../jobs/queue.js";
import { type SkillSyncReport, syncSkills } from "../skills/sync.js";

export const skillRefInput = z.object({
  id: z.string().trim().min(1).describe("The skill's id (or namespace:name)"),
});
export type SkillRefInput = z.input<typeof skillRefInput>;

function resolve(store: Store, ref: string): SkillRow {
  const found = findSkill(store.db, ref);
  if ("skill" in found) return found.skill;
  if ("ambiguous" in found) {
    throw new KeplerError("invalid", `More than one skill is named "${ref}": use its id.`);
  }
  throw new KeplerError("not_found", `No skill ${ref}.`);
}

export interface SkillResync {
  /** How many skill folders were looked at, and how many of those were found on this computer. */
  sources: number;
  found: number;
  created: number;
  textChanged: number;
  renamed: number;
  /** Installs that were not seen (they count as gone only after a later scan). */
  notSeen: number;
  /** Skills that no agent has any more, and ones that came back. */
  removed: number;
  restored: number;
  /** Background jobs the rescan queued (sorting new or changed skills). */
  jobsQueued: number;
}

/**
 * Looks at every agent's skill folders now, instead of waiting for the next five-minute rescan.
 * Same sync the host runs on a timer, so a skill gone from a folder is confirmed as gone only by a
 * scan at least ten seconds after the one that first missed it.
 */
export async function resyncSkills(
  store: Store,
  options: { env?: Record<string, string | undefined> } = {},
): Promise<SkillResync> {
  const r: SkillSyncReport = await syncSkills(store, options.env ? { env: options.env } : {});
  return {
    sources: r.sources.length,
    found: r.sources.filter((s) => s.status !== "not_found").length,
    created: r.created,
    textChanged: r.textChanged,
    renamed: r.renamed,
    notSeen: r.candidates,
    removed: r.removed,
    restored: r.restored,
    jobsQueued: r.jobsQueued,
  };
}

/**
 * Queues the sorting job for every skill an agent still has, so the local model sorts them again
 * (after a model change, or to try the sort once more). A category the user chose, or one Haiku
 * gave to the text as it is now, stays. Returns how many jobs it queued.
 */
export function recategorizeAllSkills(store: Store): { queued: number } {
  return writeTx(store, () => {
    const ids = store.db.prepare("select id from skill where removed_at is null").all() as {
      id: string;
    }[];
    let queued = 0;
    for (const { id } of ids) if (enqueue(store.db, "embed_skill", { skillId: id })) queued += 1;
    return { queued };
  });
}

function setArchived(store: Store, raw: SkillRefInput, archived: 0 | 1): { id: string } {
  const { id: ref } = skillRefInput.parse(raw);
  return writeTx(store, () => {
    const skill = resolve(store, ref);
    if (skill.archived !== archived) {
      store.db.prepare("update skill set archived = ? where id = ?").run(archived, skill.id);
    }
    return { id: skill.id };
  });
}

/** Hides a skill from lists and search. Its text and history stay; a rescan does not bring it back. */
export function archiveSkill(store: Store, raw: SkillRefInput): { id: string } {
  return setArchived(store, raw, 1);
}

export function restoreSkill(store: Store, raw: SkillRefInput): { id: string } {
  return setArchived(store, raw, 0);
}

/**
 * Removes a skill Kepler kept after every agent dropped it: the skill, its versions, installs,
 * search entry and vector. A skill an agent still has is refused. The version and install rows go
 * by `on delete cascade`, the search and vector rows by triggers. If the skill is installed again
 * later, it comes back as a new skill without this history.
 */
export function deleteSkillForever(store: Store, raw: SkillRefInput): { id: string } {
  const { id: ref } = skillRefInput.parse(raw);
  return writeTx(store, () => {
    const skill = resolve(store, ref);
    const live = store.db
      .prepare(
        `select 1 from skill_install
         where skill_id = ? and (missing_state is null or missing_state = 'candidate') limit 1`,
      )
      .get(skill.id);
    if (skill.removed_at === null || live) {
      throw new KeplerError(
        "invalid",
        "An agent still has this skill: remove it from the agent first, then delete it here.",
      );
    }
    store.db
      .prepare(
        `delete from job where status = 'queued' and kind in ('embed_skill', 'review_skill')
           and json_extract(payload, '$.skillId') = ?`,
      )
      .run(skill.id);
    store.db.prepare("delete from skill where id = ?").run(skill.id);
    return { id: skill.id };
  });
}
