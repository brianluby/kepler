import type { HandoffRequest } from "@kepler/backend/protocol";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createQueryClient } from "../src/renderer/src/data/queries";
import { claims } from "../src/renderer/src/sheets/handoffs/api";
import { HandoffsSheet } from "../src/renderer/src/sheets/handoffs/HandoffsSheet";
import { Permissions } from "../src/renderer/src/sheets/handoffs/Permissions";
import { AppStateProvider } from "../src/renderer/src/state/AppStateProvider";
import { initialState } from "../src/renderer/src/state/app-state";

const host = vi.hoisted(() => vi.fn<(params: HandoffRequest) => unknown>());
vi.mock("../src/renderer/src/host", () => ({
  rpc: {
    call: async (method: string, params: HandoffRequest & { include_archived?: boolean }) => {
      if (method === "listMemoryRows") return [];
      if (method === "listSkills") return { skills: [], nextOffset: null };
      if (method === "listProjects")
        return [
          { id: "p", name: "Garden", memoryCount: 3, color: "sage" },
          ...(params.include_archived ? [{ id: "old", name: "Shed", archived: true }] : []),
        ];
      return host(params);
    },
    onChanges: () => () => {},
    onReconnect: () => () => {},
  },
}));
afterEach(() => {
  cleanup();
  claims.clear();
  host.mockReset();
});
function show(settings = false) {
  const client = createQueryClient();
  render(
    <QueryClientProvider client={client}>
      <AppStateProvider initial={{ ...initialState(true, true), sheet: "handoffs" }}>
        {settings ? <Permissions /> : <HandoffsSheet />}
      </AppStateProvider>
    </QueryClientProvider>,
  );
  return client;
}
const active = {
  id: "a",
  title: "Plan beds",
  status: "in_progress",
  revision: 2,
  claimant: { agent: "You", connection: "desktop" },
  origin: { agent: "Editor" },
  tasks: [],
  total: 0,
  ownsClaim: true,
};
it.each(["Edit", "Create successor"])(
  "keeps unsaved changes after a list reorder during %s",
  async (action) => {
    const first = action === "Edit" ? { ...active, status: "draft", ownsClaim: false } : active;
    if (first.ownsClaim) claims.set(first.id, "held");
    let items = [first];
    host.mockImplementation((p) =>
      p.action === "list" ? { items, total: items.length, next_offset: null } : first,
    );
    const client = show();
    fireEvent.click(await screen.findByRole("button", { name: action }, { timeout: 10000 }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Unsaved changes" } });
    items = [{ ...first, id: "b", title: "Newer entry" }, first];
    await client.invalidateQueries({ queryKey: ["handoffs"] });
    expect(await screen.findByText("Newer entry")).toBeTruthy();
    expect(screen.getByDisplayValue("Unsaved changes")).toBeTruthy();
  },
);
it("recovers a restored claim when the revision and desktop claimant are unchanged", async () => {
  claims.set(active.id, "held");
  let restored = false;
  host.mockImplementation((p) =>
    p.action === "list"
      ? { items: [active], total: 1, next_offset: null }
      : { ...active, ownsClaim: !restored && p.action === "get" && p.input.claim_token === "held" },
  );
  const client = show();
  expect(await screen.findByRole("button", { name: "Release" })).toBeTruthy();
  restored = true;
  await client.invalidateQueries({ queryKey: ["handoffs"] });
  expect(await screen.findByRole("button", { name: "Force release" })).toBeTruthy();
  expect(claims.has(active.id)).toBe(false);
});
it("shows an archived project restriction and allows revocation", async () => {
  const connection = {
    name: "Editor",
    id: "12345678",
    all: false,
    general: false,
    projects: ["old"],
    grants: [],
  };
  host.mockImplementation((p) =>
    p.action === "policy"
      ? { connections: [connection], hours: 24, restricted: true, revision: "test" }
      : [],
  );
  show(true);
  fireEvent.click(await screen.findByText(/Editor .*Shed \(archived\)/));
  const checkbox = screen.getByLabelText("Shed (archived)") as HTMLInputElement;
  expect(checkbox.checked).toBe(true);
  fireEvent.click(checkbox);
  expect(screen.getByText(/Editor .*No access/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Save permissions" }));
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByText("Save permissions"));
  await waitFor(() =>
    expect(host).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "savePolicy",
        input: expect.objectContaining({ connections: [{ ...connection, projects: [] }] }),
      }),
    ),
  );
});
it("shows loading, failure, retry and an empty list", async () => {
  let reject: (e: Error) => void = () => {};
  const pending = new Promise((_, fail) => {
    reject = fail;
  });
  host.mockReturnValueOnce(pending).mockReturnValue({ items: [], total: 0, next_offset: null });
  show();
  expect(screen.getByText("Loading handoffs…")).toBeTruthy();
  reject(Error("Cannot read this store"));
  expect(await screen.findByRole("alert")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("No handoffs yet")).toBeTruthy();
});
it("keeps inaccessible memory bodies out of the reader and requests the selected scope", async () => {
  const d = {
    id: "a",
    title: "Plan beds",
    objective: "Choose plants",
    status: "open",
    origin: { agent: "Author", platform: "Other" },
    resources: [{ type: "memory", id: "m", state: "unavailable" }],
    memories: ["m"],
    tasks: [],
    attachment_ids: [],
    total: 0,
    revision: 1,
  };
  host.mockImplementation((p) =>
    p.action === "list" ? { items: [d], total: 1, next_offset: null } : d,
  );
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Context" }));
  expect(await screen.findByText("Unavailable memory")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Read" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Garden" }));
  await waitFor(() =>
    expect(host).toHaveBeenCalledWith(
      expect.objectContaining({ action: "list", input: expect.objectContaining({ project: "p" }) }),
    ),
  );
});
it("warns before restricting a connection and defaults the confirmation to Cancel", async () => {
  host.mockImplementation((p) =>
    p.action === "policy"
      ? {
          hours: 24,
          connections: [
            { name: "Editor", all: true, projects: [], general: true, grants: [], id: "12345678" },
          ],
          restricted: false,
          revision: "test",
        }
      : [],
  );
  show(true);
  fireEvent.click(await screen.findByText(/Editor \/ 12345678/));
  fireEvent.click(screen.getByLabelText("All projects and General"));
  fireEvent.click(screen.getByLabelText("Garden"));
  fireEvent.click(screen.getByRole("button", { name: "Save permissions" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog.textContent).toContain("reconnect");
  expect(document.activeElement).toBe(within(dialog).getByText("Cancel"));
  fireEvent.click(within(dialog).getByText("Save permissions"));
  await waitFor(() =>
    expect(host).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "savePolicy",
        input: expect.objectContaining({
          connections: [expect.objectContaining({ projects: ["p"], general: false, all: false })],
        }),
      }),
    ),
  );
});

