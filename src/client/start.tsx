import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { type Country, LEAST_QUESTIONS } from "../shared/battle";
import { type Theme, uncounted, wordIn } from "../shared/listed";
import { drawName, isRandom } from "../shared/random";
import { type Text, pick } from "../shared/text";
import { wakeAlone } from "./alone";
import { Failed, type QuizCard, type Subject, call, me, quizzes, startGame } from "./api";
import { Cover, Picture, TILES } from "./art";
import { CountryList, LandMap, useShapes } from "./battle";
import { chooseCountry, countryName, useCountry } from "./country";
import { Credit, Source, namesSources } from "./find";
import { useOnTop } from "./mine";
import { playOnline, useAct, useLobbies } from "./online";
import { pictureOf } from "./pictures";
import { back, go, useHold } from "./route";
import { tell } from "./steps";
import { useStore } from "./store";
import { Back, Dialog, Icon, type IconName, LanguageButton, Words, useTitle } from "./ui";
import { counted, lang, t } from "./words";
import { fill } from "./words-look";

/** The way into a game: which one, who with, and it begins. One question on each screen, and a tap on its answer goes on by itself. */

type Who = "alone" | "room" | "apart" | "online";
/** How somebody played last with questions at random: kept in this browser, so that one press plays the same again. `about`: a theme, or null for the whole Bible. */
interface Last { map: boolean; who: Who; about: string | null }
const LAST = "bq:last";
export const lastPlayed = (): Last | null => JSON.parse(localStorage.getItem(LAST) ?? "null");
const ASKS = 15; // questions in a random quiz; for a map the server says how many it needs
const ABOUT = ["people", "events", "books", "topics"] as const satisfies Theme[];
const ENOUGH = 3; // ready quizzes of a theme, for questions from it alone

/** Starts it, with other questions each time. Online it goes where somebody waits already, as any questions will do. */
export async function playRandom(how: Last, country: Country, waiting?: string) {
  const id = drawName({ count: ASKS, about: how.about });
  if (how.who === "alone") wakeAlone();
  localStorage.setItem(LAST, JSON.stringify(how));
  if (how.who === "online") return playOnline(waiting ?? id);
  return startGame(id, { alone: how.who === "alone", apart: how.who === "apart", battle: how.map ? country : undefined });
}
export const saysLast = ({ map, who }: Last) => `${map ? t.battle : t.gamePoints}, ${{ alone: t.lastAlone, room: t.lastRoom, apart: t.lastApart, online: t.lastOnline }[who]}`;

type Chosen = Pick<QuizCard, "id" | "public" | "questions"> & { title: Text } & Partial<Pick<QuizCard, "description" | "keywords" | "sources">>;
type Asked = "game" | "who" | "change" | "about" | "country";

/** On a screen that has only just come, a press is still the last one's, as in a double tap: it answers nothing. */
const TOO_SOON_MS = 400;

const SHAPES = ["M128 40 226 210H30z", "M128 24 232 128 128 232 24 128z", "M128 28a100 100 0 1 0 0 200 100 100 0 0 0 0-200z", "M40 40h176v176H40z"];
/** What each game looks like. */
const FourAnswers = () => <span class="four" aria-hidden="true">{TILES.map(({ name }, n) => <i key={name} class={name}><svg viewBox="0 0 256 256"><path d={SHAPES[n]} /></svg></i>)}</span>;
/** A map on which a game is under way: everybody's part around a corner of it. */
function SomeMap({ country }: { country: Country }) {
  const shapes = useShapes(country);
  if (!shapes) return <LandMap shapes={null} label="" />;
  const { w, h, regions } = shapes, corners = [[w, h * 0.7], [0, h * 0.7], [w / 2, 0]] as const, each = Math.max(1, Math.floor(regions.length / 4)), owners = regions.map(() => -1);
  for (let n = 0; n < each; n++) corners.forEach(([x, y], side) => {
    const free = owners.flatMap((owner, r) => (owner < 0 ? [r] : [])), far = (r: number) => Math.hypot(regions[r]!.at[0] - x, regions[r]!.at[1] - y);
    if (free.length > 1) owners[free.reduce((a, b) => (far(b) < far(a) ? b : a))] = side;
  });
  return <LandMap shapes={shapes} owners={owners} label="" />;
}

