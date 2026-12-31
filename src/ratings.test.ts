import { expect, test } from "vitest";
import { blend, drivers } from "./ratings";

test("matches the agreed example: 60 points, 5 stars from 10 drivers", () => expect(blend(60, [5, 10])).toBe(70));
test("no ratings or 3 stars change nothing", () => {
  expect(blend(60, undefined)).toBe(60);
  expect(blend(60, [3, 500])).toBe(60);
});
test("one rating barely moves a road", () => expect(blend(60, [5, 1])).toBe(62));
test("never moves more than 20 points or leaves 0 to 100", () => {
  expect(blend(60, [5, 1e6])).toBe(80);
  expect(blend(60, [1, 1e6])).toBe(40);
  expect(blend(95, [5, 1e6])).toBe(100);
  expect(blend(10, [1, 1e6])).toBe(0);
});
test("counts drivers", () => expect([drivers(1), drivers(12)]).toEqual(["1 driver", "12 drivers"]));
