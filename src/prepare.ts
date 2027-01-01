/**
 * Before a new version starts: brings the database up to date and puts the ready quizzes in it. bun src/prepare.ts
 * It runs while the version before still answers, and ends with 1 if anything went wrong: the new version may then not start. src/server.ts looks for itself, too.
 */
import { doubts } from "../scripts/quizzes/doubts";
import { ranksOf } from "../scripts/quizzes/levels";
import { everyReady } from "../scripts/quizzes/load";
import { Database } from "./host/db";
import { migrate } from "./host/migrate";
import { settings } from "./settings";
import { sitesIn } from "./sites";
import { putDoubts } from "./worker/doubts";
import { putRanks } from "./worker/ranks";
import { putReady } from "./worker/shelf";
import { putEnglish } from "./worker/verses";

const ONLY_ONE = 7_015_004;
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be set");
// Without the key the site would go online all the same, and nobody would be told that its sign-in lost "Forgot your password?".
if (settings.MAIL_FROM && !settings.TRIAL_OF && !process.env.TELNYX_API_KEY?.trim())
  throw new Error("There is no TELNYX_API_KEY, so nobody could get an email for a forgotten password. Nothing was changed. Set the key for TELNYX_URL, or empty MAIL_FROM to go online without emails.");
// The servers wait 15 minutes for it (helm's timeout). Were it still at work after that, a version that was given up would change the database all the same.
setTimeout(() => {
  console.error("Not done after 12 minutes: it stops here. The version before goes on, and what was not finished is as it was.");
  process.exit(1);
}, 12 * 60_000).unref();
// The servers start it anew: this one goes at once, and leaves nothing half done. Without a word here it would work on for half a minute beside the next one.
for (const end of ["SIGTERM", "SIGINT"] as const) process.on(end, () => process.exit(1));
const db = new Database(process.env.DATABASE_URL);
// One at a time, from the first table to the last quiz: a second one, as when the servers start the job again, waits until the first has ended, however it ends.
const only = await db.pool.connect();
await only.query("SET tcp_keepalives_idle = 10; SET tcp_keepalives_interval = 5; SET tcp_keepalives_count = 3");
if (!(await only.query<{ got: boolean }>("SELECT pg_try_advisory_lock($1) AS got", [ONLY_ONE])).rows[0]!.got) {
  console.log("Another one is at work: waiting until it has ended");
  await only.query("SELECT pg_advisory_lock($1)", [ONLY_ONE]);
}
const ready = await everyReady();
if (!process.env.EBIBLIA_QUIZZES?.trim()) console.log("No EBIBLIA_QUIZZES: no quizzes of ebiblia.pro come with this version, and those already here stay");
const sites = sitesIn(settings.SITES, []).map((site) => site.host);
// Every domain's tables first, together or not at all. Then the ready quizzes, in parts: the version before goes on with some of them new, and another try goes on from there.
for (const { part, files } of await migrate(db, `${import.meta.dir}/../migrations`, sites)) console.log(`${part ?? "The main site"}: ${files.length ? files.join(", ") : "the database is up to date"}`);
console.log(`The Bible in English ${(await putEnglish(db)) ? "put in the database" : "is there already"}`);
console.log(`How hard each question is ${(await putRanks(db, await ranksOf(ready))) ? "put in the database" : "is there already"}`);
const questions = await doubts();
async function fill(name: string, db: Database) {
  console.log(`${name}: ${ready.length} ready quizzes ${(await putReady(db, ready)) ? "put in the database" : "are there already"}`);
  await putDoubts(db, questions);
}
await Promise.all([fill("The main site", db), ...sites.map((site) => {
  const its = new Database(process.env.DATABASE_URL!, { schema: site, max: 1 });
  return fill(site, its).finally(() => its.close());
})]);
only.release(true);
await db.close();
