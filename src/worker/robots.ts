import { robotName } from "../shared/names";
import { ROBOT } from "../shared/protocol";
import type { Slide } from "../shared/quiz";
import { type Lang, pick } from "../shared/text";
import { goodness, numberOf, reach } from "../shared/typed";
import type { Answer, Player } from "./game";
import { newSecret, secretHash } from "./hashes";

/**
 * Players that the site plays itself, with somebody who would otherwise be alone. Everybody sees what they are:
 * each one's name begins with the word, a small robot stands beside it, and they are never on a leaderboard.
 */
const FEWEST = 2;
const MOST = 4;
const NUMBERS = 60;
const between = (least: number, most: number) => least + Math.random() * (most - least);
const oneOf = (some: number[]) => some[Math.floor(Math.random() * some.length)]!;

/** A few of them, or so many. `robot`: how often it is right, so some are easy to beat and some are not. Their names are in `langs`, the languages of whoever they play with, and none is `taken`. */
export function someRobots(many = Math.floor(between(FEWEST, MOST + 1)), langs?: readonly Lang[], taken: (name: string) => boolean = () => false): (Pick<Player, "id" | "name" | "secret"> & { robot: number })[] {
  const numbers = new Set<number>(), names = new Map<string, string>(); // by their first letters, as a narrow column says only "Robot A."
  while (numbers.size < many) numbers.add(Math.floor(between(1, NUMBERS + 1)));
  while (names.size < many) {
    const name = robotName(langs?.includes("ro") === false ? "en" : "ro");
    if (!taken(name)) names.set(name["Robot ".length]!, name);
  }
  // Nobody has the secret, so nobody can come in as one.
  return [...numbers].map((n, i) => ({ id: `${ROBOT}${n}`, name: [...names.values()][i]!, secret: secretHash(newSecret()), robot: between(0.35, 0.85) }));
}

/** What a robot answers: after a tenth of the question's time at the earliest, and well before its end. */
export function robotAnswer(robot: number, question: Extract<Slide, { type: "question" }>, seconds: number): Answer {
  const { options, typed } = question;
  const ms = Math.round(seconds * 1000 * between(0.1, 0.7));
  if (typed) {
    const said = (said: string) => ({ choice: [], said, good: goodness(question, said), ms });
    if (typed === "text") return said(Math.random() < robot ? pick(options[0]!.text, "ro") : "?"); // nobody is shown what it is
    const right = numberOf({ options }) ?? 0, off = Math.random() < robot ? 0 : Math.max(1, Math.round(reach(right) * between(0.1, 1.2)));
    return said(String(off <= right && Math.random() < 0.5 ? right - off : right + off));
  }
  const those = (correct: boolean) => options.flatMap((o, i) => (Boolean(o.correct) === correct ? [i] : []));
  const [right, wrong] = [those(true), those(false)];
  // Where every option is right, a mistake is to pick only one of them.
  return { choice: Math.random() < robot ? right : [oneOf(wrong.length ? wrong : right)], ms };
}
