/**
 * Says whose the site is: bun run owner you@example.com (--local: on this machine). The owner alone fills the public list.
 * Only who can change the site's database can run it, so making an account first gives nobody anything.
 */
import { wrangler } from "./wrangler";

const email = Bun.argv.slice(2).find((a) => !a.startsWith("--"))?.toLowerCase();
if (!email || !/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(email)) throw new Error("Whose? bun run owner you@example.com");

const { ok, out } = await wrangler(
  ["d1", "execute", "DB", Bun.argv.includes("--local") ? "--local" : "--remote", "--json", "--command", `
    INSERT INTO site (key, value) SELECT 'owner', id FROM user WHERE email = '${email}' ON CONFLICT (key) DO UPDATE SET value = excluded.value;
    SELECT name, email, createdAt, emailVerified FROM user WHERE email = '${email}' AND id = (SELECT value FROM site WHERE key = 'owner');`],
  { quiet: true },
);
if (!ok) throw new Error(out);
type Account = { name: string; email: string; createdAt: string; emailVerified: number };
const [owner] = (JSON.parse(out) as { results: Account[] }[]).at(-1)!.results;
if (!owner) throw new Error(`No account has the email ${email}. Make it on the site first.`);
console.log(`${owner.name} (${owner.email}), with an account since ${owner.createdAt}, is the site's owner.`);
if (!owner.emailVerified) console.log("They signed up with a password, so nothing proves the email is theirs: ask them.");
