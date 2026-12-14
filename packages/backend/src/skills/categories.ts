// The fixed list of skill categories. Stored by id; the label is what the app shows.
// Anchors are tuned on the real skill set with the local model (a weak one): write them like
// skill descriptions, concrete and distinct; a vague "process" sentence becomes a hub that
// everything lands in. Re-measure before changing them.
// "other" has no anchors: it is what a skill gets when nothing matches well (below the floor), or
// what Haiku or the user picks. "Unsorted" is not stored: a skill with no category yet (null)
// shows as Unsorted until its first embedding.

export interface SkillCategory {
  id: string;
  label: string;
  /** Sentences the local model compares a skill with. Changing them re-embeds the anchors (classify.ts). */
  anchors: string[];
  /**
   * Words (a prefix of a word counts) in a skill's name or description that point at this category.
   * Each hit, up to two, adds KEYWORD_BONUS to the category's score (classify.ts): the model alone
   * is weak on short, abstract descriptions.
   */
  keywords: readonly string[];
}

export const SKILL_CATEGORIES: readonly SkillCategory[] = [
  {
    id: "ui-design",
    label: "UI & design",
    keywords: [
      "ui",
      "ux",
      "css",
      "tailwind",
      "shadcn",
      "landing page",
      "typography",
      "design system",
      "frontend",
      "front-end",
      "interface",
      "icon",
      "accessib",
      "widget",
      "layout",
      "component",
      "visual design",
      "web design",
    ],
    anchors: [
      "Design and polish user interfaces: layout, typography, colour palettes, spacing, visual hierarchy and design systems.",
      "Build frontend components, landing pages and websites with CSS, Tailwind, React and shadcn that look professional and not templated.",
      "Review a screen or page for accessibility, contrast, usability and responsive behaviour.",
      "Critique mockups and wireframes, write UX copy and microcopy, and hand a design over to developers.",
      "Choose icons, fonts, imagery, brand style and design tokens for an app, a game interface or a widget.",
      "Use when building, restyling or reviewing the look of a web page or app screen: components, forms, dashboards and onboarding.",
    ],
  },
  {
    id: "coding",
    label: "Coding",
    keywords: [
      "refactor",
      "typescript",
      "javascript",
      "python",
      "sdk",
      "migrat",
      "library",
      "framework",
      "source code",
      "react",
      "next.js",
    ],
    anchors: [
      "Write, refactor and debug source code in a programming language such as TypeScript, Python, Go or Rust.",
      "Implement a feature or fix a bug in an application's back end, API, database schema or command-line tool.",
      "Use a library, framework or SDK correctly, following its API reference and best practices.",
      "Migrate code or a dependency to a new version, with a rollback plan and compatibility checks.",
      "Restructure modules, extract functions and reduce complexity while the behaviour stays the same.",
      "Handle API keys and credentials, environment variables, a shell and scripts when developing software.",
    ],
  },
  {
    id: "testing-review",
    label: "Testing & review",
    keywords: ["test", "tdd", "review", "bug", "debug", "security", "verif", "audit", "defect"],
    anchors: [
      "Write and run unit tests, integration tests and end-to-end tests, and keep a test suite passing.",
      "Review a code change or pull request for bugs, security problems and regressions, and report findings.",
      "Debug a failing test or an unexpected error by finding the root cause with evidence before fixing it.",
      "Audit code or a release for defects and check that acceptance conditions are met.",
      "Test-driven development: write a failing test first, then the code, and verify before saying it is done.",
      "Receive and answer code review feedback, request a review, and find bugs with a review bot.",
    ],
  },
  {
    id: "git-shipping",
    label: "Git & shipping",
    keywords: [
      "git",
      "commit",
      "pull request",
      "deploy",
      "vercel",
      "release",
      "branch",
      "worktree",
      "github",
      "changelog",
      "repo",
    ],
    anchors: [
      "Commit, branch, merge and rebase with git, write commit messages and open pull requests.",
      "Deploy an application or website to Vercel or another hosting platform, and publish a release.",
      "Manage git worktrees, finish a development branch, split work into pull requests and update changelogs and versions.",
      "Create a new repository, push it to GitHub, run continuous integration and share a link to the result.",
    ],
  },
  {
    id: "writing-docs",
    label: "Writing & docs",
    keywords: [
      "document",
      "docs",
      "article",
      "report",
      "presentation",
      "slide",
      "pptx",
      "email",
      "summar",
      "research",
      "write up",
      "writing",
    ],
    anchors: [
      "Write and edit documents, articles, reports, proposals and documentation in plain language.",
      "Draft copy, emails, summaries, cover letters and explanations for people to read.",
      "Create slide decks and presentations, and produce a shareable document.",
      "Research a question across several sources and write up the findings with citations.",
      "Work in Google Docs, Drive and Slides, or write a morning brief or a plain-English guide for a reader.",
      "Teach a topic step by step, explain a concept simply and write tutorials.",
    ],
  },
  {
    id: "files-data",
    label: "Files & data",
    keywords: [
      "pdf",
      "docx",
      "xlsx",
      "spreadsheet",
      "csv",
      "excel",
      "chart",
      "dataset",
      "sql",
      "database",
      "visualiz",
      "word document",
    ],
    anchors: [
      "Read, convert, fill in and edit files such as PDF, Word documents, Excel spreadsheets and images.",
      "Analyse data, query a database and make charts, dashboards and tables from rows and columns.",
      "Extract, clean, merge and transform data from files, records and web pages.",
      "Search, scrape or download content from websites and APIs into structured records.",
      "Create or edit a .xlsx spreadsheet with formulas and formatting, or a .docx Word file, or merge and split PDF pages.",
      "Visualize data: choose the right chart, plot values and build a data visualization.",
    ],
  },
  {
    id: "agents-automation",
    label: "Agents & automation",
    keywords: [
      "agent",
      "subagent",
      "mcp",
      "hook",
      "plugin",
      "statusline",
      "status line",
      "automat",
      "schedul",
      "browser",
      "computer use",
      "memory",
      "connector",
      "setup",
      "settings",
      "codex",
      "cursor",
      "chrome",
    ],
    anchors: [
      "Set up and configure an AI agent such as Claude Code, Claude Desktop or Codex: settings, permissions, hooks, plugins, status line, rules and MCP servers.",
      "Create, install and manage plugins, hooks, subagents and custom rules that change how the assistant behaves.",
      "Connect tools and services to the assistant, install connectors, and import or manage what the assistant remembers about the user.",
      "Control a browser or a computer for the user, schedule recurring tasks, run parallel subagents, or run an autonomous loop that keeps working on a goal.",
      "Guided setup of Claude for a person or team: pick role-matched plugins, connect their tools and try a skill.",
      "Change the editor or CLI settings of an agent (Cursor, Claude Code, Codex): models, themes, keybindings, config files.",
      "Guide the user through using a Claude tool or feature: the built-in browser, computer use, Claude in Chrome, memory and usage.",
    ],
  },
  {
    id: "planning-workflow",
    label: "Planning & workflow",
    keywords: [
      "plan",
      "brainstorm",
      "terse",
      "save tokens",
      "spec",
      "goal",
      "roadmap",
      "token",
      "workflow",
      "grill",
      "process",
      "milestone",
    ],
    anchors: [
      "Brainstorm a feature and write a spec and a step-by-step implementation plan before any code is written.",
      "Talk in a terse caveman style that saves tokens, shorten replies and compress prose to cut output.",
      "A working method for a coding agent: investigate first, make the smallest surgical change, avoid overbuilding, then stop.",
      "Plans, goals, milestones and roadmaps: decide what to build and in what order, then execute the plan task by task with checkpoints.",
    ],
  },
  {
    id: "media-motion",
    label: "Media & motion",
    keywords: [
      "animat",
      "gsap",
      "remotion",
      "video",
      "audio",
      "three.js",
      "threejs",
      "webgl",
      "shader",
      "3d",
      "scrolltrigger",
      "timeline",
      "motion",
      "caption",
      "render",
    ],
    anchors: [
      "Animate with code: tweens, timelines, easing, stagger and scroll-driven animation with GSAP or CSS motion.",
      "Create videos programmatically: compositions, frames, captions, rendering and exporting video with Remotion.",
      "Build 3D scenes with cameras, lights, materials, shaders, textures and models in three.js and WebGL.",
      "Animate interface elements with motion, transitions and easing, and preview or render a video.",
      "Work with audio, video and sound: transcribe, edit, mix and generate media.",
      "Generate or edit images and pictures, draw on a canvas and add maps and visual effects.",
    ],
  },
  { id: "other", label: "Other", anchors: [], keywords: [] },
];

export const OTHER_CATEGORY = "other";
/** The label of a skill with no category yet. Never stored. */
export const UNSORTED_LABEL = "Unsorted";

const BY_ID = new Map(SKILL_CATEGORIES.map((c) => [c.id, c]));

export function isSkillCategory(id: string): boolean {
  return BY_ID.has(id);
}

/** The label to show for a stored category (null: Unsorted). */
export function categoryLabel(id: string | null): string {
  return id === null ? UNSORTED_LABEL : (BY_ID.get(id)?.label ?? UNSORTED_LABEL);
}

/** A category id from an id or a label, any case (as Haiku might answer); undefined when none. */
export function toCategoryId(value: string): string | undefined {
  const v = value.trim().toLowerCase();
  for (const c of SKILL_CATEGORIES) if (c.id === v || c.label.toLowerCase() === v) return c.id;
  return undefined;
}
