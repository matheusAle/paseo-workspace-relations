import { createContext, useCallback, useContext, useEffect, useRef, useSyncExternalStore } from "react";
import type { View } from "react-native";
import { resolveDrop, type DropResolution, type DropRow } from "../shared/nesting";

/** What a row shows while a drag is over it: nest under it, or land just above or below it. */
export type DropHint = "nest" | "before" | "after";

export interface NestDropHandlers {
  canNest(child: string, target: string): boolean;
  nest(child: string, target: string): void;
  move(child: string, parentKey: string | null, anchor: string, place: "before" | "after"): void;
}

interface RowEntry {
  readonly node: () => View | null;
  readonly parentKey: string | null;
  readonly sectionKey: string;
}

interface Drag {
  readonly id: string;
  /** The section's rows where they sat when the drag started; null until measured. */
  rows: DropRow[] | null;
}

/**
 * Turns a row drag into a nest, a reorder or a move across sibling lists. Every workspace row in a
 * project section registers its header here; a sortable list reports its drag, and this answers
 * where it would land. Rows are measured with measureInWindow when the drag starts, so it works the
 * same with a mouse and with a touch hold, and lists in different subtrees share one coordinate space.
 */
export class NestDropCoordinator {
  private readonly rows = new Map<string, RowEntry>();
  private readonly hintListeners = new Set<() => void>();
  private drag: Drag | null = null;
  private hint: { key: string; hint: DropHint } | null = null;
  handlers: NestDropHandlers | null = null;

  register(key: string, entry: RowEntry): () => void {
    this.rows.set(key, entry);
    return () => {
      if (this.rows.get(key) === entry) this.rows.delete(key);
    };
  }

  subscribeHint = (listener: () => void): (() => void) => {
    this.hintListeners.add(listener);
    return () => this.hintListeners.delete(listener);
  };

  hintFor(key: string): DropHint | null {
    return this.hint?.key === key ? this.hint.hint : null;
  }

  private setHint(next: { key: string; hint: DropHint } | null): void {
    if (this.hint?.key === next?.key && this.hint?.hint === next?.hint) return;
    this.hint = next;
    for (const listener of this.hintListeners) listener();
  }

  /** Starts tracking a drag of `id`. False when the row isn't one this coordinator knows. */
  begin(id: string): boolean {
    const self = this.rows.get(id);
    if (!self) {
      this.drag = null;
      return false;
    }
    const drag: Drag = { id, rows: null };
    this.drag = drag;
    const entries = [...this.rows].filter(([, entry]) => entry.sectionKey === self.sectionKey);
    void Promise.all(
      entries.map(
        ([key, entry]) =>
          new Promise<DropRow | null>((resolve) => {
            const node = entry.node();
            if (!node) {
              resolve(null);
              return;
            }
            node.measureInWindow((_x, y, _width, height) => resolve({ key, top: y, height, parentKey: entry.parentKey }));
          }),
      ),
    ).then((rows) => {
      if (this.drag === drag) drag.rows = rows.filter((row): row is DropRow => row !== null);
    });
    return true;
  }

  private resolve(id: string, dy: number): DropResolution | null {
    const drag = this.drag;
    if (!drag || drag.id !== id) return null;
    // Until the rows are measured, the drag reorders as it always has.
    if (!drag.rows) return { kind: "reorder" };
    const self = drag.rows.find((row) => row.key === id);
    if (!self) return { kind: "reorder" };
    const handlers = this.handlers;
    return resolveDrop({
      rows: drag.rows,
      dragged: id,
      probeY: self.top + self.height / 2 + dy,
      canNest: (target) => handlers?.canNest(id, target) ?? false,
    });
  }

  /** Where the drag would land now, shown on the target row. Null when this isn't its drag. */
  update(id: string, dy: number): DropResolution | null {
    const resolution = this.resolve(id, dy);
    if (resolution?.kind === "nest") this.setHint({ key: resolution.target, hint: "nest" });
    else if (resolution?.kind === "move") this.setHint({ key: resolution.anchor, hint: resolution.place });
    else this.setHint(null);
    return resolution;
  }

  /** Ends the drag; on a committed nest or move, applies it. Returns where it landed. */
  end(id: string, dy: number, commit: boolean): DropResolution | null {
    const resolution = commit ? this.resolve(id, dy) : null;
    if (this.drag?.id === id) this.drag = null;
    this.setHint(null);
    if (resolution?.kind === "nest") this.handlers?.nest(id, resolution.target);
    else if (resolution?.kind === "move") this.handlers?.move(id, resolution.parentKey, resolution.anchor, resolution.place);
    return resolution;
  }
}

export const NestDropContext = createContext<NestDropCoordinator | null>(null);

export function useNestDrop(): NestDropCoordinator | null {
  return useContext(NestDropContext);
}

/**
 * Registers a row header for nest and move drops while `sectionKey` is set. Returns the ref for
 * the header View and the hint it should show.
 */
export function useNestDropRow(
  key: string,
  parentKey: string | null,
  sectionKey: string | null,
): { ref: (node: View | null) => void; hint: DropHint | null } {
  const coordinator = useNestDrop();
  const node = useRef<View | null>(null);
  useEffect(() => {
    if (!coordinator || sectionKey === null) return;
    return coordinator.register(key, { node: () => node.current, parentKey, sectionKey });
  }, [coordinator, key, parentKey, sectionKey]);
  const ref = useCallback((value: View | null) => {
    node.current = value;
  }, []);
  const hint = useSyncExternalStore(
    coordinator?.subscribeHint ?? noSubscribe,
    () => coordinator?.hintFor(key) ?? null,
  );
  return { ref, hint };
}

function noSubscribe(): () => void {
  return () => {};
}
