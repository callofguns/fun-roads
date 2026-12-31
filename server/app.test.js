import { afterAll, beforeAll, expect, test } from "vitest";
import { createApp } from "./app.js";
import { readConfig } from "./config.js";
import { migrate } from "./schema.js";
import { createTestApp } from "./testing.js";

const SITE = "https://fun-roads.test";
const ROAD = "kearsarge-mountain-road-4336-7185";
/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
beforeAll(async () => void (t = await createTestApp(SITE)));
afterAll(() => t.close());

/** A tiny browser: keeps cookies and sends the site's origin. */
function browser() {
  /** @type {Map<string, string>} */
  const jar = new Map();
  /** @param {string} path @param {string} [method] @param {unknown} [body] @param {Record<string, string>} [headers] */
  const call = async (path, method = "GET", body, headers = {}) => {
    const response = await t.app(new Request(SITE + path, {
      method,
      headers: { origin: SITE, "content-type": "application/json", cookie: [...jar].map((c) => c.join("=")).join("; "), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }));
    for (const c of response.headers.getSetCookie()) {
      const [, name, value] = /** @type {RegExpMatchArray} */ (c.match(/^([^=]+)=([^;]*)/));
      if (/max-age=0/i.test(c)) jar.delete(name);
      else jar.set(name, value);
    }
    return response;
  };
  const signIn = async (/** @type {string} */ email) => {
    const { url } = await (await call("/api/auth/sign-in/social", "POST", { provider: "google", callbackURL: "/" })).json();
    const state = new URL(url).searchParams.get("state");
    return { url: new URL(url), response: await call(`/api/auth/callback/google?code=${encodeURIComponent(email)}&state=${state}`) };
  };
  return { call, signIn, jar };
}
/** @param {ReturnType<typeof browser>} b @param {number | null} stars */
const rate = (b, stars, road = ROAD) => b.call("/api/me/rating", "PUT", { road, stars });

test("is off, not broken, before setup", async () => {
  const app = createApp(readConfig({}), null);
  expect(await (await app(new Request(`${SITE}/api/ratings`))).json()).toEqual({ enabled: false, roads: {} });
  expect((await app(new Request(`${SITE}/api/me`))).status).toBe(503);
});

test("visitors can read ratings but not rate", async () => {
  const b = browser();
  expect((await b.call("/api/ratings")).status).toBe(200);
  expect(await (await b.call("/api/me")).json()).toEqual({ email: null, ratings: {}, roads: {} });
  expect((await rate(b, 5)).status).toBe(401);
});

test("signs in with Google, asking only for the email", async () => {
  const b = browser();
  const { url, response } = await b.signIn("ann@example.com");
  expect(url.origin).toBe("https://accounts.google.com");
  expect(url.searchParams.get("redirect_uri")).toBe(`${SITE}/api/auth/callback/google`);
  expect(url.searchParams.get("scope")?.split(" ").sort()).toEqual(["email", "openid"]);
  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe("/");
  expect(response.headers.getSetCookie().find((c) => c.includes("session_token"))).toMatch(/HttpOnly.*SameSite=Lax/i);
  expect((await (await b.call("/api/me")).json()).email).toBe("ann@example.com");
});

test("stores no name, photo, tokens, address or device", async () => {
  await browser().signIn("private@example.com");
  const dump = JSON.stringify([
    (await t.pool.query('select * from "user"')).rows,
    (await t.pool.query("select * from account")).rows,
    (await t.pool.query("select * from session")).rows,
  ]);
  expect(dump).toContain("private@example.com");
  for (const secret of ["Real Name", "p.png", "secret-access", "eyJ"]) expect(dump).not.toContain(secret);
  for (const s of (await t.pool.query("select * from session")).rows) expect([s.ipAddress, s.userAgent]).toEqual([null, null]);
});

test("one changeable rating per person, averaged across people", async () => {
  const [a, b] = [browser(), browser()];
  await a.signIn("a@example.com");
  await b.signIn("b@example.com");
  expect((await (await rate(a, 2)).json()).summary).toEqual([2, 1]);
  expect((await (await rate(a, 5)).json()).summary).toEqual([5, 1]);
  expect((await (await rate(b, 4)).json()).summary).toEqual([4.5, 2]);
  const everyone = await (await b.call("/api/ratings")).json();
  expect(everyone).toEqual({ enabled: true, roads: { [ROAD]: [4.5, 2] } });
  expect(await (await a.call("/api/me")).json()).toEqual({ email: "a@example.com", ratings: { [ROAD]: 5 }, roads: { [ROAD]: [4.5, 2] } });
  expect((await (await rate(a, null)).json()).summary).toEqual([4, 1]);
  expect((await (await rate(b, null)).json()).summary).toBeNull();
});

test("rejects bad ratings and other websites", async () => {
  const b = browser();
  await b.signIn("c@example.com");
  for (const stars of [0, 6, 2.5, "5", undefined]) expect((await b.call("/api/me/rating", "PUT", { road: ROAD, stars })).status).toBe(400);
  expect((await rate(b, 5, "made-up-road")).status).toBe(400);
  expect((await b.call("/api/me/rating", "PUT", { road: ROAD, stars: 5 }, { origin: "https://evil.example" })).status).toBe(403);
});

test("sign-in needs the matching browser", async () => {
  const [victim, attacker] = [browser(), browser()];
  const { url } = await (await attacker.call("/api/auth/sign-in/social", "POST", { provider: "google", callbackURL: "/" })).json();
  await victim.call(`/api/auth/callback/google?code=attacker@example.com&state=${new URL(url).searchParams.get("state")}`);
  expect((await (await victim.call("/api/me")).json()).email).toBeNull();
});

test("won't send people to another website after sign-in", async () => {
  const response = await browser().call("/api/auth/sign-in/social", "POST", { provider: "google", callbackURL: "https://evil.example" });
  expect(response.status).toBe(403);
});

test("signing out ends the session", async () => {
  const b = browser();
  await b.signIn("d@example.com");
  const old = new Map(b.jar);
  expect((await b.call("/api/auth/sign-out", "POST", {})).status).toBe(200);
  for (const [k, v] of old) b.jar.set(k, v);
  expect((await (await b.call("/api/me")).json()).email).toBeNull();
});

test("deleting an account removes everything about the person", async () => {
  const b = browser();
  await b.signIn("gone@example.com");
  await rate(b, 1);
  expect((await b.call("/api/auth/delete-user", "POST", {})).status).toBe(200);
  expect((await t.pool.query(`select 1 from "user" where email = 'gone@example.com'`)).rowCount).toBe(0);
  expect((await t.pool.query("select 1 from rating where road_id = $1", [ROAD])).rowCount).toBe(0);
  expect((await t.pool.query(`select 1 from account where "accountId" = 'sub-gone@example.com'`)).rowCount).toBe(0);
});

test("setting up the database twice is harmless", async () => {
  await migrate(t.config, t.pool);
});
