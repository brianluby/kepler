// The user's permission for agents to name topics (topic governance, issue #28). App-only: the MCP
// server never imports this file, so no agent tool can change it.
import { z } from "zod";
import { readConfig, type TopicsConfig, writeTopicsConfig } from "../config.js";
import type { Store } from "../db/open.js";

export const topicSettingsInput = z.object({ agentsMayCreate: z.boolean() });
export type TopicSettingsInput = z.input<typeof topicSettingsInput>;

export function topicSettings(store: Pick<Store, "dataDir">): TopicsConfig {
  return readConfig(store.dataDir).topics;
}

export function setTopicSettings(
  store: Pick<Store, "dataDir">,
  raw: TopicSettingsInput,
): TopicsConfig {
  return writeTopicsConfig(store.dataDir, topicSettingsInput.parse(raw));
}