it("shares live PR data across independent links and keeps status separate from work progress", async () => {
  const pull = {
    repo: "owner/repo",
    number: "37",
    href: "https://github.com/owner/repo/pull/37",
    index: 0,
  };
  const d = {
    ...active,
    project_id: "p",
    status: "open",
    pulls: [pull],
    pull_requests: [pull.href],
    tasks: [{ id: "t", text: "Check focus", done: false }],
    total: 1,
    done: 0,
  };
  host.mockImplementation((p) =>
    p.action === "list"
      ? {
          items: [d],
          total: 1,
          next_offset: null,
          counts: [{ project_id: "p", count: 1, status: "open" }],
        }
      : p.action === "pullStatus"
        ? { state: "merged", title: "Improve keyboard access" }
        : d,
  );
  show();
  await waitFor(() =>
    expect(screen.getAllByRole("link", { name: /#37 .*Merged/ })).toHaveLength(2),
  );
  expect(screen.getByText("0 of 1")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Garden" }).textContent).toMatch(/Garden1/);
  fireEvent.click(screen.getByRole("button", { name: "Changes" }));
  const detail = screen.getByText("Improve keyboard access").closest("a");
  expect(detail?.getAttribute("href")).toBe(pull.href);
  expect(detail?.getAttribute("target")).toBe("_blank");
  expect(host.mock.calls.filter(([p]) => p.action === "pullStatus")).toHaveLength(1);
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "Filter by status" })).getByText("Open"),
  );
  await waitFor(() =>
    expect(host).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "list",
        input: expect.objectContaining({ status: "open" }),
      }),
    ),
  );
});
it("saves the desktop GitHub preference without changing connection permissions", async () => {
  const policy = { hours: 24, restricted: false, revision: "v1", connections: [] };
  host.mockImplementation((p) => (p.action === "policy" ? policy : []));
  show(true);
  fireEvent.click(await screen.findByRole("checkbox", { name: /Refresh public PR status/ }));
  fireEvent.click(screen.getByRole("button", { name: "Save permissions" }));
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByText("Save permissions"));
  await waitFor(() =>
    expect(host).toHaveBeenCalledWith({
      action: "savePolicy",
      input: { ...policy, github: false },
    }),
  );
});
it("accepts PR links in the handoff editor without fetching them before saving", async () => {
  host.mockImplementation((p) =>
    p.action === "list" ? { items: [], total: 0, next_offset: null } : { id: "x" },
  );
  show();
  fireEvent.click(await screen.findByRole("button", { name: "New handoff" }));
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Review changes" } });
  fireEvent.change(screen.getByLabelText("Objective"), { target: { value: "Check focus" } });
  fireEvent.click(screen.getByText("Pull requests"));
  fireEvent.change(screen.getByLabelText("Pull requests"), {
    target: { value: "owner/repo#1\nowner/repo#2" },
  });
  expect(host.mock.calls.some(([p]) => p.action === "pullStatus")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  await waitFor(() =>
    expect(host).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "create",
        input: expect.objectContaining({ pull_requests: ["owner/repo#1", "owner/repo#2"] }),
      }),
    ),
  );
});

