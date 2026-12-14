// The Skills sheet prototype. Plain DOM, the app's own CSS modules and tokens, and the real back end
// through the dev bridge (rpc.call), so every action here really happens in the sandbox.
// Skill text is third-party: it only ever goes into the page as text (textContent), never as HTML.
import "../../../apps/desktop/node_modules/@fontsource/chakra-petch/400.css";
import "../../../apps/desktop/node_modules/@fontsource/chakra-petch/500.css";
import "../../../apps/desktop/node_modules/@fontsource/chakra-petch/600.css";
import "../../../apps/desktop/node_modules/@fontsource-variable/martian-mono/standard.css";
import "/src/tokens.css";
import "/src/base.css";
import "./skills.css";
import controls from "/src/components/controls.module.css";
import dialogCss from "/src/components/ConfirmDialog.module.css";
import resize from "/src/components/ResizeHandle.module.css";
import { CLAUDE_PATH, OPENAI_PATH } from "/src/components/brand/marks.ts";
import { connectBridge } from "/src/dev-bridge.ts";
import { rpc } from "/src/host.ts";
import lb from "/src/sheets/MemoryBrowser.module.css";
import frame from "/src/sheets/SheetFrame.module.css";
import rp from "/src/sheets/sessions/ReadingPane.module.css";
import railCss from "/src/shell/Rail.module.css";
import shell from "/src/shell/Shell.module.css";
import stage from "/src/shell/Stage.module.css";
import toastCss from "/src/shell/Toast.module.css";
import bar from "/src/shell/TopBar.module.css";

// ---------- icons (Lucide shapes, the app's 2.1 stroke) ----------

const ICON = {
  space: '<path d="M20.341 6.484A10 10 0 0 1 10.266 21.85"/><path d="M3.659 17.516A10 10 0 0 1 13.74 2.152"/><circle cx="12" cy="12" r="3"/><circle cx="19" cy="5" r="2"/><circle cx="5" cy="19" r="2"/>',
  list: '<path d="M3 5h.01M3 12h.01M3 19h.01M8 5h13M8 12h13M8 19h13"/>',
  sessions: '<path d="M16 10a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 14.286V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/><path d="M20 9a2 2 0 0 1 2 2v10.286a.71.71 0 0 1-1.212.502l-2.202-2.202A2 2 0 0 0 17.172 19H10a2 2 0 0 1-2-2v-1"/>',
  projects: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  skills: '<path d="M15 12h-5M15 8h-5"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  settings: '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>',
  search: '<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  folder: '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  archive: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"/>',
  restore: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  wand: '<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72M14 7l3 3"/>',
  plug: '<path d="M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
  all: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m2 12 9.17 4.17a2 2 0 0 0 1.66 0L22 12"/><path d="m2 17 9.17 4.17a2 2 0 0 0 1.66 0L22 17"/>',
  gone: '<circle cx="12" cy="12" r="8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  panel: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  unsorted: '<circle cx="12" cy="12" r="9" stroke-dasharray="3 3"/>',
  // categories
  "ui-design": '<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/>',
  coding: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
  "testing-review": '<path d="M13 5h8M13 12h8M13 19h8M3 17l2 2 4-4M3 7l2 2 4-4"/>',
  "git-shipping": '<path d="M6 3v12"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
  "writing-docs": '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8M16 13H8M16 17H8"/>',
  "files-data": '<path d="M12 3v18"/><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18M3 15h18"/>',
  "agents-automation": '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2M20 14h2M15 13v2M9 13v2"/>',
  "planning-workflow": '<rect x="3" y="5" width="6" height="6" rx="1"/><path d="m3 17 2 2 4-4M13 6h8M13 12h8M13 18h8"/>',
  "media-motion": '<path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z"/><path d="m6.2 5.3 3.1 3.9M12.4 3.4l3.1 4M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  other: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
};

const LOGO =
  '<svg width="18" height="18" viewBox="0 0 256 256" aria-hidden="true" focusable="false"><defs><radialGradient id="pl-sun" cx="0.5" cy="0.5" r="0.5" fx="0.64" fy="0.36"><stop offset="0" style="stop-color: var(--sun)"/><stop offset="0.45" style="stop-color: var(--sun-bright)"/><stop offset="0.75" style="stop-color: var(--sun-mid)"/><stop offset="0.92" style="stop-color: var(--sun-limb)"/><stop offset="1" style="stop-color: var(--sun-edge)"/></radialGradient><radialGradient id="pl-night" cx="0.78" cy="0.22" r="0.8"><stop offset="0" style="stop-color: var(--ramp-slate-blue-dark)"/><stop offset="0.45" style="stop-color: var(--sheet)"/><stop offset="1" style="stop-color: var(--panel)"/></radialGradient></defs><rect x="10" y="10" width="236" height="236" rx="52" stroke-width="8" style="fill: var(--sheet); stroke: var(--hairline)"/><circle cx="128" cy="128" r="92" fill="url(#pl-sun)"/><circle cx="98" cy="158" r="80" fill="url(#pl-night)"/></svg>';

