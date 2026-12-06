import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { getPaseoClient, usePaseo, type PluginPaseoApi, type WorkspaceRef } from "@getpaseo/plugin/client";

/**
 * The daemon's full workspace descriptor: pull request runtime (number, state, checks,
 * mergeable), services, git runtime, the workspace that created it. Reached through the SDK
 * because importing @getpaseo/client needs that package installed, which a Git install doesn't do.
 */
export type PaseoWorkspace = NonNullable<ReturnType<ReturnType<PluginPaseoApi["workspaces"]["ref"]>["current"]>>;

type HostApi = ReturnType<typeof getPaseoClient>;
type WorkspaceUpdate = Parameters<Parameters<HostApi["workspaces"]["subscribe"]>[0]>[0];

/*
 * Descriptors live here, fed by one subscribed workspace list per host. A handle's subscribe()
 * only hears updates from a list subscription on the same client, and nothing else in the plugin
 * opens one, so reading descriptors handle by handle left every row with the copy it fetched when
 * it mounted: services that started later never appeared, and a row mounted before the pull
 * request runtime loaded showed none until it remounted.
 */
const descriptors = new Map<string, PaseoWorkspace>();
const keyListeners = new Map<string, Set<() => void>>();
const storeListeners = new Set<() => void>();
const loadedHosts = new Set<string>();
let version = 0;

function storeKey(hostId: string, workspaceId: string): string {
  return `${hostId}\u0000${workspaceId}`;
}

function notify(keys: readonly string[]): void {
  version += 1;
  for (const key of keys) for (const listener of keyListeners.get(key) ?? []) listener();
  for (const listener of storeListeners) listener();
}

function subscribeKey(key: string, listener: () => void): () => void {
  let listeners = keyListeners.get(key);
  if (!listeners) {
    listeners = new Set();
    keyListeners.set(key, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) keyListeners.delete(key);
  };
}

function subscribeStore(listener: () => void): () => void {
  storeListeners.add(listener);
  return () => storeListeners.delete(listener);
}

/** Streams one host's workspaces into the store until the returned stop runs. */
function streamHost(serverId: string): () => void {
  let api: HostApi;
  try {
    api = getPaseoClient(serverId);
  } catch {
    // The host dropped between the host list and now; its next status change streams it again.
    return () => {};
  }
  let alive = true;
  let release: (() => Promise<void>) | null = null;
  // Keys an update touched since the stream opened; the initial list must not overwrite them.
  const updated = new Set<string>();

  const unlisten = api.workspaces.subscribe((update: WorkspaceUpdate) => {
    if (!alive) return;
    if (update.kind === "upsert") {
      const key = storeKey(serverId, update.workspace.id);
      updated.add(key);
      descriptors.set(key, update.workspace);
      notify([key]);
    } else if (update.kind === "remove") {
      const key = storeKey(serverId, update.id);
      updated.add(key);
      if (descriptors.delete(key)) notify([key]);
    }
  });

  // Services come on their own event, not as workspace updates: without it a service that stopped
  // or exited kept its "running" lifecycle here, and the row kept it green.
  const scriptEvents = api.observeEvents(["script_status_update"]);
  scriptEvents.subscribe({
    snapshot: () => {},
    update: (message) => {
      if (!alive || message.type !== "script_status_update") return;
      const key = storeKey(serverId, message.payload.workspaceId);
      const current = descriptors.get(key);
      if (!current) return;
      descriptors.set(key, { ...current, scripts: message.payload.scripts });
      notify([key]);
    },
  });

  const take = (entries: readonly PaseoWorkspace[]) => {
    const keys: string[] = [];
    for (const workspace of entries) {
      const key = storeKey(serverId, workspace.id);
      if (updated.has(key)) continue;
      descriptors.set(key, workspace);
      keys.push(key);
    }
    return keys;
  };

  void (async () => {
    // Updates follow the subscription's filter, not its page, so one subscribed list streams them all.
    const first = await api.workspaces.list({ includeBackground: true, subscribe: {}, page: { limit: 200 } });
    if (!alive) {
      void first.subscription.release().catch(() => {});
      return;
    }
    release = () => first.subscription.release();
    const keys = take(first.entries);
    let pageInfo = first.pageInfo;
    for (let page = 0; page < 20 && pageInfo.hasMore && pageInfo.nextCursor; page += 1) {
      const next = await api.workspaces.list({ includeBackground: true, page: { limit: 200, cursor: pageInfo.nextCursor } });
      if (!alive) return;
      keys.push(...take(next.entries));
      pageInfo = next.pageInfo;
    }
    loadedHosts.add(serverId);
    notify(keys);
  })().catch(() => {});

  return () => {
    alive = false;
    loadedHosts.delete(serverId);
    unlisten();
    void scriptEvents.release().catch(() => {});
    void release?.().catch(() => {});
  };
}

const streams = new Map<string, { count: number; stop: () => void }>();

/** Keeps the given hosts' workspace streams open while mounted. Call once, at the view root. */
export function useWorkspaceStreams(serverIds: readonly string[]): void {
  const joined = serverIds.join("\u0000");
  useEffect(() => {
    const ids = joined ? joined.split("\u0000") : [];
    for (const id of ids) {
      const stream = streams.get(id);
      if (stream) stream.count += 1;
      else streams.set(id, { count: 1, stop: streamHost(id) });
    }
    return () => {
      for (const id of ids) {
        const stream = streams.get(id);
        if (!stream) continue;
        stream.count -= 1;
        if (stream.count === 0) {
          stream.stop();
          streams.delete(id);
        }
      }
    };
  }, [joined]);
}

/** A workspace's live descriptor; re-renders only when that workspace changes. */
export function useWorkspaceDescriptor(ref: WorkspaceRef): PaseoWorkspace | null {
  const paseo = usePaseo();
  const key = storeKey(ref.hostId, ref.id);
  const descriptor = useSyncExternalStore(
    (listener) => subscribeKey(key, listener),
    () => descriptors.get(key) ?? null,
  );
  const loaded = useSyncExternalStore(subscribeStore, () => loadedHosts.has(ref.hostId));

  // Missing after the host's list loaded (more workspaces than the pages read, or an update not
  // yet arrived): fetch this one directly.
  useEffect(() => {
    if (descriptor || !loaded) return;
    let alive = true;
    try {
      void paseo.workspaces
        .ref(ref)
        .refresh()
        .then((workspace) => {
          if (!alive || !workspace || descriptors.has(key)) return;
          descriptors.set(key, workspace);
          notify([key]);
        })
        .catch(() => {});
    } catch {
      // Host disconnected; the stream reloads it when it returns.
    }
    return () => {
      alive = false;
    };
  }, [descriptor, loaded, key, paseo, ref]);

  return descriptor;
}

/**
 * hostId+workspaceId -> the workspace that created it, as the daemon recorded it. Keeps its
 * identity while the links stay the same, so the tree doesn't re-render on every status change.
 */
export function useRecordedParents(): ReadonlyMap<string, string> {
  const current = useSyncExternalStore(subscribeStore, () => version);
  const previous = useRef<ReadonlyMap<string, string>>(new Map());
  return useMemo(() => {
    const next = new Map<string, string>();
    for (const [key, workspace] of descriptors) {
      if (workspace.parentWorkspaceId) next.set(key, workspace.parentWorkspaceId);
    }
    const same =
      next.size === previous.current.size &&
      [...next].every(([key, parent]) => previous.current.get(key) === parent);
    if (!same) previous.current = next;
    return previous.current;
    // `current` is the store's version: recompute whenever any descriptor changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);
}

export { storeKey as hostWorkspaceKey };
