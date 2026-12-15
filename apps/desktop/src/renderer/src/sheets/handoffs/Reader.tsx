import type { HandoffDetail, HandoffInputs } from "@kepler/backend/protocol";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import controls from "../../components/controls.module.css";
import { useMemory, useSkill } from "../../data/queries";
import { claims, date, message, request, useHandoffs } from "./api";
import { Editor } from "./Editor";
import { Files } from "./Files";
import s from "./Handoffs.module.css";
import { Status } from "./HandoffsSheet";

const tabs = ["Overview", "Changes", "Context", "Attachments", "Skills", "History"] as const;
type Tab = (typeof tabs)[number];
type Action = "release" | "complete" | "force" | "archive" | "delete" | "update" | "claim";
const actions = {
  release: "Release",
  complete: "Complete",
  force: "Force release",
  archive: "Archive",
  delete: "Delete forever",
  update: "Publish",
  claim: "Claim",
};
function Text({ title, value }: { title: string; value?: string | string[] }) {
  if (!value?.length) return null;
  return (
    <>
      <h3>{title}</h3>
      {Array.isArray(value) ? (
        <ul>
          {value.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      ) : (
        <p>{value}</p>
      )}
    </>
  );
}
function Resource({ r }: { r: HandoffDetail["resources"][number] }) {
  const [open, setOpen] = useState(false),
    memory = r.type === "memory";
  const m = useMemory(open && memory ? r.id : null),
    skill = useSkill(open && !memory ? r.id : null);
  return (
    <div>
      <div className={s.line}>
        <span>{r.name ?? `Unavailable ${r.type}`}</span>
        <small>{r.state}</small>
        {r.state !== "unavailable" && (
          <button type="button" className={controls.button} onClick={() => setOpen(!open)}>
            {open ? "Close" : "Read"}
          </button>
        )}
      </div>
      {open && (
        <pre>
          {memory
            ? (m.data?.memory.body ?? (m.error ? "Memory unavailable" : "Loading…"))
            : (skill.data?.body ?? (skill.error ? "Skill unavailable" : "Loading…"))}
        </pre>
      )}
    </div>
  );
}
function Content({
  d,
  tab,
  edit,
  history = false,
}: {
  d: HandoffDetail;
  tab: Tab;
  edit?: (tasks: HandoffDetail["tasks"]) => void;
  history?: boolean;
}) {
  if (tab === "Overview")
    return (
      <>
        <Text title="Objective" value={d.objective} />
        <Text title="Description" value={d.description} />
        <Text title="Requirements" value={d.requirements} />
        <Text title="Progress" value={d.summary} />
        {d.total > 0 && (
          <>
            <div className={s.progress}>
              <b>Tasks</b>
              <progress aria-label="Tasks completed" value={d.done} max={d.total} />
              <span className={s.mono}>
                {d.done} of {d.total}
              </span>
            </div>
            {d.tasks.map((t) => (
              <label key={t.id} className={s.line}>
                <input
                  type="checkbox"
                  checked={t.done}
                  disabled={!edit}
                  onChange={() =>
                    edit?.(d.tasks.map((u) => (u === t ? { ...t, done: !t.done } : u)))
                  }
                />
                <span className={t.done ? s.done : ""}>{t.text}</span>
              </label>
            ))}
          </>
        )}
        <Text title="Next steps" value={d.next_steps} />
      </>
    );
  if (tab === "Changes")
    return (
      <>
        <Text title="Repository" value={d.repository} />
        <Text title="Branch" value={d.branch} />
        <Text title="Commits" value={d.commits} />
        <Text title="Pull requests" value={d.pull_requests} />
        <h3>Files</h3>
        {d.files?.length ? (
          d.files.map((f) => (
            <div key={f.path} className={s.line}>
              <span>
                {f.path}
                {f.description && <p>{f.description}</p>}
              </span>
              <small>{f.change}</small>
            </div>
          ))
        ) : (
          <p>No file changes recorded.</p>
        )}
        <h3>Verification</h3>
        {d.tests?.length ? (
          d.tests.map((t) => (
            <div key={t.name} className={s.line}>
              <span>
                {t.name}
                {t.details && <p>{t.details}</p>}
              </span>
              <small>{t.result}</small>
            </div>
          ))
        ) : (
          <p>No tests recorded.</p>
        )}
        <Text title="Unverified" value={d.unverified} />
      </>
    );
  if (tab === "Context")
    return (
      <>
        <h3>Decisions</h3>
        {d.decisions?.length ? (
          d.decisions.map((a) => (
            <div key={a.decision}>
              <strong>{a.decision}</strong>
              <p>{a.reason}</p>
            </div>
          ))
        ) : (
          <p>No decisions recorded.</p>
        )}
        <Text title="Blockers" value={d.blockers} />
        <Text title="Errors" value={d.errors} />
        <Text title="Questions" value={d.questions} />
        <Text title="Environment" value={d.environment} />
        <Text title="Dependencies" value={d.dependencies} />
        <Text title="Links" value={d.links} />
        <h3>Memories</h3>
        {d.memories?.length
          ? d.resources.filter((r) => r.type === "memory").map((r) => <Resource key={r.id} r={r} />)
          : "No linked memories."}
      </>
    );
  if (tab === "Skills")
    return (
      <>
        {(["required_skills", "used_skills"] as const).map((k) => (
          <div key={k}>
            <h3>{k === "used_skills" ? "Previously used" : "Required"}</h3>
            {d[k]?.length
              ? d.resources
                  .filter((r) => r.type === "skill" && d[k]?.includes(r.id))
                  .map((r) => <Resource r={r} key={r.id} />)
              : "None recorded."}
          </div>
        ))}
      </>
    );
  if (tab === "Attachments") return <Files d={d} editable={!!edit} historical={history} />;
  return null;
}
function History({ d, select }: { d: HandoffDetail; select: (id: string | null) => void }) {
  const [offset, setOffset] = useState(0),
    [revision, setRevision] = useState<number>();
  const q = useHandoffs("history", { id: d.id, revision, offset });
  if (q.error) return <p role="alert">{message(q.error)}</p>;
  if (!q.data) return <p>Loading history…</p>;
  const snapshot = q.data.snapshot;
  return (
    <>
      <div className={s.actions}>
        {d.parent_id && (
          <button type="button" className={controls.secondary} onClick={() => select(d.parent_id)}>
            Continued from previous handoff
          </button>
        )}
        {d.successor_id && (
          <button
            type="button"
            className={controls.secondary}
            onClick={() => select(d.successor_id)}
          >
            Continued in next handoff
          </button>
        )}
      </div>
      {snapshot ? (
        <>
          <button
            className={controls.secondary}
            type="button"
            onClick={() => setRevision(undefined)}
          >
            Back to revisions
          </button>
          <h3>
            Revision {revision} — {snapshot.title}
          </h3>
          <Status value={snapshot.status} />
          {tabs.slice(0, -1).map((t) => (
            <Content key={t} d={snapshot} tab={t} history />
          ))}
        </>
      ) : (
        <>
          {q.data.items.map((r) => (
            <button
              className={`${controls.button} ${s.event}`}
              type="button"
              key={r.revision}
              onClick={() => setRevision(r.revision)}
            >
              <span>
                {r.actor.agent} / {r.event}
                <br />
                <small>{date(r.at)}</small>
              </span>
              <small>Revision {r.revision}</small>
            </button>
          ))}
          {offset > 0 && (
            <button
              className={controls.button}
              type="button"
              onClick={() => setOffset(offset - 20)}
            >
              Newer
            </button>
          )}
          {q.data.next_offset !== null && (
            <button
              className={controls.button}
              type="button"
              onClick={() => setOffset(offset + 20)}
            >
              Older
            </button>
          )}
        </>
      )}
    </>
  );
}
export function Reader({ id, select }: { id: string; select: (v: string | null) => void }) {
  const query = useHandoffs("get", { id }),
    client = useQueryClient(),
    d = query.data;
  const parent = useHandoffs("get", { id: d?.proposed_parent ?? "" }, !!d?.proposed_parent).data;
  const [tab, setTab] = useState<Tab>("Overview"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [confirm, setConfirm] = useState<{ action: Action; version: number }>();
  const [editing, setEditing] = useState<{ original: HandoffDetail; successor: boolean }>();
  if (editing)
    return (
      <Editor
        project={editing.original.project_id ?? "general"}
        {...editing}
        saved={(id) => {
          setEditing(undefined);
          select(id);
        }}
        cancel={() => setEditing(undefined)}
      />
    );
  if (query.error)
    return (
      <div className={s.empty} role="alert">
        {message(query.error)}
        <button type="button" className={controls.secondary} onClick={() => select(null)}>
          Back to list
        </button>
      </div>
    );
  if (!d) return <p>Loading handoff…</p>;
  const active = d.status === "in_progress",
    mine = active && d.claimant?.connection === "desktop" && claims.has(id);
  const editable = mine || d.status === "draft";
  const token = claims.get(id);
  async function act(action: Action, patch?: HandoffInputs["update"]["patch"]) {
    if (!d || busy) return;
    setBusy(true);
    setError("");
    try {
      const input = { id, expected_version: confirm?.version ?? d.revision, claim_token: token };
      const result =
        action === "update"
          ? await request("update", {
              ...input,
              patch: patch ?? {},
              publish: !patch,
              parent_expected_version: parent?.revision,
              claim_token: d.proposed_parent ? claims.get(d.proposed_parent) : token,
            })
          : await request(action, input);
      if (action === "claim" && "claim_token" in result && typeof result.claim_token === "string")
        claims.set(id, result.claim_token);
      if (action !== "update" && action !== "claim") claims.delete(id);
      await client.invalidateQueries({ queryKey: ["handoffs"] });
      if (action === "delete" || action === "archive") select(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      setConfirm(undefined);
    }
  }
  function button(action: Action, primary = false, ask = false) {
    return (
      <button
        key={action}
        className={primary ? controls.primary : controls.secondary}
        type="button"
        disabled={busy}
        onClick={() => (ask ? setConfirm({ action, version: d?.revision ?? 0 }) : void act(action))}
      >
        {actions[action]}
      </button>
    );
  }
  return (
    <>
      <div className={s.between}>
        <Status value={d.status} />
        <span className={s.mono}>Revision {d.revision}</span>
      </div>
      <h2>{d.title}</h2>
      <div className={s.meta}>
        {d.origin.agent} / {d.origin.platform}
      </div>
      <div className={s.sub}>
        Created {date(d.created_at)}
        <br />
        Updated {date(d.updated_at)}
      </div>
      {active && (
        <p>
          Claimed by {d.claimant?.agent} <br />
          <small>
            Last activity {date(d.activity_at ?? d.updated_at)}. Takeover available{" "}
            {date(d.takeover_available_at ?? d.updated_at)}.
          </small>
        </p>
      )}
      <div className={s.actions}>
        {d.status === "open" && button("claim", true)}
        {d.status === "draft" && button("update", true)}
        {editable && (
          <button
            className={controls.secondary}
            type="button"
            onClick={() => setEditing({ original: d, successor: false })}
          >
            Edit
          </button>
        )}
        {mine && (
          <>
            {button("complete", true, true)}
            {button("release")}
            <button
              className={controls.secondary}
              type="button"
              onClick={() => setEditing({ original: d, successor: true })}
            >
              Create successor
            </button>
          </>
        )}
        {active && !mine && button("force", false, true)}
        {!active &&
          (d.status === "archived"
            ? button("delete", false, true)
            : button("archive", false, true))}
      </div>
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}
      <div className={s.tabs}>
        {tabs.map((t) => (
          <button
            type="button"
            key={t}
            className={controls.button}
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
          >
            {t}
            {t === "Attachments" && d.attachment_count ? ` (${d.attachment_count})` : ""}
          </button>
        ))}
      </div>
      {tab === "History" ? (
        <History d={d} select={select} />
      ) : (
        <Content
          d={d}
          tab={tab}
          edit={editable && !busy ? (tasks) => void act("update", { tasks }) : undefined}
        />
      )}
      {confirm && (
        <ConfirmDialog
          title={`${actions[confirm.action]} this handoff?`}
          confirmLabel={actions[confirm.action]}
          busy={busy}
          onCancel={() => setConfirm(undefined)}
          onConfirm={() => void act(confirm.action)}
        >
          {confirm.action === "delete"
            ? "The handoff and its revisions will be deleted. Backups may retain copies. Referenced originals and linked handoffs are untouched."
            : confirm.action === "force"
              ? "The previous claim will immediately stop working. Saved progress stays in History."
              : confirm.action === "complete"
                ? d.total > d.done
                  ? "Unfinished tasks will stay unchecked."
                  : "This records completion and releases the claim."
                : "You can still find this handoff using the Archived filter."}
        </ConfirmDialog>
      )}
    </>
  );
}
