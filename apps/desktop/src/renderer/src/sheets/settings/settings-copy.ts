// Every sentence the Settings pages say, in one place. Plain, sentence case, no file names, paths,
// commands or settings-file keys: where something lives is a button ("Open data folder"), not text.
// Failures come from the back end as sentences of their own and are shown as they are.
import { ACTION_LABELS } from "../../data/connect-copy";
import { platformWords } from "../../data/platform";

export const SUMMARIES_COPY = {
  lead: "When a Claude Code session ends, Claude writes a short summary of it in the background, on your own Claude subscription. There is no key to enter.",
  modelHelp: "Haiku is quick and light on your usage. Sonnet writes fuller summaries.",
  /** A model chosen by hand outside the app, shown as it is. */
  setByHand: "set by hand",
  /** As the back end does (B-M2): it tries again by itself after a wait; Retry starts them now. */
  waiting: (sessions: string) =>
    `${sessions} waiting for Claude. Sign in to Claude Code, then choose Retry. Kepler also tries again by itself within a few hours.`,
  moreHelp: "Show Kepler where Claude Code is, if it can't find it.",
  locateTitle: "Find Claude Code yourself",
  locateHelp: `Use this if Kepler says it can't find Claude Code on ${platformWords().machine}.`,
  locateButton: ACTION_LABELS.locate_claude,
};

export const BACKGROUND_COPY = {
  lead: "Copying transcripts, writing summaries and indexing for search run in the background, also while this window is closed.",
  counts: [
    { key: "waiting", title: "Waiting", help: "Jobs lined up to run." },
    { key: "running", title: "Running", help: "Jobs being worked on now." },
    { key: "failed", title: "Failed", help: "Jobs that stopped with a problem." },
    {
      key: "waitingForClaude",
      title: "Waiting for Claude",
      help: "Summaries held until Claude is ready.",
    },
  ] as const,
  whyFailed: "Why they failed, newest first:",
  failedHint:
    "Choose Retry failed to try them again. About has a button that opens the logs, with the full error of each.",
  retryTitle: "Try failed jobs again",
  retryHelp: "Also wakes summaries that are waiting for Claude.",
  runningHelp: "Written one at a time, in the background.",
  pausedHelp: "Paused. Copying transcripts and search indexing go on.",
};

export const SEARCH_MODEL_COPY = {
  lead: "Kepler finds memories by meaning with a small model that runs on this PC. Without it, search only matches words, and new memories wait in Background work.",
  title: "Search by meaning",
  checking: "Checking the model…",
  state: {
    ok: "The model is downloaded.",
    missing: "The model isn't downloaded",
    corrupt: "The model on disk is damaged: a file is cut short or changed",
  },
  size: ". The download is about 130 MB, from Hugging Face.",
  starting: "Starting the download…",
  progress: (loaded: number, total: number) => `Downloading: ${loaded} MB of ${total} MB.`,
  canLeave: "You can leave this page; it goes on.",
  done: "Downloaded. Waiting memories are being indexed now.",
  stillRunning:
    "The download is taking a while. It goes on in the background: check back here later.",
};

export const DESKTOP_COPY = {
  lead: "Claude Desktop already learns from Kepler how to use your memory. If you want every chat to start from your memory without asking, you can also paste this into your personal preferences in Claude Desktop's settings.",
  title: "Preferences text",
  help: "Copy it, then paste it into Claude Desktop.",
  showText: "Show the text",
  copied: "Copied",
  copyFailed: "Couldn't copy it. Select the text and copy it by hand.",
};

export const IGNORED_COPY = {
  lead: "Claude Code sessions in these folders aren't filed under a project, and Claude doesn't ask about them.",
  empty: "No ignored folders. When you tell Claude a folder isn't a project, it shows up here.",
};

