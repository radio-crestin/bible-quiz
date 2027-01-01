import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { slideProblems } from "../../shared/check";
import type { Report } from "../../shared/protocol";
import type { Question } from "../../shared/quiz";
import { type Lang, type Text, filled, pick } from "../../shared/text";
import { Failed, loadMe, me, reports, wordsOf } from "../api";
import { Dialog, Icon, Words } from "../ui";
import { correctToo, corrected, lang, noLonger, saveOnly, stillThere, t, timesWritten, andMore } from "../words";
import { LanguageTabs, QuestionForm, problemWords } from "./editor";

const rightOf = (q: Question) => q.options.filter((o) => o.correct).map((o) => o.text);
const listed = (all: Text[]) => all.map((x) => pick(x, lang.value) || t.untitled).join(", ");

const wordsIn = (q: Question, l: Lang) => JSON.stringify([q.text, q.reference, ...(q.explanation ? [q.explanation] : []), ...q.options.map((o) => o.text).filter(filled)].map((x) => x[l].trim()));

/** What players reported in the quizzes this person looks after. When there is nothing: `none`, or nothing at all. `under`: what else a page has to say about each. */
export function ReportedQuestions({ none, under }: { none?: ComponentChildren; under?: (one: Report) => ComponentChildren }) {
  const [list, setList] = useState<Report[]>([]);
  const [read, setRead] = useState(false);
  const [fixing, setFixing] = useState<Report | null>(null);
  const [failed, setFailed] = useState("");
  const [said, setSaid] = useState("");
  const load = () => reports.list().then((all) => (setList(all), setRead(true)), (e) => setFailed(wordsOf(e)));
  useEffect(() => void load(), []);
  // It leaves the list at once; what the server says comes after.
  const settled = async (r: Report) => {
    setList((all) => all.filter((x) => x !== r));
    await Promise.all([load(), loadMe()]);
  };
  const dismiss = async (r: Report) => {
    setFailed("");
    setSaid("");
    try {
      await reports.dismiss(r.ids);
      setSaid(t.dismissed);
      await settled(r);
    } catch (e) {
      setFailed(wordsOf(e));
    }
  };
  if (!list.length && !failed && !said) return read && none ? <>{none}</> : null;
  return (
    <section class="reports" aria-labelledby="reports">
      {list.length > 0 && <><h2 id="reports"><Icon name="flag" />{t.reports} <span class="count">{list.length}</span></h2><p>{t.reportsHint}</p></>}
      {failed && <p class="error" role="alert">{failed}</p>}
      {said && <p class="settled" role="status"><Icon name="check" />{said}</p>}
      <ul>
        {list.map((r) => (
          <li key={r.ids[0]} class="card">
            <h3><Words of={r.question.text} /></h3>
            <small>{t.inQuizzes} {listed(r.quizzes.map((q) => q.title))}</small>
            <dl>
              <div><dt>{t.answerNow}</dt><dd>{rightOf(r.question).map((o, n) => <strong key={n}><Words of={o} /></strong>)}</dd></div>
              <div>
                <dt>{t.playersWrote}</dt>
                <dd>{r.answers.map((a) => a.answer
                  ? <strong key={a.answer} class="wrote">{a.answer}{a.times > 1 && <span aria-label={timesWritten(a.times)}>×{a.times}</span>}</strong>
                  : <span key="" class="fine">{andMore(a.times)}</span>)}</dd>
              </div>
            </dl>
            {under?.(r)}
            <div class="row end">
              <button type="button" class="btn small quiet" onClick={() => dismiss(r)}>{t.dismiss}</button>
              <button type="button" class="btn small" onClick={() => (setSaid(""), setFixing(r))}><Icon name="pencil" />{t.correct}</button>
            </div>
          </li>
        ))}
      </ul>
      {fixing && (
        <Correct
          question={fixing.question} onClose={() => setFixing(null)} onStale={() => void load()}
          about={<p class="wrotes"><small>{t.playersWrote}</small> {fixing.answers.filter((a) => a.answer).map((a) => <strong key={a.answer} class="wrote">{a.answer}</strong>)}</p>}
          onSave={async (now) => {
            const { quizzes } = await reports.correct(fixing.quizzes[0]!.id, fixing.question, now);
            setFixing(null);
            setSaid(corrected(quizzes));
            void settled(fixing);
          }}
        />
      )}
    </section>
  );
}

