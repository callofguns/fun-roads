export type Point = [lon: number, lat: number];

export interface Road {
  id: string;
  name: string;
  ref: string | null;
  from: string;
  to: string;
  km: number;
  minutes: number;
  /** Shown and ranked by. Starts as the map score and moves with driver ratings. */
  score: number;
  curves: number;
  scenery: number;
  quiet: number;
  flags: string[];
  line: Point[];
}

export interface Nearby {
  road: Road;
  miles: number;
}

export const NEARBY_MILES = 15;
const MILES_PER_DEGREE = 69.09;

/** Flat-earth offset in miles; accurate to well under 1% at these distances. */
function offset(from: Point, to: Point): [number, number] {
  const shrink = Math.cos((((from[1] + to[1]) / 2) * Math.PI) / 180);
  return [(to[0] - from[0]) * MILES_PER_DEGREE * shrink, (to[1] - from[1]) * MILES_PER_DEGREE];
}

export function milesBetween(a: Point, b: Point): number {
  return Math.hypot(...offset(a, b));
}

/** Distance to the closest part of the road, not just its ends. */
export function milesToRoad(from: Point, line: Point[]): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = offset(from, line[i - 1]);
    const [bx, by] = offset(from, line[i]);
    const [dx, dy] = [bx - ax, by - ay];
    const length = dx * dx + dy * dy;
    const t = length ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / length)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/** Roads within range, keeping the best-first order of the input. */
export function nearby(roads: Road[], from: Point, within = NEARBY_MILES): Nearby[] {
  return roads.map((road) => ({ road, miles: milesToRoad(from, road.line) })).filter((n) => n.miles <= within);
}

/** The end of the road to drive to: the closer one, or the first when we don't know where the driver is. */
export function startPoint(line: Point[], from: Point | null): Point {
  const [first, last] = [line[0], line[line.length - 1]];
  return from && milesBetween(from, last) < milesBetween(from, first) ? last : first;
}

export function mapLinks([lon, lat]: Point) {
  const to = `${lat},${lon}`;
  return {
    apple: `https://maps.apple.com/?daddr=${to}&dirflg=d`,
    google: `https://www.google.com/maps/dir/?api=1&destination=${to}&travelmode=driving`,
  };
}

export function formatMiles(miles: number): string {
  return `${miles < 0.1 ? "0.1" : miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi`;
}

export function roadMiles(road: Road): string {
  return formatMiles(road.km / 1.609344);
}

export function between(road: Road): string {
  return road.from === road.to ? `Near ${road.from}` : `${road.from} to ${road.to}`;
}

/** November to April, when snow, ice and gates are likely in New Hampshire. */
export function isWinter(date: Date): boolean {
  const month = date.getMonth();
  return month >= 10 || month <= 3;
}

/** The road's own shape as an SVG path, centred in a square. */
export function shapePath(line: Point[], size: number, inset: number): string {
  const points = line.map((p) => offset(line[0], p));
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = (size - inset * 2) / Math.max(maxX - minX, maxY - minY, 1e-6);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  let path = "";
  let last: [number, number] | null = null;
  points.forEach(([x, y], i) => {
    const at: [number, number] = [size / 2 + (x - cx) * scale, size / 2 - (y - cy) * scale];
    // Skip detail too small to see, but always keep the far end.
    if (last && i < points.length - 1 && Math.hypot(at[0] - last[0], at[1] - last[1]) < 0.7) return;
    path += `${last ? "L" : "M"}${at[0].toFixed(1)} ${at[1].toFixed(1)}`;
    last = at;
  });
  return path;
}
