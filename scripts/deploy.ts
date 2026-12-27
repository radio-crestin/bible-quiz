/**
 * Puts the site on Cloudflare: bun run deploy. The first time it also makes the database and the sign-in secret.
 * Needs `bunx wrangler login`, or CLOUDFLARE_API_TOKEN (and CLOUDFLARE_ACCOUNT_ID with more than one account).
 */
import { randomBytes } from "node:crypto";

const env = { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" };
const NAME = "bible-quiz";

async function run(cmd: string[], options: { input?: string; quiet?: boolean } = {}): Promise<{ ok: boolean; out: string }> {
  const p = Bun.spawn(["bunx", ...cmd], {
    env, stdin: options.input === undefined ? "ignore" : new Blob([options.input]), stdout: options.quiet ? "pipe" : "inherit", stderr: options.quiet ? "pipe" : "inherit",
  });
  const out = options.quiet ? await new Response(p.stdout).text() : "";
  return { ok: (await p.exited) === 0, out };
}
const must = async (what: string, ...args: Parameters<typeof run>) => {
  console.log(`\n→ ${what}`);
  const result = await run(...args);
  if (!result.ok) throw new Error(`${what}: failed`);
  return result.out;
};

type Database = { name: string; uuid: string };
const databases = async () => JSON.parse(await must("Looking for the database", ["wrangler", "d1", "list", "--json"], { quiet: true })) as Database[];
let database = (await databases()).find((d) => d.name === NAME);
if (!database) {
  await must("Making the database", ["wrangler", "d1", "create", NAME], { quiet: true });
  database = (await databases()).find((d) => d.name === NAME)!;
}
const config = await Bun.file("wrangler.jsonc").text();
if (!config.includes(database.uuid))
  await Bun.write("wrangler.jsonc", config.replace(/"database_name": "bible-quiz",( "database_id": "[^"]*",)?/, `"database_name": "bible-quiz", "database_id": "${database.uuid}",`));

const secrets = await run(["wrangler", "secret", "list"], { quiet: true });
if (!secrets.ok || !secrets.out.includes("BETTER_AUTH_SECRET"))
  await must("Making the sign-in secret", ["wrangler", "secret", "put", "BETTER_AUTH_SECRET"], { input: randomBytes(32).toString("hex") });

await must("Building the pages", ["vite", "build"]);
await must("Updating the database", ["wrangler", "d1", "migrations", "apply", "DB", "--remote"]);
await must("Going online", ["wrangler", "deploy"]);
console.log("\nThe first account made on the site is its owner: make yours now.");
