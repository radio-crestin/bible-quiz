/**
 * The whole site in one process: bun src/server.ts. `bun src/prepare.ts` first, for the database.
 * REDIS_URL: with it several copies of the site may run beside each other, and all of them are one site (src/host/live.ts). Without it there is one at a time: a second one waits until the first has stopped.
 * DATABASE_URL and BETTER_AUTH_SECRET must be set; for the rest see src/settings.ts and src/worker/env.d.ts.
 * PORT, METRICS_PORT; HOSTS: the main site's addresses, with commas (it does not start without them, but on this machine alone: HOST=127.0.0.1); other domains: SITES in src/settings.ts; BEHIND_PROXY=1 where only the proxy can reach it;
 * MEDIA_URL, MEDIA_SECRET: the program that keeps people's pictures and videos (src/files.ts), and the secret that both know. Without them nobody can add any, and the rest works as always. MEDIA_THROUGH=1 where browsers cannot reach the bucket: the files then come through the site;
 * CLOSED=1: only a page that says "back in a few minutes", while the data is moved.
 */
import { Database } from "./host/db";
import { Link } from "./host/link";
import { LiveHost } from "./host/live";
import { Across } from "./host/locks";
import { missing } from "./host/migrate";
import { type Handler, atOnce, files, limiter, newest, serve } from "./host/serve";
import { settings } from "./settings";
import { sitesIn } from "./sites";
import { LIMITS } from "./shared/limits";
import { PIECE } from "./shared/media";
import { Alone } from "./worker/alone";
import { appleOf } from "./worker/apple";
import { LONGEST } from "./worker/choose";
import { closed } from "./worker/closed";
import app, { shelfChanged } from "./worker/index";
import { Media } from "./worker/media";
import { Online } from "./worker/online";
import { playingHere } from "./worker/playing";
import { PostHog } from "./worker/posthog";
import { Push } from "./worker/push";
import { type Fault, Refused } from "./worker/quizzes";
import { GameRoom } from "./worker/room";
import { Vault } from "./worker/vault";
import { bringRomanian } from "./worker/verses";

const { DATABASE_URL, BETTER_AUTH_SECRET, PORT = "8787", METRICS_PORT, HOSTS, BEHIND_PROXY, CLOSED, MEDIA_URL = "", MEDIA_SECRET = "", REDIS_URL } = process.env;
if (!DATABASE_URL || !BETTER_AUTH_SECRET) throw new Error("DATABASE_URL and BETTER_AUTH_SECRET must be set");

const { HOST = "0.0.0.0" } = process.env;
const hosts = HOSTS?.split(",").map((h) => h.trim()).filter(Boolean);
// The links in emails are made from the address that was asked for: never from one that is not ours.
if (!hosts?.length && !["127.0.0.1", "localhost", "::1"].includes(HOST)) throw new Error("HOSTS must name the site's addresses, unless only this machine can reach it");

