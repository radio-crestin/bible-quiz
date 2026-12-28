import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useState } from "preact/hooks";
import { type Names, type Ranked, type Result, type View, isRobot } from "../../shared/protocol";
import type { OwnResult } from "../../shared/results";
import { Avatar, Shape } from "../art";
import { InstallOffer, played } from "../install";
import type { Live } from "../live";
import { passOf, useLeft } from "../live";
import { keyFor, myResults } from "../mine";
import { Invite, Late, Row, WaitingNow, playOnline, useAct } from "../online";
import { Icon, LeaderboardEvery, Loading, NamePick, QR, Words, joinAddress, spaced } from "../ui";
import { TeamChoice, TeamDoor, TeamList, TeamPeople, TeamStanding, teamEnd } from "../teams";
import { behind, counted, lang, num, place, streak, t } from "../words";
import { PickQuiz, WallButton } from "./host";

const PODIUM_MS = 6500; // a big screen says first who won

/** What the phones show around the questions. They show everything: a big screen is an extra. */
type Me = NonNullable<View["me"]>;
type Props = { view: View; me: Me; say: Live["say"]; refused?: Live["refused"]; onHost?: () => void };

/** Someone who came to an online game that has begun: on to the next one. */
export function NextLobby({ quizId }: { quizId: string }) {
  const { act, failed } = useAct();
  const go = () => act(() => playOnline(quizId, { replace: true, late: true }));
  useEffect(() => void go(), []);
  return (
    <main class="play-mid">
      {failed ? <><p class="error" role="alert">{failed}</p><button type="button" class="btn sapphire big" onClick={go}>{t.again}</button></> : <><Loading /><p>{t.nextLobby}</p></>}
    </main>
  );
}

/** Before an online lobby: a name, and whether the others may see it. Nothing is chosen for anybody. */
export function Entry({ view, game }: { view: View; game: Live }) {
  const live = game.link === "live";
  const { act, busy, failed } = useAct();
  const [who, setWho] = useState<keyof Names | null>(null);
  const name = live && who ? game.names?.[who] : undefined;
  const another = () => game.say({ t: "names", lang: lang.value });
  useEffect(() => void (live && another()), [live, lang.value]);
  const facts = [t.topSees, t.topKeeps, t.topRemove];
  return (
    <main class="play-mid">
      <Late code={view.code} />
      <div class="card entry pop">
        <p class="tag"><Words of={view.title} /></p>
        <div class="entry-name"><NamePick names={live ? game.names : null} who={who} onWho={setWho} onOther={another} /></div>
        <h1>{t.askTop}</h1>
        <ul class="kept">{facts.map((fact) => <li key={fact}><Icon name="check" /><span>{fact}</span></li>)}</ul>
        <div class="pair">
          <button type="button" class="btn quiet big" disabled={!name || busy} onClick={() => act(async () => game.say({ t: "join", name: name!, key: await keyFor(view.quizId!) }))}>{t.topYes}</button>
          <button type="button" class="btn quiet big" disabled={!name || busy} onClick={() => game.say({ t: "join", name: name! })}>{t.topNo}</button>
        </div>
        {failed && <p class="error" role="alert">{failed}</p>}
        <p class="fine">{t.topNoHint} <a href="/privacy" target="_blank">{t.privacy}</a></p>
      </div>
    </main>
  );
}

export function Lobby(props: Props) {
  useLayoutEffect(() => scrollTo(0, 0), []); // from its top, however far down the last answer was
  return props.view.way === "online" ? <OnlineLobby {...props} /> : <LinkLobby {...props} />;
}

function OnlineLobby({ view, me, say }: Props) {
  const here = view.names!.length + view.unnamed!;
  const robots = view.names!.some(isRobot);
  const left = Math.ceil(useLeft(view.movesAt || view.robotsAt || 0, 200) / 1000);
  return (
    <main class="play-mid wait">
      <p class="pill"><Words of={view.title} /></p>
      <Late code={view.code} />
      {view.movesAt! > 0
        ? <div role="timer"><h1>{t.startsIn}</h1><strong class="starts-in">{left}</strong></div>
        : <><div class="bob big-avatar"><Avatar id={me.id} /></div><h1>{view.expected ? t.onTheWay : t.firstHere}</h1><p>{view.expected ? t.onTheWayHint : me.invited ? t.invitedHint : t.firstHereHint}</p><p class="soon" role="timer">{t.robotsIn} {left}</p></>}
      <Invite code={view.code} onSend={(sent) => say({ t: "invited", sent })} />
      <People view={view} me={me} />
      {me.ready ? <p class="soon"><Icon name="check" />{t.youAreReady}</p>
        : <div class="press"><button type="button" class="btn emerald big" onClick={() => say({ t: "ready" })}><Icon name={here > 1 ? "check" : "play"} />{here > 1 ? t.imReady : t.startAlone}</button></div>}
      {here > 1 && <p class="fine">{robots ? t.robotsCame : t.readyHint}</p>}
      {here === 1 && <WaitingNow title={t.waitElsewhere} except={view.quizId} />}
    </main>
  );
}

