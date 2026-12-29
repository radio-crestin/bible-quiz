/**
 * Writes the ready quizzes (content/*.json) as a new migration: bun run seed 0008_more_quizzes
 * New ones go in; those from an earlier migration are brought up to date, but one that the site's owner has changed or deleted stays as they left it.
 */
import { Glob } from "bun";
import { quizProblems } from "../src/shared/check";
import { quizSchema } from "../src/shared/quiz";

const name = Bun.argv[2];
if (!name || !/^\d{4}_\w+$/.test(name)) throw new Error("bun run seed 0008_more_quizzes: the migration's number, and what it brings");
const file = Bun.file(`migrations/${name}.sql`);
if (await file.exists()) throw new Error(`${file.name} is there already: the site runs each migration once, so a change needs a new one`);

const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;
const files = [...new Glob("*.json").scanSync("content")].sort();
const before = (await Promise.all([...new Glob("*.sql").scanSync("migrations")].map((m) => Bun.file(`migrations/${m}`).text()))).join("\n");
const rows: string[] = [];
for (const [position, from] of files.entries()) {
  const quiz = quizSchema.parse(await Bun.file(`content/${from}`).json());
  const problems = quizProblems(quiz);
  if (problems.length) throw new Error(`${from}: ${JSON.stringify(problems)}`);
  const id = from.replace(/^\d+-|\.json$/g, "");
  const questions = quiz.slides.filter((s) => s.type === "question").length;
  const data = quote(JSON.stringify(quiz));
  if (before.includes(`VALUES (${quote(id)}, NULL,`)) {
    rows.push(`UPDATE quiz SET position = ${position + 1}, questions = ${questions}, data = ${data}, version = version + 1 WHERE id = ${quote(id)} AND updated_at = 0;`);
    // Results of other questions are not to be compared with new ones.
    const same = `quiz_id = (SELECT id FROM quiz WHERE id = ${quote(id)} AND updated_at = 0)`;
    if (!before.includes(data)) rows.push(`DELETE FROM result WHERE ${same};`, `UPDATE play SET ended = 0, score = 0 WHERE ${same};`);
  } else rows.push(
    `INSERT INTO quiz (id, owner_id, public, position, version, questions, data, created_at, updated_at)\nVALUES (${quote(id)}, NULL, 1, ${position + 1}, 1, ${questions}, ${data}, 0, 0);`,
  );
}
await Bun.write(file, `-- Made by scripts/seed.ts from content/*.json\n${rows.join("\n")}\n`);
console.log(`${rows.length} quizzes`);
