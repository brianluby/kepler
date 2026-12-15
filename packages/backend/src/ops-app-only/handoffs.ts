import { z } from "zod";
import type { Store } from "../db/open.js";
import {
  getPolicy,
  type ManualInput,
  manualConnection,
  type Policy,
  savePolicy,
} from "../handoffs/access.js";
import {
  addFile,
  type FileInfo,
  type FileInputs,
  readFilePart,
  removeFile,
  type UploadResult,
} from "../handoffs/attachments.js";
import {
  type Context,
  change,
  create,
  deleteArchived,
  get,
  history,
  invalid,
  list,
  ownsClaim,
} from "../handoffs/core.js";
import {
  type Detail,
  type EventRow,
  edit,
  type Inputs,
  type Page,
  type Receipt,
  type Summary,
} from "../handoffs/schema.js";
import { purge, type Retained, retained } from "./handoff-storage.js";

export type HandoffInputs = Inputs &
  FileInputs & {
    get: Inputs["get"] & { claim_token?: string };
    force: Inputs["release"];
    delete: Inputs["archive"];
    retained: Record<string, never>;
    purge: { id: string };
    policy: Record<string, never>;
    manual: ManualInput;
    savePolicy: Policy;
  };
export type HandoffResults = {
  list: Page<Summary>;
  get: Detail & { ownsClaim: boolean };
  history: Page<EventRow> & { snapshot?: Detail };
  attachment_get: FileInfo;
  attachment_add: UploadResult;
  manual: ReturnType<typeof manualConnection>;
  policy: Policy;
  savePolicy: Policy;
  retained: Retained[];
  purge: { id: string };
  delete: { id: string };
} & Record<
  | "create"
  | "claim"
  | "update"
  | "release"
  | "complete"
  | "archive"
  | "attachment_remove"
  | "force",
  Receipt
>;
export type HandoffRequest = {
  [K in keyof HandoffInputs]: { action: K; input: HandoffInputs[K] };
}[keyof HandoffInputs];
function desktopContext(store: Store): Context {
  const policy = getPolicy(store.dataDir);
  return {
    store,
    refresh: () => desktopContext(store),
    hours: policy.hours,
    client: "Kepler",
    connection: "desktop",
    desktop: true,
    allows: () => true,
    grants: policy.connections.flatMap((co) =>
      co.grants.filter(
        (g) => co.all || (g.project === null ? co.general : co.projects.includes(g.project)),
      ),
    ),
  };
}
export function handoff(
  store: Store,
  r: HandoffRequest,
): HandoffResults[keyof HandoffResults] | Promise<FileInfo | UploadResult> {
  const c = desktopContext(store);
  switch (r.action) {
    case "policy":
      return getPolicy(store.dataDir);
    case "manual":
      return manualConnection(store.dataDir, r.input);
    case "savePolicy":
      return savePolicy(store.dataDir, r.input);
    case "list":
      return list(c, r.input);
    case "get": {
      const d = get(c, r.input);
      return { ...d, ownsClaim: ownsClaim(c, d, r.input.claim_token) };
    }
    case "create":
      return create(c, r.input);
    case "history":
      return history(c, r.input);
    case "force":
      return change(c, "release", r.input, true);
    case "delete":
      return deleteArchived(c, edit.parse(r.input));
    case "attachment_add":
      return addFile(c, r.input);
    case "attachment_get":
      return readFilePart(c, r.input);
    case "attachment_remove":
      return removeFile(c, r.input);
    case "retained":
      return retained(store);
    case "purge":
      return purge(store, z.uuid().parse(r.input.id));
    case "claim":
    case "update":
    case "archive":
    case "release":
    case "complete":
      return change(c, r.action, r.input);
    default:
      return invalid("Unknown handoff action.");
  }
}
