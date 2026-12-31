/**
 * EBIBLIA_QUIZZES, the setting with the questions of ebiblia.pro (see ebiblia.ts), and the two files it is made from: questions.jsonl, a question to a line, and quizzes.json.
 *   bun scripts/quizzes/pack.ts <folder>            writes the setting out, for a pipe into where the site's keys are kept
 *   bun scripts/quizzes/pack.ts <folder> --open     makes the files from the setting, to change them. Keep them out of this repository.
 */
import { composeEbiblia, pack, second } from "./ebiblia";

const [folder, open] = process.argv.slice(2);
if (!folder) throw new Error("Which folder?");
const files = [`${folder}/questions.jsonl`, `${folder}/quizzes.json`] as const;
if (open) {
  const { questions, plans } = second();
  if (!questions.length) throw new Error("EBIBLIA_QUIZZES is not set");
  await Bun.write(files[0], `${questions.map((q) => JSON.stringify(q)).join("\n")}\n`);
  await Bun.write(files[1], `[\n${plans.map((p) => JSON.stringify(p)).join(",\n")}\n]\n`);
  console.log(`${questions.length} questions and ${plans.length} quizzes are in ${folder}`);
} else {
  const questions = (await Bun.file(files[0]).text()).trim().split("\n").map((l) => JSON.parse(l)), plans = await Bun.file(files[1]).json();
  composeEbiblia({ questions, plans }); // one that doesn't fit stops here
  process.stdout.write(pack({ questions, plans }));
}
