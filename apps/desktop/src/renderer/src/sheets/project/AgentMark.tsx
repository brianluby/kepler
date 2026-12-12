import { AGENT_INFO, CONFIG_AGENTS, type ConfigAgent } from "../../data/agents";
import { AGENT_NAME, type Agent } from "../project-stats";
import styles from "./tabs.module.css";

/**
 * The colour token each agent is drawn in on this page (space spec §10.2, agents). The agreed
 * colours cover the Claude apps, Codex and You; the other coding agents share the chart's "Other
 * agents" band, a neutral text tone, so no new colour is added for them.
 */
export const AGENT_COLOR: Record<Agent | "other", string> = {
  "claude-code": "var(--agent-claude-code)",
  "claude-desktop": "var(--agent-claude-desktop)",
  codex: "var(--agent-codex)",
  ...(Object.fromEntries(CONFIG_AGENTS.map((a) => [a, "var(--text-secondary)"])) as Record<
    ConfigAgent,
    string
  >),
  you: "var(--agent-you)",
  other: "var(--text-secondary)",
};

/**
 * An agent's mark: its official mark (the Claude spark for both Claude clients), a person for You,
 * or a letter monogram for an agent without one. Decorative, since the agent's name is always
 * written beside it.
 */
export function AgentMark({
  agent,
  size = 16,
  tile = false,
}: {
  agent: Agent;
  size?: number;
  /** In a small square tile, as in the agents table and the sessions rail. */
  tile?: boolean;
}) {
  // Both Claude clients draw the Claude mark in Claude's orange (Desktop's peach is for the chart
  // only, to tell the two apart); every other mark is white, as their brands are black and white
  // or would otherwise bring a new colour.
  const color =
    agent === "claude-code" || agent === "claude-desktop"
      ? AGENT_COLOR["claude-code"]
      : agent === "you"
        ? AGENT_COLOR.you
        : "var(--text)";
  const path = agent === "you" ? null : AGENT_INFO[agent].mark;
  const glyph =
    agent === "you" ? (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="8.5" r="4" />
        <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
      </svg>
    ) : path ? (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d={path} />
      </svg>
    ) : (
      <Monogram name={AGENT_NAME[agent]} size={size} />
    );
  return (
    <span
      className={tile ? styles.markTile : styles.mark}
      style={{ color }}
      title={tile ? undefined : AGENT_NAME[agent]}
    >
      {glyph}
    </span>
  );
}

/** The first letter of an agent's name, for one with no mark Kepler may draw. */
export function Monogram({ name, size }: { name: string; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <text
        x="12"
        y="12"
        textAnchor="middle"
        dominantBaseline="central"
        fill="currentColor"
        fontSize="15"
        fontWeight="600"
      >
        {name.slice(0, 1).toUpperCase()}
      </text>
    </svg>
  );
}
