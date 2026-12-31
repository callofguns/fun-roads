import { hkdfSync } from "node:crypto";

/**
 * Settings, or null until the database and Google sign-in are both set up.
 * @param {Record<string, string | undefined>} env
 */
export function readConfig(env) {
  const { DATABASE_URL, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = env;
  if (!DATABASE_URL || !GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) return null;
  return {
    databaseUrl: DATABASE_URL,
    googleId: GOOGLE_CLIENT_ID.trim(),
    googleSecret: GOOGLE_CLIENT_SECRET.trim(),
    site: env.APP_URL || "https://fun-roads.vercel.app",
    // Signs the session cookies. Derived so there is one less secret to manage;
    // changing the Google secret signs everyone out.
    sessionSecret:
      env.BETTER_AUTH_SECRET ||
      Buffer.from(hkdfSync("sha256", GOOGLE_CLIENT_SECRET.trim(), "fun-roads", "session-cookies", 32)).toString("base64"),
  };
}
/** @typedef {NonNullable<ReturnType<typeof readConfig>>} Config */