function icon(name, size = 16) {
  const span = document.createElement("span");
  span.style.display = "contents";
  // Our own constant markup, never skill text.
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICON[name] ?? ICON.other}</svg>`;
  return span.firstChild;
}

/** An agent's mark in the text colour around it, as the app's AgentGlyph. */
function agentGlyph(agent, size = 14) {
  if (agent === "shared") return icon("folder", size);
  const d = agent === "codex" ? OPENAI_PATH : CLAUDE_PATH;
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

// ---------- tiny DOM helper ----------

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = Array.isArray(v) ? v.filter(Boolean).join(" ") : v;
    else if (k === "style") Object.assign(el.style, v);
    else if (k.startsWith("on")) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "text") el.textContent = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const AGENT_NAME = { "claude-code": "Claude Code", codex: "Codex", shared: "Shared folder" };
const CATEGORIES = [
  ["ui-design", "UI & design"],
  ["coding", "Coding"],
  ["testing-review", "Testing & review"],
  ["git-shipping", "Git & shipping"],
  ["writing-docs", "Writing & docs"],
  ["files-data", "Files & data"],
  ["agents-automation", "Agents & automation"],
  ["planning-workflow", "Planning & workflow"],
  ["media-motion", "Media & motion"],
  ["other", "Other"],
];
const CATEGORY_LABEL = Object.fromEntries(CATEGORIES);
const SORTED_BY = { model: "Sorted by Kepler", haiku: "Sorted by Claude Haiku", user: "Chosen by you" };

const day = (iso) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
const dayTime = (iso) =>
  iso
    ? new Date(iso).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "";
function ago(iso) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return day(iso);
}

// ---------- state ----------

const state = {
  skills: [], // every skill, removed and archived included
  stats: null,
  filter: { kind: "all" }, // all | category | agent | plugin | removed | archived
  query: "",
  hits: null, // search results (ids in rank order) or null
  weak: 0, // how many of the hits, at the end, are weak matches
  showWeak: false,
  sort: "name",
  selected: null, // skill id
  detail: null,
  tab: "file",
  version: null, // the version picked in History
  syncedAt: null,
  syncing: false,
  activePane: "list",
};

async function loadAll() {
  const out = [];
  let offset = 0;
  for (;;) {
    const page = await rpc.call("listSkills", {
      include_removed: true,
      include_archived: true,
      limit: 200,
      offset,
    });
    out.push(...page.skills);
    if (page.nextOffset === null) break;
    offset = page.nextOffset;
  }
  state.skills = out;
  state.stats = await rpc.call("skillStats", {});
}

async function loadDetail() {
  const id = state.selected;
  if (!id) {
    state.detail = null;
    return;
  }
  try {
    const d = await rpc.call("getSkill", { skill: id, include_version_bodies: true });
    if (state.selected === id) state.detail = d;
  } catch {
    if (state.selected === id) state.detail = null;
  }
}

function inFilter(s, f = state.filter) {
  if (f.kind === "archived") return s.archived;
  if (s.archived) return false;
  if (f.kind === "removed") return s.removed;
  if (s.removed) return false;
  if (f.kind === "category") return (s.category ?? "unsorted") === f.id;
  if (f.kind === "agent") return s.agents.includes(f.id);
  if (f.kind === "plugin") return s.namespace === f.id;
  return true;
}

function visible() {
  if (state.hits) {
    const byRef = new Map(state.skills.map((s) => [s.id, s]));
    const ids = state.showWeak ? state.hits : state.hits.slice(0, state.hits.length - state.weak);
    return ids.map((id) => byRef.get(id)).filter((s) => s && inFilter(s));
  }
  const list = state.skills.filter((s) => inFilter(s));
  const by =
    state.sort === "changed"
      ? (a, b) => b.updatedAt.localeCompare(a.updatedAt)
      : (a, b) => a.name.localeCompare(b.name);
  return list.sort(by);
}

/** Groups for the list: by category, or by where it comes from inside one category. */
function groups(list) {
  if (state.hits) return [{ key: "hits", label: null, items: list }];
  if (state.sort === "changed") return [{ key: "all", label: null, items: list }];
  const f = state.filter;
  const keyOf =
    f.kind === "category" || f.kind === "plugin"
      ? (s) => (s.namespace ? `plugin:${s.namespace}` : "own")
      : (s) => s.category ?? "unsorted";
  const labelOf = (k) =>
    k === "own"
      ? "Your skills"
      : k.startsWith("plugin:")
        ? k.slice(7)
        : k === "unsorted"
          ? "Not sorted yet"
          : CATEGORY_LABEL[k];
  const iconOf = (k) => (k === "own" ? "folder" : k.startsWith("plugin:") ? "plug" : k);
  const map = new Map();
  for (const s of list) {
    const k = keyOf(s);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(s);
  }
  const order =
    f.kind === "category" || f.kind === "plugin"
        ? [...map.keys()].sort((a, b) => (a === "own" ? -1 : b === "own" ? 1 : a.localeCompare(b)))
        : [...CATEGORIES.map(([id]) => id), "unsorted"].filter((k) => map.has(k));
  return order.map((k) => ({ key: k, label: labelOf(k), icon: iconOf(k), items: map.get(k) }));
}

function filterLabel(f = state.filter) {
  if (f.kind === "category") return f.id === "unsorted" ? "Not sorted yet" : CATEGORY_LABEL[f.id];
  if (f.kind === "agent") return AGENT_NAME[f.id];
  if (f.kind === "plugin") return f.id;
  if (f.kind === "removed") return "No longer installed";
  if (f.kind === "archived") return "Archived";
  return "All skills";
}

// ---------- the shell: title bar, rail, stage ----------

const root = document.getElementById("root");
const win = h("div", { class: shell.window });

function railButton(name, label, tip, current) {
  return h(
    "button",
    {
      type: "button",
      class: railCss.button,
      "aria-current": current ? "page" : undefined,
      "data-tip": tip,
      onClick: () => toast(`${label} is outside this prototype.`),
    },
    icon(name),
    h("span", { class: railCss.label, text: label }),
  );
}

const titleBar = h(
  "header",
  { class: bar.bar },
  h(
    "div",
    { class: bar.start },
    h("span", { class: bar.brand }, htmlSvg(LOGO), h("span", { class: bar.name, text: "Kepler" })),
  ),
  h(
    "button",
    { type: "button", class: bar.search, onClick: () => searchInput.focus() },
    h("span", { class: bar.prompt }, icon("search"), "Search everything"),
    h("kbd", { class: bar.key, text: "Ctrl K" }),
  ),
  h("div"),
);

function htmlSvg(markup) {
  const t = document.createElement("template");
  t.innerHTML = markup; // our constant logo
  return t.content.firstChild;
}

const railEl = h(
  "nav",
  { class: railCss.rail, "aria-label": "Main" },
  railButton("space", "Space", "Space", false),
  railButton("list", "List", "List  Ctrl 1", false),
  railButton("sessions", "Sessions", "Sessions  Ctrl 2", false),
  railButton("projects", "Projects", "Projects  Ctrl 3", false),
  null,
  h("span", { class: railCss.divider, "aria-hidden": "true" }),
  railButton("plus", "New memory", "New memory  Ctrl N", false),
  h("span", { class: railCss.spacer, "aria-hidden": "true" }),
  railButton("settings", "Settings", "Settings  Ctrl ,", false),
);
// Skills sits after Projects (the new place).
const skillsRailButton = h(
  "button",
  { type: "button", class: railCss.button, "aria-current": "page", "data-tip": "Skills  Ctrl 4" },
  icon("skills"),
  h("span", { class: railCss.label, text: "Skills" }),
);
railEl.children[3].after(skillsRailButton);
railEl.addEventListener("pointerover", () => {
  if (!railEl.dataset.warm) setTimeout(() => (railEl.dataset.warm = ""), 400);
});
railEl.addEventListener("pointerleave", () => delete railEl.dataset.warm);

const content = h("div", { class: shell.content });
const area = h("div", { class: stage.area });
const stageEl = h("div", { class: stage.stage, "data-open": "" });
const stageBody = h("div", { class: stage.body });
stageEl.append(stageBody);
area.append(stageEl);
const toastSlot = h("div", { class: shell.toastSlot });
content.append(area, toastSlot);
win.append(h("div", { class: shell.base }, titleBar, railEl, content));
root.append(win);
root.style.height = "100%";

// ---------- the sheet ----------

const syncedText = h("span", { class: "synced" });
const resyncButton = h(
  "button",
  {
    type: "button",
    class: controls.icon,
    "aria-label": "Rescan agent folders",
    title: "Rescan agent folders",
    onClick: resync,
  },
  icon("refresh", 14),
);
const sheet = h(
  "main",
  { class: frame.sheet, "aria-labelledby": "skills-title", tabindex: "-1" },
  h(
    "header",
    { class: frame.header },
    h("h1", { class: frame.title, id: "skills-title", text: "Skills" }),
    h(
      "div",
      { class: "headerTools" },
      syncedText,
      resyncButton,
      h(
        "button",
        {
          type: "button",
          class: controls.icon,
          "aria-label": "Close Skills",
          onClick: () => toast("Closing goes back to the space in the app."),
        },
        icon("close", 14),
      ),
    ),
  ),
);
const browser = h("div", {
  class: lb.browser,
});
const navPane = h("nav", { class: lb.nav, "aria-label": "Skill places" });
const listPane = h("section", { class: lb.list, "aria-label": "Skills" });
const readPane = h("article", { class: lb.read, "aria-label": "Skill", tabindex: "-1" });
browser.append(navPane, listPane, readPane);
sheet.append(browser);
stageBody.append(sheet);

// ---------- pane sizes ----------
// Two splitters, like the List sheet's: places | skills | the skill. The places pane narrows down
// to 200px; dragged further it snaps to an icon column (and back out past the same point). The
// skills list keeps 280-620px, and the reading pane always keeps 420px. Sizes are remembered.
// Ctrl+B folds the places pane; a double-click on a splitter puts its default back.

const SIZES = { nav: 240, list: 380, rail: 60, navMin: 200, navMax: 360, snap: 150, listMin: 280, listMax: 620, readMin: 420 };
const stored = JSON.parse(localStorage.getItem("kepler-skills-panes") ?? "{}");
const panes = {
  nav: Number(stored.nav) || SIZES.nav,
  list: Number(stored.list) || SIZES.list,
  folded: stored.folded === true,
};
const saveSizes = () => localStorage.setItem("kepler-skills-panes", JSON.stringify(panes));
const navWidth = () => (panes.folded ? SIZES.rail : panes.nav);
const room = () => browser.clientWidth || innerWidth;

function clampList(v) {
  const max = Math.min(SIZES.listMax, room() - navWidth() - SIZES.readMin);
  return Math.max(SIZES.listMin, Math.min(Math.max(SIZES.listMin, max), v));
}

function applyPanes() {
  panes.list = clampList(panes.list);
  const nw = navWidth();
  browser.style.gridTemplateColumns = `${nw}px ${panes.list}px minmax(0, 1fr)`;
  navSplit.style.setProperty("--pane-width", `${nw}px`);
  listSplit.style.setProperty("--pane-width", `${nw + panes.list}px`);
  navSplit.setAttribute("aria-valuenow", String(nw));
  navSplit.setAttribute("aria-valuetext", panes.folded ? "Icons only" : `${nw} pixels`);
  listSplit.setAttribute("aria-valuenow", String(panes.list));
  const wasFolded = navPane.classList.contains("folded");
  navPane.classList.toggle("folded", panes.folded);
  if (wasFolded !== panes.folded) renderNav();
}

function splitter(label, onDrag, onKey, onReset) {
  const el = h("div", {
    role: "separator",
    "aria-orientation": "vertical",
    "aria-label": label,
    tabindex: "0",
    class: [resize.handle, resize.splitter],
    "data-edge": "left",
  });
  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    const start = { x: e.clientX, nav: navWidth(), list: panes.list };
    document.body.classList.add("resizing");
    const move = (ev) => {
      onDrag(ev.clientX - start.x, start);
      applyPanes();
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      document.body.classList.remove("resizing");
      saveSizes();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  });
  el.addEventListener("keydown", (e) => {
    if (onKey(e)) {
      e.preventDefault();
      applyPanes();
      saveSizes();
    }
  });
  el.addEventListener("dblclick", () => {
    onReset();
    applyPanes();
    saveSizes();
  });
  return el;
}

const navSplit = splitter(
  "Resize places",
  (dx, start) => {
    const raw = start.nav + dx;
    panes.folded = raw < SIZES.snap;
    if (!panes.folded) panes.nav = Math.max(SIZES.navMin, Math.min(SIZES.navMax, raw));
  },
  (e) => {
    const step = e.shiftKey ? 48 : 16;
    if (e.key === "Enter" || e.key === " ") panes.folded = !panes.folded;
    else if (e.key === "ArrowLeft") {
      if (!panes.folded && panes.nav - step < SIZES.navMin) panes.folded = true;
      else if (!panes.folded) panes.nav -= step;
    } else if (e.key === "ArrowRight") {
      if (panes.folded) panes.folded = false;
      else panes.nav = Math.min(SIZES.navMax, panes.nav + step);
    } else if (e.key === "Home") panes.folded = true;
    else if (e.key === "End") {
      panes.folded = false;
      panes.nav = SIZES.navMax;
    } else return false;
    return true;
  },
  () => {
    panes.folded = false;
    panes.nav = SIZES.nav;
  },
);
navSplit.setAttribute("aria-valuemin", String(SIZES.rail));
navSplit.setAttribute("aria-valuemax", String(SIZES.navMax));
navSplit.title = "Drag to resize, double-click to reset. Ctrl B folds it.";

const listSplit = splitter(
  "Resize skills list",
  (dx, start) => {
    panes.list = clampList(start.list + dx);
  },
  (e) => {
    const step = e.shiftKey ? 48 : 16;
    if (e.key === "ArrowLeft") panes.list -= step;
    else if (e.key === "ArrowRight") panes.list += step;
    else if (e.key === "Home") panes.list = SIZES.listMin;
    else if (e.key === "End") panes.list = SIZES.listMax;
    else return false;
    return true;
  },
  () => {
    panes.list = SIZES.list;
  },
);
listSplit.setAttribute("aria-valuemin", String(SIZES.listMin));
listSplit.setAttribute("aria-valuemax", String(SIZES.listMax));
listSplit.title = "Drag to resize, double-click to reset";

browser.append(navSplit, listSplit);
new ResizeObserver(() => applyPanes()).observe(browser);

function toggleFold() {
  panes.folded = !panes.folded;
  applyPanes();
  saveSizes();
}

// A tooltip for the folded places: the first waits, the next ones show at once while the pointer
// stays in the pane, and none animates (they are seen many times a day).
const tip = h("div", { class: "tip", role: "tooltip" });
let tipWarm = false;
let tipTimer;
navPane.addEventListener("pointerover", (e) => {
  if (!panes.folded) return;
  const target = e.target.closest("[data-tip]");
  if (!target) return;
  clearTimeout(tipTimer);
  const show = () => {
    tipWarm = true;
    tip.textContent = target.dataset.tip;
    const r = target.getBoundingClientRect();
    tip.style.left = `${r.right + 8}px`;
    tip.style.top = `${r.top + r.height / 2}px`;
    document.body.append(tip);
  };
  if (tipWarm) show();
  else tipTimer = setTimeout(show, 400);
});
navPane.addEventListener("pointerout", (e) => {
  if (e.relatedTarget && navPane.contains(e.relatedTarget) && e.relatedTarget.closest("[data-tip]")) return;
  clearTimeout(tipTimer);
  tip.remove();
});
navPane.addEventListener("pointerleave", () => {
  clearTimeout(tipTimer);
  tipWarm = false;
  tip.remove();
});


// Search field (in the places pane, as the List sheet)
const searchInput = h("input", {
  type: "search",
  placeholder: "Search skills",
  "aria-label": "Search skills",
  autocomplete: "off",
  spellcheck: "false",
});
const searchField = h(
  "label",
  { class: lb.search },
  icon("search", 14),
  searchInput,
  h("kbd", { text: "/" }),
);
let searchTimer;
let searchSeq = 0;
searchInput.addEventListener("input", () => {
  clearTimeout(searchTimer);
  state.query = searchInput.value.trim();
  searchTimer = setTimeout(runSearch, 180);
});
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && searchInput.value) {
    e.stopPropagation();
    clearSearch();
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    focusList();
  }
});

async function runSearch() {
  const q = state.query;
  const seq = ++searchSeq;
  if (!q) {
    state.hits = null;
    renderList();
    return;
  }
  try {
    const hits = await rpc.call("searchSkills", {
      query: q,
      include_removed: true,
      include_archived: state.filter.kind === "archived",
      limit: 50,
    });
    if (seq !== searchSeq) return;
    // Hits found by both keywords and meaning score about twice those found by one; show the
    // strong band and fold the rest behind a button.
    const top = hits[0]?.score ?? 0;
    const strong = top >= 0.022 ? hits.filter((x) => x.score >= top * 0.75).length : 0;
    state.hits = hits.map((x) => x.id);
    state.weak = hits.length - strong;
    state.showWeak = false;
    listPane.scrollTop = 0;
  } catch {
    state.hits = [];
  }
  renderList();
  const first = visible()[0];
  if (first && !visible().some((s) => s.id === state.selected)) select(first.id);
}

function clearSearch() {
  searchInput.value = "";
  state.query = "";
  state.hits = null;
  state.weak = 0;
  renderList();
}

// ---------- places (left) ----------

function navItem({ label, iconEl, count, selected, onClick, muted }) {
  return h(
    "button",
    {
      type: "button",
      role: "option",
      class: [lb.navItem, "navRow", muted && "navItemMuted"],
      "aria-selected": selected ? "true" : "false",
      "aria-label": count !== undefined ? `${label}, ${count}` : label,
      "data-tip": count !== undefined ? `${label}  ${count}` : label,
      onClick,
    },
    h("span", { class: lb.navIcon }, iconEl),
    h("span", { class: [lb.navLabel, "nl"], text: label }),
    count !== undefined ? h("span", { class: [lb.count, "nc"], text: count.toLocaleString() }) : null,
  );
}

const same = (a, b) => a.kind === b.kind && a.id === b.id;

function renderNav() {
  const live = state.skills.filter((s) => !s.archived && !s.removed);
  const count = (f) => state.skills.filter((s) => inFilter(s, f)).length;
  const pick = (f) => () => {
    state.filter = f;
    renderList();
    renderNav();
    const first = visible()[0];
    if (first && !visible().some((s) => s.id === state.selected)) select(first.id);
  };
  const item = (f, label, iconEl, extra = {}) => {
    const n = count(f);
    return navItem({
      label,
      iconEl,
      count: n,
      selected: same(state.filter, f),
      onClick: pick(f),
      muted: n === 0,
      ...extra,
    });
  };
  const plugins = [...new Set(live.map((s) => s.namespace).filter(Boolean))].sort();
  const unsorted = count({ kind: "category", id: "unsorted" });
  const box = h(
    "div",
    { role: "listbox", "aria-label": "Places", class: lb.box, tabindex: "0" },
    h(
      "div",
      { class: lb.navGroup },
      item({ kind: "all" }, "All skills", icon("all")),
      unsorted ? item({ kind: "category", id: "unsorted" }, "Not sorted yet", icon("unsorted")) : null,
    ),
    h(
      "div",
      { class: lb.navGroup },
      h("div", { class: [lb.navHeading, "nh"], text: "Categories" }),
      CATEGORIES.map(([id, label]) => item({ kind: "category", id }, label, icon(id))),
    ),
    h(
      "div",
      { class: lb.navGroup },
      h("div", { class: [lb.navHeading, "nh"], text: "Agents" }),
      ["claude-code", "codex", "shared"].map((a) =>
        item({ kind: "agent", id: a }, AGENT_NAME[a], agentGlyph(a)),
      ),
    ),
    plugins.length
      ? h(
          "div",
          { class: lb.navGroup },
          h("div", { class: [lb.navHeading, "nh"], text: "Plugins" }),
          plugins.map((p) =>
            item({ kind: "plugin", id: p }, p, panes.folded ? h("span", { class: "initial", text: p[0].toUpperCase() }) : icon("plug")),
          ),
        )
      : null,
    h(
      "div",
      { class: lb.navGroup },
      item({ kind: "removed" }, "No longer installed", icon("gone")),
      item({ kind: "archived" }, "Archived", icon("archive")),
    ),
  );
  box.addEventListener("keydown", (e) => moveIn(box, e, `.${lb.navItem}`));
  const head = panes.folded
    ? h(
        "button",
        {
          type: "button",
          class: [lb.navItem, "navRow", "foldedSearch", "press"],
          "aria-label": "Search skills",
          "data-tip": "Search  /",
          onClick: () => {
            toggleFold();
            searchInput.focus();
          },
        },
        h("span", { class: lb.navIcon }, icon("search")),
      )
    : searchField;
  navPane.replaceChildren(head, box);
}

// ---------- the list (middle) ----------

function highlight(text, query) {
  if (!query) return [text];
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 1);
  if (!words.length) return [text];
  const lower = text.toLowerCase();
  const out = [];
  let i = 0;
  while (i < text.length) {
    let hit = null;
    for (const w of words) {
      const at = lower.indexOf(w, i);
      if (at !== -1 && (!hit || at < hit.at)) hit = { at, len: w.length };
    }
    if (!hit) {
      out.push(text.slice(i));
      break;
    }
    if (hit.at > i) out.push(text.slice(i, hit.at));
    out.push(h("mark", { text: text.slice(hit.at, hit.at + hit.len) }));
    i = hit.at + hit.len;
  }
  return out;
}

function row(s) {
  const selected = s.id === state.selected;
  const el = h(
    "button",
    {
      type: "button",
      role: "option",
      class: [lb.row, "skillRow", s.removed && "gone"],
      "aria-selected": selected ? "true" : "false",
      "data-id": s.id,
      tabindex: selected ? "0" : "-1",
      onClick: () => select(s.id),
      onContextmenu: (e) => {
        e.preventDefault();
        select(s.id);
        openMenu(rowMenu(s), { x: e.clientX, y: e.clientY });
      },
    },
    h(
      "span",
      { class: lb.rowTitle },
      s.removed ? h("span", { class: "ring", title: "No longer installed" }) : null,
      h(
        "span",
        { class: [lb.rowTitleText, "rowTitleText"] },
        s.namespace ? h("span", { class: "ns", text: `${s.namespace} / ` }) : null,
        ...highlight(s.name, state.query),
      ),
    ),
    h(
      "span",
      { class: "agents", title: s.agents.map((a) => AGENT_NAME[a]).join(", ") || "No agent" },
      s.agents.map((a) => agentGlyph(a, 13)),
    ),
    h("span", { class: lb.rowSnippet }, ...highlight(s.description || "No description", state.query)),
  );
  return el;
}

function renderList() {
  const list = visible();
  const heading = state.hits ? "Results" : filterLabel();
  const header = h(
    "div",
    { class: lb.listHeader },
    h(
      "div",
      { class: lb.listTitle },
      h("h2", { text: heading }),
      h("span", { class: lb.count, text: list.length.toLocaleString() }),
    ),
  );
  const box = h("div", {
    role: "listbox",
    "aria-label": heading,
    class: lb.box,
    tabindex: list.some((s) => s.id === state.selected) ? "-1" : "0",
  });
  if (!list.length) {
    box.append(emptyState());
  } else {
    for (const g of groups(list)) {
      const group = h("div", { class: lb.group, role: "group", "aria-label": g.label ?? heading });
      if (g.label)
        group.append(
          h(
            "div",
            { class: lb.groupHeading },
            g.icon === "plug" || g.icon === "folder" || ICON[g.icon] ? icon(g.icon, 13) : null,
            h("span", { text: g.label }),
            h("span", { class: lb.count, text: g.items.length.toLocaleString() }),
          ),
        );
      for (const s of g.items) group.append(row(s));
      box.append(group);
    }
  }
  box.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
      e.preventDefault();
      const rows = [...box.querySelectorAll(`.${lb.row}`)];
      const at = rows.findIndex((r) => r.dataset.id === state.selected);
      const next =
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? rows.length - 1
            : Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
      if (rows[next]) select(rows[next].dataset.id, { focus: true });
    } else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      const s = state.skills.find((x) => x.id === state.selected);
      const r = box.querySelector(`[data-id="${CSS.escape(state.selected ?? "")}"]`);
      if (s && r) {
        const b = r.getBoundingClientRect();
        openMenu(rowMenu(s), { x: b.left + 24, y: b.bottom - 4 });
      }
    } else if (e.key === "Delete") {
      const s = state.skills.find((x) => x.id === state.selected);
      if (s && !s.archived) archive(s);
    }
  });
  if (state.hits && state.weak > 0 && !state.showWeak)
    box.append(
      h(
        "button",
        {
          type: "button",
          class: controls.button,
          style: { margin: "10px 10px 0" },
          onClick: () => {
            state.showWeak = true;
            renderList();
          },
        },
        `${state.weak} weaker match${state.weak === 1 ? "" : "es"}`,
      ),
    );
  listPane.replaceChildren(header, box);
}

function emptyState() {
  if (state.hits)
    return h(
      "div",
      { class: lb.empty },
      h("p", { text: state.weak ? `No close match for “${state.query}”.` : `No skill matches “${state.query}”.`, style: { margin: "0 0 10px" } }),
      h("button", { type: "button", class: controls.button, onClick: clearSearch, text: "Clear search" }),
    );
  const f = state.filter;
  const text =
    f.kind === "removed"
      ? "Every skill Kepler knows is still installed somewhere."
      : f.kind === "archived"
        ? "Nothing archived."
        : f.kind === "category"
          ? "No skill in this category."
          : "No skills found in your agents' folders.";
  return h("p", { class: lb.empty, text });
}

function focusList() {
  const r = listPane.querySelector(`.${lb.row}[aria-selected="true"]`) ?? listPane.querySelector(`.${lb.row}`);
  if (r) {
    if (r.dataset.id !== state.selected) select(r.dataset.id, { focus: true });
    else r.focus();
  }
}

function moveIn(box, e, selector) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  e.preventDefault();
  const items = [...box.querySelectorAll(selector)];
  const at = items.indexOf(document.activeElement);
  const next = items[Math.max(0, Math.min(items.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))];
  next?.focus();
}

async function select(id, { focus = false } = {}) {
  if (state.selected !== id) {
    state.selected = id;
    state.tab = state.tab === "history" ? "file" : state.tab;
    state.version = null;
  }
  for (const r of listPane.querySelectorAll(`.${lb.row}`)) {
    const on = r.dataset.id === id;
    r.setAttribute("aria-selected", on ? "true" : "false");
    r.tabIndex = on ? 0 : -1;
    if (on && focus) {
      r.focus();
      r.scrollIntoView({ block: "nearest" });
    }
  }
  renderRead(); // the entry at once, the detail when it arrives
  await loadDetail();
  renderRead();
}

// ---------- the skill (right) ----------

// The pane is drawn once per skill; switching tabs or versions redraws only the panel, so the
// tab bar keeps its sliding thumb and the controls under the pointer stay the same elements.
let readFor = null;

function renderRead() {
  const s = state.skills.find((x) => x.id === state.selected);
  if (!s) {
    readFor = null;
    readPane.replaceChildren(h("p", { class: lb.empty, text: "Pick a skill to read it." }));
    return;
  }
  const d = state.detail && state.detail.id === s.id ? state.detail : null;
  const key = `${s.id}|${s.updatedAt}|${s.category}|${s.categorySource}|${s.archived}|${s.removed}|${d ? d.contentHash : "-"}|${d?.installs.length}`;
  if (readFor === key && readPane.querySelector(".tabBar")) {
    renderPanel(s, d);
    return;
  }
  readFor = key;
  const cat = s.category ?? "unsorted";

  const where = h(
    "button",
    {
      type: "button",
      class: ["whereButton", "press"],
      "aria-haspopup": "menu",
      "aria-expanded": "false",
      title: "Change category",
      onClick: (e) => openMenu(categoryMenu(s), { anchor: e.currentTarget }),
    },
    icon(cat === "unsorted" ? "unsorted" : cat, 14),
    s.category ? s.categoryLabel : "Not sorted yet",
    icon("chevron", 12),
  );

  const actions = h(
    "div",
    { class: lb.readActions },
    s.archived
      ? h("button", { type: "button", class: [lb.edit, "press"], onClick: () => restore(s) }, "Restore")
      : s.removed
        ? null
        : h(
            "button",
            {
              type: "button",
              class: [lb.edit, "press"],
              onClick: () => toast("Opens the skill's folder in Explorer, in the app."),
            },
            "Open folder",
          ),
    h(
      "button",
      {
        type: "button",
        class: [controls.icon, "press"],
        "aria-label": "More actions",
        title: "More actions",
        "aria-haspopup": "menu",
        onClick: (e) => openMenu(rowMenu(s), { anchor: e.currentTarget, align: "end" }),
      },
      icon("more", 16),
    ),
  );

  // One line of facts, each a mark plus a word or two: no label column.
  const meta = h("ul", { class: "meta", "aria-label": "About this skill" });
  if (s.agents.length)
    for (const a of s.agents) meta.append(h("li", { title: `Installed in ${AGENT_NAME[a]}` }, agentGlyph(a, 13), AGENT_NAME[a]));
  else
    meta.append(
      h("li", { title: d?.removedAt ? `No agent since ${dayTime(d.removedAt)}` : "No agent has it" }, h("span", { class: "ring" }), "No longer installed"),
    );
  if (s.namespace) meta.append(h("li", { title: `From the ${s.namespace} plugin` }, icon("plug", 13), s.namespace));
  if (s.categorySource)
    meta.append(
      h("li", { title: "Who chose the category" }, icon(s.categorySource === "user" ? "check" : "wand", 13), SORTED_BY[s.categorySource]),
    );
  meta.append(h("li", { title: `Changed ${dayTime(s.updatedAt)}` }, icon("clock", 13), `Changed ${ago(s.updatedAt)}`));

  readPane.replaceChildren(
    h("div", { class: ["readHead"] },
      h("div", { class: lb.readTop }, where, actions),
      h("h2", { class: lb.readTitle, text: s.name }),
      h("p", { class: "lede", text: s.description || "No description." }),
      meta,
    ),
    tabBar(s, d),
    h("div", { class: "panelBody", role: "tabpanel", id: "skill-panel" }),
  );
  renderPanel(s, d);
}

const TABS = [
  { id: "file", label: "Skill file" },
  { id: "installs", label: "Installed in" },
  { id: "history", label: "History" },
];

function tabBar(s, d) {
  const counts = { installs: d?.installs.length, history: d?.versions.length };
  const bar = h("div", { class: "tabBar" });
  const list = h("div", { class: "tabs", role: "tablist", "aria-label": "Skill views" });
  const thumb = h("span", { class: "thumb", "aria-hidden": "true" });
  list.append(thumb);
  const go = (id, viaKeyboard) => {
    state.tab = id;
    placeThumb(list, !viaKeyboard);
    renderPanel(s, state.detail?.id === s.id ? state.detail : null);
    if (viaKeyboard) list.querySelector(`#tab-${id}`)?.focus();
  };
  for (const t of TABS) {
    list.append(
      h(
        "button",
        {
          type: "button",
          role: "tab",
          id: `tab-${t.id}`,
          class: "tab",
          "aria-controls": "skill-panel",
          onClick: () => go(t.id, false),
        },
        t.label,
        counts[t.id] !== undefined ? h("span", { class: "tabCount", text: String(counts[t.id]) }) : null,
      ),
    );
  }
  list.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const i = TABS.findIndex((t) => t.id === state.tab);
    go(TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length].id, true);
  });
  bar.append(list);
  requestAnimationFrame(() => placeThumb(list, false));
  return bar;
}

