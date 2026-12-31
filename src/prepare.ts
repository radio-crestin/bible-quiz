/** Before a new version starts: brings the database up to date and puts the ready quizzes in it. bun src/prepare.ts */
import { doubts } from "../scripts/quizzes/doubts";
import { everyReady } from "../scripts/quizzes/load";
import { Database } from "./host/db";
import { migrate } from "./host/migrate";
import { settings } from "./settings";
import { makeRoomFor, sitesIn } from "./sites";
import { putDoubts } from "./worker/doubts";
import { putReady } from "./worker/shelf";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be set");
// Without the key the site would go online all the same, and nobody would be told that its sign-in lost "Forgot your password?".
if (settings.MAIL_FROM && !process.env.TELNYX_API_KEY?.trim())
  throw new Error("There is no TELNYX_API_KEY, so nobody could get an email for a forgotten password. Nothing was changed. Set the key for TELNYX_URL, or empty MAIL_FROM to go online without emails.");
const db = new Database(process.env.DATABASE_URL);
const ready = await everyReady();
if (!process.env.EBIBLIA_QUIZZES?.trim()) console.log("No EBIBLIA_QUIZZES: no quizzes of ebiblia.pro come with this version, and those already here stay");
const all = await doubts();
async function prepare(name: string, db: Database) {
  const ran = await migrate(db, `${import.meta.dir}/../migrations`);
  console.log(`${name}: ${ran.length ? ran.join(", ") : "the database is up to date"}`);
  console.log(`${name}: ${ready.length} ready quizzes ${(await putReady(db, ready)) ? "put in the database" : "are there already"}`);
  await putDoubts(db, all);
}
const sites = sitesIn(settings.SITES, []);
for (const site of sites) await makeRoomFor(db, site);
await Promise.all([prepare("The main site", db), ...sites.map((site) => {
  const its = new Database(process.env.DATABASE_URL!, { schema: site.host, max: 1 });
  return prepare(site.host, its).finally(() => its.close());
})]);
await db.close();