/** The window to correct a question. `start`: what stands in it at first, where something is proposed; `about`: why it is here. */
export function Correct({ question, start = question, about, onClose, onSave, onStale }: { question: Question; start?: Question; about: ComponentChildren; onClose: () => void; onSave: (now: Question) => Promise<void>; onStale: () => void }) {
  const [now, setNow] = useState(start);
  const [lg, setLg] = useState(lang.value);
  const [was, setWas] = useState<number | null>(null); // the option that was right until another one was ticked
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  // A question with one right answer gets another one in its place, not a second one beside the wrong one.
  const put = (part: Partial<Question>) => {
    const ticked = (q: Question) => q.options.flatMap((o, n) => (o.correct ? [n] : []));
    const next = { ...now, ...part };
    const [before, after] = [ticked(now), ticked(next)];
    const moved = !next.typed && before.length === 1 && after.length === 2 && after.includes(before[0]!);
    if (moved) next.options = next.options.map((o, n) => (n === before[0] ? { ...o, correct: false } : o));
    if (moved) setWas(before[0]!);
    else if (after.join() !== before.join()) setWas(null);
    setNow(next);
  };
  const problems = slideProblems(now);
  // Corrected in one language alone, the other may still give the wrong answer.
  const [edited, ...both] = (["ro", "en"] as const).filter((l) => wordsIn(now, l) !== wordsIn(question, l));
  const other = edited === "ro" ? "en" : "ro";
  const still = edited && !both.length ? rightOf(now).map((o) => o[other]).filter(Boolean).join(", ") : "";
  const save = async () => {
    setBusy(true);
    setFailed("");
    try {
      await onSave(now);
    } catch (e) {
      const stale = e instanceof Failed && (e.fault === "changed" || e.fault === "missing");
      if (stale) onStale();
      setFailed(stale ? t.staleReport : wordsOf(e));
      setBusy(false);
    }
  };
  return (
    <Dialog onClose={onClose} label={t.correctTitle}>
      <div class="correct">
        <h2>{t.correctTitle}</h2>
        {about}
        <LanguageTabs lg={lg} of={now} onPick={setLg} />
        <QuestionForm key={lg} slide={now} lg={lg} put={put} wordsOnly />
        {problems.map((p) => <p key={p} class="hint">{problemWords(p)}</p>)}
        {was !== null && filled(now.options[was]!.text) && (
          <div class="notice-box" role="status">
            <p>{noLonger(pick(now.options[was]!.text, lg))}</p>
            <button type="button" class="btn small quiet" onClick={() => (setWas(null), setNow({ ...now, options: now.options.map((o, n) => (n === was ? { ...o, correct: true } : o)) }))}>{t.bothRight}</button>
          </div>
        )}
        {still && (
          <div class="notice-box" role="status">
            <p>{stillThere(other, still)}</p>
            {lg !== other && <button type="button" class="btn small quiet" onClick={() => setLg(other)}>{correctToo(other)}</button>}
          </div>
        )}
        <p class="fine">{me.value?.owner ? t.correctHintOwner : t.correctHint}</p>
        <p class="error" role="alert">{failed}</p>
        <div class="row end">
          <button type="button" class="btn quiet" onClick={onClose}>{t.cancel}</button>
          <button type="button" class="btn" disabled={busy || problems.length > 0} onClick={save}>{still ? saveOnly(edited!) : t.correctSave}</button>
        </div>
      </div>
    </Dialog>
  );
}