/** The screens, one after another. `quiz`: one that was picked; none, and the questions are drawn at random. `onProblems`: its maker still has something to fill in. */
function useWay(quiz: Pick<Chosen, "id" | "public" | "questions"> | null, onProblems?: () => void) {
  const Heading = quiz ? "h3" : "h1"; // a quiz has its own name over it
  const { act, busy, failed } = useAct();
  const [asked, setAsked] = useState<Asked[]>(["game"]), at = asked.at(-1)!;
  const [how, setHow] = useState({ map: true, about: null as string | null });
  const country = useCountry(), lobbies = useLobbies(!quiz || quiz.public);
  const on = (next: Asked) => setAsked((all) => [...all, next]), leave = () => setAsked((all) => (all.length > 1 ? all.slice(0, -1) : all)), toWho = () => setAsked(["game", "who"]);
  // Each screen is a step of the browser's own way back.
  useHold(asked.length > 1, leave);
  useHold(asked.length > 2, leave);
  useHold(asked.length > 3, leave);

  const heading = useRef<HTMLHeadingElement>(null), since = useRef(0), first = useRef(true);
  useLayoutEffect(() => {
    since.current = performance.now();
    if (first.current) return void (first.current = false);
    heading.current?.focus({ preventScroll: true });
    const box = heading.current?.closest(".dialog-in");
    if (box) box.scrollTo(0, 0);
    else if (heading.current && heading.current.getBoundingClientRect().top < 0) heading.current.closest("main > *, main")!.scrollIntoView();
  }, [at]);
  /** The answer to what is asked: not the second press of a double tap, nor a key that is still held down. */
  const taps = (then: () => void) => (e: MouseEvent) => { if (!busy && !(e.detail > 0 && performance.now() - since.current < TOO_SOON_MS)) then(); };

  // Alone nobody types a name: whoever has one that never stood beside the words that it is shown on the leaderboard sees it so here, and from then on it is.
  const who = useStore(me), onTop = useOnTop(), named = quiz?.public && !isRandom(quiz.id) && who && onTop ? who.topName ?? who.name : "";
  const seen = () => named && !who!.topName && void call<{ name: string }>("POST", `/api/me/name?of=${who!.id}`, { name: named, top: true }).then(({ name }) => me.value?.id === who!.id && me.set({ ...me.value, topName: name }), () => {}); // the end of the game asks, then
  const waits = lobbies.find((lobby) => !quiz || lobby.quizId === quiz.id);
  const start = (who: Who) => act(async () => {
    if (!quiz) return playRandom({ ...how, who }, country, how.about ? undefined : waits?.quizId);
    if (who === "online") return playOnline(quiz.id);
    if (who === "alone") (wakeAlone(), seen());
    await startGame(quiz.id, { alone: who === "alone", apart: who === "apart", battle: how.map ? country : undefined }).catch((e) => { if (!onProblems || !(e instanceof Failed) || e.fault !== "problems") throw e; onProblems(); });
  });

  const answer = (icon: IconName, title: string, hint: string, then: () => void, more?: ComponentChildren) => (
    <button key={title} type="button" class="pick" aria-disabled={busy || undefined} onClick={taps(then)}><Icon name={icon} /><span><b>{title}</b><small>{hint}</small>{more}</span><Icon name="next" /></button>
  );
  const game = (map: boolean, picture: ComponentChildren, title: string, hint: string, off = false) => (
    <button key={title} type="button" class="pick of-game" disabled={off} onClick={taps(() => (setHow({ ...how, map }), on("who")))}><span class="its-picture">{picture}</span><span><b>{title}</b><small>{hint}</small></span></button>
  );
  const few = quiz !== null && quiz.questions < LEAST_QUESTIONS, title = { game: t.whichGame, who: t.whoWith, change: t.whatChange, about: t.asksAbout, country: t.whichMap }[at];
  const about = how.about ? `${t.asksFrom} ${t[how.about as Theme]}` : t.wholeBible;
  const changes = at === "who" && (how.map || !quiz);
  const body = (
    <div key={at} class="way-asks" aria-busy={busy}>
      {changes && (
        <div class="with-what">
          <span class="its-picture">{how.map ? <LandOf country={country} /> : <FourAnswers />}</span>
          <p><b>{how.map ? countryName(country) : about}</b>{how.map && !quiz && <small>{about}</small>}</p>
          <button type="button" class="btn small quiet" onClick={taps(() => on(!how.map ? "about" : quiz ? "country" : "change"))}>{t.change}</button>
        </div>
      )}
      <Heading ref={heading} class="asks-now" tabIndex={-1}>{title}</Heading>
      {at === "game" ? <>
        {game(true, <SomeMap country={country} />, t.battle, few ? t.battleFew : t.gameMapHint, few)}
        {game(false, <FourAnswers />, t.gamePoints, t.gamePointsHint)}
      </> : at === "who" ? <>
        {answer(how.map ? "robot" : "person", t.wayAlone, how.map ? t.aloneMapHint : t.wayAloneHint, () => void start("alone"))}
        {answer("people", t.whoRoom, t.whoRoomHint, () => void start("room"))}
        {answer("phone", t.whoApart, t.whoApartHint, () => void start("apart"))}
        {!how.map && (!quiz || quiz.public) && answer("globe", t.whoOnline, t.whoOnlineHint, () => void start("online"), waits && <em class="live">{counted(waits.waiting, "waiting")}</em>)}
        {named && !how.map && <p class="as-name"><Icon name="cup" /> {fill(t.topAs, { name: named })} <a class="link" href="/account">{t.change}</a></p>}
      </> : at === "change" ? <>
        {answer("map", countryName(country), t.changeMap, () => on("country"))}
        {answer("list", about, t.changeAsks, () => on("about"))}
      </> : at === "about" ? <About now={how.about} answer={answer} onPick={(about) => (setHow({ ...how, about }), toWho())} />
      : <CountryList now={country} onPick={(next) => (chooseCountry(next), toWho())} />}
      {failed && <p class="error" role="alert">{failed}</p>}
    </div>
  );
  return { act, busy, body, title, leave: asked.length > 1 ? leave : undefined };
}
const LandOf = ({ country }: { country: Country }) => <LandMap shapes={useShapes(country)} label="" />;