/** The thumb glides on a click; from the keyboard it moves at once (never animate keyboard actions). */
function placeThumb(list, glide) {
  const thumb = list.querySelector(".thumb");
  for (const b of list.querySelectorAll(".tab")) {
    const on = b.id === `tab-${state.tab}`;
    b.setAttribute("aria-selected", on ? "true" : "false");
    b.tabIndex = on ? 0 : -1;
    if (on) {
      thumb.style.transition = glide ? "" : "none";
      thumb.style.width = `${b.offsetWidth}px`;
      thumb.style.transform = `translateX(${b.offsetLeft}px)`;
    }
  }
  const panel = readPane.querySelector("#skill-panel");
  panel?.setAttribute("aria-labelledby", `tab-${state.tab}`);
}

function renderPanel(s, d) {
  const panel = readPane.querySelector("#skill-panel");
  if (!panel) return;
  if (!d) panel.replaceChildren(h("p", { class: "hint", text: "Loading…" }));
  else if (state.tab === "file") panel.replaceChildren(skillFile(d));
  else if (state.tab === "installs") panel.replaceChildren(installs(d));
  else panel.replaceChildren(history(d));
}

function splitFront(body) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(body);
  if (!m) return { front: [], rest: body };
  const front = m[1]
    .split(/\r?\n/)
    .map((l) => /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(l))
    .filter(Boolean)
    .map(([, k, v]) => [k, v]);
  return { front, rest: body.slice(m[0].length) };
}

