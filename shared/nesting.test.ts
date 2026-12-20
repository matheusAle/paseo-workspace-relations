import { describe, expect, it } from "vitest";
import {
  canNestUnder,
  isNested,
  nestTargets,
  overrideFor,
  parseParentOverride,
  resolveDrop,
  resolveParents,
  type DropRow,
  type NestingGraph,
} from "./nesting";
import { buildForest, MAX_DEPTH } from "./relations";

describe("parseParentOverride", () => {
  it("reads a parent id or an explicit root", () => {
    expect(parseParentOverride({ workspaceId: "w1" })).toEqual({ workspaceId: "w1" });
    expect(parseParentOverride({ workspaceId: null })).toEqual({ workspaceId: null });
  });

  it("ignores missing and malformed values", () => {
    expect(parseParentOverride(undefined)).toBeUndefined();
    expect(parseParentOverride(null)).toBeUndefined();
    expect(parseParentOverride("w1")).toBeUndefined();
    expect(parseParentOverride({})).toBeUndefined();
    expect(parseParentOverride({ workspaceId: 7 })).toBeUndefined();
    expect(parseParentOverride({ workspaceId: "" })).toBeUndefined();
  });
});

describe("resolveParents", () => {
  it("takes the override, then the recorded parent, then the parent agent's workspace", () => {
    const resolved = resolveParents([
      { key: "overridden", override: "chosen", recorded: "recorded", inferred: "inferred" },
      { key: "recorded-only", recorded: "recorded", inferred: "inferred" },
      { key: "inferred-only", inferred: "inferred" },
      { key: "root" },
    ]);
    expect(resolved).toEqual({
      parentOf: new Map([
        ["overridden", "chosen"],
        ["recorded-only", "recorded"],
        ["inferred-only", "inferred"],
      ]),
      naturalParentOf: new Map([
        ["overridden", "recorded"],
        ["recorded-only", "recorded"],
        ["inferred-only", "inferred"],
      ]),
    });
    expect(resolved.parentOf.has("root")).toBe(false);
  });

  it("lets an explicit null override make a root, beating the recorded and inferred parents", () => {
    const resolved = resolveParents([{ key: "child", override: null, recorded: "recorded", inferred: "inferred" }]);
    expect(resolved).toEqual({
      parentOf: new Map(),
      naturalParentOf: new Map([["child", "recorded"]]),
    });
    expect(resolved.parentOf.get("child")).toBeUndefined();
  });

  it("never makes a workspace its own parent", () => {
    const resolved = resolveParents([
      { key: "a", override: "a" },
      { key: "b", recorded: "b", inferred: "x" },
    ]);
    expect(resolved).toEqual({
      parentOf: new Map([["b", "x"]]),
      naturalParentOf: new Map([["b", "x"]]),
    });
  });
});

describe("overrideFor", () => {
  it("stores nothing when the choice is Paseo's own parent, and the choice otherwise", () => {
    expect([
      overrideFor("p", "p"),
      overrideFor(null, null),
      overrideFor("p", null),
      overrideFor("p", "q"),
      overrideFor(null, "q"),
    ]).toEqual([null, null, { parent: null }, { parent: "q" }, { parent: "q" }]);
  });
});

/** root ─ a ─ a1, and b, in section S; other in section T; pinned in none. */
const graph: NestingGraph = {
  parentOf: new Map([
    ["a", "root"],
    ["a1", "a"],
  ]),
  sectionOf: new Map([
    ["root", "S"],
    ["a", "S"],
    ["a1", "S"],
    ["b", "S"],
    ["other", "T"],
  ]),
};

