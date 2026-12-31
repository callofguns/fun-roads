import { expect, test } from "vitest";
import data from "../data/roads.json";
import { between, formatMiles, isWinter, mapLinks, milesBetween, milesToRoad, nearby, shapePath, startPoint, type Point, type Road } from "./roads";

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

test("directions go to the closer end, or the first end without a location", () => {
  const line: Point[] = [[-72, 43], [-71, 43]];
  expect(startPoint(line, [-71.1, 43])).toEqual([-71, 43]);
  expect(startPoint(line, null)).toEqual([-72, 43]);
});

test("map links put latitude first", () => {
  const links = mapLinks([-71.5, 43.2]);
  expect(links.apple).toContain("daddr=43.2,-71.5");
  expect(links.google).toContain("destination=43.2,-71.5");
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
