export type AgentState = "needs_input" | "failed" | "attention" | "running" | "done";

export interface AgentStateInput {
  readonly status: "initializing" | "idle" | "running" | "error" | "closed";
  readonly requiresAttention: boolean;
  readonly attentionReason: "finished" | "error" | "permission" | null;
  readonly backgroundWork: { readonly count: number };
}

/**
 * The app's rule for one agent's state (packages/protocol/src/agent-state-bucket.ts,
 * deriveAgentStateBucket), copied because a plugin installed from Git can't import
 * @getpaseo/protocol. Keep it in step: the row's status dot comes from the same rule.
 */
export function agentState(agent: AgentStateInput): AgentState {
  if (agent.attentionReason === "permission") return "needs_input";
  // An error is a notification like a finish: once read, the agent no longer shows as failed.
  if (agent.requiresAttention && agent.attentionReason === "error") return "failed";
  if (agent.status === "running" || agent.backgroundWork.count > 0) return "running";
  if (agent.requiresAttention) return "attention";
  return "done";
}

/** The order the app's status groups list states in: what needs you first, then what's moving. */
export const AGENT_STATE_ORDER: readonly AgentState[] = ["needs_input", "failed", "attention", "running", "done"];

export interface AgentStateCount {
  readonly state: AgentState;
  readonly count: number;
}

/** Counts per state, in display order, leaving out states no agent is in. */
export function countAgentStates(states: Iterable<AgentState>): AgentStateCount[] {
  const counts = new Map<AgentState, number>();
  for (const state of states) counts.set(state, (counts.get(state) ?? 0) + 1);
  return AGENT_STATE_ORDER.flatMap((state) => {
    const count = counts.get(state) ?? 0;
    return count > 0 ? [{ state, count }] : [];
  });
}

/** The app's wording for its subagent pill, plus "done" for finished agents. */
export function agentStateLabel({ state, count }: AgentStateCount): string {
  switch (state) {
    case "needs_input":
      return count === 1 ? "1 needs input" : `${count} need input`;
    case "failed":
      return `${count} failed`;
    case "attention":
      return `${count} ready to review`;
    case "running":
      return `${count} working`;
    case "done":
      return `${count} done`;
  }
}
