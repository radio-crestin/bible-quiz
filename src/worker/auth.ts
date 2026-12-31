import type { Database } from "../host/db";
import { mcp } from "@better-auth/mcp";
import { type BetterAuthOptions, betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { jwt } from "better-auth/plugins";
import { addressIn } from "../shared/address";
import { resetMail, send } from "./mail";
import { lockOut } from "./people";

const made = new Map<string, ReturnType<typeof create>>();

/** Google sign-in is there once the site has its two keys. */
export const hasGoogle = (env: Env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

/** Accounts: email and password or Google, and the OAuth sign-in that assistants use for MCP. Set up once: it is most of a request's work. */
export function authFor(env: Env, origin: string) {
  let auth = made.get(origin);
  if (!auth) made.set(origin, (auth = create(env, origin)));
  return auth;
}

const passwordOf = (db: Database, id: string) => db.prepare('SELECT 1 FROM account WHERE "userId" = ? AND password IS NOT NULL').bind(id).first();
const withoutTokens = async <T extends object>(account: T) => ({ data: { ...account, accessToken: null, refreshToken: null, idToken: null } });

function create(env: Env, origin: string) {
  if (!env.BETTER_AUTH_SECRET) throw new Error("BETTER_AUTH_SECRET is not set");
  return betterAuth({
    appName: "Bible Quiz",
    baseURL: origin,
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB.pool,
    telemetry: { enabled: false },
    logger: { log: (level, message) => console[level](message) }, // not the rest, which can hold emails
    user: {
      deleteUser: {
        enabled: true,
        // The rest goes with the account's row: every table that points to it says "on delete cascade".
        afterDelete: async ({ id }) => void (await env.DB.prepare("DELETE FROM site WHERE key = 'owner' AND value = ?").bind(id).run()),
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      // Asked for at /api/forgot (index.ts), which counts the day's emails and says the page's language. The link holds its key
      // after a #, which a browser sends to nobody. An address the site had before leads to the new one, so the link does too.
      sendResetPassword: async ({ user, token }, request) => {
        const lang = request?.headers.get("accept-language") === "en" ? "en" : "ro";
        await send(env, resetMail(user.email, lang, `${new URL(origin).host === env.MOVED_FROM ? env.MOVED_TO : origin}${addressIn(lang, "/new-password")}#${token}`));
      },
      resetPasswordTokenExpiresIn: 3600,
      revokeSessionsOnPasswordReset: true,
      onPasswordReset: ({ user }) => lockOut(env.DB, user.id),
    },
    verification: { storeIdentifier: { default: "plain", overrides: { "reset-password:": "hashed" } } } as BetterAuthOptions["verification"], // who reads the database cannot use the links
    // Whoever made an account with a password never proved that its email is theirs. So a Google account with that email is
    // turned away (Better Auth's own rule), until the person signs in with the password and joins the two: pages/account.tsx.
    socialProviders: hasGoogle(env) ? {
      google: {
        clientId: env.GOOGLE_CLIENT_ID!,
        clientSecret: env.GOOGLE_CLIENT_SECRET!,
        prompt: "select_account",
        disableDefaultScope: true,
        scope: ["openid", "email"], // not their name or picture
        // An email that Google itself has not checked counts as none, and nobody gets in without one.
        mapProfileToUser: (profile) => ({ email: profile.email_verified ? profile.email : "" }),
      },
    } : {},
    account: { updateAccountOnSignIn: false },
    databaseHooks: {
      // The nickname is chosen in the panel, right after this: no name is taken from here or from Google.
      user: { create: { before: async (user) => ({ data: { ...user, name: "", image: null } }) } },
      session: { create: { before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }) } },
      // Only who they are is asked of Google, so the keys it gives to their account there are not kept.
      account: { create: { before: withoutTokens }, update: { before: withoutTokens } },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // ChatGPT doesn't say what it asks access for. Its key would then be for nothing, and /mcp refuses it: so it is for /mcp, the only thing there is.
        if (ctx.path === "/oauth2/authorize" || ctx.path === "/oauth2/token") {
          const from = ctx.method === "POST" ? "body" : "query";
          return ctx[from]?.resource ? undefined : { context: { [from]: { resource: `${origin}/mcp` } } };
        }
        // An assistant may name an address that hears of each sign-out, and Better Auth waits for its answer, up to 5 seconds, while a new password lets nobody in (index.ts). None needs it here.
        if (ctx.path === "/oauth2/register") delete ctx.body?.backchannel_logout_uri;
        if (ctx.path !== "/delete-user") return;
        const session = await getSessionFromCtx(ctx);
        // The page says which account it shows: in another window, someone else may have signed in since.
        if (session && ctx.query?.of && ctx.query.of !== session.user.id) throw new APIError("CONFLICT", { code: "OTHER_ACCOUNT" });
        // Better Auth takes a fresh sign-in as enough. But who finds a laptop open should not delete an account that has a password.
        if (session && !ctx.body?.password && (await passwordOf(env.DB, session.user.id))) throw new APIError("BAD_REQUEST", { code: "INVALID_PASSWORD" });
      }),
    },
    rateLimit: { enabled: true, storage: "database", customRules: { "/delete-user": { window: 10, max: 3 } } },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    disabledPaths: ["/request-password-reset", "/verify-password", "/token", "/update-user", "/oauth2/userinfo", "/oauth2/create-client", "/oauth2/update-client"], // the first: only through /api/forgot, which counts; the second: no page asks it, and it would let a password be guessed 100 times in 10 seconds; the last two: assistants register by themselves the last: a key given before the scopes below could still ask who the person is
    plugins: [
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        loginPage: "/login",
        consentPage: "/consent",
        resource: `${origin}/mcp`,
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",
        // An assistant works on quizzes and stays connected. It has no way to ask who the person is: no name, no email.
        scopes: ["offline_access"],
        signedQueryExpiresIn: 3600, // whoever forgot their password goes to their email and back before they sign in
        // Everyone's ChatGPT comes from OpenAI's few addresses, so 20 a minute from one (the library's own limit) could cut people off. A key is far too long to guess.
        rateLimit: { token: { window: 60, max: 120 } },
      }),
    ],
  });
}

