import { useEffect, useState } from "preact/hooks";
import { slideProblems } from "../../shared/check";
import { LIMITS } from "../../shared/limits";
import type { Question } from "../../shared/quiz";
import { filled, pick } from "../../shared/text";
import type { WarmUp as Kept } from "../../shared/warm-up";
import { Failed, call, wordsOf } from "../api";
import { ofDomain } from "../domain";
import { newQuestion } from "../files";
import { useStore } from "../store";
import { Ask, Dialog, Icon, Loading, Switch, Words } from "../ui";
import { lang, t } from "../words";
import { a } from "../words-admin";
import { fill } from "../words-look";
import { LanguageTabs, QuestionForm, problemWords } from "./editor";

const PATH = "/api/admin/warm-up";

/** The questions that every game on this domain begins with, and whether it does. Each change is kept at once. */
export function WarmUp() {
  useStore(lang);
  const [kept, setKept] = useState<Kept | null>(null);
  const [at, setAt] = useState<number | null>(null); // which one is written now; one past the last: a new one
  const [out, setOut] = useState<number | null>(null); // which one may go
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const load = () => call<Kept>("GET", ofDomain(PATH)).then(setKept, (e) => setFailed(wordsOf(e)));
  useEffect(() => void load(), []);
  if (!kept) return failed ? <p class="error" role="alert">{failed}</p> : <Loading />;
  const { on, questions } = kept;
  /** Whether it was kept. Changed in another window meanwhile: what is there now is shown instead. */
  const save = async (now: Partial<Kept>) => {
    if (busy) return "";
    setBusy(true);
    setFailed("");
    try {
      setKept(await call<Kept>("PUT", ofDomain(PATH), { ...kept, ...now }));
      return "";
    } catch (e) {
      const stale = e instanceof Failed && e.fault === "changed", why = stale ? a.warmUpMoved : wordsOf(e);
      if (stale) await load();
      return why;
    } finally {
      setBusy(false);
    }
  };
  const keep = async (now: Partial<Kept>) => setFailed(await save(now));
  const move = (from: number, to: number) => void keep({ questions: questions.toSpliced(from, 1).toSpliced(to, 0, questions[from]!) });
  const full = questions.length >= LIMITS.warmUp;
  return (
    <>
      <section class="card warm-up-card">
        <h2>{a.warmUpTitle}</h2>
        <p>{a.warmUpWhat}</p>
        {questions.length > 0 ? <Switch on={on} title={a.warmUpOn} hint={on ? a.warmUpIsOn : a.warmUpIsOff} onChange={(on) => void keep({ on })} /> : <p class="quiet-note">{a.warmUpNone}</p>}
      </section>
      {failed && <p class="error" role="alert">{failed}</p>}
      {questions.length > 0 && (
        <ol class="card ad-rows warm-ups">
          {questions.map((q, i) => {
            const name = pick(q.text, lang.value);
            return (
              <li key={q.id ?? i}>
                <b class="nth">{i + 1}</b>
                <span><strong><Words of={q.text} /></strong><small>{q.options.filter((o) => o.correct).map((o) => pick(o.text, lang.value)).join(", ")}</small></span>
                <div class="on-it">
                  <button type="button" class="round" disabled={busy || !i} aria-label={`${a.moveUp}: ${name}`} title={a.moveUp} onClick={() => move(i, i - 1)}><Icon name="up" /></button>
                  <button type="button" class="round" disabled={busy || i === questions.length - 1} aria-label={`${a.moveDown}: ${name}`} title={a.moveDown} onClick={() => move(i, i + 1)}><Icon name="down" /></button>
                  <button type="button" class="round" disabled={busy} aria-label={`${t.edit}: ${name}`} title={t.edit} onClick={() => setAt(i)}><Icon name="pencil" /></button>
                  <button type="button" class="round" disabled={busy} aria-label={`${a.warmUpRemove}: ${name}`} title={a.warmUpRemove} onClick={() => setOut(i)}><Icon name="trash" /></button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div class="row"><button type="button" class="btn" disabled={busy || full} onClick={() => setAt(questions.length)}><Icon name="plus" />{a.warmUpAdd}</button></div>
      {full && <p class="fine">{fill(a.warmUpFull, { n: LIMITS.warmUp })}</p>}
      {at !== null && (
        <Write question={questions[at] ?? (newQuestion() as Question)} isNew={at >= questions.length} onClose={() => setAt(null)} onSave={async (now) => {
          const why = await save({ questions: questions.toSpliced(at, 1, now) });
          if (!why) setAt(null);
          return why;
        }} />
      )}
      {out !== null && <Ask question={a.warmUpRemoveAsk} yes={a.warmUpRemove} onYes={() => void keep({ questions: questions.toSpliced(out, 1) })} onClose={() => setOut(null)}>{questions[out] && <p>{pick(questions[out].text, lang.value)}</p>}</Ask>}
    </>
  );
}

/** The window where one of them is written. `onSave` gives back why it was not kept, or nothing. */
function Write({ question, isNew, onClose, onSave }: { question: Question; isNew: boolean; onClose: () => void; onSave: (now: Question) => Promise<string> }) {
  const [now, setNow] = useState(question);
  const [lg, setLg] = useState(lang.value);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const [asked, setAsked] = useState(false); // to save it: from then on what is missing is said
  const problems = slideProblems(now), title = isNew ? a.warmUpNew : a.warmUpEdit;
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
          <button type="button" class="btn" disabled={busy} onClick={() => void save()}>{a.warmUpSave}</button>
        </div>
      </div>
    </Dialog>
  );
}