/** Markdown to DOM, as text only: headings, lists, code, paragraphs, inline code and bold. */
function markdown(text) {
  const out = h("div", { class: "md" });
  const lines = text.split(/\r?\n/);
  let para = [];
  let list = null;
  const inline = (s) => {
    const parts = [];
    const re = /(`[^`]+`|\*\*[^*]+\*\*)/g;
    let last = 0;
    for (const m of s.matchAll(re)) {
      if (m.index > last) parts.push(s.slice(last, m.index));
      const t = m[0];
      parts.push(t.startsWith("`") ? h("code", { text: t.slice(1, -1) }) : h("strong", { text: t.slice(2, -2) }));
      last = m.index + t.length;
    }
    if (last < s.length) parts.push(s.slice(last));
    return parts;
  };
  const flush = () => {
    if (para.length) out.append(h("p", {}, ...inline(para.join(" "))));
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("```")) {
      flush();
      list = null;
      const code = [];
      for (i++; i < lines.length && !lines[i].startsWith("```"); i++) code.push(lines[i]);
      out.append(h("pre", {}, h("code", { text: code.join("\n") })));
      continue;
    }
    const head = /^(#{1,6})\s+(.*)$/.exec(line);
    const ul = /^\s*[-*]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+\.\s+(.*)$/.exec(line);
    if (head) {
      flush();
      list = null;
      out.append(h(head[1].length <= 1 ? "h3" : "h4", {}, ...inline(head[2])));
    } else if (ul || ol) {
      flush();
      const tag = ul ? "ul" : "ol";
      if (!list || list.tagName.toLowerCase() !== tag) {
        list = h(tag);
        out.append(list);
      }
      list.append(h("li", {}, ...inline((ul ?? ol)[1])));
    } else if (!line.trim()) {
      flush();
      list = null;
    } else {
      list = null;
      para.push(line.trim());
    }
  }
  flush();
  return out;
}

