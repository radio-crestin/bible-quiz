/**
 * The ready quizzes made from the questions of ebiblia.pro that Resurse Creștine doesn't have (content/ebiblia/questions.jsonl).
 * Which question stands in which quiz was chosen by hand: content/ebiblia/quizzes.json. Each is in one of them.
 */
import { EBIBLIA, type THEMES } from "../../src/shared/limits";
import { quizSchema } from "../../src/shared/quiz";
import type { Text } from "../../src/shared/text";
import { CONTENT, type Done, type Made, type Ready, collection, inOrder, slide } from "./compose";

/** One quiz, as it is planned. Its questions stand as in the Bible, whatever their order here. */
export interface Plan { id: string; theme: (typeof THEMES)[number]; title: Text; about: Text; description: Text; keywords: Text[]; questions: string[] }

export const plans = async (): Promise<Plan[]> => Bun.file(`${CONTENT}/ebiblia/quizzes.json`).json();

export function composeEbiblia(all: Ready[], some: Plan[]): Made[] {
  const by = new Map(all.map((q) => [q.id, q as Done]));
  return some.map(({ id, theme, title, about, description, keywords, questions }) => {
    const asked = inOrder(questions.map((q) => by.get(q) ?? fail(`${id} asks for ${q}, which is not in questions.jsonl`)));
    const quiz = quizSchema.parse({ title, theme, about, description, keywords, source: EBIBLIA, slides: asked.map(slide) });
    return { id, questions: asked.map((q) => q.id), quiz };
  });
}
const fail = (why: string): never => { throw new Error(why); };

export const ebiblia = async () => composeEbiblia(await collection("ebiblia"), await plans());
