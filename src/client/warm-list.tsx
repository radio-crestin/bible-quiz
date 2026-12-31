import { useState } from "preact/hooks";
import { slideProblems } from "../shared/check";
import type { Question } from "../shared/quiz";
import { filled, pick } from "../shared/text";
import { newQuestion } from "./files";
import { LanguageTabs, QuestionForm, problemWords } from "./pages/editor";
import { Ask, Dialog, Icon, Words } from "./ui";
import { lang, t } from "./words";
import { fill } from "./words-look";

/** Warm-up questions as whoever writes them sees them: a quiz's own, or the site's. `keep` gives back why the change was not kept, or nothing. */
export function WarmList({ questions, most, busy = false, keep }: { questions: Question[]; most: number; busy?: boolean; keep: (now: Question[]) => Promise<string> }) {
  const [written, setWritten] = useState<{ was?: Question } | null>(null); // which one is written now, as it was; none: a new one
  const [out, setOut] = useState<number | null>(null); // which one may go
  const [failed, setFailed] = useState("");
  const change = async (now: Question[]) => setFailed(await keep(now));
  const move = (from: number, to: number) => void change(questions.toSpliced(from, 1).toSpliced(to, 0, questions[from]!));
  /** Its place is looked up when it is kept, not when the window opened: the list may have changed in another window meanwhile. One that is gone there comes last. */
  const placed = (now: Question, was?: Question) => {
    const at = was ? questions.findIndex((q) => (was.id ? q.id === was.id : JSON.stringify(q) === JSON.stringify(was))) : -1;
    return at < 0 ? [...questions, now] : questions.with(at, now);
  };
  const full = questions.length >= most;
  return (
    <>
      {failed && <p class="error" role="alert">{failed}</p>}
      {questions.length > 0 && (
        <ol class="card warm-ups">
          {questions.map((q, i) => {
            const name = pick(q.text, lang.value);
            return (
              <li key={q.id ?? i}>
                <b class="nth">{i + 1}</b>
                <span><strong><Words of={q.text} /></strong><small>{q.options.filter((o) => o.correct).map((o) => pick(o.text, lang.value)).join(", ")}</small></span>
                <div class="on-it">
                  <button type="button" class="round" disabled={busy || !i} aria-label={`${t.moveUp}: ${name}`} title={t.moveUp} onClick={() => move(i, i - 1)}><Icon name="up" /></button>
                  <button type="button" class="round" disabled={busy || i === questions.length - 1} aria-label={`${t.moveDown}: ${name}`} title={t.moveDown} onClick={() => move(i, i + 1)}><Icon name="down" /></button>
                  <button type="button" class="round" disabled={busy} aria-label={`${t.edit}: ${name}`} title={t.edit} onClick={() => setWritten({ was: q })}><Icon name="pencil" /></button>
                  <button type="button" class="round" disabled={busy} aria-label={`${t.warmUpRemove}: ${name}`} title={t.warmUpRemove} onClick={() => setOut(i)}><Icon name="trash" /></button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div class="row"><button type="button" class="btn small" disabled={busy || full} onClick={() => setWritten({})}><Icon name="plus" />{t.warmUpAdd}</button></div>
      {full && <p class="fine">{fill(t.warmUpFull, { n: most })}</p>}
      {written && (
        <Write was={written.was} onClose={() => setWritten(null)} onSave={async (now) => {
          const why = await keep(placed(now, written.was));
          if (!why) setWritten(null);
          return why;
        }} />
      )}
      {out !== null && <Ask question={t.warmUpRemoveAsk} yes={t.warmUpRemove} onYes={() => void change(questions.toSpliced(out, 1))} onClose={() => setOut(null)}>{questions[out] && <p>{pick(questions[out].text, lang.value)}</p>}</Ask>}
    </>
  );
}

/** The window where one of them is written; closed by a stray tap, it asks before what was written is gone. */
function Write({ was, onClose, onSave }: { was?: Question; onClose: () => void; onSave: (now: Question) => Promise<string> }) {
  const [first] = useState(() => was ?? (newQuestion() as Question));
  const [now, setNow] = useState(first);
  const [leaving, setLeaving] = useState(false);
  const [lg, setLg] = useState(lang.value);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const [asked, setAsked] = useState(false); // to save it: from then on what is missing is said
  const problems = slideProblems(now), title = was ? t.warmUpEdit : t.warmUpNew;
  const close = () => (JSON.stringify(now) === JSON.stringify(first) ? onClose() : setLeaving(true));
  const save = async () => {
    setAsked(true);
    if (problems.length) return;
    setBusy(true);
    setFailed(await onSave(now));
    setBusy(false);
  };
  if (leaving) return <Ask key="leave" question={t.warmUpLeave} yes={t.warmUpLeaveYes} no={t.warmUpLeaveNo} onYes={onClose} onClose={() => setLeaving(false)} />;
  return (
    <Dialog key="write" onClose={close} label={title}>
      <div class="correct">
        <h2>{title}</h2>
        <LanguageTabs lg={lg} of={now} onPick={setLg} />
        <QuestionForm key={lg} slide={now} lg={lg} put={(part) => setNow({ ...now, ...part })} fresh={!was && !filled(now.text)} wordsOnly />
        {asked && problems.map((p) => <p key={p} class="hint" role="alert">{problemWords(p)}</p>)}
        {failed && <p class="error" role="alert">{failed}</p>}
        <div class="row end">
          <button type="button" class="btn quiet" onClick={close}>{t.cancel}</button>
          <button type="button" class="btn" disabled={busy} onClick={() => void save()}>{t.warmUpSave}</button>
        </div>
      </div>
    </Dialog>
  );
}
