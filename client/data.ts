import { useEffect, useMemo, useState } from "react";
import { getPaseoClient, useAgents, useHosts, useWorkspaces } from "@getpaseo/plugin/client";
import {
  agentState,
  countWorkspaceTabStates,
  type AgentState,
  type AgentStateCount,
  type WorkspaceAgent,
} from "../shared/agent-states";
import { resolveParents, type ParentSources, type ResolvedParents } from "../shared/nesting";
import { useParentOverrides } from "./parent-overrides";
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
 * Each workspace's parent, as workspace keys. The user's override (workspace metadata) wins, then
 * the creator the daemon recorded, then its parent agent's workspace, found with two grouped
 * queries standing in for a bulk read. shared/nesting.ts has the precedence.
 */
export function useParentWorkspaces(): ResolvedParents & {
  /** Workspace key -> overriding parent key, or null for one shown as a root. */
  readonly overrideOf: ReadonlyMap<string, string | null>;
} {
  const recorded = useRecordedParents();
  const overrides = useParentOverrides();
  const allWorkspaces = useWorkspaces();
  const byParentAgent = useWorkspaces({
    groupBy: (workspace) => workspace.parentAgent?.key ?? ROOT,
  });
  const agentsByWorkspace = useAgents({ groupBy: (agent) => agent.workspace.key });

  return useMemo(() => {
    const keyOf = new Map<string, string>();
    for (const ref of allWorkspaces) keyOf.set(hostWorkspaceKey(ref.hostId, ref.id), ref.key);

    const inferredOf = new Map<string, string>();
    const workspaceOfAgent = new Map<string, string>();
    for (const group of agentsByWorkspace) {
      for (const agent of group.items) workspaceOfAgent.set(agent.key, group.key);
    }
    for (const group of byParentAgent) {
      if (group.key === ROOT) continue;
      const parentWorkspace = workspaceOfAgent.get(group.key);
      if (!parentWorkspace) continue;
      for (const workspace of group.items) inferredOf.set(workspace.key, parentWorkspace);
    }

    const overrideOf = new Map<string, string | null>();
    const sources = allWorkspaces.map((ref): ParentSources => {
      const recordedId = recorded.get(hostWorkspaceKey(ref.hostId, ref.id));
      let override: string | null | undefined;
      if (overrides.has(ref.key)) {
        const parentId = overrides.get(ref.key) ?? null;
        // A parent that's gone (archived) leaves the workspace a root, as a missing one does.
        override = parentId === null ? null : (keyOf.get(hostWorkspaceKey(ref.hostId, parentId)) ?? null);
        overrideOf.set(ref.key, override);
      }
      return {
        key: ref.key,
        override,
        recorded: recordedId ? keyOf.get(hostWorkspaceKey(ref.hostId, recordedId)) : undefined,
        inferred: inferredOf.get(ref.key),
      };
    });
    return { ...resolveParents(sources), overrideOf };
  }, [recorded, overrides, allWorkspaces, byParentAgent, agentsByWorkspace]);
}

/**
 * Every workspace's own agent tabs, counted by state (shared/agent-states.ts has the rule). Telling
 * a sub-agent from a tab needs its parent's workspace, so this reads all agents in one query; each
 * agent's group key carries what the rule needs, and the result keeps its identity while no
 * agent's state, parent or workspace changes.
 */
export function useWorkspaceTabStates(): ReadonlyMap<string, AgentStateCount[]> {
  const groups = useAgents({
    groupBy: (agent) =>
      [agent.ref.key, agent.workspace.key, agent.parentAgent?.key ?? "", agent.background ? "1" : "0", agentState(agent)].join(
        FIELD,
      ),
  });
  return useMemo(
    () =>
      countWorkspaceTabStates(
        groups.map((group): WorkspaceAgent => {
          const [key, workspaceKey, parentKey, background, state] = group.key.split(FIELD);
          return { key, workspaceKey, parentKey: parentKey || null, background: background === "1", state: state as AgentState };
        }),
      ),
    [groups],
  );
}

const FIELD = "\u0001";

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
