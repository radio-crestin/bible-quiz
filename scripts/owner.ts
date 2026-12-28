/**
 * Says whose the site is: bun run owner you@example.com (--local: on this machine). The owner alone fills the public list.
 * Only who can change the site's database can run it, so making an account first gives nobody anything.
 * Google proves an email; an account made with a password alone needs --sure, once the person has said that they made it.
 */
import { wrangler } from "./wrangler";

const email = Bun.argv.slice(2).find((a) => !a.startsWith("--"))?.toLowerCase();
if (!email || !/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(email)) throw new Error("Whose? bun run owner you@example.com");

async function ask<T>(sql: string): Promise<T | undefined> {
  const { ok, out } = await wrangler(["d1", "execute", "DB", Bun.argv.includes("--local") ? "--local" : "--remote", "--json", "--command", sql], { quiet: true });
  if (!ok) throw new Error(out);
  return (JSON.parse(out) as { results: T[] }[])[0]!.results[0];
}

const account = await ask<{ id: string; name: string; createdAt: string; proven: number }>(
  `SELECT id, name, createdAt, EXISTS (SELECT 1 FROM account WHERE userId = user.id AND providerId = 'google') AS proven FROM user WHERE email = '${email}'`,
);
if (!account) throw new Error(`No account has the email ${email}. Make it on the site first.`);
const who = `${account.name} (${email}), with an account since ${account.createdAt}`;
if (!account.proven && !Bun.argv.includes("--sure")) {
  console.log(`${who}, signed up with a password, so nothing proves that the email is theirs.\nDid they tell you that they made it? Then: bun run owner ${email} --sure`);
  process.exit(1);
}
// What the owner before them had made public is the site's from now on: it goes to the new owner to look after.
await ask(`
  UPDATE quiz SET owner_id = NULL WHERE public = 1 AND owner_id = (SELECT value FROM site WHERE key = 'owner') AND owner_id <> '${account.id}';
  INSERT INTO site (key, value) SELECT 'owner', id FROM user WHERE id = '${account.id}' ON CONFLICT (key) DO UPDATE SET value = excluded.value`);
console.log(`${who}, is the site's owner.`);
