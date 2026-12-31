import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { cp, mkdtemp, rm, symlink, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freshDatabase } from "../src/host/testing";

setDefaultTimeout(60_000);
const { db, url } = await freshDatabase();
async function prepare(more: Record<string, string>, script: string) {
  const { TELNYX_API_KEY: _, MAIL_FROM: __, ...env } = process.env;
  const p = Bun.spawn(["bun", script], { env: { ...env, DATABASE_URL: url, ...more }, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, said: out + err };
}
const tables = async () => (await db.pool.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).rows.length;

const made: string[] = [];
afterAll(() => Promise.all(made.map((at) => rm(at, { recursive: true, force: true }))));
/** A version of the site with two ready quizzes in place of all of them, which take PostgreSQL half a minute (tests/ready.test.ts puts them all in): this one, or a next one with a migration more. */
async function version(more?: string) {
  const at = await mkdtemp(join(tmpdir(), "next-"));
  made.push(at);
  await Promise.all(["src", "migrations", "scripts"].map((name) => cp(name, join(at, name), { recursive: true })));
  await Promise.all(["node_modules", "package.json", "tsconfig.json", "server.json", "content"].map((name) => symlink(join(process.cwd(), name), join(at, name))));
  const word = { ro: "Cine?", en: "Who?" }, options = [{ text: word, correct: true }, { text: { ro: "Altul", en: "Another" }, correct: false }];
  const ready = ["one", "two"].map((id) => ({ id, quiz: { title: word, description: word, slides: [{ type: "question", id: `q-${id}`, text: word, options, reference: { ro: "", en: "" }, seconds: 20, points: "standard" }] } }));
  await unlink(join(at, "scripts/quizzes/load.ts"));
  await Bun.write(join(at, "scripts/quizzes/load.ts"), `export const everyReady = async () => ${JSON.stringify(ready)};`);
  if (more) await Bun.write(join(at, "migrations/9999_next.sql"), more);
  return at;
}

test("without a key for its emails a new version does not start, and says what to do; with one, or with no address to send from, it does", async () => {
  const script = join(await version(), "src/prepare.ts");
  for (const more of [{}, { TELNYX_API_KEY: "" }, { TELNYX_API_KEY: " " }] as Record<string, string>[]) {
    const { code, said } = await prepare(more, script);
    expect(code).not.toBe(0);
    expect(said).toContain("Nothing was changed. Set the key");
    expect(said).toContain("empty MAIL_FROM");
    expect(await tables()).toBe(0);
  }
  const given = await prepare({ TELNYX_API_KEY: "a-new-key" }, script);
  expect([given.code, given.said.includes("a-new-key")]).toEqual([0, false]);
  expect(await tables()).toBeGreaterThan(5);
  expect(given.said).toContain("2 ready quizzes put in the database");
  expect(await prepare({ MAIL_FROM: "" }, script)).toMatchObject({ code: 0, said: expect.stringContaining("2 ready quizzes are there already") });
});

test("told to stop, it stops by itself at once: as the first program in its container it would else work on for half a minute, while the next one waits for it", async () => {
  const other = await db.pool.connect();
  await other.query("SELECT pg_advisory_lock(7015004)"); // somebody is at work
  const job = Bun.spawn(["bun", "src/prepare.ts"], { env: { ...process.env, DATABASE_URL: url, MAIL_FROM: "" }, stdout: "pipe" });
  for await (const said of job.stdout.pipeThrough(new TextDecoderStream())) if (said.includes("Another one is at work")) job.kill("SIGTERM");
  await job.exited;
  expect([job.exitCode, job.signalCode]).toEqual([1, null]);
  other.release(true);
});

/** The site itself, on this database: what it says, and where it is once it answers. */
function start(at: string, more: Record<string, string>) {
  const env = { ...process.env, DATABASE_URL: url, HOST: "127.0.0.1", PORT: "0", PAGES: "tests", MOVED_FROM: "", BETTER_AUTH_SECRET: "only-for-this-test-0123456789abcdef", ...more };
  const site = Bun.spawn(["bun", join(at, "src/server.ts")], { env, stdout: "pipe", stderr: "pipe" });
  const said = { text: "" };
  for (const from of [site.stdout, site.stderr]) void (async () => { for await (const chunk of from.pipeThrough(new TextDecoderStream())) said.text += chunk; })();
  const until = async (what: RegExp, ms = 20_000) => { for (const end = Date.now() + ms; !what.test(said.text); await Bun.sleep(20)) if (Date.now() > end) throw new Error(`Not said: ${what}\n${said.text}`); return said.text.match(what)!; };
  return { said, until, stop: async () => (site.kill(), void (await site.exited)) };
}

test("a new version whose migration fails changes nothing, in no domain, while the one before answers; and it answers nobody itself until its own has run", async () => {
  const sites = { SITES: JSON.stringify({ "a.example": {}, "b.example": {} }), MAIL_FROM: "" };
  await db.pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public"); // the test above left it full
  const now = await version();
  // Two at once, as when the servers start the job again while it still runs: one does it all, then the other finds nothing to do.
  const both = await Promise.all([1, 2].map(() => prepare(sites, join(now, "src/prepare.ts"))));
  expect(both.map((p) => p.code)).toEqual([0, 0]);
  const [first, second] = both.sort((a, b) => a.said.indexOf("Another") - b.said.indexOf("Another"));
  expect(first!.said).toContain("b.example: 2 ready quizzes put in the database");
  expect(second!.said).toMatch(/^Another one is at work: waiting[^]*b.example: the database is up to date[^]*b.example: 2 ready quizzes are there already/);
  await db.pool.query(`INSERT INTO "a.example".site VALUES ('kept', 'yes')`);
  const whole = async () => (await db.pool.query(`SELECT table_schema AS part, table_name AS name, string_agg(column_name, ',' ORDER BY column_name) AS columns FROM information_schema.columns WHERE table_schema IN ('public', 'a.example', 'b.example') GROUP BY 1, 2 ORDER BY 1, 2`)).rows;
  const ready = async () => (await db.pool.query("SELECT count(*) AS n, sum(version) AS v FROM public.quiz")).rows;
  const before = [await whole(), await ready()];
  const old = start(now, sites), at = (await old.until(/is at (\S+)/))[1]!;
  const quizzes = async () => { const answer = await fetch(`${at}/api/quizzes`); return [answer.status, ((await answer.json()) as unknown[]).length]; };
  const shown = await quizzes();
  expect(shown).toEqual([200, expect.any(Number)]);

  // It runs well in both domains, and fails in the main part, the last one.
  const bad = await version("ALTER TABLE site ADD COLUMN more TEXT; DELETE FROM quiz; SELECT 1 / (CASE WHEN current_schema() = 'public' THEN 0 ELSE 1 END);");
  const failed = await prepare(sites, join(bad, "src/prepare.ts"));
  expect(failed.code).not.toBe(0);
  expect(failed.said).toContain("9999_next.sql: division by zero");
  expect([await whole(), await ready()]).toEqual(before);
  expect(await quizzes()).toEqual(shown);

  const good = await version("ALTER TABLE site ADD COLUMN more TEXT;");
  await old.stop();
  const fresh = start(good, sites);
  await fresh.until(/not ready for this version: waiting until src\/prepare.ts has run 9999_next.sql, a.example: 9999_next.sql, b.example: 9999_next.sql/);
  expect(fresh.said.text).not.toContain("The site is at");
  expect(await prepare(sites, join(good, "src/prepare.ts"))).toMatchObject({ code: 0, said: expect.stringContaining("a.example: 9999_next.sql") });
  await fresh.until(/The site is at/);
  await fresh.stop();
  // the version before starts on the newer tables: the way back
  const back = start(now, sites);
  await back.until(/The site is at/);
  await back.stop();
});