// What a visitor asks for may not take longer than this, nor keep the games from being saved: those have connections of their own.
// PostgreSQL there takes 50 in all, some of them its own. So each of several copies has fewer: while a new version comes there are four for a moment, and all four together may have 44 with two more domains.
const link = REDIS_URL && CLOSED !== "1" ? new Link(REDIS_URL) : undefined;
const most = link ? { db: 4, saving: 3, other: 2 } : { db: 12, saving: 4, other: 4 };
const db = new Database(DATABASE_URL, { max: most.db, statement_timeout: 15_000 });
const saving = new Database(DATABASE_URL, { max: most.saving, query_timeout: 20_000 }); // a database that went away without a word does not hold them up for ever
const live = new LiveHost(saving, undefined, link);
live.errors.Refused = ({ fault, detail, at }: { fault: Fault; detail?: string; at?: Refused["at"] }) => new Refused(fault, detail, at);
await link?.start();
const across = link && new Across(saving);
/** What a limit is called among the copies of the site, which count together. */
const as = (name: string) => link && { name, link };
const pages = process.env.PAGES ?? "dist";
/** What the site needs to work at one address. `kind`: how its rooms are kept apart from those of the other domains. */
const roomsOf = (kind: string, env: () => Env) => ({ ROOMS: live.namespace(`${kind}room`, GameRoom, env), VAULT: live.namespace(`${kind}vault`, Vault, env), ONLINE: live.namespace(`${kind}online`, Online, env) });
const { protocol } = new URL(settings.MOVED_TO);
const others = sitesIn(settings.SITES, [...(hosts ?? []), new URL(settings.MOVED_TO).host, settings.MOVED_FROM]);
/** Each domain's files are written down in its own part of the database; the room for all of them together is one. */
const everywhere = ["public", ...others.map(({ host }) => host)];
const mediaOf = (db: Database) => new Media(db, MEDIA_URL, MEDIA_SECRET, undefined, everywhere);
const env: Env = {
  ...settings,
  SITE: "",
  OTHERS: new Map(),
  DB: db,
  // On the machine of whoever works on the pages, they change while the site runs: scripts/local/pages.ts.
  ASSETS: await (process.env.PAGES_FRESH ? newest(pages) : files(pages, link)),
  ...roomsOf("", () => env),
  COPIES: live,
  SIGNING_IN: new Alone(across),
  MEDIA: mediaOf(db),
  // Files that one person begins to send in an hour, and all of a neighbourhood.
  UPLOADS: limiter({ limit: 60, period: 3600 }, as("UPLOADS")),
  UPLOADS_WIDE: limiter({ limit: 300, period: 3600 }, as("UPLOADS_WIDE")),
  STEPS: new PostHog({ url: settings.TRIAL_OF ? "" : settings.POSTHOG_URL, token: settings.POSTHOG_TOKEN, site: settings.MOVED_TO }),
  // Apart from the rest, so that what is counted never takes the place of somebody who joins a game. A step past it is only not counted.
  TOLD: limiter({ limit: 6000, period: 60 }, as("TOLD")),
  // All that one address asks for. The biggest game has 500 players, a building may have two such halls on one Wi-Fi, and a phone that comes by the home page asks eight times to join.
  REQUESTS: limiter({ limit: 12000, period: 60 }, as("REQUESTS")),
  // One line at home may have many networks (IPv6), so what is dear counts for all of its neighbourhood too: src/worker/index.ts.
  GAMES_WIDE: limiter({ limit: 120, period: 60 }, as("GAMES_WIDE")),
  SEARCHES_WIDE: limiter({ limit: 1200, period: 60 }, as("SEARCHES_WIDE")),
  // Chapters of the Bible that nobody opened yet: these are asked for elsewhere, which takes about 180 a minute from all of us.
  CHAPTERS: limiter({ limit: 40, period: 60 }, as("CHAPTERS")),
  FILES: limiter({ limit: 5, period: 60 }, as("FILES")),
  // A whole hall may come from one address: what it asks for opens one room for each quiz at most.
  GAMES: limiter({ limit: 20, period: 60 }, as("GAMES")),
  REPORTS: limiter({ limit: 60, period: 60 }, as("REPORTS")),
  OPINIONS: limiter({ limit: 1200, period: 60 }, as("OPINIONS")), // two from each phone of a whole hall, which comes to the end at once
  NEW_ANSWERS: limiter({ limit: 20, period: 60 }, as("NEW_ANSWERS")),
  PLAYERS: limiter({ limit: 400, period: 60 }, as("PLAYERS")),
  SEARCHES: limiter({ limit: 240, period: 60 }, as("SEARCHES")),
  WISHING: atOnce(LONGEST, as("WISHING")),
  BETTER_AUTH_SECRET,
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  APPLE: appleOf(process.env, settings.APPLE_TEAM),
  PUSH: new Push(appleOf(process.env, settings.APPLE_TEAM), process.env.FIREBASE_KEY, { apple: settings.APNS_URL, google: settings.FCM_URL }),
  TELNYX_API_KEY: process.env.TELNYX_API_KEY,
  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
};
for (const { host, settings: own } of others) {
  const home = `${protocol}//${host}`;
  const DB = new Database(DATABASE_URL, { schema: host, max: most.other, statement_timeout: 15_000 }); // few, as every domain has its own
  const its: Env = {
    ...env, ...own, SITE: host, OTHERS: new Map(), MAIN: { DB: env.DB, MOVED_TO: env.MOVED_TO, APP_NAME: env.APP_NAME }, DB,
    ...roomsOf(`${host}/`, () => its),
    MEDIA: mediaOf(DB),
    STEPS: new PostHog({ url: settings.TRIAL_OF ? "" : settings.POSTHOG_URL, token: settings.POSTHOG_TOKEN, site: home }),
    MOVED_FROM: "", MOVED_TO: home, OPENAI_CHALLENGE: "", MCP_REGISTRY_PROOF: "", APPLE_TEAM: "", ANDROID_KEYS: "", PUSH: new Push(undefined, undefined), // the app is the main one's
  };
  (env.OTHERS as Map<string, Env>).set(host, its);
}
const all = [env, ...env.OTHERS.values()], envOf = (site: string) => env.OTHERS.get(site) ?? env;
live.onAll("playing", (site: string) => playingHere(envOf(site)));
live.onAll("shelf changed", (site: string) => shelfChanged(envOf(site)));
/** The site at the address that was asked for. Any address that is neither the main one's nor in SITES was refused before this: `hosts` below. */
const answer: Handler<Env> = (request, _, ctx) => (app.fetch as Handler<Env>)(request, env.OTHERS.get(new URL(request.url).host) ?? env, ctx);
const shut = CLOSED === "1";
// Its tables come first: src/prepare.ts. Until they are there it answers nobody, whoever started it, and takes no game from the version before.
for (let told = false; !shut; await Bun.sleep(1000)) {
  const files = await missing(saving, `${import.meta.dir}/../migrations`, [...env.OTHERS.keys()]);
  if (!files.length) break;
  if (!told) console.error(`The database is not ready for this version: waiting until src/prepare.ts has run ${files.join(", ")}`);
  told = true;
}
if (!shut) await live.start();
let stopping = false;
// By one copy of the site at a time: whichever would have this object, if there was one.
const brings = () => !stopping && live.has("bible", "ro");
if (!shut && settings.BIBLE_RO) void (async () => {
  for (let done = false; !done && !stopping; ) {
    if (brings()) await bringRomanian(env.DB, settings.BIBLE_RO, { going: brings }), done = brings();
    else await Bun.sleep(5000);
  }
})();

