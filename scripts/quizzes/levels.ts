/** What the site thinks of each ready question before anybody has answered it: which part of the Bible it is from, and how hard it is (content/resurse-crestine/levels.txt, each one read and judged by an AI in 2027). */
import { type Part, partOf } from "../../src/shared/parts";
import type { Level, QuestionRank } from "../../src/worker/ranks";
import type { Ready } from "../../src/worker/shelf";
import { CONTENT } from "./compose";

/** A line for each question: its id, its level, and its part where it has no verse that says so. */
export async function levels(): Promise<Map<string, { level: Level; part?: Part }>> {
  const lines = (await Bun.file(`${CONTENT}/resurse-crestine/levels.txt`).text()).trim().split("\n");
  return new Map(lines.map((line) => { const [id, level, part] = line.split(" "); return [id!, { level: Number(level) as Level, part: part as Part | undefined }]; }));
}

const MEDIUM: Level = 2;
/** Of every question in these quizzes, once. Those of ebiblia.pro are medium until people have answered them. */
export async function ranksOf(ready: Ready[]): Promise<QuestionRank[]> {
  const known = await levels(), all = new Map<string, QuestionRank>();
  for (const { quiz } of ready) for (const slide of quiz.slides) {
    if (slide.type !== "question" || !slide.id || all.has(slide.id)) continue;
    const its = known.get(slide.id);
    all.set(slide.id, { question: slide.id, part: partOf(slide.reference) ?? its?.part ?? null, level: its?.level ?? MEDIUM });
  }
  return [...all.values()];
}
