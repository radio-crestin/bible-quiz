import { mcp } from "@better-auth/mcp";
import { type BetterAuthOptions, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { symmetricDecrypt } from "better-auth/crypto";
import { jwt } from "better-auth/plugins";
import { type Placeholder, type SQL, and, eq, getTableColumns, isNotNull, sql } from "drizzle-orm";
import { account, accounts, owner, session, site, user } from "../db/schema";
import type { Database } from "../host/db";
import { secretOf } from "../sites";
import { addressIn } from "../shared/address";
import { appleSecret, leaveApple } from "./apple";
import { takeKeys } from "./hosting";
import { inApp } from "./in-app";
import { resetMail, send } from "./mail";
import { lockOut } from "./people";

/** By the site and its address: each domain has its own accounts. */
const made = new WeakMap<Env, Map<string, ReturnType<typeof create>>>();

/** Google sign-in is there once the site has its two keys. */
export const hasGoogle = (env: Env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

/** Accounts: email and password, Google or Apple, and the OAuth sign-in that assistants use for MCP. Set up once: it is most of a request's work. */
export function authFor(env: Env, origin: string) {
  const its = made.get(env) ?? new Map<string, ReturnType<typeof create>>();
  made.set(env, its);
  let auth = its.get(origin);
  if (!auth) its.set(origin, (auth = create(env, origin)));
  return auth;
}

const hasPassword = async (db: Database, id: string) => (await db.read.select({ id: account.id }).from(account).where(and(eq(account.userId, id), isNotNull(account.password))).limit(1)).length > 0;
/** Only who they are is asked of Google and Apple, so the keys they give to the person's account there are not kept. But for one: with it Apple is told when the account here is deleted. Better Auth has encrypted it. */
const withoutTokens = async <T extends { providerId?: unknown; refreshToken?: unknown }>(account: T) => ({ data: { ...account, accessToken: null, refreshToken: account.providerId === "apple" ? account.refreshToken : null, idToken: null } });
/** Apple hears that this account is being deleted. It may take its time, or not answer: nobody waits for that. */
async function tellApple(env: Env, id: string) {
  const { APPLE } = env, [its] = APPLE ? await env.DB.read.select({ token: account.refreshToken }).from(account).where(and(eq(account.userId, id), eq(account.providerId, "apple"), isNotNull(account.refreshToken))).limit(1) : [];
  if (APPLE && its) void symmetricDecrypt({ key: secretOf(env), data: its.token! }).then((token) => leaveApple(APPLE, token)).catch(console.error);
}

/** Whose a session is: whoever is signed in asks it with every request, so it is one question that is known already, and not two that are put together each time. The rest is Better Auth's own way. */
const quicker = (db: Database, adapter: ReturnType<typeof drizzleAdapter>): typeof adapter => (options) => {
  const all = adapter(options), { onTop: _, topName: __, ...its } = getTableColumns(user); // what is ours it does not know, and would show
  const findOne = async (asked: Parameters<typeof all.findOne>[0]) => {
    const { model, where: [by, ...more], join, select } = asked;
    if (model !== "session" || by?.field !== "token" || (by.operator ?? "eq") !== "eq" || more.length || select || Object.keys(join ?? {}).join() !== "user") return all.findOne(asked);
    const [one] = await db.often("session", (read) => read.select({ session, user: its }).from(session).innerJoin(user, eq(user.id, session.userId)).where(eq(session.token, sql.placeholder("token"))), { token: by.value });
    return one ? { ...one.session, user: one.user } : null;
  };
  return { ...all, findOne: findOne as typeof all.findOne };
};

function create(env: Env, origin: string) {
  if (!env.BETTER_AUTH_SECRET) throw new Error("BETTER_AUTH_SECRET is not set");
  return betterAuth({
    appName: "Bible Quiz",
    baseURL: origin,
    secret: secretOf(env),
    database: quicker(env.DB, drizzleAdapter(env.DB.orm, { provider: "pg", schema: accounts, transaction: true })),
    telemetry: { enabled: false },
    logger: { log: (level, message) => console[level](message) }, // not the rest, which can hold emails
    user: {
      deleteUser: {
        enabled: true,
        // Their email leaves the list of who looks after this domain too, if it was theirs: whoever only typed it takes nobody off.
        beforeDelete: async ({ id }) => void (await tellApple(env, id), await takeKeys(env, id), await env.DB.write((db) => db.delete(owner).where(sql`${owner.email} = (SELECT lower(${user.email}) FROM ${user} WHERE ${user.id} = ${id} AND ${PROVEN})`))),
        // The rest goes with the account's row: every table that points to it says "on delete cascade".
        afterDelete: async ({ id }) => void (await env.DB.write((db) => db.delete(site).where(and(eq(site.key, "owner"), eq(site.value, id))))),
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      // Asked for at /api/forgot (index.ts), which counts the day's emails and says the page's language. The link holds its key
      // after a #, which a browser sends to nobody. An address the site had before leads to the new one, so the link does too.
      sendResetPassword: async ({ user, token }, request) => {
        const lang = request?.headers.get("accept-language") === "en" ? "en" : "ro";
        await send(env, resetMail(user.email, lang, env.APP_NAME, `${new URL(origin).host === env.MOVED_FROM ? env.MOVED_TO : origin}${addressIn(lang, "/new-password")}#${token}`));
      },
      resetPasswordTokenExpiresIn: 3600,
      revokeSessionsOnPasswordReset: true,
      onPasswordReset: async ({ user }) => {
        await lockOut(env.DB, user.id);
        await takeKeys(env, user.id);
      },
    },
    verification: { storeIdentifier: { default: "plain", overrides: { "reset-password:": "hashed" } } } as BetterAuthOptions["verification"], // who reads the database cannot use the links
    // Whoever made an account with a password never proved that its email is theirs. So a Google or an Apple account with that email is
    // turned away (Better Auth's own rule), until the person signs in with the password and joins the two: pages/account.tsx.
    socialProviders: {
      ...(hasGoogle(env) && { google: {
        clientId: env.GOOGLE_CLIENT_ID!,
        clientSecret: env.GOOGLE_CLIENT_SECRET!,
        prompt: "select_account",
        // A page at any of our domains can get Google's word on who somebody is, made out to us all. Were it taken here, whoever holds one domain could sign in at another
        // as anybody who opened theirs. So it is only taken from Google itself, for a sign-in that began at this very domain.
        disableIdTokenSignIn: true,
        disableDefaultScope: true,
        scope: ["openid", "email"], // not their name or picture
        // An email that Google itself has not checked counts as none, and nobody gets in without one.
        mapProfileToUser: (profile) => ({ email: profile.email_verified ? profile.email : "" }),
      } }),
      ...(env.APPLE && { apple: {
        clientId: env.APPLE.id,
        get clientSecret() { return appleSecret(env.APPLE!); },
        disableIdTokenSignIn: true, // as with Google
        disableDefaultScope: true,
        scope: ["email"], // not their name
        // Whoever hides their email from us has an address at Apple that leads to it. Whether it is proven may be said as a word, too.
        mapProfileToUser: (profile) => ({ email: String(profile.email_verified) === "true" ? profile.email : "" }),
      } }),
    },
    account: { updateAccountOnSignIn: false, encryptOAuthTokens: true },
    databaseHooks: {
      // The nickname is chosen in the panel, right after this: no name is taken from here, from Google or from Apple.
      user: { create: { before: async (user) => ({ data: { ...user, name: "", image: null } }) } },
      session: {
        create: { before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }) },
        delete: { after: async (session) => void (await takeKeys(env, session.userId, session.id).catch(console.error)) }, // signed out: the games they run are not run from there any more
      },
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
        if (session && !ctx.body?.password && (await hasPassword(env.DB, session.user.id))) throw new APIError("BAD_REQUEST", { code: "INVALID_PASSWORD" });
      }),
    },
    rateLimit: { enabled: true, storage: "database", customRules: { "/delete-user": { window: 10, max: 3 } } },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    disabledPaths: ["/request-password-reset", "/verify-password", "/token", "/update-user", "/oauth2/userinfo", "/oauth2/create-client", "/oauth2/update-client"], // the first: only through /api/forgot, which counts; the second: no page asks it, and it would let a password be guessed 100 times in 10 seconds; the last two: assistants register by themselves the last: a key given before the scopes below could still ask who the person is
    plugins: [
      inApp(),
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
  /** Whether they want to be on the online leaderboards; null: they never said, and are. */
  onTop: boolean | null;
  /** The name that is shown there: see src/db/schema.ts. */
  topName: string | null;
  email: string;
  /** Signs in with a password, and not only with Google or Apple. */
  password: boolean;
  /** An owner of this domain fills its public list and sees its /admin. No account becomes one by signing up: see isOwner. */
  owner: boolean;
  /** Sees the other domains too, and names who looks after each: whoever OWNER_EMAIL names, and only while at the main one. */
  all?: true;
}

/**
 * Whether the email of an account (a row of `user`) is proven. Anybody can sign up with an address that is not theirs. What proves it is Google or Apple, or a new password through
 * a link sent there: that also closes whatever was opened before (lockOut in people.ts), so whoever made the account first is out by then.
 */
export const PROVEN = sql<boolean>`(${user.emailVerified} OR EXISTS (SELECT 1 FROM ${account} WHERE ${account.userId} = ${user.id} AND ${account.providerId} IN ('google', 'apple')))`;
/** Whether it is the one that OWNER_EMAIL names. Without that setting, the one that `bun src/owner.ts` named. */
const first = (named: string | Placeholder): SQL => (named ? sql`(lower(${user.email}) = lower(${named}::text) AND ${PROVEN})` : sql`EXISTS (SELECT 1 FROM ${site} WHERE ${site.key} = 'owner' AND ${site.value} = ${user.id})`);
/** Whether it was named to look after this domain: admin.ts. */
export const NAMED = sql<boolean>`(${PROVEN} AND EXISTS (SELECT 1 FROM ${owner} WHERE ${owner.email} = lower(${user.email})))`;
/** Whether it is an owner of this domain. */
export const isOwner = (named: string | Placeholder) => sql<boolean>`(${first(named)} OR ${NAMED})`;

/** `came`: the session they come with. The owner is the owner only while it still stands: it may have been closed since it was looked at. */
export async function viewerById(env: Env, id: string, came?: string): Promise<Viewer | null> {
  const named = env.OWNER_EMAIL.trim(), place = named && sql.placeholder("named");
  const stands = came === undefined ? sql`true` : sql`EXISTS (SELECT 1 FROM ${session} WHERE ${session.id} = ${sql.placeholder("came")})`;
  const [row] = await env.DB.often(`viewer${named && " named"}${came === undefined ? "" : " came"}`, (read) => read.select({
    id: user.id, name: user.name, onTop: user.onTop, topName: user.topName, email: user.email,
    password: sql<boolean>`EXISTS (SELECT 1 FROM ${account} WHERE ${account.userId} = ${user.id} AND ${account.password} IS NOT NULL)`,
    owner: sql<boolean>`${isOwner(place)} AND ${stands}`, first: sql<boolean>`${first(place)} AND ${stands}`,
  }).from(user).where(eq(user.id, sql.placeholder("id"))), { id, named, came });
  if (!row) return null;
  const { first: all, ...viewer } = row;
  // Never at another domain: whoever holds that domain could stand between it and us, and what they caught there must open nothing here.
  return all && !env.SITE ? { ...viewer, all: true } : viewer;
}

/** Somebody, and which of their sign-ins they come with: never told to a page. */
export interface SignedIn { who: Viewer; from: string }

export async function signedIn(env: Env, request: Request, origin: string): Promise<SignedIn | null> {
  if (!request.headers.has("cookie")) return null;
  const session = await authFor(env, origin).api.getSession({ headers: request.headers });
  const who = session && (await viewerById(env, session.user.id, session.session.id));
  return who && { who, from: session.session.id };
}

export const viewerOf = async (env: Env, request: Request, origin: string): Promise<Viewer | null> => (await signedIn(env, request, origin))?.who ?? null;
