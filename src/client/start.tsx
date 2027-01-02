import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { type Country, FREE, WORTH } from "../shared/battle";
import { uncounted, wordIn } from "../shared/listed";
import { EVERY, PARTS, type Part, TESTAMENT, TESTAMENTS, partName, partsIn, partsTitle, testamentOf } from "../shared/parts";
import { drawName, drawOf, isRandom } from "../shared/random";
import { LEVELS, type Level, levelsIn } from "../shared/ranks";
import { type Text, pick } from "../shared/text";
import { wakeAlone } from "./alone";
import { Failed, type QuizCard, type QuizFull, call, loadMe, me, quizzes, startGame } from "./api";
import { Cover, Picture, TILES } from "./art";
import { CountryList, LandMap, useShapes } from "./battle";
import { Choices, Listed, Theme, ToSet, forget, kept, notSigning } from "./choosing";
import { chooseCountry, countryName, useCountry } from "./country";
import { Credit, Source, namesSources } from "./find";
import { useOnTop } from "./mine";
import { playOnline, useAct, useLobbies } from "./online";
import { pictureOf } from "./pictures";
import { Login } from "./pages/account";
import { back, go, useHold, went } from "./route";
import { shareQuiz } from "./link";
import { tell } from "./steps";
import { store, useStore } from "./store";
import { Back, Dialog, Icon, type IconName, TopBar, Words, useTitle } from "./ui";
import { counted, lang, t } from "./words";
import { fill } from "./words-look";

/**
 * The way into a game: which one, and who with; with friends also which questions. One thing on each screen, and a tap on an answer goes on by itself.
 * It comes in a window over the page they are on, so that nobody feels taken away from it. Questions at random are from the whole Bible: who wants only some of its parts, or another map, has that behind a small button.
 */
type Who = "alone" | "friends" | "online";
export const ASKS = 15; // questions in a random quiz; for a map the server says how many it needs

/** What questions at random are from: the parts of the Bible and the difficulties that somebody chose, in this browser; all of them until they did. */
export interface Mix { parts: readonly Part[]; levels: readonly Level[] }
const PARTS_KEPT = "bq:parts", LEVELS_KEPT = "bq:levels";
export const chosenMix = (): Mix => ({ parts: partsIn(localStorage.getItem(PARTS_KEPT)) ?? EVERY, levels: levelsIn(localStorage.getItem(LEVELS_KEPT)) ?? LEVELS });
export const keepMix = ({ parts, levels }: Mix) => (localStorage.setItem(PARTS_KEPT, parts.join("")), localStorage.setItem(LEVELS_KEPT, levels.join("")));

type Chosen = Pick<QuizCard, "id" | "public" | "questions"> & { title: Text } & Partial<Pick<QuizCard, "description" | "keywords" | "sources" | "mine" | "shared">>;
type Asked = "game" | "who" | "asks" | "theme" | "list" | "change" | "parts" | "country";
/** What a game has by itself: behind a small button, and from there back to where it was pressed. */
const SETS: readonly Asked[] = ["change", "parts", "country"];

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

/** One of the answers, as a large card. None stands out: whoever plays presses one. */
export const Pick = ({ icon, title, hint, busy, onClick, children }: { icon: IconName; title: string; hint?: string; busy?: boolean; onClick: (e: MouseEvent) => void; children?: ComponentChildren }) => (
  <button type="button" class="pick" aria-disabled={busy || undefined} onClick={onClick}><Icon name={icon} /><span><b>{title}</b>{hint && <small>{hint}</small>}{children}</span><Icon name="next" /></button>
);