const site = serve({
  handler: shut ? closed : answer,
  env,
  live: shut ? undefined : live,
  port: Number(PORT),
  hostname: HOST,
  metricsPort: METRICS_PORT ? Number(METRICS_PORT) : undefined,
  behindProxy: BEHIND_PROXY === "1",
  linger: HOST === "127.0.0.1" ? 0 : undefined, // on this machine alone nobody is sent to another copy
  maxMessage: 16 * 1024, // what a phone says is far shorter: src/worker/room.ts
  // The pages know these words. In all it is at most 240 MB of the pod's 1 GB, beside the games (src/host/live.ts).
  limits: {
    body: (request) => (request.method === "PUT" && /^\/(-|api)\/media\//.test(new URL(request.url).pathname) ? PIECE : LIMITS.bytes * 2),
    inTime: 55_000, // a piece of a file, from a slow phone
    refuse: (status) => Response.json(status === 413 ? { error: "invalid", detail: "too large", at: { path: [], code: "too_big" } } : { error: "slow" }, { status, headers: { "retry-after": "60" } }),
  },
  hosts: hosts && [...hosts, ...env.OTHERS.keys()],
  ready: shut ? undefined : () => saving.pool.query("SELECT 1"),
});
console.log(`The site is at http://127.0.0.1:${site.server.port}${shut ? ", closed" : ""}`);

for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.on(signal, () => void (stopping = true, site.stop()).then(() => across?.close()).then(() => Promise.all([saving.close(), ...all.flatMap((e) => [e.DB.close(), e.STEPS.flush()])])).then(() => process.exit(0), (error) => (console.error(error), process.exit(1))));
