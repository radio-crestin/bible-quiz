import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { uncounted, wordIn } from "../shared/listed";
import { isRandom } from "../shared/random";
import { type Text, pick } from "../shared/text";
import { wakeAlone } from "./alone";
import { Failed, type QuizCard, type QuizFull, call, me, quizzes, startGame } from "./api";
import { Cover, Picture } from "./art";
import { Source, namesSources } from "./find";
import { useOnTop } from "./mine";
import { playOnline, useAct, useLobbies } from "./online";
import { pictureOf } from "./pictures";
import { go, useHold } from "./route";
import { shareQuiz } from "./link";
import { tell } from "./steps";
import { useStore } from "./store";
import { Dialog, Icon, type IconName, Words } from "./ui";
import { counted, lang, t } from "./words";
import { fill } from "./words-look";

/** How somebody plays: kept in this browser, so that the window opens with what they chose last. */
interface Choice { way: "friends" | "online" | "alone"; apart: boolean }
const CHOICE = "bq:start";
const kept = (): Choice => ({ way: "friends", apart: false, ...JSON.parse(localStorage.getItem(CHOICE) ?? "{}") });

type Chosen = Pick<QuizCard, "id" | "public" | "questions"> & { title: Text } & Partial<Pick<QuizCard, "description" | "keywords" | "sources" | "mine" | "shared">>;

/** On a screen that has only just come, a press is still the last one's, as in a double tap: it starts nothing, and changes no choice that lies where the button was. */
const TOO_SOON_MS = 500;

/** The ways to play a quiz and one button that goes on, for the window and for a page alike. `focus`: the keys begin at what is chosen. `onProblems`: its maker still has something to fill in. */
function useWays(quiz: Pick<QuizCard, "id" | "public">, { focus = false, onProblems }: { focus?: boolean; onProblems?: () => void } = {}) {
  const { act, busy, failed } = useAct();
  const [choice, setChoice] = useState(kept);
  const [asksRoom, setAsksRoom] = useState(false);
  const waiting = useLobbies(quiz.public).find((l) => l.quizId === quiz.id)?.waiting ?? 0;
  const way = choice.way === "online" && !quiz.public ? "friends" : choice.way; // nobody waits online for a quiz of one's own
  const choose = (part: Partial<Choice>) => {
    const all = { ...choice, ...part };
    localStorage.setItem(CHOICE, JSON.stringify(all));
    setChoice(all);
  };

  // The room is a screen of its own: going back, by any way there is, comes from it to the ways to play.
  useHold(asksRoom, () => setAsksRoom(false));
  const form = useRef<HTMLFormElement>(null), first = useRef(true), since = useRef(0);
  useLayoutEffect(() => {
    since.current = performance.now();
    if (first.current) return void (first.current = false);
    form.current!.querySelector<HTMLInputElement>("input:checked")!.focus({ preventScroll: true });
    const box = form.current!.closest(".dialog-in");
    if (box) box.scrollTo(0, 0);
    else if (form.current!.getBoundingClientRect().top < 0) form.current!.scrollIntoView(); // on a page: what is asked now is above what they had scrolled to
  }, [asksRoom]);

  const tooSoon = () => performance.now() - since.current < TOO_SOON_MS;
  // Alone nobody types a name: whoever has one that never stood beside the words that it is shown on the leaderboard sees it so here, and from then on it is.
  const who = useStore(me), onTop = useOnTop(), named = way === "alone" && quiz.public && !isRandom(quiz.id) && who && onTop ? who.topName ?? who.name : "";
  const seen = () => named && !who!.topName && void call<{ name: string }>("POST", `/api/me/name?of=${who!.id}`, { name: named, top: true }).then(({ name }) => me.value?.id === who!.id && me.set({ ...me.value, topName: name }), () => {}); // the end of the game asks, then
  const start = () => (way === "online" ? playOnline(quiz.id) : way === "alone" ? (wakeAlone(), seen(), startGame(quiz.id, { alone: true })) : startGame(quiz.id, { apart: choice.apart }));
  // While it starts, nothing is disabled: whoever uses the keys would lose their place if it failed.
  const goOn = () => {
    if (busy || tooSoon()) return;
    if (way === "friends" && !asksRoom) return setAsksRoom(true);
    void act(() => start().catch((e) => { if (!onProblems || !(e instanceof Failed) || e.fault !== "problems") throw e; onProblems(); }));
  };

  const option = (icon: IconName, title: string, hint: string, on: boolean, onPick: () => void, more?: ComponentChildren) => (
    <label key={title} class="way" onClick={(e) => e.detail > 0 && tooSoon() && e.preventDefault()}>
      <Icon name={icon} /><span><b>{title}</b><small>{hint}</small>{more}</span>
      <input type="radio" name="way" checked={on} autofocus={on && focus} onChange={onPick} />
    </label>
  );
  const asks = asksRoom ? (
    <section key="room" class="ways two" role="radiogroup" aria-labelledby="ways">
      <div class="ways-top"><button type="button" class="round" aria-label={t.back} title={t.back} onClick={() => setAsksRoom(false)}><Icon name="back" /></button><h3 id="ways">{t.roomAsk}</h3></div>
      {option("screen", t.roomSame, t.roomSameHint, !choice.apart, () => choose({ apart: false }))}
      {option("globe", t.roomApart, t.roomApartHint, choice.apart, () => choose({ apart: true }))}
    </section>
  ) : (
    <section key="ways" class="ways" role="radiogroup" aria-labelledby="ways">
      <div class="ways-top"><h3 id="ways">{t.howToPlay}</h3></div>
      {option("phone", t.wayFriends, t.wayFriendsHint, way === "friends", () => choose({ way: "friends" }))}
      {quiz.public && option("globe", t.wayOnline, t.wayOnlineHint, way === "online", () => choose({ way: "online" }), waiting > 0 && <em class="live">{counted(waiting, "waiting")}</em>)}
      {option("person", t.wayAlone, t.wayAloneHint, way === "alone", () => choose({ way: "alone" }), named && <small class="as-name"><Icon name="cup" /> {fill(t.topAs, { name: named })} <a class="link" href="/account">{t.change}</a></small>)}
    </section>
  );
  const foot = (
    <div class="start-foot">
      {failed && <p class="error" role="alert">{failed}</p>}
      {way === "friends" && !asksRoom
        ? <button key="on" type="submit" class="btn big">{t.wayOn}<Icon name="next" /></button>
        : <button key="play" type="submit" class="btn big" aria-disabled={busy}><Icon name="play" />{t.tabPlay}</button>}
    </div>
  );
  const sends = { ref: form, onSubmit: (e: Event) => (e.preventDefault(), goOn()), onKeyDown: (e: KeyboardEvent) => void (e.repeat && e.key === "Enter" && e.preventDefault()) };
  return { act, busy, sends, asks, foot, asksRoom, leaveRoom: () => setAsksRoom(false) };
}

