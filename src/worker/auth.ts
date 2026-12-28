import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins";

const made = new Map<string, ReturnType<typeof create>>();

/** Google sign-in is there once the site has its two keys. */
export const hasGoogle = (env: Env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

/** Accounts: email and password or Google, and the OAuth sign-in Claude uses for MCP. Set up once: it is most of a request's work. */
export function authFor(env: Env, origin: string) {
  let auth = made.get(origin);
  if (!auth) made.set(origin, (auth = create(env, origin)));
  return auth;
}

const withoutTokens = async <T extends object>(account: T) => ({ data: { ...account, accessToken: null, refreshToken: null, idToken: null } });

function create(env: Env, origin: string) {
  if (!env.BETTER_AUTH_SECRET) throw new Error("BETTER_AUTH_SECRET is not set");
  // Any of a few: hashing is slow on purpose, and one object does one thing at a time.
  const vault = () => env.VAULT.get(env.VAULT.idFromName(`vault-${Math.floor(Math.random() * 8)}`));
  return betterAuth({
    appName: "Bible Quiz",
    baseURL: origin,
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB,
    telemetry: { enabled: false },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      password: {
        hash: (password) => vault().hash(password),
        verify: ({ hash, password }) => vault().verify(hash, password),
      },
    },
    // Whoever made an account with a password never proved that its email is theirs. So a Google account with that email is
    // turned away (Better Auth's own rule), until the person signs in with the password and joins the two: pages/account.tsx.
    socialProviders: hasGoogle(env) ? {
      google: {
        clientId: env.GOOGLE_CLIENT_ID!,
        clientSecret: env.GOOGLE_CLIENT_SECRET!,
        prompt: "select_account",
        // An email that Google itself has not checked counts as none, and nobody gets in without one.
        mapProfileToUser: (profile) => ({ email: profile.email_verified ? profile.email : "" }),
      },
    } : {},
    account: { updateAccountOnSignIn: false },
    databaseHooks: {
      // Only who they are is asked of Google, so the keys it gives to their account there are not kept.
      account: { create: { before: withoutTokens }, update: { before: withoutTokens } },
    },
    rateLimit: { enabled: true, storage: "database" },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    disabledPaths: ["/token"],
    plugins: [
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        loginPage: "/login",
        consentPage: "/consent",
        resource: `${origin}/mcp`,
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",
      }),
    ],
  });
}

export interface Viewer {
  id: string;
  name: string;
  /** The site's owner alone fills the public list. No account becomes it by itself: `bun run owner`. */
  owner: boolean;
}

export async function viewerById(env: Env, id: string): Promise<Viewer | null> {
  const row = await env.DB.prepare(
    `SELECT id, name, EXISTS (SELECT 1 FROM site WHERE key = 'owner' AND value = user.id) AS owner FROM user WHERE id = ?`,
  )
    .bind(id)
    .first<{ id: string; name: string; owner: number }>();
  return row && { id: row.id, name: row.name, owner: Boolean(row.owner) };
}

export async function viewerOf(env: Env, request: Request, origin: string): Promise<Viewer | null> {
  if (!request.headers.has("cookie")) return null;
  const session = await authFor(env, origin).api.getSession({ headers: request.headers });
  return session && viewerById(env, session.user.id);
}
