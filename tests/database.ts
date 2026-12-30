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
  /** Whether the other one's moment has come: after the read, or the whole write, in which the site said this. */
  const said = (text: string) => Boolean(meanwhile && new RegExp(meanwhile.when, "i").test(text.replace(/"(\w+)"\.(?=")|"/g, "")));
  const now = async () => { const { act } = meanwhile!; meanwhile = null; await act(); };
  const ask = d1.pool.query.bind(d1.pool) as (...given: any[]) => Promise<unknown>;
  d1.pool.query = (async (...given: any[]) => {
    const done = await ask(...given);
    if (said(given[0].text ?? given[0])) await now();
    return done;
  }) as never;
  const write = d1.write.bind(d1);
  d1.write = async (work) => {
    let come = false;
    const done = await write((orm) => work(new Proxy(orm, { get: (of, name) => {
      const what = Reflect.get(of, name);
      if (typeof what !== "function") return what;
      if (said(String(name))) come = true;
      return what.bind(of);
    } })));
    if (come) await now();
    return done;
  };
  /** The tests' own look into the tables. */
  const query = <T = any>(sql: string) => ({
    get: async (...values: unknown[]) => d1.prepare(sql).bind(...values).first<T>(),
    all: async (...values: unknown[]) => (await d1.prepare(sql).bind(...values).all<T>()).results,
    run: async (...values: unknown[]) => void (await d1.prepare(sql).bind(...values).run()),
  });
  const db = { query, run: (sql: string) => d1.pool.query(sql) };
  return { db, d1: d1 as Database, quizzes: new Quizzes(d1, viewer), by: (id: string) => new Quizzes(d1, { ...viewer, id, owner: false }), right: (when: RegExp, act: () => Promise<unknown>) => void (meanwhile = { when, act }) };
}
