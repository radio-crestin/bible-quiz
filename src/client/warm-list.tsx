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
  const [at, setAt] = useState<number | null>(null); // which one is written now; one past the last: a new one
  const [out, setOut] = useState<number | null>(null); // which one may go
  const [failed, setFailed] = useState("");
  const change = async (now: Question[]) => setFailed(await keep(now));
  const move = (from: number, to: number) => void change(questions.toSpliced(from, 1).toSpliced(to, 0, questions[from]!));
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
                  <button type="button" class="round" disabled={busy} aria-label={`${t.edit}: ${name}`} title={t.edit} onClick={() => setAt(i)}><Icon name="pencil" /></button>
                  <button type="button" class="round" disabled={busy} aria-label={`${t.warmUpRemove}: ${name}`} title={t.warmUpRemove} onClick={() => setOut(i)}><Icon name="trash" /></button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div class="row"><button type="button" class="btn small" disabled={busy || full} onClick={() => setAt(questions.length)}><Icon name="plus" />{t.warmUpAdd}</button></div>
      {full && <p class="fine">{fill(t.warmUpFull, { n: most })}</p>}
      {at !== null && (
        <Write question={questions[at] ?? (newQuestion() as Question)} isNew={at >= questions.length} onClose={() => setAt(null)} onSave={async (now) => {
          const why = await keep(questions.toSpliced(at, 1, now));
          if (!why) setAt(null);
          return why;
        }} />
      )}
      {out !== null && <Ask question={t.warmUpRemoveAsk} yes={t.warmUpRemove} onYes={() => void change(questions.toSpliced(out, 1))} onClose={() => setOut(null)}>{questions[out] && <p>{pick(questions[out].text, lang.value)}</p>}</Ask>}
    </>
  );
}

/** The window where one of them is written. */
function Write({ question, isNew, onClose, onSave }: { question: Question; isNew: boolean; onClose: () => void; onSave: (now: Question) => Promise<string> }) {
  const [now, setNow] = useState(question);
  const [lg, setLg] = useState(lang.value);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const [asked, setAsked] = useState(false); // to save it: from then on what is missing is said
  const problems = slideProblems(now), title = isNew ? t.warmUpNew : t.warmUpEdit;
  const save = async () => {
    setAsked(true);
    if (problems.length) return;
    setBusy(true);
    setFailed(await onSave(now));
    setBusy(false);
  };
  return (
    <Dialog onClose={onClose} label={title}>
      <div class="correct">
        <h2>{title}</h2>
        <LanguageTabs lg={lg} of={now} onPick={setLg} />
        <QuestionForm key={lg} slide={now} lg={lg} put={(part) => setNow({ ...now, ...part })} fresh={isNew && !filled(now.text)} wordsOnly />
        {asked && problems.map((p) => <p key={p} class="hint" role="alert">{problemWords(p)}</p>)}
        {failed && <p class="error" role="alert">{failed}</p>}
        <div class="row end">
          <button type="button" class="btn quiet" onClick={onClose}>{t.cancel}</button>
          <button type="button" class="btn" disabled={busy} onClick={() => void save()}>{t.warmUpSave}</button>
        </div>
      </div>
    </Dialog>
  );
}