const SHAPES = ["M128 40 226 210H30z", "M128 24 232 128 128 232 24 128z", "M128 28a100 100 0 1 0 0 200 100 100 0 0 0 0-200z", "M40 40h176v176H40z"];
/** What each game looks like. */
const FourAnswers = () => <span class="four" aria-hidden="true">{TILES.map(({ name }, n) => <i key={name} class={name}><svg viewBox="0 0 256 256"><path d={SHAPES[n]} /></svg></i>)}</span>;
/** A map on which a battle is under way: everybody's base with land around it, and some of it still free. */
function SomeMap({ country }: { country: Country }) {
  const shapes = useShapes(country);
  if (!shapes) return <LandMap shapes={null} label="" />;
  const { w, h, regions } = shapes, corners = [[w, h * 0.7], [0, h * 0.7], [w / 2, 0]] as const, each = Math.max(1, Math.floor(regions.length / 4)), owners = regions.map(() => FREE), bases = regions.map(() => FREE);
  for (let n = 0; n < each; n++) corners.forEach(([x, y], side) => {
    const free = owners.flatMap((owner, r) => (owner < 0 && (n || regions[r]!.base[2] > 0.35) ? [r] : [])) /* a base first, where its towers are seen */, far = (r: number) => Math.hypot(regions[r]!.at[0] - x, regions[r]!.at[1] - y);
    if (free.length < 2) return;
    const closest = free.reduce((a, b) => (far(b) < far(a) ? b : a));
    owners[closest] = side;
    if (!n) bases[closest] = side;
  });
  return <LandMap shapes={shapes} battle={{ country, land: { owners, bases, worth: bases.map((base) => (base === FREE ? WORTH.claim : WORTH.base)), towers: [3, 3, 3] } }} label="" />;
}

