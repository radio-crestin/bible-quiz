/** The whole site on this machine, with a PostgreSQL of its own: bun run dev [--once [--built]]. Pages and server are built again as they change; with --once they are built once, with --built they are in dist/ already. */
import { existsSync, renameSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startPostgres } from "../src/host/testing";
import { KEYS, bucket } from "./local/bucket";
import { mailbox } from "./local/mailbox";
import { watchPages } from "./local/pages";
import { pretendAI } from "./local/pretend-ai";
import { pretendBible } from "./local/pretend-bible";

const port = process.env.PORT ?? "8787";
const once = process.argv.includes("--once"), built = process.argv.includes("--built");
// Its data stays in .local, or is in memory and goes with it: SITE_STATE=none.
const state = process.env.SITE_STATE ?? ".local";
const postgres = await startPostgres({ folder: state === "none" ? undefined : `${state}/postgres`, port: process.env.POSTGRES_PORT ? Number(process.env.POSTGRES_PORT) : undefined });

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
  ...process.env, ...kept, ...media, DATABASE_URL: postgres.url("postgres"), PORT: port, HOST: "127.0.0.1",
  BEHIND_PROXY: "1", // only this machine reaches it, and the tests say for themselves where they come from
  MOVED_FROM: `localhost:${port}`, MOVED_TO: `http://127.0.0.1:${port}`, // "localhost" plays the address that the site had before it moved
  // Two more domains, each a site of its own: browsers know that all of .localhost is this machine. The second has a name of its own, and no sender.
  SITES: process.env.SITES ?? JSON.stringify({ [`ebiblia.localhost:${port}`]: { MAIL_FROM: "concurs@ebiblia.example", CONTACT: "contact@ebiblia.example" }, [`resurse.localhost:${port}`]: { APP_NAME: "Joc Biblic" } }),
  POSTHOG_URL: box?.url.origin ?? "", // never the real one: the steps people take here are shown there, too
  ...(box && { TELNYX_URL: box.url.origin, TELNYX_API_KEY: "local" }),
  ...(bible && { BIBLE_RO: bible.url.origin }),
  ...(ai && { OPENROUTER_URL: ai.url.origin, OPENROUTER_API_KEY: "local" }),
};
const run = (more: Record<string, string>, ...cmd: string[]) => Bun.spawn(cmd, { env: { ...env, ...more }, stdio: ["ignore", "inherit", "inherit"] });
const [pages, unbuilt, prepared] = await Promise.all([once ? null : watchPages(`.local/pages-${port}`), once && !built ? run({}, "bunx", "vite", "build").exited : 0, run({}, "bun", "src/prepare.ts").exited]);
let code = unbuilt || prepared;
if (!code) {
  const keeper = Bun.spawn(["bun", "src/files.ts"], { env: { ...process.env, MEDIA_SECRET: media.MEDIA_SECRET, MEDIA_FOLDER: folder, S3_ENDPOINT: place.url, S3_BUCKET: "quiz", S3_ACCESS_KEY_ID: KEYS.accessKeyId, S3_SECRET_ACCESS_KEY: KEYS.secretAccessKey, PORT: String(files), HOST: "127.0.0.1" }, stdio: ["ignore", "inherit", "inherit"] });
  const site = pages ? run({ PAGES: pages.now, PAGES_FRESH: "1" }, "bun", "--watch", "src/server.ts") : run({}, "bun", "src/server.ts");
  const stop = () => (keeper.kill(), site.kill());
  process.on("SIGINT", stop).on("SIGTERM", stop);
  code = await site.exited;
  keeper.kill();
}
await place.stop();
if (state === "none") await rm(folder, { recursive: true, force: true });
await pages?.watcher.close();
await Promise.all([box?.stop(true), ai?.stop(true), bible?.stop(true)]);
await postgres.stop();
process.exit(code);
