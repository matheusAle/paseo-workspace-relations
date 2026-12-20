import { describe, expect, it } from "vitest";
import {
  agentState,
  agentStateLabel,
  countAgentStates,
  countWorkspaceTabStates,
  type AgentStateInput,
  type WorkspaceAgent,
} from "./agent-states";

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

  it("calls a running turn working, even with background work", () => {
    expect(agentState(agent({ status: "running" }))).toBe("running");
    expect(agentState(agent({ status: "running", backgroundWork: { count: 2 } }))).toBe("running");
  });

  it("calls background work left after the turn waiting", () => {
    expect(agentState(agent({ status: "idle", backgroundWork: { count: 2 } }))).toBe("waiting");
  });

  it("shows an unread finish as ready to review, and a read one as done", () => {
    expect(agentState(agent({ requiresAttention: true, attentionReason: "finished" }))).toBe("attention");
    expect(agentState(agent())).toBe("done");
  });
});

describe("countAgentStates", () => {
  it("counts each state in the app's order and drops empty ones", () => {
    expect(countAgentStates(["waiting", "running", "done", "needs_input", "running", "attention"])).toEqual([
      { state: "needs_input", count: 1 },
      { state: "attention", count: 1 },
      { state: "running", count: 2 },
      { state: "waiting", count: 1 },
      { state: "done", count: 1 },
    ]);
    expect(countAgentStates([])).toEqual([]);
  });
});

describe("countWorkspaceTabStates", () => {
  const tab = (key: string, workspaceKey: string, overrides: Partial<WorkspaceAgent> = {}): WorkspaceAgent => ({
    key,
    workspaceKey,
    parentKey: null,
    background: false,
    state: "done",
    ...overrides,
  });

  it("counts only a workspace's own tabs, leaving out sub-agents and background helpers", () => {
    const counts = countWorkspaceTabStates([
      tab("lead", "w1", { state: "running" }),
      tab("second", "w1", { state: "done" }),
      tab("subagent", "w1", { parentKey: "lead", state: "running" }),
      tab("helper", "w1", { background: true, state: "running" }),
    ]);
    expect(counts.get("w1")).toEqual([
      { state: "running", count: 1 },
      { state: "done", count: 1 },
    ]);
  });

  it("counts a workspace's first agent as its tab when its parent works in another workspace", () => {
    const counts = countWorkspaceTabStates([
      tab("parent", "w1", { state: "waiting" }),
      tab("child-lead", "w2", { parentKey: "parent", state: "running" }),
    ]);
    expect(counts.get("w1")).toEqual([{ state: "waiting", count: 1 }]);
    expect(counts.get("w2")).toEqual([{ state: "running", count: 1 }]);
  });

  it("treats an agent whose parent can't be found as a sub-agent, as the app does", () => {
    const counts = countWorkspaceTabStates([tab("orphan", "w1", { parentKey: "archived" })]);
    expect(counts.has("w1")).toBe(false);
  });
});

describe("agentStateLabel", () => {
  it("uses the app's wording", () => {
    expect(agentStateLabel({ state: "needs_input", count: 1 })).toBe("1 needs input");
    expect(agentStateLabel({ state: "needs_input", count: 3 })).toBe("3 need input");
    expect(agentStateLabel({ state: "running", count: 2 })).toBe("2 working");
    expect(agentStateLabel({ state: "waiting", count: 2 })).toBe("2 waiting");
    expect(agentStateLabel({ state: "attention", count: 1 })).toBe("1 ready to review");
    expect(agentStateLabel({ state: "failed", count: 1 })).toBe("1 failed");
    expect(agentStateLabel({ state: "done", count: 4 })).toBe("4 done");
  });
});
