/** Writes the ready quizzes (content/*.json) as a migration: bun run seed */
import { Glob } from "bun";
import { quizProblems } from "../src/shared/check";
import { quizSchema } from "../src/shared/quiz";

const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;
const files = [...new Glob("*.json").scanSync("content")].sort();
const rows: string[] = [];
for (const [position, file] of files.entries()) {
  const quiz = quizSchema.parse(await Bun.file(`content/${file}`).json());
  const problems = quizProblems(quiz);
  if (problems.length) throw new Error(`${file}: ${JSON.stringify(problems)}`);
  const id = file.replace(/^\d+-|\.json$/g, "");
  const questions = quiz.slides.filter((s) => s.type === "question").length;
  rows.push(
    `INSERT INTO quiz (id, owner_id, public, position, version, questions, data, created_at, updated_at)\nVALUES (${quote(id)}, NULL, 1, ${position + 1}, 1, ${questions}, ${quote(JSON.stringify(quiz))}, 0, 0);`,
  );
}
await Bun.write("migrations/0003_ready_quizzes.sql", `-- Made by scripts/seed.ts from content/*.json\n${rows.join("\n")}\n`);
console.log(`${rows.length} quizzes`);
