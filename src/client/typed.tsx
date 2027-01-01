import type { ComponentChildren } from "preact";
import { useEffect, useId, useRef, useState } from "preact/hooks";
import type { Question } from "../shared/quiz";
import type { Result, View } from "../shared/protocol";
import { type Lang, type Text, filled, pick } from "../shared/text";
import { KINDS_OF, TYPED, type Typed, answerSaid, bare, canSay, goodness, numberIn, numberOf, numberSaid, pointsClose, reach } from "../shared/typed";
import { LIMITS } from "../shared/limits";
import { serverNow } from "./live";
import { Icon } from "./ui";
import { counted, lang, num, t } from "./words";
import { fill } from "./words-look";

const LAST_MS = 150; // what is written but not sent goes by itself so long before the time is up

/** Where a player writes the answer: right under the question, as a phone's keys cover the lower half. `until`: when the time is up (server time), and what is written then is sent as it is; 0 for no clock. `free`: for no points. */
export function Write({ typed, until = 0, live = true, free, onSend }: { typed: Typed; until?: number; live?: boolean; free?: boolean; onSend: (said: string) => void }) {
  const [said, setSaid] = useState(""), [tried, setTried] = useState(false), field = useRef<HTMLInputElement>(null), why = useId();
  const good = canSay(typed, said), wrong = typed === "number" && !good && (tried || /[^\d.,\s]/.test(said)) && said.trim() !== "";
  const send = () => (good && live ? onSend(said.trim()) : (setTried(true), field.current?.focus()));
  const last = useRef(send);
  last.current = () => void (good && live && onSend(said.trim()));
  useEffect(() => field.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    if (!until) return;
    const timer = setTimeout(() => last.current(), Math.max(0, until - serverNow() - LAST_MS));
    return () => clearTimeout(timer);
  }, [until]);
  const label = typed === "number" ? t.writeNumber : t.writeText;
  return (
    <form class="write-it" onSubmit={(e) => (e.preventDefault(), send())}>
      <input ref={field} type="text" value={said} inputMode={typed === "number" ? "decimal" : "text"} maxLength={typed === "number" ? 20 : LIMITS.option} aria-label={label} placeholder={label} aria-invalid={wrong} aria-describedby={why}
        autoComplete="off" autoCorrect="off" spellcheck={false} enterKeyHint="send" onInput={(e) => setSaid(e.currentTarget.value)} />
      <button type="submit" class="btn go" disabled={!good || !live}>{t.send}</button>
      <p id={why} class="write-why" role="status">{wrong ? t.onlyNumber : typed === "number" && !free ? t.closerMore : ""}</p>
    </form>
  );
}

/** What this player wrote, or the right answer: as large as an option is. */
const Said = ({ look, label, of, also, children }: { look: string; label?: string; of: string; also?: string; children?: ComponentChildren }) => (
  <div class={`tile typed-tile ${look}`}>{label && <small>{label}</small>}<span class="tile-text">{of}{also && <i> {also}</i>}</span>{children}</div>
);

/** The other forms of a right text, where there are some that a reader would not take for the first one. */
const others = (typed: Typed, right: Text[], l: Lang) => {
  const first = bare(pick(right[0]!, l));
  return typed === "number" ? [] : [...new Map(right.slice(1).map((r) => [bare(pick(r, l)), pick(r, l)])).entries()].flatMap(([key, said]) => (key === first ? [] : [said]));
};

/** The right answer, once it is told, with its other forms after it. `large`: on the big screen, which has no answer of its own beside it. */
export function RightOne({ typed, right, large }: { typed: Typed; right: Text[]; large?: boolean }) {
  const l = lang.value, more = right.length ? others(typed, right, l) : [];
  if (!right.length) return null;
  return <Said look="right" label={large ? undefined : t.rightText} of={answerSaid(typed, right[0]!, l)} also={more.length ? `${t.orElse} ${more.join(", ")}` : undefined}><i class="shock" /><span class="tick pop"><Icon name="check" /></span></Said>;
}

/** The answer's place, for a player whose question asks them to write it: what they sent, then the right one and theirs beside it, unless it was right. Called, and not put there as a part: these are two cells of a grid, which the app has to see. */
export function Told({ typed, right, said, result }: { typed: Typed; right: Text[]; said?: string; result: Pick<Result, "right" | "close"> }) {
  return (
    <>
      <RightOne typed={typed} right={right} />
      {said !== undefined && !result.right && <Said look={result.close ? "own almost" : "own"} label={t.yourAnswer} of={mineSaid(typed, said)}>{result.close ? <span class="oops almost pop" aria-hidden="true">≈</span> : <span class="oops pop"><Icon name="close" /><span class="spoken">{t.notRight}</span></span>}</Said>}
    </>
  );
}
export const Sent = ({ typed, said }: { typed: Typed; said: string }) => <Said look="mine" label={t.yourAnswer} of={mineSaid(typed, said)} />;
const mineSaid = (typed: Typed, said: string) => answerSaid(typed, { ro: said, en: said }, lang.value);

