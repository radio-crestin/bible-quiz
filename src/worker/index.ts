import { requireMcpAuth } from "@better-auth/mcp";
import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import { type Context, type ExecutionContext, Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { netOf } from "../host/held";
import { Away, Unheard } from "../host/link";
import { Crowded } from "../host/live";
import { addressIn, isEnglish, languageOf, pageOf } from "../shared/address";
import { chaptersIn } from "../shared/bible";
import { quizProblems, playable, slideProblems } from "../shared/check";
import { OWN_WAY, SORTS } from "../shared/protocol";
import { PAPERS, isPaper, wordsOf as paperWords } from "../shared/papers";
import { titled } from "../shared/listed";
import { MADE } from "../shared/limits";
import { MEDIA_ID } from "../shared/media";
import { LIMITS, question, quizSchema } from "../shared/quiz";
import { COUNTRIES, type Country, LEAST_QUESTIONS, asksFor } from "../shared/battle";
import { KNOWN, NEW, type Taste, isOurs } from "../shared/memory";
import { NEAR } from "../shared/near";
import { EVERY, type Part } from "../shared/parts";
import { drawName, drawOf, isGeneral, isRandom } from "../shared/random";
import { ORDERS } from "../shared/ranks";
import { nameOf } from "../shared/names";
import { warmUpSchema } from "../shared/warm-up";
import { type Viewer, authFor, hasGoogle, signedIn, viewerById, viewerOf } from "./auth";
import { chapters } from "./chapters";
import type { Played } from "./game";
import { accountKey, isGuestKey, newSecret, ratingFor, secretHash } from "./hashes";
import { headIn } from "./head";
import { byLink, factsOf, groups, llmsTxt, markdownFor, pageFor, pageOnce, robotsTxt, sitemap, subjects as subjectsOf } from "./listed";
import { pictureFile } from "./pictures";
import { appSignIn } from "./in-app";
import { invite, isInvite, takeInvite } from "./invites";
import { hasMail, takeOne } from "./mail";
import { FRONT, front } from "./front";
import { OwnerNotes } from "./notes";
import { newRoom } from "./online";
import { inOneLine, keepOpinion, opinions } from "./opinions";
import { withoutAnswer } from "./questions";
import { type Chosen, type Step, WISH, WISHES, grant, hasAI, tellNearlyAll } from "./choose";
import { AS_EVENTS, events } from "./events";
import { APP, APP_LINKS } from "../shared/app";
import { isVisitor, mayCount, told } from "./posthog";
import { fileAbout, rename, setOnTop, showAs, stillAllowed } from "./people";
import { Quizzes, Refused, need } from "./quizzes";
import { setWarmUp, warmUpOf, warmUpToPlay } from "./warm-up";
import { DECISIONS, DoubtsDesk } from "./doubts";
import { Reports } from "./reports";
import { Admin, type AdminSite, PEOPLE_SORTS, QUIZ_SORTS, SHOW } from "./admin";
import { crowdOf, playingNow } from "./playing";
import { hostedBy, keepHosting, lendKey } from "./hosting";
import { keepHome } from "./waiting";
import type { OnShelf } from "./plays";
import { Results, type Whose } from "./results";
import { claimGuest, ladderOf, ranking } from "./rating";
import { easeFor, questionFacts } from "./ranks";
import { forgetGames, keepGame, keptGames } from "./solo";
import { drawFor, drawn } from "./random";
import { remember } from "./memory";
import { remembered } from "./remembered";
import { sourceOf } from "./source";
import { meeting, roomOf } from "./stubs";
import { GONE, hasEbiblia } from "./shelf";
import { GUIDE, TOOLS, whyNot } from "./tools";
import { onTrial } from "./trial";
import { updateFor } from "./updates";
import { chapterIn } from "./verses";
import { version } from "../../server.json";

type App = { Bindings: Env; Variables: { /** In the admin area: the domain that is looked at, and whether they may look at every one. */ at: Env; all: boolean } };
const app = new Hono<App>();
const CODE = "/api/games/:code{[0-9]{6}}";

/** What each request has to say. Made once, here: making one takes far longer than checking with it. */
/** What a page tells of whoever opens a game: how hard their questions should be, which they had lately, and which to ask them again. */
const TASTE = z.object({ level: z.number().min(0).max(1), seen: z.array(z.string().max(60)).max(1000), missed: z.array(z.string().max(60)).max(50) }).optional();
const ASKS = {
  FORGOT: z.object({ email: z.email().max(254).toLowerCase(), lang: z.enum(["ro", "en"]) }),
  LINK: z.object({ token: z.string().max(100) }),
  NAME: z.object({ name: z.string(), top: z.boolean().default(false) }),
  PLAYS_AS: z.object({ quizId: z.string(), name: z.string() }),
  ON_TOP: z.object({ onTop: z.boolean() }),
  ORDER: z.object({ sort: z.enum(SORTS), search: z.string().optional(), theme: z.string().optional(), about: z.string().optional(), count: z.coerce.number().optional() }),
  CHANGE: z.object({ version: z.number().int(), quiz: z.unknown() }),
  GAME: z.object({ quizId: z.string(), friends: z.union([z.boolean(), z.literal("unless-aloud")]).default(false), alone: z.boolean().default(false), apart: z.boolean().default(false), battle: z.enum(COUNTRIES).optional(), taste: TASTE }),
  OTHER_QUIZ: z.object({ quizId: z.string(), token: z.string(), taste: TASTE }),
  MEMORY: z.object({ level: z.number().min(0).max(1), at: z.number().int().min(0), known: z.record(z.string().refine(isOurs), z.tuple([z.number().int().min(0).max(KNOWN), z.number().int().min(0).max(100_000)])) }),
  CORRECTION: z.object({ quizId: z.string(), was: question.required({ id: true }), now: z.unknown() }),
  ONLINE: z.object({ quizId: z.string(), battle: z.enum(COUNTRIES).optional(), taste: TASTE }),
};

const originOf = (c: Context<App>) => new URL(c.req.url).origin;
const isOldAddress = (c: Context<App>) => new URL(c.req.url).host === c.env.MOVED_FROM;
/** Where the site's pages are, for a link that someone keeps. */
const homeOf = (c: Context<App>) => (isOldAddress(c) ? c.env.MOVED_TO : originOf(c));
const quizzesFor = async (c: Context<App>) => new Quizzes(c.env.DB, await viewerOf(c.env, c.req.raw, originOf(c)), c.env.MEDIA);
const reportsFor = async (c: Context<App>) => new Reports(c.env.DB, await viewerOf(c.env, c.req.raw, originOf(c)));
/** The address someone comes from; for IPv6 the network, as one home or server has a whole /64 of them. */
const networkOf = (c: Context<App>) => {
  const address = c.req.header("cf-connecting-ip") ?? "local";
  if (!address.includes(":")) return address;
  const [before = [], after = []] = address.split("::").map((part) => part.split(":"));
  return [...before, ...Array<string>(Math.max(0, 8 - before.length - after.length)).fill("0"), ...after].slice(0, 4).join(":");
};
/** Each domain counts for itself: whoever holds one could say there that a visitor comes from any address. */
const here = (c: Context<App>, who: string) => (c.env.SITE ? `${c.env.SITE} ${who}` : who);
/** False when this address asks too often. The address is counted for a minute, and kept nowhere. */
const inPace = async (c: Context<App>, by: Limit) => (await by.limit({ key: here(c, networkOf(c)) })).success;
/** The same for the /48 around it: one line at home may have 256 networks or more, and what is dear is counted for all of them together too. */
const inWidePace = async (c: Context<App>, by: Limit) => (await by.limit({ key: here(c, netOf(c.req.header("cf-connecting-ip") ?? "local")) })).success;

app.onError((error, c) => {
  if (error instanceof Crowded) return c.json({ error: "slow" }, 429);
  // The game is at another copy of the site, which cannot be asked for a moment. `again`: nothing was done, and the next try may come to that copy itself; a page tries by itself (call in src/client/api.ts).
  if (error instanceof Away) return c.json({ error: "server", ...(error instanceof Unheard && { again: true }) }, 503);
  if (error instanceof Refused) return c.json({ error: error.fault, detail: error.detail, at: error.at }, error.status);
  if (error instanceof z.ZodError) return c.json({ error: "invalid", detail: z.prettifyError(error) }, 422);
  console.error(error);
  return c.json({ error: "server" }, 500);
});

// Nothing here goes over plain http, where a hall's Wi-Fi could read a password. This machine's own address has no https.
app.use("*", async (c, next) => {
  const url = new URL(c.req.url);
  if (url.protocol !== "http:" || ["127.0.0.1", "localhost"].includes(url.hostname) || url.hostname.endsWith(".localhost")) return next();
  url.protocol = "https:";
  url.port = "";
  return c.redirect(url.href, 308);
});

// Another domain comes through its owner's Cloudflare, with whatever is set there: it may hide the emails in a page, hold its scripts back or add its own. Not where the page says this.
app.use("*", async (c, next) => {
  await next();
  if (c.env.SITE && c.res.headers.get("content-type")?.startsWith("text/html")) c.res.headers.append("cache-control", "no-transform");
});

// Chrome gives web MCP to a page that shows a token of its trial. One for another domain does nothing.
app.use("*", async (c, next) => {
  await next();
  if (c.env.WEBMCP_TRIAL && c.res.headers.get("content-type")?.startsWith("text/html")) c.res.headers.append("origin-trial", c.env.WEBMCP_TRIAL);
});

app.use("*", onTrial);

// The proofs that this address is ours, for the directories that list the tools: ChatGPT's, and the open MCP registry.
for (const [path, proof] of [["openai-apps-challenge", "OPENAI_CHALLENGE"], ["mcp-registry-auth", "MCP_REGISTRY_PROOF"]] as const)
  app.get(`/.well-known/${path}`, (c) => (c.env[proof] ? c.text(c.env[proof]) : c.notFound()));

// Which links a phone may open in the app, and that the app may fill in the passwords kept for the site: app/, docs/app.md.
app.get("/.well-known/apple-app-site-association", (c) => {
  const its = `${c.env.APPLE_TEAM}.${APP}`;
  return c.env.APPLE_TEAM ? c.json({ applinks: { details: [{ appIDs: [its], components: APP_LINKS.map((link) => ({ "/": link })) }] }, webcredentials: { apps: [its] } }) : c.notFound();
});
app.get("/.well-known/assetlinks.json", (c) => {
  const keys = c.env.ANDROID_KEYS.split(",").map((key) => key.trim()).filter(Boolean);
  const relation = ["delegate_permission/common.handle_all_urls", "delegate_permission/common.get_login_creds"];
  return keys.length ? c.json([{ relation, target: { namespace: "android_app", package_name: APP, sha256_cert_fingerprints: keys } }]) : c.notFound();
});

/** A step somebody took, for PostHog. Before the limit below, so that it takes no place of theirs in it; and with no word of whether it was counted. */
app.post("/api/steps", async (c) => {
  const site = originOf(c);
  if (c.env.STEPS.takes(site) && c.req.header("origin") === site && mayCount(c.req.raw.headers) && isVisitor(c.req.raw.headers) && (await inPace(c, c.env.TOLD))) {
    const { visit, ...step } = told.parse(await body(c));
    c.env.STEPS.add(step, visit);
  }
  return c.body(null, 204);
});
/** A quiz that an assistant made: no page tells of it. Its requests may well say that they are a robot's, as ChatGPT's do. */
const madeByAssistant = (c: Context<App>, tool: string) => void (tool === "create_quiz" && c.env.STEPS.takes(originOf(c)) && mayCount(c.req.raw.headers) && c.env.STEPS.add({ step: "quiz made" }, Bun.randomUUIDv7()));

// Everything a page asks for counts here, before all else: Cloudflare's own limit for this domain leaves out what comes by OWN_WAY.
// It is wide enough for the biggest game, all from one address. What must stay rarer has a limit of its own: sign-in (Better Auth's), emails, new games.
app.use("/api/*", async (c, next) => ((await inPace(c, c.env.REQUESTS)) ? next() : c.json({ error: "slow" }, 429)));

// Many of these answers are one person's own, and all of them change: nothing on the way, nor the browser, keeps one that doesn't say that it may.
app.use("/api/*", async (c, next) => {
  await next();
  if (c.res.status !== 101 && !c.res.headers.has("cache-control")) c.header("cache-control", "no-store"); // a socket's answer has to stay the very same one: src/host/live.ts
});

const ticking = new WeakSet<Env>(); // once for each domain is enough: the clock then goes on by itself
/** Before anything is kept that must go later, the hourly clean-up is going. */
const clock = (c: Context<App>) => void (!ticking.has(c.env) && c.executionCtx.waitUntil(c.env.VAULT.get(c.env.VAULT.idFromName("clock")).tick().then(() => void ticking.add(c.env))));
/**
 * A new password through an emailed link closes all that was opened before it, and proves whose the account is: the site's owner is known by that. But a sign-in, or a change of
 * the password, that had already looked at the old one would write its session or its own password after it. So a reset is alone: what began before it ends first and is closed
 * with the rest, and what comes after finds the new password. What asks Google or Apple stays out of this: it may take long, and there they themselves say who somebody is.
 * Only a reset that can do something is alone. One with a made-up link changes nothing, and anybody can send any number of them.
 */
/** Whether an email's link still works. Its key is far too long to guess. */
async function linkWorks(c: Context<App>, token: string) {
  const link = await (await authFor(c.env, originOf(c)).$context).internalAdapter.findVerificationValue(`reset-password:${token}`);
  return Boolean(link && link.expiresAt > new Date()) || isInvite(c.env, token);
}
const newPassword = z.object({ token: z.string().max(100), newPassword: z.string() });
/** A reset, written again with only what was read here, so that Better Auth reads the same in it; and whether it can do something. */
async function resetOf(c: Context<App>, asked: Request): Promise<{ request: () => Promise<Request>; works: boolean }> {
  const { data } = newPassword.safeParse(await asked.json().catch(() => null));
  const headers = new Headers(asked.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json");
  const context = await authFor(c.env, originOf(c)).$context, { minPasswordLength: least, maxPasswordLength: most } = context.password.config;
  // The link of somebody who was named to look after this domain gives the key of a reset: invites.ts. Asked for only once it is alone, and with a password that will be taken.
  const request = async () => new Request(`${originOf(c)}/api/auth/reset-password`, { method: "POST", headers, body: JSON.stringify(data ? { ...data, token: (works && (await takeInvite(c.env, context, data.token))) || data.token } : {}) });
  const works = Boolean(data && data.newPassword.length >= least && data.newPassword.length <= most && (await linkWorks(c, data.token)));
  return { request, works };
}
/**
 * All of the sign-in library that is open here: what our pages ask it, Google's and Apple's way back, and what an assistant needs to sign a person in. It has some twenty other addresses, which nobody needs
 * and some of which hand a page the keys of the person's sessions; and a new version of it may bring more. Each one is in docs/who-sees-what.md, with who may use it.
 */
const SIGN_IN = new Set([
  "POST sign-up/email", "POST sign-in/email", "POST sign-in/social", "POST link-social", "GET callback/google", "GET callback/apple", "POST callback/apple", "GET error", "POST sign-out", "POST reset-password", "POST delete-user",
  "POST app/begin", "GET app/hand", "POST app/take",
  "GET .well-known/oauth-authorization-server", "GET jwks", "POST oauth2/register", "GET oauth2/authorize", "POST oauth2/authorize", "GET oauth2/public-client", "POST oauth2/consent",
  "POST oauth2/token", "POST oauth2/revoke", "POST oauth2/introspect",
]);
app.use("/api/auth/*", async (c, next) => (SIGN_IN.has(`${c.req.method} ${new URL(c.req.url).pathname.slice("/api/auth/".length)}`) ? next() : c.json({ error: "missing" }, 404)));
// Apple sends people back with a form from its own page, and a browser leaves this site's cookies out of that. So it is told to ask again, with them, as when it comes from Google. The name that Apple adds is left out.
app.post("/api/auth/callback/apple", async (c) => {
  const said = new URLSearchParams(await c.req.text());
  return c.redirect(`/api/auth/callback/apple?${new URLSearchParams(["state", "code", "error"].flatMap((name) => { const its = said.get(name); return its === null ? [] : [[name, its]]; }))}`, 303);
});
app.on(["GET", "POST"], ["/api/auth/*", "/.well-known/*"], async (c) => {
  clock(c);
  const { pathname } = new URL(c.req.url), asked = c.req.raw;
  // Read to its end first, so that nobody holds the others up by sending slowly.
  const request = asked.body ? new Request(asked, { body: await asked.arrayBuffer() }) : asked;
  const answer = (to: Request) => authFor(c.env, originOf(c)).handler(to);
  if (/^\/api\/auth\/(callback\/|sign-in\/social$|link-social$)/.test(pathname)) return answer(request);
  if (c.req.method === "POST" && pathname.replace(/\/+$/, "") === "/api/auth/reset-password") {
    const reset = await resetOf(c, request);
    const go = async () => answer(await reset.request());
    return reset.works ? c.env.SIGNING_IN.alone(go) : go();
  }
  return c.env.SIGNING_IN.among(() => answer(request));
});

// Sign-in is a cookie: only this site's own pages may change anything with it.
app.use("/api/*", async (c, next) => {
  const from = c.req.header("origin");
  if (from && from !== originOf(c)) return c.json({ error: "origin" }, 403);
  if (c.req.method !== "GET" && !from) return c.json({ error: "origin" }, 403);
  await next();
});

/** Google or Apple, for the app for phones: src/worker/in-app.ts. The app is this site's alone, not that of the other domains. */
app.get("/api/app/sign-in/:way", async (c) => (c.env.SITE ? c.json({ error: "missing" }, 404) : appSignIn(authFor(c.env, originOf(c)), c.req.param("way"), c.req.query("check"), c.req.raw.headers)));
/** Whether the site has a newer version of the app's screens than the app that asks: src/worker/updates.ts. */
app.get("/api/app/updates", (c) => updateFor(c.req.raw, (path) => c.env.ASSETS.fetch(new Request(new URL(path, originOf(c)))), originOf(c)));

/** What the pages say about the site itself: whether Google and Apple sign-in, emails and quizzes described in words work here, and who answers for people's data. In doubt ebiblia.pro is named, so that they come without the database too. */
app.get("/api/site", async (c) => c.json({ google: hasGoogle(c.env), apple: Boolean(c.env.APPLE), calls: c.env.PUSH.phones, mail: hasMail(c.env), ai: hasAI(c.env), files: c.env.MEDIA.on, controller: c.env.CONTROLLER, contact: c.env.CONTACT, ebiblia: await hasEbiblia(c.env.DB).catch(() => true) }));
// Apart from the facts above, so that no page waits for GitHub.
const source = remembered();
app.get("/api/source", async (c) => c.json({ url: await sourceOf(c.env.SOURCE, source) }));

/** A chapter of the Bible, to read a verse where it stands: /api/bible/ro/43/3 is John 3. The same for everyone. From the database; until all of it is there, in a new site's first minutes, from where that has it. */
const chapterOf = chapters();
app.get("/api/bible/:lang{ro|en}/:book{[0-9]{1,2}}/:chapter{[0-9]{1,3}}", async (c) => {
  const book = Number(c.req.param("book")) - 1, chapter = Number(c.req.param("chapter"));
  if (!chapter || chapter > chaptersIn(book)) throw new Refused("missing");
  const lang = c.req.param("lang") as "ro" | "en";
  return c.json((await chapterIn(c.env.DB, lang, book, chapter)) ?? (await chapterOf(lang, book, chapter, c.env.BIBLE_RO, () => inWidePace(c, c.env.CHAPTERS))), 200, { "cache-control": "public, max-age=86400" });
});

const meOf = (c: Context<App>) => viewerOf(c.env, c.req.raw, originOf(c));
app.get("/api/me", async (c) => {
  const viewer = await meOf(c);
  return c.json(viewer && { ...viewer, reports: await new Reports(c.env.DB, viewer).count(), ...(viewer.owner && { waiting: await new Admin(c.env.DB, c.env.MEDIA).waiting(), doubts: await DoubtsDesk.count(c.env.DB) }) });
});
/** An email with a link to choose a new password. The answer never says whether there is such an account, and does not wait for the email: how long that takes would say it. */
app.post("/api/forgot", async (c) => {
  if (!hasMail(c.env)) throw new Refused("missing");
  const { email, lang } = ASKS.FORGOT.parse(await body(c));
  clock(c);
  const known = await takeOne(c.env, email, c.req.header("cf-connecting-ip") ?? "local", Date.now());
  const mailIt = () => authFor(c.env, originOf(c)).api.requestPasswordReset({ body: { email }, request: new Request(c.req.url, { headers: { "accept-language": lang } }) });
  // A second later, and the same wait without an account: work that begins at once, or a request that is kept open, changes the time of the answer by a little that can be measured.
  c.executionCtx.waitUntil(Bun.sleep(1000).then(async () => void (known && (await mailIt()))).catch(console.error));
  return c.body(null, 204);
});
/** Asked before the page is shown, so that nobody thinks up a password for nothing. */
app.post("/api/forgot/link", async (c) => {
  const { token } = ASKS.LINK.parse(await body(c));
  return c.json({ works: await linkWorks(c, token) });
});
/** `of` says whose account the page shows: another one may have signed in since it was drawn. */
const whoseThis = (c: Context<App>, who: Viewer) => {
  if ((c.req.query("of") ?? who.id) !== who.id) throw new Refused("changed");
  return who;
};
app.post("/api/me/name", async (c) => {
  const who = whoseThis(c, need(await meOf(c)));
  const { name, top } = ASKS.NAME.parse(await body(c));
  return c.json({ name: await rename(c.env.DB, who, name, top) });
});
/** Whether they are on the online leaderboards, for all their browsers. Off, what is there goes at once. */
app.post("/api/me/top", async (c) => {
  const who = whoseThis(c, need(await meOf(c)));
  const { onTop } = ASKS.ON_TOP.parse(await body(c));
  await setOnTop(c.env.DB, who, onTop);
  if (!onTop) await new Results(c.env.DB).remove(await ownResults(c, who, undefined));
  return c.body(null, 204);
});
app.get("/api/me/data", async (c) => {
  const who = whoseThis(c, need(await meOf(c)));
  if (!(await c.env.FILES.limit({ key: who.id })).success) return c.json({ error: "slow" }, 429);
  const pieces = fileAbout(c.env.DB, who);
  let next = await pieces.next(); // what goes wrong here is still an error, and not half a file
  const text = new TextEncoder();
  const file = new ReadableStream<Uint8Array>({
    async pull(to) {
      if (next.done) return to.close();
      to.enqueue(text.encode(next.value));
      next = await pieces.next();
    },
    cancel: () => void pieces.return(undefined),
  });
  return c.body(file, 200, { "content-type": "application/json", "content-disposition": "attachment", "cache-control": "no-store" });
});

/** A search looks through every quiz there is, so one address may ask only so often. */
const mayLook = async (c: Context<App>) => { if (!(await inPace(c, c.env.SEARCHES)) || !(await inWidePace(c, c.env.SEARCHES_WIDE))) throw new Refused("slow"); };
app.get("/api/quizzes", async (c) => {
  if (c.req.query("search") !== undefined) await mayLook(c);
  const quizzes = await quizzesFor(c);
  const { mine, search, theme, about, from, count, ids } = c.req.query();
  if (mine !== undefined) return c.json(await quizzes.mine());
  if (ids !== undefined) return c.json(await quizzes.some(ids.split(",")));
  return c.json(await (search !== undefined ? quizzes.search(search, theme) : quizzes.list({ theme, about, from: Number(from ?? 0), count: count ? Number(count) : undefined })));
});
/** What puts the public quizzes in order. Everyone who opens the site needs it, so all who come within a minute share one reading. */
const SHELF_MS = 60_000;
const shelves = new WeakMap<Env, { read: Promise<OnShelf[]>; until: number }>(); // each domain has its own
const shelfOf = (c: Context<App>): Promise<OnShelf[]> => {
  let shelf = shelves.get(c.env);
  if (!shelf || shelf.until < Date.now()) {
    const next = { read: new Quizzes(c.env.DB, null).shelf(), until: Date.now() + SHELF_MS };
    next.read.catch(() => void (shelves.get(c.env) === next && shelves.delete(c.env))); // the next one to ask tries again
    shelves.set(c.env, (shelf = next));
  }
  return shelf.read;
};
/** The shelf of this copy of the site is read again, and that of all copies. */
export const shelfChanged = (env: Env) => void shelves.delete(env);
const readAgain = (env: Env) => env.COPIES.askAll("shelf changed", env.SITE);
/** What everyone asks for in the same words, written once for each reading of the shelf. */
const subjects = new WeakMap<OnShelf[], Promise<string>>();
const ready = (c: Context<App>, json: string) => c.body(json, 200, { "content-type": "application/json", "cache-control": "no-store" });
app.get("/api/subjects", async (c) => {
  const shelf = await shelfOf(c);
  if (!subjects.has(shelf)) subjects.set(shelf, new Quizzes(c.env.DB, null).subjects(shelf).then((all) => JSON.stringify(all)));
  return ready(c, await subjects.get(shelf)!);
});
app.get("/api/order", async (c) => {
  const { sort, search, theme, about, count } = ASKS.ORDER.parse(c.req.query());
  if (search !== undefined) await mayLook(c);
  const [viewer, shelf] = await Promise.all([meOf(c), shelfOf(c)]);
  // Not for whoever is signed in: the list says which quizzes are theirs.
  if (!viewer && sort === "mixed" && count === FRONT && search === undefined && !theme && !about) return ready(c, await front(c.env.DB, shelf));
  return c.json(await new Quizzes(c.env.DB, viewer).order(shelf, { sort, search, theme, about, count }), 200, { "cache-control": "no-store" });
});
app.post("/api/quizzes", async (c) => c.json(await (await quizzesFor(c)).create(await body(c)), 201));
// Before a file is imported: the same check as saving it, with nothing saved.
app.post("/api/quizzes/check", async (c) => {
  const quiz = await (await quizzesFor(c)).check(await body(c));
  return c.json({ quiz, problems: quizProblems(quiz) });
});
// Pictures and videos: a file comes in pieces, each a request of its own.
app.post("/api/media", async (c) => {
  const viewer = need(await meOf(c)), { size } = z.object({ size: z.number() }).parse(await body(c));
  if (!(await c.env.UPLOADS.limit({ key: viewer.id })).success || !(await inWidePace(c, c.env.UPLOADS_WIDE))) throw new Refused("slow");
  clock(c);
  return c.json({ id: await c.env.MEDIA.begin(viewer, size) }, 201);
});
app.get("/api/media", async (c) => c.json(await c.env.MEDIA.stand(await meOf(c), (c.req.query("ids") ?? "").split(",").filter((id) => MEDIA_ID.test(id)).slice(0, LIMITS.slides)), 200, { "cache-control": "no-store" }));
app.put("/api/media/:id", async (c) => c.json(await c.env.MEDIA.piece(await meOf(c), c.req.param("id"), Number(c.req.query("at") ?? NaN), await c.req.arrayBuffer())));
app.delete("/api/media/:id", async (c) => (await c.env.MEDIA.cancel(await meOf(c), c.req.param("id")), c.body(null, 204)));
/** The way to a file: a link to where it is kept, which ends. Its id cannot be guessed, and only those who were shown the file know it. Nothing on the way may keep the link. */
app.on(["GET", "HEAD"], "/media/:id{[0-9a-f]{32}}/:name", async (c) => {
  if (!(await inPace(c, c.env.REQUESTS))) return c.json({ error: "slow" }, 429);
  const url = await c.env.MEDIA.link(c.req.param("id"), c.req.param("name"));
  if (url && process.env.MEDIA_THROUGH) return fetch(url, { headers: c.req.header("range") ? { range: c.req.header("range")! } : {} }); // where browsers cannot reach the bucket: a preview
  return url ? c.body(null, 302, { location: url, "cache-control": "private, max-age=1800", "referrer-policy": "no-referrer", "x-robots-tag": "noindex" }) : c.notFound();
});

/** Marks a browser without an account, so that its wishes are counted apart from others' on the same network. Gone in a day, as the count is. */
const GUEST = "wishes";
/**
 * Questions of ours for a quiz that somebody describes in their own words. Nothing is saved: the page shows them first.
 * To a page that asks for events, each step is told as it begins, and then the questions; to anyone else, the questions alone.
 */
app.post("/api/wish", async (c) => {
  const who = await meOf(c);
  if (!hasAI(c.env)) throw new Refused("ai");
  const { wish, not } = z.object({ wish: z.string().trim().min(3).max(WISH), not: z.array(z.string().max(64)).max(300).default([]) }).parse(await body(c));
  clock(c);
  const known = who ? "" : getCookie(c, GUEST, "host"), browser = known || newSecret();
  if (!who && !known) setCookie(c, GUEST, browser, { prefix: "host", httpOnly: true, secure: true, sameSite: "Strict", maxAge: 24 * 3600 });
  // Right answers are for whoever has an account, as everywhere: without one, people see what the questions are, and nothing more, as a tag may be the answer.
  const shown = (chosen: Chosen) => (who ? chosen : { ...chosen, questions: chosen.questions.map(withoutAnswer) });
  const choose = (tell?: (step: Step) => void) => {
    const choosing = grant(c.env, who ? { person: who.id } : { browser }, c.req.header("cf-connecting-ip") ?? "local", wish, not, tell);
    c.executionCtx.waitUntil(choosing.catch(() => null).then(() => tellNearlyAll(c.env, Date.now())).catch(console.error)); // nobody waits for it
    return choosing.then(shown);
  };
  if (!c.req.header("accept")?.includes("text/event-stream")) return c.json(await choose());
  return c.body(await events(choose), 200, AS_EVENTS);
});
/** The questions with some words, to choose from one by one. */
app.post("/api/questions", async (c) => {
  await mayLook(c);
  const { words, from, count } = z.object({ words: z.string().trim().min(1).max(100), from: z.number().int().min(0).max(20_000).default(0), count: z.number().int().min(1).max(50).default(10) }).parse(await body(c));
  return c.json(await (await quizzesFor(c)).toPick(words, from, count), 200, { "cache-control": "no-store" });
});
/** What somebody writes of a question while they put a quiz together. All else about it, such as where it is from, is not theirs to say here. */
const { text, options, typed, reference, explanation } = question.shape;
const written = z.strictObject({ text, options, typed, reference, explanation });
/**
 * A quiz put together on the page, kept as the person's own, and waiting for the owner's yes to be for everyone: our questions by their ids, each word for word as it is here,
 * and those the person wrote, whole. Nobody without an account keeps any.
 */
app.post("/api/made", async (c) => {
  const quizzes = await quizzesFor(c);
  const { title, questions } = z.object({ title: quizSchema.shape.title, questions: z.array(z.union([z.string().max(64), written])).min(1).max(LIMITS.slides) }).parse(await body(c));
  const quiz = { title, theme: MADE, slides: questions.map((q) => (typeof q === "string" ? { type: "public", id: q } : { type: "question", ...q })) }, whole = await quizzes.whole(quiz);
  if (whole.slides.some((s) => slideProblems(s).length)) throw new Refused("problems");
  const made = await quizzes.create(whole, { waits: true });
  clock(c);
  await keepHome(c.env, homeOf(c));
  return c.json(made);
});
/** What anybody may read of a public quiz, for its own page: src/worker/listed.ts. Of one that is only open by its link, what it is called. */
app.get("/api/quizzes/:id/page", async (c) => {
  const id = c.req.param("id"), quiz = await factsOf(c.env.DB, id);
  if (!quiz) {
    const linked = await new Quizzes(c.env.DB, null).linked(id);
    if (!linked) throw new Refused("missing");
    return c.json(byLink(linked));
  }
  const { updatedAt: _, ...facts } = quiz;
  return c.json(facts);
});
/** The names of the public quizzes: how many each theme has and what they are about, or one theme's by what they are about. */
app.get("/api/listed", async (c) => c.json(await subjectsOf(c.env.DB)));
app.get("/api/listed/:theme", async (c) => {
  await mayLook(c);
  const some = await groups(c.env.DB, c.req.param("theme"));
  if (!some) throw new Refused("missing");
  return c.json(some);
});
app.get("/api/quizzes/:id", async (c) => c.json(await (await quizzesFor(c)).get(c.req.param("id"))));
app.put("/api/quizzes/:id", async (c) => {
  const { version, quiz } = ASKS.CHANGE.parse(await body(c));
  return c.json(await (await quizzesFor(c)).update(c.req.param("id"), version, quiz));
});
app.put("/api/quizzes/:id/public", async (c) => {
  const quiz = await (await quizzesFor(c)).publish(c.req.param("id"), (await body(c)) === true);
  await readAgain(c.env);
  return c.json(quiz);
});
/** Their yes or no to sharing it with everyone. A yes waits for the site's owner. */
app.put("/api/quizzes/:id/share", async (c) => {
  const quizzes = await quizzesFor(c), on = z.boolean().parse(await body(c));
  const quiz = await quizzes.share(c.req.param("id"), on);
  if (on) {
    clock(c);
    await keepHome(c.env, homeOf(c));
  }
  if (quiz.public) await readAgain(c.env); // one that left the list is in nobody's answers any more, whatever the order still says for a minute
  return c.json(quiz);
});
/** Its maker shares its link: whoever has it can play. It says nothing of the public list. */
app.post("/api/quizzes/:id/link", async (c) => c.json(await (await quizzesFor(c)).link(c.req.param("id"))));
app.delete("/api/quizzes/:id", async (c) => {
  if (await (await quizzesFor(c)).remove(c.req.param("id"))) await readAgain(c.env);
  return c.body(null, 204);
});

/** The country that Cloudflare says a request comes from, so that a battle begins on a map they know. It is told to them alone and kept nowhere; null where it isn't said. */
app.get("/api/where", (c) => {
  const said = c.req.header("cf-ipcountry") ?? "";
  return c.json({ country: /^[A-Z]{2}$/.test(said) && said !== "XX" ? said : null }, 200, { "cache-control": "no-store" });
});

/** `byLink`: also one that whoever has its link may play. */
const toPlay = async (c: Context<App>, viewer: Viewer | null, id: string, { taste, byLink }: { taste?: Taste; byLink: boolean }): Promise<Played> => {
  const { DB, MEDIA } = c.env, own = await drawn(DB, id, taste);
  if (own) return { ...own, files: (await MEDIA.toPlay(own.slides)).files, warmUp: await warmUpToPlay(DB, own.slides) };
  const { quiz, mine } = await new Quizzes(DB, viewer).toPlay(id, { byLink });
  if (quizProblems(quiz).length) throw new Refused("problems");
  const general = isGeneral(id) ? await drawFor(DB, { count: quiz.slides.length, about: null }, taste) : null, some = general?.slides ?? playable(quiz), { files, waits, bad } = await MEDIA.toPlay(some);
  // Whoever made it can wait a minute, or put another one: they are told before the room sees that it is not there. Anybody else plays without it.
  if (mine && bad) throw new Refused("problems");
  if (mine && waits) throw new Refused("preparing");
  const slides = some.filter((s) => s.type !== "video" || files[s.media!.id]?.kind === "video"); // a page with nothing to show is none
  const ours = slides.flatMap((s) => (s.type === "question" && s.id && isOurs(s.id) ? [s.id] : []));
  return { quizId: id, title: quiz.title, slides, ease: general?.ease ?? (await easeFor(DB, ours)), files, auto: quiz.autoAdvance, icons: quiz.icons, leaderboardEvery: quiz.leaderboardEvery, warmUp: await warmUpToPlay(DB, slides, quiz.warmUp) };
};
/** The same for a country's map, where there is one: questions drawn at random are then as many as it asks for, and a quiz with too few is refused. */
async function toBattle(c: Context<App>, viewer: Viewer | null, id: string, battle: Country | undefined, how: { taste?: Taste; byLink: boolean }): Promise<Played> {
  const random = battle && drawOf(id), quiz = await toPlay(c, viewer, random ? drawName({ ...random, count: asksFor(NEAR[battle].length) }) : id, how);
  if (battle && quiz.slides.filter((s) => s.type === "question").length < LEAST_QUESTIONS) throw new Refused("invalid", "too few questions for a map");
  return quiz;
}
/** Who opens a game, or gives it another quiz: only so often from one place, and for one account, as the largest quizzes are people's own. */
async function opener(c: Context<App>) {
  if (!(await inPace(c, c.env.GAMES)) || !(await inWidePace(c, c.env.GAMES_WIDE))) throw new Refused("slow");
  const by = await signedIn(c.env, c.req.raw, originOf(c));
  if (by && !(await c.env.GAMES.limit({ key: `of ${by.who.id}` })).success) throw new Refused("slow");
  return by;
}
app.post("/api/games", async (c) => {
  const came = await opener(c), viewer = came?.who ?? null;
  const { quizId, friends, alone, apart, battle, taste } = ASKS.GAME.parse(await body(c));
  const quiz = await toBattle(c, viewer, quizId, battle, { taste, byLink: true });
  // Questions kept off the screens are for somebody to read aloud: the pages let whoever opens such a game start as its host, who may still play too.
  const hosts = !alone && (friends === "unless-aloud" ? quiz.slides.some((s) => s.type === "question" && !s.showText) : !friends);
  const token = newSecret();
  const by = alone ? undefined : viewer; // alone there is one place, and nobody to run it for
  const code = await newRoom(c.env, quiz, secretHash(token), originOf(c), alone ? "alone" : hosts ? "hall" : "friends", apart, by?.id, by ? came?.from : undefined, battle);
  if (by) await keepHosting(c.env, code, by).catch(console.error); // the game goes on, on this device at least
  return c.json({ code, token, hosts }, 201);
});
/** The games this account runs, for its other devices. */
app.get("/api/games", async (c) => c.json(await hostedBy(c.env, need(await viewerOf(c.env, c.req.raw, originOf(c))))));
app.post(`${CODE}/host`, async (c) => {
  if (!(await inPace(c, c.env.PLAYERS))) throw new Refused("slow");
  const lent = await lendKey(c.env, c.req.param("code"), need(await signedIn(c.env, c.req.raw, originOf(c))));
  return lent ? c.json(lent) : c.json({ error: "missing" }, 404);
});
app.get(CODE, async (c) => {
  const game = await roomOf(c.env, c.req.param("code")).peek();
  if (!game) return c.json({ error: "missing" }, 404);
  const { way, ...rest } = game;
  // An online game is played at the new address alone, where its player finds their result again: a page still open at the old one goes there.
  return c.json({ ...rest, ...(way === "online" && isOldAddress(c) && { at: c.env.MOVED_TO }), ...(way === "alone" && { alone: true }) });
});
app.put(`${CODE}/quiz`, async (c) => {
  const viewer = (await opener(c))?.who ?? null;
  const { quizId, token, taste } = ASKS.OTHER_QUIZ.parse(await body(c));
  const room = roomOf(c.env, c.req.param("code")), had = isRandom(quizId) ? await room.asked(token) : null; // people who stay together for several games are asked others each time
  const quiz = await toPlay(c, viewer, quizId, { taste: had ? { level: NEW.level, missed: [], ...taste, seen: [...(taste?.seen ?? []), ...had] } : taste, byLink: true });
  const refused = await room.change(token, quiz);
  return refused ? c.json({ error: refused }, { missing: 404, host: 403, playing: 409 }[refused] as 404) : c.body(null, 204);
});
app.get(`${CODE}/ws`, (c) => roomOf(c.env, c.req.param("code")).fetch(c.req.raw));

// A player reports a question as wrong. What shows that they played is their place in the room, as for its socket.
const seat = z.object({ id: z.string().max(100), token: z.string().max(100) });
app.post(`${CODE}/shown`, async (c) => {
  const { id, token } = seat.parse(await body(c));
  const shown = await roomOf(c.env, c.req.param("code")).shown(id, token);
  return shown ? c.json(shown) : c.json({ error: "missing" }, 404);
});
app.post(`${CODE}/reports`, async (c) => {
  const network = networkOf(c);
  if (!(await c.env.REPORTS.limit({ key: network })).success) return c.json({ error: "slow" }, 429);
  const { id, token, question, answer } = seat.extend({ question: z.string().max(64), answer: z.string().max(LIMITS.report * 2) }).parse(await body(c));
  const words = inOneLine(answer, LIMITS.report);
  if (!words) throw new Refused("invalid", "answer: empty");
  const refused = await roomOf(c.env, c.req.param("code")).report(id, token, question, words, network);
  return refused ? c.json({ error: refused }, { missing: 404, sent: 409, enough: 429 }[refused] as 404) : c.body(null, 204);
});
/** At the end of a game its player says how it seemed to them, and what would make it better. Who they are is not kept. */
app.post(`${CODE}/opinion`, async (c) => {
  if (!(await inPace(c, c.env.OPINIONS))) throw new Refused("slow");
  const { id, token, ...said } = seat.extend({ liked: z.string().max(LIMITS.opinion * 2).optional(), better: z.string().max(LIMITS.opinion * 2).optional() }).parse(await body(c));
  const from = await roomOf(c.env, c.req.param("code")).opinionOf(id, token);
  if (!from) throw new Refused("missing");
  if (!(await keepOpinion(c.env.DB, from, said))) throw new Refused("invalid", "nothing said");
  return c.body(null, 204);
});

// What was reported, for whoever looks after the quiz.
app.get("/api/reports", async (c) => c.json(await (await reportsFor(c)).list()));
app.post("/api/reports/dismiss", async (c) => {
  await (await reportsFor(c)).dismiss(z.array(z.number().int()).max(1000).parse(await body(c)));
  return c.body(null, 204);
});
app.post("/api/reports/correct", async (c) => {
  const { quizId, was, now } = ASKS.CORRECTION.parse(await body(c));
  return c.json(await (await reportsFor(c)).correct(quizId, was, now));
});
// Playing with whoever is online: the public quizzes alone, whoever asks.
const publicQuiz = (c: Context<App>, id: string) => toPlay(c, null, id, { byLink: false });
app.get("/api/online", async (c) => c.json(await meeting(c.env).list()));
/** How many people are here now, in games and waiting for one: the same few seconds for everybody who asks. */
app.get("/api/now", async (c) => c.json(await crowdOf(c.env), 200, { "cache-control": "no-store" }));
/** A rematch of an online game that is over, for somebody who was in it: where to wait for the others. */
app.post("/api/online/again", async (c) => {
  if (!(await inPace(c, c.env.PLAYERS))) return c.json({ error: "slow" }, 429);
  const { code, id, token } = z.object({ code: z.string().regex(/^\d{6}$/), id: z.string().max(100), token: z.string().max(100) }).parse(await body(c));
  const last = await roomOf(c.env, code).wantsAgain(id, token), there = meeting(c.env);
  if (!last) throw new Refused("missing");
  const { quizId, seen, battle } = last;
  // The quiz as it is now, and only while it is public, as for whoever comes to play it for the first time; other questions where they are drawn.
  const open = async () => ({ quiz: { ...(await toBattle(c, null, quizId, battle, { taste: { level: NEW.level, seen, missed: [] }, byLink: false })), quizId }, at: homeOf(c), battle });
  return c.json({ code: (await there.again(code)) ?? (await there.again(code, await open())) });
});
app.post("/api/online", async (c) => {
  if (!(await inPace(c, c.env.PLAYERS))) return c.json({ error: "slow" }, 429);
  const { quizId, battle, taste } = ASKS.ONLINE.parse(await body(c)), quiz = await toBattle(c, null, quizId, battle, { taste, byLink: false });
  clock(c); // what its guests win is forgotten one day
  return c.json({ code: await meeting(c.env).enter(quiz.quizId!, quiz, homeOf(c), battle) });
});

app.get("/api/quizzes/:id/top", async (c) => {
  const id = c.req.param("id");
  if (isRandom(id)) throw new Refused("missing"); // each game has other questions: there is nothing to compare
  const { title } = await publicQuiz(c, id);
  return c.json({ title, top: await new Results(c.env.DB).top(id, Date.now()) });
});
/** What an account's own page shows a game's room, for its result to be the account's. The name stood beside the words that it is shown on the leaderboard. */
app.post("/api/results/key", async (c) => {
  if (isOldAddress(c)) throw new Refused("missing"); // an online game is played at the new one
  if (!(await inPace(c, c.env.PLAYERS))) return c.json({ error: "slow" }, 429);
  const who = need(await meOf(c)), { quizId, name: typed } = ASKS.PLAYS_AS.parse(await body(c)), name = nameOf(typed);
  if (!name) throw new Refused("invalid", "no name");
  if (who.onTop === false) throw new Refused("changed"); // taken off meanwhile, as in another window
  await showAs(c.env.DB, who, name);
  clock(c);
  return c.json({ key: accountKey(c.env.BETTER_AUTH_SECRET, who.id, quizId) });
});
/** Until 2027-02-01: a cookie said whose a result was, a random secret of a browser that said yes. None is given any more, and those results are gone 30 days after their game. */
const OWN = "results";
const oldKey = (secret: string, quizId: string) => secretHash(secretHash(`${secret} ${quizId}`));
/** The person's own results, on all quizzes or on one. */
const ownResults = async (c: Context<App>, who: Viewer | null, quizId = c.req.query("quiz")): Promise<Whose> => {
  const secret = getCookie(c, OWN, "host"), quizzes = !secret ? [] : quizId ? [quizId] : await new Results(c.env.DB).quizzes();
  return { userId: who?.id, quizId, old: quizzes.map((id) => [id, oldKey(secret!, id)]) };
};
app.get("/api/results", async (c) => {
  if (!(await inPace(c, c.env.PLAYERS))) throw new Refused("slow");
  return c.json(await new Results(c.env.DB).mine(await ownResults(c, await meOf(c)), Date.now()), 200, { "cache-control": "no-store" });
});
/** An account's go only for the page that was drawn for it (`of`), while it is signed in: else somebody would remove another one's, or be told that theirs are gone. Without `of`, those that the old cookie says. */
app.delete("/api/results", async (c) => {
  if (!(await inPace(c, c.env.PLAYERS))) throw new Refused("slow");
  await new Results(c.env.DB).remove(await ownResults(c, c.req.query("of") === undefined ? null : whoseThis(c, need(await meOf(c)))));
  return c.body(null, 204);
});

/** What they got right and wrong on this device, put together with what their account has: both then have all of it. */
app.post("/api/me/memory", async (c) => {
  if (!(await inPace(c, c.env.PLAYERS))) throw new Refused("slow");
  const who = whoseThis(c, need(await meOf(c)));
  return c.json(await remember(c.env.DB, who.id, ASKS.MEMORY.parse(await body(c))), 200, { "cache-control": "no-store" });
});

// A finished game, played alone or online. The page only says which one it is and shows that it was theirs: what they answered and what it brought is in the game's room.
app.post(`${CODE}/keep`, async (c) => {
  if (!(await inPace(c, c.env.PLAYERS))) throw new Refused("slow");
  const who = need(await meOf(c)), { id, token } = seat.parse(await body(c));
  const game = await roomOf(c.env, c.req.param("code")).finished(id, token, who.id);
  if (!game || !(await keepGame(c.env.DB, who.id, game))) throw new Refused("missing");
  return c.body(null, 204);
});
/** `name`: typed now, beside the words that it is shown on the leaderboard. Without it, the last one that was. */
app.post(`${CODE}/top`, async (c) => {
  if (!(await inPace(c, c.env.PLAYERS))) throw new Refused("slow");
  const who = need(await meOf(c)), { id, token, name: typed } = seat.extend({ name: z.string().optional() }).parse(await body(c)), name = typed === undefined ? who.topName : nameOf(typed);
  if (!name) throw new Refused("invalid", "no name");
  if (who.onTop === false) throw new Refused("changed");
  await showAs(c.env.DB, who, name);
  clock(c);
  if (!(await roomOf(c.env, c.req.param("code")).rank(id, token, who.id, name))) throw new Refused("missing");
  return c.body(null, 204);
});
/** Where they stand among all who play online, with those just above and the one just below. `from`: their rating before the last game, to tell who was passed since. On one quiz their own result says it: /api/results?quiz=. */
app.get("/api/me/rank", async (c) => {
  const { from } = z.object({ from: z.coerce.number().int().min(0).max(100_000).optional() }).parse(c.req.query());
  return c.json(await ladderOf(c.env.DB, need(await meOf(c)).id, from), 200, { "cache-control": "no-store" });
});
/** What an account's own page shows an online game's room, for the game to move its rating. Nobody else there learns of it. */
app.post("/api/me/rated", async (c) => {
  if (!(await inPace(c, c.env.PLAYERS))) return c.json({ error: "slow" }, 429);
  const who = need(await meOf(c)), { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(await body(c));
  return c.json({ key: accountKey(c.env.BETTER_AUTH_SECRET, who.id, ratingFor(code)) }, 200, { "cache-control": "no-store" });
});
const guest = z.string().refine(isGuestKey).transform(secretHash);
/** The best of all at playing online, by the names that they have on the leaderboards, and whoever asks among them: the account that is signed in, or what goes with the key of a browser without one. */
app.post("/api/ranking", async (c) => {
  if (!(await inPace(c, c.env.PLAYERS))) throw new Refused("slow");
  const asked = z.object({ guest: guest.optional() }).parse(await body(c));
  return c.json(await ranking(c.env.DB, { userId: (await meOf(c))?.id, guest: asked.guest }), 200, { "cache-control": "no-store" });
});
/** What this browser won and lost online before there was an account. */
app.post("/api/me/rank", async (c) => {
  if (!(await inPace(c, c.env.PLAYERS))) throw new Refused("slow");
  const who = whoseThis(c, need(await meOf(c))), asked = z.object({ guest }).parse(await body(c));
  clock(c);
  await claimGuest(c.env.DB, who.id, asked.guest);
  return c.body(null, 204);
});
/** What an account played alone, for its own person. */
app.get("/api/me/alone", async (c) => c.json(await keptGames(c.env.DB, need(await meOf(c)).id), 200, { "cache-control": "no-store" }));
app.delete("/api/me/alone", async (c) => (await forgetGames(c.env.DB, whoseThis(c, need(await meOf(c))).id, c.req.query("game")), c.body(null, 204)));

// Web MCP: the page offers these same tools to the browser's assistant.
app.get("/api/tools", (c) =>
  c.json(TOOLS.map(({ name, title, description, input, readOnly, destructive }) => ({ name, title, description, readOnly, destructive, inputSchema: z.toJSONSchema(input, { io: "input" }) }))),
);
app.post("/api/tools/:name", async (c) => {
  await mayLook(c);
  const tool = TOOLS.find((t) => t.name === c.req.param("name"));
  if (!tool) return c.json({ error: "missing" }, 404);
  const input = tool.input.safeParse(await body(c));
  if (!input.success) throw new Refused("invalid", z.prettifyError(input.error));
  // With words that an assistant can act on.
  const answer = await tool.run(await quizzesFor(c), input.data, homeOf(c)).catch((error) => { throw error instanceof Refused ? new Refused(error.fault, whyNot(error), error.at) : error; });
  madeByAssistant(c, tool.name);
  return c.json(answer);
});

app.all("/mcp", (c) => {
  const origin = originOf(c);
  const { env } = c;
  const door: (request: Request) => Promise<Response> = requireMcpAuth(
    authFor(env, origin),
    async (request, claims) => {
      if (!(await stillAllowed(env.DB, claims))) return door(new Request(request.url)); // as with no key at all: the assistant then asks to be let in again
      // Everyone's assistant comes from a few addresses, so here it is the person who may ask only so often.
      if (!(await env.SEARCHES.limit({ key: `of ${claims.sub}` })).success) return Response.json({ error: "slow" }, { status: 429, headers: { "retry-after": "60" } });
      const quizzes = new Quizzes(env.DB, claims.sub ? await viewerById(env, claims.sub) : null, env.MEDIA);
      return createMcpHandler(() => mcpServer(quizzes, homeOf(c), (tool) => madeByAssistant(c, tool))).fetch(request);
    },
    { resource: `${origin}/mcp` },
  );
  return door(c.req.raw);
});

function mcpServer(quizzes: Quizzes, home: string, onDone: (tool: string) => void) {
  const server = new McpServer(
    { name: "bible-quiz", title: "Bible Quiz", version, websiteUrl: `${home}/assistants`, icons: [{ src: `${home}/icon-512.png`, mimeType: "image/png", sizes: ["512x512"] }] },
    { instructions: GUIDE },
  );
  for (const tool of TOOLS)
    server.registerTool(
      tool.name,
      // Nothing here reaches past this site, so never "open world".
      { title: tool.title, description: tool.description, inputSchema: tool.input, annotations: { readOnlyHint: Boolean(tool.readOnly), destructiveHint: Boolean(tool.destructive), openWorldHint: false } },
      async (input) => {
        try {
          const answer = await tool.run(quizzes, input, home);
          onDone(tool.name);
          return { content: [{ type: "text", text: JSON.stringify(answer) }] };
        } catch (error) {
          return { isError: true, content: [{ type: "text", text: whyNot(error) }] };
        }
      },
    );
  return server;
}

async function body(c: Context<App>): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new Refused("invalid", "not JSON");
  }
}

// The owners of this domain alone. To everyone else these addresses answer as any other that is not there.
const missing = (c: Context<App>) => c.json({ error: "missing" }, 404);
/** The main site's own name among the domains. */
const mainOf = (env: Env) => new URL(env.MOVED_TO).host;
app.use("/api/admin/*", async (c, next) => {
  const viewer = await meOf(c), site = c.req.query("site");
  if (!viewer?.owner) return missing(c);
  // Another domain is looked after from here by one person only, and nobody else learns that there are others.
  const at = site === undefined || !viewer.all ? c.env : site === mainOf(c.env) ? c.env : c.env.OTHERS.get(site);
  if (!at || (site !== undefined && !viewer.all)) return missing(c);
  c.set("at", at);
  c.set("all", Boolean(viewer.all));
  await next();
  c.header("cache-control", "no-store");
});
/** Of the domain that is looked at. */
const admin = (c: Context<App>) => new Admin(c.get("at").DB, c.get("at").MEDIA);
app.use("/api/admin/sites", async (c, next) => (c.get("all") ? next() : missing(c)));
app.use("/api/admin/owners", async (c, next) => (c.get("all") ? next() : missing(c)));
app.get("/api/admin/sites", async (c) => c.json(await Promise.all(([[mainOf(c.env), c.env], ...c.env.OTHERS] as [string, Env][]).map(async ([site, env]): Promise<AdminSite> => {
  const its = new Admin(env.DB, env.MEDIA);
  const [owners, totals] = await Promise.all([its.owners(), its.totals()]);
  return { site, main: env === c.env, sender: hasMail(env) ? env.MAIL_FROM : "", owners, totals };
}))));
const someone = z.object({ email: z.email().max(254).toLowerCase(), lang: z.enum(["ro", "en"]).default("ro") });
/** `told`: whether an email went to them. Null: they need none, as they can look after it already. Asked again for the same one, it goes out again. */
app.post("/api/admin/owners", async (c) => {
  const { email, lang } = someone.parse(await body(c)), env = c.get("at");
  await admin(c).addOwner(email);
  const owners = await admin(c).owners(), proven = owners.find((o) => o.email === email)?.state === "proven";
  return c.json({ owners, told: proven ? null : await invite(env, email, lang, hasGoogle(env)) });
});
app.delete("/api/admin/owners", async (c) => (await admin(c).removeOwner(someone.parse(await body(c)).email), c.json({ owners: await admin(c).owners(), told: null })));
const from = z.coerce.number().int().min(0).max(1_000_000).default(0), search = z.string().max(200).optional();
app.get("/api/admin/now", async (c) => c.json({ ...(await playingNow(c.get("at"))), totals: await admin(c).totals() }));
app.get("/api/admin/days", async (c) => c.json(await admin(c).days()));
app.get("/api/admin/games", async (c) => c.json(await admin(c).games(z.object({ from }).parse(c.req.query()))));
app.get("/api/admin/opinions", async (c) => c.json(await opinions(c.get("at").DB, z.object({ from }).parse(c.req.query()).from)));
app.get("/api/admin/people", async (c) => {
  const { now, ...asked } = z.object({ from, search, sort: z.enum(PEOPLE_SORTS).optional(), now: z.string().optional() }).parse(c.req.query());
  return c.json(await admin(c).people({ ...asked, signedIn: now !== undefined }));
});
app.put("/api/admin/people/searches", async (c) => {
  const { email, searches } = z.object({ email: z.string().max(254), searches: z.number().int().min(1).max(WISHES.most) }).parse(await body(c));
  return c.json(await admin(c).setSearches(email, searches));
});
app.get("/api/admin/quizzes", async (c) => c.json(await admin(c).quizzes(z.object({ from, search, show: z.enum(SHOW).optional(), sort: z.enum(QUIZ_SORTS).optional(), lang: z.enum(["ro", "en"]).optional() }).parse(c.req.query()))));
app.get("/api/admin/quizzes/:id", async (c) => c.json(await admin(c).quiz(c.req.param("id"))));
app.put("/api/admin/quizzes/:id", async (c) => {
  if (c.get("at") !== c.env) return missing(c); // another domain's is changed there, by who looks after it there
  const { version, quiz } = ASKS.CHANGE.parse(await body(c));
  return c.json(await (await quizzesFor(c)).correct(c.req.param("id"), version, quiz));
});
app.post("/api/admin/quizzes/:id/approve", async (c) => {
  const { version } = z.object({ version: z.number().int() }).parse(await body(c));
  const quiz = await admin(c).approve(c.req.param("id"), version);
  await readAgain(c.get("at"));
  return c.json(quiz);
});
app.post("/api/admin/quizzes/:id/refuse", async (c) => {
  const { version, why } = z.object({ version: z.number().int(), why: z.string().max(LIMITS.why).trim().default("") }).parse(await body(c));
  const quiz = await admin(c).refuse(c.req.param("id"), version, why);
  await readAgain(c.get("at"));
  return c.json(quiz);
});
app.put("/api/admin/quizzes/:id/hidden", async (c) => {
  const { hidden, version } = z.object({ hidden: z.boolean(), version: z.number().int() }).parse(await body(c)), id = c.req.param("id");
  const quiz = await (hidden ? admin(c).hide(id) : admin(c).show(id, version));
  await readAgain(c.get("at"));
  return c.json(quiz);
});
app.get("/api/admin/warm-up", async (c) => c.json(await warmUpOf(c.get("at").DB)));
app.put("/api/admin/warm-up", async (c) => c.json(await setWarmUp(c.get("at").DB, warmUpSchema.parse(await body(c)))));
const doubtsFor = async (c: Context<App>) => new DoubtsDesk(c.get("at").DB, await viewerOf(c.env, c.req.raw, originOf(c)));
const questionId = z.string().max(64);
app.get("/api/admin/doubts", async (c) => c.json(await (await doubtsFor(c)).list()));
app.post("/api/admin/doubts/decide", async (c) => {
  const { id, decision, was, own } = z.object({ id: questionId, decision: z.enum(DECISIONS), was: question, own: z.unknown().optional() }).parse(await body(c));
  const done = await (await doubtsFor(c)).decide(id, decision, was, own);
  await readAgain(c.get("at"));
  return c.json(done);
});
app.post("/api/admin/doubts/undo", async (c) => {
  await (await doubtsFor(c)).undo(z.object({ id: questionId }).parse(await body(c)).id);
  await readAgain(c.get("at"));
  return c.json(null);
});
const notes = (c: Context<App>) => new OwnerNotes(c.get("at").DB);
/** How each of the site's own questions is answered, and how hard that makes it. */
app.get("/api/admin/questions", async (c) => c.json(await questionFacts(c.get("at").DB, z.object({ from, order: z.enum(ORDERS).optional(), search: z.string().max(100).optional(), part: z.enum(EVERY as [Part, ...Part[]]).optional() }).parse(c.req.query()))));
app.get("/api/admin/notes", async (c) => c.json(await notes(c).all()));
app.get("/api/admin/notes/list", async (c) => c.json(await notes(c).list(z.object({ from }).parse(c.req.query()))));
const words = z.string().max(LIMITS.note).transform((said) => said.replaceAll("\0", "").trim());
app.put("/api/admin/notes", async (c) => c.json(await notes(c).write(z.object({ id: questionId.min(1), quiz: z.string().max(64).optional(), said: words, was: words }).parse(await body(c)))));

app.all("/api/*", missing);
app.on("GET", ["/top/:id", "/en/top/:id"], (c, next) => {
  const now = Object.hasOwn(GONE, c.req.param("id")) && GONE[c.req.param("id")];
  return now ? Promise.resolve(c.redirect(addressIn(isEnglish(c.req.path) ? "en" : "ro", `/top/${now}`))) : next();
});
/** For a search and for an assistant. Nothing on the way keeps one: it is asked for again each time, and answered with nothing while it is the same. */
const readable = (c: Context<App>, text: string, type: string, more: Record<string, string> = {}) => {
  const etag = `"${Bun.hash(text).toString(36)}"`, headers = { "cache-control": "no-cache", etag, ...more };
  if (c.req.header("if-none-match")?.split(/\s*,\s*/).some((tag) => tag.replace(/^W\//, "") === etag)) return c.body(null, 304, headers);
  return c.body(text, 200, { "content-type": `${type}; charset=utf-8`, ...headers });
};
const placeOf = (c: Context<App>) => ({ env: c.env, home: homeOf(c) });
app.get("/robots.txt", (c) => readable(c, robotsTxt(homeOf(c), Boolean(c.env.TRIAL_OF)), "text/plain"));
app.get("/llms.txt", async (c) => (await mayLook(c), readable(c, await llmsTxt(placeOf(c)), "text/plain")));
app.get("/sitemap.xml", async (c) => (await mayLook(c), readable(c, await sitemap(placeOf(c)), "application/xml")));
/** What a phone or a computer calls the app once it is installed. In English every domain's is the same file. */
app.get("/site.webmanifest", async (c) => {
  const app = (await (await c.env.ASSETS.fetch(new URL("/site.webmanifest", c.req.url))).json()) as object;
  return readable(c, JSON.stringify({ ...app, name: c.env.APP_NAME, short_name: c.env.APP_NAME }), "application/manifest+json");
});
app.get("/pictures/:name", (c) => {
  const file = pictureFile(c.req.param("name"));
  return file ? c.body(file.stream(), 200, { "content-type": "image/webp", "cache-control": "public, max-age=86400" }) : c.notFound();
});
/** The hymns and the game's music, in the same way: the app has none in itself, and asks for the one that it plays. */
for (const kind of ["hymns", "tunes"]) app.get(`/${kind}/:name`, async (c) => {
  const name = c.req.param("name")!, file = /^[a-z\d-]+\.mp3$/.test(name) ? Bun.file(`${import.meta.dir}/../client/${kind}/${name}`) : null;
  return file && (await file.exists()) ? new Response(file, { headers: { "content-type": "audio/mpeg", "cache-control": "public, max-age=86400" } }) : c.notFound();
});
/** A page as Markdown, at its own address with ".md" after it: /quiz/rc-people-david-1.md, /en/privacy.md, and /index.md for the first one. */
const asMarkdown = async (c: Context<App>, address: string) => {
  await mayLook(c);
  const page = pageOf(address), text = await markdownFor(placeOf(c), page === "/index" ? "/" : page, isEnglish(address) ? "en" : "ro");
  return text && readable(c, text.text, "text/markdown", { link: `<${text.main}>; rel="canonical"`, vary: "accept" });
};
app.get("/:page{.+\\.md}", async (c) => (await asMarkdown(c, new URL(c.req.url).pathname.slice(0, -".md".length))) ?? c.notFound());
const drawnOnce = new Map<string, { tag: string; html: string }>();
// Any other address is a page, which the same script draws. A file that is not there is not a page: a browser would keep it as that file.
app.get("*", async (c) => {
  const file = await c.env.ASSETS.fetch(c.req.raw);
  if (file.status === 404 && c.req.path.includes(".")) return c.notFound();
  const page = file.status === 404 ? await c.env.ASSETS.fetch(new URL("/", c.req.url)) : file;
  if (!page.headers.get("content-type")?.startsWith("text/html")) return page;
  // The address the site had before: its pages lead to the new one, so that a link or a printed code from then still works.
  // An assistant connected there goes on there, since its keys are made for that address; so do the two pages it signs people in on.
  // A game begun there too, to its end: who hosts it and who plays is known only to their browsers, under that address.
  const { pathname, search, searchParams } = new URL(c.req.url);
  const here = pageOf(pathname);
  const asks = /^\/(login|consent)$/.test(here) && searchParams.has("client_id");
  const code = /^\/(?:host\/|screen\/)?(\d{6})$/.exec(here)?.[1];
  if (isOldAddress(c) && !asks && [null, c.env.MOVED_TO].includes(code ? await roomOf(c.env, code).madeAt() : null)) {
    c.header("cache-control", "public, max-age=3600"); // a browser would keep it for good, also after a mistake is put right
    return c.redirect(c.env.MOVED_TO + pathname + search, 301);
  }
  // An address without a language is in Romanian for a search and a chat; whoever opens it reads their own from the start.
  const lang = isEnglish(pathname) ? "en" : "ro", languages = c.req.header("accept-language"), home = homeOf(c);
  const listed = /^\/quiz(zes)?(\/|$)/.test(here);
  // A program that names no language reads the address for what it is; but the pages that are only text have always been in English for one, as the directories of assistants read them.
  const reads = isEnglish(pathname) || (!languages && !isPaper(here)) ? lang : languageOf([(languages ?? "").split(",")[0]!], c.req.header("user-agent") ?? "");
  if ((listed || here === "/" || isPaper(here)) && c.req.header("accept")?.includes("text/markdown")) {
    const text = await asMarkdown(c, pathname);
    if (text) return text;
  }
  if (listed) {
    if (!(await inPace(c, c.env.REQUESTS))) return c.json({ error: "slow" }, 429);
    const tag = page.headers.get("etag");
    let found = true;
    const write = async () => {
      const about = await pageFor(placeOf(c), here, lang, reads);
      found = about !== null && !about.byLink;
      return about && headIn(lang, c.env.APP_NAME, home, here, about).transform(page).text();
    };
    const html = tag && here.startsWith("/quizzes") ? await pageOnce(c.env.DB, `page ${tag} ${home} ${lang} ${reads} ${here}`, write) : await write();
    const answer = html === null ? headIn(lang, c.env.APP_NAME, home, here).transform(page) : new Response(html, page);
    const headers = new Headers(answer.headers);
    headers.delete("etag"); // the file's own: what is in this one changes with the quiz
    headers.set("cache-control", "no-cache");
    headers.set("vary", "accept, accept-language, user-agent");
    if (html === null || !found) headers.set("x-robots-tag", "noindex");
    return new Response(answer.body, { status: html === null ? 404 : 200, headers });
  }
  if (!isPaper(here)) {
    // The page that the script draws is the same for all who open one address, as a room's phones do, so it is written once for each version of it.
    const tag = c.req.method === "GET" && page.status === 200 ? page.headers.get("etag") : null, first = here === "/";
    // Games, accounts and the leaderboards with people's names are nobody's to find in a search.
    const kept = (answer: Response) => (first ? answer.headers.set("vary", "accept, accept-language, user-agent") : answer.headers.set("x-robots-tag", "noindex"), answer);
    const key = `${lang} ${first ? reads : ""} ${home} ${here}`, known = drawnOnce.get(key);
    if (tag && known?.tag === tag) return kept(new Response(known.html, page));
    const whole = headIn(lang, c.env.APP_NAME, home, here, first ? (await pageFor(placeOf(c), here, lang, reads))! : undefined).transform(page);
    if (!tag) return kept(new Response(whole.body, whole));
    const html = await whole.text();
    if (drawnOnce.size >= 200) drawnOnce.clear(); // each room has an address of its own, and anybody can make one up
    drawnOnce.set(key, { tag, html });
    return kept(new Response(html, whole));
  }
  // A page that is only text can be read without running the script: see shared/papers.ts.
  const paper = PAPERS[here];
  const [title, lead] = [paper.title, paper.lead].map((words) => words[reads === "ro" ? 0 : 1]) as [string, string];
  const words = paperWords(paper, reads, { name: c.env.APP_NAME, site: originOf(c), controller: c.env.CONTROLLER, contact: c.env.CONTACT });
  const answer = headIn(reads, c.env.APP_NAME, home, here, {
    title: titled(title, reads, c.env.APP_NAME), lead,
    words: `<main class="leaflet"><h1>${title}</h1><p class="lead">${lead}</p>${here === "/assistants" ? `<div class="card"><p>MCP: <code>${originOf(c)}/mcp</code></p></div>` : ""}${words}</main>`,
  }, lang).transform(page);
  if (!isEnglish(pathname)) answer.headers.append("vary", "accept, accept-language, user-agent");
  return answer;
});
/** What a page asks for by the site's own way is the same as at /api/, under the same rules. */
function byItsName(request: Request): Request {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(OWN_WAY)) return request;
  url.pathname = `/api/${url.pathname.slice(OWN_WAY.length)}`;
  return new Request(url, request);
}
export default { fetch: (request: Request, env: Env, ctx?: ExecutionContext) => app.fetch(byItsName(request), env, ctx) };
/** Every address there is, as "GET /api/me": tests/who.test.ts holds them against docs/who-sees-what.md. The sign-in library's are named one by one. */
export const addresses = () => [...new Set([...app.routes.map((r) => `${r.method} ${r.path}`), ...[...SIGN_IN].map((a) => a.replace(" ", " /api/auth/"))])];
