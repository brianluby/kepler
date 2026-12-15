import { join } from "node:path";
import { z } from "zod";
import type { Store } from "../db/open.js";
import { readFileIfExists, writeFileAtomic } from "../docs/files.js";
import { getPolicy } from "../handoffs/access.js";
import type { Work } from "../handoffs/schema.js";
import { appendLog } from "../logs.js";

export type Pull = { repo: string; number: string; href: string; index: number };
export type PullStatus =
  | { state: "open" | "merged" | "closed" | "draft"; title: string; staleAt?: number }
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

const entry = z.object({
  key: z.string().max(160),
  state: z.enum(["open", "merged", "closed", "draft"]),
  title: z.string().max(256),
  checked: z.number().nonnegative().max(8640000000000000),
});
const snapshot = z.object({ cooldown: z.number().nonnegative(), entries: z.array(entry).max(500) });
type Cache = z.infer<typeof snapshot> & { pending: Map<string, Promise<PullStatus>> };
const caches = new WeakMap<Store, Cache>();
function cacheFor(store: Store) {
  let cache = caches.get(store);
  if (cache) return cache;
  const path = join(store.dataDir, "github-pr-cache.json");
  let data: z.infer<typeof snapshot> = { cooldown: 0, entries: [] };
  try {
    const raw = readFileIfExists(path);
    if (raw) data = snapshot.parse(JSON.parse(raw));
  } catch {
    /* Disposable cache. */
  }
  cache = { ...data, pending: new Map() };
  caches.set(store, cache);
  return cache;
}
function save(store: Store, { entries, cooldown }: Cache) {
  try {
    writeFileAtomic(
      join(store.dataDir, "github-pr-cache.json"),
      JSON.stringify({ entries, cooldown }),
    );
  } catch {
    /* The in-memory cache still works. */
  }
}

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
  const key = `${repo.toLowerCase()}#${number}`;
  const cache = cacheFor(store);
  const old = cache.entries.find((e) => e.key === key);
  const age = old ? Date.now() - old.checked : Infinity;
  if (old && age >= 0 && age < (old.state === "merged" ? 86400000 : 900000))
    return { state: old.state, title: old.title };
  const pending = cache.pending.get(key);
  if (pending) return pending;
  const task = refresh(store, input, cache)
    .then((result): PullStatus => {
      if (getPolicy(store.dataDir).github === false) return { state: "off" };
      if ("title" in result) {
        cache.entries = [
          { key, ...result, checked: Date.now() },
          ...cache.entries.filter((e) => e.key !== key),
        ].slice(0, 500);
        save(store, cache);
      } else if (old && result.state !== "off") {
        return { state: old.state, title: old.title, staleAt: old.checked };
      }
      return result;
    })
    .finally(() => cache.pending.delete(key));
  cache.pending.set(key, task);
  return task;
}
async function refresh(
  store: Store,
  { repo, number }: Pick<Pull, "repo" | "number">,
  cache: Cache,
): Promise<PullStatus> {
  if (waiting.length >= 32 || Date.now() < cache.cooldown) return { state: "limited" };
  if (inFlight >= 4) await new Promise<void>((resume) => waiting.push(resume));
  else inFlight++;
  try {
    if (Date.now() < cache.cooldown) return { state: "limited" };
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
        const retry = Number(response.headers.get("retry-after")) * 1000;
        cache.cooldown = Math.max(
          cache.cooldown,
          Date.now() + 60000,
          Math.min(Math.max(reset || 0, Date.now() + (retry || 0)), Date.now() + 3600000),
        );
        save(store, cache);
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
