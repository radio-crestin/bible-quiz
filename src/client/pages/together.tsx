import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { type Country, LEAST_QUESTIONS } from "../../shared/battle";
import { funnyName, nameOf } from "../../shared/names";
import { isRandom } from "../../shared/random";
import { type View, isRobot, isSolo } from "../../shared/protocol";
import { pick } from "../../shared/text";
import { wakeAlone } from "../alone";
import { me as account, call, changeGame, quizzes, startGame, useWho } from "../api";
import { countryName } from "../country";
import { InstallOffer, played } from "../install";
import type { Live } from "../live";
import { passOf, useLeft } from "../live";
import { keepName, keepPublicName, keyFor, onTopNow, publicName, setOnTop, useName, useOnTop } from "../mine";
import { shareGame, shareQuiz } from "../link";
import { MapEnd, mapWon } from "../battle";
import { endOf } from "../memory";
import { Suspense, useSuspense } from "../reveal";
import { Finish } from "../phone";
import { Scores } from "../place";
import { Invite, Late, WaitingNow, playOnline, useAct } from "../online";
import { Dialog, Icon, IsAway, Loading, NameField, NameOnTop, PlayOrHost, QR, Words, joinAddress, spaced } from "../ui";
import { TeamChoice, TeamDoor, TeamList, TeamPeople, teamEnd } from "../teams";
import { WarmAll } from "../warm-up";
import { counted, lang, num, t } from "../words";
import { NextOnes } from "../next";
import { Suggestions, useMoved } from "../suggested";
import { useHold } from "../route";
import { EndCard, useKept } from "../end-card";
import { Login } from "./account";
import { PickQuiz, RoomCard, TvCard } from "./host";

/** What the phones show around the questions. They show everything: a big screen is an extra. */
type Me = NonNullable<View["me"]>;
type Props = { view: View; me: Me; say: Live["say"]; refused?: Live["refused"]; onHost?: () => void; onWarmUp?: () => void };

/** Someone who came to an online game that has begun: on to the next one. */
export function NextLobby({ quizId, battle }: { quizId: string; battle?: Country }) {
  const { act, failed } = useAct();
  const go = () => act(() => playOnline(quizId, { replace: true, late: true, battle }));
  useEffect(() => void go(), []);
  return (
    <main class="play-mid">
      {failed ? <><p class="error" role="alert">{failed}</p><button type="button" class="btn big" onClick={go}>{t.again}</button></> : <><Loading /><p>{t.nextLobby}</p></>}
    </main>
  );
}

/** Before an online lobby: straight into it, under the name that strangers see, which can be changed there. Only whose result goes on a leaderboard under a name that they never saw beside those words is asked first. */
export function Entry({ view, game }: { view: View; game: Live }) {
  const live = game.link === "live", who = useWho(), onTop = useOnTop(), ranked = Boolean(who) && !view.battle && !isRandom(view.quizId ?? "");
  const [asks, setAsks] = useState(false), asked = useRef(false), known = who !== undefined && onTop !== undefined;
  const enter = async () => {
    if (game.refused === "taken") return game.say({ t: "join", name: funnyName(lang.value), shown: onTop });
    // A leaderboard has the name that the account has there and no other: one written for strangers in a game stood beside other words, and may be somebody else's who used this browser.
    const shown = ranked && onTop ? await onTopNow() : onTop, top = ranked && shown ? account.value?.topName : undefined;
    if (ranked && shown && !top) return setAsks(true);
    game.say({ t: "join", name: top ?? publicName(who!), key: top ? await keyFor(view.quizId!, top) : undefined, shown });
  };
  useEffect(() => {
    if (!live) return void (asked.current = false); // the line fell before they were in
    if (!known || asks || (asked.current && game.refused !== "taken")) return;
    asked.current = true;
    if (ranked && onTop && (!who!.topName || game.refused === "taken")) return setAsks(true);
    enter().catch(() => setAsks(true));
  }, [live, known, game.refused]);
  return asks ? <RankedEntry view={view} game={game} /> : <main class="play-mid"><Late code={view.code} /><Loading /></main>;
}

