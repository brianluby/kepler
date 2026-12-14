import type { ProjectRamp, ProjectSummary } from "@kepler/backend/protocol";
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import controls from "../components/controls.module.css";
import { ClearIcon, PlusIcon, SearchIcon } from "../components/icons";
import { useCreateProject, useRestoreProject } from "../data/mutations";
import { useMemories, useProjects, useRefreshProjects, useSessions } from "../data/queries";
import { projectStarIndex } from "../space/galaxy/stellar";
import { useAppState } from "../state/app-state";
import { RAMP_NAMES } from "../theme/tokens";
import { ABOUT_ME } from "./BulkBar";
import { DocumentsPage } from "./docs/DocumentsPage";
import { parseDocTarget } from "./docs/tree-model";
import { PlanetSwatch } from "./PlanetSwatch";
import { ProjectPage } from "./ProjectPage";
import styles from "./ProjectsSheet.module.css";
import { dailyAdded, STRIP_DAYS } from "./projects/activity";
import { PersonalRow, ProjectHeader, ProjectRow } from "./projects/ProjectRow";
import { ProjectSystem } from "./projects/ProjectSystem";
import {
  firstUnusedRamp,
  memoriesLabel,
  type ProjectStats,
  sortForTiles,
  statsByProject,
} from "./projects-model";
import { RampPicker } from "./RampPicker";
import { SheetFrame } from "./SheetFrame";

const NO_STATS: ProjectStats = { memories: 0, sessions: 0, lastActivity: null };
const NO_DAYS: readonly number[] = new Array<number>(STRIP_DAYS).fill(0);

type View = "active" | "archived";
type Sort = "recent" | "name" | "memories";

const VIEWS: readonly { id: View; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "archived", label: "Archived" },
];

/** Recent: the newest activity first, projects nobody has touched last; ties by name. */
function sortProjects<T extends { name: string; memoryCount: number; id: string }>(
  projects: T[],
  sort: Sort,
  stats: ReadonlyMap<string | null, ProjectStats>,
): T[] {
  if (sort === "memories") return sortForTiles(projects);
  if (sort === "name") return [...projects].sort((a, b) => a.name.localeCompare(b.name));
  const last = (p: T) => stats.get(p.id)?.lastActivity ?? "";
  return [...projects].sort(
    (a, b) => last(b).localeCompare(last(a)) || a.name.localeCompare(b.name),
  );
}

