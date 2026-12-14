// The lines in each agent's row in Settings → Connected agents (area 1, part 2): what it is doing,
// or how it ended, each with at most one thing to do. Pure: they read the connect store's snapshot
// and give back words and buttons; AgentsSection.tsx and AgentList.tsx draw them. Every sentence
// is in data/connect-copy.ts.
//
// A row has ONE line (`primary`: a step going, a failure, a Disconnect's end) and, rarely, a few
// quieter lines under it (`extras`: Git for Windows, a warning, how a restart ended).
import type {
  ConnectErrorCode,
  ConnectFailureInfo,
  ConnectRunClient,
} from "@kepler/backend/protocol";
import { type ConnectSnapshot, type ConnectStore, clientStatus } from "../../data/connect";
import {
  ACTION_LABELS,
  CLIENT_NAMES,
  type ConnectButton,
  type ConnectClient,
  DISCONNECT_TEXT,
  FAILURE_TEXT,
  failureButton,
  failureText,
  GIT_FOR_WINDOWS_URL,
  NEXT_TEXT,
  nextText,
  normalizeFailure,
  RESTART_LABELS,
  RESTART_TEXT,
  restartText,
  SECTION_TEXT,
  STATUS_TEXT,
  STEP_TEXT,
  WARNING_ACTIONS,
  warningButton,
  warningText,
} from "../../data/connect-copy";

/** The store's actions the lines' buttons call. */
export type NoteActions = Pick<
  ConnectStore,
  "connectAll" | "disconnect" | "refreshStatus" | "restartDesktop"
>;

/** A button beside a line: something to do, a file to open, or a page to open in the browser. */
export type NoteButton =
  | {
      kind: "do";
      label: string;
      run: () => void;
      /** Starts something, so it waits while anything else is going (aria-disabled, never disabled). */
      blocked?: boolean;
    }
  | { kind: "open_file"; label: string; path: string }
  | { kind: "link"; label: string; href: string };

/**
 * What a failed row shows on the page, in one to three words, beside the agent's mark with its red
 * dot. The full sentence (data/connect-copy.ts) is the tooltip and what a screen reader hears.
 */
export const SHORT_FAILURE: Record<ConnectErrorCode, string> = {
  claude_not_found: "Not found",
  claude_too_old: "Too old",
  claude_failed: "Didn't finish",
  claude_timeout: "Timed out",
  config_invalid: "Settings unreadable",
  config_locked: "Settings locked",
  config_changed: "Settings changed",
  plan_expired: "Interrupted",
  desktop_not_found: "Not installed",
  desktop_first_start: "Open it once",
  program_missing: "Part missing",
  verify_failed: "No answer",
  verify_timeout: "Timed out",
  plugin_missing: "Plugin off",
  dev_build: "Development copy",
  no_runtime: "Can't run",
  unknown: "Failed",
};

/** One line in a row: what it is doing, or how it ended, and at most one thing to do. */
export interface Note {
  key: string;
  text: string;
  /** A failure's short reason for the row's own line; `text` stays the full sentence. */
  short?: string;
  tone: "progress" | "done" | "failed";
  buttons: NoteButton[];
}

/** A row's lines: the one it is known by, then any quieter ones under it. */
export interface RowLines {
  primary: Note | null;
  extras: Note[];
}

/** What a failure or warning button does here. */
export interface Handlers {
  tryAgain: () => void;
  checkAgain: () => void;
  locate: () => void;
  busy: boolean;
}

export function toNoteButton(button: ConnectButton, h: Handlers): NoteButton {
  switch (button.kind) {
    case "try_again":
      return { kind: "do", label: button.label, run: h.tryAgain, blocked: h.busy };
    case "check_again":
      return { kind: "do", label: button.label, run: h.checkAgain };
    case "locate_claude":
      return { kind: "do", label: button.label, run: h.locate };
    default:
      return button;
  }
}

export function failureNote(key: string, failure: ConnectFailureInfo | null, h: Handlers): Note {
  const info = failure ?? normalizeFailure(null);
  const button = failureButton(info);
  return {
    key,
    text: failureText(info.code),
    short: SHORT_FAILURE[info.code],
    tone: "failed",
    buttons: button ? [toNoteButton(button, h)] : [],
  };
}

