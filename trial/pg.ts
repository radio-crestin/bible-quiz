import { startPostgres } from "../src/host/testing";
import { Database } from "../src/host/db"; import { migrate } from "../src/host/migrate";
import { everyReady } from "../scripts/quizzes/load"; import { putReady } from "../src/worker/shelf";
const pg = await startPostgres({ folder: `${process.env.TMPDIR ?? "/tmp"}/bq073-pg`, port: 20015 });
const db = new Database(pg.url("postgres"));
console.log(await migrate(db, "migrations")); let t = performance.now(); await putReady(db, await everyReady()); console.log("READY", performance.now() - t);
import { bringRomanian, putEnglish, missingIn } from "../src/worker/verses"; import { SETTINGS } from "../src/settings";
t = performance.now(); await putEnglish(db); await bringRomanian(db, SETTINGS.BIBLE_RO); console.log("BIBLE", performance.now() - t, (await missingIn(db, "ro")).length);
await new Promise((ok) => process.on("SIGTERM", ok)); await db.close(); await pg.stop(); process.exit(0);
