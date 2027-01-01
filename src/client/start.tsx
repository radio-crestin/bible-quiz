import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { type Country, LEAST_QUESTIONS } from "../shared/battle";
import { uncounted, wordIn } from "../shared/listed";
import { EVERY, PARTS, type Part, partName, partsIn, partsTitle } from "../shared/parts";
import { drawName, drawOf, isRandom } from "../shared/random";
import { type Text, pick } from "../shared/text";
import { wakeAlone } from "./alone";
import { Failed, type QuizCard, type QuizFull, call, me, quizzes, startGame } from "./api";
import { Cover, Picture, TILES } from "./art";
import { CountryList, LandMap, useShapes } from "./battle";
import { chooseCountry, countryName, useCountry } from "./country";
import { Credit, Source, namesSources } from "./find";
import { HowTo } from "./how-to";
import { useOnTop } from "./mine";
import { playOnline, useAct, useLobbies } from "./online";
import { pictureOf } from "./pictures";
import { back, go, useHold } from "./route";
import { shareQuiz } from "./link";
import { tell } from "./steps";
import { useStore } from "./store";
import { Back, Dialog, Icon, type IconName, TopBar, Words, useTitle } from "./ui";
import { counted, lang, t } from "./words";
import { fill } from "./words-look";

/**
 * The way into a game: which one, what the questions are from, and who with; with friends also which questions. One thing on each screen, and a tap on an answer goes on by itself.
 * What the questions are from is asked only until somebody has chosen: after that it stands over the other screens, to be changed.
 */
type Who = "alone" | "friends" | "online";
export const ASKS = 15; // questions in a random quiz; for a map the server says how many it needs

/** The parts of the Bible that somebody chose, in this browser; null until they did. */
const CHOSEN = "bq:parts";
export const chosenParts = (): Part[] | null => partsIn(localStorage.getItem(CHOSEN));
export const keepParts = (some: Part[]) => localStorage.setItem(CHOSEN, some.join(""));

/** How a game was played last in this browser: that answer stands out the next time. */
const CHOICE = "bq:start";
const lastWho = (): Who | null => JSON.parse(localStorage.getItem(CHOICE) ?? "{}").way ?? null;
const keepWho = (way: Who) => localStorage.setItem(CHOICE, JSON.stringify({ way }));

/** Which game somebody chose before they went to have a quiz made, or to pick one from the list, for their friends: there it is not asked again. */
const MEANT = "bq:meant", MEANT_MS = 30 * 60_000;
interface Meant { map: boolean; at: number }
const means = (map: boolean) => sessionStorage.setItem(MEANT, JSON.stringify({ map, at: Date.now() } satisfies Meant));
const meant = (): Meant | null => {
  const last = JSON.parse(sessionStorage.getItem(MEANT) ?? "null") as Meant | null;
  return last && Date.now() - last.at < MEANT_MS ? last : null;
};

type Chosen = Pick<QuizCard, "id" | "public" | "questions"> & { title: Text } & Partial<Pick<QuizCard, "description" | "keywords" | "sources" | "mine" | "shared">>;
type Asked = "game" | "parts" | "who" | "asks" | "change" | "country";

/** On a screen that has only just come, a press is still the last one's, as in a double tap: it answers nothing. */
const TOO_SOON_MS = 400;
/** The screens of a way, one after another: each begins at its top, with its question told to who can't see it. `taps`: an answer to what is asked now, and not the second press of a double tap, nor a key that is still held down. */
export function useScreen(at: string, busy: boolean) {
  const heading = useRef<HTMLHeadingElement>(null), since = useRef(0), first = useRef(true);
  useLayoutEffect(() => {
    since.current = performance.now();
    if (first.current) return void (first.current = false);
    heading.current?.focus({ preventScroll: true });
    const box = heading.current?.closest(".dialog-in");
    if (box) box.scrollTo(0, 0);
    else if (heading.current && heading.current.getBoundingClientRect().top < 0) heading.current.closest("main > *, main")!.scrollIntoView();
  }, [at]);
  return { heading, taps: (then: () => void) => (e: MouseEvent) => { if (!busy && !(e.detail > 0 && performance.now() - since.current < TOO_SOON_MS)) then(); } };
}

