import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { slideProblems } from "../shared/check";
import { LIMITS } from "../shared/limits";
import type { Question } from "../shared/quiz";
import { filled, pick } from "../shared/text";
import { type Chosen, type Picked, call, wordsOf } from "./api";
import { Source, namesSources } from "./find";
import { QuestionForm, problemWords } from "./pages/editor";
import { Dialog, Icon } from "./ui";
import { counted, lang, t } from "./words";

const PAGE = 10;

/**
 * The window where a question is added to a list, whichever list it is: one of ours, or one that they write.
 * It stays open while they choose, and closes once a question of their own is in. `write`: it opens there.
 */
export function AddQuestion({ has, most = LIMITS.slides, write = false, start, onPick, onWrite, onLeft, sign, onClose }: {
  /** The ids of those in the list already. */
  has: Set<string>; most?: number; write?: boolean;
  /** What stands where they write: a new question, or what they had written of one. */
  start: Question;
  onPick: (q: Picked) => void; onWrite: (q: Question) => void;
  /** Each time something is written: what there is of it. */
  onLeft?: (q: Question) => void;
  /** For whoever may not write one yet: what stands there instead. */
  sign?: ComponentChildren;
  onClose: () => void;
}) {
  const [writes, setWrites] = useState(write);
  const full = has.size >= most, box = useRef<HTMLElement>(null);
  useEffect(() => void (writes && box.current!.querySelector<HTMLElement>(".paper textarea, .paper input")?.focus()), [writes]); // after the window, which takes the focus to its first button
  const tab = (on: boolean, name: string) => <button type="button" aria-pressed={writes === on} onClick={() => setWrites(on)}>{name}</button>;
  return (
    <Dialog onClose={onClose} label={t.addOne}>
      <section class="add-one" ref={box}>
        <header><h2>{t.addOne}</h2><div class="tabs" role="group" aria-label={t.addOne}>{tab(false, t.addOurs)}{tab(true, t.addNew)}</div></header>
        <Ours has={has} full={full} hidden={writes} onPick={onPick} onClose={onClose} />
        {writes && (sign ? <div class="add-body add-sign">{sign}</div> : full ? <div class="add-body"><p class="notice-box" role="status">{t.isFull}</p></div> : <Write start={start} send={t.addIt} onLeft={onLeft} onSend={onWrite} />)}
      </section>
    </Dialog>
  );
}

/** The same window for a question of theirs that is in the list already. */
export const ChangeQuestion = ({ start, onSave, onClose }: { start: Question; onSave: (q: Question) => void; onClose: () => void }) => (
  <Dialog onClose={onClose} label={t.changeIt}>
    <section class="add-one"><header><h2>{t.changeIt}</h2></header><Write start={start} send={t.changeSave} onSend={onSave} /></section>
  </Dialog>
);

/** Without the spaces around its words, as the server keeps them: a space alone is no text. */
const trimmed = (q: Question): Question => {
  const trim = (text: Question["text"]) => ({ ro: text.ro.trim(), en: text.en.trim() });
  return { ...q, text: trim(q.text), reference: trim(q.reference), options: q.options.map((o) => ({ ...o, text: trim(o.text) })), ...(q.explanation && { explanation: trim(q.explanation) }) };
};

/** Where a question is written, in the language of the page. What is missing is said once they want to go on. */
function Write({ start, send, onLeft, onSend }: { start: Question; send: string; onLeft?: (q: Question) => void; onSend: (q: Question) => void }) {
  const [now, setNow] = useState(start);
  const [lg] = useState(() => (start.text[lang.value] || !filled(start.text) ? lang.value : lang.value === "ro" ? "en" : "ro")); // one that was written before is changed in its own
  const [asked, setAsked] = useState(false);
  const put = (part: Partial<Question>) => {
    const next = { ...now, ...part };
    setNow(next);
    onLeft?.(next);
  };
  const done = trimmed(now), problems = slideProblems(done);
  return (
    <>
      <div class="add-body correct"><QuestionForm slide={now} lg={lg} put={put} wordsOnly /></div>
      <footer>
        <div role="alert">{asked && problems.map((p) => <p key={p} class="error">{problemWords(p)}</p>)}</div>
        <button type="button" class="btn" onClick={() => (problems.length ? setAsked(true) : onSend({ ...done, options: done.options.filter((o) => filled(o.text)) }))}>{send}</button>
      </footer>
    </>
  );
}

