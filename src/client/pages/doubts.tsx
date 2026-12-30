import { useEffect, useRef, useState } from "preact/hooks";
import type { Question } from "../../shared/quiz";
import type { View } from "../../shared/protocol";
import { type Lang, type Text, filled, pick } from "../../shared/text";
import type { Decision, Doubts, Open, Settled } from "../../worker/doubts";
import { Failed, doubts, loadMe, me, wordsOf } from "../api";
import { Reading, Verse } from "../bible";
import { useStore } from "../store";
import { Icon, Loading, Words } from "../ui";
import { counted, lang, num } from "../words";
import { a } from "../words-admin";
import { fill } from "../words-look";
import { Choices, dayOf, useAsked } from "./admin";
import { LanguageTabs } from "./editor";
import { Correct, ReportedQuestions } from "./reports";

const DID = { taken: "didTaken", written: "didWritten", kept: "didKept", out: "didOut" } as const;
/** The window that shows a verse in its chapter was made for a game: here nothing goes on behind it. */
const STILL = { phase: "reveal", way: "alone", index: 0 } as View;

/** The questions with problems: those we know are doubtful, one at a time, those that players reported, and what was decided. */
export function Questions() {
  const who = useStore(me);
  const [list, setList] = useState<Doubts | null>(null);
  const [failed, setFailed] = useState("");
  const [{ show }, change] = useAsked<{ show: string }>({ show: "" });
  const load = async () => {
    try {
      setList(await doubts.list());
    } catch (e) {
      setFailed(wordsOf(e));
    }
    await loadMe();
  };
  useEffect(() => void load(), []);
  if (!list) return failed ? <p class="error" role="alert">{failed}</p> : <Loading />;
  const reported = who?.reports ?? 0, at = show || (!list.open.length && reported ? "reported" : "doubtful");
  return (
    <div class="to-settle">
      <Choices
        of={[["doubtful", a.doubtful, list.open.length], ["reported", a.reported, reported], ["settled", `${a.settled}${list.settled.length ? ` (${num(list.settled.length)})` : ""}`]]}
        value={at} onChange={(now) => change({ show: now })}
      />
      {at === "reported" ? <ReportedQuestions none={<p class="card quiet-note">{a.noneReported}</p>} />
        : at === "settled" ? <Decided all={list.settled} onUndone={load} />
        : <OneByOne list={list} setList={setList} load={load} />}
      <Reading view={STILL} />
    </div>
  );
}

const left = (n: number) => (n === 1 ? a.left1 : fill(n % 100 > 0 && n % 100 < 20 ? a.leftMany : a.leftMany20, { n: num(n) }));

function OneByOne({ list, setList, load }: { list: Doubts; setList: (now: Doubts) => void; load: () => Promise<void> }) {
  const [last, setLast] = useState<{ id: string; said: string } | null>(null);
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const top = useRef<HTMLDivElement>(null);
  const { open, settled } = list, one = open[0];
  // The next one begins at its top, for the eyes and for a screen reader.
  const next = () => requestAnimationFrame(() => {
    top.current?.focus({ preventScroll: true });
    top.current?.scrollIntoView({ block: "start" });
  });
  const decide = async (decision: Decision, own?: Question) => {
    if (!one) return;
    setFailed("");
    setBusy(true);
    try {
      const { quizzes } = await doubts.decide(one.id, decision, one.question, own);
      setWriting(false);
      setLast({ id: one.id, said: `${a[DID[decision]]}${quizzes ? ` (${counted(quizzes, "quiz")})` : ""}` });
      setList({ open: open.filter((d) => d !== one), settled });
      next();
      void load();
    } catch (e) {
      if (own) throw e; // told in the window where it was written
      const stale = e instanceof Failed && (e.fault === "changed" || e.fault === "missing");
      if (stale) await load();
      setFailed(stale ? a.questionMoved : wordsOf(e));
    } finally {
      setBusy(false);
    }
  };
  const undo = async () => {
    setFailed("");
    setBusy(true);
    try {
      await doubts.undo(last!.id);
      const now = await doubts.list(), back = now.open.find((d) => d.id === last!.id);
      setList({ ...now, open: back ? [back, ...now.open.filter((d) => d !== back)] : now.open });
      setLast(null);
      next();
      void loadMe();
    } catch (e) {
      setFailed(wordsOf(e));
    } finally {
      setBusy(false);
    }
  };
  const all = open.length + settled.length;
  return (
    <div class="one-by-one" ref={top} tabIndex={-1}>
      {last && <p class="settled" role="status"><Icon name="check" /><span>{last.said}</span><button type="button" class="link" disabled={busy} onClick={undo}>{a.undo}</button></p>}
      {failed && <p class="error" role="alert">{failed}</p>}
      {!one ? <p class="card quiet-note">{a.allDecided}</p> : (
        <>
          <header>
            <h2>{left(open.length)}</h2>
            {open.length > 1 && <button type="button" class="link" disabled={busy} onClick={() => (setLast(null), setFailed(""), setList({ open: [...open.slice(1), one], settled }), next())}>{a.later}<Icon name="next" /></button>}
            <progress max={all} value={settled.length} aria-label={fill(a.outOf, { n: num(settled.length), all: num(all) })} />
          </header>
          <Doubtful key={one.id} of={one} />
          <div class="decide four">
            <button type="button" class="btn" disabled={busy} onClick={() => void decide("taken")}><Icon name="check" />{a.take}</button>
            <div>
              <button type="button" class="btn small quiet" disabled={busy} onClick={() => setWriting(true)}><Icon name="pencil" />{a.writeOwn}</button>
              <button type="button" class="btn small quiet" disabled={busy} onClick={() => void decide("kept")}>{a.keep}</button>
              <button type="button" class="btn small quiet" disabled={busy} onClick={() => void decide("out")}>{a.takeAway}</button>
            </div>
          </div>
          {writing && <Correct question={one.question} start={one.proposal} about={<p><Words of={one.why} /></p>} onClose={() => setWriting(false)} onStale={() => void load()} onSave={(now) => decide("written", now)} />}
        </>
      )}
    </div>
  );
}

