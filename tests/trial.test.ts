import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freshDatabase } from "../src/host/testing";

setDefaultTimeout(60_000);
const REAL = "https://quiz.example.org";
/** Telnyx and PostHog: whatever asks them is written down. */
const asked: string[] = [];
const outside = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (request) => (asked.push(new URL(request.url).pathname), Response.json({})) });
const running: Bun.Subprocess[] = [];
let trial = "", real = "", pages = "";

/** The site as it runs online, with all that it needs to send emails and count steps. */
async function start(more: Record<string, string>) {
  const { url } = await freshDatabase("migrations"), free = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() }), at = `http://127.0.0.1:${free.port}`;
  await free.stop(true);
  const env = { ...process.env, DATABASE_URL: url, PORT: new URL(at).port, HOST: "127.0.0.1", BEHIND_PROXY: "1", PAGES: pages, SITES: "", BETTER_AUTH_SECRET: "only-for-this-test-0123456789abcdef", REDIS_URL: "", BIBLE_RO: "", MOVED_FROM: "", MOVED_TO: at,
    TELNYX_API_KEY: "a key", TELNYX_URL: outside.url.origin, POSTHOG_URL: outside.url.origin, ...more };
  const site = Bun.spawn(["bun", "src/server.ts"], { env, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
  running.push(site);
  let said = "";
  for await (const chunk of site.stdout.pipeThrough(new TextDecoderStream())) if (/is at \S+$/m.test((said += chunk))) break;
  return at;
}
beforeAll(async () => {
  await Bun.write(join((pages = await mkdtemp(join(tmpdir(), "pages-"))), "index.html"), Bun.file("index.html"));
  [trial, real] = await Promise.all([start({ TRIAL_OF: REAL }), start({})]);
});
afterAll(async () => { for (const p of running) p.kill("SIGKILL"); await outside.stop(true); await rm(pages, { recursive: true }); });

const PAGES = ["/", "/en/", "/quizzes", "/privacy", "/login", "/123456", "/top/anything"];
const OTHERS = ["/robots.txt", "/sitemap.xml", "/llms.txt", "/api/site", "/privacy.md", "/nothing.js"];

test("no search may list anything of the test site, and each of its pages says what it is a trial of", async () => {
  for (const path of [...PAGES, ...OTHERS]) expect([path, (await fetch(trial + path)).headers.get("x-robots-tag")]).toEqual([path, "noindex, nofollow"]);
  for (const path of PAGES) expect([path, await (await fetch(trial + path)).text()]).toEqual([path, expect.stringContaining(`data-trial="${REAL}"`)]);
  expect(await (await fetch(`${trial}/robots.txt`)).text()).toBe("User-agent: *\nDisallow: /api/\n"); // a search that may not read a page never learns that it may not list it
});

test("the real site has none of it: its pages stay in a search", async () => {
  for (const path of ["/", "/en/", "/quizzes", "/privacy", ...OTHERS.slice(0, 3)]) {
    const answer = await fetch(real + path);
    expect([path, answer.headers.get("x-robots-tag"), (await answer.text()).includes("data-trial")]).toEqual([path, null, false]);
  }
  expect(await (await fetch(`${real}/robots.txt`)).text()).toContain("Sitemap: ");
});

test("the test site sends no email and counts no step, though it has all it needs for both; the real one does both", async () => {
  const email = "ana@example.com", said = { mail: false, sent: [] as string[] };
  const use = async (site: string) => {
    const from = asked.length, json = { origin: site, "content-type": "application/json", "user-agent": "Mozilla/5.0", "cf-connecting-ip": "10.1.2.3" };
    const post = (path: string, body: unknown) => fetch(site + path, { method: "POST", headers: json, body: JSON.stringify(body) });
    expect((await post("/api/auth/sign-up/email", { name: "Ana", email, password: "o-parola-buna" })).status).toBe(200);
    const forgot = (await post("/api/forgot", { email, lang: "ro" })).status;
    expect((await post("/api/steps", { step: "page visited", page: "/", visit: Bun.randomUUIDv7() })).status).toBe(204);
    await Bun.sleep(5500); // EVERY_MS in src/worker/posthog.ts
    return { mail: ((await (await fetch(`${site}/api/site`)).json()) as typeof said).mail, forgot, sent: asked.slice(from).sort() };
  };
  expect(await use(trial)).toEqual({ mail: false, forgot: 404, sent: [] });
  const { mail, forgot, sent } = await use(real);
  expect([mail, forgot, sent.length, sent.includes("/email_messages")]).toEqual([true, 204, 2, true]);
});
