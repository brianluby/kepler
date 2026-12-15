import type { HandoffInputs } from "@kepler/backend/protocol";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import controls from "../../components/controls.module.css";
import {
  AllSkillsIcon,
  ClearIcon,
  HandoffIcon,
  Icon,
  PlusIcon,
  PrivacyIcon,
  SearchIcon,
} from "../../components/icons";
import { PaneSplitter } from "../../components/ResizeHandle";
import { clampSize, useElementWidth, useStoredSize } from "../../components/sizes";
import { useProjects } from "../../data/queries";
import { projectStarIndex } from "../../space/galaxy/stellar";
import { useAppState } from "../../state/app-state";
import lb from "../MemoryBrowser.module.css";
import { ProjectSystem } from "../projects/ProjectSystem";
import { SheetFrame } from "../SheetFrame";
import { date, labels, message, relativeTime, useHandoffs } from "./api";
import b from "./Browser.module.css";
import { Editor } from "./Editor";
import s from "./Handoffs.module.css";
import { Author, Clip, PullLink, Ring, Status } from "./Marks";
import { Reader } from "./Reader";

type Filter = HandoffInputs["list"];
export function HandoffsSheet() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(clock);
  }, []);
  const [, dispatch] = useAppState();
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const width = useElementWidth(box) ?? 1000,
    wide = width >= 990,
    narrow = width < 730;
  const [stored, resize, reset] = useStoredSize("handoffs.list");
  const search = useRef<HTMLInputElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const nav = wide ? 188 : 0,
    max = width - nav - 410,
    listWidth = clampSize(stored ?? 342, 265, max);
  const [project, setProject] = useState(""),
    [status, setStatus] = useState(""),
    [sort, setSort] = useState<Filter["sort"]>("updated"),
    [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0),
    [picked, pick] = useState<string | null>(null),
    [creating, setCreating] = useState(false);
  const projects = useProjects().data ?? [];
  const scopes = [
    { id: "", name: "All projects" },
    { id: "general", name: "General" },
    ...projects.map((p, i) => ({ ...p, starIndex: projectStarIndex(i) })),
  ];
  const scope = project === "general" ? { general: true as const } : project ? { project } : {};
  const list = useHandoffs("list", {
    ...scope,
    status: (status || undefined) as Filter["status"],
    query: query.trim() || undefined,
    sort,
    limit: 30,
    offset,
  });
  const rows = list.data?.items ?? [];
  const counts = list.data?.counts ?? [];
  function count(scopeId: string, state: string) {
    return counts.reduce(
      (sum, c) =>
        sum +
        ((!scopeId || scopeId === (c.project_id ?? "general")) &&
        (state ? c.status === state : c.status !== "archived")
          ? c.count
          : 0),
      0,
    );
  }
  function chooseStatus(value: string) {
    setStatus(value);
    resetPage();
  }
  const id = picked ?? (narrow ? null : rows[0]?.id);
  const showRead = creating || !!id;
  function select(value: string | null) {
    pick(value);
    setCreating(false);
  }
  function resetPage() {
    select(null);
    setOffset(0);
  }
  function filter(value: string) {
    setProject(value);
    resetPage();
  }
  const newButton = (
    <button
      type="button"
      className={controls.primary}
      aria-label="New handoff"
      title="New handoff"
      onClick={() => setCreating(true)}
    >
      <PlusIcon />
      {width >= 330 && "New handoff"}
    </button>
  );
  return (
    <SheetFrame
      title="Handoffs"
      wide
      actions={
        <>
          <button
            type="button"
            className={width < 430 ? controls.icon : controls.button}
            title="Permissions"
            aria-label="Permissions"
            onClick={() =>
              dispatch({ type: "openSheet", sheet: "settings", target: "handoff-access" })
            }
          >
            <PrivacyIcon />
            {width >= 430 && "Permissions"}
          </button>
          {!creating && newButton}
        </>
      }
    >
      <div
        ref={setBox}
        className={`${lb.browser} ${s.layout}`}
        style={
          {
            "--nav-w": `${nav}px`,
            "--list-w": `${listWidth}px`,
            gridTemplateColumns: narrow
              ? "minmax(0,1fr)"
              : `${(wide ? `${nav}px ` : "") + listWidth}px minmax(0,1fr)`,
          } as CSSProperties
        }
      >
        {wide && (
          <aside className={`${lb.nav} ${b.sidebar}`}>
            <nav aria-label="Filter by status">
              <div className={b.navTitle}>Status</div>
              {["", "open", "in_progress", "draft", "completed", "archived"].map((k) => (
                <button
                  type="button"
                  aria-pressed={status === k}
                  className={`${lb.navItem} ${status === k ? b.selected : ""}`}
                  key={k}
                  onClick={() => chooseStatus(k)}
                >
                  {k ? (
                    <Status value={k as keyof typeof labels} />
                  ) : (
                    <span className={b.status}>
                      <HandoffIcon />
                      All current
                    </span>
                  )}
                  <span className={lb.count} aria-hidden="true">
                    {count(project, k) || null}
                  </span>
                </button>
              ))}
            </nav>
            <nav aria-label="Filter by project">
              <div className={b.navTitle}>Projects</div>
              {scopes.map((p) => (
                <button
                  type="button"
                  aria-pressed={project === p.id}
                  key={p.id}
                  onClick={() => filter(p.id)}
                  className={`${lb.navItem} ${project === p.id ? b.selected : ""}`}
                >
                  <span className={lb.navIcon}>
                    {"starIndex" in p ? (
                      <ProjectSystem
                        index={p.starIndex}
                        projectId={p.id}
                        ramp={p.color}
                        memories={p.memoryCount}
                      />
                    ) : p.id === "general" ? (
                      <ProjectSystem index={3} />
                    ) : (
                      <AllSkillsIcon size={16} />
                    )}
                  </span>
                  <span className={lb.navLabel}>{p.name}</span>
                  <span className={lb.count} aria-hidden="true">
                    {count(p.id, status) || null}
                  </span>
                </button>
              ))}
            </nav>
          </aside>
        )}
        {(!narrow || !showRead) && (
          <div className={s.middle} ref={pane}>
            <div className={`${lb.search} ${s.search}`}>
              <SearchIcon />
              <input
                ref={search}
                aria-label="Search handoffs"
                placeholder="Search handoffs"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  resetPage();
                }}
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  title="Clear search"
                  className={controls.icon}
                  onClick={() => {
                    search.current?.focus();
                    setQuery("");
                    resetPage();
                  }}
                >
                  <ClearIcon />
                </button>
              )}
            </div>
            <div className={`${s.filters} ${b.filters}`}>
              {wide && (
                <strong>
                  {query ? "Results" : status ? labels[status as keyof typeof labels] : "Handoffs"}
                  <span>{list.data?.total}</span>
                </strong>
              )}
              {!wide && (
                <select
                  aria-label="Project filter"
                  value={project}
                  onChange={(e) => filter(e.target.value)}
                >
                  {scopes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
              {!wide && (
                <select
                  aria-label="Status filter"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    resetPage();
                  }}
                >
                  <option value="">All current</option>
                  {Object.entries(labels).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              )}
              <label className={b.sort}>
                <Icon size={15}>
                  <path d="M3 6h17M3 12h12M3 18h7" />
                </Icon>
                <select
                  aria-label="Sort handoffs"
                  value={sort}
                  onChange={(e) => {
                    setSort(e.target.value as Filter["sort"]);
                    resetPage();
                  }}
                >
                  <option value="updated">Updated</option>
                  <option value="created">Newest</option>
                  <option value="title">Title</option>
                </select>
              </label>
            </div>
            <div className={b.list}>
              {list.isPending ? (
                <div className={s.empty}>Loading handoffs…</div>
              ) : list.error ? (
                <div role="alert" className={s.error}>
                  {message(list.error)}
                  <button type="button" className={controls.button} onClick={() => list.refetch()}>
                    Retry
                  </button>
                </div>
              ) : !rows.length ? (
                <div className={s.empty}>
                  <HandoffIcon />
                  <strong>
                    {status || query || project ? "No matching handoffs" : "No handoffs yet"}
                  </strong>
                  {status || query || project ? (
                    <button
                      type="button"
                      className={controls.secondary}
                      onClick={() => {
                        setStatus("");
                        setQuery("");
                        filter("");
                      }}
                    >
                      Clear filters
                    </button>
                  ) : (
                    <>Save an objective and the work that remains.</>
                  )}
                </div>
              ) : (
                rows.map((r) => {
                  const name =
                    projects.find((p) => p.id === r.project_id)?.name ??
                    (r.project_id ? "Archived project" : "General");
                  const timestamp = sort === "created" ? r.created_at : r.updated_at;
                  const dates = `Created ${date(r.created_at)}\nUpdated ${date(r.updated_at)}`;
                  return (
                    <div key={r.id} className={b.entry} data-active={!creating && r.id === id}>
                      <button
                        type="button"
                        className={b.choose}
                        aria-current={!creating && r.id === id}
                        aria-label={[
                          r.title,
                          labels[r.status],
                          name,
                          r.origin?.agent || "Unknown agent",
                        ].join(", ")}
                        aria-description={dates}
                        title={`${labels[r.status]} — ${r.title}\n${dates}`}
                        onClick={() => select(r.id)}
                      >
                        <Status value={r.status} compact />
                        <strong>{r.title}</strong>
                        <time className={b.when} dateTime={timestamp} title={dates}>
                          {relativeTime(timestamp, now, "compact")}
                        </time>
                      </button>
                      <div className={b.rowInfo}>
                        <Author name={r.origin?.agent} />
                        {!project && (
                          <span className={b.projectName} title={name}>
                            {name}
                          </span>
                        )}
                        <span className={b.indicators}>
                          {r.pulls?.[0] && <PullLink pull={r.pulls[0]} />}
                          {r.total > 0 && (
                            <span title={`${r.done} of ${r.total} tasks complete`}>
                              <Ring done={r.done} total={r.total} />
                              {r.done}/{r.total}
                            </span>
                          )}
                          {r.attachment_count > 0 && (
                            <span title={`${r.attachment_count} attached`}>
                              <Clip />
                              {r.attachment_count}
                            </span>
                          )}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            {(offset > 0 || list.data?.next_offset != null) && (
              <div className={s.between}>
                <button
                  className={controls.button}
                  type="button"
                  disabled={!offset}
                  onClick={() => {
                    setOffset(offset - 30);
                    select(null);
                  }}
                >
                  Previous
                </button>
                {offset + 1}–{offset + rows.length} of {list.data?.total}
                <button
                  className={controls.button}
                  type="button"
                  disabled={list.data?.next_offset == null}
                  onClick={() => {
                    setOffset(offset + 30);
                    select(null);
                  }}
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}
        {!narrow && (
          <PaneSplitter
            pane={pane}
            width={listWidth}
            min={265}
            max={max}
            onChange={resize}
            onReset={reset}
            label="Resize the handoff list"
            className={lb.listSplitter}
          />
        )}
        {(!narrow || showRead) && (
          <div
            data-handoff-reader=""
            className={[lb.read, s.read, narrow ? s.narrow : ""].join(" ")}
            key={creating ? "new" : id}
          >
            {narrow && (
              <button type="button" className={controls.button} onClick={() => select(null)}>
                ← Handoffs
              </button>
            )}
            {creating ? (
              <Editor project={project} saved={select} cancel={() => setCreating(false)} />
            ) : id ? (
              <Reader key={id} id={id} select={select} now={now} />
            ) : (
              <div className={s.empty}>
                <HandoffIcon />
                <strong>Continue unfinished work</strong>Select a handoff or create one for the next
                session.
              </div>
            )}
          </div>
        )}
      </div>
    </SheetFrame>
  );
}
