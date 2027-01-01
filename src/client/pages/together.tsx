import { useEffect, useLayoutEffect, useState } from "preact/hooks";
import { nameOf } from "../../shared/names";
import { isRandom } from "../../shared/random";
import { type View, isRobot, isSolo } from "../../shared/protocol";
import { pick } from "../../shared/text";
import { call, changeGame, quizzes, useWho } from "../api";
import { canCall, openSettings, phoneHere } from "../calls";
import { InstallOffer, played } from "../install";
import type { Live } from "../live";
import { passOf, useLeft } from "../live";
import { keepName, keyFor, onTopNow, setOnTop, useName, useOnTop } from "../mine";
import { shareGame, shareQuiz } from "../link";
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
import { PickQuiz, RoomCard } from "./host";

/** What the phones show around the questions. They show everything: a big screen is an extra. */
type Me = NonNullable<View["me"]>;
type Props = { view: View; me: Me; say: Live["say"]; refused?: Live["refused"]; onHost?: () => void; onWarmUp?: () => void };

/** Someone who came to an online game that has begun: on to the next one. */
export function NextLobby({ quizId }: { quizId: string }) {
  const { act, failed } = useAct();
  const go = () => act(() => playOnline(quizId, { replace: true, late: true }));
  useEffect(() => void go(), []);
  return (
    <main class="play-mid">
      {failed ? <><p class="error" role="alert">{failed}</p><button type="button" class="btn big" onClick={go}>{t.again}</button></> : <><Loading /><p>{t.nextLobby}</p></>}
    </main>
  );
}