/** One of the answers, as a large card. `usual`: the one that stands out. */
export const Pick = ({ icon, title, hint, usual, busy, onClick, children }: { icon: IconName; title: string; hint: string; usual?: boolean; busy?: boolean; onClick: (e: MouseEvent) => void; children?: ComponentChildren }) => (
  <button type="button" class={`pick ${usual ? "usual" : ""}`} aria-disabled={busy || undefined} onClick={onClick}><Icon name={icon} /><span><b>{title}</b><small>{hint}</small>{children}</span><Icon name="next" /></button>
);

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
  const [before] = useState(() => (quiz ? meant() : null)), few = quiz !== null && quiz.questions < LEAST_QUESTIONS;
  const [asked, setAsked] = useState<Asked[]>(before ? ["game", "who"] : ["game"]), at = asked.at(-1)!;
  const [map, setMap] = useState(before ? before.map && !few : true), [parts, setParts] = useState(chosenParts);
  const country = useCountry(), lobbies = useLobbies(!quiz || quiz.public);
  const on = (next: Asked) => setAsked((all) => [...all, next]), leave = () => setAsked((all) => (all.length > 1 ? all.slice(0, -1) : all));
  /** From a change, back to who they play with, with no way back to the change. */
  const toWho = () => setAsked((all) => [...all.slice(0, all.indexOf("game") + 1), "who"]);
  // Each screen is a step of the browser's own way back.
  useHold(asked.length > 1, leave);
  useHold(asked.length > 2, leave);
  useHold(asked.length > 3, leave);

  const { heading, taps } = useScreen(at, busy);

  // Alone nobody types a name: whoever has one that never stood beside the words that it is shown on the leaderboard sees it so here, and from then on it is.
  const account = useStore(me), onTop = useOnTop(), named = quiz?.public && !isRandom(quiz.id) && account && onTop ? account.topName ?? account.name : "";
  const seen = () => named && !account!.topName && void call<{ name: string }>("POST", `/api/me/name?of=${account!.id}`, { name: named, top: true }).then(({ name }) => me.value?.id === account!.id && me.set({ ...me.value, topName: name }), () => {}); // the end of the game asks, then
  const last = lastWho(), open = !quiz || quiz.public, battle = map ? country : undefined, id = quiz?.id ?? drawName({ count: ASKS, about: null, parts: parts ?? EVERY });
  const here = lobbies.filter((l) => l.battle === battle && (quiz ? l.quizId === quiz.id : Boolean(drawOf(l.quizId)))).reduce((sum, l) => sum + l.waiting, 0);
  const start = (who: Who) => act(async () => {
    keepWho(who);
    sessionStorage.removeItem(MEANT);
    if (who === "online") return playOnline(id, { battle });
    if (who === "alone") (wakeAlone(), map || seen());
    await startGame(id, { alone: who === "alone", apart: who === "friends", battle }).catch((e) => { if (!onProblems || !(e instanceof Failed) || e.fault !== "problems") throw e; onProblems(); });
  });

  const answer = (icon: IconName, title: string, hint: string, then: () => void, more?: ComponentChildren, usual = false) => <Pick key={title} icon={icon} title={title} hint={hint} usual={usual} busy={busy} onClick={taps(then)}>{more}</Pick>;
  const game = (its: boolean, picture: ComponentChildren, title: string, hint: string, off = false) => (
    <button key={title} type="button" class="pick of-game" disabled={off} onClick={taps(() => (setMap(its), on(quiz || parts ? "who" : "parts")))}><span class="its-picture">{picture}</span><span><b>{title}</b><small>{hint}</small></span>{!off && <em class="play-it" aria-hidden="true">{t.tabPlay}</em>}</button>
  );
  const title = { game: t.whichGame, parts: t.whichParts, who: t.whoWith, asks: t.whatAsks, change: t.whatChange, country: t.whichMap }[at];
  const about = !parts || parts.length === EVERY.length ? t.wholeBible : parts.length > 2 ? pick(partsTitle(parts), lang.value) : parts.map((part) => pick(partName(part), lang.value)).join(", ");
  const changes = at === "who" && (map || !quiz);
  // Alone is the usual way to play a certain quiz, as its leaderboard says how that went; questions at random are played with others.
  const alone = answer("person", t.wayAlone, t.wayAloneHint, () => void start("alone"), undefined, quiz ? last !== "friends" && !(last === "online" && open) : last === "alone");
  const body = (
    <div key={at} class="way-asks" aria-busy={busy}>
      {changes && (
        <div class="with-what">
          <span class="its-picture">{map ? <LandOf country={country} /> : <FourAnswers />}</span>
          <p><b>{map ? t.battle : t.gamePoints}</b><small>{[map && countryName(country), !quiz && about].filter(Boolean).join(" · ")}</small></p>
          <button type="button" class="btn small quiet" onClick={taps(() => on(!map ? "parts" : quiz ? "country" : "change"))}>{t.change}</button>
        </div>
      )}
      <Heading ref={heading} class="asks-now" tabIndex={-1}>{title}</Heading>
      {at === "game" ? <>
        {game(true, <SomeMap country={country} />, t.battle, few ? t.battleFew : t.gameMapHint, few)}
        {game(false, <FourAnswers />, t.gamePoints, t.gamePointsHint)}
        <HowTo />
      </> : at === "parts" ? <Parts now={parts} taps={taps} onDone={(some) => (keepParts(some), setParts(some), toWho())} />
      : at === "who" ? <>
        {quiz && alone}
        {open && answer("globe", t.whoOnline, t.whoOnlineHint, () => void start("online"), here > 0 && <em class="live">{counted(here, "waiting")}</em>, quiz ? last === "online" : last === "online" || !last)}
        {answer("people", t.whoFriends, t.whoFriendsHint, () => (quiz ? void start("friends") : on("asks")), undefined, last === "friends")}
        {!quiz && alone}
        {named && !map && <p class="as-name"><Icon name="cup" /> {fill(t.topAs, { name: named })} <a class="link" href="/account">{t.change}</a></p>}
      </> : at === "asks" ? <>
        {answer("dice", t.asksMixed, t.asksMixedHint, () => void start("friends"), undefined, true)}
        {answer("pencil", t.asksTheme, t.asksThemeHint, () => (keepWho("friends"), means(map), go("/make?describe")))}
        {answer("list", t.asksList, t.asksListHint, () => (keepWho("friends"), means(map), go("/quizzes")))}
      </> : at === "change" ? <>
        {answer("map", countryName(country), t.changeMap, () => on("country"))}
        {answer("list", about, t.changeParts, () => on("parts"))}
      </> : <CountryList now={country} onPick={(next) => (chooseCountry(next), toWho())} />}
      {failed && <p class="error" role="alert">{failed}</p>}
    </div>
  );
  return { act, busy, body, title, leave: asked.length > 1 ? leave : undefined };
}
const LandOf = ({ country }: { country: Country }) => <LandMap shapes={useShapes(country)} label="" />;