export { clientStatus };

/** The lines for one client: a Disconnect going or done, else its part of the run, then the status's own. */
export function clientRow(
  client: ConnectClient,
  snap: ConnectSnapshot,
  actions: NoteActions,
  locate: () => void,
  /** The run just ended and the status hasn't been read since: its lines show as they are. */
  runJustEnded: boolean,
): RowLines {
  const name = CLIENT_NAMES[client];
  const { status, run, disconnect, disconnecting, busy } = snap;
  const checkAgain = () => void actions.refreshStatus();
  const only = (primary: Note): RowLines => ({ primary, extras: [] });

  if (disconnecting === client) {
    return only({
      key: "disconnecting",
      text: DISCONNECT_TEXT.working(name),
      tone: "progress",
      buttons: [],
    });
  }
  if (disconnect?.client === client) {
    switch (disconnect.kind) {
      case "done":
        return only({ key: "done", text: DISCONNECT_TEXT.done(name), tone: "done", buttons: [] });
      case "nothing":
        return only({
          key: "nothing",
          text: DISCONNECT_TEXT.nothing(name),
          tone: "done",
          buttons: [],
        });
      case "left":
        return only({
          key: "left",
          text: DISCONNECT_TEXT.left(),
          tone: "failed",
          buttons: [{ kind: "do", label: ACTION_LABELS.locate_claude, run: locate }],
        });
      case "still_running":
        return only({
          key: "still",
          text: DISCONNECT_TEXT.stillRunning(name),
          tone: "progress",
          buttons: [{ kind: "do", label: STATUS_TEXT.checkAgain, run: checkAgain }],
        });
      case "failed":
        return only(
          failureNote("failed", disconnect.failure, {
            tryAgain: () => void actions.disconnect(client),
            checkAgain,
            locate,
            busy,
          }),
        );
    }
  }

  const found = run?.clients.find((c) => c.client === client);
  // A silent repair skips a client it may no longer touch (a Disconnect since): no line for it.
  const part = run?.kind === "repair" && found?.state === "skipped" ? undefined : found;
  const handlers: Handlers = {
    // Try again on a client's own line retries that client only (never both Claude apps).
    tryAgain: () => void actions.connectAll([client]),
    checkAgain,
    locate,
    busy,
  };
  // A finished run's "connected" line stands only while the status agrees (a later Disconnect,
  // or a Check again that finds it out of date, would contradict it), except in the moment
  // between the run's end and the status read it starts.
  const contradicted =
    part?.state === "connected" &&
    status !== null &&
    !runJustEnded &&
    clientStatus(status, client).state !== "connected";
  const lines: RowLines = { primary: null, extras: [] };
  if (part && !contradicted) {
    const own = runLines(part, handlers);
    lines.primary = own.primary;
    lines.extras.push(...own.extras);
  }
  // How Restart Claude Desktop went (it is in Claude Desktop's ⋯ menu), whichever run came before.
  if (client === "claude-desktop") {
    const restart = restartNote(snap);
    if (restart) lines.extras.push(restart);
  }
  if (!status) return lines;

  // Git for Windows, from the status (and the run's warning while the status can't tell): the
  // user's sentence, once (decision 2026-12-08).
  if (client === "claude-code") {
    const code = status.claudeCode;
    const warned = part?.warnings.includes("git_bash_missing") ?? false;
    const missing = code.gitBash === false || (warned && code.gitBash !== true);
    const connected = code.state === "connected" || part?.state === "connected";
    if (missing && connected) {
      const link = WARNING_ACTIONS.git_bash_missing;
      lines.extras.push({
        key: "git",
        text: warningText("git_bash_missing"),
        tone: "failed",
        buttons: [
          link?.kind === "link"
            ? link
            : { kind: "link", label: "Get Git for Windows", href: GIT_FOR_WINDOWS_URL },
          { kind: "do", label: STATUS_TEXT.checkAgain, run: checkAgain },
        ],
      });
    }
  }
  // An MSIX Claude Desktop that was never opened has nowhere for Kepler to write yet.
  if (
    client === "claude-desktop" &&
    status.claudeDesktop.present &&
    status.claudeDesktop.needsFirstStart &&
    part?.failure?.code !== "desktop_first_start"
  ) {
    lines.extras.push({
      key: "first-start",
      text: FAILURE_TEXT.desktop_first_start,
      tone: "failed",
      buttons: [{ kind: "do", label: STATUS_TEXT.checkAgain, run: checkAgain }],
    });
  }
  return lines;
}