/** A name for the leaderboard, and beside it that it goes there, with a way out of that. */
function RankedEntry({ view, game }: { view: View; game: Live }) {
  const live = game.link === "live", shown = useOnTop();
  const { act, busy, failed } = useAct();
  const [typed, setTyped] = useName();
  const [tried, setTried] = useState("");
  const [asks, setAsks] = useState(false);
  const name = nameOf(typed), ready = live && Boolean(name) && !busy && shown !== undefined;
  const enter = () => ready && act(async () => {
    const now = shown && (await onTopNow()); // a yes from before is only used while it still stands
    const key = now ? await keyFor(view.quizId!, name!) : undefined;
    keepName(name!);
    setTried(name!);
    game.say({ t: "join", name: name!, key, shown: now });
  });
  const answer = (yes: boolean) => act(async () => (await setOnTop(yes), setAsks(false)));
  const change = <> <button type="button" class="link" onClick={() => setAsks(true)}>{t.change}</button></>;
  return (
    <main class="play-mid">
      <Late code={view.code} />
      <form class="card entry pop" onSubmit={(e) => (e.preventDefault(), enter())}>
        <p class="tag"><Words of={view.title} /></p>
        <h1><label for="name">{t.yourName}</label></h1>
        <NameField name={typed} onName={setTyped} wrong={game.refused === "taken" && name === tried ? t.nameTaken : ""} />
        {shown !== undefined && (shown ? <NameOnTop>{change}</NameOnTop> : <p class="fine">{t.topOff}{change}</p>)}
        <button type="submit" class="btn big" disabled={!ready}>{t.letsGo}</button>
        {failed && !asks && <p class="error" role="alert">{failed}</p>}
        <p class="fine"><a href="/privacy" target="_blank">{t.privacy}</a></p>
      </form>
      {asks && (
        <Dialog onClose={() => setAsks(false)} label={t.askTop}>
          <div class="join">
            <h1>{t.askTop}</h1>
            <ul class="kept">{[t.topSees, t.topKeeps, t.topRemove].map((fact) => <li key={fact}><Icon name="check" /><span>{fact}</span></li>)}</ul>
            <div class="pair">
              <button type="button" class="btn quiet big" disabled={busy} onClick={() => answer(true)}>{t.topYes}</button>
              <button type="button" class="btn quiet big" disabled={busy} onClick={() => answer(false)}>{t.topNo}</button>
            </div>
            {failed && <p class="error" role="alert">{failed}</p>}
            <p class="fine">{t.topNoHint}</p>
          </div>
        </Dialog>
      )}
    </main>
  );
}

export function Lobby(props: Props) {
  useLayoutEffect(() => scrollTo(0, 0), []); // from its top, however far down the last answer was
  return props.view.way === "online" ? <OnlineLobby {...props} /> : <LinkLobby {...props} />;
}

const ToWarmUp = ({ onOpen, quiet }: { onOpen?: () => void; quiet?: boolean }) => onOpen ? <button type="button" class={`btn small to-warm-up ${quiet ? "quiet" : ""}`} onClick={onOpen}><Icon name="play" />{t.warmUpPlay}</button> : null;

/** What is about to be played: the map, or the quiz. */
const Playing = ({ view: { battle, title } }: { view: View }) => <p class="pill">{battle ? `${t.battle}: ${countryName(battle.country)}` : <Words of={title} />}</p>;