/** A question with its verse and, for whoever has an account, its right answer. */
export const Asked = ({ q }: { q: Picked }) => (
  <span class="asked">
    <strong>{pick(q.text, lang.value)}</strong>
    <small>{q.options.length > 0 && <b><Icon name="check" /><span>{q.options.filter((o) => o.correct).map((o) => pick(o.text, lang.value)).join(", ")}</span></b>}{q.reference && <span>{pick(q.reference, lang.value)}</span>}</small>
  </span>
);

/** `cut`: there are more, but whoever has no account sees only so many. */
interface Found { total: number | string; next?: number; cut?: number; questions: Picked[]; sources: Chosen["sources"] }
/** Our questions with some words, to add one by one. */
function Ours({ has, full, hidden, onPick, onClose }: { has: Set<string>; full: boolean; hidden: boolean; onPick: (q: Picked) => void; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [failed, setFailed] = useState("");
  const [stuck, setStuck] = useState(""); // why no more of them came: said beside the button that asks for them
  const [busy, setBusy] = useState(false);
  const words = typed.trim(), last = useRef(""), box = useRef<HTMLDivElement>(null);
  const look = (from = 0) => call<Found>("POST", "/api/questions", { words, from, count: PAGE });
  useEffect(() => {
    last.current = words;
    setFailed("");
    setStuck("");
    if (!words) return void (setFound(null), setBusy(false));
    setBusy(true);
    // Only the answer to the last thing typed counts, however late an earlier one comes.
    const mine = (then: () => void) => last.current === words && (then(), setBusy(false));
    const wait = setTimeout(() => look().then((f) => mine(() => (setFound(f), box.current?.scrollTo(0, 0))), (e) => mine(() => (setFound(null), setFailed(wordsOf(e))))), 220);
    return () => clearTimeout(wait);
  }, [words]);
  const more = async () => {
    setBusy(true);
    setStuck("");
    await look(found!.next).then((f) => last.current === words && setFound((now) => now && { ...f, questions: [...now.questions, ...f.questions] }), (e) => last.current === words && setStuck(wordsOf(e)));
    setBusy(false);
  };
  return (
    <>
      <div class="add-find" hidden={hidden}>
        <label class="find-box">
          <Icon name="search" />
          <input type="search" aria-label={t.findOne} value={typed} placeholder={t.findOne} maxLength={100} autoComplete="off" enterKeyHint="search" autofocus={matchMedia("(hover: hover)").matches} onInput={(e) => setTyped(e.currentTarget.value)} />
        </label>
        <p class="fine" role="status">{full ? t.isFull : busy ? t.looking : !words || !found ? "" : !found.questions.length ? t.noQuestion : typeof found.total === "number" ? counted(found.total, "question") : ""}</p>
      </div>
      <div class="add-body" ref={box} hidden={hidden}>
        {failed && <p class="error" role="alert">{failed}</p>}
        {!words && <><p>{t.findBy}</p><div class="ideas" role="group" aria-label={t.ideas}>{[t.findIdea1, t.findIdea2, t.findIdea3].map((idea) => <button key={idea} type="button" onClick={() => setTyped(idea)}>{idea}</button>)}</div></>}
        {found && words && found.questions.length > 0 && (
          <>
            <ul class="to-pick">
              {found.questions.map((q) => {
                const isIn = has.has(q.id), says = isIn ? t.isAdded : t.add;
                // The same button before and after: whoever uses the keys keeps their place.
                return <li key={q.id}><Asked q={q} /><button type="button" class={`round ${isIn ? "is-in" : ""}`} disabled={full && !isIn} aria-disabled={isIn} title={says} aria-label={`${says}: ${pick(q.text, lang.value)}`} onClick={() => !isIn && onPick(q)}><Icon name={isIn ? "check" : "plus"} /></button></li>;
              })}
            </ul>
            {found.next !== undefined && <button type="button" class="btn quiet" disabled={busy} onClick={() => void more()}><Icon name="down" />{t.moreQuestions}</button>}
            {stuck && <p class="error" role="alert">{stuck}</p>}
            {found.cut && <p class="notice-box" role="status">{t.onlyFirst.replace("{n}", String(found.cut))}</p>}
            {namesSources && <p class="fine">{t.source} {found.sources.map((source, i) => <>{i > 0 && ", "}<Source of={source} /></>)}</p>}
          </>
        )}
      </div>
      <footer hidden={hidden}><p role="status">{counted(has.size, "question")} {t.inQuiz}</p><button type="button" class="btn" onClick={onClose}>{t.done}</button></footer>
    </>
  );
}
