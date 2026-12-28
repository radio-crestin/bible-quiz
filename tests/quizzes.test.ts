import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { quizProblems } from "../src/shared/check";
import { quizSchema } from "../src/shared/quiz";
import { Quizzes, Refused } from "../src/worker/quizzes";

const viewer = { id: "ana", name: "Ana", email: "ana@example.com", password: true, owner: true };
const t = (s: string) => ({ ro: s, en: s });
const quiz = (title: string, slides: unknown[] = [{ type: "question", text: t("?"), options: [{ text: t("a"), correct: true }, { text: t("b") }] }]) => ({ title: t(title), slides });

/** D1's part that is used here, over a real SQLite, with a moment between statements for someone else to act in. */
async function table() {
  const db = new Database(":memory:");
  db.run("CREATE TABLE user (id TEXT PRIMARY KEY)");
  db.run(await Bun.file("migrations/0002_quizzes.sql").text());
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
      run: () => run(sql, () => ({ meta: { changes: db.query(sql).run(...values).changes } })),
    }),
  });
  return { quizzes: new Quizzes({ prepare } as unknown as D1Database, viewer), right: (when: RegExp, act: () => Promise<unknown>) => void (meanwhile = { when, act }) };
}

test("a save answers with what it wrote, not with what someone else wrote right after it", async () => {
  const { quizzes, right } = await table();
  const { id } = await quizzes.create(quiz("First"));
  right(/^UPDATE/, () => quizzes.update(id, 2, quiz("Theirs")));
  expect(await quizzes.update(id, 1, quiz("Mine"))).toMatchObject({ version: 2, quiz: { title: t("Mine") } });
  expect(await quizzes.get(id)).toMatchObject({ version: 3, quiz: { title: t("Theirs") } });
});

test("a quiz made public is a new version, so an unfinished one saved meanwhile cannot slip into the list", async () => {
  const { quizzes, right } = await table();
  const { id } = await quizzes.create(quiz("First"));
  right(/^SELECT/, () => quizzes.publish(id, true));
  expect(await quizzes.update(id, 1, quiz("Empty", [])).catch((e) => e)).toBeInstanceOf(Refused);
  expect(await quizzes.get(id)).toMatchObject({ version: 2, public: true, problems: [] });
});

test("the ready quizzes online are those in content/, but for one the site's owner has changed or deleted", async () => {
  const db = new Database(":memory:");
  const migrations = readdirSync("migrations").sort();
  for (const file of migrations) {
    if (file.startsWith("0004")) db.run("UPDATE quiz SET data = '{\"mine\":1}', updated_at = 5 WHERE id = 'exodus'; DELETE FROM quiz WHERE id = 'prophets'");
    db.exec(await Bun.file(`migrations/${file}`).text());
  }
  const online = Object.fromEntries(db.query<{ id: string; data: string }, []>("SELECT id, data FROM quiz WHERE public = 1").all().map((r) => [r.id, JSON.parse(r.data)]));
  expect(online.exodus).toEqual({ mine: 1 });
  expect(online).not.toHaveProperty("prophets");
  for (const file of readdirSync("content")) {
    const id = file.replace(/^\d+-|\.json$/g, "");
    if (id === "exodus" || id === "prophets") continue;
    const quiz = quizSchema.parse(await Bun.file(`content/${file}`).json());
    // The same, with each question's lasting id: the one in the file, or its quiz and place (migrations/0009_reports.sql).
    expect(online[id]).toEqual({ ...quiz, slides: quiz.slides.map((s, n) => (s.type === "question" ? { id: `${id}-${n + 1}`, ...s } : s)) });
    expect(quizProblems(quiz)).toEqual([]);
  }
});
