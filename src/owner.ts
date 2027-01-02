/**
 * Says whose the site is: bun src/owner.ts you@example.com, with DATABASE_URL set. The owner alone fills the public list.
 * Only who can change the site's database can run it, so making an account first gives nobody anything.
 * Google or Apple proves an email; an account made with a password alone needs --sure, once the person has said that they made it.
 */
import { and, eq, ne, sql } from "drizzle-orm";
import { account as ways, quiz, site, user } from "./db/schema";
import { Database } from "./host/db";

const email = Bun.argv.slice(2).find((a) => !a.startsWith("--"))?.toLowerCase();
if (!email) throw new Error("Whose? bun src/owner.ts you@example.com");
if (process.env.OWNER_EMAIL?.trim()) throw new Error("OWNER_EMAIL is set, and it alone says whose the site is: change it there.");
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be set");

const db = new Database(process.env.DATABASE_URL);
const [account] = await db.read.select({
  id: user.id, name: user.name, createdAt: user.createdAt, proven: sql<boolean>`EXISTS (SELECT 1 FROM ${ways} WHERE ${ways.userId} = ${user.id} AND ${ways.providerId} IN ('google', 'apple'))`,
}).from(user).where(eq(user.email, email));
if (!account) throw new Error(`No account has the email ${email}. Make it on the site first.`);
const who = `${account.name} (${email}), with an account since ${account.createdAt.toISOString()}`;
if (!account.proven && !Bun.argv.includes("--sure")) {
  console.log(`${who}, signed up with a password, so nothing proves that the email is theirs.\nDid they tell you that they made it? Then: bun src/owner.ts ${email} --sure`);
  process.exit(1);
}
await db.write(async (db) => {
  // What the owner before them had made public is the site's from now on: it goes to the new owner to look after.
  await db.update(quiz).set({ ownerId: null }).where(and(eq(quiz.public, 1), sql`${quiz.ownerId} = (SELECT ${site.value} FROM ${site} WHERE ${site.key} = 'owner')`, ne(quiz.ownerId, account.id)));
  await db.insert(site).values({ key: "owner", value: account.id }).onConflictDoUpdate({ target: site.key, set: { value: account.id } });
});
await db.close();
console.log(`${who}, is the site's owner.`);
