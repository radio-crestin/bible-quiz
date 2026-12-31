import { LIMITS } from "./limits";
import type { Question } from "./quiz";
import { type Lang, type Text, filled, pick } from "./text";

/**
 * Questions whose answer the players write themselves: a number, where the closer one earns more, or a text.
 * Their options are not shown to pick from: they are the right answers. A number has one of them; a text as many ways to say it as its maker wrote.
 */
export const TYPED = ["number", "text"] as const;
export type Typed = (typeof TYPED)[number];

const GROUPED = /^[1-9]\d{0,2}([.,\s])\d{3}(?:\1\d{3})*$/; // 1.000, 1,000 or 1 000, as people write it in either language
/** The number that somebody wrote, or null: 40, 3,5 or 3.5, 600 000. None is below zero: a phone's keys for numbers have no minus. */
export function numberIn(said: string): number | null {
  const clean = said.trim(), plain = GROUPED.test(clean) ? clean.replace(/\D/g, "") : clean.replace(",", ".");
  return /^\d{1,12}(\.\d{1,6})?$/.test(plain) ? Number(plain) : null;
}

/** 1948 is mostly a year: only longer numbers are cut in groups. */
export const numberSaid = (n: number, lang: Lang) => n.toLocaleString(lang === "ro" ? "ro-RO" : "en-GB", { useGrouping: n >= 10_000, maximumFractionDigits: 6 });

/** A text as it is compared: its letters and digits alone, whatever its capitals, accents, punctuation and spaces, and without the English article before it. */
export const bare = (said: string) => said.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/^(?:the|an?) (?=.)/, "");

/** What can be sent as an answer to such a question. */
export const canSay = (typed: Typed, said: string) => said.length <= LIMITS.option && (typed === "number" ? numberIn(said) !== null : bare(said) !== "");

type Asked = Pick<Question, "typed" | "options">;
/** The right number, or null where there is none yet. */
export const numberOf = ({ options }: Pick<Asked, "options">) => { const [only, ...more] = options.filter((o) => filled(o.text)); return only && !more.length ? numberIn(pick(only.text, "ro")) : null; };

/** From how far off a number earns nothing: half of the right one, and 5 for a small one, where a guess is soon off by as much. */
export const reach = (right: number) => Math.max(5, right / 2);

/** How good an answer is, from 1, the right one, down to 0. In between is only a number that is close. */
export function goodness(q: Asked, said: string): number {
  if (q.typed === "text") {
    const words = bare(said);
    return words && q.options.some((o) => [o.text.ro, o.text.en].some((right) => bare(right) === words)) ? 1 : 0;
  }
  const [right, is] = [numberOf(q), numberIn(said)];
  if (right === null || is === null) return 0;
  return Math.max(0, 1 - Math.abs(is - right) / reach(right));
}

/** What a number earns: all the points when it is the right one, else less the further it is. How fast it came changes nothing, or a quick guess would beat a closer one. */
export const pointsClose = (full: number, good: number) => (good === 1 ? full : good > 0 && full > 0 ? Math.min(full - 1, Math.max(1, Math.round(full * good))) : 0);

/** What the answers are counted by, once the question is over, as nobody is shown what somebody else wrote. */
export const KINDS_OF = { number: ["exact", "close", "far"], text: ["exact", "far"] } as const satisfies Record<Typed, readonly string[]>;
/** Which of them an answer is, by its goodness. */
export const kindOf = (typed: Typed, good: number) => (good === 1 ? 0 : good > 0 ? 1 : KINDS_OF[typed].length - 1);

/** A right answer as the pages show it. */
export const answerSaid = (typed: Typed | undefined, text: Text, lang: Lang) => { const said = pick(text, lang), n = typed === "number" ? numberIn(said) : null; return n === null ? said : numberSaid(n, lang); };
