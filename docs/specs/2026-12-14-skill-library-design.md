# Skill library

Date: 2026-12-14
Status: back end built (storage, scan, sync, watchers, sorting, MCP tools, app-only operations). The app's section is not built yet.

Kepler keeps a library of the skills (folders with a `SKILL.md`) installed in the user's coding agents, sorts each by what it does, keeps every text it has had, and lets Claude search it ("which of my skills fits X"). Labels, as in the other specs: **Agreed** (the user said it), **Proposed** (Claude's call, overrulable), **Built** (how it is done).

## Decisions

**Agreed 2026-12-14**
- The folders are rescanned every 5 minutes, besides the watchers.
- The engine's compute cost stays well under 1%.
- A code review (`code-review:code-review`) is run on the finished change.

**Proposed 2026-12-14**
- **Collect only.** Kepler never writes into an agent's folders. Installing a skill from Kepler into an agent is a later, separate decision.
- **A fixed category list:** UI & design, Coding, Testing & review, Git & shipping, Writing & docs, Files & data, Agents & automation, Other. A skill with no category yet shows as Unsorted.
- **Hybrid sorting.** The local model sorts first; Claude Haiku looks only at the uncertain ones, capped per day; the user's choice always wins.
- **Nothing is forgotten.** A skill gone from every agent is kept, marked "no longer installed", still searchable.

## How it works

```
agent folders --scan--> found installs --sync (one transaction)--> skill / skill_install / skill_version
     ^  fs.watch + 5 min rescan + once at host start                  | new or changed text
     |                                                                v
     |                                    job embed_skill (local model): vector, category, confidence
     |                                                                | low confidence
     |                                                                v
     |                                    job review_skill (headless Haiku, no tools): category, summary
     +-- nothing is deleted: a skill gone from every agent is kept and marked "no longer installed"
```

### Where skills are looked for *(Built)*

| Source | Folder | Agent id |
|---|---|---|
| Claude Code | `~/.claude/skills` | `claude-code` |
| Shared | `~/.agents/skills` | `shared` |
| Codex | `~/.codex/skills` (including the dot folder `.system`) | `codex` |
| Project folders | `.claude/skills` and `.agents/skills` in each linked folder of every project that is not archived | `claude-code`, `shared` |
| Claude plugins | see the plugin rule below | `claude-desktop`, `claude-code` |

Paths come from `claudeHome()`, `codexHome()` and `agentsHome()`, so a test sandbox applies. Rules per source, not one global rule: a plain source finds `<root>/<name>/SKILL.md`, `<root>/synced/<bucket>/<name>/SKILL.md` and one level into a top-level dot folder; a plugin source finds `<plugin>/skills/<name>/SKILL.md`. `.trash`, `.staging`, `.in_use` and `node_modules` are skipped; other dot folders are not. Files over 256 KB are skipped. Cursor, Copilot, Gemini CLI, Antigravity and Zed have no source yet: each is added once its skill folder is confirmed in the agent's own documentation.

An install is keyed on (source, path as found). A link in `~/.claude/skills` counts as a Claude Code install even when it points into `~/.agents/skills`; the real path is kept as an attribute. A file whose size and modified time match the stored values is not read again.

### Identity *(Built)*

- A skill is **(namespace, name)**. The namespace is the plugin's name for plugin skills and empty for plain ones, so `design:design-system` and `website-design:design-system` are two skills, and `impeccable` in `.agents` and in `.codex` is one.
- Different texts of one skill: each install keeps its own hash, a version is added only for a hash the skill has never had, and the skill's current text comes from a fixed source order (Claude Code, shared, Codex, then the others), not "newest seen", so two stable variants never swap back and forth.
- **Rename:** an install that disappears while a new one with the same body text appears in the same scan, matched one to one, is a rename (the old name stays in the history). A rename that also changes the text is a removal plus a new skill.

### Which plugins count *(Built, from a read-only look at a Windows 11 machine on 2026-12-14)*

Plugins are the hard part: several folders hold the same plugin, and a plugin on disk is not necessarily installed.

1. **Not the signal:** `installation_preference: "available"` is "available" for every plugin, loaded or not, in both the downloaded manifest and the synced `.meta.json`. The `~/.claude/plugins/synced/<account>_<org>` folders are a mirror of the desktop app's plugins (older generations sit next to the current one as `name~gN`), and `marketplaces`, `.trash` and `cache` copies are catalogue or leftovers. **Kepler never reads those.** Skipping the mirror also means no generation rule is needed and a plugin is never counted twice.
2. **Desktop plugins (Claude Desktop):** `%LOCALAPPDATA%\Claude-Data\claude_*\plugin-list\<account>\<org>\plugins.json` lists `{id: "<name>@<marketplace>", enabled, installPath}`. A plugin counts when `enabled` is true and its `installPath` exists. This list matches exactly what a Desktop session has loaded. The namespace is `name` from the plugin's own `.claude-plugin/plugin.json` (the manifest `name` of a directory plugin is an id, not a name); a skill the user uploaded (marketplace "My Uploads") has no plugin.json and is un-namespaced, as a session lists it. A plugin with no `skills` folder is scanned one level down.
3. **Anthropic-managed skills:** `local-agent-mode-sessions\skills-plugin\<org>\<account>\manifest.json`, `skills[]` with `enabled` true, namespace `anthropic-skills`.
4. **Claude Code's own plugins:** `~/.claude/plugins/installed_plugins.json` (user scope only), minus any `enabledPlugins[key] === false` in `settings.json` or `settings.local.json`.
5. **One source per plugin**, keyed on the plugin's own id (`name@marketplace`), not its folder, so a plugin that moves to a new folder keeps its installs. A plugin no longer listed (uninstalled, disabled, folder gone) is scanned once more as an empty folder, so its installs go missing by the usual two-scan rule below. If a list itself cannot be read (Desktop not installed, a file mid-write) nothing is recorded for it.

