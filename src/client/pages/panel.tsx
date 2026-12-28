import { useEffect, useState } from "preact/hooks";
import type { Quiz } from "../../shared/quiz";
import { pick } from "../../shared/text";
import { type QuizCard, type Viewer, call, me, quizzes, signedOut, wordsOf } from "../api";
import { Window } from "../art";
import { type FileWindows, fileWindows, newQuiz } from "../files";
import { Ways } from "../online";
import { go } from "../route";
import { useStore } from "../store";
import { Ask, Dialog, Icon, Loading, TopBar } from "../ui";
import { onToolChange } from "../webmcp";
import { counted, lang, t } from "../words";
import { CopyLink } from "./host";
import { Login } from "./account";
import { MyAccount, Nickname } from "./me";

const PLUGIN = ["/plugin marketplace add radio-crestin/bible-quiz", "/plugin install bible-quiz@bible-quiz"];

export function Panel() {
  const who = useStore(me);
  const [list, setList] = useState<QuizCard[] | null>(null);
  const [failed, setFailed] = useState("");
  const [naming, setNaming] = useState(false);
  const [removing, setRemoving] = useState<QuizCard | null>(null);
  const [starting, setStarting] = useState<QuizCard | null>(null);
  const [files, setFiles] = useState<{ windows: FileWindows; quiz?: Quiz } | null>(null); // with a quiz: to download it
  const load = () => quizzes.list("mine").then(setList, (e) => setFailed(wordsOf(e)));
  useEffect(() => {
    if (!who) return;
    void load();
    return onToolChange(load);
  }, [who?.id]);
  useEffect(() => {
    // From another window, someone else may have signed in meanwhile: this page then shows their quizzes, and not the last person's.
    const look = () => call<Viewer | null>("GET", "/api/me").then((now) => now?.id !== me.value?.id && me.set(now), () => {});
    addEventListener("focus", look);
    return () => removeEventListener("focus", look);
  }, []);
  if (who === undefined) return <><TopBar account={false} /><Loading /></>;
  if (!who) return <Login stay />;
  if (!who.name && !naming) setNaming(true);
  if (naming) return <><TopBar account={false} /><Nickname who={who} onDone={() => (setNaming(false), scrollTo(0, 0))} /></>;

  const act = async (what: () => Promise<unknown>) => {
    setFailed("");
    try {
      await what();
    } catch (e) {
      setFailed(wordsOf(e));
    }
  };
  const nameOf = (q: QuizCard) => pick(q.title, lang.value) || t.untitled;
  const open = async (quiz: unknown) => go(`/panel/${(await quizzes.create(quiz)).id}`);
  const copy = async (q: QuizCard) => {
    const { quiz } = await quizzes.get(q.id);
    const add = (s: string, more: string) => (s ? `${s} ${more}`.slice(0, 80) : s);
    await quizzes.create({ ...quiz, title: { ro: add(quiz.title.ro, "(copie)"), en: add(quiz.title.en, "(copy)") } });
    await load();
  };
  const leave = () => call("POST", "/api/auth/sign-out", {}).then(() => (signedOut(), go("/")));
  return (
    <div class="panel">
      <TopBar account={false} />
      <main>
        <div class="home-head">
          <div><h1>{t.panel}</h1><p class="who">{who.name}<button type="button" class="link" onClick={() => act(leave)}>{t.signOut}</button></p></div>
          <div class="row">
            <button type="button" class="btn quiet" onClick={() => act(async () => setFiles({ windows: await fileWindows() }))}><Icon name="upload" />{t.import}</button>
            <button type="button" class="btn emerald" onClick={() => act(() => open(newQuiz()))}><Icon name="plus" />{t.newQuiz}</button>
          </div>
        </div>
        {failed && <p class="error" role="alert">{failed}</p>}
        {!list ? <Loading /> : !list.length ? (
          <div class="card empty"><h2>{t.noQuizzes}</h2><p>{t.noQuizzesHint}</p><a class="btn sapphire" href="/">{t.pickTitle}</a></div>
        ) : (
          <ul class="quiz-list">
            {list.map((q) => (
              <li key={q.id} class="card">
                <a href={`/panel/${q.id}`} class="quiz-open"><Window seed={q.id} wide /><span><strong>{nameOf(q)}</strong><small>{counted(q.questions, "question")} · {q.public ? t.public : t.private}</small></span></a>
                <div class="row">
                  <button type="button" class="btn small emerald" onClick={() => setStarting(q)}><Icon name="play" />{t.start}</button>
                  <a class="btn small quiet" href={`/panel/${q.id}`}><Icon name="pencil" />{t.edit}</a>
                  <button type="button" class="round" title={t.download} aria-label={`${t.download}: ${nameOf(q)}`} onClick={() => act(async () => { const [windows, { quiz }] = await Promise.all([fileWindows(), quizzes.get(q.id)]); setFiles({ windows, quiz }); })}><Icon name="download" /></button>
                  <button type="button" class="round" title={t.copy} aria-label={`${t.copy}: ${nameOf(q)}`} onClick={() => act(() => copy(q))}><Icon name="copy" /></button>
                  <button type="button" class="round" title={t.remove2} aria-label={`${t.remove2}: ${nameOf(q)}`} onClick={() => setRemoving(q)}><Icon name="trash" /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <details class="card claude">
          <summary><Icon name="spark" />{t.withClaude}</summary>
          <p>{t.claudeBody}</p>
          {PLUGIN.map((line) => <p key={line} class="command"><code>{line}</code><CopyLink text={line} label={t.copyText} /></p>)}
          <p>{t.claudeSite} <b>{location.origin}</b></p>
          <p>{t.claudeMcp}</p>
          <p class="command"><code>{`${location.origin}/mcp`}</code><CopyLink text={`${location.origin}/mcp`} label={t.copyText} /></p>
        </details>
        <MyAccount who={who} />
      </main>
      {starting && <Dialog label={t.howToPlay} onClose={() => setStarting(null)}><h2>{nameOf(starting)}</h2><Ways quiz={starting} onProblems={() => go(`/panel/${starting.id}?check`)} /></Dialog>}
      {files && (files.quiz ? <files.windows.Download quiz={files.quiz} onClose={() => setFiles(null)} /> : <files.windows.Import onImport={open} onClose={() => setFiles(null)} />)}
      {removing && <Ask question={`${t.removeAsk} ${lang.value === "ro" ? `„${nameOf(removing)}”` : `“${nameOf(removing)}”`}?`} yes={t.remove2} onClose={() => setRemoving(null)} onYes={() => act(async () => { await quizzes.remove(removing.id); await load(); })} />}
    </div>
  );
}
