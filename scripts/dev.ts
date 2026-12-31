/** The whole site on this machine, with a PostgreSQL of its own: bun run dev [--once]. Pages and server are built again as they change. */
import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { startPostgres } from "../src/host/testing";
import { mailbox } from "./mailbox";
import { pretendAI } from "./pretend-ai";
import { watchPages } from "./pages";

const port = process.env.PORT ?? "8787";
const once = process.argv.includes("--once");
// Its data stays in .local, or is in memory and goes with it: SITE_STATE=none.
const state = process.env.SITE_STATE ?? ".local";
const postgres = await startPostgres({ folder: state === "none" ? undefined : `${state}/postgres`, port: process.env.POSTGRES_PORT ? Number(process.env.POSTGRES_PORT) : undefined });

const secrets = ".local/secrets"; // NAME=value, a line each: also GOOGLE_CLIENT_ID, TELNYX_API_KEY, OPENROUTER_API_KEY…
if (!existsSync(secrets)) await Bun.write(secrets, `BETTER_AUTH_SECRET=${randomBytes(32).toString("hex")}\n`);
const kept = Object.fromEntries((await Bun.file(secrets).text()).split("\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
// Without a Telnyx key, emails go nowhere: they are shown at the next port, or at MAILBOX_PORT.
const box = kept.TELNYX_API_KEY ? null : mailbox(Number(process.env.MAILBOX_PORT ?? Number(port) + 1));
if (box) console.log(`Emails: ${box.url}`);
// Without an OpenRouter key, nobody chooses the questions of a quiz described in words but a few lines of ours.
const ai = kept.OPENROUTER_API_KEY ? null : pretendAI();

const env = {
  ...process.env, ...kept, DATABASE_URL: postgres.url("postgres"), PORT: port, HOST: "127.0.0.1",
  BEHIND_PROXY: "1", // only this machine reaches it, and the tests say for themselves where they come from
  MOVED_FROM: `localhost:${port}`, MOVED_TO: `http://127.0.0.1:${port}`, // "localhost" plays the address that the site had before it moved
  // Two more domains, each a site of its own: browsers know that all of .localhost is this machine. The second has no sender of its own.
  SITES: process.env.SITES ?? JSON.stringify({ [`ebiblia.localhost:${port}`]: { MAIL_FROM: "concurs@ebiblia.example", CONTACT: "contact@ebiblia.example" }, [`resurse.localhost:${port}`]: {} }),
  POSTHOG_URL: box?.url.origin ?? "", // never the real one: the steps people take here are shown there, too
  ...(box && { TELNYX_URL: box.url.origin, TELNYX_API_KEY: "local" }),
  ...(ai && { OPENROUTER_URL: ai.url.origin, OPENROUTER_API_KEY: "local" }),
};
const run = (more: Record<string, string>, ...cmd: string[]) => Bun.spawn(cmd, { env: { ...env, ...more }, stdio: ["ignore", "inherit", "inherit"] });
const [pages, built, prepared] = await Promise.all([once ? null : watchPages(`.local/pages-${port}`), once ? run({}, "bunx", "vite", "build").exited : 0, run({}, "bun", "src/prepare.ts").exited]);
let code = built || prepared;
if (!code) {
  const site = pages ? run({ PAGES: pages.now, PAGES_FRESH: "1" }, "bun", "--watch", "src/server.ts") : run({}, "bun", "src/server.ts");
  const stop = () => site.kill();
  process.on("SIGINT", stop).on("SIGTERM", stop);
  code = await site.exited;
}
await pages?.watcher.close();
await Promise.all([box?.stop(true), ai?.stop(true)]);
await postgres.stop();
process.exit(code);
