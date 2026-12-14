# Changelog

What changed in each release of Kepler, newest first. Changes that are merged but not released yet
wait under **Unreleased**; when you make a release, give that section the new version and date.
Sort each release under `### New`, `### Changed` and `### Fixed` (also `### Removed`, `### Known
issues`): the release workflow copies the section into the GitHub release, and the website turns
those headings into coloured tags. A tag with no section here makes no release.

## Unreleased

### New

- **Organize memories by topic.** Open a project or About me to create, rename, split or merge
  topics. Move memories individually or in groups and undo recent edits. With the local search
  model installed, **Find similar** suggests groups for review. Existing memories start unassigned
  and keep their text and history.
- **Agents can file memories too.** MCP clients can inspect topics with `topic_list`, organize
  them with `topic_edit` and pass a topic name to `memory_save`.

- **Kepler keeps a library of the skills installed in your coding agents, sorted by what they do,
  and Claude can search it.** Kepler now finds the skills in Claude Code, Codex, the shared agents
  folder, your projects' folders and your Claude plugins, keeps a copy of each with every version it
  has had, and sorts it into a category such as UI & design, Coding, Planning & workflow or Media & motion. Claude can
  ask "which of my skills fits this?" (`skill_search`), list your skills, read one, and move one to
  another category when you ask. A skill you remove from every agent stays in the library, marked
  "no longer installed". Kepler only reads your skill folders and never changes them, and it checks
  them again every 5 minutes and when they change (a skill that is only a link into another agent's folder follows too, and a removal is confirmed within about 12 seconds).
- **A Skills sheet to browse that library.** Skills sits on the rail under Projects with how many
  are installed. Pick a category, an agent or a plugin on the left, or search with /: close
  matches come first and weaker ones wait behind a button. The chosen skill shows its text, every
  agent and folder that has it (and whether that copy differs), and its history, with each
  version compared line by line. Move a skill to another category or let Kepler sort it again,
  open its folder, archive it (with Undo) and restore it, and delete a skill no agent has any more
  for good. Rescan reads the agents' folders again. The places fold to icons when you drag them
  narrow or press Ctrl+B, and both pane edges remember where you left them.

### Changed

- **The space view is now a galaxy.** Personal memories sit in the central cloud. Projects are
  stars, topics are planets and filed memories are moons. Look in the asteroid belt for loose
  memories. Dust streams show saved links. Drag to rotate, scroll or pinch to zoom, and press
  Esc to step back. **All memories** still shows the whole project in one list.

- **A new Sessions sheet: every agent, every project, and the transcript beside the list.** A row
  of chips filters by agent, each with its logo and a count, and covers every connected agent, not
  only the Claude apps and Codex; "+N" lists the connected agents with no sessions yet. Your
  projects sit in a rail on the left with when each was last active and the agents used. The list
  is grouped into Today, Yesterday, Earlier this week, Last week and then months, and each group
  folds. The chosen session opens in a pane on the right with its Summary, Transcript and
  Memories saved: the transcript names the agent that replied, cuts long messages with Show more,
  folds each run of tool steps into one line ("Read 2 files and searched once") that opens into
  its steps and says when one failed, finds words anywhere in it with Enter to step through, and
  lists your prompts so you can jump to one. Claude Code and Codex sessions get a Copy resume
  command. Press / to search and T to switch between the summary and the transcript. The sheet
  has rounder corners and a sense of depth: a sunken rail and a raised reading pane.
- **The whole app now has the Sessions sheet's look.** Every sheet, the reading panel, Settings,
  dialogs, menus and first run use the same layers: lists and search fields sit in sunken wells,
  what you read sits on a raised pane, and settings come in raised groups. Corners are rounder,
  edges a little thicker, and the surfaces and quieter text a step brighter, so parts of a screen
  are easier to tell apart.
- **A clearer Updates page.** Settings → Updates now shows the version you run in large type,
  what the updater is doing in words with a matching icon, a progress bar while a new version
  downloads, and a short summary: whether betas are included, how often Kepler checks, when it
  last found nothing newer, and when a new version installs. A link opens the release notes.
- **Antigravity shows its own logo.** Settings, the Sessions chips and the project page drew
  Antigravity as a plain "A"; they now show its real mark, in the same single colour as the other
  agents.

### Fixed

- **Linked skills stay in sync.** When two agents share a skill through a folder link, editing
  the file now refreshes both copies in Skills even when the watched folder itself is a link.

- **Settings works better from the keyboard and with a screen reader.** A button, box or list
  that saves no longer throws the keyboard focus away while it works. The list of pages on the
  left is now a single Tab stop that you move through with the arrow keys. "Your data" is read
  out by name, and results such as "Backed up." are announced. The "What does connecting
  change?" box closes when you Tab away.
- **Smaller fixes in Settings.** Long folder names wrap instead of being cut off, and clicking a
  status line no longer draws a white frame round it. The hint above Retry failed has room to
  breathe, and a backups-to-keep number that failed to save can be saved again. The page list
  shows a slim scrollbar, so no page name wraps.

- **No more white line round the search box.** Opening Search everything (Ctrl+K) drew a white
  frame and a light edge along the palette's rounded corners. The palette is now a clean dark panel;
  the blinking cursor still shows where you type.

## 0.1.0-beta.2.3 (2026-12-12)

### New

- **Connect Cursor, GitHub Copilot, Gemini CLI, Antigravity and Zed.** Kepler's memory now works
  in five more coding agents, on Windows and on a Mac. Settings → Connected agents lists each agent
  on your PC with Connect, Reconnect or Disconnect, and Connect all connects every one at once.
  Kepler keeps your other servers and comments in their settings files and backs each file up
  first.
- **A guided first run.** Kepler opens with a short welcome over your space, then connects your AI
  apps, turns on summaries and the search model, and tells you where things stand. Nothing on these
  screens shows code, file paths or settings files.
- **Show me around.** A five-stop tour of the space, search, the dock and the status. It is offered
  after setup and can be opened again from Ctrl+K or Settings → About.
- **Get started.** A small checklist ticks itself as you connect an app, start a session, save a
  memory, search and open a planet. Hide it any time; Settings → About brings it back.

- **Share an anonymous daily usage count (opt-in).** A new checkbox in **Settings → Updates**, off
  unless you turn it on. When it is on, the installed app sends, once a day, only its version and
  Windows or Mac to the Kepler website, so active installs can be counted. No ID, nothing about you
  or your memory. Each send is listed under **What leaves this PC**, and a failure is ignored.
- **Memories that disagree are flagged instead of one winning silently.** When two memories say
  different things, for example "this project uses Postgres" and "this project uses SQLite", Claude
  can link them with a new `conflicts_with` link. Search then shows both sides on each result, and
  the briefing at the start of a session lists the pair, with a note to ask you which one is right
  instead of picking one. Choosing a winner (a "replaces" link from the right memory) ends the
  conflict, and so does removing the link or archiving either memory. Nothing is hidden or deleted.
  In the app, the link shows as "Conflicts with" in a memory's links.

### Changed

- **Connecting your agents is one plain list.** Each agent shows what it gains and one button.
  "What does connecting change?" explains it in a few sentences instead of showing the file
  changes.
- **Settings is calmer.** Every page uses the same rows, rare options sit under More options, and
  no page shows file paths.
- **A memory that was replaced no longer shows up in search or the briefing.** When a newer
  memory replaces an older one (a "supersedes" link, for example "SQLite replaces Postgres"), the
  older one is left out of search and of the briefing Claude gets at the start of a session, so
  Claude no longer finds the old fact next to the new one. Nothing is deleted: the old memory keeps
  its history and still opens from the list. A pinned memory is never hidden; it shows which memory
  replaced it. If the newer memory is archived or the link is removed, the old one comes back.
  Claude can still ask for replaced memories when it needs them (`include_superseded`).

## 0.1.0-beta.2.2 (2026-12-11)

### New

- **Kepler on a Mac (experimental).** A first build for Macs with Apple silicon (M1 and later), as
  a `.dmg` and a `.zip`. It keeps its data in `~/Kepler`, connects Claude Code and Claude Desktop as
  on Windows, and says "Terminal" where Windows says "PowerShell". It is not signed by Apple, so
  the first time, open it with right-click, Open (or allow it in System Settings, Privacy &
  Security). It tells you when a new version is out and opens its page, but does not install
  updates itself. It was built and checked automatically, but has not yet been tried on a real Mac.
  Intel Macs and Linux are not supported yet.

### Fixed

- **The new-memory page follows the accessibility rules.** Its text fields and the project page's bars keep a visible focus ring, the tick is no longer drawn in the accent alone, presses and transitions use the motion tokens, and the edges show in Windows' contrast themes.
- **Choosing another sheet from the dock while a new memory has text now asks before discarding it,** then switches. Before, the dock did nothing visible while the new-memory page was open.

## 0.1.0-beta.2.1 (2026-12-11)

A small release.

### Fixed

- **Opening Kepler during an update no longer ends on "Kepler's back end stopped".** The update
  installs silently and takes a minute or two. A Kepler opened during that time could start before
  all of its files were in place, give up, and show the crash screen. It now keeps trying until the
  install is done, and the installer reopening Kepler starts it again. The crash screen's details
  also name the actual error.

### Changed

- The Kepler website now shows a new release within seconds of it being published, instead of
  within the hour. Its download button, version and changelog all follow at once.

## 0.1.0-beta.2 (2026-12-11)

### New

- **A new memory has its own page.** Writing a memory no longer happens in the side panel: it
  opens a wide page with the title and text on the left (Write and Preview), and on the right the
  kind as tiles, the project as chips, Pinned, and links to other memories. Save with the button
  or Ctrl+Enter. Your draft is kept while you write, and closing it with text in it still asks first.
- **Each project has its own page,** with four tabs. **Overview** shows totals, a chart of memories
  added by each agent, and recent activity. **Memories** can be filtered by kind, agent and search.
  **Sessions** is a day-by-day timeline. **Settings** holds the name, look, briefing, pinned
  memories, documents and linked folders.

### Changed

- Many fixes from the beta review: connecting to Claude, first run, the memory tools Claude uses,
  keyboard and screen-reader use, the space, and Settings.
- **Settings → Updates** is its own page, with just one button: **Check for updates**, or
  **Restart to update** once a new version has downloaded.
- The update pop-up now appears as soon as a new version is found ("Kepler X is available.
  Downloading… N%"), and then says "Kepler X is ready. Restart to update". Dismissing it while it
  downloads still lets the "ready" one come up.

### Fixed

- **Moving your data from Loom no longer moves a folder that isn't Kepler's.** Windows ignores
  letter case in folder names, so a project folder called `kepler` in your user folder is the same
  folder as Kepler's data folder, `%USERPROFILE%\Kepler`. In 0.1.0-beta.1, the first start moved
  such a folder aside to `Kepler.pre-migration-<time>` before copying the Loom data in. Nothing was
  deleted, but a project could seem to have disappeared. Now Kepler only moves aside a folder that
  holds nothing but its own files. Otherwise it stops, names the files it found, and asks you to
  move that folder first. Your Loom data is never changed.
  If 0.1.0-beta.1 moved a folder of yours, it is beside your user folder as
  `Kepler.pre-migration-<time>`: move it wherever you like, under any name other than `Kepler`.

## 0.1.0-beta.1 (2026-12-10)

First public release, for Windows 11. The installer is not signed yet.

### New

- One shared, local memory for Claude Code, Claude Desktop and Codex, shown as a solar system.
- In-app updates: Kepler finds new releases on GitHub, downloads them in the background, and
  installs them only when you click **Restart**.
