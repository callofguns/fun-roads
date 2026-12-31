import { betterAuth } from "better-auth";

/** We only need to know that it's the same person, so nothing from Google beyond the email is kept. */
const withoutTokens = async (/** @type {Record<string, unknown>} */ account) => ({
  data: { ...account, accessToken: null, refreshToken: null, idToken: null },
});

/**
 * @param {import("./config.js").Config} config
 * @param {import("pg").Pool} database
 */
export function authOptions(config, database) {
  return /** @satisfies {import("better-auth").BetterAuthOptions} */ ({
    appName: "Fun Roads",
    baseURL: config.site,
    secret: config.sessionSecret,
    database,
    trustedOrigins: [config.site],
    socialProviders: {
      google: {
        clientId: config.googleId,
        clientSecret: config.googleSecret,
        disableDefaultScope: true,
        scope: ["openid", "email"],
        prompt: /** @type {const} */ ("select_account"),
        disableIdTokenSignIn: true,
        mapProfileToUser: () => ({ name: "Driver", image: undefined }),
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 90,
      // Deleting an account only removes someone's own ratings, so don't demand a new sign-in first.
      freshAge: 0,
    },
    user: { deleteUser: { enabled: true } },
    databaseHooks: {
      account: { create: { before: withoutTokens }, update: { before: withoutTokens } },
      session: { create: { before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }) } },
    },
    // Always on, including in tests, where the library would otherwise relax them.
    advanced: { disableOriginCheck: false, disableCSRFCheck: false },
    telemetry: { enabled: false },
  });
}

/** @param {Parameters<typeof authOptions>} args */
export const createAuth = (...args) => betterAuth(authOptions(...args));
