import { expect, test } from "vitest";
import data from "../data/roads.json";
import { applePlansRoutes, between, formatMiles, googleHolds, isWinter, milesBetween, milesToRoad, nearby, openNow, routeLinks, shapePath, stopsAlong, surprise, type Point, type Road } from "./roads";

const roads = data.roads as unknown as Road[];
const concord: Point = [-71.5376, 43.2081];
const manchester: Point = [-71.4548, 42.9956];

test("distance between two cities is right", () => {
  expect(milesBetween(concord, manchester)).toBeCloseTo(15.3, 0);
});

test("distance is measured to the middle of a road, not only its ends", () => {
  const line: Point[] = [[-72, 43], [-71, 43]];
  expect(milesToRoad([-71.5, 43.01], line)).toBeCloseTo(0.69, 1);
});

test("nearby keeps the ranking and the 15 mile limit", () => {
  const found = nearby(roads, concord);
  expect(found.length).toBeGreaterThan(5);
  expect(Math.max(...found.map((n) => n.miles))).toBeLessThanOrEqual(15);
  const scores = found.map((n) => n.road.score);
  expect(scores).toEqual([...scores].sort((a, b) => b - a));
});

test("nothing is nearby from Boston's south shore", () => {
  expect(nearby(roads, [-70.8, 42.1])).toEqual([]);
});

const simple = { line: [[-72, 43], [-71.8, 43.1], [-71.5, 43.2], [-71, 43]], via: [2] } as unknown as Road;

test("the route starts at the closer end, or the first end without a location", () => {
  expect(stopsAlong(simple, null)).toEqual([[-72, 43], [-71.5, 43.2], [-71, 43]]);
  expect(stopsAlong(simple, [-71.1, 43])).toEqual([[-71, 43], [-71.5, 43.2], [-72, 43]]);
});

test("map links go to the road, then along it, latitude first", () => {
  const { apple, appleStart, google } = routeLinks(simple, null);
  const a = new URL(apple).searchParams;
  expect([a.get("source"), a.getAll("waypoint"), a.get("destination"), a.get("mode")]).toEqual([null, ["43,-72", "43.2,-71.5"], "43,-71", "driving"]);
  const g = new URL(google).searchParams;
  expect([g.get("origin"), g.get("waypoints"), g.get("destination"), g.get("travelmode")]).toEqual([null, "43,-72|43.2,-71.5", "43,-71", "driving"]);
  expect(new URL(appleStart).searchParams.get("daddr")).toBe("43,-72");
});

test("every road has valid stops and fits Google's limit of three", () => {
  for (const road of roads) {
    expect(road.via.every((i, k) => i > (road.via[k - 1] ?? 0) && i < road.line.length - 1), road.id).toBe(true);
    for (const from of [null, road.line[road.line.length - 1]]) {
      const points = new URL(routeLinks(road, from).google).searchParams.get("waypoints")!.split("|");
      expect(points.length, road.id).toBeLessThanOrEqual(3);
      expect(new Set(points).size, road.id).toBe(points.length);
    }
  }
  expect(roads.filter((r) => !googleHolds(r)).map((r) => r.id)).toEqual(["nh-175-4386-7163"]);
});

test("older Apple Maps versions are recognised", () => {
  const iphone = (os: string, rest: string) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${rest}`;
  expect(applePlansRoutes(iphone("17_6", "Version/17.6 Mobile/15E148 Safari/604.1"))).toBe(false);
  expect(applePlansRoutes(iphone("18_3", "CriOS/130.0 Mobile/15E148 Safari/604.1"))).toBe(false);
  expect(applePlansRoutes(iphone("18_4", "Mobile/15E148"))).toBe(true);
  expect(applePlansRoutes(iphone("18_6", "Version/26.1 Mobile/15E148 Safari/604.1"))).toBe(true);
  expect(applePlansRoutes("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36")).toBe(true);
});

test("winter runs November to April", () => {
  const months = Array.from({ length: 12 }, (_, m) => isWinter(new Date(2027, m, 15)));
  expect(months).toEqual([true, true, true, true, false, false, false, false, false, false, true, true]);
});

test("text formats", () => {
  expect(formatMiles(3.44)).toBe("3.4 mi");
  expect(formatMiles(12.6)).toBe("13 mi");
  expect(between({ from: "Gilsum", to: "Gilsum" } as Road)).toBe("Near Gilsum");
});

test("every road shape fits its thumbnail", () => {
  for (const road of roads) {
    const numbers = shapePath(road.line, 44, 6).match(/-?[\d.]+/g)!.map(Number);
    expect(Math.min(...numbers)).toBeGreaterThanOrEqual(5.9);
    expect(Math.max(...numbers)).toBeLessThanOrEqual(38.1);
  }
});

test("winter suggestions leave out roads known to close, unless that's all there is", () => {
  const closes = roads.filter((r) => r.flags.includes("seasonal"));
  expect(closes.length).toBeGreaterThan(0);
  expect(openNow(roads, true).length).toBe(roads.length - closes.length);
  expect(openNow(roads, false)).toBe(roads);
  expect(openNow(closes, true)).toBe(closes);
});

test("surprises come from the best third and don't repeat until all were seen", () => {
  const few = roads.slice(0, 30);
  const seen = new Set<string>();
  for (let i = 0; i < 10; i++) seen.add(surprise(few, seen).id);
  expect([...seen].sort()).toEqual(few.slice(0, 10).map((r) => r.id).sort());
  expect(few.slice(0, 10)).toContain(surprise(few, seen));
  expect(surprise(few.slice(0, 2), new Set([few[0].id]))).toBe(few[1]);
});

test("wide shapes fill a wide box without leaving it", () => {
  for (const road of roads) {
    const points = shapePath(road.line, 340, 20, 200).match(/-?[\d.]+/g)!.map(Number);
    const [xs, ys] = [points.filter((_, i) => i % 2 === 0), points.filter((_, i) => i % 2)];
    expect(Math.min(...xs) >= 19.9 && Math.max(...xs) <= 320.1 && Math.min(...ys) >= 19.9 && Math.max(...ys) <= 180.1, road.id).toBe(true);
  }
});
