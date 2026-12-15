import type { HandoffResults } from "@kepler/backend/protocol";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import controls from "../../components/controls.module.css";
import { useProjects } from "../../data/queries";
import { Section } from "../settings/Section";
import { message, request, useHandoffs } from "./api";
import s from "./Handoffs.module.css";

type Policy = HandoffResults["policy"];
type Connection = Policy["connections"][number];
function Grants({
  connection: c,
  change,
  fail,
}: {
  connection: Connection;
  change: (v: Connection) => void;
  fail: (e: string) => void;
}) {
  const projects = useProjects(true).data ?? [];
  const scopes = [
    { id: "", name: "General" },
    ...projects.map((p) => ({ id: p.id, name: p.archived ? `${p.name} (archived)` : p.name })),
    ...c.projects
      .filter((id) => !projects.some((p) => p.id === id))
      .map((id) => ({ id, name: `Unavailable project (${id.slice(0, 8)})` })),
  ];
  const choices = scopes.filter((p) => c.all || (p.id ? c.projects.includes(p.id) : c.general));
  const [project, setProject] = useState("");
  const scope = choices.find((x) => x.id === project) ?? choices[0];
  async function grant(folder: boolean) {
    if (!scope) return;
    try {
      const path = await window.kepler.pickHandoffPath?.(folder);
      if (!path || c.grants.some((g) => g.path === path && g.project === (scope.id || null)))
        return;
      change({ ...c, grants: [...c.grants, { folder, path, project: scope.id || null }] });
    } catch (e) {
      fail(message(e));
    }
  }
  return (
    <details>
      <summary>
        {c.name} / {c.id.slice(0, 8)} —{" "}
        {c.all
          ? "All handoffs"
          : choices.length
            ? choices.map((p) => p.name).join(", ")
            : "No access"}
      </summary>
      <label>
        <input
          type="checkbox"
          checked={c.all}
          onChange={(e) =>
            change({ ...c, all: e.target.checked, general: e.target.checked, projects: [] })
          }
        />{" "}
        All projects and General
      </label>
      {!c.all &&
        scopes.map((p) => (
          <label key={p.id}>
            <input
              type="checkbox"
              checked={p.id ? c.projects.includes(p.id) : c.general}
              onChange={(e) =>
                change(
                  p.id
                    ? {
                        ...c,
                        projects: e.target.checked
                          ? [...c.projects, p.id]
                          : c.projects.filter((x) => x !== p.id),
                      }
                    : { ...c, general: e.target.checked },
                )
              }
            />{" "}
            {p.name}
          </label>
        ))}
      <h3>Local file access</h3>
      <p>
        Approving a folder allows this connection to read files throughout its subfolders. Choose a
        dedicated folder without credentials or private data.
      </p>
      {c.grants.map((g) => (
        <div key={JSON.stringify(g)} className={s.line}>
          <span>
            {scopes.find((p) => p.id === (g.project ?? ""))?.name ?? "Unavailable project"} /{" "}
            {g.folder ? "Folder" : "File"}
            <br />
            {g.path}
          </span>
          <button
            type="button"
            className={controls.button}
            onClick={() => change({ ...c, grants: c.grants.filter((x) => x !== g) })}
          >
            Revoke
          </button>
        </div>
      ))}
      {scope && (
        <div className={s.actions}>
          <select
            aria-label="File permission scope"
            value={scope.id}
            onChange={(e) => setProject(e.target.value)}
          >
            {choices.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {[false, true].map((folder) => (
            <button
              type="button"
              key={String(folder)}
              className={controls.secondary}
              onClick={() => void grant(folder)}
            >
              Approve {folder ? "folder" : "file"}
            </button>
          ))}
        </div>
      )}
    </details>
  );
}
export function Permissions() {
  const policy = useHandoffs("policy", {}),
    files = useHandoffs("retained", {});
  const client = useQueryClient();
  const [draft, setDraft] = useState<Policy>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"save" | HandoffResults["retained"][number]>();
  const p = draft ?? policy.data;
  async function save() {
    if (!p || !confirm) return;
    setBusy(true);
    setError("");
    try {
      if (confirm === "save") {
        await request("savePolicy", p);
        setDraft(undefined);
      } else await request("purge", { id: confirm.id });
      await client.invalidateQueries({ queryKey: ["handoffs"] });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      setConfirm(undefined);
    }
  }
  return (
    <Section id="handoff-access">
      <div className={s.settings}>
        <p>
          New connections can read and change all handoffs, including history and managed files.
          Restrict a connection below. Memory, Skills and direct filesystem access stay unchanged.
        </p>
        {policy.error && <p role="alert">{message(policy.error)}</p>}
        {p ? (
          <>
            <p>
              {p.restricted
                ? "Only registered connections can use Handoffs."
                : "Unregistered connections currently have full handoff access. Saving the first restriction requires older clients to reconnect, even if you later remove that restriction."}
            </p>
            {p.connections.length ? (
              p.connections.map((c) => (
                <Grants
                  key={c.id}
                  connection={c}
                  fail={setError}
                  change={(v) =>
                    setDraft({
                      ...p,
                      connections: p.connections.map((x) => (x.id === v.id ? v : x)),
                    })
                  }
                />
              ))
            ) : (
              <p>
                No registered connections. Connect or reconnect an agent in Connected agents to set
                permissions.
              </p>
            )}
            <h3>Claim recovery</h3>
            <label>
              Allow takeover after{" "}
              <input
                aria-label="Inactivity hours"
                type="number"
                min={1}
                max={8760}
                value={p.hours || ""}
                onChange={(e) => setDraft({ ...p, hours: Number(e.target.value) })}
              />{" "}
              hours of inactivity
            </label>
            <p>
              Another authorized agent can request a takeover after this time. Claims stay active
              until someone acts. You can force a release at any time.
            </p>
            <div className={s.actions}>
              <button
                className={controls.primary}
                type="button"
                disabled={!draft || !Number.isInteger(p.hours) || p.hours < 1 || p.hours > 8760}
                onClick={() => setConfirm("save")}
              >
                Save permissions
              </button>
              {draft && (
                <button
                  type="button"
                  className={controls.button}
                  onClick={() => {
                    setDraft(undefined);
                    void policy.refetch();
                    setError("");
                  }}
                >
                  Discard changes
                </button>
              )}
            </div>
          </>
        ) : policy.isLoading ? (
          "Loading permissions…"
        ) : null}
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        <h3>Retained attachments</h3>
        <p>
          Detached managed files stay available in history and local backups. Purging removes their
          contents from both. A database backup alone does not include file contents.
        </p>
        {files.error ? (
          <p role="alert">{message(files.error)}</p>
        ) : files.isPending ? (
          "Checking files…"
        ) : !files.data?.length ? (
          "No detached files."
        ) : (
          files.data.map((f) => (
            <div className={s.line} key={f.id}>
              <span>
                {f.filename}
                <br />
                <small>
                  {f.size.toLocaleString()} bytes / {f.backups} backups
                </small>
              </span>
              <button className={controls.secondary} type="button" onClick={() => setConfirm(f)}>
                Purge
              </button>
            </div>
          ))
        )}
        {confirm && (
          <ConfirmDialog
            title={confirm === "save" ? "Save handoff permissions?" : "Purge this file forever?"}
            confirmLabel={confirm === "save" ? "Save permissions" : "Purge forever"}
            onConfirm={() => void save()}
            onCancel={() => setConfirm(undefined)}
            busy={busy}
          >
            {confirm === "save" ? (
              <>
                Changes apply to subsequent requests. Revoking a path stops live reads. Already
                delivered bytes and managed copies remain available.{" "}
                {!policy.data?.restricted &&
                  p?.connections.some((c) => !c.all) &&
                  "Unregistered clients will have to reconnect before using Handoffs."}
              </>
            ) : (
              <>
                {confirm.filename} will be unavailable to {confirm.history} historical links and{" "}
                {confirm.backups} local backups. Referenced originals are untouched.
              </>
            )}
          </ConfirmDialog>
        )}
      </div>
    </Section>
  );
}
