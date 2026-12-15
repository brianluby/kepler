# Secondary topic references (public kepler#29)

Status: **Proposed** (Claude's call, 2026-12-15; the user can overrule). Issue: https://github.com/ngotrunghieu7579-netizen/kepler/issues/29

## The problem

One memory can be about two subjects at once, for example a deploy failure that is really a database migration problem. In beta 3 a memory has one topic (`topic_member`, keyed by `memory_id`), so it can be browsed from only one topic. Search and `related` links already cross topics. That must keep working, and the memory must never be copied.

## The decision: one home, plus "also in" references

| | One home + references (chosen) | True many-to-many |
|---|---|---|
| Retrieval | Placement by meaning keeps one clean set of evidence per topic. References add browse paths and don't blur a topic's evidence. | Every multi-topic memory counts as evidence for every topic it's in, which pulls topic centroids together and shifts the calibrated 0.425/0.06 thresholds. |
| Integrity | `topic_member` stays as it is: the upsert, the belt meaning "no home", one-time pending placement, undo snapshots, and the move triggers. The new table only adds rules. | Every 1-to-1 reader changes: `memberVectors`, `placePending`, `discover`, the `on conflict(memory_id)` upsert, merge, undo, and the renderer's `Map<memoryId, topicId>`. |
| UI | A moon still orbits one world. A topic's list gets an **Also in this topic** section. | A moon would have to sit in two places, or the layout would have to pick one anyway. |

A memory keeps **one home topic**, which decides where its moon orbits, counts as evidence when Kepler files by meaning, and is what `move` changes. It can also have up to **3 secondary topics** (`topic_ref`). These are navigation only: the memory shows in those topics' lists, `topic_list` reports them, and search hits name them. The memory row, its id, text and history stay single. Editing the memory from any topic edits that one row.

## Rules

1. **No secondary without a home.** A loose memory in the asteroid belt has no references. Moving a memory to the belt drops them, so "loose" keeps one meaning everywhere.
2. **A secondary is never the home.** Moving the home onto a topic the memory already references replaces that reference. A merge never leaves a duplicate.
3. **Same scope only.** The topic and the memory belong to the same project (or both to About me). Moving a memory to another project, or turning it into a session summary, drops its references along with its home.
4. **At most 3 secondaries per memory** (Proposed). More starts to mean "everywhere", which tells the reader nothing.
5. **Never by meaning in v1.** Kepler never adds a reference on its own. A save hint, a `topic_edit`, or the user adds one. The thresholds were calibrated for one home. Suggesting a runner-up topic is follow-up work.
6. **Governance (issue #28).** Referencing an existing topic is allowed for any caller, like `move`. A secondary hint resolves only by a topic's name or one of its old names, and never creates a topic, for any caller, the user included. If a save's home doesn't resolve, its secondary hints are skipped (`no_home`) and never promoted to home: the home is placed only by the #28 rule.
7. **Undo** covers references. An undo token issued before the upgrade still works.
8. **Archive and Delete forever.** Archiving keeps references, the same as it keeps the home, and both come back on restore. Delete forever cascades.
9. **Merging two memories** (`memory_merge`). In the same scope, the kept memory gains the archived one's home and secondaries as its own secondaries, within the rules above. If the kept memory is loose, it first takes the archived one's home, so a merge never loses a memory's place.

## Surfaces

- `memory_save`: new `also_topics` hints. The result reports which were filed and why the others weren't.
- `topic_edit`: new actions `add_secondary` and `remove_secondary` (`ids` plus `destination`).
- `topic_list`: each memory keeps `topicId` (its home) and gains `also: string[]`.
- `memory_search` hits: memory hits gain `topic` (the home, or null) and `alsoIn`.
- The app's space: `galaxy.refs`, and in the planet view's topic list an **Also in this topic** section with Remove, plus an **Also list in…** action for selected memories.
