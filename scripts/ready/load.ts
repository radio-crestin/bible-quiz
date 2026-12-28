/**
 * Puts the quizzes made from the questions of Resurse Creștine into the database: bun scripts/ready/load.ts --local | --remote
 * Run by `bun run dev` and `bun run deploy`. It does something only when the quizzes are not the ones it put there last.
 * A quiz that the site's owner has changed since stays as they made it.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { wrangler } from "../wrangler";
import { type Made, collection, compose } from "./compose";

const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;
const mark = (made: Made[]) => new Bun.CryptoHasher("sha256").update(JSON.stringify(made)).digest("hex").slice(0, 16);

/** Those no longer made go, a stretch of ids at a time: one statement may have 100 KB. */
function gone(made: Made[], each = 500): string[] {
  const ids = made.map((m) => m.id).sort();
  return Array.from({ length: Math.max(1, Math.ceil(ids.length / each)) }, (_, k) => {
    const [first, next] = [k ? ids[k * each] : null, ids[(k + 1) * each]];
    return `DELETE FROM quiz WHERE id LIKE 'rc-%' AND owner_id IS NULL AND version = 1${first ? ` AND id >= ${quote(first)}` : ""}${next ? ` AND id < ${quote(next)}` : ""} AND id NOT IN (${ids.slice(k * each, (k + 1) * each).map(quote).join(",")});`;
  });
}

export function sql(made: Made[], now = Date.now()): string {
  return [
    ...gone(made),
    ...made.map(({ id, quiz }, i) =>
      `INSERT INTO quiz (id, public, position, questions, data, created_at, updated_at) SELECT ${quote(id)}, 1, ${100 + i}, ${quiz.slides.length}, ${quote(JSON.stringify(quiz))}, ${now}, ${now} WHERE NOT EXISTS (SELECT 1 FROM site WHERE key = ${quote(`deleted:${id}`)})`
      + " ON CONFLICT (id) DO UPDATE SET position = excluded.position, questions = excluded.questions, data = excluded.data, updated_at = excluded.updated_at WHERE quiz.version = 1 AND quiz.owner_id IS NULL AND (quiz.data <> excluded.data OR quiz.position <> excluded.position);"),
    `INSERT INTO site (key, value) VALUES ('ready', ${quote(mark(made))}) ON CONFLICT (key) DO UPDATE SET value = excluded.value;`,
  ].join("\n");
}

if (import.meta.main) {
  const where = process.argv.includes("--remote") ? "--remote" : "--local";
  const run = async (...args: string[]) => {
    const { ok, out } = await wrangler(["d1", "execute", "DB", where, "--yes", "--json", ...args], { quiet: true });
    if (!ok) throw new Error(`The ready quizzes could not be put in the database\n${out}`);
    return out;
  };
  const made = compose(await collection());
  if ((await run("--command", "SELECT value FROM site WHERE key = 'ready'")).includes(`"${mark(made)}"`)) console.log(`${made.length} ready quizzes are there already`);
  else {
    const folder = await mkdtemp(join(tmpdir(), "ready-quizzes-"));
    try {
      await Bun.write(join(folder, "ready.sql"), sql(made));
      await run("--file", join(folder, "ready.sql"));
    } finally {
      await rm(folder, { recursive: true });
    }
    console.log(`${made.length} ready quizzes put in the database`);
  }
}
