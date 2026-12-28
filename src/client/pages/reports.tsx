import { useEffect, useState } from "preact/hooks";
import { slideProblems } from "../../shared/check";
import type { Report } from "../../shared/protocol";
import type { Question } from "../../shared/quiz";
import { type Text, pick } from "../../shared/text";
import { Failed, loadMe, me, reports, wordsOf } from "../api";
import { Dialog, Icon, Words } from "../ui";
import { corrected, counted, lang, t, timesWritten } from "../words";
import { LanguageTabs, QuestionForm, problemWords } from "./editor";

const rightOf = (q: Question) => q.options.filter((o) => o.correct).map((o) => o.text);
const listed = (all: Text[]) => all.map((x) => pick(x, lang.value) || t.untitled).join(", ");

/** What players reported in the quizzes this person looks after. Nothing at all when there is nothing. */
export function ReportedQuestions() {
  const [list, setList] = useState<Report[]>([]);
  const [fixing, setFixing] = useState<Report | null>(null);
  const [failed, setFailed] = useState("");
  const [said, setSaid] = useState("");
  const load = () => reports.list().then(setList, (e) => setFailed(wordsOf(e)));
  useEffect(() => void load(), []);
  const settled = async () => void (await Promise.all([load(), loadMe()]));
  const dismiss = async (r: Report) => {
    setFailed("");
    setSaid("");
    try {
      await reports.dismiss(r.ids);
      setSaid(t.dismissed);
      await settled();
    } catch (e) {
      setFailed(wordsOf(e));
    }
  };
  if (!list.length && !failed && !said) return null;
  return (
    <section class="reports" aria-labelledby="reports">
      {list.length > 0 && <><h2 id="reports"><Icon name="flag" />{t.reports} <span class="count">{list.length}</span></h2><p>{t.reportsHint}</p></>}
      {failed && <p class="error" role="alert">{failed}</p>}
      {said && <p class="said" role="status"><Icon name="check" />{said}</p>}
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
                  : <span key="" class="fine">{t.andOthers} {counted(a.times, "answer")}</span>)}</dd>
              </div>
            </dl>
            <div class="row end">
              <button type="button" class="btn small quiet" onClick={() => dismiss(r)}>{t.dismiss}</button>
              <button type="button" class="btn small emerald" onClick={() => (setSaid(""), setFixing(r))}><Icon name="pencil" />{t.correct}</button>
            </div>
          </li>
        ))}
      </ul>
      {fixing && <Correct report={fixing} onClose={() => setFixing(null)} onDone={(quizzes) => (setFixing(null), setSaid(corrected(quizzes)), void settled())} onStale={() => void load()} />}
    </section>
  );
}

function Correct({ report, onClose, onDone, onStale }: { report: Report; onClose: () => void; onDone: (quizzes: number) => void; onStale: () => void }) {
  const [now, setNow] = useState(report.question);
  const [lg, setLg] = useState(lang.value);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const problems = slideProblems(now);
  const save = async () => {
    setBusy(true);
    setFailed("");
    try {
      onDone((await reports.correct(report.quizzes[0]!.id, report.question, now)).quizzes);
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
        <p class="wrotes"><small>{t.playersWrote}</small> {report.answers.filter((a) => a.answer).map((a) => <strong key={a.answer} class="wrote">{a.answer}</strong>)}</p>
        <LanguageTabs lg={lg} of={now} onPick={setLg} />
        <QuestionForm key={lg} slide={now} lg={lg} put={(part) => setNow({ ...now, ...part })} wordsOnly />
        {problems.map((p) => <p key={p} class="hint">{problemWords(p)}</p>)}
        <p class="fine">{me.value?.owner ? t.correctHintOwner : t.correctHint}</p>
        <p class="error" role="alert">{failed}</p>
        <div class="row end">
          <button type="button" class="btn quiet" onClick={onClose}>{t.cancel}</button>
          <button type="button" class="btn emerald" disabled={busy || problems.length > 0} onClick={save}>{t.correctSave}</button>
        </div>
      </div>
    </Dialog>
  );
}
