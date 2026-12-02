/** Mirrors the app's sidebar checks indicator (packages/app/.../workspace-meta-row/check-summary.ts). */
export type CheckState = "passed" | "failed" | "running";

export interface CheckSummary {
  readonly state: CheckState;
  /** Checks that reached a terminal status. Equals `total` unless the state is "running". */
  readonly completed: number;
  readonly total: number;
}

const TERMINAL = new Set(["success", "failure", "skipped", "cancelled"]);

/**
 * A pull request's CI reduced to what a row shows. A failure wins over progress; otherwise the
 * run has passed only once every check is terminal, and skipped or cancelled checks count as done.
 * Forges that report only an overall status fall back to it, as an empty or full pie.
 */
export function summarizeChecks(
  checks: readonly { status: string }[] | null | undefined,
  checksStatus: string | null | undefined,
): CheckSummary | null {
  if (checks && checks.length > 0) {
    const total = checks.length;
    if (checks.some((check) => check.status === "failure")) return { state: "failed", completed: total, total };
    // Anything the app doesn't know counts as still running, as in the app.
    const completed = checks.filter((check) => TERMINAL.has(check.status)).length;
    return completed === total
      ? { state: "passed", completed: total, total }
      : { state: "running", completed, total };
  }
  if (checksStatus === "success") return { state: "passed", completed: 1, total: 1 };
  if (checksStatus === "failure") return { state: "failed", completed: 1, total: 1 };
  if (checksStatus === "pending") return { state: "running", completed: 0, total: 1 };
  return null;
}

/** How much of the pie is filled, snapped down to a quarter so it never claims a check finished early. */
export function filledQuarters(summary: CheckSummary): number {
  if (summary.total === 0) return 0;
  return Math.floor((summary.completed / summary.total) * 4) / 4;
}

// The app's geometry: a 24-unit box, a 2-unit outline, and a pie inset to read as its own shape.
const BOX = 24;
const STROKE = 2;
const OUTLINE_RADIUS = (BOX - STROKE) / 2;
const CENTER = BOX / 2;
const PIE_RADIUS = 7;
const CHECK_PATH = "M8 12.5 L11 15.5 L16.5 9";
const CROSS_PATH = "M8.5 8.5 L15.5 15.5 M15.5 8.5 L8.5 15.5";

function round(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}

function pie(fraction: number, color: string): string {
  if (fraction <= 0) return "";
  if (fraction >= 1) return `<circle cx="${CENTER}" cy="${CENTER}" r="${PIE_RADIUS}" fill="${color}"/>`;
  const angle = fraction * 2 * Math.PI;
  const endX = round(CENTER + PIE_RADIUS * Math.sin(angle));
  const endY = round(CENTER - PIE_RADIUS * Math.cos(angle));
  const largeArc = fraction > 0.5 ? 1 : 0;
  const d = `M ${CENTER} ${CENTER} L ${CENTER} ${CENTER - PIE_RADIUS} A ${PIE_RADIUS} ${PIE_RADIUS} 0 ${largeArc} 1 ${endX} ${endY} Z`;
  return `<path d="${d}" fill="${color}"/>`;
}

/**
 * One circle whose inside tells the state: a check when everything passed, a cross when anything
 * failed, and a pie filling clockwise from twelve while the run is still going.
 */
export function checkIndicatorSvg(summary: CheckSummary, color: string): string {
  const outline = `<circle cx="${CENTER}" cy="${CENTER}" r="${OUTLINE_RADIUS}" stroke="${color}" stroke-width="${STROKE}" fill="none"/>`;
  const inside =
    summary.state === "running"
      ? pie(filledQuarters(summary), color)
      : `<path d="${summary.state === "passed" ? CHECK_PATH : CROSS_PATH}" stroke="${color}" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${BOX} ${BOX}">${outline}${inside}</svg>`;
}
