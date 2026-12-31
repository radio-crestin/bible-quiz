/**
 * The whole site on this machine, with a PostgreSQL of its own: bun run dev [--once [--built]]. Pages and server are built again as they change; with --once they are built once, with --built they are in dist/ already, and SITE_DATABASE, the address of a database, has everything in it.
 * COPIES=3: as many copies of it at the same address, as online, with a stand-in for Redis between them, or the real one that REDIS_URL names.
 */
import { existsSync, renameSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startPostgres, startRedis } from "../src/host/testing";
import { KEYS, bucket } from "./local/bucket";
import { mailbox } from "./local/mailbox";
import { domains } from "./local/site";
import { watchPages } from "./local/pages";
import { pretendAI } from "./local/pretend-ai";
import { pretendBible } from "./local/pretend-bible";
import { freePorts, inTurns } from "./local/several";

const port = process.env.PORT ?? "8787";
const once = process.argv.includes("--once"), built = process.argv.includes("--built");
// Its data stays in .local, or is in memory and goes with it: SITE_STATE=none.
const state = process.env.SITE_STATE ?? ".local";
const given = process.env.SITE_DATABASE;
const postgres = given ? { url: () => given, stop: async () => {} } : await startPostgres({ folder: state === "none" ? undefined : `${state}/postgres`, port: process.env.POSTGRES_PORT ? Number(process.env.POSTGRES_PORT) : undefined });

const secrets = ".local/secrets"; // NAME=value, a line each: also GOOGLE_CLIENT_ID, TELNYX_API_KEY, OPENROUTER_API_KEY…
if (!existsSync(secrets)) {
  await Bun.write(`${secrets}.${process.pid}`, `BETTER_AUTH_SECRET=${randomBytes(32).toString("hex")}\n`);
  renameSync(`${secrets}.${process.pid}`, secrets); // in one step: another site that starts now never reads half of it
}
const kept = Object.fromEntries((await Bun.file(secrets).text()).split("\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
// Without a Telnyx key, emails go nowhere: they are shown at the next port, or at MAILBOX_PORT.
const box = kept.TELNYX_API_KEY ? null : mailbox(Number(process.env.MAILBOX_PORT ?? Number(port) + 1));
if (box) console.log(`Emails: ${box.url}`);
// Without an OpenRouter key, nobody chooses the questions of a quiz described in words but a few lines of ours.
const ai = kept.OPENROUTER_API_KEY ? null : pretendAI();

// The Romanian Bible: from where the site online has it, once for a site that keeps its data. One that forgets it, as in the tests, has made-up words, and asks nobody.
const bible = state === "none" ? pretendBible() : null;

// People's pictures and videos: the program that keeps them, and a stand-in for the bucket, never the real one. FILES_PORT and BUCKET_PORT, or the two ports after that of the emails.
const files = Number(process.env.FILES_PORT ?? Number(port) + 2), folder = state === "none" ? await mkdtemp(join(tmpdir(), "media-")) : `${state}/media`;
const place = bucket(`${folder}/bucket`, Number(process.env.BUCKET_PORT ?? files + 1));
const media = { MEDIA_SECRET: "a secret for this machine alone, no other", MEDIA_URL: `http://127.0.0.1:${files}` };

const env = {
  ...process.env, ...kept, ...media, DATABASE_URL: postgres.url("postgres"), PORT: port, HOST: process.env.HOST ?? "127.0.0.1",
  BEHIND_PROXY: "1", // only this machine reaches it, and the tests say for themselves where they come from
  MOVED_FROM: `localhost:${port}`, MOVED_TO: `http://127.0.0.1:${port}`, // "localhost" plays the address that the site had before it moved
  SITES: process.env.SITES ?? domains(port),
  POSTHOG_URL: box?.url.origin ?? "", // never the real one: the steps people take here are shown there, too
  ...(box && { TELNYX_URL: box.url.origin, TELNYX_API_KEY: "local" }),
  ...(bible && { BIBLE_RO: bible.url.origin }),
  ...(ai && { OPENROUTER_URL: ai.url.origin, OPENROUTER_API_KEY: "local" }),
};
const run = (more: Record<string, string>, ...cmd: string[]) => Bun.spawn(cmd, { env: { ...env, ...more }, stdio: ["ignore", "inherit", "inherit"] });
const [pages, unbuilt, prepared] = await Promise.all([once ? null : watchPages(`.local/pages-${port}`), once && !built ? run({}, "bunx", "vite", "build").exited : 0, built && given ? 0 : run({}, "bun", "src/prepare.ts").exited]);
let code = unbuilt || prepared;
if (!code) {
  const keeper = Bun.spawn(["bun", ...(pages ? ["--watch"] : []), "src/files.ts"], { env: { ...process.env, MEDIA_SECRET: media.MEDIA_SECRET, MEDIA_FOLDER: folder, S3_ENDPOINT: place.url, S3_BUCKET: "quiz", S3_ACCESS_KEY_ID: KEYS.accessKeyId, S3_SECRET_ACCESS_KEY: KEYS.secretAccessKey, PORT: String(files), HOST: "127.0.0.1" }, stdio: ["ignore", "inherit", "inherit"] });
  const copies = Number(process.env.COPIES ?? 1), redis = copies > 1 && !process.env.REDIS_URL ? startRedis() : null, ports = copies > 1 ? freePorts(copies) : [Number(port)];
  const sites = ports.map((at) => run({ PORT: String(at), ...(redis && { REDIS_URL: redis.url }), ...(pages && { PAGES: pages.now, PAGES_FRESH: "1" }) }, "bun", ...(pages ? ["--watch"] : []), "src/server.ts"));
  const door = copies > 1 ? inTurns(Number(port), () => ports) : null;
  const stop = () => (keeper.kill(), sites.forEach((site) => site.kill()));
  process.on("SIGINT", stop).on("SIGTERM", stop);
  code = Math.max(...(await Promise.all(sites.map((site) => site.exited))));
  door?.stop(true);
  redis?.stop();
  keeper.kill();
}
await place.stop();
if (state === "none") await rm(folder, { recursive: true, force: true });
await pages?.watcher.close();
await Promise.all([box?.stop(true), ai?.stop(true), bible?.stop(true)]);
await postgres.stop();
process.exit(code);
