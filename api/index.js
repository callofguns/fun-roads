import pg from "pg";
import { createApp } from "../server/app.js";
import { readConfig } from "../server/config.js";

const config = readConfig(process.env);
const pool = config && new pg.Pool({ connectionString: config.databaseUrl, max: 5, idleTimeoutMillis: 5000, connectionTimeoutMillis: 10000 });
// A dropped idle connection is replaced on the next query, so it must not stop the function.
pool?.on("error", (error) => console.error("Database connection lost", error.message));

export default { fetch: createApp(config, pool) };
