/** The game's own music (docs/sounds.md): which tunes there are, and which comes next, so that nobody hears one again before the others of its kind. */

/** How long each goes on, in seconds; its file rings out a little longer. `think` and `alone-think` have parts of `PART` seconds: the time may be up at the end of any. */
export const TUNES = {
  lobby: { "lobby-1": 57.6, "lobby-2": 60, "lobby-3": 60 },
  rest: { "rest-1": 64 * 60 / 72, "rest-2": 64 * 60 / 76, "rest-3": 64 * 60 / 69, "rest-4": 64 * 60 / 74 },
  think: { "think-1": 32, "think-2": 32, "think-3": 32, "think-4": 32, "think-5": 32, "think-6": 32 },
  "alone-think": { "alone-think-1": 32, "alone-think-2": 32, "alone-think-3": 32, "alone-think-4": 32, "alone-think-5": 32 },
} satisfies Record<string, Record<string, number>>;
export type Kind = keyof typeof TUNES;
export const PART = 8;
export const lengthOf = (kind: Kind, name: string) => (TUNES[kind] as Record<string, number>)[name]!;

const KEY = "bq:heard"; // in this browser, so that the next game goes on with what was not heard in this one
function heard(): Partial<Record<Kind, string[]>> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
}
const coming = new Map<Kind, string>();
/** The one that comes next: known before it is played, so that its file is here by then. */
export function next(kind: Kind): string {
  const known = coming.get(kind);
  if (known) return known;
  const all = Object.keys(TUNES[kind]), before = [heard()[kind] ?? []].flat();
  const fresh = all.filter((name) => !before.includes(name)), from = fresh.length ? fresh : all.filter((name) => name !== before.at(-1));
  const one = from[Math.floor(Math.random() * from.length)]!;
  coming.set(kind, one);
  return one;
}
/** It is played now. */
export function take(kind: Kind): string {
  const name = next(kind), all = heard(), before = [all[kind] ?? []].flat();
  coming.delete(kind);
  localStorage.setItem(KEY, JSON.stringify({ ...all, [kind]: before.length >= Object.keys(TUNES[kind]).length ? [name] : [...before, name] }));
  return name;
}
