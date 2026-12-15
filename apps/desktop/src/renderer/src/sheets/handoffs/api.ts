import type { HandoffInputs, HandoffRequest, HandoffResults } from "@kepler/backend/protocol";
import { useQuery } from "@tanstack/react-query";
import { rpc } from "../../host";
export function request<K extends keyof HandoffInputs>(
  action: K,
  input: HandoffInputs[K],
): Promise<HandoffResults[K]> {
  return rpc.call("handoff", { action, input } as HandoffRequest) as Promise<HandoffResults[K]>;
}
export function useHandoffs<K extends keyof HandoffInputs>(
  action: K,
  input: HandoffInputs[K],
  enabled = true,
) {
  return useQuery({
    queryKey: ["handoffs", action, input],
    queryFn: () => request(action, input),
    enabled,
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: action === "attachment_get" ? 15000 : false,
    gcTime: action === "attachment_get" ? 0 : undefined,
  });
}
export const labels = {
  draft: "Draft",
  open: "Open",
  in_progress: "In progress",
  completed: "Completed",
  archived: "Archived",
};
export function date(ts: string) {
  if (!Number.isFinite(Date.parse(ts))) return "Unknown";
  return new Date(ts).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// All rows share the sheet's clock. A pending takeover must never round down to "now".
export function relativeTime(
  ts: string,
  now: number,
  mode: "compact" | "past" | "deadline" = "past",
) {
  const delta = mode === "deadline" ? Date.parse(ts) - now : now - Date.parse(ts);
  if (!Number.isFinite(delta)) return "Unknown";
  const minutes = delta / 60000;
  if (minutes < 1) return mode === "deadline" ? "in <1m" : "now";
  const [unit, scale] =
    minutes < 60
      ? (["m", 1] as const)
      : minutes < 1440
        ? (["h", 60] as const)
        : (["d", 1440] as const);
  if (mode === "deadline") return `in ${Math.ceil(minutes / scale)}${unit}`;
  return `${Math.floor(minutes / scale)}${unit}${mode === "compact" ? "" : " ago"}`;
}
export const message = (e: unknown) =>
  e instanceof Error ? e.message : "Unable to load this handoff.";
export const claims = new Map<string, string>();

export function useHandoff(id?: string) {
  return useQuery({
    queryKey: ["handoffs", "get", { id }],
    enabled: !!id,
    staleTime: 0,
    retry: false,
    refetchOnMount: "always",
    queryFn: async () => {
      // A restore can invalidate possession without changing the revision or claimant.
      // Keep the secret out of query keys, and never discard a newer claim on a late read.
      if (!id) throw Error("Missing handoff ID.");
      const token = claims.get(id);
      const detail = await request("get", { id, claim_token: token });
      if (token && !detail.ownsClaim && claims.get(id) === token) claims.delete(id);
      return detail;
    },
  });
}