/** The parts of the Bible, each with a picture: all of them are chosen until somebody takes some out. */
export function Parts({ now, taps, onDone }: { now: readonly Part[] | null; taps: (then: () => void) => (e: MouseEvent) => void; onDone: (some: Part[]) => void }) {
  const [some, setSome] = useState(now ?? EVERY), says = { b: t.partB, k: t.partK, w: t.partW, p: t.partP, j: t.partJ, c: t.partC };
  return (
    <>
      <p class="asks-hint">{t.whichPartsHint}</p>
      <div class="cats">
        {PARTS.map(({ is, picture }) => {
          const on = some.includes(is);
          return (
            <button key={is} type="button" class="cat" aria-pressed={on} onClick={() => setSome(on ? some.filter((one) => one !== is) : [...some, is])}>
              <Picture src={pictureOf(`rc-${picture}-1`)!} /><span><b>{pick(partName(is), lang.value)}</b><small>{says[is]}</small></span><i class="chosen" aria-hidden="true">{on && <Icon name="check" />}</i>
            </button>
          );
        })}
      </div>
      <button type="button" class="btn big cats-on" disabled={!some.length} onClick={taps(() => onDone(EVERY.filter((one) => some.includes(one))))}>{some.length ? t.partsGoOn : t.partsNone}</button>
    </>
  );
}

/** The way into a game with questions at random: a page of its own, on the stage. */
export function WayIn() {
  const { body, title, leave } = useWay(null);
  useTitle(title);
  return <><TopBar onBack={leave ?? back} /><main class="way-in">{body}{!leave && namesSources && <Credit />}</main></>;
}

/** Random questions are others each time: they have no leaderboard, and there is nothing to copy. */
const listed = (quiz: Pick<QuizCard, "id" | "public">) => quiz.public && !isRandom(quiz.id);

/** Whether the page of a quiz has its questions to read. Those drawn anew each time are not there, nor those of ebiblia.pro: src/worker/listed.ts. */
const readable = (id: string) => !isRandom(id) && !id.startsWith("eb-");

/** The same on a page that is about one quiz already. */
export function Ways({ quiz, onShared }: { quiz: Pick<Chosen, "id" | "public" | "questions" | "title" | "mine" | "shared">; onShared?: (now: QuizFull) => void }) {
  const { body, leave } = useWay(quiz);
  return <div class="start-here">{leave && <Back onBack={leave} />}{body}<button type="button" class="btn quiet" onClick={() => shareQuiz(quiz, { onShared })}><Icon name="share" />{t.share}</button>{listed(quiz) && <a class="link" href={`/top/${quiz.id}`}>{t.seeLeaderboard}</a>}</div>;
}

/** A quiz that was picked, ready-made or one's own: what it is, and how to play it. */
export function StartDialog({ quiz, onClose, onProblems, onShared }: { quiz: Chosen; onClose: () => void; onProblems?: () => void; onShared?: (now: QuizFull) => void }) {
  const who = useStore(me), { act, busy, body, title: asks, leave } = useWay(quiz, onProblems);
  useEffect(() => void (quiz.public && tell({ step: "quiz opened" })), []);
  const copy = async () => go(`/panel/${(await quizzes.create((await quizzes.get(quiz.id)).quiz)).id}`);
  const src = pictureOf(quiz.id), title = pick(quiz.title, lang.value);
  const says = <><h2>{title ? <Words of={quiz.title} /> : t.untitled}</h2><div class="face-foot"><span>{counted(quiz.questions, "question")}</span><button type="button" class="btn small quiet" onClick={() => shareQuiz(quiz, { onShared, onProblems })}><Icon name="share" />{t.share}</button></div></>;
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
