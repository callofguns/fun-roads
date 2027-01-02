import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { driveAlong, lengthOf, thereAndBack, type Spot } from "./drive";
import { shapeSpots, type Road } from "./roads";

const bend: Spot[] = [[0, 0], [100, 0], [100, 100]];

test("faces the way it's going", () => {
  const poses = driveAlong(bend);
  expect(poses[2].angle).toBeCloseTo(0);
  expect(poses[poses.length - 3].angle).toBeCloseTo(90);
});

test("takes longer through a bend than on a straight", () => {
  const poses = driveAlong(bend);
  const pace = (x: number, y: number) => {
    const i = poses.findIndex((p) => Math.hypot(p.x - x, p.y - y) < 6);
    return poses[i + 1].at - poses[i].at;
  };
  expect(pace(98, 2)).toBeGreaterThan(pace(50, 0) * 1.3);
});

test("every road repeats without a jump or a spin", () => {
  const { roads } = JSON.parse(readFileSync("data/roads.json", "utf8")) as { roads: Road[] };
  for (const road of roads) {
    const line = shapeSpots(road.line, 340, 20, 200);
    const poses = thereAndBack(line);
    const [first, last] = [poses[0], poses[poses.length - 1]];
    expect(Math.hypot(first.x - last.x, first.y - last.y), road.id).toBeLessThan(0.01);
    expect(Math.cos(((last.angle - first.angle) * Math.PI) / 180), road.id).toBeCloseTo(1);
    expect(lengthOf(line), road.id).toBeGreaterThan(40);
    for (let i = 1; i < poses.length; i++) {
      expect(poses[i].at, road.id).toBeGreaterThan(poses[i - 1].at);
      expect(Math.abs(poses[i].angle - poses[i - 1].angle), road.id).toBeLessThanOrEqual(180.01);
    }
  }
});