/** One client's part of the run: its step while it runs, how it failed, or its warnings once it connected. */
export function runLines(part: ConnectRunClient, h: Handlers): RowLines {
  const name = CLIENT_NAMES[part.client];
  switch (part.state) {
    case "waiting":
      return {
        primary: { key: "step", text: STEP_TEXT.waiting(name), tone: "progress", buttons: [] },
        extras: [],
      };
    case "working":
      return {
        primary: {
          key: "step",
          text: STEP_TEXT[part.step ?? "plan"](name),
          tone: "progress",
          buttons: [],
        },
        extras: [],
      };
    case "skipped":
      // Not on this PC: its row is in the folded list, which says so.
      return { primary: null, extras: [] };
    case "failed":
      return { primary: failureNote("result", part.failure, h), extras: [] };
  }

  // Connected: the banner says so and says what to do next; only the warnings stay with the row.
  const extras: Note[] = [];
  for (const warning of part.warnings) {
    if (warning === "git_bash_missing") continue; // said once, from the status (clientRow)
    const button = warningButton(warning, part.settingsPath);
    extras.push({
      key: `warning-${warning}`,
      text: warningText(warning),
      tone: "failed",
      buttons: button ? [toNoteButton(button, h)] : [],
    });
  }
  return { primary: null, extras };
}

/**
 * The clients of a finished run that connected, for the banner above the list. They count while the
 * status agrees, except in the moment before it has been read again.
 */
export function joinedClients(
  snap: Pick<ConnectSnapshot, "run" | "status" | "runUnconfirmed">,
): ConnectRunClient[] {
  const { run, status, runUnconfirmed } = snap;
  if (run?.state !== "done" || run.kind !== "connect") return [];
  return run.clients.filter(
    (c) =>
      c.state === "connected" &&
      (runUnconfirmed || (status !== null && clientStatus(status, c.client).state === "connected")),
  );
}

/** One client's next step after it connected, or null (nothing left, or it was connected already). */
function nextLine(part: ConnectRunClient, desktopRunning: boolean): string | null {
  if (part.unchanged) return null;
  // Restart Claude Desktop only while it is running (CF-19); closed, it picks the change up when it starts.
  if (part.client === "claude-desktop" && part.next === "restart_desktop" && !desktopRunning)
    return NEXT_TEXT.desktop_next_start("");
  return nextText(part.client, part.next);
}

/** What is left to do after a run connected these clients: their one next step, or the general one. */
export function joinedNext(joined: readonly ConnectRunClient[], desktopRunning: boolean): string {
  const fresh = joined.filter((c) => !c.unchanged);
  const [only] = fresh;
  if (only && fresh.length === 1) return nextLine(only, desktopRunning) ?? "";
  if (fresh.length === 0) return "";
  const desktop = fresh.find((c) => c.client === "claude-desktop");
  const restart = desktop ? nextLine(desktop, desktopRunning) : null;
  return restart ? `${SECTION_TEXT.joinedNext} ${restart}` : SECTION_TEXT.joinedNext;
}

/**
 * How Restart Claude Desktop is going or went; before it is asked for there is nothing to say (the
 * banner says the restart is the next step, and the ⋯ menu has it).
 */
export function restartNote(snap: ConnectSnapshot): Note | null {
  const { restart, restarting } = snap;
  if (restarting) {
    return { key: "restart", text: RESTART_LABELS.working, tone: "progress", buttons: [] };
  }
  if (restart) {
    return {
      key: "restart",
      text: restart.kind === "result" ? restartText(restart.result) : RESTART_TEXT.unknown,
      // Desktop already closed isn't a failure: it picks up the change when it next starts.
      tone:
        restart.kind === "result" &&
        (restart.result.restarted || restart.result.reason === "not_running")
          ? "done"
          : "failed",
      buttons: [],
    };
  }
  return null;
}
