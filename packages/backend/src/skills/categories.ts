// The fixed list of skill categories. Stored by id; the label is what the app shows.
// "other" has no anchors: it is what a skill gets when nothing matches well (below the floor), or
// what Haiku or the user picks. "Unsorted" is not stored: a skill with no category yet (null)
// shows as Unsorted until its first embedding.

export interface SkillCategory {
  id: string;
  label: string;
  /** Sentences the local model compares a skill with. Changing them re-embeds the anchors (classify.ts). */
  anchors: string[];
}

export const SKILL_CATEGORIES: readonly SkillCategory[] = [
  {
    id: "ui-design",
    label: "UI & design",
    anchors: [
      "Design and polish user interfaces: layout, typography, colour, spacing and visual style.",
      "Build frontend components, web pages and landing pages with CSS, React and animation.",
      "Review a screen for accessibility, usability and visual hierarchy.",
    ],
  },
  {
    id: "coding",
    label: "Coding",
    anchors: [
      "Write, refactor and debug source code in a programming language.",
      "Implement a feature or fix a bug in an application's back end or API.",
      "Use a library, framework or SDK correctly and follow its best practices.",
    ],
  },
  {
    id: "testing-review",
    label: "Testing & review",
    anchors: [
      "Write and run unit tests, integration tests and end-to-end tests.",
      "Review a code change or pull request for bugs, security problems and quality.",
      "Verify that work is correct before calling it done, and diagnose failing tests.",
    ],
  },
  {
    id: "git-shipping",
    label: "Git & shipping",
    anchors: [
      "Commit, branch, merge and rebase with git, and open pull requests.",
      "Deploy an application, publish a release and run continuous integration.",
      "Manage worktrees, changelogs and versions when shipping a change.",
    ],
  },
  {
    id: "writing-docs",
    label: "Writing & docs",
    anchors: [
      "Write and edit documents, articles, reports and documentation in plain language.",
      "Draft copy, emails, summaries and explanations for people to read.",
      "Create slides, presentations and written plans.",
    ],
  },
  {
    id: "files-data",
    label: "Files & data",
    anchors: [
      "Read, convert and edit files such as PDF, Word documents, spreadsheets and images.",
      "Analyse data, query a database and make charts and tables.",
      "Extract, clean and transform data from files and records.",
    ],
  },
  {
    id: "agents-automation",
    label: "Agents & automation",
    anchors: [
      "Configure an AI agent: its skills, hooks, plugins, MCP servers, prompts and settings.",
      "Automate a workflow, schedule recurring tasks and run several agents in parallel.",
      "Control a browser or a computer to carry out tasks for the user.",
    ],
  },
  { id: "other", label: "Other", anchors: [] },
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
