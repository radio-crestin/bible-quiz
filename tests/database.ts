import type { Database } from "../src/host/db";
import { freshDatabase } from "../src/host/testing";
import { Quizzes } from "../src/worker/quizzes";

export const viewer = { id: "ana", name: "Ana", email: "ana@example.com", onTop: null, password: true, owner: true };
export const person = (id: string) => `('${id}', '', '${id}@example.com', true, now(), now())`;

/** A new PostgreSQL database with the site's own tables and a few people, and a moment between statements for someone else to act in. */
export async function table(people = ["ana", "dan", "olga"]) {
  const { db: d1 } = await freshDatabase("migrations");
  await d1.pool.query(`INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ${people.map(person).join()}`);
  let meanwhile: { when: RegExp; act: () => Promise<unknown> } | null = null;
  const batch = d1.batch.bind(d1) as Database["batch"];
  d1.batch = async (statements) => {
    const other = meanwhile;
    if (!other || !statements.some((s) => other.when.test(s.sql))) return batch(statements);
    meanwhile = null;
    const done = await batch(statements);
    await other.act();
    return done as never;
  };
  /** The tests' own look into the tables. */
  const query = <T = any>(sql: string) => ({
    get: async (...values: unknown[]) => d1.prepare(sql).bind(...values).first<T>(),
    all: async (...values: unknown[]) => (await d1.prepare(sql).bind(...values).all<T>()).results,
    run: async (...values: unknown[]) => void (await d1.prepare(sql).bind(...values).run()),
  });
  const db = { query, run: (sql: string) => d1.pool.query(sql) };
  return { db, d1, quizzes: new Quizzes(d1, viewer), by: (id: string) => new Quizzes(d1, { ...viewer, id, owner: false }), right: (when: RegExp, act: () => Promise<unknown>) => void (meanwhile = { when, act }) };
}
