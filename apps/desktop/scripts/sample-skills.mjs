// Sample skills for the dev bridge's sandbox (dev only, never packaged): SKILL.md folders in the
// sandbox's redirected Claude Code, shared (~/.agents) and Codex homes, plus Claude Code plugins,
// so the skill library has about as many skills as a real PC and every state the UI must show:
// - mirrored skills (one skill installed in several agents), one whose copies differ;
// - a skill edited after the first sync, so it has history;
// - a skill synced and then removed from every agent ("no longer installed"). Removal is only
//   confirmed by a scan at least 10 s after the skill went missing (skills/sync.ts), so this waits.
// Never touches the real agent folders.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** Plain skills: [name, agents, description]. */
const USER_SKILLS = [
  [
    "ui-review",
    ["claude-code"],
    "Reviews a page or UI change in the code and in a real browser, and returns one ranked report with evidence.",
  ],
  [
    "impeccable",
    ["claude-code", "shared"],
    "Design, critique, audit and polish a frontend interface: hierarchy, layout, typography, colour, motion and accessibility.",
  ],
  [
    "design-taste-frontend",
    ["claude-code", "shared", "codex"],
    "Anti-slop frontend skill: plain copy, one system, real photographs and product UI, quiet micro-interactions.",
  ],
  [
    "emil-design-eng",
    ["claude-code"],
    "UI polish, component design and animation decisions: the invisible details that make software feel great.",
  ],
  [
    "web-design-guidelines",
    ["shared"],
    "Review UI code against the Web Interface Guidelines: focus, forms, motion, contrast and copy.",
  ],
  [
    "shadcn",
    ["shared", "codex"],
    "Add, search, fix and compose shadcn components and keep a project's registry in order.",
  ],
  [
    "vercel-react-best-practices",
    ["shared"],
    "React and Next.js performance guidelines: rendering, data fetching, bundles and caching.",
  ],
  [
    "lean-build",
    ["shared", "codex"],
    "Build feature work with high overbuilding risk: reuse first, smallest slice that proves the behaviour.",
  ],
  [
    "surgical-patch",
    ["shared"],
    "Fix a bug at the narrowest responsible layer, with regression proof and nothing else touched.",
  ],
  [
    "safe-refactor",
    ["shared"],
    "Restructure code while preserving behaviour: extraction, consolidation and ownership moves.",
  ],
  [
    "migration",
    ["shared", "codex"],
    "Reversible, compatibility-safe transitions for schemas, data, APIs, protocols and dependencies.",
  ],
  [
    "investigate-first",
    ["shared"],
    "Diagnose ambiguous failures before editing: unknown causes, flaky behaviour, slowdowns.",
  ],
  [
    "verify-and-stop",
    ["shared"],
    "Prove finished work meets its acceptance conditions without widening the scope.",
  ],
  [
    "docx",
    ["claude-code", "codex"],
    "Create, read and edit Word documents: headings, tables, tracked changes and templates.",
  ],
  [
    "xlsx",
    ["claude-code"],
    "Open, edit and create spreadsheets, with formulas, charts and clean formatting.",
  ],
  [
    "pdf",
    ["shared"],
    "Extract text and tables from PDF files, fill PDF forms, merge and split documents.",
  ],
  [
    "pptx",
    ["claude-code"],
    "Build and edit slide decks: layouts, speaker notes, charts and templates.",
  ],
  [
    "deploy-to-vercel",
    ["claude-code"],
    "Deploy an app or site to Vercel and return the preview or production link.",
  ],
  [
    "weekly-report",
    ["codex"],
    "Collect the week's merged pull requests and closed issues into a short status note.",
  ],
  [
    "changelog-entry",
    ["codex"],
    "Write a changelog entry from a branch's commits, in the project's own voice.",
  ],
  [
    "find-skills",
    ["claude-code"],
    "Discover and install agent skills when you ask how to do something new.",
  ],
  [
    "grill-me",
    ["claude-code"],
    "Interview you about a plan until every branch of the decision tree is settled.",
  ],
  [
    "dataviz",
    ["claude-code"],
    "Charts, dashboards and stat tiles that read as one accessible system in light and dark.",
  ],
  [
    "cognitive-design",
    ["claude-code"],
    "Ground interface and data design in attention, memory and perception research.",
  ],
];

