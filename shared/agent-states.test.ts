import { describe, expect, it } from "vitest";
import { agentState, agentStateLabel, countAgentStates, type AgentStateInput } from "./agent-states";

const agent = (overrides: Partial<AgentStateInput> = {}): AgentStateInput => ({
  status: "idle",
  requiresAttention: false,
  attentionReason: null,
  backgroundWork: { count: 0 },
  ...overrides,
});

describe("agentState", () => {
  it("puts a pending permission ahead of everything, even while running", () => {
    expect(agentState(agent({ status: "running", attentionReason: "permission", requiresAttention: true }))).toBe(
      "needs_input",
    );
  });

  it("shows an unread error as failed, and a read one as done", () => {
    expect(agentState(agent({ status: "error", requiresAttention: true, attentionReason: "error" }))).toBe("failed");
    expect(agentState(agent({ status: "error" }))).toBe("done");
  });

  it("counts background work left running as working", () => {
    expect(agentState(agent({ status: "running" }))).toBe("running");
    expect(agentState(agent({ status: "idle", backgroundWork: { count: 2 } }))).toBe("running");
  });

  it("shows an unread finish as ready to review, and a read one as done", () => {
    expect(agentState(agent({ requiresAttention: true, attentionReason: "finished" }))).toBe("attention");
    expect(agentState(agent())).toBe("done");
  });
});

describe("countAgentStates", () => {
  it("counts each state in the app's order and drops empty ones", () => {
    expect(countAgentStates(["running", "done", "needs_input", "running", "attention"])).toEqual([
      { state: "needs_input", count: 1 },
      { state: "attention", count: 1 },
      { state: "running", count: 2 },
      { state: "done", count: 1 },
    ]);
    expect(countAgentStates([])).toEqual([]);
  });
});

describe("agentStateLabel", () => {
  it("uses the app's wording", () => {
    expect(agentStateLabel({ state: "needs_input", count: 1 })).toBe("1 needs input");
    expect(agentStateLabel({ state: "needs_input", count: 3 })).toBe("3 need input");
    expect(agentStateLabel({ state: "running", count: 2 })).toBe("2 working");
    expect(agentStateLabel({ state: "attention", count: 1 })).toBe("1 ready to review");
    expect(agentStateLabel({ state: "failed", count: 1 })).toBe("1 failed");
    expect(agentStateLabel({ state: "done", count: 4 })).toBe("4 done");
  });
});