function skillFile(d) {
  const { front: all, rest } = splitFront(d.body);
  // Name and description are already at the top of the pane, and the file usually opens with
  // them again as a heading and a first paragraph: those are left out of the reading view.
  const front = all.filter(([k]) => k !== "name" && k !== "description");
  let text = rest.replace(/^\s*#\s+(.+)\r?\n/, (m, t) => (t.trim() === d.name ? "" : m));
  const desc = (d.description ?? "").trim();
  if (desc) text = text.replace(/^\s*(.+)\r?\n/, (m, p) => (p.trim() === desc ? "" : m));
  const install = d.installs.find((i) => i.sameText) ?? d.installs[0];
  const wrap = h("div", { class: "file" });
  wrap.append(
    h(
      "div",
      { class: "fileHead" },
      h("span", { class: "fileName", text: "SKILL.md" }),
      install ? h("span", { class: "filePath", title: install.path, text: install.path }) : null,
      install
        ? h(
            "button",
            {
              type: "button",
              class: [controls.icon, "press"],
              "aria-label": "Copy path",
              title: "Copy path",
              onClick: async () => {
                try {
                  await navigator.clipboard.writeText(install.path);
                  toast("Path copied");
                } catch {
                  toast("Couldn't copy here.");
                }
              },
            },
            icon("copy", 14),
          )
        : null,
    ),
  );
  if (front.length)
    wrap.append(
      h(
        "dl",
        { class: "front", "aria-label": "Front matter" },
        front.flatMap(([k, v]) => [h("dt", { text: k }), h("dd", { text: v })]),
      ),
    );
  wrap.append(markdown(text));
  return wrap;
}

function scopeText(i) {
  if (i.scope === "plugin") return `Plugin ${i.pluginId?.split("@")[0] ?? ""}`.trim();
  if (i.scope === "project") return i.project ? `Project ${i.project.name}` : "Project";
  return "Your skills";
}

function installs(d) {
  if (!d.installs.length)
    return h("p", { class: "hint", text: `No agent has this skill since ${dayTime(d.removedAt)}. Kepler keeps its text and history.` });
  const list = h("ul", { class: "installs" });
  for (const i of d.installs) {
    const gone = i.missingState === "missing";
    const state =
      gone
        ? h("span", { class: "state" }, h("span", { class: "ring" }), `Gone since ${day(i.lastSeenAt)}`)
        : i.missingState === "candidate"
          ? h("span", { class: "state" }, h("span", { class: "ring" }), "Not found at last scan")
          : i.sameText
            ? h("span", { class: "state", title: "This copy holds the skill's current text" }, h("span", { class: "dot" }), "Current text")
            : h(
                "span",
                { class: "state", title: "This copy's text differs from the one Kepler shows" },
                h("span", { class: "ring" }),
                "Differs",
              );
    list.append(
      h(
        "li",
        { class: "install" },
        h("span", { style: { color: "var(--text-secondary)", display: "grid" } }, agentGlyph(i.agent, 14)),
        h("span", {}, h("span", { class: "installName", text: AGENT_NAME[i.agent] ?? i.agent }), h("span", { class: "installScope", text: scopeText(i) })),
        state,
        h("span", { class: "path", text: i.realPath && i.realPath !== i.path ? `${i.path}  →  ${i.realPath}` : i.path }),
      ),
    );
  }
  return list;
}

/** A line diff (LCS) between two texts. */
function lineDiff(a, b) {
  const x = a.split(/\r?\n/);
  const y = b.split(/\r?\n/);
  const n = x.length;
  const m = y.length;
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      out.push([" ", x[i]]);
      i++;
      j++;
    } else if (L[i + 1][j] >= L[i][j + 1]) out.push(["−", x[i++]]);
    else out.push(["+", y[j++]]);
  }
  while (i < n) out.push(["−", x[i++]]);
  while (j < m) out.push(["+", y[j++]]);
  return out;
}

