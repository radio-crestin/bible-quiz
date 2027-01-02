import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Country } from "../../shared/battle";
import { funnyName, nameOf } from "../../shared/names";
import { partName } from "../../shared/parts";
import { drawOf, isRandom } from "../../shared/random";
import { type View, isRobot, isSolo } from "../../shared/protocol";
import { pick } from "../../shared/text";
import { wakeAlone } from "../alone";
import { Failed, me as account, call, changeGame, quizzes, startGame, useWho } from "../api";
import { canCall, openSettings, phoneHere } from "../calls";
import { countryName } from "../country";
import { InstallOffer, played } from "../install";
import type { Live } from "../live";
import { passOf, useLeft } from "../live";
import { guestKey, keepName, keepPublicName, keyFor, onTopNow, publicName, ratedFor, setOnTop, useName, useOnTop } from "../mine";
import { shareGame, shareQuiz } from "../link";
import { Deeds, MapEnd, mapWon } from "../battle";
import { endOf } from "../memory";
import { Suspense, useSuspense } from "../reveal";
import { Finish } from "../phone";
import { Scores } from "../place";
import { Invite, Late, WaitingNow, playOnline, useAct } from "../online";
import { Dialog, Icon, IsAway, Loading, NameField, NameOnTop, PlayOrHost, QR, RobotSign, Words, joinAddress, spaced } from "../ui";
import { TeamChoice, TeamDoor, TeamList, TeamPeople, teamEnd } from "../teams";
import { WarmAll } from "../warm-up";
import { counted, lang, num, t } from "../words";
import { fill } from "../words-look";
import { NextOnes } from "../next";
import { Suggestions, useMoved } from "../suggested";
import { go, goHome, useHold } from "../route";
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
    if (game.refused === "taken") return game.say({ t: "join", name: funnyName(lang.value), ...(who ? { rated: await ratedFor(view.code) } : { guest: guestKey() }), shown: onTop });
    // A leaderboard has the name that the account has there and no other: one written for strangers in a game stood beside other words, and may be somebody else's who used this browser.
    const shown = ranked && onTop ? await onTopNow() : onTop, top = ranked && shown ? account.value?.topName : undefined;
    if (ranked && shown && !top) return setAsks(true);
    const [key, rated] = await Promise.all([top ? keyFor(view.quizId!, top) : undefined, who ? ratedFor(view.code) : undefined]);
    game.say({ t: "join", name: top ?? publicName(who!), key, rated, guest: who ? undefined : guestKey(), shown });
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
    const [key, rated] = await Promise.all([now ? keyFor(view.quizId!, name!) : undefined, ratedFor(view.code)]);
    keepName(name!);
    setTried(name!);
    game.say({ t: "join", name: name!, key, rated, shown: now });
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

/** What is about to be played: the map or the quiz, and for questions at random what they are from. */
function Playing({ view: { battle, title, quizId = "" } }: { view: View }) {
  const its = drawOf(quizId), parts = its && !its.about ? its.parts : undefined;
  return (
    <div class="to-play">
      <p class="pill">{battle ? `${t.battle}: ${countryName(battle.country)}` : its ? t.gamePoints : <Words of={title} />}</p>
      {its && <p>{parts ? parts.map((part) => pick(partName(part), lang.value)).join(" · ") : its.about ? <Words of={title} /> : t.wholeBible}</p>}
      {!its && battle && <p><Words of={title} /></p>}
    </div>
  );
}

/** Waiting for whoever else is online: one clock, and the game starts by itself. Under the players, small, a way not to wait for it. Robots that come shortly before the start are in the list as the others are, each with the sign of one. */
function OnlineLobby({ view, me, say, onWarmUp }: Props) {
  const here = view.names!.length + view.unnamed! + (view.moreNames ?? 0), left = Math.ceil(useLeft(view.movesAt || 0) / 1000), battle = view.battle?.country;
  const { act, busy, failed } = useAct();
  const alone = () => act(async () => (wakeAlone(), await startGame(view.quizId!, { alone: true, battle, replace: true })));
  return (
    <main class="play-mid wait online-lobby">
      <Playing view={view} />
      <Late code={view.code} />
      <div role="timer"><h1>{t.startsIn}</h1><strong class="starts-in">{left}</strong></div>
      {here === 1 && <p>{t.waitsForMore}</p>}
      <People view={view} me={me} />
      {here === 1 ? <button type="button" class="link skip-wait" disabled={busy} onClick={alone}>{t.startNow}</button>
        : me.ready ? <p class="soon skip-wait"><Icon name="check" />{t.youAreReady}</p> : <button type="button" class="link skip-wait" onClick={() => say({ t: "ready" })}>{t.imReady}</button>}
      {failed && <p class="error" role="alert">{failed}</p>}
      <ToWarmUp onOpen={onWarmUp} />
      {here === 1 && <WaitingNow title={t.waitElsewhere} except={{ quizId: view.quizId!, battle }} />}
    </main>
  );
}

