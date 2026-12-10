/**
 * A circular arc drawn through three points in pixels: its start, its end, and a third point on it that sets the curvature (so the
 * arc bows through that point). Three points that lie on a line have no circle: the arc is then the straight line between its ends.
 */
export interface ArcPoint {
  x: number;
  y: number;
}

export interface ArcCircle {
  x: number;
  y: number;
  r: number;
  /** Angles in radians, as canvas measures them (clockwise on screen, from the +x axis). */
  start: number;
  end: number;
  /** Whether the canvas draws the arc from `start` to `end` anticlockwise, which makes it pass through the third point. */
  anticlockwise: boolean;
}

const TWO_PI = Math.PI * 2;

/** The circle through a start, an end and a third point, with the angles of the arc from the start to the end through the third. Null when they are on a line. */
export function arcCircle(from: ArcPoint, to: ArcPoint, via: ArcPoint): ArcCircle | null {
  const d = 2 * (from.x * (to.y - via.y) + to.x * (via.y - from.y) + via.x * (from.y - to.y));
  const scale = Math.max(1, Math.abs(from.x) + Math.abs(from.y) + Math.abs(to.x) + Math.abs(to.y) + Math.abs(via.x) + Math.abs(via.y));
  if (Math.abs(d) < 1e-9 * scale) return null;
  const fromSq = from.x * from.x + from.y * from.y;
  const toSq = to.x * to.x + to.y * to.y;
  const viaSq = via.x * via.x + via.y * via.y;
  const x = (fromSq * (to.y - via.y) + toSq * (via.y - from.y) + viaSq * (from.y - to.y)) / d;
  const y = (fromSq * (via.x - to.x) + toSq * (from.x - via.x) + viaSq * (to.x - from.x)) / d;
  const r = Math.hypot(from.x - x, from.y - y);
  if (!Number.isFinite(r) || r === 0) return null;
  const start = Math.atan2(from.y - y, from.x - x);
  const end = Math.atan2(to.y - y, to.x - x);
  const mid = Math.atan2(via.y - y, via.x - x);
  // Clockwise sweeps (increasing angle) from the start: is the third point inside the sweep to the end?
  const sweep = (angle: number, origin: number) => (((angle - origin) % TWO_PI) + TWO_PI) % TWO_PI;
  const anticlockwise = sweep(mid, start) > sweep(end, start);
  return { x, y, r, start, end, anticlockwise };
}

/** The distance from a point to the arc (to the straight line between its ends when the three points are collinear). */
export function distanceToArc(from: ArcPoint, to: ArcPoint, via: ArcPoint, p: ArcPoint): number {
  const circle = arcCircle(from, to, via);
  if (!circle) {
    // A straight line through the three: as far as its outermost two points.
    const ends = [from, to, via].sort((u, v) => u.x - v.x || u.y - v.y);
    return distanceToSegment(ends[0]!, ends[2]!, p);
  }
  const angle = Math.atan2(p.y - circle.y, p.x - circle.x);
  const sweepOf = (target: number) => {
    const raw = circle.anticlockwise ? circle.start - target : target - circle.start;
    return ((raw % TWO_PI) + TWO_PI) % TWO_PI;
  };
  const total = sweepOf(circle.end);
  if (sweepOf(angle) <= total) return Math.abs(Math.hypot(p.x - circle.x, p.y - circle.y) - circle.r);
  // Off the ends of the arc: the nearer end point.
  return Math.min(Math.hypot(p.x - from.x, p.y - from.y), Math.hypot(p.x - to.x, p.y - to.y));
}

function distanceToSegment(a: ArcPoint, b: ArcPoint, p: ArcPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length));
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
}

/** Traces the arc into a canvas path (move to the start, then the arc, or a line when the points are on a line). */
export function traceArc(context: Pick<CanvasRenderingContext2D, 'moveTo' | 'lineTo' | 'arc'>, from: ArcPoint, to: ArcPoint, via: ArcPoint): void {
  const circle = arcCircle(from, to, via);
  context.moveTo(from.x, from.y);
  if (!circle) {
    context.lineTo(to.x, to.y);
    return;
  }
  context.arc(circle.x, circle.y, circle.r, circle.start, circle.end, circle.anticlockwise);
}
