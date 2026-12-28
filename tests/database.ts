import { Database } from "bun:sqlite";
import { Quizzes } from "../src/worker/quizzes";

export const viewer = { id: "ana", name: "Ana", email: "ana@example.com", password: true, owner: true };

/** D1's part that is used here, over a real SQLite, with a moment between statements for someone else to act in. */
export async function table() {
  const db = new Database(":memory:");
  db.run("CREATE TABLE user (id TEXT PRIMARY KEY)");
  db.run(await Bun.file("migrations/0002_quizzes.sql").text());
  db.run(await Bun.file("migrations/0005_results.sql").text());
  db.run(await Bun.file("migrations/0007_search.sql").text());
  db.run(await Bun.file("migrations/0013_plays.sql").text());
  let meanwhile: { when: RegExp; act: () => Promise<unknown> } | null = null;
  const run = async <T>(sql: string, read: () => T): Promise<T> => {
    const other = meanwhile;
    if (!other?.when.test(sql)) return read();
    meanwhile = null;
    const done = read();
    await other.act();
    return done;
  };
  const prepare = (sql: string) => ({
    bind: (...values: any[]) => ({
      first: () => run(sql, () => db.query(sql).get(...values)),
      all: () => run(sql, () => ({ results: db.query(sql).all(...values) })),
      run: () => run(sql, () => ({ meta: { changes: db.query(sql).run(...values).changes } })),
    }),
  });
  // D1 counts the rows written; here a statement's own changes stand for them.
  const batch = async (some: { run: () => Promise<{ meta: { changes: number } }> }[]) => {
    const done = [];
    for (const one of some) { const { meta } = await one.run(); done.push({ meta: { ...meta, rows_written: meta.changes } }); }
    return done;
  };
  const d1 = { prepare: (sql: string) => ({ ...prepare(sql), ...prepare(sql).bind() }), batch } as unknown as D1Database;
  return { db, d1, quizzes: new Quizzes(d1, viewer), by: (id: string) => new Quizzes(d1, { ...viewer, id, owner: false }), right: (when: RegExp, act: () => Promise<unknown>) => void (meanwhile = { when, act }) };
}
