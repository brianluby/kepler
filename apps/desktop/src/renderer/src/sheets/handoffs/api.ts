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
  });
}
export const labels = {
  draft: "Draft",
  open: "Open",
  in_progress: "In progress",
  completed: "Completed",
  archived: "Archived",
};
export const date = (ts: string) =>
  new Date(ts).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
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
