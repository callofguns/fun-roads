import { expect, test, vi } from "vitest";

vi.stubGlobal("matchMedia", () => ({ matches: false }));
const { goesThrough } = await import("./swipe");

test("a long or quick swipe goes through, a short or slow one springs back", () => {
  expect(goesThrough(-200, 0, 390, "left")).toBe(true);
  expect(goesThrough(-60, -0.8, 390, "left")).toBe(true);
  expect(goesThrough(-60, -0.1, 390, "left")).toBe(false);
  expect(goesThrough(-12, -2, 390, "left")).toBe(false);
  expect(goesThrough(200, 0, 390, "right")).toBe(true);
});

test("changing your mind cancels it", () => {
  expect(goesThrough(-250, 0.6, 390, "left")).toBe(false);
  expect(goesThrough(40, 0, 390, "left")).toBe(false);
});