/** Waiting for whoever else is online: one clock, and one button for who would rather not wait. Robots that come shortly before the start are in the list as the others are, each with the sign of one. */
function OnlineLobby({ view, me, say, refused, onWarmUp }: Props) {
  const here = view.names!.length + view.unnamed! + (view.moreNames ?? 0), left = Math.ceil(useLeft(view.movesAt || 0, 200) / 1000), battle = view.battle?.country;
  const { act, busy, failed } = useAct();
  const alone = () => act(async () => (wakeAlone(), await startGame(view.quizId!, { alone: true, battle, replace: true })));
  return (
    <main class="play-mid wait online-lobby">
      <Playing view={view} />
      <Late code={view.code} />
      <div role="timer"><h1>{t.startsIn}</h1><strong class="starts-in">{left}</strong></div>
      {here === 1 && <p>{t.waitsForMore}</p>}
      <People view={view} me={me} />
      <SeenAs view={view} me={me} say={say} refused={refused} />
      <ToWarmUp onOpen={onWarmUp} />
      {here === 1 && <WaitingNow title={t.waitElsewhere} except={{ quizId: view.quizId!, battle }} />}
      <div class="press">
        {here === 1 ? <button type="button" class="btn big" disabled={busy} onClick={alone}><Icon name="play" /><span>{t.startNow}<small>{t.startNowHint}</small></span></button>
          : <>
            {me.ready ? <p class="soon"><Icon name="check" />{t.youAreReady}</p> : <button type="button" class="btn big" onClick={() => say({ t: "ready" })}><Icon name="check" /><span>{t.imReady}<small>{t.readyHint}</small></span></button>}
            <button type="button" class="link" disabled={busy} onClick={alone}>{t.startWithout}</button>
          </>}
        {failed && <p class="error" role="alert">{failed}</p>}
      </div>
    </main>
  );
}

/** What the strangers in this lobby see them as, and a way to change it. Not where the name goes on a leaderboard: that one was asked before. */
function SeenAs({ view, me, say, refused }: Pick<Props, "view" | "me" | "say" | "refused">) {
  const who = useWho(), [open, setOpen] = useState(false), [typed, setTyped] = useState(me.name), [tried, setTried] = useState("");
  const name = nameOf(typed), ranked = Boolean(who) && me.shown && !view.battle && !isRandom(view.quizId ?? "");
  useEffect(() => {
    if (!tried || me.name !== tried || !me.shown) return;
    keepPublicName(tried);
    if (!who) void setOnTop(true); // they wrote it under the words that the others see it
    setTried("");
    setOpen(false);
  }, [tried, me.name, me.shown]);
  if (ranked) return null;
  const change = () => name && (setTried(name), say({ t: "name", name }));
  return (
    <>
      <p class="fine seen-as">{me.shown ? t.seenOn : t.seenOff} <button type="button" class="link" onClick={() => (setTyped(me.name), setOpen(true))}>{t.change}</button></p>
      {open && (
        <Dialog onClose={() => setOpen(false)} label={t.yourName}>
          <form class="join" onSubmit={(e) => (e.preventDefault(), change())}>
            <h1><label for="name">{t.yourName}</label></h1>
            <NameField name={typed} onName={setTyped} wrong={refused === "taken" && name === tried ? t.nameTaken : ""} />
            <p class="fine">{t.seenOn}</p>
            <button type="submit" class="btn big" disabled={!name}>{t.nicknameDone}</button>
          </form>
        </Dialog>
      )}
    </>
  );
}

/** Everyone who came by the link. `onHost`: whoever opened the game goes on as its host only. */
function LinkLobby({ view, me, say, refused, onHost, onWarmUp }: Props) {
  const url = joinAddress(view.code);
  const own = view.teamLimit !== undefined;
  const inviting = own && view.teams!.some((team) => team.n === me.team && team.size < view.teamLimit!); // to their team: the other link would only confuse
  const opened = me.leads && passOf(view.code, "host") !== null; // while they are away someone else may start, and leaves the teams as they are
  return (
    <main class="play-mid wait">
      <Playing view={view} />
      {me.leads ? (
        <>
          <h1>{t.invite}</h1>
          <div class="card invite">{!view.apart && <QR text={url} label={url} />}<strong>{spaced(view.code)}</strong></div>
        </>
      ) : <><p>{t.youAreIn}</p><h1 class="who-am-i">{me.name}</h1><p>{t.leaderStarts}</p></>}
      {!me.leads && <ToWarmUp onOpen={onWarmUp} />}
      {!inviting && <Invite url={url} look={me.leads ? "btn small" : undefined} />}
      {!view.teams && <People view={view} me={me} />}
      {opened && <TvCard view={view} />}
      {me.leads && <><WarmAll view={view} say={say} /><ToWarmUp onOpen={onWarmUp} quiet /></>}
      {own ? <TeamDoor view={view} me={me} say={say} refused={refused === "team"} /> : view.teams && !opened && <TeamList view={view} me={me} />}
      {opened && view.teams && <div class="card team-card"><h2>{t.teamsNow}</h2><TeamPeople view={view} say={say} /></div>}
      {opened && (
        <details class="more-to-set">
          <summary>{t.moreToSet}</summary>
          <div class="card team-card"><RoomCard view={view} say={say} /></div>
          <div class="opener"><PlayOrHost plays onChange={onHost!} /></div>
          <div class="card team-card"><h2>{t.inTeams}</h2><TeamChoice view={view} say={say} /></div>
        </details>
      )}
      {me.leads && <div class="press"><button type="button" class="btn big" onClick={() => say({ t: "next", phase: view.phase, index: view.index })}><Icon name="play" />{t.nextStart}</button></div>}
    </main>
  );
}

