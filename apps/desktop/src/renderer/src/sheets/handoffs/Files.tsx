import type { HandoffDetail, HandoffInputs } from "@kepler/backend/protocol";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import controls from "../../components/controls.module.css";
import { AttachmentPreview, canPreview } from "./AttachmentPreview";
import { claims, date, message, request, useHandoffs } from "./api";
import s from "./Handoffs.module.css";

type Props = { d: HandoffDetail; editable: boolean; historical?: boolean };
function Evidence({
  d,
  editable,
  historical,
  id,
  detach,
}: { id: string; detach: () => void } & Props) {
  const [open, setOpen] = useState(false);
  const revision = historical ? d.revision : undefined;
  const q = useHandoffs("attachment_get", { id: d.id, attachment_id: id, revision });
  const f = q.data;
  if (q.error) return <p role="alert">{message(q.error)}</p>;
  if (!f) return <p>Checking attachment…</p>;
  return (
    <div>
      <div className={s.line}>
        <span>
          {f.filename}
          <br />
          <small>
            {f.mime}
            {f.size !== null ? ` / ${f.size.toLocaleString()} bytes` : ""}
            <br />
            {date(f.created_at)} / {f.kind}
          </small>
        </span>
        {canPreview(f) && (
          <button type="button" className={controls.secondary} onClick={() => setOpen(!open)}>
            {open ? "Close preview" : "Preview"}
          </button>
        )}
        {editable && (
          <button className={controls.button} type="button" onClick={detach}>
            Detach
          </button>
        )}
      </div>
      {f.state === "external" ? (
        <p>{f.url}</p>
      ) : f.state === "approval" ? (
        <p>Needs approval in Handoff permissions.</p>
      ) : f.state !== "available" ? (
        <p>
          File {f.state}.{" "}
          {f.state !== "purged" && (
            <button className={controls.button} type="button" onClick={() => q.refetch()}>
              Check again
            </button>
          )}
        </p>
      ) : !canPreview(f) ? (
        <small>Preview unavailable for this format.</small>
      ) : (
        open && <AttachmentPreview file={f} handoffId={d.id} revision={revision} />
      )}
    </div>
  );
}
function base64(file: Blob): Promise<string> {
  return new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => fail(Error("The selected file could not be read."));
    reader.readAsDataURL(file);
  });
}
export function Files(props: Props) {
  const { d, editable } = props;
  const [confirm, setConfirm] = useState<{ id: string; revision: number }>(),
    [error, setError] = useState(""),
    [progress, setProgress] = useState("");
  const [kind, setKind] = useState<"url" | "local">("url"),
    [source, setSource] = useState("");
  const client = useQueryClient();
  const current = { id: d.id, expected_version: d.revision, claim_token: claims.get(d.id) };
  async function run(task: () => Promise<unknown>) {
    setProgress("Saving…");
    setError("");
    try {
      await task();
      await client.invalidateQueries({ queryKey: ["handoffs"] });
    } catch (e) {
      setError(message(e));
    } finally {
      setProgress("");
      setConfirm(undefined);
    }
  }
  async function upload(file: File) {
    const step = 1024 * 1024;
    let state: Partial<HandoffInputs["attachment_add"]> = {};
    for (let offset = 0; offset === 0 || offset < file.size; offset += step) {
      const data = await base64(file.slice(offset, offset + step));
      setProgress(
        `Saving ${Math.min(file.size, offset + step).toLocaleString()} of ${file.size.toLocaleString()} bytes…`,
      );
      const result = await request("attachment_add", {
        ...current,
        ...state,
        kind: "managed",
        filename: file.name,
        mime: file.type,
        data,
        final: offset + step >= file.size,
      });
      if ("upload_id" in result) state = result;
    }
  }
  return (
    <>
      {editable && (
        <>
          <h3>Managed copy</h3>
          <p>
            Kepler keeps a local copy for everyone with access to this handoff. The original file
            stays where it is.
          </p>
          <input
            aria-label="Upload attachment"
            type="file"
            disabled={!!progress}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void run(() => upload(file));
            }}
          />
          <h3>Reference</h3>
          <div className={s.filters}>
            <select
              value={kind}
              aria-label="Reference type"
              onChange={(e) => {
                setKind(e.target.value === "local" ? "local" : "url");
                setSource("");
              }}
            >
              <option value="url">External link</option>
              <option value="local">Local file</option>
            </select>
          </div>
          <label className={s.field}>
            {kind === "local" ? "File path" : "Web address"}
            <input value={source} onChange={(e) => setSource(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={!!progress || !source.trim()}
            className={controls.secondary}
            onClick={() =>
              void run(async () => {
                await request("attachment_add", {
                  ...current,
                  kind,
                  ...(kind === "local"
                    ? { path: source }
                    : { url: source, filename: new URL(source).hostname }),
                });
                setSource("");
              })
            }
          >
            Add reference
          </button>
          <p className={s.sub}>
            {kind === "local"
              ? "The file stays in place. Each connection needs approval to read it."
              : "Kepler stores the address without visiting it."}
          </p>
        </>
      )}
      {progress && <p role="status">{progress}</p>}
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <h3>Attached files and links</h3>
      {d.attachment_ids.length ? (
        d.attachment_ids.map((id) => (
          <Evidence
            key={id}
            id={id}
            {...props}
            detach={() => setConfirm({ id, revision: d.revision })}
          />
        ))
      ) : (
        <p>No attachments.</p>
      )}
      {confirm && (
        <ConfirmDialog
          title="Detach this attachment?"
          confirmLabel="Detach"
          busy={!!progress}
          onCancel={() => setConfirm(undefined)}
          onConfirm={() =>
            void run(() =>
              request("attachment_remove", {
                ...current,
                expected_version: confirm.revision,
                attachment_id: confirm.id,
              }),
            )
          }
        >
          Earlier revisions keep this evidence. The original file stays untouched.
        </ConfirmDialog>
      )}
    </>
  );
}