/** Everyone who came by the link. `onHost`: whoever opened the game goes on as its host only. */
function LinkLobby({ view, me, say, refused, onHost }: Props) {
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
      ) : <><div class="bob big-avatar"><Avatar id={me.id} /></div><h1>{t.youAreIn}</h1><p class="soon">{t.leaderStarts}</p></>}
      {!inviting && <Invite code={view.code} look={me.leads ? "btn small sapphire" : undefined} />}
      {!view.teams && <People view={view} me={me} />}
      {opened && <WallButton view={view} say={say} />}
      {opened && (
        <div class="card team-card">
          <h2>{t.inTeams}</h2>
          <TeamChoice view={view} say={say} />
          {view.teams && !own && <TeamPeople view={view} say={say} />}
        </div>
      )}
      {own ? <TeamDoor view={view} me={me} say={say} refused={refused === "team"} /> : view.teams && !opened && <TeamList view={view} me={me} />}
      {own && opened && <div class="card team-card"><h2>{t.teamsNow}</h2><TeamPeople view={view} say={say} /></div>}
      {me.leads && <LeaderboardEvery every={view.leaderboardEvery} questions={view.questions} onChange={(every) => say({ t: "leaderboard", every: every ?? null })} />}
      {me.leads && <div class="press"><button type="button" class="btn emerald big" onClick={() => say({ t: "next", phase: view.phase, index: view.index })}><Icon name="play" />{t.nextStart}</button></div>}
      {opened && <button type="button" class="link" onClick={onHost}>{t.justHost}</button>}
    </main>
  );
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
        <li class="me"><Avatar id={me.id} />{me.name}{me.ready && <Tick />}</li>
        {others.map((p) => <li key={p.id}><Avatar id={p.id} />{p.name}{p.ready && <Tick />}</li>)}
        {moreNames > 0 && <li>+{num(moreNames)}</li>}
        {hidden > 0 && <li>+{counted(hidden, "unnamed")}</li>}
      </ul>
    </section>
  );
}
/** How many others are not shown to the players, as they did not agree to be. */
const unseen = (view: View, me: Me) => Math.max(0, (view.unnamed ?? 0) - (me.shown ? 0 : 1));
/** Whether there is anybody to compare with: places are only among those who are shown. */
const ranked = (view: View, me: Me) => view.players - unseen(view, me) > 1;
const Tick = () => <><Icon name="check" /><span class="spoken">({t.isReady})</span></>;

/** Your own place, and how far the next one is: after each question, also when no leaderboard is shown. */
const Standing = ({ me, result }: { me: Me; result: Result }) => (me.score > 0 || result.behind) && (
  <p class="pill rank">{me.score > 0 && (me.rank === 1 ? t.leading : place(me.rank))}{result.behind && <small>{behind(result.behind.name, result.behind.gap)}</small>}</p>
);

/** The question closed: how it went, the leaderboard when it is time for it, and when the next one comes. In a game with a host or a big screen the leaderboard has a moment of its own. */
export function Reveal({ view, me, say, report }: Props & { report: ComponentChildren }) {
  const { slide } = view;
  const result = me.result!;
  const left = Math.ceil(useLeft(view.movesAt!, 200) / 1000);
  const next = view.way === "alone" ? <GoOn view={view} say={say} />
    : view.movesAt! > 0 && <p class="soon" role="timer">{view.boardNext ? t.boardIn : view.index + 1 < view.total ? t.nextIn : t.podiumIn} {left}</p>;
  const standing = view.teams ? <TeamStanding view={view} me={me} /> : view.top ? <Board view={view} me={me} /> : slide?.points !== 0 && ranked(view, me) && <Standing me={me} result={result} />;
  if (view.phase === "board") return <main class="play-mid reveal"><h1 class="pop">{t.boardNow}</h1>{view.teams ? standing : <Scores view={view} me={me} />}{next}{report}</main>;
  return (
    <main class="play-mid reveal">
      <h1 class="pop">{result.right ? t.right : result.answered ? t.wrong : t.late}{result.right && result.points > 0 && <em>+{num(result.points)}</em>}</h1>
      {result.streak > 1 && <p class="streak"><Shape name="flame" />{streak(result.streak)}</p>}
      {!result.right && slide?.correct && (
        <div class="card answer"><span>{slide.correct.length > 1 ? t.rightAnswers : t.rightAnswer}</span>{slide.correct.map((n) => <strong key={n}><Words of={slide.options![n]!} /></strong>)}</div>
      )}
      {slide?.reference && (slide.reference.ro || slide.reference.en) && <p class="verse"><Words of={slide.reference} /></p>}
      {standing}
      {next}
      {report}
    </main>
  );
}