/** The colours of right, close and far: styles/typed.css. */
export const LOOKS = { exact: "exact", close: "close-by", far: "far" } as const;
/** What the columns and the lists of a question like this are called, and their colours: how good the answers were, never what they said. */
export const kindsOf = (typed: Typed) => KINDS_OF[typed].map((look) => ({ look, name: look === "exact" ? t.wereExact : look === "close" ? t.wereClose : typed === "number" ? t.wereFar : t.wereWrong }));

/** "3 right, 2 close, 1 far off": for whoever hosts. */
export const HowMany = ({ typed, counts }: { typed: Typed; counts: NonNullable<NonNullable<View["slide"]>["counts"]> }) => (
  <ul class="how-many">{kindsOf(typed).map(({ look, name }, n) => <li key={look} class={LOOKS[look]}><b>{num(counts[n] ?? 0)}</b> {name}</li>)}</ul>
);

/** One question's own sheet of rules for whoever makes it: what an answer near the right number brings. */
function Pays({ right, points }: { right: number; points: number }) {
  const l = lang.value, far = reach(right), near = right + Math.max(1, Math.round(far / 4)), say = (n: number) => numberSaid(n, l);
  const some = pointsClose(points, goodness({ typed: "number", options: [{ text: { ro: String(right), en: "" }, correct: true }] }, String(near)));
  return <>{fill(t.numberPays, { right: say(right), full: counted(points, "point"), near: say(near), some: num(some), far: right > far ? fill(t.numberFarBoth, { from: say(right - far), to: say(right + far) }) : fill(t.numberFar, { to: say(right + far) }) })}</>;
}

const EMPTY = { ro: "", en: "" };
type Options = Question["options"];
/** Whether players pick an option, or write a number or a text. What was written for one way waits, while this question is open, for whoever comes back to it. */
export function HowToAnswer({ slide, put }: { slide: Question; put: (part: Partial<Question>) => void }) {
  const was = useRef<Partial<Record<Typed | "pick", Options>>>({}).current, now = slide.typed ?? "pick";
  const turn = (to: Typed | "pick") => {
    if (to === now) return;
    was[now] = slide.options;
    const right = slide.options.filter((o) => o.correct && filled(o.text)), numbers = right.filter((o) => numberIn(pick(o.text, "ro")) !== null);
    const first: Options = to === "number" ? [{ text: numbers[0] ? { ro: pick(numbers[0].text, "ro"), en: pick(numbers[0].text, "ro") } : EMPTY, correct: numbers.length > 0 }]
      : to === "text" ? (right.length ? right : [{ text: EMPTY, correct: false }]) : [...right, ...Array.from({ length: LIMITS.options }, () => ({ text: EMPTY, correct: false }))].slice(0, LIMITS.options);
    put({ typed: to === "pick" ? undefined : to, options: was[to] ?? first });
  };
  const name = { pick: t.answerPick, number: t.answerNumber, text: t.answerText };
  return <div class="answer-how" role="group" aria-label={t.answerHow}><b aria-hidden="true">{t.answerHow}</b><div class="tabs">{(["pick", ...TYPED] as const).map((kind) => <button key={kind} type="button" aria-pressed={now === kind} onClick={() => turn(kind)}>{name[kind]}</button>)}</div></div>;
}

/** Where the right number is written, or the right text and its other forms. `field`: the editor's own, for a text in the language that is open. */
export function RightAnswers({ slide, put, field }: { slide: Question; put: (part: Partial<Question>) => void; field: (of: Text, label: string, onChange: (text: Text) => void) => ComponentChildren }) {
  const set = (n: number, text: Text) => put({ options: Array.from({ length: Math.max(n + 1, slide.options.length) }, (_, i) => (i === n ? { text, correct: filled(text) } : slide.options[i] ?? { text: EMPTY, correct: false })) });
  if (slide.typed === "number") {
    const said = slide.options[0] ? pick(slide.options[0].text, "ro") : "", right = numberOf(slide);
    return (
      <div class="options right-ones">
        <div class="tile typed-tile"><small>{t.rightNumber}</small><input type="text" inputMode="decimal" class="its-number" value={said} maxLength={20} aria-label={t.rightNumber} placeholder="40" autoComplete="off" enterKeyHint="done" aria-invalid={said !== "" && right === null}
          onInput={(e) => { const now = e.currentTarget.value; put({ options: [{ text: { ro: now, en: now }, correct: now !== "" }] }); }} /><span class="tick"><Icon name="check" /></span></div>
        <p class="its-rule">{right === null || slide.points === 0 ? t.numberAsk : <Pays right={right} points={slide.points} />}</p>
      </div>
    );
  }
  const empty = (n: number) => !slide.options[n] || !filled(slide.options[n].text);
  return (
    <div class="options right-ones">
      {Array.from({ length: LIMITS.options }, (_, n) => <div key={n} class={`tile typed-tile ${n && empty(n) ? "spare" : ""}`}><small>{n ? `${t.alsoRight} ${t.optionMay}` : t.rightText}</small>{field(slide.options[n]?.text ?? EMPTY, n ? `${t.alsoRight} ${n + 1}` : t.rightText, (text) => set(n, text))}<span class="tick"><Icon name="check" /></span></div>)}
      <p class="its-rule">{t.textAsk}</p>
    </div>
  );
}
