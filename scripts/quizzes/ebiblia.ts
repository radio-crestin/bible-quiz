/**
 * The ready quizzes made from the questions of ebiblia.pro that Resurse Creștine doesn't have.
 * Its makers let our site use them, but not everybody, so they are not in this repository. The site has them in the setting EBIBLIA_QUIZZES,
 * which is kept with its keys; without it, all else works. `pack.ts` makes the setting from its two files, and the files from the setting.
 */
import { EBIBLIA, type THEMES } from "../../src/shared/limits";
import { quizSchema } from "../../src/shared/quiz";
import type { Text } from "../../src/shared/text";
import { type Done, type Made, type Ready, inOrder, slide } from "./compose";

/** One quiz, as it is planned: chosen by hand, each question in one of them. Its questions stand as in the Bible, whatever their order here. */
export interface Plan { id: string; theme: (typeof THEMES)[number]; title: Text; about: Text; description: Text; keywords: Text[]; questions: string[] }
export interface Second { questions: Ready[]; plans: Plan[] }

export const pack = (second: Second) => Buffer.from(Bun.gzipSync(Buffer.from(JSON.stringify(second)), { level: 9 })).toString("base64");

/** What the setting holds; nothing without one, or with one that can't be read: the log says so, never what is in it, and the site goes on without them. */
export function second(packed = process.env.EBIBLIA_QUIZZES?.trim()): Second {
  if (!packed) return { questions: [], plans: [] };
  try {
    return JSON.parse(Buffer.from(Bun.gunzipSync(Buffer.from(packed, "base64"))).toString());
  } catch {
    console.warn("EBIBLIA_QUIZZES can't be read, so no quizzes of ebiblia.pro come from it: pack.ts, beside ebiblia.ts, makes it, one line");
    return { questions: [], plans: [] };
  }
}

export function composeEbiblia({ questions: all, plans }: Second): Made[] {
  const by = new Map(all.map((q) => [q.id, q as Done]));
  return plans.map(({ id, theme, title, about, description, keywords, questions }) => {
    const asked = inOrder(questions.map((q) => by.get(q) ?? fail(`${id} asks for ${q}, which is not among the questions`)));
    const quiz = quizSchema.parse({ title, theme, about, description, keywords, source: EBIBLIA, slides: asked.map(slide) });
    return { id, questions: asked.map((q) => q.id), quiz };
  });
}
const fail = (why: string): never => { throw new Error(why); };

export const ebiblia = async () => composeEbiblia(second());
