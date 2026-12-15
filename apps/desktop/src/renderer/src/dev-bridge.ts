// Dev only: the renderer in a plain browser tab, talking to a real back end through
// scripts/dev-bridge.mjs. Loaded by main.tsx only when VITE_KEPLER_BRIDGE is set, which the
// packaged app never has. Answers and live changes arrive as Server-Sent Events; calls go out
// as POSTs. The app's own code sees an ordinary port.
import type { UpdateSnapshot } from "../../shared/updates";
import type { RpcClient } from "./rpc";

const NOT_HERE = "Not available in the browser preview. Use the app for this.";

const DEV_UPDATES: UpdateSnapshot = {
  current: "dev (browser)",
  mode: "install",
  state: { status: "unavailable" },
  dismissed: null,
  lastUpToDate: null,
};

/** Connects `rpc` to the bridge, and stands in for the preload's `window.kepler`. */
export async function connectBridge(base: string, rpc: RpcClient): Promise<void> {
  const info = await fetch(`${base}/info`)
    .then((r) => r.json() as Promise<{ dataDir: string }>)
    .catch(() => ({ dataDir: "" }));
  let quality: GraphicsQuality = "auto";
  // Kept for the tab's life only: the browser preview never writes config.json.
  let onboarding: Onboarding = {};
  window.kepler = {
    getGraphicsQuality: async () => quality,
    setGraphicsQuality: async (value) => {
      quality = value;
    },
    getFirstRunDone: async () => true,
    setFirstRunDone: async () => {},
    getOnboarding: async () => onboarding,
    setOnboarding: async (patch) => {
      const ticks = [
        ...new Set([...(onboarding.checklistTicks ?? []), ...(patch.checklistTicks ?? [])]),
      ];
      onboarding = { ...onboarding, ...patch, checklistTicks: ticks };
      return onboarding;
    },
    appInfo: async () => ({ version: "dev (browser)", dataDir: info.dataDir, logsDir: "" }),
    // As a development build of the app answers: it never checks for updates.
    updates: {
      get: async () => DEV_UPDATES,
      check: async () => DEV_UPDATES,
      restart: async () => {},
      download: async () => {},
      dismiss: async () => {},
      onChange: () => () => {},
    },
    pickHandoffPath: () => Promise.reject(new Error(NOT_HERE)),
    pickFolder: () => Promise.reject(new Error(NOT_HERE)),
    pickClaudeExe: () => Promise.reject(new Error(NOT_HERE)),
    openFolder: () => Promise.reject(new Error(NOT_HERE)),
    openDocument: () => Promise.reject(new Error(NOT_HERE)),
  } satisfies Window["kepler"];

  const events = new EventSource(`${base}/events`);
  // Each (re)connection is a new host port: attach it, so calls left on the old one fail and
  // the screen refetches, as after a back-end restart in the app.
  events.addEventListener("hello", (e) => {
    const { id } = JSON.parse((e as MessageEvent<string>).data) as { id: string };
    const port = {
      onmessage: null as ((e: MessageEvent) => void) | null,
      postMessage(message: unknown) {
        void fetch(`${base}/rpc?client=${id}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(message),
        });
      },
    };
    events.onmessage = (e) =>
      port.onmessage?.(new MessageEvent("message", { data: JSON.parse(e.data) }));
    rpc.attach(port as unknown as MessagePort);
  });
}
