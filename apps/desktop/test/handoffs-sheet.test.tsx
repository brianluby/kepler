import type { HandoffRequest } from "@kepler/backend/protocol";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createQueryClient } from "../src/renderer/src/data/queries";
import { HandoffsSheet } from "../src/renderer/src/sheets/handoffs/HandoffsSheet";
import { Permissions } from "../src/renderer/src/sheets/handoffs/Permissions";
import { AppStateProvider } from "../src/renderer/src/state/AppStateProvider";
import { initialState } from "../src/renderer/src/state/app-state";

const host = vi.hoisted(() => vi.fn<(params: HandoffRequest) => unknown>());
vi.mock("../src/renderer/src/host", () => ({
  rpc: {
    call: async (method: string, params: HandoffRequest) =>
      method === "listProjects" ? [{ id: "p", name: "Garden" }] : host(params),
    onChanges: () => () => {},
    onReconnect: () => () => {},
  },
}));
afterEach(() => {
  cleanup();
  host.mockReset();
});
function show(settings = false) {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <AppStateProvider initial={{ ...initialState(true, true), sheet: "handoffs" }}>
        {settings ? <Permissions /> : <HandoffsSheet />}
      </AppStateProvider>
    </QueryClientProvider>,
  );
}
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