/** One question: as it is, what is wrong with it, and what is proposed, with the changed words marked. */
function Doubtful({ of: { kind, why, question, proposal } }: { of: Open }) {
  const [lg, setLg] = useState<Lang>(lang.value);
  const sameQuestion = question.text[lg] === proposal.text[lg];
  return (
    <article class="card doubtful">
      <div class="doubt-top"><span class={`state-tag ${kind}`}>{a[kind]}</span><LanguageTabs lg={lg} of={question} onPick={setLg} short /></div>
      <section>
        <small>{a.asIs}</small>
        <h3 lang={lg}>{question.text[lg]}</h3>
        <Options of={question} lg={lg} />
      </section>
      <section class="why-not">
        <small>{a.whatIsWrong}</small>
        <p lang={lg}>{why[lg]}</p>
        <Verse slide={{ reference: proposal.reference } as NonNullable<View["slide"]>} />
      </section>
      <section class="proposed">
        <small>{a.proposal}</small>
        {sameQuestion ? <p class="fine">{a.sameText}</p> : <h3 lang={lg}><mark>{proposal.text[lg]}</mark></h3>}
        <Options of={proposal} lg={lg} before={question} />
      </section>
    </article>
  );
}

function Options({ of, lg, before }: { of: Question; lg: Lang; before?: Question }) {
  return (
    <ul lang={lg}>
      {of.options.filter((o) => filled(o.text)).map((o, i) => {
        const isNew = before && !before.options.some((b) => b.text[lg] === o.text[lg]);
        return <li key={i} class={o.correct ? "right" : ""}><Icon name={o.correct ? "check" : "close"} /><span>{isNew ? <mark>{o.text[lg]}</mark> : o.text[lg]}{o.correct && <span class="spoken"> ({a.right})</span>}</span></li>;
      })}
    </ul>
  );
}

const rights = (q: Question): Text[] => q.options.filter((o) => o.correct).map((o) => o.text);

function Decided({ all, onUndone }: { all: Settled[]; onUndone: () => Promise<void> }) {
  const [busy, setBusy] = useState("");
  const [failed, setFailed] = useState("");
  const [said, setSaid] = useState("");
  const undo = async (id: string) => {
    setBusy(id);
    setFailed("");
    setSaid("");
    try {
      await doubts.undo(id);
      setSaid(a.didUndo);
    } catch (e) {
      setFailed(wordsOf(e));
    }
    await onUndone();
    setBusy("");
  };
  return (
    <>
      {said && <p class="settled" role="status"><Icon name="check" />{said}</p>}
      {failed && <p class="error" role="alert">{failed}</p>}
      {!all.length ? <p class="card quiet-note">{a.noneDecided}</p> : (
        <ul class="card ad-rows">
          {all.map(({ id, decision, at, was, became }) => (
            <li key={id}>
              <span>
                <strong><Words of={(became ?? was).text} /></strong>
                <small>{a[decision]} · {dayOf(at)}{became && <> · {rights(became).map((o) => pick(o, lang.value)).join(", ")}</>}</small>
              </span>
              <button type="button" class="btn small quiet" disabled={Boolean(busy)} aria-label={`${a.undo}: ${pick(was.text, lang.value)}`} onClick={() => void undo(id)}>{a.undo}</button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