/** Claude Code plugins: [plugin, [[skill, description], ...]]. */
const PLUGINS = [
  [
    "superpowers",
    [
      [
        "brainstorming",
        "Explore intent, requirements and design together before any creative or feature work.",
      ],
      [
        "writing-plans",
        "Turn a spec or requirements into a step-by-step implementation plan before touching code.",
      ],
      [
        "executing-plans",
        "Carry out an implementation plan yourself, task by task, with checks between them.",
      ],
      [
        "test-driven-development",
        "Write the failing test first, then the code that makes it pass.",
      ],
      [
        "systematic-debugging",
        "Find the root cause of a bug, test failure or unexpected behaviour before proposing a fix.",
      ],
      [
        "verification-before-completion",
        "Run the checks and read their output before claiming work is done.",
      ],
      [
        "requesting-code-review",
        "Ask for a review of finished work before merging, with the right context.",
      ],
      ["receiving-code-review", "Weigh review feedback technically before acting on it."],
      [
        "dispatching-parallel-agents",
        "Hand two or more independent tasks to subagents that run at the same time.",
      ],
      [
        "subagent-driven-development",
        "Execute a plan's independent tasks through subagents in this session.",
      ],
      ["using-git-worktrees", "Isolate feature work in its own git worktree."],
      [
        "finishing-a-development-branch",
        "Decide how to integrate finished work: merge, open a pull request, or clean up.",
      ],
      [
        "writing-skills",
        "Create and edit skills, and check they trigger and work before shipping them.",
      ],
    ],
  ],
  [
    "caveman",
    [
      [
        "caveman",
        "Ultra-compressed replies that cut output tokens while keeping technical accuracy.",
      ],
      ["caveman-commit", "Write a Conventional Commits message compressed to intent only."],
      [
        "caveman-review",
        "Compressed code review: one line per finding with location, problem and fix.",
      ],
      [
        "caveman-compress",
        "Compress a memory file such as CLAUDE.md into caveman format, keeping a backup.",
      ],
      ["caveman-stats", "Show real token usage and estimated savings for the current session."],
      [
        "caveman-explore",
        "Read-only repository explorer for cold starts and broad cross-file searches.",
      ],
      ["caveman-help", "Quick reference for caveman modes, skills and commands."],
    ],
  ],
  [
    "remotion",
    [
      ["remotion-create", "Create a new Remotion video project."],
      ["remotion-render", "Export a Remotion video to MP4 or a still image."],
      ["remotion-captions", "Transcribe, display and animate captions in a video."],
      ["remotion-studio", "Preview a Remotion video in the studio."],
      ["remotion-maps", "Animated maps for Remotion videos."],
    ],
  ],
  [
    "gsap",
    [
      ["gsap-core", "GSAP's core API: to, from, fromTo, easing, stagger and matchMedia."],
      [
        "gsap-timeline",
        "Sequence animations with timelines: position parameter, nesting and playback.",
      ],
      ["gsap-scrolltrigger", "Scroll-linked animation: pinning, scrub and triggers."],
      ["gsap-react", "GSAP in React with useGSAP, refs and cleanup on unmount."],
      ["gsap-performance", "Fast GSAP: transforms, no layout thrashing, batching."],
    ],
  ],
  [
    "threejs",
    [
      [
        "threejs-fundamentals",
        "Scenes, cameras, the renderer, the animation loop and object hierarchies.",
      ],
      ["threejs-shaders", "Custom GLSL vertex and fragment shaders and node materials."],
      ["threejs-materials", "Choose and configure materials: unlit, PBR, toon, points and lines."],
      ["threejs-lighting", "Lights, shadows, HDR environments and light probes."],
      ["threejs-textures", "Textures, colour spaces, UVs, render targets and texture memory."],
      ["threejs-performance", "Measure and speed up a slow scene: draw calls, instancing, LOD."],
      ["threejs-react-three-fiber", "Three.js scenes from React with React Three Fiber and drei."],
    ],
  ],
  [
    "design",
    [
      [
        "design-critique",
        "Structured feedback on usability, hierarchy and consistency of a design.",
      ],
      [
        "accessibility-review",
        "A WCAG 2.1 AA audit: contrast, keyboard, targets and screen readers.",
      ],
      ["ux-copy", "Write or review microcopy, error messages, empty states and calls to action."],
      ["design-handoff", "Developer handoff specs from a finished design."],
      ["user-research", "Plan, run and synthesise interviews, usability tests and surveys."],
    ],
  ],
  [
    "anthropic-skills",
    [
      ["skill-creator", "Create, edit and measure skills, with evals and benchmarks."],
      ["deep-research", "Research a topic across many sources and write up a sourced answer."],
      ["consolidate-memory", "Merge duplicate memory files, fix stale facts and prune the index."],
      ["claude-api", "Reference for the Claude API and SDK: models, tools, streaming, caching."],
    ],
  ],
];

