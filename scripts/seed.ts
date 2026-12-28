/**
 * Writes the ready quizzes (content/) as a migration: bun run seed
 * The first 12 are already on the site: what they are about is added to them there.
 */
import { Glob } from "bun";
import { quizProblems } from "../src/shared/check";
import { quizSchema } from "../src/shared/quiz";

const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;
const files = [...new Glob("*.json").scanSync("content")].sort();
const rows: string[] = [];
for (const file of files) {
  const quiz = quizSchema.parse(await Bun.file(`content/${file}`).json());
  const problems = quizProblems(quiz);
  if (problems.length) throw new Error(`${file}: ${JSON.stringify(problems)}`);
  const id = file.replace(/^\d+-|\.json$/g, "");
  // Only what is new is added: the questions there may have been edited, and have ids of their own.
  rows.push(`UPDATE quiz SET data = json_set(data, '$.theme', ${quote(quiz.theme!)}, '$.keywords', json(${quote(JSON.stringify(quiz.keywords))})) WHERE id = ${quote(id)} AND owner_id IS NULL;`);
}
await Bun.write("migrations/0005_ready_quizzes.sql", `-- Made by scripts/seed.ts from content/\n${rows.join("\n")}\n`);
console.log(`${rows.length} quizzes`);
