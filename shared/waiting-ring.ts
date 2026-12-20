/*
 * The app's waiting mark (packages/app/src/components/status-ring/waiting.tsx and geometry.ts):
 * a circle of eight equal dashes and gaps, no centre and no motion, in the running blue. A dash,
 * not a gap, crosses twelve o'clock, so the mark is symmetric about both axes.
 */
const STROKE = 1.5;
const DASHES = 8;
const START_ANGLE = -90 - 360 / DASHES / 4;
/** The row's mark: 10 px, in the running ring's frame. */
export const WAITING_MARK_SIZE = 10;
/** As an icon, the ring sits on a Lucide circle's centreline, so it lines up with icons beside it. */
const ICON_RADIUS_SHARE = 10 / 24;

function round(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}

function ring(size: number, radius: number, color: string): string {
  const center = size / 2;
  const dash = round((2 * Math.PI * radius) / DASHES / 2);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">` +
    `<circle cx="${center}" cy="${center}" r="${round(radius)}" fill="none" stroke="${color}" ` +
    `stroke-width="${STROKE}" stroke-linecap="butt" stroke-dasharray="${dash} ${dash}" ` +
    `transform="rotate(${START_ANGLE} ${center} ${center})"/></svg>`
  );
}

/** The mark that stands in for the running ring on a waiting row. */
export function waitingMarkSvg(color: string): string {
  return ring(WAITING_MARK_SIZE, (WAITING_MARK_SIZE - STROKE) / 2, color);
}

/** The mark drawn at icon size, for the waiting count and the Waiting group heading. */
export function waitingIconSvg(size: number, color: string): string {
  return ring(size, size * ICON_RADIUS_SHARE, color);
}