/** Random questions are others each time: they have no leaderboard, and there is nothing to copy. */
const listed = (quiz: Pick<QuizCard, "id" | "public">) => quiz.public && !isRandom(quiz.id);

/** Whether the page of a quiz has its questions to read. Those drawn anew each time are not there, nor those of ebiblia.pro: src/worker/listed.ts. */
const readable = (id: string) => !isRandom(id) && !id.startsWith("eb-");

/** The same choices on a page that is about one quiz already. */
export function Ways({ quiz, onShared }: { quiz: Pick<QuizCard, "id" | "public" | "title"> & Partial<Pick<QuizCard, "mine" | "shared">>; onShared?: (now: QuizFull) => void }) {
  const { sends, asks, foot } = useWays(quiz);
  return <form {...sends} class="start-here">{asks}{foot}<button type="button" class="btn quiet" onClick={() => shareQuiz(quiz, { onShared })}><Icon name="share" />{t.share}</button>{listed(quiz) && <a class="link" href={`/top/${quiz.id}`}>{t.seeLeaderboard}</a>}</form>;
}

/** A quiz that was picked, ready-made or one's own: what it is, and how to play it. */
export function StartDialog({ quiz, onClose, onProblems, onShared }: { quiz: Chosen; onClose: () => void; onProblems?: () => void; onShared?: (now: QuizFull) => void }) {
  const who = useStore(me), { act, busy, sends, asks, foot, asksRoom, leaveRoom } = useWays(quiz, { focus: true, onProblems });
  useEffect(() => void (quiz.public && tell({ step: "quiz opened" })), []);
  const copy = async () => go(`/panel/${(await quizzes.create((await quizzes.get(quiz.id)).quiz)).id}`);
  const src = pictureOf(quiz.id), title = pick(quiz.title, lang.value);
  const says = <><h2>{title ? <Words of={quiz.title} /> : t.untitled}</h2><div class="face-foot"><span>{counted(quiz.questions, "question")}</span><button type="button" class="btn small quiet" onClick={() => shareQuiz(quiz, { onShared, onProblems })}><Icon name="share" />{t.share}</button></div></>;
  const about = quiz.description && { ro: uncounted(quiz.description.ro), en: uncounted(quiz.description.en) }, told = about && pick(about, lang.value), more = Boolean(quiz.keywords?.length || (namesSources && quiz.sources));
  return (
    <Dialog onClose={onClose} onBack={asksRoom ? leaveRoom : undefined} label={asksRoom ? t.roomAsk : t.howToPlay}>
      <form {...sends} class="quiz-dialog">
        {src ? <header class="face drawn"><Picture src={src} /><div>{says}</div></header> : <Cover seed={quiz.id}>{says}</Cover>}
        {asks}
        {foot}
        {(told || quiz.public || more) && (
          <section class="start-about">
            {told && <p><Words of={about} /></p>}
            {quiz.public && (
              <div class="row">
                <a class="link" href={`/quiz/${quiz.id}`}>{readable(quiz.id) ? wordIn("seeAsks", lang.value) : t.quizPage}</a>
                {listed(quiz) && <a class="link" href={`/top/${quiz.id}`}>{t.seeLeaderboard}</a>}
                {who && listed(quiz) && <button type="button" class="link" disabled={busy} onClick={() => act(copy)}>{t.copyToPanel}</button>}
              </div>
            )}
            {more && (
              <details>
                <summary>{t.aboutQuiz}</summary>
                {quiz.keywords?.length ? <p>{quiz.keywords.map((k) => pick(k, lang.value)).join(" · ")}</p> : null}
                {namesSources && quiz.sources && <p>{t.source} {quiz.sources.map((source, i) => <>{i > 0 && ", "}<Source of={source} /></>)}</p>}
              </details>
            )}
          </section>
        )}
      </form>
    </Dialog>
  );
}
