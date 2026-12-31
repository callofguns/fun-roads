import pg from "pg";
import { readConfig } from "./config.js";
import { migrate } from "./schema.js";

// Runs before each Vercel build. Only the real site may change the real database.
const config = readConfig(process.env);
if (process.env.VERCEL_ENV !== "production") console.log("Not a production build, database left alone");
else if (!config) console.log("Ratings aren't set up yet, database left alone");
else {
  const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 1 });
  await migrate(config, pool);
  await pool.end();
  console.log("Database is up to date");
}
