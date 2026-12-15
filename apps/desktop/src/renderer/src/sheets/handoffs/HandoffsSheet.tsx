import type { HandoffInputs, HandoffSummary } from "@kepler/backend/protocol";
import { type CSSProperties, useRef, useState } from "react";
import controls from "../../components/controls.module.css";
import { PlusIcon, SearchIcon } from "../../components/icons";
import { PaneSplitter } from "../../components/ResizeHandle";
import { clampSize, useElementWidth, useStoredSize } from "../../components/sizes";
import { useProjects } from "../../data/queries";
import { useAppState } from "../../state/app-state";
import lb from "../MemoryBrowser.module.css";
import { SheetFrame } from "../SheetFrame";
import { date, labels, message, useHandoffs } from "./api";
import { Editor } from "./Editor";
import s from "./Handoffs.module.css";
import { Reader } from "./Reader";

type Filter = HandoffInputs["list"];
export function Status({ value }: { value: HandoffSummary["status"] }) {
  return (
    <span className={s.status}>
      <span className={s.dot} data-state={value} />
      {labels[value]}
    </span>
  );
}
export function HandoffsSheet() {
  const [, dispatch] = useAppState();
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const width = useElementWidth(box) ?? 1000,
    wide = width >= 990,
    narrow = width < 730;
  const [stored, resize, reset] = useStoredSize("handoffs.list");
  const pane = useRef<HTMLDivElement>(null);
  const nav = wide ? 202 : 0,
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
    ...projects,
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
    <button type="button" className={controls.primary} onClick={() => setCreating(true)}>
      <PlusIcon />
      New handoff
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
            className={controls.button}
            onClick={() =>
              dispatch({ type: "openSheet", sheet: "settings", target: "handoff-access" })
            }
          >
            Permissions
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
          <nav className={lb.nav} aria-label="Filter by project">
            <div className={s.navTitle}>Projects</div>
            {scopes.map((p) => (
              <button
                type="button"
                key={p.id}
                className={`${lb.navItem} ${project === p.id ? s.selected : ""}`}
                aria-pressed={project === p.id}
                onClick={() => filter(p.id)}
              >
                <span className={lb.navLabel}>{p.name}</span>
              </button>
            ))}
          </nav>
        )}
        {(!narrow || !showRead) && (
          <div className={s.middle} ref={pane}>
            <label className={`${lb.search} ${s.search}`}>
              <SearchIcon />
              <input
                aria-label="Search handoffs"
                placeholder="Search handoffs"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  resetPage();
                }}
              />
            </label>
            <div className={s.filters}>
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
            </div>
            <div className={s.list}>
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
                rows.map((r) => (
                  <button
                    type="button"
                    className={s.entry}
                    key={r.id}
                    aria-current={!creating && r.id === id}
                    onClick={() => select(r.id)}
                  >
                    <div className={s.between}>
                      <Status value={r.status} />
                      <span>
                        {projects.find((p) => p.id === r.project_id)?.name ??
                          (r.project_id ? "Archived project" : "General")}
                      </span>
                    </div>
                    <strong>{r.title}</strong>
                    <div className={s.between}>
                      <span>{r.origin.agent}</span>
                      <span className={s.mono}>
                        {r.total ? `${r.done}/${r.total} ${r.total === 1 ? "task" : "tasks"}` : ""}
                        {r.attachment_count
                          ? `   ${r.attachment_count} ${r.attachment_count === 1 ? "file" : "files"}`
                          : ""}
                      </span>
                    </div>
                    <div className={s.between}>
                      <span title={date(r.created_at)}>
                        Created {new Date(r.created_at).toLocaleDateString()}
                      </span>
                      <span title={date(r.updated_at)}>
                        Updated {new Date(r.updated_at).toLocaleDateString()}
                      </span>
                    </div>
                  </button>
                ))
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
              <Reader key={id} id={id} select={select} />
            ) : (
              <div className={s.empty}>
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
