import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import pg from "pg";
import { createApp } from "./app.js";
import { readConfig } from "./config.js";
import { migrate } from "./schema.js";

/** A pretend person for Google sign-in: the "code" Google hands back is just their email. */
const part = (/** @type {object} */ o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const idToken = (/** @type {string} */ email) => {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: "https://accounts.google.com", aud: "test-id", sub: `sub-${email}`, email, email_verified: true, name: "Real Name", picture: "https://example.com/p.png", iat: now, exp: now + 3600 };
  return `${part({ alg: "RS256", kid: "test" })}.${part(claims)}.c2ln`;
};

/** The real API on an in-memory Postgres, with Google replaced. For tests and local use only. */
export async function createTestApp(/** @type {string} */ site, port = 0) {
  const db = await PGlite.create();
  const socket = new PGLiteSocketServer({ db, port: port || 20000 + Math.floor(Math.random() * 20000), host: "127.0.0.1" });
  await socket.start();
  const config = readConfig({
    DATABASE_URL: `postgres://postgres@${socket.getServerConn()}/postgres`,
    GOOGLE_CLIENT_ID: "test-id",
    GOOGLE_CLIENT_SECRET: "test-secret-for-local-use-only",
    APP_URL: site,
  });
  if (!config) throw new Error("Test settings are incomplete");
  const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 1 });
  await migrate(config, pool);

  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith("https://oauth2.googleapis.com/token")) return realFetch(input, init);
    const body = new URLSearchParams(input instanceof Request ? await input.text() : String(init?.body));
    return Response.json({ access_token: "secret-access", id_token: idToken(body.get("code") ?? ""), token_type: "Bearer", expires_in: 3600, scope: "openid email" });
  };
  const close = async () => {
    globalThis.fetch = realFetch;
    await pool.end();
    await socket.stop();
    await db.close();
  };
  return { app: createApp(config, pool), pool, config, close };
}