/** Behind the gear at the top of an online lobby: the name that the strangers there see. One that goes on a leaderboard was asked for before, and is changed with the account. */
export function LobbySettings({ view, me, say, refused }: Pick<Props, "view" | "me" | "say" | "refused">) {
  const who = useWho(), [open, setOpen] = useState(false), [typed, setTyped] = useState(me.name), [tried, setTried] = useState("");
  const name = nameOf(typed), ranked = Boolean(who) && me.shown && !view.battle && !isRandom(view.quizId ?? "");
  useEffect(() => {
    if (!tried || me.name !== tried || !me.shown) return;
    keepPublicName(tried);
    if (!who) void setOnTop(true); // they wrote it under the words that the others see it
    setTried("");
    setOpen(false);
  }, [tried, me.name, me.shown]);
  const change = () => name && (setTried(name), say({ t: "name", name }));
  return (
    <>
      <button type="button" class="round" aria-haspopup="dialog" aria-label={t.gameSettings} title={t.gameSettings} onClick={() => (setTyped(me.name), setOpen(true))}><Icon name="gear" /></button>
      {open && (
        <Dialog onClose={() => setOpen(false)} label={t.gameSettings}>
          {ranked ? <div class="join"><h1>{t.yourName}</h1><p class="own-name">{me.name}</p><NameOnTop /><a class="btn quiet" href="/account">{t.change}</a></div> : (
            <form class="join" onSubmit={(e) => (e.preventDefault(), change())}>
              <h1><label for="name">{t.yourName}</label></h1>
              <NameField name={typed} onName={setTyped} wrong={refused === "taken" && name === tried ? t.nameTaken : ""} />
              <p class="fine">{me.shown ? t.seenOn : t.seenOff}</p>
              <button type="submit" class="btn big" disabled={!name}>{t.nicknameDone}</button>
            </form>
          )}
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
      ) : <><p>{t.youAreIn}</p><h1 class="who-am-i">{me.name}</h1><p>{t.leaderStarts}</p><CallMe on={me.called} say={say} /></>}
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

/** In the app: whoever waits may look at something else meanwhile, and their phone tells them when the game starts. It asks for the permission only as they press. */
function CallMe({ on, say }: { on?: boolean; say: Props["say"] }) {
  const [can, setCan] = useState(false), [refused, setRefused] = useState(false);
  const { act, busy } = useAct();
  useEffect(() => void canCall().then(setCan, () => {}), []);
  if (!can) return null;
  if (on) return <p class="soon"><Icon name="check" />{t.willCall} <button type="button" class="link" onClick={() => say({ t: "call", phone: null })}>{t.noCall}</button></p>;
  const ask = async () => { const phone = await phoneHere(); setRefused(!phone); if (phone) say({ t: "call", phone }); };
  return <>{refused ? <p class="fine">{t.callsOff} <button type="button" class="link" onClick={openSettings}>{t.openSettings}</button></p> : <button type="button" class="btn small quiet" disabled={busy} onClick={() => void act(ask)}><Icon name="bell" />{t.callMe}</button>}</>;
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
        {others.map((p) => <li key={p.id}>{isRobot(p) && <RobotSign />}{p.name}{!p.here && !isRobot(p) ? <IsAway /> : p.ready && <Tick />}</li>)}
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
  if (view.way === "online" || view.way === "alone") return <NextOnes quizId={view.quizId} onPick={(quiz) => (view.way === "online" ? playOnline(quiz.id, { replace: true, battle: view.battle?.country }) : changeGame(view.code, quiz.id))} />;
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

/** Online the first one won, the second was close where there are more than two, and everybody after them lost: their points in the ranking say the same (src/shared/rating.ts). */
function howItWent(score: number, { place, from, to }: NonNullable<Me["rating"]>): { won: boolean; says: string } {
  const won = place === 1 && score > 0;
  return { won, says: won ? t.wonIt : place === 2 && to > from ? t.secondIt : t.lostIt };
}

/** The same players again: whoever presses waits for the others, who see here that somebody wants it. Where the last game's room is gone, whoever else plays the same. */
function Rematch({ view, me }: { view: View; me: Me }) {
  const { act, busy, failed } = useAct(), { names = [], more = 0 } = me.again ?? {}, [first] = names;
  const again = () => act(async () => {
    const pass = passOf(view.code, "player");
    const next = pass && (await call<{ code: string }>("POST", "/api/online/again", { code: view.code, id: pass.id, token: pass.token }).catch((e) => { if (!(e instanceof Failed) || e.fault !== "missing") throw e; return null; }));
    if (next) go(`/${next.code}`, { replace: true });
    else await playOnline(view.quizId!, { replace: true, battle: view.battle?.country });
  });
  return (
    <div class="rematch">
      {names.length + more > 0 && <p class="wants-again pop" role="status"><i class="live-dot" />{!first ? t.someRematch : names.length + more > 1 ? fill(t.wantRematch, { who: first, n: names.length + more - 1 }) : fill(t.wantsRematch, { who: first })}</p>}
      {failed && <p class="error" role="alert">{failed}</p>}
      <button type="button" class="btn big" disabled={busy} onClick={again}><Icon name="again" />{t.rematch}</button>
    </div>
  );
}

/** The end: your place, the winners, and what comes next. */
export function End({ view, me, say, live }: Props & { live: boolean }) {
  const { act, failed } = useAct();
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
  const map = view.battle?.land && mapWon(view, me), online = view.way === "online" && me.rating ? howItWent(me.score, me.rating) : null;
  return (
    <Finish view={view} me={online ? { ...me, rank: me.rating!.place } : me} won={map ? (map.won ? map.title : null) : online?.won ? online.says : teamEnd(view, me)} says={map && (map.won || !online) ? map.title : online?.says} alone={isSolo(view)} picture={map && <>{map.missed && <p class="near-miss pop">{map.missed}</p>}<MapEnd view={view} me={me} /></>} facts={map && me.team !== undefined ? <Deeds view={view} me={me} /> : undefined}>
      {view.timeUp && <p class="time-up">{t.timeUp}</p>}
      {view.way === "online" && <EndCard view={view} score={me.score} kept={kept} onSign={(ranked) => setSigns(ranked ? t.endSign : t.endSignKept)} />}
      {map ? null : view.teams ? <TeamList view={view} me={me} /> : <Board view={view} me={me} />}
      {view.way === "online" ? (
        <>
          <Rematch view={view} me={me} />
          <div class="row end-ways"><a class="btn quiet" href="/play">{t.otherGame}</a><ShareEnd view={view} /></div>
          {!isRandom(view.quizId!) && !view.battle && <a class="link" href={`/top/${view.quizId}`}>{t.topTitle}</a>}
        </>
      ) : me.leads ? (
        <>
          <button type="button" class="btn big" disabled={!live} onClick={() => (others ? act(() => changeGame(view.code, view.quizId!)) : say({ t: "again" }))}><Icon name="play" />{t.playAgain}</button>
          {others && ending && (ending.harder !== 0 || ending.missed > 0) && <p class="next-asks">{ending.harder > 0 ? t.nextHarder : ending.harder < 0 ? t.nextEasier : ""} {ending.missed > 0 && t.missedBack}</p>}
          {others && failed && <p class="error" role="alert">{failed}</p>}
          {leads && <button type="button" class="btn quiet" onClick={() => setPicking(true)}>{t.pickAnother}</button>}
        </>
      ) : <p class="soon">{t.leaderAgain}</p>}
      {view.way !== "online" && <ShareEnd view={view} />}
      {view.way === "alone" && !view.timeUp && <EndCard view={view} score={me.score} kept={kept} onSign={(ranked) => setSigns(ranked ? t.endSign : t.endSignKept)} />}
      <Suggested view={view} me={me} say={say} />
      <button type="button" class="link" onClick={goHome}>{t.home}</button>
      {byLink && !me.leads && <InstallOffer after={4000} />}
      {picking && <PickQuiz code={view.code} alone={view.way === "alone"} onClose={() => setPicking(false)} />}
    </Finish>
  );
}
