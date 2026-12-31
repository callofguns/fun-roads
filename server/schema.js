import { getMigrations } from "better-auth/db/migration";
import { authOptions } from "./auth.js";

/**
 * Creates any missing tables. Safe to run on every deployment.
 * @param {import("./config.js").Config} config
 * @param {import("pg").Pool} pool
 */
export async function migrate(config, pool) {
  const { runMigrations } = await getMigrations(authOptions(config, pool));
  await runMigrations();
  await pool.query(`
    create table if not exists rating (
      user_id text not null references "user" (id) on delete cascade,
      road_id text not null,
      stars smallint not null check (stars between 1 and 5),
      updated_at timestamptz not null default now(),
      primary key (user_id, road_id)
    )`);
  await pool.query("create index if not exists rating_road on rating (road_id)");
}