/** The screens, one after another. `quiz`: one that was picked; none, and the questions are drawn at random. `onProblems`: its maker still has something to fill in. */
function useWay(quiz: Pick<Chosen, "id" | "public" | "questions"> | null, onProblems?: () => void) {
  const Heading = quiz ? "h3" : "h1"; // a quiz has its own name over it
  const { act, busy, failed } = useAct();
  const [signed] = useState(() => (quiz ? undefined : kept(NEW)?.signs)); // `signed`: back from signing in, to the theme that they have written
  const [asked, setAsked] = useState<Asked[]>(signed ? ["game", "who", "asks", "theme"] : ["game"]), at = asked.at(-1)!;
  const [map, setMap] = useState(signed !== "points"), [mix, setMix] = useState(chosenMix);
  const country = useCountry(), lobbies = useLobbies(!quiz || quiz.public);
  const on = (next: Asked) => setAsked((all) => [...all, next]), leave = () => setAsked((all) => (all.length > 1 ? all.slice(0, -1) : all));
  /** From a setting, back to where it was opened, with no way back to it. */
  const isSet = () => setAsked((all) => all.slice(0, all.findIndex((one) => SETS.includes(one))));
  // Each screen is a step of the browser's own way back.
  useHold(asked.length > 1, leave);
  useHold(asked.length > 2, leave);
  useHold(asked.length > 3, leave);
  useHold(asked.length > 4, leave);

  const { heading, taps } = useScreen(at, busy);

  // Alone nobody types a name: whoever has one that never stood beside the words that it is shown on the leaderboard sees it so here, and from then on it is.
  const account = useStore(me), onTop = useOnTop(), named = quiz?.public && !isRandom(quiz.id) && account && onTop ? account.topName ?? account.name : "";
  const seen = () => named && !account!.topName && void call<{ name: string }>("POST", `/api/me/name?of=${account!.id}`, { name: named, top: true }).then(({ name }) => me.value?.id === account!.id && me.set({ ...me.value, topName: name }), () => {}); // the end of the game asks, then
  const open = !quiz || quiz.public, battle = map ? country : undefined, id = quiz?.id ?? drawName({ count: ASKS, about: null, ...mix });
  const here = lobbies.filter((l) => l.battle === battle && (quiz ? l.quizId === quiz.id : Boolean(drawOf(l.quizId)))).reduce((sum, l) => sum + l.waiting, 0);
  const start = (who: Who) => act(async () => {
    if (who === "online") return playOnline(id, { battle });
    if (who === "alone") (wakeAlone(), map || seen());
    await startGame(id, { alone: who === "alone", apart: who === "friends", battle }).catch((e) => { if (!onProblems || !(e instanceof Failed) || e.fault !== "problems") throw e; onProblems(); });
  });

  /** With friends, the quiz that was chosen here. */
  const play = (quizId: string) => act(async () => (await startGame(quizId, { apart: true, battle }), forget()));

  const answer = (icon: IconName, title: string, hint: string, then: () => void, more?: ComponentChildren) => <Pick key={title} icon={icon} title={title} hint={hint} busy={busy} onClick={taps(then)}>{more}</Pick>;
  const game = (its: boolean, picture: ComponentChildren, title: string, hint: string) => (
    <button key={title} type="button" class="pick of-game" onClick={taps(() => (setMap(its), on("who")))}><span class="its-picture">{picture}</span><span><b>{title}</b><small>{hint}</small></span></button>
  );
  const title = { game: t.whichGame, parts: t.whichParts, who: t.whoWith, asks: t.whatAsks, theme: t.asksTheme, list: t.allQuizzes, change: t.gameSettings, country: t.whichMap }[at];
  const from = mix.parts.length === EVERY.length ? t.wholeBible : pick(partsTitle(mix.parts), lang.value), about = mix.levels.length < LEVELS.length ? `${from} · ${levelsSaid(mix.levels)}` : from;
  const toSet = () => on(!map ? "parts" : quiz ? "country" : "change");
  // Alone comes first for a certain quiz, as its leaderboard says how that went; questions at random are played with others. No answer stands out: whoever plays presses one.
  const alone = answer("person", t.wayAlone, t.wayAloneHint, () => void start("alone"));
  const body = (
    <div key={at} class="way-asks" aria-busy={busy}>
      <Heading ref={heading} class="asks-now" tabIndex={-1}>{title}</Heading>
      {at === "game" ? <>
        {game(true, <SomeMap country={country} />, t.battle, t.gameMapHint)}
        {game(false, <FourAnswers />, t.gamePoints, t.gamePointsHint)}
      </> : at === "parts" ? <Parts now={mix} taps={taps} onDone={(some) => (keepMix(some), setMix(some), isSet())} />
      : at === "who" ? <>
        {quiz && alone}
        {open && answer("globe", t.whoOnline, t.whoOnlineHint, () => void start("online"), here > 0 && <em class="live">{counted(here, "waiting")}</em>)}
        {answer("people", t.whoFriends, t.whoFriendsHint, () => (quiz ? void start("friends") : on("asks")))}
        {!quiz && alone}
        {named && !map && <p class="as-name"><Icon name="cup" /> {fill(t.topAs, { name: named })} <a class="link" href="/account">{t.change}</a></p>}
        {(map || !quiz) && <ToSet onClick={taps(toSet)} />}
      </> : at === "asks" ? <Choices mix={mix} busy={busy} taps={taps} onMixed={() => void start("friends")} onTheme={() => on("theme")} onList={() => on("list")} onSet={toSet} />
      : at === "theme" ? <Theme code={NEW} map={map} busy={busy} onPlay={play} onSign={() => starting.set("signs")} />
      : at === "list" ? <Listed taps={taps} busy={busy} onPlay={play} />
      : at === "change" ? <>
        {answer("map", t.changeMap, countryName(country), () => on("country"))}
        {answer("list", t.changeParts, about, () => on("parts"))}
      </> : <CountryList now={country} onPick={(next) => (chooseCountry(next), isSet())} />}
      {failed && <p class="error" role="alert">{failed}</p>}
    </div>
  );
  return { act, busy, body, title, leave: asked.length > 1 ? leave : undefined };
}

const levelName = (level: Level) => ({ 1: t.levelEasy, 2: t.levelMedium, 3: t.levelHard })[level];
const levelsSaid = (some: readonly Level[]) => (some.length === LEVELS.length ? t.levelsAll : some.map(levelName).join(", "));
/** One more of them, or one less, in their own order. */
const turned = <T,>(all: readonly T[], some: readonly T[], one: T) => all.filter((x) => (x === one ? !some.includes(x) : some.includes(x)));

