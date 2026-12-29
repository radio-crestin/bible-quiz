/**
 * Puts the site on Cloudflare: bun run deploy. Needs `bunx wrangler login`, or CLOUDFLARE_API_TOKEN (and CLOUDFLARE_ACCOUNT_ID with more than one account).
 * The first time it also makes the database and the sign-in secret, and wants the site's address: --domain quiz.example.org (a domain in the same account).
 * GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, when set, turn on Google sign-in: once is enough, the site keeps them.
 * TELNYX_API_KEY, set once in the same way, turns on the emails for a forgotten password: the key for TELNYX_URL in wrangler.jsonc. They come from MAIL_FROM there; with that set and no key, neither given nor online, nothing goes online.
 * --built: dist/ is already here, made on another machine by `bun run build`.
 */
import { randomBytes } from "node:crypto";
import { wrangler } from "./wrangler";

const NAME = "bible-quiz";
const domain = Bun.argv.includes("--domain") ? Bun.argv[Bun.argv.indexOf("--domain") + 1] : undefined;
if (domain !== undefined && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) throw new Error("--domain quiz.example.org");

const must = async (what: string, ...args: Parameters<typeof wrangler>) => {
  console.log(`\n→ ${what}`);
  const { ok, out } = await wrangler(...args);
  if (!ok) throw new Error(`${what}: failed\n${out}`);
  return out;
};

/** Whether the whole world is told that there is no such name. The answer is remembered for a while by who gives it. */
async function isUnknown(name: string): Promise<boolean> {
  const answers = await Promise.all(["A", "AAAA", "CNAME"].map(async (type) => {
    const answer = await fetch(`https://cloudflare-dns.com/dns-query?name=${name}&type=${type}`, { headers: { accept: "application/dns-json" } });
    return ((await answer.json()) as { Status: number }).Status;
  }));
  return answers.every((status) => status === 3);
}
async function isThisSite(name: string): Promise<boolean> {
  const tools = await fetch(`https://${name}/api/tools`, { redirect: "error" }).then((r) => r.json() as Promise<{ name: string }[]>).catch(() => []);
  return Array.isArray(tools) && tools.some((tool) => tool.name === "list_quizzes");
}

/** Wrangler, run by a script, takes an address from whatever has it now. So: only a free one, or this site's own. */
async function isFree(name: string): Promise<boolean> {
  if (await isUnknown(name)) return true;
  if (await isThisSite(name)) return false;
  throw new Error(`${name} is already used by something else. Nothing was changed.`);
}
const config = await Bun.file("wrangler.jsonc").text();
// Whoever is told of a new address is told of all of them: the site's list becomes the one that is given here.
const [before, after] = [/"MOVED_FROM": "([^"]+)"/, /"MOVED_TO": "https:\/\/([^"]+)"/].map((one) => config.match(one)?.[1]);
const claim = domain && (await isFree(domain)) ? [domain, ...(before && !(await isFree(before)) ? [before] : [])].flatMap((name) => ["--domain", name]) : [];

// The old address may send nobody to a new one that is not there.
const answers = async (name: string) => !(await isUnknown(name)) && (await isThisSite(name));
if (before && after && !claim.length && !(await answers(after))) throw new Error(`${after} does not answer, so ${before} may not send people there. Nothing was changed. Take it with --domain ${after}, or empty MOVED_FROM in wrangler.jsonc.`);

const { ok: online, out: said } = await wrangler(["secret", "list"], { quiet: true });
if (!online && !said.includes(`Worker "${NAME}" not found`)) throw new Error(said); // no answer is not "no Worker yet"
if (!online && !domain) throw new Error("The first time, say the site's address: bun run deploy --domain quiz.example.org");
// Without the key the site would go online all the same, and nobody would be told that its sign-in lost "Forgot your password?".
const given = (key: string) => process.env[key]?.trim();
if (/^\s*"MAIL_FROM": "[^"]/m.test(config) && !given("TELNYX_API_KEY") && !(online && said.includes('"TELNYX_API_KEY"')))
  throw new Error("There is no TELNYX_API_KEY, neither given here nor kept by the site, so nobody could get an email for a forgotten password. Nothing was changed. Give the key: TELNYX_API_KEY=… bun run deploy. Or empty MAIL_FROM in wrangler.jsonc, to go online without emails.");

type Database = { name: string; uuid: string };
const databases = async () => JSON.parse(await must("Looking for the database", ["d1", "list", "--json"], { quiet: true })) as Database[];
let database = (await databases()).find((d) => d.name === NAME);
if (!database) {
  await must("Making the database", ["d1", "create", NAME], { quiet: true });
  database = (await databases()).find((d) => d.name === NAME)!;
}
if (!config.includes(database.uuid))
  await Bun.write("wrangler.jsonc", config.replace(/"database_name": "bible-quiz",( "database_id": "[^"]*",)?/, `"database_name": "bible-quiz", "database_id": "${database.uuid}",`));

if (!online || !said.includes("BETTER_AUTH_SECRET")) await must("Making the sign-in secret", ["secret", "put", "BETTER_AUTH_SECRET"], { input: randomBytes(32).toString("hex") });

for (const key of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "TELNYX_API_KEY"]) if (given(key)) await must(`Setting ${key}`, ["secret", "put", key], { input: given(key) });

if (!Bun.argv.includes("--built") && (await Bun.spawn(["bunx", "vite", "build"], { stdio: ["ignore", "inherit", "inherit"] }).exited)) throw new Error("The pages could not be built");
await must("Updating the database", ["d1", "migrations", "apply", "DB", "--remote"]);
console.log("\n→ The ready quizzes");
if (await Bun.spawn(["bun", "scripts/ready/load.ts", "--remote"], { stdio: ["ignore", "inherit", "inherit"] }).exited) throw new Error("The ready quizzes: failed");
if (before && after && claim.length) {
  await must("Taking the new address", ["deploy", ...claim, "--var", "MOVED_FROM:"]); // both addresses answer as they are, and nobody is sent on
  for (const patience = Date.now() + 45 * 60_000; !(await answers(after)); await Bun.sleep(15_000)) {
    if (Date.now() > patience) throw new Error(`${after} does not answer yet, so nobody is sent there: ${before} goes on as it was. Later, run this again.`);
    console.log(`  ${new Date().toLocaleTimeString()} waiting for ${after}`);
  }
  await must("Sending the old address's visitors there", ["deploy"]);
} else await must("Going online", ["deploy", ...claim]);
if (!online) console.log(`\nIt is at https://${domain}. Make your account there, then: bun run owner you@example.com`);
