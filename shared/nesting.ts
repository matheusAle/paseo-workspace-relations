import { z } from "zod";
import { MAX_DEPTH } from "./relations";

/**
 * The workspace metadata key holding the user's choice of parent. Paseo records a workspace's
 * creator itself and offers no way to change it, so the plugin keeps its own override beside it.
 * Metadata syncs across devices and goes away with the workspace.
 */
export const PARENT_OVERRIDE_KEY = "workspace-relations.parent";

/** `workspaceId: null` shows the workspace as a root, whatever Paseo recorded. */
export const ParentOverrideSchema = z.object({ workspaceId: z.string().min(1).nullable() });

export type ParentOverride = z.infer<typeof ParentOverrideSchema>;

/** The stored override, or undefined when there is none or it is malformed. */
export function parseParentOverride(value: unknown): ParentOverride | undefined {
  const parsed = ParentOverrideSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** What one workspace knows about its parent, as workspace keys. */
export interface ParentSources {
  readonly key: string;
  /** The user's override: a parent key, null for "show as a root", undefined for none. */
  readonly override?: string | null;
  /** The parent the daemon recorded (`parentWorkspaceId`). */
  readonly recorded?: string;
  /** The workspace of the agent that created this one (`parentAgent`). */
  readonly inferred?: string;
}

export interface ResolvedParents {
  /** The parent each workspace shows under. */
  readonly parentOf: Map<string, string>;
  /** The parent Paseo gives it, ignoring the override; "Restore original parent" goes back here. */
  readonly naturalParentOf: Map<string, string>;
}

/**
 * Precedence: the override, then the recorded parent, then the parent agent's workspace. An
 * override of null wins too, making the workspace a root. A workspace is never its own parent.
 */
export function resolveParents(sources: readonly ParentSources[]): ResolvedParents {
  const parentOf = new Map<string, string>();
  const naturalParentOf = new Map<string, string>();
  for (const source of sources) {
    const natural = [source.recorded, source.inferred].find((key) => key !== undefined && key !== source.key);
    if (natural !== undefined) naturalParentOf.set(source.key, natural);
    const chosen = source.override !== undefined ? source.override : (natural ?? null);
    if (chosen !== null && chosen !== source.key) parentOf.set(source.key, chosen);
  }
  return { parentOf, naturalParentOf };
}

/**
 * The value to store so `chosen` (a parent key, or null for a root) becomes the parent: no
 * override at all when Paseo's own parent already gives it, so the row follows Paseo again.
 */
export function overrideFor(naturalParent: string | null, chosen: string | null): { parent: string | null } | null {
  return chosen === naturalParent ? null : { parent: chosen };
}

export interface NestingGraph {
  /** Each workspace's effective parent. */
  readonly parentOf: ReadonlyMap<string, string>;
  /**
   * The sidebar section a workspace lists in: its host and project (or no project). Workspaces
   * outside the project sections, such as pinned ones, have none and can't nest or be nested under.
   */
  readonly sectionOf: ReadonlyMap<string, string>;
}

/** The chain of parents above `key` within its section, nearest first, stopping at a loop. */
function ancestorsInSection(graph: NestingGraph, key: string): string[] {
  const section = graph.sectionOf.get(key);
  const chain: string[] = [];
  const seen = new Set([key]);
  let parent = graph.parentOf.get(key);
  while (parent !== undefined && graph.sectionOf.get(parent) === section && !seen.has(parent)) {
    chain.push(parent);
    seen.add(parent);
    parent = graph.parentOf.get(parent);
  }
  return chain;
}

/** How many levels hang below `key` in its section (0 for a leaf). */
function subtreeHeight(graph: NestingGraph, key: string): number {
  const section = graph.sectionOf.get(key);
  const childrenOf = new Map<string, string[]>();
  for (const [child, parent] of graph.parentOf) {
    if (graph.sectionOf.get(child) !== section || graph.sectionOf.get(parent) !== section) continue;
    const list = childrenOf.get(parent);
    if (list) list.push(child);
    else childrenOf.set(parent, [child]);
  }
  const seen = new Set<string>();
  const height = (node: string): number => {
    if (seen.has(node)) return 0;
    seen.add(node);
    return Math.max(0, ...(childrenOf.get(node) ?? []).map((child) => 1 + height(child)));
  };
  return height(key);
}

/**
 * Whether `child` may nest under `target`. The rule: both list in the same section (same host
 * and same project, or both without one, and neither pinned), so a nest never moves a row to
 * another section; the target is neither the workspace itself nor one of its descendants, so no
 * loop forms; and the deepest row of the moved subtree stays within the sidebar's depth cap.
 */
export function canNestUnder(graph: NestingGraph, child: string, target: string): boolean {
  if (child === target) return false;
  const section = graph.sectionOf.get(child);
  if (section === undefined || graph.sectionOf.get(target) !== section) return false;
  const targetAncestors = ancestorsInSection(graph, target);
  if (targetAncestors.includes(child)) return false;
  return targetAncestors.length + 1 + subtreeHeight(graph, child) <= MAX_DEPTH;
}

/** The workspaces `child` may nest under, in the order of `candidates`. */
export function nestTargets(graph: NestingGraph, child: string, candidates: readonly string[]): string[] {
  return candidates.filter((target) => canNestUnder(graph, child, target));
}

/** Whether the sidebar shows `key` under a parent: one in its own section. */
export function isNested(graph: NestingGraph, key: string): boolean {
  const parent = graph.parentOf.get(key);
  const section = graph.sectionOf.get(key);
  return parent !== undefined && section !== undefined && graph.sectionOf.get(parent) === section;
}

/** A row on screen while a drag runs: its header's position and the list it sits in. */
export interface DropRow {
  readonly key: string;
  readonly top: number;
  readonly height: number;
  /** The parent of the sibling list holding this row; null for the section's top level. */
  readonly parentKey: string | null;
}

export type DropResolution =
  /** Dropped on the middle of a row: nest under it. */
  | { readonly kind: "nest"; readonly target: string }
  /** Dropped between rows of its own sibling list: the existing reorder. */
  | { readonly kind: "reorder" }
  /** Dropped between rows of another list: move there (a null parent unnests it). */
  | {
      readonly kind: "move";
      readonly parentKey: string | null;
      readonly anchor: string;
      readonly place: "before" | "after";
    }
  /** Nowhere it may go: nothing changes. */
  | { readonly kind: "none" };

/** The share of a row's height, from either edge, that drops between rows instead of onto it. */
const EDGE_BAND = 0.25;

/**
 * Where a drag ends. `probeY` is the dragged row's centre, in the rows' coordinates. The middle
 * half of another row nests under it, if `canNest` allows; the quarters above and below drop
 * between rows. Between rows of the dragged row's own list is today's reorder; between rows of
 * another list moves it there, so the top level unnests it. Just below a row whose children show
 * is above its first child. The dragged row's own subtree moves with it and is never a target.
 */
export function resolveDrop({
  rows,
  dragged,
  probeY,
  canNest,
}: {
  rows: readonly DropRow[];
  dragged: string;
  probeY: number;
  canNest: (target: string) => boolean;
}): DropResolution {
  const sorted = [...rows].sort((a, b) => a.top - b.top);
  const self = sorted.find((row) => row.key === dragged);
  if (!self) return { kind: "reorder" };

  const moving = new Set([dragged]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const row of sorted) {
      if (row.parentKey !== null && moving.has(row.parentKey) && !moving.has(row.key)) {
        moving.add(row.key);
        grew = true;
      }
    }
  }
  const candidates = sorted.filter((row) => !moving.has(row.key));
  if (candidates.length === 0) return { kind: "reorder" };

  let anchor: DropRow;
  let place: "before" | "after";
  const hit = candidates.find((row) => probeY >= row.top && probeY < row.top + row.height);
  if (hit) {
    const share = hit.height > 0 ? (probeY - hit.top) / hit.height : 0;
    if (share >= EDGE_BAND && share <= 1 - EDGE_BAND) {
      // Onto a row: nest under it, or refuse it outright, its current parent included.
      return hit.key !== self.parentKey && canNest(hit.key) ? { kind: "nest", target: hit.key } : { kind: "none" };
    }
    anchor = hit;
    place = share < 0.5 ? "before" : "after";
  } else {
    const next = candidates.find((row) => row.top > probeY);
    anchor = next ?? candidates[candidates.length - 1];
    place = next ? "before" : "after";
  }

  if (place === "after") {
    const firstChild = candidates.find((row) => row.parentKey === anchor.key);
    if (firstChild) {
      anchor = firstChild;
      place = "before";
    }
  }

  const parentKey = anchor.parentKey;
  if (parentKey === self.parentKey) return { kind: "reorder" };
  if (parentKey !== null && !canNest(parentKey)) return { kind: "none" };
  return { kind: "move", parentKey, anchor: anchor.key, place };
}