/** Everything, or one of the broad themes that this site has enough of; or a quiz from the list, which is a page of its own. */
function About({ now, answer, onPick }: { now: string | null; answer: (icon: IconName, title: string, hint: string, then: () => void, more?: ComponentChildren) => ComponentChildren; onPick: (about: string | null) => void }) {
  const [subjects, setSubjects] = useState<Subject[]>([]);
  useEffect(() => void quizzes.subjects().then(setSubjects, () => {}), []); // without them there is still everything
  const has = (theme: Theme) => subjects.filter((s) => s.theme === theme).reduce((sum, s) => sum + s.count, 0) >= ENOUGH;
  const icons = { people: "person", events: "spark", books: "book", topics: "list" } as const, hints = { people: t.peopleHint, events: t.eventsHint, books: t.booksHint, topics: t.topicsHint };
  const mark = (is: boolean) => is && <em class="live">{t.isChosen}</em>;
  return (
    <>
      {answer("dice", t.wholeBible, t.wholeBibleHint, () => onPick(null), mark(!now))}
      {ABOUT.filter(has).map((theme) => answer(icons[theme], t[theme], hints[theme], () => onPick(theme), mark(now === theme)))}
      {answer("search", t.oneQuiz, t.oneQuizHint, () => go("/quizzes"))}
    </>
  );
}

/** The way into a game with questions at random: a page of its own, on the stage. */
export function WayIn() {
  const { body, title, leave } = useWay(null);
  useTitle(title);
  return <div class="play"><header class="play-top"><Back onBack={leave ?? back} /><span class="play-corner"><LanguageButton /></span></header><main class="way-in">{body}{namesSources && <Credit />}</main></div>;
}

/** Random questions are others each time: they have no leaderboard, and there is nothing to copy. */
const listed = (quiz: Pick<QuizCard, "id" | "public">) => quiz.public && !isRandom(quiz.id);

/** Whether the page of a quiz has its questions to read. Those drawn anew each time are not there, nor those of ebiblia.pro: src/worker/listed.ts. */
const readable = (id: string) => !isRandom(id) && !id.startsWith("eb-");

/** The same on a page that is about one quiz already. */
export function Ways({ quiz }: { quiz: Pick<QuizCard, "id" | "public" | "questions"> }) {
  const { body, leave } = useWay(quiz);
  return <div class="start-here">{leave && <Back onBack={leave} />}{body}{listed(quiz) && <a class="link" href={`/top/${quiz.id}`}>{t.seeLeaderboard}</a>}</div>;
}

/** A quiz that was picked, ready-made or one's own: what it is, and how to play it. */
export function StartDialog({ quiz, onClose, onProblems }: { quiz: Chosen; onClose: () => void; onProblems?: () => void }) {
  const who = useStore(me), { act, busy, body, title: asks, leave } = useWay(quiz, onProblems);
  useEffect(() => void (quiz.public && tell({ step: "quiz opened" })), []);
  const copy = async () => go(`/panel/${(await quizzes.create((await quizzes.get(quiz.id)).quiz)).id}`);
  const src = pictureOf(quiz.id), title = pick(quiz.title, lang.value);
  const says = <><h2>{title ? <Words of={quiz.title} /> : t.untitled}</h2><span>{counted(quiz.questions, "question")}</span></>;
  const about = quiz.description && { ro: uncounted(quiz.description.ro), en: uncounted(quiz.description.en) }, told = about && pick(about, lang.value), more = Boolean(quiz.keywords?.length || (namesSources && quiz.sources));
  return (
    <Dialog onClose={onClose} onBack={leave} label={asks}>
      <div class="quiz-dialog">
        {src ? <header class="face drawn"><Picture src={src} /><div>{says}</div></header> : <Cover seed={quiz.id}>{says}</Cover>}
        <section class="ways">{leave && <Back onBack={leave} />}{body}</section>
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
      </div>
    </Dialog>
  );
}