function People({ view, me }: { view: View; me: Me }) {
  const { names = [], unnamed = 0, moreNames = 0 } = view;
  // Yourself first, whether or not the others see your name.
  const others = names.filter((p) => p.id !== me.id);
  const hidden = unseen(view, me);
  return (
    <section class="who-is-here" aria-live="polite">
      <p><b>{counted(names.length + unnamed + moreNames, view.way === "online" ? "player" : "here")}</b></p>
      <ul>
        <li class="me">{me.name}{me.ready && <Tick />}</li>
        {others.map((p) => <li key={p.id}>{isRobot(p) && <Icon name="robot" />}{p.name}{!p.here && !isRobot(p) ? <IsAway /> : p.ready && <Tick />}</li>)}
        {moreNames > 0 && <li>+{num(moreNames)}</li>}
        {hidden > 0 && <li>+{counted(hidden, "unnamed")}</li>}
      </ul>
    </section>
  );
}
/** How many others are not shown to the players, as they did not agree to be. */
const unseen = (view: View, me: Me) => Math.max(0, (view.unnamed ?? 0) - (me.shown ? 0 : 1));
const Tick = () => <><Icon name="check" /><span class="spoken">({t.isReady})</span></>;

/** Alone, what there is to read stays until its reader goes on. */

/** The scores, and that whoever is not shown is not counted: a first place may not be the most points. `always`: in the leaderboard's own moment, also with nobody to compare with. */
export function Board({ view, me, always }: { view: View; me: Me; always?: boolean }) {
  const hidden = unseen(view, me);
  return <>{(always || !isSolo(view)) && <Scores top={isSolo(view) ? [] : view.top ?? []} me={me} solo={isSolo(view)} />}{hidden > 0 && <p class="fine">+{counted(hidden, "unnamed")}, {t.notCounted}</p>}</>;
}

const opened = (view: View, me: Me) => me.leads && passOf(view.code, "host") !== null;
/** What to play next, for everyone who is there at the end. */
export function Suggested({ view, me, say }: Pick<Props, "view" | "me" | "say">) {
  const leads = opened(view, me), moved = useMoved(view);
  if (view.way === "online" || view.way === "alone") return <NextOnes quizId={view.quizId} onPick={(quiz) => (view.way === "online" ? playOnline(quiz.id, { replace: true, battle: quiz.questions < LEAST_QUESTIONS ? undefined : view.battle?.country }) : changeGame(view.code, quiz.id))} />;
  // Whoever opened the game takes everyone along; the others say what they would like.
  return (
    <>
      <Suggestions view={view} chooses={leads} say={say} />
      {leads ? <NextOnes quizId={view.quizId} hint={t.pickAnotherHint} onPick={(quiz) => moved() || changeGame(view.code, quiz.id)} />
        : <NextOnes quizId={view.quizId} title={t.suggestTitle} hint={t.suggestHint} picked={me.wants ?? null} onPick={({ id }) => say({ t: "suggest", quizId: id === me.wants ? null : id })} />}
    </>
  );
}

