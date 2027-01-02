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
  /** Positions in `line` a maps app must pass through to stay on the road. */
  via: number[];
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

/** Google Maps takes three stops from a phone browser, and the start of the road is one of them. */
const GOOGLE_STOPS = 2;

/** The start, in-between stops and far end, beginning at the end nearer to `from`. */
export function stopsAlong(road: Road, from: Point | null): Point[] {
  const { line, via } = road;
  const stops = [0, ...via, line.length - 1].map((i) => line[i]);
  const last = stops[stops.length - 1];
  return from && milesBetween(from, last) < milesBetween(from, stops[0]) ? stops.reverse() : stops;
}

/** Whether Google Maps can be given enough stops to stay on the whole road. */
export const googleHolds = (road: Road) => road.via.length <= GOOGLE_STOPS;

/** Links that drive from wherever the person is to the road, then along all of it. */
export function routeLinks(road: Road, from: Point | null) {
  const stops = stopsAlong(road, from).map(([lon, lat]) => `${lat},${lon}`);
  const start = stops[0];
  const end = stops[stops.length - 1];
  const between = stops.slice(1, -1);
  const few = googleHolds(road) ? between : [1, 2].map((k) => between[Math.round((between.length - 1) * (k / 3))]);
  return {
    apple: `https://maps.apple.com/directions?${[start, ...between].map((s) => `waypoint=${s}&`).join("")}destination=${end}&mode=driving`,
    /** For Apple Maps before routes could be linked to: directions to the start of the road. */
    appleStart: `https://maps.apple.com/?daddr=${start}&dirflg=d`,
    google: `https://www.google.com/maps/dir/?api=1&waypoints=${[start, ...few].join("%7C")}&destination=${end}&travelmode=driving`,
  };
}

/** Apple Maps can be given a whole route from iOS 18.4 and macOS 15.4, which came with Safari 18.4. */
export function applePlansRoutes(userAgent: string): boolean {
  const [, major, minor] = userAgent.match(/Version\/(\d+)\.(\d+)/) ?? userAgent.match(/OS (\d+)_(\d+) like Mac/) ?? [];
  return !major || Number(major) > 18 || (Number(major) === 18 && Number(minor) >= 4);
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

/** Roads to suggest: in winter, without the ones known to close, unless that leaves nothing. */
export function openNow(roads: Road[], winter: boolean): Road[] {
  const open = winter ? roads.filter((r) => !r.flags.includes("seasonal")) : roads;
  return open.length ? open : roads;
}

/** A random road from the best third (at least five) that isn't in `seen`, or from all of those once every one was seen. */
export function surprise(roads: Road[], seen: ReadonlySet<string>, random = Math.random): Road {
  const good = roads.slice(0, Math.max(5, Math.ceil(roads.length / 3)));
  const fresh = good.filter((r) => !seen.has(r.id));
  const from = fresh.length ? fresh : good;
  return from[Math.floor(random() * from.length)];
}

/** The road's own shape, centred in a box. */
export function shapeSpots(line: Point[], width: number, inset: number, height = width): [number, number][] {
  const points = line.map((p) => offset(line[0], p));
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((width - inset * 2) / Math.max(maxX - minX, 1e-6), (height - inset * 2) / Math.max(maxY - minY, 1e-6));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return points.map(([x, y]) => [width / 2 + (x - cx) * scale, height / 2 - (y - cy) * scale]);
}

/** Spots as an SVG path. Skips detail too small to see, but always keeps the far end. */
export function spotsPath(spots: [number, number][]): string {
  let path = "";
  let last: [number, number] | null = null;
  spots.forEach((at, i) => {
    if (last && i < spots.length - 1 && Math.hypot(at[0] - last[0], at[1] - last[1]) < 0.7) return;
    path += `${last ? "L" : "M"}${at[0].toFixed(1)} ${at[1].toFixed(1)}`;
    last = at;
  });
  return path;
}

export const shapePath = (line: Point[], width: number, inset: number, height = width) => spotsPath(shapeSpots(line, width, inset, height));
