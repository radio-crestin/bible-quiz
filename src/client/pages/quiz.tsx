import { useEffect, useState } from "preact/hooks";
import { MADE } from "../../shared/limits";
import { type Group, type QuizFacts, type Subjects, type Theme, asksOf, groupsOf, inList, isTheme, keptIn, linksTo, listAt, quizTitle, themesOf, titled, uncounted, wordIn } from "../../shared/listed";
import { pick } from "../../shared/text";
import { Failed, call, wordsOf } from "../api";
import { Cover, Picture } from "../art";
import { Source } from "../find";
import { pictureOf } from "../pictures";
import { path, toPlace } from "../route";
import { Ways } from "../start";
import { Loading, Notice, Nowhere, Page, Words, useTitle } from "../ui";
import { counted, lang, t } from "../words";

/** What the server put in the page beside its words, so that nothing is asked for twice and nothing jumps: src/worker/head.ts. Only for the page that was opened, and only once. */
let given = ((written) => (written ? (JSON.parse(written) as { page: string; what: unknown }) : null))(document.getElementById("given")?.textContent);
function useGiven<T>(from: string) {
  const [got, setGot] = useState<T | null>(() => {
    const first = given?.page === path.value ? (given.what as T) : null;
    given = null;
    return first;
  });
  const [failed, setFailed] = useState<unknown>(null);
  const load = () => (setFailed(null), void call<T>("GET", from).then(setGot, setFailed));
  useEffect(() => void (got || load()), []);
  return { got, failed, load };
}
const Trouble = ({ why, again }: { why: unknown; again: () => void }) =>
  why instanceof Failed && why.fault === "missing" ? <Nowhere /> : <Notice title={t.appName}><p class="error" role="alert">{wordsOf(why)}</p><button type="button" class="btn big" onClick={again}>{t.again}</button><a class="link" href="/">{t.home}</a></Notice>;

/** A public quiz, at an address that can be sent and found: what it is, how to play it, and its questions, closed until somebody wants to read them. */
export function QuizPage({ id }: { id: string }) {
  const { got: quiz, failed, load } = useGiven<QuizFacts>(`/api/quizzes/${id}/page`);
  useTitle(quiz && titled(quizTitle(quiz, lang.value), lang.value));
  if (failed) return <Trouble why={failed} again={load} />;
  if (!quiz) return <Page title={t.appName}><Loading /></Page>;
  const { title, description, questions, asks, kept, drawn, sources, others, theme = MADE } = quiz, src = pictureOf(id), l = lang.value;
  const lead = uncounted(pick(description, l));
  return (
    <Page look="quiz-page" title={<Words of={title} />} lead={<>{counted(questions, "question")}{lead && ` · ${lead}`}</>}>
      <section class="card quiz-play">
        {src ? <Picture src={src} /> : <Cover seed={id}><Words of={title} /></Cover>}
        <Ways quiz={{ id, public: true }} />
      </section>
      <section class="card quiz-asks">
        {drawn && <p>{wordIn("drawn", l)}</p>}
        {asks.length > 0 && <details><summary>{t.seeAsks}</summary><p class="fine">{wordIn("noAnswers", l)}</p><div dangerouslySetInnerHTML={{ __html: asksOf(quiz, l) }} /></details>}
        {kept > 0 && <p>{keptIn(kept, l)}</p>}
        {sources.length > 0 && <p class="fine">{wordIn("source", l)} {sources.map((source, i) => <>{i > 0 && ", "}<Source of={source} /></>)}</p>}
      </section>
      <section class="card">
        <h2>{wordIn("others", l)}</h2>
        {others.length > 0 && <div dangerouslySetInnerHTML={{ __html: linksTo(others, l) }} />}
        <p><a class="link" href={listAt(theme)}>{inList(theme, "title", l)}</a></p>
      </section>
    </Page>
  );
}

/** The public quizzes by name: every theme with what it has, or one theme's quizzes. The first page is where people look for one; here all of them stand, for whoever wants to see them, and for a search. */
export function AllQuizzes({ theme }: { theme: string }) {
  if (theme && !isTheme(theme)) return <Nowhere />;
  return <List key={theme} of={(theme || "all") as Theme | "all"} />;
}
function List({ of }: { of: Theme | "all" }) {
  const { got, failed, load } = useGiven<Subjects[] | Group[]>(of === "all" ? "/api/listed" : `/api/listed/${of}`), l = lang.value;
  useTitle(titled(inList(of, "title", l), l));
  useEffect(() => void (got && toPlace(location.hash)), [got]); // a link to one of its subjects
  if (failed) return <Trouble why={failed} again={load} />;
  return (
    <Page look="listed" title={inList(of, "title", l)} lead={inList(of, "lead", l)}>
      {got ? <div class="listed-in" dangerouslySetInnerHTML={{ __html: of === "all" ? themesOf(got as Subjects[], l) : groupsOf(got as Group[], l) }} /> : <Loading />}
    </Page>
  );
}