// Palette targets open the full page directly. In the index, rows expand in place.
export function ProjectsSheet() {
  const [{ sheetTarget, sheetSeq }] = useAppState();
  const asked = sheetTarget ? parseDocTarget(sheetTarget) : null;
  const [pageId, setPageId] = useState<string | null>(asked?.projectId ?? sheetTarget ?? null);
  /** The project's Documents view is showing, at this document (null: none picked). */
  const [docs, setDocs] = useState<{ path: string | null } | null>(
    asked ? { path: asked.path } : null,
  );
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState<View>("active");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const ids = useId();

  // The palette may name a project while the sheet is already open, the same one again included
  // (`sheetSeq`: after Back, opening the same document goes there).
  // biome-ignore lint/correctness/useExhaustiveDependencies: sheetSeq is the trigger
  useEffect(() => {
    if (!sheetTarget) return;
    const doc = parseDocTarget(sheetTarget);
    setPageId(doc?.projectId ?? sheetTarget);
    setDocs(doc ? { path: doc.path } : null);
  }, [sheetTarget, sheetSeq]);

  const projects = useProjects(true);
  const memories = useMemories();
  const sessions = useSessions();
  const stats = useMemo(
    () => statsByProject(memories.data ?? [], sessions.data ?? []),
    [memories.data, sessions.data],
  );
  const series = useMemo(() => dailyAdded(memories.data ?? []), [memories.data]);

  if (pageId !== null && docs) {
    return (
      <SheetFrame title="Projects" wide>
        <DocumentsPage projectId={pageId} initialPath={docs.path} onBack={() => setDocs(null)} />
      </SheetFrame>
    );
  }
  if (pageId !== null) {
    // A project's page is a dashboard (chart, tables, tabs): it takes the wide stage, like Documents.
    return (
      <SheetFrame title="Projects" wide>
        <ProjectPage
          id={pageId}
          onBack={() => setPageId(null)}
          onOpenDocs={(path) => setDocs({ path })}
        />
      </SheetFrame>
    );
  }

  const all = projects.data ?? [];
  const needle = query.trim().toLowerCase();
  const matches = (p: ProjectSummary) =>
    needle === "" ||
    p.name.toLowerCase().includes(needle) ||
    p.description.toLowerCase().includes(needle);
  const active = all.filter((p) => !p.archived);
  // The host lists active projects in Space order (created_at, rowid), before any UI sort.
  const starIndices = new Map(active.map((p, i) => [p.id, projectStarIndex(i)]));
  const shown = sortProjects(active.filter(matches), sort, stats);
  const archived = sortProjects(
    all.filter((p) => p.archived && matches(p)),
    sort,
    stats,
  );
  // About me counts the sessions that belong to no project too, as its page lists them.
  const about = {
    ...(stats.get(null) ?? NO_STATS),
    sessions: (sessions.data ?? []).filter((s) => s.projectId === null).length,
  };
  // It is not a project, so a filter that is not part of its name hides it.
  const showSun = "about me".includes(needle);

  const loadError = projects.error ?? memories.error ?? sessions.error;
  const tabId = (v: View) => `${ids}-tab-${v}`;
  const panelId = `${ids}-panel`;

  return (
    <SheetFrame
      title="Projects"
      actions={
        !(creating && view === "active") && (
          <button
            type="button"
            className={controls.primary}
            onClick={() => {
              setView("active");
              setCreating(true);
            }}
          >
            <PlusIcon />
            New project
          </button>
        )
      }
    >
      <div className={styles.toolbar}>
        <Views view={view} onView={setView} tabId={tabId} panelId={panelId} />
        <label className={styles.search} data-empty={query === "" ? "" : undefined}>
          <SearchIcon />
          <input
            type="search"
            placeholder="Filter projects"
            aria-label="Filter projects"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              // Esc empties the filter first; with it empty, Esc is the window's again.
              if (event.key === "Escape" && query !== "") {
                event.stopPropagation();
                setQuery("");
              }
            }}
          />
          {query !== "" && (
            <button
              type="button"
              className={styles.clear}
              aria-label="Clear filter"
              onClick={() => setQuery("")}
            >
              <ClearIcon />
            </button>
          )}
        </label>

        <label className={styles.sort}>
          <span>Sort by</span>
          <select
            className={controls.select}
            value={sort}
            onChange={(event) => setSort(event.target.value as Sort)}
          >
            <option value="recent">Last active</option>
            <option value="name">Name</option>
            <option value="memories">Most memories</option>
          </select>
        </label>
      </div>

      <div className={styles.body} role="tabpanel" id={panelId} aria-labelledby={tabId(view)}>
        {loadError ? (
          <p className={styles.empty} role="alert">
            {`Couldn't reach Kepler's back end. ${loadError.message}`}
          </p>
        ) : projects.isPending || memories.isPending || sessions.isPending ? (
          <p role="status" className={styles.empty}>
            Loading projects…
          </p>
        ) : view === "archived" ? (
          <Archived projects={archived} filtered={needle !== ""} />
        ) : (
          <>
            {creating && (
              <NewProject
                projects={all}
                onCancel={() => setCreating(false)}
                onCreated={(id) => {
                  setCreating(false);
                  setPageId(id);
                }}
              />
            )}

            {shown.length > 0 && (
              <section className={styles.group} aria-labelledby={`${ids}-projects`}>
                <ProjectHeader id={`${ids}-projects`} count={shown.length} />
                <ul className={styles.list} aria-label="Projects">
                  {shown.map((p) => (
                    <ProjectRow
                      key={p.id}
                      project={p}
                      starIndex={starIndices.get(p.id) ?? 0}
                      stats={stats.get(p.id) ?? NO_STATS}
                      series={series.get(p.id) ?? NO_DAYS}
                      rows={memories.data ?? []}
                      onOpen={() => setPageId(p.id)}
                    />
                  ))}
                </ul>
              </section>
            )}
            {!creating && shown.length === 0 && (!needle || !showSun) && (
              <p className={styles.empty}>
                {needle
                  ? "No project matches"
                  : "No projects yet. Choose New project to start one."}
              </p>
            )}
            {showSun && (
              <section aria-label="You">
                <PersonalRow stats={about} onOpen={() => setPageId(ABOUT_ME)} />
              </section>
            )}
          </>
        )}
      </div>
    </SheetFrame>
  );
}

// ---- Active | Archived ----

