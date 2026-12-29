/** The whole site on this machine: bun run dev [--port 8787]. Pages are built again as they change. */
import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { mailbox } from "./mailbox";
import { localPages, localState } from "./wrangler";

const port = process.env.PORT ?? "8787";
// Traces off: Wrangler would write one to the disk for every request, and a busy disk then holds up the whole site, its clock too. The site online keeps its own.
const env = { ...process.env, X_LOCAL_OBSERVABILITY: "false", WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" };
const run = (...cmd: string[]) => Bun.spawn(["bunx", ...cmd], { env, stdio: ["ignore", "inherit", "inherit"] });

if (!existsSync(".dev.vars")) await Bun.write(".dev.vars", `BETTER_AUTH_SECRET=${randomBytes(32).toString("hex")}\n`);
// Vite lets one build at a time into a folder of code, as they would share dist/. One with a folder of its own need not wait.
const build = ["vite", "build", "--outDir", localPages, "--emptyOutDir", ...(localPages === "dist" ? [] : ["--bypass-lock"])];
if ((await run(...build).exited) || (await run("wrangler", "d1", "migrations", "apply", "DB", "--local", ...localState).exited)) process.exit(1);
if (await Bun.spawn(["bun", "scripts/ready/load.ts", "--local"], { env, stdio: ["ignore", "inherit", "inherit"] }).exited) process.exit(1);

const watch = process.argv.includes("--once") ? null : run(...build, "--watch");
// Without a key, emails go nowhere: they are shown at the next port, or at MAILBOX_PORT.
const box = /^TELNYX_API_KEY=./m.test(await Bun.file(".dev.vars").text()) ? null : mailbox(Number(process.env.MAILBOX_PORT ?? Number(port) + 1));
if (box) console.log(`Emails: ${box.url}`);
const mail = box ? ["--var", `TELNYX_URL:${box.url.origin}`, "--var", "TELNYX_API_KEY:local"] : [];
// "localhost" plays the address that the site had before it moved.
const site = run("wrangler", "dev", "--assets", localPages, "--var", `MOVED_FROM:localhost:${port}`, "--var", `MOVED_TO:http://127.0.0.1:${port}`, ...mail, "--ip", "127.0.0.1", "--port", port, "--inspector-port", process.env.INSPECTOR_PORT ?? "0", "--show-interactive-dev-session=false", ...localState);
const stop = () => (watch?.kill(), site.kill());
process.on("SIGINT", stop).on("SIGTERM", stop);
await site.exited;
watch?.kill();
await box?.stop(true);
