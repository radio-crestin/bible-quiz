import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins";

const made = new Map<string, ReturnType<typeof create>>();

/** Accounts: email and password, and the OAuth sign-in Claude uses for MCP. Set up once: it is most of a request's work. */
export function authFor(env: Env, origin: string) {
  let auth = made.get(origin);
  if (!auth) made.set(origin, (auth = create(env, origin)));
  return auth;
}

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
    rateLimit: { enabled: true, storage: "database" },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    databaseHooks: {
      user: {
        create: {
          // The first account is the site's owner: the one who fills the public list.
          after: async (user) => {
            await env.DB.prepare("INSERT OR IGNORE INTO site (key, value) VALUES ('owner', ?)").bind(user.id).run();
          },
        },
      },
    },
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
