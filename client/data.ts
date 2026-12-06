import { useEffect, useMemo, useState } from "react";
import { getPaseoClient, useAgents, useHosts, useWorkspaces, type WorkspaceRef } from "@getpaseo/plugin/client";
import { agentState, countAgentStates, type AgentState, type AgentStateCount } from "../shared/agent-states";
import { hostWorkspaceKey, useRecordedParents, type PaseoWorkspace } from "./workspace-store";

export { useWorkspaceDescriptor, type PaseoWorkspace } from "./workspace-store";

const ROOT = "__root__";

export function useOnlineHostIds(): string[] {
  const hosts = useHosts();
  const joined = hosts
    .filter((host) => host.status === "online")
    .map((host) => host.serverId)
    .join("\u0000");
  return useMemo(() => (joined ? joined.split("\u0000") : []), [joined]);
}

/**
 * Workspace key -> parent workspace key. The workspace's recorded creator wins; otherwise fall back
 * to its parent agent's workspace, found with two grouped queries standing in for a bulk read.
 */
export function useParentWorkspaces(): ReadonlyMap<string, string> {
  const recorded = useRecordedParents();
  const allWorkspaces = useWorkspaces();
  const byParentAgent = useWorkspaces({
    groupBy: (workspace) => workspace.parentAgent?.key ?? ROOT,
  });
  const agentsByWorkspace = useAgents({ groupBy: (agent) => agent.workspace.key });

  return useMemo(() => {
    const keyOf = new Map<string, string>();
    for (const ref of allWorkspaces) keyOf.set(hostWorkspaceKey(ref.hostId, ref.id), ref.key);

    const parentOf = new Map<string, string>();
    const workspaceOfAgent = new Map<string, string>();
    for (const group of agentsByWorkspace) {
      for (const agent of group.items) workspaceOfAgent.set(agent.key, group.key);
    }
    for (const group of byParentAgent) {
      if (group.key === ROOT) continue;
      const parentWorkspace = workspaceOfAgent.get(group.key);
      if (!parentWorkspace) continue;
      for (const workspace of group.items) {
        if (workspace.key !== parentWorkspace) parentOf.set(workspace.key, parentWorkspace);
      }
    }
    for (const ref of allWorkspaces) {
      const parentId = recorded.get(hostWorkspaceKey(ref.hostId, ref.id));
      const parentKey = parentId ? keyOf.get(hostWorkspaceKey(ref.hostId, parentId)) : undefined;
      if (parentKey && parentKey !== ref.key) parentOf.set(ref.key, parentKey);
    }
    return parentOf;
  }, [recorded, allWorkspaces, byParentAgent, agentsByWorkspace]);
}

/**
 * How many of a workspace's agents are in each state. Background helpers are left out, as the
 * app leaves them out of attention. Grouping by state keeps the result's identity while the
 * counts stay the same, so the row only re-renders when they change.
 */
export function useAgentStateCounts(workspaceRef: WorkspaceRef): AgentStateCount[] {
  const groups = useAgents({
    where: (agent) => agent.workspace.key === workspaceRef.key && !agent.background,
    groupBy: (agent) => agentState(agent),
  });
  return useMemo(
    () => countAgentStates(groups.flatMap((group) => group.items.map(() => group.key as AgentState))),
    [groups],
  );
}

export function projectKeyId(hostId: string, projectId: string): string {
  return `${hostId}\u0000${projectId}`;
}

/**
 * hostId+projectId -> the project's shared key, which the app hashes for avatar colors and uses
 * to identify the project in its sidebar order. Null until every online host has answered.
 */
export function useProjectKeys(): ReadonlyMap<string, string> | null {
  const serverIds = useOnlineHostIds();
  const [keys, setKeys] = useState<ReadonlyMap<string, string> | null>(null);

  useEffect(() => {
    let alive = true;
    void Promise.all(
      serverIds.map(async (serverId) => {
        try {
          const result = await getPaseoClient(serverId).projects.list();
          return result.projects.map(
            (project) => [projectKeyId(serverId, project.projectId), project.projectKey ?? ""] as const,
          );
        } catch {
          return [];
        }
      }),
    ).then((entries) => {
      if (!alive) return;
      setKeys(new Map(entries.flat().filter(([, key]) => key)));
    });
    return () => {
      alive = false;
    };
  }, [serverIds]);

  return keys;
}

type PullRequest = NonNullable<NonNullable<PaseoWorkspace["githubRuntime"]>["pullRequest"]>;

export function pullRequestOf(descriptor: PaseoWorkspace | null): PullRequest | null {
  return descriptor?.githubRuntime?.pullRequest ?? null;
}

/**
 * What Paseo knows about a workspace's pull request, as one string: it changes when the pull
 * request does (state, draft, mergeability, review decision, checks), so a change asks the forge
 * for approvals again. Null without a pull request.
 */
export function pullRequestChangeKey(pullRequest: PullRequest | null): string | null {
  if (!pullRequest) return null;
  return [
    pullRequest.number,
    pullRequest.state,
    pullRequest.isDraft,
    pullRequest.isMerged,
    pullRequest.mergeable,
    pullRequest.reviewDecision,
    pullRequest.checksStatus,
  ].join("|");
}

export interface CheckCounts {
  readonly success: number;
  readonly failure: number;
  readonly pending: number;
}

export function checkCountsOf(pullRequest: PullRequest | null): CheckCounts {
  const counts = { success: 0, failure: 0, pending: 0 };
  for (const check of pullRequest?.checks ?? []) {
    if (check.status === "success") counts.success += 1;
    else if (check.status === "failure") counts.failure += 1;
    else if (check.status === "pending") counts.pending += 1;
  }
  return counts;
}

export type PullRequestState = "draft" | "open" | "merged" | "closed";

export function pullRequestStateOf(pullRequest: PullRequest): PullRequestState {
  if (pullRequest.isMerged || pullRequest.state.toLowerCase() === "merged") return "merged";
  if (pullRequest.state.toLowerCase() !== "open") return "closed";
  return pullRequest.isDraft ? "draft" : "open";
}

export function pullRequestNumberOf(pullRequest: PullRequest): number | null {
  if (pullRequest.number !== undefined) return pullRequest.number;
  const match = /\/(?:pull|pulls|merge_requests)\/(\d+)/.exec(pullRequest.url);
  return match ? Number.parseInt(match[1], 10) : null;
}

/** The service the app's sidebar shows: an unhealthy running one first, else the first running. */
export function primaryServiceOf(
  descriptor: PaseoWorkspace | null,
): { name: string; healthy: boolean } | null {
  const running = (descriptor?.scripts ?? []).filter(
    (script) => script.type === "service" && script.lifecycle === "running",
  );
  const unhealthy = running.find((script) => script.health === "unhealthy");
  const chosen = unhealthy ?? running[0];
  return chosen ? { name: chosen.scriptName, healthy: chosen !== unhealthy } : null;
}
