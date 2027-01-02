import { useEffect, useState } from "preact/hooks";
import type { Quiz } from "../../shared/quiz";
import { pick } from "../../shared/text";
import { type QuizCard, me, quizzes, useWho, wordsOf } from "../api";
import { Window } from "../art";
import { type FileWindows, fileWindows, newQuiz } from "../files";
import { StartDialog } from "../start";
import { useAI } from "../create";
import { shareQuiz } from "../link";
import { MakePublic, Stands, WhyNot, justSaved, standing } from "../share";
import { useStore } from "../store";
import { go } from "../route";
import { Ask, Icon, Loading, Page } from "../ui";
import { onToolChange } from "../webmcp";
import { counted, lang, t } from "../words";
import { Login } from "./account";
import { Nickname } from "./me";
import { ReportedQuestions } from "./reports";

/** An empty quiz of one's own, open to be written. */
export const create = async () => go(`/panel/${(await quizzes.create(newQuiz())).id}`);
/** The ways to make a quiz, always by the quizzes themselves. A file is brought in on the quiz's own page. */
export function MakeWays({ onNew }: { onNew: () => void }) {
  const ai = useAI();
  return <div class="make-ways"><button type="button" class="btn" onClick={onNew}><Icon name="plus" />{t.newQuiz}</button><a class="btn quiet" href={ai ? "/make?describe" : "/make"}><Icon name={ai ? "spark" : "search"} />{ai ? t.makeDescribed : t.make}</a></div>;
}