describe("canNestUnder", () => {
  it("allows any other row of the same section outside the moved subtree", () => {
    expect(nestTargets(graph, "a", ["root", "a", "a1", "b", "other", "pinned"])).toEqual(["root", "b"]);
    expect(nestTargets(graph, "b", ["root", "a", "a1", "b", "other", "pinned"])).toEqual(["root", "a", "a1"]);
    expect(canNestUnder(graph, "b", "a1")).toBe(true);
  });

  it("refuses itself and its descendants, so no loop forms", () => {
    expect(canNestUnder(graph, "root", "root")).toBe(false);
    expect(canNestUnder(graph, "root", "a")).toBe(false);
    expect(canNestUnder(graph, "root", "a1")).toBe(false);
  });

  it("refuses another section and rows in none", () => {
    expect(canNestUnder(graph, "b", "other")).toBe(false);
    expect(canNestUnder(graph, "b", "pinned")).toBe(false);
    expect(canNestUnder(graph, "pinned", "b")).toBe(false);
  });

  it("refuses a nest that would push the moved subtree past the depth cap", () => {
    // A chain c0 ─ c1 ─ … ─ c{MAX_DEPTH}: its last row already sits at the cap.
    const chain = Array.from({ length: MAX_DEPTH + 1 }, (_, index) => `c${index}`);
    const deep: NestingGraph = {
      parentOf: new Map([...chain.slice(1).map((key, index) => [key, chain[index]] as const), ["pair-child", "pair"]]),
      sectionOf: new Map([...chain, "leaf", "pair", "pair-child"].map((key) => [key, "S"] as const)),
    };
    expect(canNestUnder(deep, "leaf", chain[MAX_DEPTH - 1])).toBe(true);
    expect(canNestUnder(deep, "leaf", chain[MAX_DEPTH])).toBe(false);
    // Two levels move together: the child would land one past the cap.
    expect(canNestUnder(deep, "pair", chain[MAX_DEPTH - 2])).toBe(true);
    expect(canNestUnder(deep, "pair", chain[MAX_DEPTH - 1])).toBe(false);
  });

  it("agrees with the forest: an allowed nest shows nested, whole", () => {
    const parentOf = new Map(graph.parentOf).set("b", "a1");
    expect(buildForest(["root", "a", "a1", "b"], parentOf)).toEqual([
      {
        key: "root",
        children: [{ key: "a", children: [{ key: "a1", children: [{ key: "b", children: [] }] }] }],
      },
    ]);
  });
});

describe("isNested", () => {
  it("counts only a parent in the same section", () => {
    const crossing: NestingGraph = { ...graph, parentOf: new Map(graph.parentOf).set("b", "other") };
    expect(["root", "a", "a1", "b"].map((key) => isNested(crossing, key))).toEqual([false, true, true, false]);
  });
});

describe("resolveDrop", () => {
  /*
   * Rows 20 high, top to bottom:
   *   0  r1
   *  20    c1   (child of r1)
   *  40    c2   (child of r1)
   *  60  r2
   *  80  r3
   */
  const rows: DropRow[] = [
    { key: "r1", top: 0, height: 20, parentKey: null },
    { key: "c1", top: 20, height: 20, parentKey: "r1" },
    { key: "c2", top: 40, height: 20, parentKey: "r1" },
    { key: "r2", top: 60, height: 20, parentKey: null },
    { key: "r3", top: 80, height: 20, parentKey: null },
  ];
  const any = () => true;
  const drop = (dragged: string, probeY: number, canNest: (target: string) => boolean = any) =>
    resolveDrop({ rows, dragged, probeY, canNest });

  it("nests on the middle of another row", () => {
    expect(drop("r3", 70)).toEqual({ kind: "nest", target: "r2" });
    expect(drop("c2", 90)).toEqual({ kind: "nest", target: "r3" });
  });

  it("refuses an invalid nest target, and the current parent, with no fallback", () => {
    expect(drop("r3", 70, (target) => target !== "r2")).toEqual({ kind: "none" });
    expect(drop("c2", 10)).toEqual({ kind: "none" });
  });

  it("reorders between rows of the dragged row's own list", () => {
    expect(drop("r3", 62)).toEqual({ kind: "reorder" });
    expect(drop("c2", 22)).toEqual({ kind: "reorder" });
    // Just below a parent with children showing is above its first child.
    expect(drop("c2", 18)).toEqual({ kind: "reorder" });
  });

  it("unnests a nested row dropped between top-level rows", () => {
    expect(drop("c1", 78)).toEqual({ kind: "move", parentKey: null, anchor: "r2", place: "after" });
    expect(drop("c2", 82)).toEqual({ kind: "move", parentKey: null, anchor: "r3", place: "before" });
    expect(drop("c1", 140)).toEqual({ kind: "move", parentKey: null, anchor: "r3", place: "after" });
  });

  it("moves a top-level row into another row's children", () => {
    expect(drop("r3", 38)).toEqual({ kind: "move", parentKey: "r1", anchor: "c1", place: "after" });
    expect(drop("r2", 18)).toEqual({ kind: "move", parentKey: "r1", anchor: "c1", place: "before" });
  });

  it("refuses a move into a list whose parent it can't nest under", () => {
    expect(drop("r3", 38, (target) => target !== "r1")).toEqual({ kind: "none" });
  });

  it("never targets the dragged row's own subtree", () => {
    // r1 drags c1 and c2 along; their rows are skipped, so it lands between r2 and r3 or on them.
    expect(drop("r1", 30)).toEqual({ kind: "reorder" });
    expect(drop("r1", 70)).toEqual({ kind: "nest", target: "r2" });
  });

  it("falls back to the plain reorder for a row it wasn't told about", () => {
    expect(drop("unknown", 70)).toEqual({ kind: "reorder" });
  });
});