it("hides finished work without changing task counts or sending a write", async () => {
  const d = {
    ...active,
    status: "open",
    done: 1,
    total: 2,
    tasks: [
      { id: "1", text: "Done task", done: true },
      { id: "2", text: "Next task", done: false },
    ],
    next_steps: ["Check results"],
  };
  host.mockImplementation((p) =>
    p.action === "list" ? { items: [d], total: 1, next_offset: null } : d,
  );
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Hide completed" }));
  expect(screen.queryByText("Done task")).toBeNull();
  expect(screen.getByText("Next task")).toBeTruthy();
  expect(screen.getByText("1 of 2")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show completed" }));
  expect(screen.getByText("Done task")).toBeTruthy();
  expect(host.mock.calls.every(([p]) => p.action === "get" || p.action === "list")).toBe(true);
});
it("keeps file paths, commit notes and outstanding checks accessible", async () => {
  const d = {
    ...active,
    status: "open",
    branch: "work",
    commits: ["d123abc — Fix list", "Notes without a hash"],
    files: [{ path: "src/Reader.tsx", change: "modified" }],
    unverified: ["Keyboard test"],
    tests: [{ name: "Components", result: "passed" }],
  };
  host.mockImplementation((p) =>
    p.action === "list" ? { items: [d], total: 1, next_offset: null } : d,
  );
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Changes" }));
  expect(screen.getByTitle("src/Reader.tsx").textContent).toBe("src/Reader.tsx");
  expect(screen.getByText("d123abc").textContent).toBe("d123abc");
  expect(screen.getByText("Notes without a hash")).toBeTruthy();
  expect(screen.getByText("Keyboard test")).toBeTruthy();
  expect(screen.getByText("Components")).toBeTruthy();
  const search = screen.getByRole("textbox", { name: "Search handoffs" });
  fireEvent.change(search, { target: { value: "Work" } });
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect((search as HTMLInputElement).value).toBe("");
  expect(document.activeElement).toBe(search);
});

it("uses the project system artwork and preserves all task fields when working from a filtered list", async () => {
  const tasks = [
    { id: "a", text: "Review editor", done: true, details: "Verified on Windows." },
    {
      id: "b",
      text: "Check keyboard focus",
      done: false,
      details: "Use Escape after opening the file.",
      verify: "Enter should reopen it.",
    },
  ];
  const d = { ...active, status: "draft", tasks, total: 2, done: 1 };
  host.mockImplementation((p) =>
    p.action === "list" ? { items: [d], total: 1, next_offset: null } : d,
  );
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Tasks" }));
  const nav = within(screen.getByRole("navigation", { name: "Filter by project" }));
  expect(
    nav.getByRole("button", { name: "General" }).querySelector('svg[data-star="cloud"]'),
  ).toBeTruthy();
  expect(
    nav
      .getByRole("button", { name: "Garden" })
      .querySelector('svg[data-star="blue"][data-orbit="sage"]'),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /^Remaining 1/ }));
  expect(screen.queryByText("Review editor")).toBeNull();
  expect(screen.getByText("Enter should reopen it.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Check keyboard focus" }));
  expect(
    screen.getByRole("button", { name: "Check keyboard focus" }).getAttribute("aria-expanded"),
  ).toBe("false");
  expect(host.mock.calls.every(([p]) => p.action === "get" || p.action === "list")).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: "Check keyboard focus" }));
  await waitFor(() =>
    expect(host).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "update",
        input: expect.objectContaining({
          patch: { tasks: [tasks[0], { ...tasks[1], done: true }] },
        }),
      }),
    ),
  );
});
