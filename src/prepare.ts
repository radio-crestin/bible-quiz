/** Before a new version starts: brings the database up to date and puts the ready quizzes in it. bun src/prepare.ts */
import { everyReady } from "../scripts/ready/load";
import { Database } from "./host/db";
import { migrate } from "./host/migrate";
import { putReady } from "./worker/shelf";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be set");
const db = new Database(process.env.DATABASE_URL);
const ran = await migrate(db, `${import.meta.dir}/../migrations`);
console.log(ran.length ? `The database: ${ran.join(", ")}` : "The database is up to date");
const ready = await everyReady();
console.log(`${ready.length} ready quizzes ${(await putReady(db, ready)) ? "put in the database" : "are there already"}`);
await db.close();