export function Panel() {
  const who = useWho();
  const [list, setList] = useState<QuizCard[] | null>(null);
  const [failed, setFailed] = useState("");
  const [naming, setNaming] = useState(false);
  const [removing, setRemoving] = useState<QuizCard | null>(null);
  const [starting, setStarting] = useState<QuizCard | null>(null);
  const [files, setFiles] = useState<{ windows: FileWindows; quiz: Quiz } | null>(null); // the one to download
  const [publishing, setPublishing] = useState<QuizCard | null>(null);
  const load = () => quizzes.mine().then((all) => (setList(all), all), (e) => (setFailed(wordsOf(e)), []));
  const share = (q: QuizCard, more: { asks?: boolean; onClose?: () => void } = {}) => shareQuiz(q, { ...more, onShared: load, onProblems: () => go(`/panel/${q.id}?check`) });
  const saved = useStore(justSaved);
  useEffect(() => {
    if (!who?.name || !saved) return;
    // Just made, and never sent to anybody: here is its link. Or not approved for the public list, and changed since: whether to send it again.
    void load().then((all) => {
      const quiz = all.find((q) => q.id === saved);
      justSaved.set(null);
      if (quiz?.shared?.standing === "refused") setPublishing(quiz);
      // Closed without a word is a "not now": it is not offered again by itself, but the button stays.
      else if (quiz?.shared?.standing === "private" && !quiz.shared.asked && !quiz.shared.link && !quiz.shared.hidden) share(quiz, { asks: true, onClose: () => void quizzes.share(quiz.id, false).then(load, () => {}) });
    });
  }, [saved, who?.id, who?.name]);
  useEffect(() => {
    if (!who) return;
    void load();
    return onToolChange(load);
  }, [who?.id]);
  if (who === undefined) return <Page title={t.panel}><Loading /></Page>;
  if (!who) return <Login stay />;
  if (!who.name && !naming) setNaming(true);
  if (naming) return <Nickname who={who} onDone={() => (setNaming(false), scrollTo(0, 0))} />;

  const act = async (what: () => Promise<unknown>) => {
    setFailed("");
    try {
      await what();
    } catch (e) {
      setFailed(wordsOf(e));
    }
  };
  const nameOf = (q: QuizCard) => pick(q.title, lang.value) || t.untitled;
  const publicOf = (q: QuizCard) => (q.shared && q.shared.standing !== "private" ? standing(q.shared) : t.shareQuiz);
  const copy = async (q: QuizCard) => {
    const { quiz } = await quizzes.get(q.id);
    const add = (s: string, more: string) => (s ? `${s} ${more}`.slice(0, 80) : s);
    await quizzes.create({ ...quiz, title: { ro: add(quiz.title.ro, "(copie)"), en: add(quiz.title.en, "(copy)") } });
    await load();
  };
  const ways = <MakeWays onNew={() => void act(create)} />;
  return (
    <>
      <Page title={t.panel} look="panel">
        {failed && <p class="error" role="alert">{failed}</p>}
        {!me.value?.owner && <ReportedQuestions />}{/* the owner has them in the admin, with the other questions to look at */}
        {!list ? <Loading /> : !list.length ? (
          <div class="card empty"><h2>{t.noQuizzes}</h2>{ways}</div>
        ) : (
          <>
          {ways}
          <ul class="quiz-list">
            {list.map((q) => (
              <li key={q.id} class="card">
                <a href={`/panel/${q.id}`} class="quiz-open"><Window seed={q.id} /><span><strong>{nameOf(q)}</strong><span class="quiz-facts"><small>{counted(q.questions, "question")}</small>{q.shared && <Stands shared={q.shared} />}</span></span></a>
                <div class="row">
                  <button type="button" class="btn small" onClick={() => setStarting(q)}><Icon name="play" />{t.start}</button>
                  <a class="btn small quiet" href={`/panel/${q.id}`}><Icon name="pencil" />{t.edit}</a>
                  <button type="button" class="btn small quiet" aria-label={`${t.share}: ${nameOf(q)}`} onClick={() => share(q)}><Icon name="share" />{t.share}</button>
                  <button type="button" class="round" title={publicOf(q)} aria-label={`${publicOf(q)}: ${nameOf(q)}`} onClick={() => setPublishing(q)}><Icon name="globe" /></button>
                  <button type="button" class="round" title={t.download} aria-label={`${t.download}: ${nameOf(q)}`} onClick={() => act(async () => { const [windows, { quiz }] = await Promise.all([fileWindows(), quizzes.get(q.id)]); setFiles({ windows, quiz }); })}><Icon name="download" /></button>
                  <button type="button" class="round" title={t.copy} aria-label={`${t.copy}: ${nameOf(q)}`} onClick={() => act(() => copy(q))}><Icon name="copy" /></button>
                  <button type="button" class="round" title={t.remove2} aria-label={`${t.remove2}: ${nameOf(q)}`} onClick={() => setRemoving(q)}><Icon name="trash" /></button>
                </div>
                {q.shared?.standing === "refused" && <div class="refused-row"><WhyNot why={q.shared.why} /><button type="button" class="btn small quiet" onClick={() => setPublishing(q)}>{t.shareAgain}</button></div>}
              </li>
            ))}
          </ul>
          </>
        )}
        <details class="card claude">
          <summary><Icon name="spark" />{t.withAssistant}</summary>
          <p>{t.assistantBody}</p>
          <p><a class="btn small quiet" href="/assistants">{t.assistantHow}</a></p>
        </details>
      </Page>
      {starting && <StartDialog quiz={starting} onShared={load} onClose={() => setStarting(null)} onProblems={() => go(`/panel/${starting.id}?check`)} />}
      {publishing?.shared && <MakePublic quiz={{ ...publishing, shared: publishing.shared }} onClose={() => setPublishing(null)} onChange={() => void load()} onProblems={() => go(`/panel/${publishing.id}?check`)} />}
      {files && <files.windows.Download quiz={files.quiz} onClose={() => setFiles(null)} />}
      {removing && <Ask question={`${t.removeAsk} ${lang.value === "ro" ? `„${nameOf(removing)}”` : `“${nameOf(removing)}”`}?`} yes={t.remove2} onClose={() => setRemoving(null)} onYes={() => act(async () => { await quizzes.remove(removing.id); await load(); })} />}
    </>
  );
}