export interface Viewer {
  id: string;
  /** The nickname, empty until the person chooses one in the panel. */
  name: string;
  /** Whether they want to be on the online leaderboards; null: not asked yet. */
  onTop: boolean | null;
  email: string;
  /** Signs in with a password, and not only with Google. */
  password: boolean;
  /** The site's owner alone fills the public list and sees /admin. No account becomes it by signing up: see OWNER. */
  owner: boolean;
}

/**
 * Whether the account `u` is the site's owner. ?1 is OWNER_EMAIL: once it is set it alone decides, and only for an account whose email is proven.
 * Anybody can sign up with an address that is not theirs. What proves it is Google, or a new password through a link sent there: that also closes
 * whatever was opened before (lockOut in people.ts), so whoever made the account first is out by then.
 */
export const OWNER = `CASE WHEN ?1::text <> '' THEN lower(u.email) = lower(?1::text) AND (u."emailVerified" OR EXISTS (SELECT 1 FROM account WHERE "userId" = u.id AND "providerId" = 'google'))
  ELSE EXISTS (SELECT 1 FROM site WHERE key = 'owner' AND value = u.id) END`;

/** `session`: the one they come with. The owner is the owner only while it still stands: it may have been closed since it was looked at. */
export async function viewerById(env: Env, id: string, session?: string): Promise<Viewer | null> {
  const row = await env.DB.prepare(
    `SELECT u.id, name, "onTop", email, EXISTS (SELECT 1 FROM account WHERE "userId" = u.id AND password IS NOT NULL) AS password, (${OWNER}) AND (?3::text IS NULL OR EXISTS (SELECT 1 FROM session WHERE id = ?3::text)) AS owner FROM "user" u WHERE u.id = ?2`,
  )
    .bind(env.OWNER_EMAIL.trim(), id, session ?? null)
    .first<Viewer>();
  return row;
}

export async function viewerOf(env: Env, request: Request, origin: string): Promise<Viewer | null> {
  if (!request.headers.has("cookie")) return null;
  const session = await authFor(env, origin).api.getSession({ headers: request.headers });
  return session && viewerById(env, session.user.id, session.session.id);
}