/** The two views as one tab strip: one Tab stop, the arrows move and choose, no animation. */
function Views({
  view,
  onView,
  tabId,
  panelId,
}: {
  view: View;
  onView(view: View): void;
  tabId(view: View): string;
  panelId: string;
}) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (event: KeyboardEvent<HTMLButtonElement>, at: number) => {
    const to = {
      ArrowRight: at + 1,
      ArrowDown: at + 1,
      ArrowLeft: at - 1,
      ArrowUp: at - 1,
      Home: 0,
      End: VIEWS.length - 1,
    }[event.key];
    if (to === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const next = (to + VIEWS.length) % VIEWS.length;
    const target = VIEWS[next];
    if (!target) return;
    onView(target.id);
    tabs.current[next]?.focus();
  };
  return (
    <div className={styles.views} role="tablist" aria-label="Projects shown">
      {VIEWS.map((v, i) => {
        const on = view === v.id;
        return (
          <button
            key={v.id}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={tabId(v.id)}
            aria-selected={on}
            aria-controls={panelId}
            tabIndex={on ? 0 : -1}
            className={styles.view}
            onClick={() => onView(v.id)}
            onKeyDown={(event) => onKey(event, i)}
          >
            {v.label}
          </button>
        );
      })}
    </div>
  );
}

// ---- New project ----

function NewProject({
  projects,
  onCancel,
  onCreated,
}: {
  projects: ProjectSummary[];
  onCancel(): void;
  onCreated(id: string): void;
}) {
  const create = useCreateProject();
  const refresh = useRefreshProjects();
  const nameId = useId();
  const descriptionId = useId();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  // Shown as the default; only sent if the person picks one, so Kepler's own choice stands otherwise.
  const [picked, setPicked] = useState<ProjectRamp | null>(null);
  // Once all colours are taken, match the host's cycle, which counts archived projects too.
  const ramp =
    picked ??
    firstUnusedRamp(projects) ??
    RAMP_NAMES[projects.length % RAMP_NAMES.length] ??
    "slate-blue";
  const starIndex = projectStarIndex(projects.filter((p) => !p.archived).length);

  const submit = () => {
    if (name.trim() === "" || create.isPending) return;
    create.mutate(
      {
        name: name.trim(),
        ...(description.trim() !== "" ? { description: description.trim() } : {}),
        ...(picked ? { color: picked } : {}),
      },
      {
        onSuccess: (project) => {
          refresh();
          onCreated(project.id);
        },
      },
    );
  };

  return (
    <form
      className={styles.form}
      aria-label="New project"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onKeyDown={(event) => {
        // Esc closes the form first; with no form, Esc is the window's again.
        if (event.key === "Escape") {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <div className={styles.preview}>
        <ProjectSystem index={starIndex} ramp={ramp} />
      </div>
      <div className={styles.formWords}>
        <div className={styles.nameGroup}>
          <label htmlFor={nameId}>Name</label>
          <input
            id={nameId}
            className={styles.nameField}
            placeholder="Project name"
            value={name}
            autoComplete="off"
            // biome-ignore lint/a11y/noAutofocus: the person just asked for this form
            autoFocus
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className={styles.descriptionGroup}>
          <label htmlFor={descriptionId}>
            Description <span aria-hidden="true">Optional</span>
          </label>
          <textarea
            id={descriptionId}
            className={styles.descriptionField}
            placeholder="What’s this project about?"
            rows={2}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <div className={styles.formFoot}>
          <div className={styles.colourGroup}>
            <span>Orbit colour</span>
            <RampPicker value={ramp} onChange={setPicked} label="Ramp" />
          </div>
          <div className={styles.formActions}>
            <button type="button" className={controls.button} onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className={controls.primary} disabled={name.trim() === ""}>
              Create project
            </button>
          </div>
        </div>
      </div>
      {create.isError && (
        <p className={controls.error} role="alert">
          {`Couldn't create it. ${create.error.message}`}
        </p>
      )}
    </form>
  );
}

// ---- Archived ----

function Archived({ projects, filtered }: { projects: ProjectSummary[]; filtered: boolean }) {
  const restore = useRestoreProject();
  const refresh = useRefreshProjects();
  return (
    <section className={styles.archived} aria-label="Archived projects">
      {projects.length === 0 ? (
        <p className={styles.empty}>{filtered ? "No project matches" : "No archived projects."}</p>
      ) : (
        <ul className={styles.archivedList}>
          {projects.map((p) => (
            <li key={p.id} className={styles.archivedRow}>
              <PlanetSwatch ramp={p.color} size={18} />
              <span className={styles.archivedName}>{p.name}</span>
              <span className={styles.help}>{memoriesLabel(p.memoryCount)}</span>
              <button
                type="button"
                className={controls.button}
                aria-label={`Restore ${p.name}`}
                disabled={restore.isPending}
                onClick={() => restore.mutate({ project: p.id }, { onSuccess: refresh })}
              >
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
      {restore.isError && (
        <p className={controls.error} role="alert">
          {`Couldn't restore it. ${restore.error.message}`}
        </p>
      )}
    </section>
  );
}
