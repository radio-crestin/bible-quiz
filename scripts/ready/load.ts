/** All the ready quizzes: those of content/*.json, then those made from the questions of Resurse Creștine, and the general ones. */
import { Glob } from "bun";
import { quizProblems } from "../../src/shared/check";
import { quizSchema } from "../../src/shared/quiz";
import type { Ready } from "../../src/worker/shelf";
import { collection, compose } from "./compose";
import { general } from "./general";

const FOLDER = `${import.meta.dir}/../../content`;

export async function first(): Promise<Ready[]> {
  const files = [...new Glob("*.json").scanSync(FOLDER)].sort();
  return Promise.all(files.map(async (file) => {
    const quiz = quizSchema.parse(await Bun.file(`${FOLDER}/${file}`).json());
    if (quizProblems(quiz).length) throw new Error(`content/${file} is not a whole quiz: ${JSON.stringify(quizProblems(quiz))}`);
    return { id: file.replace(/^\d+-|\.json$/g, ""), quiz, first: true };
  }));
}

export async function everyReady(): Promise<Ready[]> {
  const all = await collection();
  return [...(await first()), ...compose(all).map(({ id, quiz }) => ({ id, quiz })), ...general(all)];
}
