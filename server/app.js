import { readFileSync } from "node:fs";
import { createAuth } from "./auth.js";

/** @type {Set<string>} */
const roadIds = new Set(
  JSON.parse(readFileSync(new URL("../data/roads.json", import.meta.url), "utf8")).roads.map((/** @type {{ id: string }} */ r) => r.id),
);

/**
 * @param {unknown} body
 * @param {number} status
 * @param {string} cache
 */
const json = (body, status = 200, cache = "private, no-store") => Response.json(body, { status, headers: { "Cache-Control": cache } });

/**
 * The whole API as one function from request to response.
 * @param {import("./config.js").Config | null} config
 * @param {import("pg").Pool | null} pool
 */
export function createApp(config, pool) {
  if (config && pool) return ratingsApp(config, pool);
  return async (/** @type {Request} */ request) =>
    new URL(request.url).pathname === "/api/ratings" ? json({ enabled: false, roads: {} }) : json({ error: "Ratings aren't set up yet" }, 503);
}

/**
 * @param {import("./config.js").Config} config
 * @param {import("pg").Pool} pool
 */
function ratingsApp(config, pool) {
  const auth = createAuth(config, pool);
  const summary = "select road_id, avg(stars)::float8 as average, count(*)::int as count from rating";

  /** @param {Request} request */
  async function handle(request) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/auth/")) return auth.handler(request);

    if (pathname === "/api/ratings" && request.method === "GET") {
      const { rows } = await pool.query(`${summary} group by road_id`);
      const roads = Object.fromEntries(rows.map((r) => [r.road_id, [r.average, r.count]]));
      const response = json({ enabled: true, roads }, 200, "public, no-cache");
      // Shared by everyone and holds nothing personal, so Vercel's cache can absorb most of the traffic.
      response.headers.set("Vercel-CDN-Cache-Control", "max-age=30, stale-while-revalidate=60");
      return response;
    }

    if (pathname === "/api/me" && request.method === "GET") {
      const session = await auth.api.getSession({ headers: request.headers });
      if (!session) return json({ email: null, ratings: {}, roads: {} });
      // The averages come along because the shared ones above can be a minute behind this driver's own changes.
      const { rows } = await pool.query(
        `select mine.road_id, mine.stars, avg(every.stars)::float8 as average, count(*)::int as count
         from rating mine join rating every using (road_id) where mine.user_id = $1 group by mine.road_id, mine.stars`,
        [session.user.id],
      );
      return json({
        email: session.user.email,
        ratings: Object.fromEntries(rows.map((r) => [r.road_id, r.stars])),
        roads: Object.fromEntries(rows.map((r) => [r.road_id, [r.average, r.count]])),
      });
    }

    if (pathname === "/api/me/rating" && request.method === "PUT") {
      if (request.headers.get("origin") !== new URL(config.site).origin) return json({ error: "Wrong origin" }, 403);
      const session = await auth.api.getSession({ headers: request.headers });
      if (!session) return json({ error: "Sign in to rate roads" }, 401);
      const body = await request.json().catch(() => null);
      const road = body?.road;
      const stars = body?.stars;
      if (typeof road !== "string" || !roadIds.has(road)) return json({ error: "Unknown road" }, 400);
      if (stars === null) await pool.query("delete from rating where user_id = $1 and road_id = $2", [session.user.id, road]);
      else if (Number.isInteger(stars) && stars >= 1 && stars <= 5) {
        await pool.query(
          `insert into rating (user_id, road_id, stars) values ($1, $2, $3)
           on conflict (user_id, road_id) do update set stars = excluded.stars, updated_at = now()`,
          [session.user.id, road, stars],
        );
      } else return json({ error: "Stars must be 1 to 5" }, 400);
      const { rows } = await pool.query(`${summary} where road_id = $1 group by road_id`, [road]);
      return json({ stars, summary: rows[0] ? [rows[0].average, rows[0].count] : null });
    }

    return json({ error: "Not found" }, 404);
  }

  return async (/** @type {Request} */ request) => {
    try {
      return await handle(request);
    } catch (error) {
      console.error("API error", error);
      return json({ error: "Something went wrong" }, 500);
    }
  };
}
