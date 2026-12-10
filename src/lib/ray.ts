/** A point on the pane, in pixels. */
export interface RayPoint {
  x: number;
  y: number;
}

/**
 * Where a ray that starts at `from` and runs through `through` leaves the pane, extended to the right: at the pane's right edge, or
 * at the top or bottom edge when it runs straight up or down (no run to the right at all).
 */
export function rayEnd(from: RayPoint, through: RayPoint, width: number, height: number): RayPoint {
  const dx = through.x - from.x;
  const dy = through.y - from.y;
  if (Math.abs(dx) < 1e-9) return { x: from.x, y: dy < 0 ? 0 : height };
  return { x: width, y: from.y + (dy / dx) * (width - from.x) };
}

/**
 * How far a point is from the drawn ray: from its start to where it leaves the pane. A point before the start is not on the ray,
 * however close it is to the line through it.
 */
export function distanceToRay(from: RayPoint, through: RayPoint, width: number, height: number, point: RayPoint): number {
  const end = rayEnd(from, through, width, height);
  const dx = end.x - from.x;
  const dy = end.y - from.y;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / length));
  return Math.hypot(from.x + t * dx - point.x, from.y + t * dy - point.y);
}
