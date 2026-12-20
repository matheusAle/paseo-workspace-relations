import { findSvgIconProblem } from "@getpaseo/plugin";
import { describe, expect, it } from "vitest";
import { waitingIconSvg, waitingMarkSvg } from "./waiting-ring";

describe("waiting ring", () => {
  it("draws eight equal dashes and gaps, a dash across twelve o'clock", () => {
    const mark = waitingMarkSvg("#5caaf6");
    // r = (10 - 1.5) / 2; each dash = circumference / 16.
    expect(mark).toContain('r="4.25"');
    expect(mark).toContain('stroke-dasharray="1.669 1.669"');
    expect(mark).toContain('transform="rotate(-101.25 5 5)"');
    expect(waitingIconSvg(12, "#5caaf6")).toContain('r="5"');
  });

  it("produces markup the plugin icon validator accepts", () => {
    expect(findSvgIconProblem(waitingMarkSvg("#5caaf6"))).toBeNull();
    expect(findSvgIconProblem(waitingIconSvg(12, "#5caaf6"))).toBeNull();
  });
});
