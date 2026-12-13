import type { ConnectClient } from "@kepler/backend/protocol";
import { AGENT_INFO } from "../../data/agents";
import { Monogram } from "../project/AgentMark";

/**
 * An agent's mark in the text colour around it (currentColor), never a brand colour: the mark from
 * the agent table, or the first letter of its name for one without a mark. Decorative: the agent's
 * name is always written beside it or in the control's label.
 */
export function AgentGlyph({ client, size = 14 }: { client: ConnectClient; size?: number }) {
  const { mark, name } = AGENT_INFO[client];
  return mark ? (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      style={{ flex: "none" }}
    >
      <path d={mark} />
    </svg>
  ) : (
    <Monogram name={name} size={size} />
  );
}
