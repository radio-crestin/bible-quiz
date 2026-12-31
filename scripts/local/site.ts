/** A site for a run of tests, with ports and data that are nobody else's: scripts/dev.ts --once. */
import { createServer } from "node:net";

const freePort = () => new Promise<number>((ok) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const { port } = s.address() as { port: number };
    s.close(() => ok(port));
  });
});

/** What the site and its tests are started with. */
export async function settings() {
  const [port, mailPort, postgresPort, filesPort, bucketPort] = await Promise.all([freePort(), freePort(), freePort(), freePort(), freePort()]);
  // Its data is new each time and, where the system has a folder in memory, kept there: a game's clock waits for nothing on a busy disk.
  return { ...process.env, PORT: String(port), MAILBOX_PORT: String(mailPort), FILES_PORT: String(filesPort), BUCKET_PORT: String(bucketPort), TEST_URL: `http://127.0.0.1:${port}`, TEST_MAILBOX: `http://127.0.0.1:${mailPort}`, SITE_STATE: "none", OWNER_EMAIL: "stapan@example.com", POSTGRES_PORT: String(postgresPort), TEST_DATABASE_URL: `postgres://postgres:local@127.0.0.1:${postgresPort}/postgres` };
}

/** Starts it, and waits until it answers: `up` is false if it never did. `built`: its pages are in dist/ already. */
export async function startSite(env: Awaited<ReturnType<typeof settings>>, { built = false } = {}) {
  // In a group of its own, so that all it starts stops with it.
  const site = Bun.spawn(["bun", "scripts/dev.ts", "--once", ...(built ? ["--built"] : [])], { env, detached: true, stdio: ["ignore", "inherit", "inherit"] });
  const stop = () => {
    try { process.kill(-site.pid, "SIGTERM"); } catch {} // already gone
  };
  process.on("exit", stop); // each one's, when several run
  for (const s of ["SIGINT", "SIGTERM"] as const) process.once(s, () => process.exit(1));
  const end = Date.now() + 10 * 60_000;
  let up = false;
  while (!up && site.exitCode === null && Date.now() < end) {
    up = await fetch(`${env.TEST_URL}/api/site`, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);
    if (!up) await Bun.sleep(300);
  }
  return { up, stop };
}
