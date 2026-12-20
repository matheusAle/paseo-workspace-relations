import { useEffect, useMemo, useSyncExternalStore } from "react";
import { usePaseo, useWorkspaces, type WorkspaceRef } from "@getpaseo/plugin/client";
import { PARENT_OVERRIDE_KEY, parseParentOverride, type ParentOverride } from "../shared/nesting";

/** What a workspace's override should be: a stored value, or null for none. */
export type OverrideValue = ParentOverride | null;

const ROOT_GROUP = "\u0000root";

/*
 * Changes not yet seen in the snapshot's metadata. The sidebar shows them at once; each is dropped
 * when the snapshot catches up, when its write fails (the stored value shows again), or a while
 * after its write succeeded, in case another device changed the value meanwhile.
 */
interface Pending {
  readonly value: OverrideValue;
  readonly token: symbol;
  readonly written: boolean;
}

const pending = new Map<string, Pending>();
const listeners = new Set<() => void>();
let version = 0;
const SETTLE_MS = 10_000;

function notify(): void {
  version += 1;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function sameValue(stored: ReadonlyMap<string, string | null>, key: string, value: OverrideValue): boolean {
  if (value === null) return !stored.has(key);
  return stored.has(key) && stored.get(key) === value.workspaceId;
}

/**
 * Workspace key -> overriding parent workspace id (null: shown as a root). Read from each
 * workspace's metadata, with this device's unsaved changes laid over it.
 */
export function useParentOverrides(): ReadonlyMap<string, string | null> {
  const groups = useWorkspaces({
    groupBy: (workspace) => {
      const override = parseParentOverride(workspace.metadata?.[PARENT_OVERRIDE_KEY]);
      if (override === undefined) return [];
      return override.workspaceId ?? ROOT_GROUP;
    },
  });
  const stored = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const group of groups) {
      for (const ref of group.items) map.set(ref.key, group.key === ROOT_GROUP ? null : group.key);
    }
    return map;
  }, [groups]);
  const current = useSyncExternalStore(subscribe, () => version);

  // A written change the snapshot now shows is no longer pending.
  useEffect(() => {
    let changed = false;
    for (const [key, entry] of pending) {
      if (entry.written && sameValue(stored, key, entry.value)) {
        pending.delete(key);
        changed = true;
      }
    }
    if (changed) notify();
  }, [stored, current]);

  return useMemo(() => {
    if (pending.size === 0) return stored;
    const map = new Map(stored);
    for (const [key, entry] of pending) {
      if (entry.value === null) map.delete(key);
      else map.set(key, entry.value.workspaceId);
    }
    return map;
    // `current` is the pending store's version.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored, current]);
}

type Paseo = ReturnType<typeof usePaseo>;

/**
 * Shows `value` at once and stores it in the workspace's metadata. On failure the stored value
 * shows again and `report` tells the user.
 */
export function writeParentOverride(
  paseo: Paseo,
  ref: WorkspaceRef,
  value: OverrideValue,
  report: (error: unknown) => void,
): void {
  const token = Symbol(ref.key);
  pending.set(ref.key, { value, token, written: false });
  notify();
  const ours = () => pending.get(ref.key)?.token === token;
  const rollBack = (error: unknown) => {
    if (ours()) {
      pending.delete(ref.key);
      notify();
    }
    report(error);
  };
  try {
    paseo.workspaces
      .ref(ref)
      // null removes the key, so the row follows the parent Paseo recorded again.
      .setMetadata({ [PARENT_OVERRIDE_KEY]: value })
      .then(() => {
        if (!ours()) return;
        pending.set(ref.key, { value, token, written: true });
        notify();
        setTimeout(() => {
          if (!ours()) return;
          pending.delete(ref.key);
          notify();
        }, SETTLE_MS);
      })
      .catch(rollBack);
  } catch (error) {
    // The host is no longer connected.
    rollBack(error);
  }
}