function history(d) {
  const versions = [...d.versions].sort((a, b) => b.version - a.version);
  if (versions.length < 2)
    return h("p", { class: "hint", text: `One version, first seen ${dayTime(d.firstSeenAt)}.` });
  const current = versions.find((v) => v.current) ?? versions[0];
  const older = versions.filter((v) => v !== current);
  const picked = versions.find((v) => v.version === state.version) ?? older[0];
  const pick = h("div", { class: "versions", role: "group", "aria-label": "Versions" });
  for (const v of versions) {
    pick.append(
      h(
        "button",
        {
          type: "button",
          class: "version",
          "aria-pressed": v === picked ? "true" : "false",
          onClick: () => {
            state.version = v.version;
            renderRead();
          },
        },
        `Version ${v.version}`,
        h("span", { class: lb.figure, text: v.current ? "now" : day(v.seenAt) }),
      ),
    );
  }
  const wrap = h("div", {}, pick);
  if (picked === current) {
    wrap.append(h("p", { class: "hint", text: `The text agents have now, since ${dayTime(current.seenAt)}.` }), markdown(splitFront(d.body).rest));
    return wrap;
  }
  wrap.append(
    h(
      "p",
      { class: "hint" },
      `Version ${picked.version} (${dayTime(picked.seenAt)}) against now`,
      picked.name !== d.name ? `, when it was called ${picked.name}` : "",
    ),
  );
  const diff = h("div", { class: "diff", "aria-label": "Changes" });
  for (const [sign, text] of lineDiff(picked.body ?? "", current.body ?? d.body)) {
    diff.append(h("div", { "data-sign": sign, text: text || " " }));
  }
  wrap.append(diff);
  return wrap;
}

