export type AgentState = "needs_input" | "failed" | "attention" | "running" | "waiting" | "done";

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
 *
 * Running is a turn in progress. Waiting is no turn but something still pending; the app counts
 * the agent's `waitingOn`, which plugin snapshots don't carry, so this uses the app's own
 * fallback for daemons without it: the agent's background work.
 */
export function agentState(agent: AgentStateInput): AgentState {
  if (agent.attentionReason === "permission") return "needs_input";
  // An error is a notification like a finish: once read, the agent no longer shows as failed.
  if (agent.requiresAttention && agent.attentionReason === "error") return "failed";
  if (agent.status === "running") return "running";
  if (agent.backgroundWork.count > 0) return "waiting";
  if (agent.requiresAttention) return "attention";
  return "done";
}

/** The order the app's status groups list states in: what needs you first, then what's moving. */
export const AGENT_STATE_ORDER: readonly AgentState[] = [
  "needs_input",
  "failed",
  "attention",
  "running",
  "waiting",
  "done",
];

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

export interface WorkspaceAgent {
  readonly key: string;
  readonly workspaceKey: string;
  readonly parentKey: string | null;
  /** A helper hidden from tabs, lists and attention. */
  readonly background: boolean;
  readonly state: AgentState;
}

/**
 * Each workspace's own tabs, counted by state. A sub-agent shows in its parent's subagent track,
 * not as a tab, so it is left out. The app's rule (packages/app/src/subagents/
 * workspace-root-policy.ts): an agent is a tab when it has no parent, or its parent works in
 * another workspace, as the first agent of a workspace another agent created does. A parent that
 * can't be found makes the agent a sub-agent, as in the app.
 */
export function countWorkspaceTabStates(agents: readonly WorkspaceAgent[]): Map<string, AgentStateCount[]> {
  const workspaceOf = new Map(agents.map((agent) => [agent.key, agent.workspaceKey] as const));
  const states = new Map<string, AgentState[]>();
  for (const agent of agents) {
    if (agent.background) continue;
    if (agent.parentKey !== null) {
      const parentWorkspace = workspaceOf.get(agent.parentKey);
      if (!parentWorkspace || parentWorkspace === agent.workspaceKey) continue;
    }
    const list = states.get(agent.workspaceKey);
    if (list) list.push(agent.state);
    else states.set(agent.workspaceKey, [agent.state]);
  }
  return new Map([...states].map(([workspaceKey, list]) => [workspaceKey, countAgentStates(list)] as const));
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
    case "waiting":
      return `${count} waiting`;
    case "done":
      return `${count} done`;
  }
}
