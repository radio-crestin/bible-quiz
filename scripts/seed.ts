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
  const ids = quiz.slides.map((slide, i) => (slide.type === "question" ? `, '$.slides[${i}].id', ${quote(slide.id!)}` : "")).join("");
  const whole = quote(id);
  rows.push(`UPDATE quiz SET data = json_set(data, '$.theme', ${quote(quiz.theme!)}, '$.keywords', json(${quote(JSON.stringify(quiz.keywords))})) WHERE id = ${whole} AND owner_id IS NULL;`);
  // By place, so only where nobody edited the slides since; and an id only where there is none.
  rows.push(`UPDATE quiz SET data = json_insert(data${ids}) WHERE id = ${whole} AND owner_id IS NULL AND version = 1;`);
  // Asked in another of these quizzes too, in other words: now it is one question, the other quiz's.
  quiz.slides.forEach((slide, i) => {
    if (slide.type === "question" && slide.id !== `${id}-${i + 1}`)
      rows.push(`UPDATE quiz SET data = json_set(data, '$.slides[${i}]', json(${quote(JSON.stringify(slide))})) WHERE id = ${whole} AND owner_id IS NULL AND version = 1;`);
  });
}
await Bun.write("migrations/0005_ready_quizzes.sql", `-- Made by scripts/seed.ts from content/\n${rows.join("\n")}\n`);
console.log(`${files.length} quizzes`);
