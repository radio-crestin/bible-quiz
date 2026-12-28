/** Every check there is: bun run test:full. The types, the build, then all the tests, on a site it starts and stops itself. With names of test files, only those: bun run test:full tests/live.test.ts */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const run = async (...cmd: string[]) => (console.log(`\n$ ${cmd.join(" ")}`), Bun.spawn(cmd, { env, stdio: ["ignore", "inherit", "inherit"] }).exited);
const freePort = () => new Promise<number>((ok) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const { port } = s.address() as { port: number };
    s.close(() => ok(port));
  });
});
const [port, mailPort] = await Promise.all([freePort(), freePort()]);
const at = `http://127.0.0.1:${port}`;
// Its data is new each time and, where the system has a folder in memory, kept there: a game's clock waits for what it writes, and on a disk that others keep busy that took many seconds.
const state = mkdtempSync(join(existsSync("/dev/shm") ? "/dev/shm" : tmpdir(), "bible-quiz-"));
process.on("exit", () => rmSync(state, { recursive: true, force: true, maxRetries: 5 }));
const env = { ...process.env, PORT: String(port), INSPECTOR_PORT: "0", MAILBOX_PORT: String(mailPort), TEST_URL: at, TEST_MAILBOX: `http://127.0.0.1:${mailPort}`, SITE_STATE: state };

const only = process.argv.slice(2);
let code = only.length ? 0 : await run("bun", "run", "check");
if (!code) {
  console.log(`\n$ bun scripts/dev.ts --once   # ${at}`);
  // In a group of its own, so that all it starts stops with it.
  const site = Bun.spawn(["bun", "scripts/dev.ts", "--once"], { env, detached: true, stdio: ["ignore", "inherit", "inherit"] });
  const stop = () => {
    try { process.kill(-site.pid, "SIGKILL"); } catch {} // already gone
  };
  for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => (stop(), process.exit(1)));
  const end = Date.now() + 10 * 60_000;
  let up = false;
  while (!up && site.exitCode === null && Date.now() < end) {
    up = await fetch(`${at}/api/site`, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);
    if (!up) await Bun.sleep(300);
  }
  if (!up) console.error("The site did not start.");
  code = up ? await run("bun", "test", ...(only.length ? only : ["tests", "home"])) : 1;
  stop();
}
process.exit(code);
