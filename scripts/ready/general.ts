/**
 * The general quizzes: about nothing in particular, each game with other questions from all the ready ones (src/worker/random.ts).
 * What is kept here is a sample, always the same: how many questions a game has, and what an assistant reads.
 */
import { RESURSE_CRESTINE } from "../../src/shared/limits";
import { type Quiz, quizSchema } from "../../src/shared/quiz";
import { type Ready, chance, slide, whole } from "./compose";

const GENERAL = [
  { id: "quick", count: 10, title: { ro: "Zece întrebări la întâmplare", en: "Ten random questions" } },
  { id: "mixed", count: 15, title: { ro: "Câte puțin din toată Biblia", en: "A little of the whole Bible" } },
  { id: "long", count: 25, title: { ro: "Marea provocare biblică", en: "The big Bible challenge" } },
  { id: "marathon", count: 40, title: { ro: "Maratonul biblic", en: "The Bible marathon" } },
];

export function general(all: Ready[]): { id: string; quiz: Quiz }[] {
  const some = whole(all);
  return GENERAL.map(({ id, count, title }) => ({
    id: `rc-general-${id}`,
    quiz: quizSchema.parse({
      title, theme: "general", source: RESURSE_CRESTINE,
      description: { ro: `${count}${count >= 20 ? " de" : ""} întrebări din toată Biblia, altele la fiecare joc.`, en: `${count} questions from the whole Bible, different ones in each game.` },
      keywords: [{ ro: "Din toată Biblia", en: "From the whole Bible" }, { ro: "La întâmplare", en: "Random" }],
      slides: some.map((q) => ({ q, at: chance(`${id} ${q.id}`) })).sort((a, b) => a.at - b.at).slice(0, count).map(({ q }) => slide(q)),
    }),
  }));
}