// ---------- menus ----------

let openMenuEl = null;
let menuReturn = null;

function closeMenu() {
  if (!openMenuEl) return;
  openMenuEl.remove();
  openMenuEl = null;
  for (const b of document.querySelectorAll('[aria-expanded="true"]')) b.setAttribute("aria-expanded", "false");
  menuReturn?.focus?.();
  menuReturn = null;
}

function openMenu(items, { anchor, x, y, align } = {}) {
  closeMenu();
  menuReturn = anchor ?? document.activeElement;
  const menu = h("div", { class: "menu", role: "menu" });
  for (const it of items) {
    if (it === "sep") {
      menu.append(h("div", { class: "menuSep", role: "separator" }));
      continue;
    }
    menu.append(
      h(
        "button",
        {
          type: "button",
          role: it.checked !== undefined ? "menuitemradio" : "menuitem",
          class: "menuItem",
          "aria-checked": it.checked !== undefined ? String(it.checked) : undefined,
          "aria-disabled": it.disabled ? "true" : undefined,
          "data-danger": it.danger ? "" : undefined,
          tabindex: "-1",
          onClick: () => {
            if (it.disabled) return;
            closeMenu();
            it.run();
          },
        },
        h("span", { class: "menuIcon" }, it.icon ? (typeof it.icon === "string" ? icon(it.icon, 14) : it.icon) : null),
        it.label,
        it.checked !== undefined ? h("span", { class: "check" }, icon("check", 14)) : null,
      ),
    );
  }
  menu.addEventListener("keydown", (e) => {
    const all = [...menu.querySelectorAll(".menuItem")];
    const at = all.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      all[(at + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length].focus();
    } else if (e.key === "Home") all[0].focus();
    else if (e.key === "End") all[all.length - 1].focus();
    else if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
    }
  });
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  let left;
  let top;
  if (anchor) {
    anchor.setAttribute("aria-expanded", "true");
    const a = anchor.getBoundingClientRect();
    left = align === "end" ? a.right - r.width : a.left;
    top = a.bottom + 4;
  } else {
    left = x;
    top = y;
  }
  left = Math.max(8, Math.min(left, innerWidth - r.width - 8));
  top = Math.max(8, Math.min(top, innerHeight - r.height - 8));
  Object.assign(menu.style, { left: `${left}px`, top: `${top}px`, transformOrigin: anchor ? "top" : "top left" });
  openMenuEl = menu;
  (menu.querySelector('[aria-checked="true"]') ?? menu.querySelector(".menuItem"))?.focus();
}

document.addEventListener("pointerdown", (e) => {
  if (openMenuEl && !openMenuEl.contains(e.target)) {
    menuReturn = null;
    closeMenu();
  }
});

function categoryMenu(s) {
  return [
    ...CATEGORIES.map(([id, label]) => ({
      label,
      icon: id,
      checked: s.category === id,
      run: () => setCategory(s, id),
    })),
    "sep",
    {
      label: "Let Kepler sort it",
      icon: "wand",
      disabled: s.categorySource !== "user",
      run: () => setCategory(s, null),
    },
  ];
}