/** Before an online lobby: a name, and beside it who will see it, with a way to change that. With an account it goes on the quiz's leaderboard; without one, or with other questions in each game, only the others in the game see it. */
export function Entry({ view, game }: { view: View; game: Live }) {
  const live = game.link === "live", who = useWho(); // who sees it may be changed in another window meanwhile
  const { act, busy, failed } = useAct();
  const [typed, setTyped] = useName();
  const [tried, setTried] = useState("");
  const [asks, setAsks] = useState(false);
  const random = isRandom(view.quizId ?? ""), ranked = Boolean(who) && !random, [seen, setSeen] = useState<boolean | null>(null); // `seen`: for this game alone
  const always = useOnTop(), shown = seen ?? always;
  const name = nameOf(typed), ready = live && Boolean(name) && !busy && shown !== undefined;
  const enter = () => ready && act(async () => {
    const now = seen ?? (shown && (await onTopNow())); // a yes from before is only used while it still stands
    const key = now && ranked ? await keyFor(view.quizId!, name!) : undefined;
    keepName(name!);
    setTried(name!);
    game.say({ t: "join", name: name!, key, shown: now });
  });
  const answer = (yes: boolean) => act(async () => {
    if (random) setSeen(yes);
    else await setOnTop(yes);
    setAsks(false);
  });
  const change = <> <button type="button" class="link" onClick={() => setAsks(true)}>{t.change}</button></>;
  const title = ranked ? t.askTop : t.askSeen;
  return (
    <main class="play-mid">
      <Late code={view.code} />
      <form class="card entry pop" onSubmit={(e) => (e.preventDefault(), enter())}>
        <p class="tag"><Words of={view.title} /></p>
        <h1><label for="name">{t.yourName}</label></h1>
        <NameField name={typed} onName={setTyped} wrong={game.refused === "taken" && name === tried ? t.nameTaken : ""} />
        {shown !== undefined && (ranked && shown ? <NameOnTop>{change}</NameOnTop> : <p class="fine">{ranked ? t.topOff : shown ? t.seenOn : t.seenOff}{change}</p>)}
        <button type="submit" class="btn big" disabled={!ready}>{t.letsGo}</button>
        {failed && !asks && <p class="error" role="alert">{failed}</p>}
        <p class="fine"><a href="/privacy" target="_blank">{t.privacy}</a></p>
      </form>
      {asks && (
        <Dialog onClose={() => setAsks(false)} label={title}>
          <div class="join">
            <h1>{title}</h1>
            <ul class="kept">{(ranked ? [t.topSees, t.topKeeps, t.topRemove] : [t.seenSees, random ? t.seenKeeps : t.seenGuest]).map((fact) => <li key={fact}><Icon name="check" /><span>{fact}</span></li>)}</ul>
            <div class="pair">
              <button type="button" class="btn quiet big" disabled={busy} onClick={() => answer(true)}>{ranked ? t.topYes : t.seenYes}</button>
              <button type="button" class="btn quiet big" disabled={busy} onClick={() => answer(false)}>{ranked ? t.topNo : t.seenNo}</button>
            </div>
            {failed && <p class="error" role="alert">{failed}</p>}
            <p class="fine">{ranked ? t.topNoHint : t.seenNoHint}</p>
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

function OnlineLobby({ view, me, say, onWarmUp }: Props) {
  const here = view.names!.length + view.unnamed!;
  const robots = view.names!.some(isRobot);
  const left = Math.ceil(useLeft(view.movesAt || view.robotsAt || 0) / 1000);
  return (
    <main class="play-mid wait">
      <p class="pill"><Words of={view.title} /></p>
      <Late code={view.code} />
      {view.movesAt! > 0
        ? <div role="timer"><h1>{t.startsIn}</h1><strong class="starts-in">{left}</strong></div>
        : <><p>{t.youAreIn}</p><h1>{view.expected ? t.onTheWay : t.firstHere}</h1><p>{view.expected ? t.onTheWayHint : me.invited ? t.invitedHint : t.firstHereHint}</p><p class="soon" role="timer">{t.robotsIn} {left}</p></>}
      <ToWarmUp onOpen={onWarmUp} />
      <Invite url={joinAddress(view.code)} onSend={() => say({ t: "invited", sent: true })} />
      <People view={view} me={me} />
      {me.ready ? <p class="soon"><Icon name="check" />{t.youAreReady}</p>
        : <div class="press"><button type="button" class="btn big" onClick={() => say({ t: "ready" })}><Icon name={here > 1 ? "check" : "play"} />{here > 1 ? t.imReady : t.startAlone}</button></div>}
      {here > 1 && <p class="fine">{robots ? t.robotsCame : t.readyHint}</p>}
      {here === 1 && <WaitingNow title={t.waitElsewhere} except={view.quizId} />}
    </main>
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
      <p class="pill"><Words of={view.title} /></p>
      {me.leads ? (
        <>
          <h1>{t.invite}</h1>
          <div class="card invite"><QR text={url} label={url} /><strong>{spaced(view.code)}</strong></div>
        </>
      ) : <><p>{t.youAreIn}</p><h1 class="who-am-i">{me.name}</h1><p>{t.leaderStarts}</p><CallMe on={me.called} say={say} /></>}
      {!me.leads && <ToWarmUp onOpen={onWarmUp} />}
      {!inviting && <Invite url={url} look={me.leads ? "btn small" : undefined} />}
      {!view.teams && <People view={view} me={me} />}
      {me.leads && <><WarmAll view={view} say={say} /><ToWarmUp onOpen={onWarmUp} quiet /></>}
      {opened && <div class="card team-card"><RoomCard view={view} say={say} /></div>}
      {opened && <div class="opener"><PlayOrHost plays onChange={onHost!} /></div>}
      {opened && (
        <div class="card team-card">
          <h2>{t.inTeams}</h2>
          <TeamChoice view={view} say={say} />
          {view.teams && !own && <TeamPeople view={view} say={say} />}
        </div>
      )}
      {own ? <TeamDoor view={view} me={me} say={say} refused={refused === "team"} /> : view.teams && !opened && <TeamList view={view} me={me} />}
      {own && opened && <div class="card team-card"><h2>{t.teamsNow}</h2><TeamPeople view={view} say={say} /></div>}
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
  const robots = names.filter(isRobot).length;
  return (
    <section class="who-is-here" aria-live="polite">
      <p><b>{counted(names.length - robots + unnamed + moreNames, "here")}{robots > 0 && ` + ${counted(robots, "robot")}`}</b></p>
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
  if (view.way === "online" || view.way === "alone") return <NextOnes quizId={view.quizId} onPick={(quiz) => (view.way === "online" ? playOnline(quiz.id, { replace: true }) : changeGame(view.code, quiz.id))} />;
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
  const kept = useKept(view), [signs, setSigns] = useState(""); // with these words
  useHold(signs !== "" && kept.who === null, () => setSigns(""));
  if (waiting) return <Suspense view={view} />;
  if (signs && kept.who === null) return <Login stay lead={signs} onBack={() => setSigns("")} />;
  return (
    <Finish view={view} me={me} won={teamEnd(view, me)} alone={isSolo(view)}>
      {view.teams ? <TeamList view={view} me={me} /> : <Board view={view} me={me} />}
      {view.way === "online" ? (
        <>
          {failed && <p class="error" role="alert">{failed}</p>}
          <button type="button" class="btn big" disabled={busy} onClick={() => act(() => playOnline(view.quizId!, { replace: true }))}><Icon name="play" />{t.playNext}</button>
          {!isRandom(view.quizId!) && <a class="btn quiet" href={`/top/${view.quizId}`}>{t.topTitle}</a>}
        </>
      ) : me.leads ? (
        <>
          <button type="button" class="btn big" disabled={!live} onClick={() => say({ t: "again" })}><Icon name="play" />{t.playAgain}</button>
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