/** The parts of the Bible, each with a picture: all of them are chosen until somebody takes some out. Above them a whole Testament with one press; under them how hard, folded, as most people never ask for it. */
export function Parts({ now, taps, onDone }: { now: Mix; taps: (then: () => void) => (e: MouseEvent) => void; onDone: (some: Mix) => void }) {
  const [{ parts, levels }, setMix] = useState(now), [open, setOpen] = useState(false), says = { b: t.partB, k: t.partK, w: t.partW, p: t.partP, j: t.partJ, c: t.partC };
  const whole = parts.length === EVERY.length, its = testamentOf(parts), ready = parts.length > 0 && levels.length > 0;
  const shortcut = (name: string, on: boolean, some: readonly Part[]) => <button key={name} type="button" aria-pressed={on} onClick={() => setMix({ parts: some, levels })}>{name}</button>;
  return (
    <>
      <div class="testaments" role="group" aria-label={t.changeParts}>
        {shortcut(t.wholeBible, whole, EVERY)}
        {(["old", "new"] as const).map((one) => shortcut(pick(TESTAMENT[one], lang.value), its === one, TESTAMENTS[one]))}
      </div>
      <div class="cats">
        {PARTS.map(({ is, picture }) => {
          const on = parts.includes(is);
          return (
            <button key={is} type="button" class="cat" aria-pressed={on} onClick={() => setMix({ parts: turned(EVERY, parts, is), levels })}>
              <Picture src={pictureOf(`rc-${picture}-1`)!} /><span><b>{pick(partName(is), lang.value)}</b><small>{says[is]}</small></span><i class="chosen" aria-hidden="true">{on && <Icon name="check" />}</i>
            </button>
          );
        })}
      </div>
      <div class="hardness-set">
        <button type="button" class="hardness-key" aria-expanded={open} onClick={() => setOpen(!open)}><b>{t.howHard}</b><span>{levels.length ? levelsSaid(levels) : t.levelsNone}</span><Icon name={open ? "up" : "down"} /></button>
        {open && (
          <div class="hardness-of" role="group" aria-label={t.howHard}>
            {LEVELS.map((level) => { const on = levels.includes(level); return <button key={level} type="button" class={`of-${level}`} aria-pressed={on} onClick={() => setMix({ parts, levels: turned(LEVELS, levels, level) })}><i class="chosen" aria-hidden="true">{on && <Icon name="check" />}</i>{levelName(level)}</button>; })}
          </div>
        )}
      </div>
      <button type="button" class="btn big cats-on" disabled={!ready} onClick={taps(() => onDone({ parts, levels }))}>{ready ? t.partsGoOn : parts.length ? t.levelsPick : t.partsNone}</button>
    </>
  );
}

/** What was written for a theme here is kept under this name, in place of a game's code. */
const NEW = "new";
/** The one window where a game is started, over whatever page is open; and where they sign in for it, in place of that page. */
const starting = store<"open" | "signs" | null>(null);
export const newGame = () => starting.set("open");
export function useStarting(here: string) {
  const now = useStore(starting), who = useStore(me), signs = now === "signs" && !who, steps = useStore(went);
  // Back from Google: once, and only where they had gone to sign in for it.
  useEffect(() => {
    if (!kept(NEW)?.signs || starting.value) return;
    if (who === undefined) void loadMe();
    else if (!who || here === "/login") notSigning(NEW);
    else if (here !== "/play") newGame();
  }, [who === undefined, who?.id]);
  useEffect(() => () => { if (starting.value) (starting.set(null), notSigning(NEW)); }, [here, steps]); // on to the game, or to another page
  useHold(signs, () => starting.set("open"));
  return {
    signs: signs ? <Login stay lead={t.signToKeep} onBack={() => starting.set("open")} /> : null,
    window: now && !signs && here !== "/play" ? <NewGame onClose={() => starting.set(null)} /> : null,
  };
}
function NewGame({ onClose }: { onClose: () => void }) {
  const { body, title, leave } = useWay(null);
  return <Dialog onClose={onClose} onBack={leave} label={title}><section class="ways next-game">{leave && <Back onBack={leave} />}{body}{!leave && namesSources && <Credit />}</section></Dialog>;
}

/** The same as a page of its own, on the stage: for whoever comes by its address, as the link of a game at random leads there. */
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