/** For whoever liked it: the quiz's own link; of one that is in no list, the link of this game, which whoever opened it may start again. */
function ShareEnd({ view: { quizId, code, title, way } }: { view: View }) {
  const share = async () => {
    const quiz = { id: quizId!, title };
    if (isRandom(quizId!)) return shareQuiz(quiz);
    const [listed] = await quizzes.some([quizId!]).catch(() => []); // asked only now: a whole hall comes to its end at once
    if (listed) return shareQuiz(listed);
    if (way !== "alone") return shareGame(code, pick(title, lang.value));
    // Played alone: they came by its link, or made it.
    const byLink = await call("GET", `/api/quizzes/${quizId}/page`).then(() => true, () => false);
    shareQuiz({ ...quiz, mine: !byLink });
  };
  return quizId ? <button type="button" class="btn quiet" onClick={() => void share()}><Icon name="share" />{t.share}</button> : null;
}

/** The end: your place, the winners, and what comes next. */
export function End({ view, me, say, live }: Props & { live: boolean }) {
  const { act, busy, failed } = useAct();
  const [picking, setPicking] = useState(false);
  const leads = opened(view, me);
  const byLink = view.way === "hall" || view.way === "friends";
  const waiting = useSuspense(view);
  useEffect(() => void (byLink && !waiting && played()), [waiting]);
  const [ending] = useState(() => endOf(view.code)), others = view.way === "alone" && isRandom(view.quizId ?? ""); // `others`: the next game asks others, and goes by what they knew in this one
  const kept = useKept(view), [signs, setSigns] = useState(""); // with these words
  useHold(signs !== "" && kept.who === null, () => setSigns(""));
  if (waiting) return <Suspense view={view} />;
  if (signs && kept.who === null) return <Login stay lead={signs} onBack={() => setSigns("")} />;
  const map = view.battle?.land && mapWon(view, me);
  return (
    <Finish view={view} me={me} won={map ? (map.won ? map.title : null) : teamEnd(view, me)} says={map ? map.title : undefined} alone={isSolo(view)} picture={map && <MapEnd view={view} me={me} told />}>
      {map ? null : view.teams ? <TeamList view={view} me={me} /> : <Board view={view} me={me} />}
      {view.way === "online" ? (
        <>
          {failed && <p class="error" role="alert">{failed}</p>}
          <button type="button" class="btn big" disabled={busy} onClick={() => act(() => playOnline(view.quizId!, { replace: true, battle: view.battle?.country }))}><Icon name="play" />{t.playNext}</button>
          {!isRandom(view.quizId!) && <a class="btn quiet" href={`/top/${view.quizId}`}>{t.topTitle}</a>}
        </>
      ) : me.leads ? (
        <>
          <button type="button" class="btn big" disabled={!live} onClick={() => (others ? act(() => changeGame(view.code, view.quizId!)) : say({ t: "again" }))}><Icon name="play" />{t.playAgain}</button>
          {others && ending && (ending.harder !== 0 || ending.missed > 0) && <p class="next-asks">{ending.harder > 0 ? t.nextHarder : ending.harder < 0 ? t.nextEasier : ""} {ending.missed > 0 && t.missedBack}</p>}
          {others && failed && <p class="error" role="alert">{failed}</p>}
          {leads && <button type="button" class="btn quiet" onClick={() => setPicking(true)}>{t.pickAnother}</button>}
        </>
      ) : <p class="soon">{t.leaderAgain}</p>}
      <ShareEnd view={view} />
      {!byLink && <EndCard view={view} score={me.score} kept={kept} onSign={(ranked) => setSigns(ranked ? t.endSign : t.endSignKept)} />}
      <Suggested view={view} me={me} say={say} />
      <a class="link" href="/">{t.home}</a>
      {byLink && !me.leads && <InstallOffer after={4000} />}
      {picking && <PickQuiz code={view.code} alone={view.way === "alone"} onClose={() => setPicking(false)} />}
    </Finish>
  );
}