/** One skill gone from every agent after the first sync. */
const REMOVED = ["old-lint-helper", "Run the old lint script and summarise its warnings."];
/** A skill whose text changes after the first sync, so it has two versions. */
const EDITED = "ui-review";
/** A mirrored skill whose Codex copy differs from the others. */
const DIVERGED = "design-taste-frontend";

function body(name, description, extra = "") {
  return `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n${description}\n\n## When to use\n\n- When the task matches the description above.\n- Before writing code for it, read the steps below.\n\n## Steps\n\n1. Read what is there first.\n2. Make the smallest change that does the job.\n3. Check the result before calling it done.\n${extra}`;
}

function writeSkill(dir, name, description, extra) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md"), body(name, description, extra));
  return dir;
}

/** The embedding model, copied (read only) from a local .dev-data, so the sandbox can sort skills. */
function copyModel(dataDir, repoRoot) {
  const candidates = [
    process.env.KEPLER_SAMPLE_MODEL_DIR,
    join(repoRoot, ".dev-data", "models"),
    // A worktree under <repo>\.claude\worktrees\<name>: the main checkout's .dev-data.
    join(repoRoot, "..", "..", "..", ".dev-data", "models"),
  ].filter(Boolean);
  const from = candidates.find((dir) => existsSync(join(dir, "Xenova")));
  if (!from) return false;
  cpSync(from, join(dataDir, "models"), { recursive: true });
  return true;
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export async function writeSampleSkills(keplerJs, env, repoRoot) {
  const roots = {
    "claude-code": join(env.KEPLER_CLAUDE_HOME, "skills"),
    shared: join(env.KEPLER_AGENTS_HOME, ".agents", "skills"),
    codex: join(env.KEPLER_CODEX_HOME, "skills"),
  };
  for (const [name, agents, description] of USER_SKILLS)
    for (const agent of agents) writeSkill(join(roots[agent], name), name, description);

  // Claude Code plugins: installed_plugins.json, each plugin's plugin.json and skills folder.
  const pluginsHome = join(env.KEPLER_CLAUDE_HOME, "plugins");
  const installed = {};
  for (const [plugin, skills] of PLUGINS) {
    const key = `${plugin}@sample-marketplace`;
    const installPath = join(pluginsHome, "cache", "sample-marketplace", plugin, "1.0.0");
    mkdirSync(join(installPath, ".claude-plugin"), { recursive: true });
    writeFileSync(
      join(installPath, ".claude-plugin", "plugin.json"),
      JSON.stringify({ name: plugin, version: "1.0.0" }),
    );
    for (const [name, description] of skills)
      writeSkill(join(installPath, "skills", name), name, description);
    installed[key] = [{ scope: "user", installPath, version: "1.0.0" }];
  }
  writeFileSync(
    join(pluginsHome, "installed_plugins.json"),
    JSON.stringify({ version: 2, plugins: installed }, null, 2),
  );

  const model = copyModel(env.KEPLER_DATA_DIR, resolve(repoRoot));
  const removedDir = writeSkill(join(roots["claude-code"], REMOVED[0]), ...REMOVED);
  const sync = () =>
    execFileSync(process.execPath, [keplerJs, "skills", "sync"], {
      env: { ...process.env, ...env },
      stdio: "pipe",
    });
  sync();

  // After the first sync: an edit (a second version), a diverged copy, and a removal.
  const edited = USER_SKILLS.find(([n]) => n === EDITED);
  writeSkill(
    join(roots["claude-code"], EDITED),
    EDITED,
    edited[2],
    "\n## Report\n\nRank findings by what a person notices most. Give each one a screenshot or the line of code.\n",
  );
  const diverged = USER_SKILLS.find(([n]) => n === DIVERGED);
  writeSkill(
    join(roots.codex, DIVERGED),
    DIVERGED,
    diverged[2],
    "\n## Codex notes\n\nUse the shell tool for checks.\n",
  );
  rmSync(removedDir, { recursive: true, force: true });
  sync();
  await sleep(10_500);
  sync();

  const count = USER_SKILLS.length + PLUGINS.reduce((n, [, s]) => n + s.length, 0) + 1;
  return { skills: count, model };
}
