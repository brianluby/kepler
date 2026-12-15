import type { Store } from "../db/open.js";
import { getPolicy } from "../handoffs/access.js";
import type { Work } from "../handoffs/schema.js";
import { appendLog } from "../logs.js";

export type Pull = { repo: string; number: string; href: string; index: number };
export type PullStatus =
  | { state: "open" | "merged" | "closed" | "draft"; title: string }
  | { state: "unknown" | "limited" | "off" };

// Old packages can contain free-form notes. Recognise only complete GitHub
// references. Never send a supplied URL, query, fragment or credential over the wire.
const repoPattern = /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i;
function validRepo(value: string) {
  return repoPattern.test(value) && !value.endsWith("/.") && !value.endsWith("/..");
}
export function githubPulls({
  repository,
  pull_requests,
}: Pick<Work, "repository" | "pull_requests">) {
  const base = repository
    ?.replace(/^https:\/\/github\.com\//i, "")
    .replace(/\/$/, "")
    .replace(/\.git$/i, "");
  const pulls: Pull[] = [];
  for (const [index, ref] of (pull_requests ?? []).entries()) {
    const match =
      /^https:\/\/github\.com\/([^/?#]+\/[^/?#]+)\/pull\/([1-9]\d{0,9})(?:\/(?:files|commits|checks)?)?(?:[?#][^\s]*)?$/i.exec(
        ref,
      ) ?? /^(?:([^/#]+\/[^/#]+))?#([1-9]\d{0,9})$/.exec(ref);
    if (!match) continue;
    const repo = match[1] ?? base,
      number = match[2];
    if (repo && number && validRepo(repo))
      pulls.push({ repo, number, index, href: `https://github.com/${repo}/pull/${number}` });
  }
  return pulls;
}

let cooldown = 0;
let inFlight = 0;
const waiting: (() => void)[] = [];
export async function pullStatus(
  store: Store,
  input: Pick<Pull, "repo" | "number">,
): Promise<PullStatus> {
  if (getPolicy(store.dataDir).github === false) return { state: "off" };
  const { repo, number } = input;
  if (
    typeof repo !== "string" ||
    !validRepo(repo) ||
    typeof number !== "string" ||
    !/^[1-9]\d{0,9}$/.test(number)
  )
    return { state: "unknown" };
  if (waiting.length >= 32 || Date.now() < cooldown) return { state: "limited" };
  if (inFlight >= 4) await new Promise<void>((resume) => waiting.push(resume));
  else inFlight++;
  try {
    if (Date.now() < cooldown) return { state: "limited" };
    if (getPolicy(store.dataDir).github === false) return { state: "off" };
    appendLog(store.dataDir, "network.log", "Public GitHub pull request status for Handoffs");
    const response = await fetch(`https://api.github.com/repos/${repo}/pulls/${number}`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "Kepler-Desktop" },
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 429 || response.status === 403) {
        const reset = Number(response.headers.get("x-ratelimit-reset")) * 1000;
        cooldown = Math.max(Date.now() + 60000, Math.min(reset || 0, Date.now() + 3600000));
        return { state: "limited" };
      }
      return { state: "unknown" };
    }
    const info = (await response.json()) as {
      merged?: boolean;
      state?: string;
      draft?: boolean;
      title?: string;
    };
    if (
      typeof info.title !== "string" ||
      typeof info.merged !== "boolean" ||
      !["open", "closed"].includes(info.state ?? "")
    )
      return { state: "unknown" };
    const state = info.merged
      ? "merged"
      : info.state === "closed"
        ? "closed"
        : info.draft
          ? "draft"
          : "open";
    return { state, title: info.title.slice(0, 256) };
  } catch {
    return { state: "unknown" };
  } finally {
    const next = waiting.shift();
    if (next) next();
    else inFlight--;
  }
}