Not known: what a disabled Desktop plugin looks like in `plugins.json` (`enabled: false`, or the entry removed; both are handled), and whether a Claude Code started outside the desktop app sees the Desktop plugins. Kepler shows each skill under the agent whose list named it. The MSIX folder layout is assumed from this machine; other installs may use `%APPDATA%\Claude`.

### When a skill is removed *(Built)*

Missing installs go through two states: **candidate** (not seen once) and **missing** (still not seen in a later scan at least 10 seconds after). A watcher-triggered scan confirms within seconds, otherwise the next 5-minute scan does. The sync at host start only makes candidates.

| What happens | What Kepler does |
|---|---|
| Removed from one agent, still in another | That install is missing; the skill stays live under the others. |
| Removed from every agent | The skill gets `removed_at`: "No longer installed", text, history and category kept, still searchable, hidden unless asked. |
| It comes back | Same skill: `removed_at` cleared, the install back, a version only if the text is new. A chosen category stays. |
| Plugin uninstalled or disabled | Its installs go missing as above. |
| A top-level folder cannot be read or is gone | **Nothing is recorded** for it; its installs stay as they were. One failed read never flips an agent to removed. |
| Project unlinked or archived | Its project installs go missing. |

**Archive** (hide) and **Delete forever** of a skill are app-only, as for memories. Delete forever is refused unless no agent has the skill; it removes the skill, its versions, installs, search entry and vector, and queued jobs for it. If the skill is installed again, it comes back as a new skill without that history.

### Sorting *(Built)*

- **Local model:** the skill's name, description and first 1,000 characters of text are embedded and compared with 2 or 3 anchor sentences per category. The best match wins; confidence is the gap to the second best. Below a similarity floor of 0.2 the skill is Other.
- **Precedence: user > Haiku > model.** A job never overwrites a higher source, and a job re-checks the skill's text before writing, so a stale job writes nothing. A model change re-embeds but keeps a Haiku category whose text still matches.
- Before the search model is installed skills stay Unsorted and their jobs wait.
- **Haiku review** only when the gap is under 0.05, capped at 30 reviews a day (`skills.reviewsPerDay` in `config.json`; `skills.haikuReview: false` turns it off). It runs `claude -p --model haiku` with no tools, no MCP servers and no session file, from a neutral folder. The skill text goes in as quoted data; the answer must be strict JSON `{category, summary}`, the category checked against the list and the summary cut to 200 characters. A review is tied to the text it read.
- The user, or Claude when the user asks, can set a category and clear it again; clearing hands the skill back to the jobs.

### Compute budget: well under 1% *(Agreed; Built)*

- `fs.watch` costs nothing idle. A change rescans only its own source after a 2-second debounce; events under `.in_use`, `.staging` and `.trash` are ignored, so starting a Claude session triggers nothing.
- The 5-minute rescan is a stat-only walk (size and modified time). No read, hash, write, job or worker start unless something changed.
- The worker starts only when a skill job can run: `embed_skill` needs the model, `review_skill` needs reviews on, summaries not paused, Claude ready and the daily cap not reached. Held jobs do not count as waiting work in the app's status.
- Skill jobs run at a lower process priority than captures and summaries.
- Each text is embedded once; nothing runs while the app is closed, and one sync at the next start catches up.

### Skill text is untrusted data *(Proposed, Built)*

Skills come from plugins and shared folders written by third parties. Kepler never runs them. Haiku sees them with no tools, as quoted data. The MCP tools return a skill's full text only from `skill_get`, whose description and result tell Claude to treat it as information, not instructions; lists and search show names, categories and one-line descriptions. Claude Desktop does not show the server's instructions, so this guidance lives in the tool descriptions.

## What it exposes *(Built)*

**MCP tools (Claude and the user can both do these):** `skill_list`, `skill_get`, `skill_search`, `skill_set_category` (with `clear`). **App only:** rescan now, sort all again, archive and restore, delete forever. `kepler skills sync|list` runs the sync and a listing from the command line. See [core functionalities](../app/core%20functionalities.md) §1.7 and the [architecture](../architecture/README.md) note on the skill watcher.
