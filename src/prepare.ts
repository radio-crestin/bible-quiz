/** Before a new version starts: brings the database up to date and puts the ready quizzes in it. bun src/prepare.ts */
import { doubts } from "../scripts/quizzes/doubts";
import { everyReady } from "../scripts/quizzes/load";
import { Database } from "./host/db";
import { migrate } from "./host/migrate";
import { settings } from "./settings";
import { putDoubts } from "./worker/doubts";
import { putReady } from "./worker/shelf";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be set");
// Without the key the site would go online all the same, and nobody would be told that its sign-in lost "Forgot your password?".
if (settings.MAIL_FROM && !process.env.TELNYX_API_KEY?.trim())
  throw new Error("There is no TELNYX_API_KEY, so nobody could get an email for a forgotten password. Nothing was changed. Set the key for TELNYX_URL, or empty MAIL_FROM to go online without emails.");
const db = new Database(process.env.DATABASE_URL);
const ran = await migrate(db, `${import.meta.dir}/../migrations`);
console.log(ran.length ? `The database: ${ran.join(", ")}` : "The database is up to date");
const ready = await everyReady();
if (!process.env.EBIBLIA_QUIZZES?.trim()) console.log("No EBIBLIA_QUIZZES: no quizzes of ebiblia.pro come with this version, and those already here stay");
console.log(`${ready.length} ready quizzes ${(await putReady(db, ready)) ? "put in the database" : "are there already"}`);
await putDoubts(db, await doubts());
await db.close();
