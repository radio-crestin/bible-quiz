/**
 * Moves the site's data between Cloudflare's D1, where it was, and PostgreSQL (DATABASE_URL). Needs `bunx wrangler login`.
 *   bun scripts/cloudflare/move.ts in        empties PostgreSQL's tables and fills them from D1; kept only if every row is the same. Refused once
 *                                 people made something here that D1 does not have: --replace deletes that too
 *   bun scripts/cloudflare/move.ts compare   says what differs, and changes nothing
 *   bun scripts/cloudflare/move.ts back      makes D1 the same as PostgreSQL again; without --yes it only says how many statements that takes
 * --local <folder>: a D1 on this machine, in Wrangler's --persist-to folder, for a rehearsal.
 */
import { rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Ask, type Choice, compare, copyIn, wayBack } from "../../src/host/copy";
import { Database } from "../../src/host/db";
import { written } from "../../src/worker/quizzes";

const [what] = Bun.argv.slice(2);
const local = Bun.argv.includes("--local") ? Bun.argv[Bun.argv.indexOf("--local") + 1] : undefined;
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be set");

// Wrangler writes all it shows to a log, people's emails and password hashes too: this one goes when the move ends.
const folder = await mkdtemp(join(tmpdir(), "move-"));
process.on("exit", () => rmSync(folder, { recursive: true, force: true }));
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit(1));

let read = 0; // On Cloudflare's free plan 5 million rows a day are read for all databases of the account together; past that, the sites have none.
const wrangler = async (...args: string[]) => {
  const where = local ? ["--local", "--persist-to", local] : ["--remote"];
  const p = Bun.spawn(["bunx", "wrangler@4.177.0", "d1", "execute", "DB", ...where, "--json", "--yes", "--config", `${import.meta.dir}/wrangler.jsonc`, ...args], { env: { ...process.env, WRANGLER_LOG_PATH: join(folder, "logs"), WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true", NO_COLOR: "1" }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  if (await p.exited) throw new Error(`D1: ${(out + err).slice(0, 2000)}`);
  const answers = JSON.parse(out) as { results: Record<string, unknown>[]; meta?: { rows_read?: number } }[];
  for (const { meta } of answers) read += meta?.rows_read ?? 0;
  return answers;
};
const ask: Ask = async (sql) => (await wrangler("--command", sql))[0]!.results;

/** The old site kept half a letter, or none at all, as it came; here a quiz is written without. Every other one stays letter for letter. */
const tidied = (data: string) => (/\\u0000|\\ud[89a-f]/i.test(data) ? written(JSON.parse(data)) : data);
/**
 * The key that signs assistants' passes is locked with the site's secret, which each side has its own of: a new one is made by itself.
 * Each side puts the ready quizzes in by itself too, at a time and in places of its own: they are not written back for that alone. Whoever changes a quiz changes its version.
 */
const CHOICE: Choice = { skip: ["jwks", "migration", "live", "live_alarm"], derived: ["quiz_search", "question_search"], from: { quiz: { n: "rowid" } }, read: { quiz: { data: tidied } }, along: { quiz: ["created_at", "updated_at", "position"] }, page: { quiz: 100 } };
/** What only D1 has: its own tables, its searches, and the ready quizzes that waited there for their hour. */
const STAYS = /^(_cf_|sqlite_|d1_|quiz_search|question_search)|^(jwks|ready_part)$/;

const db = new Database(process.env.DATABASE_URL);
const here = new Set((await db.prepare("SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public'").all<{ name: string }>()).results.map((t) => t.name));
const lost = (await ask("SELECT name FROM sqlite_master WHERE type = 'table'")).map((t) => String(t.name)).filter((name) => !here.has(name) && !STAYS.test(name));
if (lost.length) throw new Error(`D1 has tables that have no place here: ${lost.join(", ")}`);

/** Every change the old site made to its own database, some to the data itself: a copy without one of them would miss it for good, and one that is not known here may matter to this site too. */
const CHANGES = "0001_accounts 0002_quizzes 0003_ready_quizzes 0004_no_names 0005_points 0005_results 0006_assistants 0006_plain_names 0007_names_without_spaces 0007_search 0008_ready_quizzes 0009_reports 0010_mail 0011_time_by_words 0013_plays".split(" ").map((name) => `${name}.sql`);
const made = (await ask("SELECT name FROM d1_migrations")).map((row) => String(row.name));
const odd = [...CHANGES.filter((name) => !made.includes(name)).map((name) => `without ${name}`), ...made.filter((name) => !CHANGES.includes(name)).map((name) => `with ${name}`)];
if (odd.length) throw new Error(`D1 is not the version that this site knows: ${odd.join(", ")}`);

if (what === "in") {
  // After the move this would delete what people made since. The ready quizzes, which belong to nobody, may be here before anything else.
  const PEOPLES = ["user", "quiz", "result", "report", "oauthConsent"];
  const theirs = (await compare(db, ask, CHOICE)).filter((t) => PEOPLES.includes(t.table))
    .map((t) => [t.table, t.onlyHere.filter((row) => !(t.table === "quiz" && row.owner_id === null && (row.version === 1 || row.updated_at === 0))).length] as const).filter(([, n]) => n);
  if (theirs.length && !Bun.argv.includes("--replace")) throw new Error(`Nothing was changed: PostgreSQL has rows that D1 does not have, or not the same (${theirs.map(([table, n]) => `${table}: ${n}`).join(", ")}). They would be lost. If that is right: --replace`);
  for (const { table, rows, new: isNew } of await copyIn(db, ask, CHOICE)) console.log(`${table.padEnd(24)} ${isNew ? "not there yet" : `${rows} rows, all the same`}`);
} else if (what === "compare") {
  for (const { table, there, here, onlyThere, onlyHere } of await compare(db, ask, CHOICE)) {
    console.log(`${table.padEnd(24)} D1 ${there}, PostgreSQL ${here}${onlyThere.length || onlyHere.length ? `: ${onlyThere.length} only or different in D1, ${onlyHere.length} here` : ": the same"}`);
    if (Bun.argv.includes("--rows")) for (const [side, rows] of [["D1", onlyThere], ["PostgreSQL", onlyHere]] as const) for (const row of rows) console.log(`  ${side}: ${JSON.stringify(row).slice(0, 400)}`);
  }
} else if (what === "back") {
  const statements = await wayBack(db, ask, CHOICE);
  console.log(`${statements.length} statements for D1`);
  if (statements.length && Bun.argv.includes("--yes")) {
    await Bun.write(join(folder, "back.sql"), statements.join("\n"));
    await wrangler("--file", join(folder, "back.sql"));
    const left = (await wayBack(db, ask, CHOICE)).length;
    if (left) throw new Error("D1 is still not the same");
    console.log("D1 is the same as PostgreSQL now");
  }
} else throw new Error("in, compare or back");
if (!local) console.log(`D1 read ${read} rows for this`); // one on this machine does not count them
await db.close();
