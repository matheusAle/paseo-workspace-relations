import { findSvgIconProblem } from "@getpaseo/plugin";
import { describe, expect, it } from "vitest";
import { checkIndicatorSvg, filledQuarters, summarizeChecks } from "./checks";

const checks = (...statuses: string[]) => statuses.map((status) => ({ status }));

describe("summarizeChecks", () => {
  it("passes once every check is done, counting skipped and cancelled as done", () => {
    expect(summarizeChecks(checks("success", "skipped", "cancelled"), "success")).toEqual({
      state: "passed",
      completed: 3,
      total: 3,
    });
  });

  it("is running with progress while some checks are pending", () => {
    expect(summarizeChecks(checks("success", "pending", "skipped", "pending"), "pending")).toEqual({
      state: "running",
      completed: 2,
      total: 4,
    });
  });

  it("fails as soon as any check fails, whatever is still running", () => {
    expect(summarizeChecks(checks("pending", "failure", "success"), "pending")).toEqual({
      state: "failed",
      completed: 3,
      total: 3,
    });
  });

  it("treats an unknown status as still running", () => {
    expect(summarizeChecks(checks("success", "queued"), null)?.state).toBe("running");
  });

  it("falls back to the overall status without individual checks", () => {
    expect(summarizeChecks([], "success")).toEqual({ state: "passed", completed: 1, total: 1 });
    expect(summarizeChecks(undefined, "pending")).toEqual({ state: "running", completed: 0, total: 1 });
    expect(summarizeChecks(undefined, "none")).toBeNull();
    expect(summarizeChecks(null, null)).toBeNull();
  });
});

describe("filledQuarters", () => {
  it("snaps down to a quarter", () => {
    expect(filledQuarters({ state: "running", completed: 9, total: 10 })).toBe(0.75);
    expect(filledQuarters({ state: "running", completed: 1, total: 10 })).toBe(0);
    expect(filledQuarters({ state: "running", completed: 5, total: 10 })).toBe(0.5);
  });
});

describe("checkIndicatorSvg", () => {
  it("draws a check, a cross, or a pie inside the outline", () => {
    const passed = checkIndicatorSvg({ state: "passed", completed: 2, total: 2 }, "#35c264");
    const failed = checkIndicatorSvg({ state: "failed", completed: 2, total: 2 }, "#f7796d");
    const half = checkIndicatorSvg({ state: "running", completed: 2, total: 4 }, "#db932e");
    const empty = checkIndicatorSvg({ state: "running", completed: 0, total: 4 }, "#db932e");

    expect(passed).toContain('d="M8 12.5 L11 15.5 L16.5 9"');
    expect(failed).toContain('d="M8.5 8.5 L15.5 15.5 M15.5 8.5 L8.5 15.5"');
    expect(half).toContain("A 7 7 0 0 1 12 19 Z");
    expect(empty.match(/<(circle|path)\b/g)).toEqual(["<circle"]);
  });

  it("produces markup the plugin icon validator accepts", () => {
    for (const summary of [
      { state: "passed", completed: 1, total: 1 },
      { state: "failed", completed: 1, total: 1 },
      { state: "running", completed: 3, total: 4 },
      { state: "running", completed: 4, total: 4 },
    ] as const) {
      expect(findSvgIconProblem(checkIndicatorSvg(summary, "#db932e"))).toBeNull();
    }
  });
});