export const IMPORT_COPY = {
  lead: "Kepler keeps a copy of every Claude Code transcript. It looks for new ones when a session ends, and at most every 15 minutes while background work runs. Scan now looks at once.",
  importedHelp: "Transcripts Kepler has a copy of.",
  summarizedHelp: "Sessions that have a summary.",
  backlogTitle: "Older sessions",
  backlog: (count: string, single: boolean) =>
    `${count} from the last 30 days ${single ? "has" : "have"} no summary yet.`,
  allDone: "Every finished session from the last 30 days has a summary.",
};

export const DATA_FOLDER_COPY = {
  lead: "Your memories, project documents, session copies and backups all live on this PC.",
  title: "Data folder",
  help: "Kepler keeps everything in one folder on this PC.",
  open: "Open data folder",
};

export const BACKUP_COPY = {
  lead: "A backup is a copy of your memories, projects, sessions and summaries. It does not include project documents or transcripts: those are in the data folder.",
  dailyHelp: "One copy a day, made by itself.",
  keepHelp: "The oldest goes when a new one would pass this number.",
  backedUp: "Backed up.",
  backupStillRunning:
    "This backup may still be running. When it's done, it shows in the list below.",
  none: "No backups yet.",
  restoring: "Restoring. Everything else waits until it's done.",
  restored: "Restored. What you had before is kept as the newest backup.",
  restoredLate: "The restore is done. What you had before is kept as the newest backup.",
  restoreStillRunning:
    "The restore is taking long and may still be running. Check the backups list in a few minutes: when it's done, the backup of what you had before is at the top.",
  restoreAsk:
    "Your memories, projects and sessions go back to how they were then. Kepler backs up what you have now first, so you can come back to it.",
  exportTitle: "Export everything",
  exportHelp:
    "One Markdown file for each memory, and one file with everything, in a folder you choose.",
  exportStillRunning:
    "The export may still be running. Check the folder you chose in a few minutes.",
};

export const OUTBOUND_COPY = {
  lead: "Your memory stays on this PC. Only three things go out, and a fourth if you turn it on:",
  summaries: {
    title: "Summaries",
    help: "Claude Code writes each session's summary on your Claude subscription, so that session's transcript goes to Claude.",
  },
  model: {
    title: "The search model",
    help: "Downloaded once, from Hugging Face, when you choose Download model in Search model. Searching never leaves this PC.",
  },
  updates: {
    title: "Update checks",
    help: "The installed app asks this project's GitHub page for a new version at start and every 4 hours. Nothing from your memory goes with it.",
  },
  usage: {
    title: "The usage count, if you turn it on",
    help: "Off unless you turn on Share an anonymous daily usage count in Updates. Then, once a day, the installed app sends the Kepler website only its version and Windows or Mac, so active users can be counted. No ID, nothing about you or your memory.",
  },
  recentTitle: "Recent calls",
  recentHelp: "The last things that went out, and when.",
  nothing: "Nothing has left this PC yet.",
};

export const UPDATES_COPY = {
  title: "Updates",
  idle: "Kepler looks for a new version by itself. You can check now.",
  usageTitle: "Share an anonymous daily usage count",
  usageHelp:
    "Once a day, sends only the app version and Windows/Mac, so we can count active users. No ID, nothing about you.",
};

/** The summary models' names as people see them; a model set by hand keeps its own id. */
const MODEL_NAMES: Record<string, string> = { haiku: "Haiku", sonnet: "Sonnet", opus: "Opus" };
export const modelName = (id: string): string => MODEL_NAMES[id] ?? id;

export const ABOUT_COPY = {
  lead: "Your version of Kepler, its folders, help to find your way round, and who made what it uses.",
  dataTitle: "Data folder",
  dataHelp: "Kepler keeps everything in one folder on this PC.",
  openData: "Open data folder",
  logsTitle: "Logs",
  logsHelp: "For when something goes wrong.",
  diagnosticsTitle: "Diagnostics",
  diagnosticsHelp: "Copies the version, Windows, connections and job counts, with no memory text.",
  copied: "Diagnostics copied. They have no memory text.",
};