/** Alone, what there is to read stays until its reader goes on. */
export const GoOn = ({ view, say }: Pick<Props, "view" | "say">) => (
  <div class="press"><button type="button" class="btn emerald big" onClick={() => say({ t: "next", phase: view.phase, index: view.index })}><Icon name="next" />{view.index + 1 < view.total ? t.readOn : t.seeResult}</button></div>
);

/** The scores, and that whoever is not shown is not counted: a first place may not be the most points. */
function Board({ view, me }: { view: View; me: Me }) {
  const hidden = unseen(view, me);
  return <>{ranked(view, me) && <Scores view={view} me={me} />}{hidden > 0 && <p class="fine">+{counted(hidden, "unnamed")}, {t.notCounted}</p>}</>;
}

/** The best five, and yourself wherever you are. Someone who did not agree to be shown is only on their own phone. */
function Scores({ view, me }: { view: View; me: Me }) {
  const top = view.top ?? [];
  const row = (p: Pick<Ranked, "id" | "name" | "rank" | "score">, note?: string) => <Row key={p.id} place={p.rank} id={p.id} name={p.name} me={p.id === me.id} note={note}>{num(p.score)}</Row>;
  if (me.shown || top.some((p) => p.id === me.id)) return <ol class="rows">{top.map((p) => row(p))}{!top.some((p) => p.id === me.id) && row(me)}</ol>;
  const [ahead, behind] = [top.filter((p) => p.score >= me.score), top.filter((p) => p.score < me.score)]; // their places don't count you
  return <ol class="rows">{ahead.map((p) => row(p))}{row(me, t.onlyYou)}{behind.map((p) => row({ ...p, rank: p.rank + 1 }))}</ol>;
}

/** The end: your place, the winners, and what comes next. */
export function End({ view, me, say, live, report }: Props & { live: boolean; report: ComponentChildren }) {
  const { act, busy, failed } = useAct();
  const [picking, setPicking] = useState(false);
  const byLink = view.way === "hall" || view.way === "friends";
  const waiting = useLeft(view.screens ? view.since + PODIUM_MS : 0, 250) > 0;
  useEffect(() => void (byLink && !waiting && played()), [waiting]);
  if (waiting) return <main class="play-mid"><div class="big-icon bob"><Icon name="cup" /></div><h1>{t.whoWon}</h1></main>;
  return (
    <main class="play-mid">
      {!view.teams && ranked(view, me) && me.result && <div class={`medal pop m${me.rank}`}><span>{t.finalPlace}</span><strong>{me.rank}</strong></div>}
      <h1>{teamEnd(view, me) ?? t.wellPlayed}</h1>
      {view.teams && <><TeamList view={view} me={me} /><p>{t.yourPoints}</p></>}
      <p class="gained">{counted(me.score, "point")}</p>
      <p>{counted(me.hits, "rightAnswer")}</p>
      {view.way === "alone" && <p class="fine">{t.notKept}</p>}
      {!view.teams && <Board view={view} me={me} />}
      {view.way === "online" ? (
        <>
          {me.shown && <OnTheBoard quizId={view.quizId!} />}
          {failed && <p class="error" role="alert">{failed}</p>}
          <button type="button" class="btn emerald big" disabled={busy} onClick={() => act(() => playOnline(view.quizId!, { replace: true }))}><Icon name="play" />{t.playNext}</button>
          <a class="btn quiet" href={`/top/${view.quizId}`}>{t.topTitle}</a>
        </>
      ) : me.leads ? (
        <>
          <button type="button" class="btn emerald big" disabled={!live} onClick={() => say({ t: "again" })}><Icon name="play" />{t.playAgain}</button>
          {passOf(view.code, "host") && <button type="button" class="btn quiet" onClick={() => setPicking(true)}>{t.pickAnother}</button>}
        </>
      ) : <p class="soon">{t.leaderAgain}</p>}
      {report}
      <a class="link" href="/">{t.home}</a>
      {byLink && !me.leads && <InstallOffer after={4000} />}
      {picking && <PickQuiz code={view.code} alone={view.way === "alone"} onClose={() => setPicking(false)} />}
    </main>
  );
}

/** Where this browser's best game stands on the public leaderboard now. */
function OnTheBoard({ quizId }: { quizId: string }) {
  const [mine, setMine] = useState<OwnResult | null>(null);
  useEffect(() => void myResults(quizId).then(([r]) => setMine(r ?? null), () => {}), []);
  return mine && <p class="pill">{t.topTitle}: {place(mine.place)}</p>;
}
