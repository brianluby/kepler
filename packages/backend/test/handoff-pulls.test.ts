import { afterEach, expect, it, vi } from "vitest";
import { getPolicy, savePolicy } from "../src/handoffs/access.js";
import { githubPulls, pullStatus } from "../src/ops-app-only/handoff-pulls.js";
import { handoff } from "../src/ops-app-only/handoffs.js";
import { outboundLog } from "../src/ops-app-only/import.js";
import { freshStore } from "./helpers.js";

afterEach(() => vi.unstubAllGlobals());
const ref = { repo: "owner/repo", number: "12" };
it("recognises GitHub PRs without interpolating untrusted addresses", () => {
  const p = githubPulls({
    repository: "https://github.com/owner/repo.git",
    pull_requests: [
      "#12",
      "owner/repo#12",
      "https://github.com/owner/repo/pull/12/files?foo=secret#bar",
      "https://github.com.evil.com/owner/repo/pull/12",
      "https://github.com/owner/../pull/12",
      "https://evil@github.com/owner/repo/pull/12",
      "https://github.com/owner/repo/pull/3%2f4",
      "Just a note",
    ],
  });
  expect(p).toEqual(
    [0, 1, 2].map((index) => ({ ...ref, index, href: "https://github.com/owner/repo/pull/12" })),
  );
});
it("keeps the list lightweight, filtered and offline and pins PRs to the current revision", async () => {
  const store = freshStore(),
    fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const record = await handoff(store, {
    action: "create",
    input: {
      general: true,
      title: "Keyboard",
      objective: "Check focus",
      pull_requests: ["owner/repo#12"],
      status: "draft",
    },
  });
  const page = await handoff(store, { action: "list", input: { query: "FOCUS" } });
  expect(page).toMatchObject({
    items: [{ pulls: [ref] }],
    counts: [{ status: "draft", count: 1, project_id: null }],
  });
  if (!("id" in record)) throw Error();
  await handoff(store, {
    action: "update",
    input: { id: record.id, expected_version: 1, patch: { pull_requests: [] } },
  });
  expect(await handoff(store, { action: "list", input: {} })).toMatchObject({
    items: [{ pulls: [] }],
  });
  expect(await handoff(store, { action: "list", input: { query: "not found" } })).toMatchObject({
    items: [],
    counts: [],
  });
  expect(fetch).not.toHaveBeenCalled();
});
it.each([
  ["open", false, false, "open"],
  ["open", true, false, "draft"],
  ["closed", true, false, "closed"],
  ["closed", false, true, "merged"],
] as const)(
  "reads %s (draft %s, merged %s) through the fixed public endpoint",
  async (state, draft, merged, expected) => {
    const store = freshStore(),
      fetch = vi.fn(async () =>
        Response.json({ state, draft, merged, title: "Focus", body: "sensitive", user: {} }),
      );
    vi.stubGlobal("fetch", fetch);
    expect(await pullStatus(store, ref)).toEqual({ state: expected, title: "Focus" });
    expect(fetch).toHaveBeenCalledWith(
      "https://api.github.com/repos/owner/repo/pulls/12",
      expect.objectContaining({ credentials: "omit", redirect: "error" }),
    );
    expect(outboundLog(store)).toMatchObject([
      { text: "Public GitHub pull request status for Handoffs" },
    ]);
  },
);
it("rejects crafted requests, handles offline and private repositories, and respects disabled status", async () => {
  const store = freshStore(),
    fetch = vi
      .fn()
      .mockRejectedValueOnce(Error())
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", fetch);
  for (const repo of ["owner/..", "a/../b", "o/r?token=a", "o%2fr", "foo@localhost:443/r"])
    expect((await pullStatus(store, { ...ref, repo })).state).toBe("unknown");
  expect(fetch).not.toHaveBeenCalled();
  expect((await pullStatus(store, ref)).state).toBe("unknown");
  expect((await pullStatus(store, ref)).state).toBe("unknown");
  savePolicy(store.dataDir, { ...getPolicy(store.dataDir), github: false });
  expect((await pullStatus(store, ref)).state).toBe("off");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("shares requests, persists colors across restarts and backs off after rate limits", async () => {
  const store = freshStore();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ state: "open", merged: false, title: "Review" }))
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "retry-after": "120" } }))
    .mockResolvedValueOnce(Response.json({ state: "closed", merged: true, title: "Merged" }));
  vi.stubGlobal("fetch", fetch);
  const time = vi.spyOn(Date, "now");
  const start = Date.now();
  try {
    time.mockReturnValue(start);
    await Promise.all([pullStatus(store, ref), pullStatus(store, { ...ref, repo: "Owner/Repo" })]);
    const restart = () => ({ ...store });
    expect((await pullStatus(restart(), ref)).state).toBe("open");
    expect(fetch).toHaveBeenCalledTimes(1);
    time.mockReturnValue(start + 16 * 60000);
    expect(await pullStatus(store, ref)).toMatchObject({ state: "open", staleAt: start });
    time.mockReturnValue(start + 17 * 60000);
    expect((await pullStatus(restart(), ref)).state).toBe("open");
    expect(fetch).toHaveBeenCalledTimes(2);
    time.mockReturnValue(start + 19 * 60000);
    expect((await pullStatus(store, ref)).state).toBe("merged");
    time.mockReturnValue(start + 3600000);
    expect((await pullStatus(store, ref)).state).toBe("merged");
    savePolicy(store.dataDir, { ...getPolicy(store.dataDir), github: false });
    expect((await pullStatus(store, ref)).state).toBe("off");
    expect(fetch).toHaveBeenCalledTimes(3);
  } finally {
    time.mockRestore();
  }
});