function rowMenu(s) {
  const items = [
    { label: "Change category…", icon: s.category ?? "unsorted", run: () => setTimeout(() => {
      const where = readPane.querySelector(".whereButton");
      if (where) openMenu(categoryMenu(s), { anchor: where });
    }) },
  ];
  if (!s.removed) items.push({ label: "Open folder", icon: "folder", run: () => toast("Opens the skill's folder in Explorer, in the app.") });
  items.push({
    label: "Copy name",
    icon: "copy",
    run: async () => {
      try {
        await navigator.clipboard.writeText(s.ref);
        toast(`Copied ${s.ref}`);
      } catch {
        toast("Couldn't copy here.");
      }
    },
  });
  items.push("sep");
  if (s.archived) items.push({ label: "Restore", icon: "restore", run: () => restore(s) });
  else items.push({ label: "Archive", icon: "archive", run: () => archive(s) });
  if (s.removed)
    items.push({ label: "Delete forever…", icon: "trash", danger: true, run: () => confirmDelete(s) });
  return items;
}

// ---------- actions (all real, through the back end) ----------

async function setCategory(s, id) {
  try {
    const entry = await rpc.call(
      "setSkillCategory",
      id ? { skill: s.id, category: id } : { skill: s.id, clear: true },
    );
    Object.assign(s, entry);
    toast(id ? `Moved to ${CATEGORY_LABEL[id]}` : "Kepler will sort it again");
    await refresh();
  } catch (e) {
    toast(String(e.message ?? e));
  }
}

async function archive(s) {
  try {
    await rpc.call("archiveSkill", { id: s.id });
    const next = neighbour(s.id);
    await refresh();
    if (state.filter.kind !== "archived" && next) select(next);
    toast(`Archived ${s.name}`, async () => {
      await rpc.call("restoreSkill", { id: s.id });
      await refresh();
      select(s.id);
    });
  } catch (e) {
    toast(String(e.message ?? e));
  }
}

async function restore(s) {
  try {
    await rpc.call("restoreSkill", { id: s.id });
    await refresh();
    toast(`Restored ${s.name}`);
  } catch (e) {
    toast(String(e.message ?? e));
  }
}

function neighbour(id) {
  const list = visible();
  const i = list.findIndex((s) => s.id === id);
  return (list[i + 1] ?? list[i - 1])?.id ?? null;
}

function confirmDelete(s) {
  const back = document.activeElement;
  const cancel = h("button", { type: "button", class: controls.secondary, text: "Cancel" });
  const del = h("button", { type: "button", class: controls.primary, text: "Delete forever" });
  const dlg = h(
    "div",
    { class: dialogCss.backdrop },
    h(
      "div",
      { class: dialogCss.dialog, role: "alertdialog", "aria-modal": "true", "aria-labelledby": "del-title", "aria-describedby": "del-body" },
      h("h2", { class: dialogCss.title, id: "del-title", text: `Delete ${s.name} forever?` }),
      h(
        "div",
        { class: dialogCss.body, id: "del-body" },
        h("p", { text: "Kepler forgets its text and every version. No agent has it, so nothing on disk changes. This can't be undone." }),
      ),
      h("div", { class: dialogCss.actions }, cancel, del),
    ),
  );
  dlg.style.position = "fixed";
  dlg.style.zIndex = "var(--layer-dialog)";
  const close = () => {
    dlg.remove();
    back?.focus?.();
  };
  cancel.addEventListener("click", close);
  del.addEventListener("click", async () => {
    try {
      const next = neighbour(s.id);
      await rpc.call("deleteSkillForever", { id: s.id });
      dlg.remove();
      await refresh();
      if (next) select(next);
      else renderRead();
      toast(`Deleted ${s.name}`);
    } catch (e) {
      dlg.remove();
      toast(String(e.message ?? e));
    }
  });
  dlg.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
    if (e.key === "Tab") {
      e.preventDefault();
      (document.activeElement === cancel ? del : cancel).focus();
    }
  });
  document.body.append(dlg);
  cancel.focus();
}

async function resync() {
  if (state.syncing) return;
  state.syncing = true;
  resyncButton.classList.add("spin");
  resyncButton.setAttribute("aria-busy", "true");
  try {
    const r = await rpc.call("resyncSkills", {});
    state.syncedAt = new Date().toISOString();
    await refresh();
    const changed = (r.created ?? 0) + (r.textChanged ?? 0) + (r.removed ?? 0) + (r.renamed ?? 0);
    toast(changed ? `${changed} change${changed === 1 ? "" : "s"} found` : "Up to date");
  } catch (e) {
    toast(String(e.message ?? e));
  } finally {
    state.syncing = false;
    resyncButton.classList.remove("spin");
    resyncButton.removeAttribute("aria-busy");
    renderSynced();
  }
}

function renderSynced() {
  syncedText.textContent = state.syncedAt ? `Scanned ${ago(state.syncedAt)}` : "";
}
setInterval(renderSynced, 30_000);

// ---------- toast ----------

let toastTimer;
function toast(text, undo) {
  clearTimeout(toastTimer);
  const t = h(
    "div",
    { role: "status", "aria-label": undo ? "Undo" : "Notice", class: toastCss.region },
    h(
      "div",
      { class: toastCss.toast },
      h("span", { class: toastCss.text, text }),
      undo
        ? h("button", {
            type: "button",
            class: toastCss.undo,
            text: "Undo",
            onClick: () => {
              toastSlot.replaceChildren();
              void undo();
            },
          })
        : null,
    ),
  );
  toastSlot.replaceChildren(t);
  toastTimer = setTimeout(() => toastSlot.replaceChildren(), undo ? 6000 : 2600);
}

// ---------- keyboard ----------

document.addEventListener("keydown", (e) => {
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
  if (e.key === "/" && !typing) {
    e.preventDefault();
    searchInput.focus();
    searchInput.select();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
    e.preventDefault();
    toggleFold();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    searchInput.focus();
  } else if (e.key === "Escape" && !openMenuEl && state.query && !typing) {
    clearSearch();
  }
});

// ---------- live updates ----------

async function refresh() {
  await loadAll();
  if (state.query) await runSearch();
  if (state.selected && !state.skills.some((s) => s.id === state.selected)) state.selected = null;
  renderNav();
  renderList();
  await loadDetail();
  renderRead();
}

let liveTimer;
rpc.onChanges((changes) => {
  if (!changes.some((c) => String(c.tbl).startsWith("skill"))) return;
  clearTimeout(liveTimer);
  liveTimer = setTimeout(refresh, 250);
});

// ---------- start ----------

await connectBridge(import.meta.env.VITE_KEPLER_BRIDGE ?? "http://127.0.0.1:5198", rpc);
await loadAll();
state.syncedAt = new Date().toISOString();
renderSynced();
renderNav();
renderList();
const first = visible()[0];
if (first) await select(first.id);
