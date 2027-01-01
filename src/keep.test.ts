import { beforeEach, expect, test, vi } from "vitest";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.resetModules();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

test("saved roads are newest first, without repeats, and survive a restart", async () => {
  const { saved } = await import("./keep");
  for (const id of ["a", "b", "a"]) saved.add(id);
  expect(saved.all).toEqual(["a", "b"]);
  saved.remove("b");
  vi.resetModules();
  expect((await import("./keep")).saved.all).toEqual(["a"]);
});

test("only the last six viewed roads are kept", async () => {
  const { recent } = await import("./keep");
  for (const id of "abcdefgh") recent.add(id);
  expect(recent.all.join("")).toBe("hgfedc");
  recent.clear();
  expect([recent.all.length, store.size]).toEqual([0, 0]);
});

test("damaged or blocked storage starts empty instead of failing", async () => {
  store.set("saved-roads", "{oops");
  store.set("recent-roads", '{"a":1}');
  let { saved, recent } = await import("./keep");
  expect([saved.all, recent.all]).toEqual([[], []]);
  vi.resetModules();
  vi.stubGlobal("localStorage", { getItem: () => { throw new Error(); }, setItem: () => { throw new Error(); } });
  ({ saved } = await import("./keep"));
  saved.add("a");
  expect(saved.has("a")).toBe(true);
});
