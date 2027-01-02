import { Look } from "../film";
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { USUAL_POINTS } from "../../shared/limits";
import { type View, isSolo } from "../../shared/protocol";
import { pick } from "../../shared/text";
import { aloneSound } from "../alone";
import { type QuizCard, changeGame, loadMe, me, quizzes, startGame, takePlace, willPlay, wordsOf } from "../api";
import { Window } from "../art";
import { Reading, Verse, Why } from "../bible";
import { played } from "../install";
import { type Live, dropPass, passOf, serverNow, useAwake, useHeld, useLeft, useLive } from "../live";
import { isNext } from "../keys";
import { shareGame } from "../link";
import { CopyLink, Invite, WhatsApp } from "../online";
import { openProjector } from "../projector";
import { Find } from "../find";
import { address, goHome, inStoreApp, useHold } from "../route";
import { tell } from "../steps";
import { inHand } from "../store";
import { useTune } from "../tune";
import { useOtherDevice } from "../devices";
import { BattleChoice, FightBar, LandMap, MapEnd, Sides, Turns, mapSays, mapWon, useShapes } from "../battle";
import { useSuspense } from "../reveal";
import { Suggestions } from "../suggested";
import { TeamChoice, TeamList, TeamPeople } from "../teams";
import { MusicButton, MusicStop, OwnSound, SoundWaits } from "./music";
import { WarmAll } from "../warm-up";
import { HowMany, RightOne } from "../typed";
import { GameOver, WayBack, Ask, Dialog, Icon, LeaderboardEvery, LinkLost, Loading, Medal, Notice, PlayOrHost, QR, signs, Switch, Tile, TopBar, Words, joinAddress, spaced } from "../ui";
import { counted, lang, num, t, worth } from "../words";
import { fill } from "../words-look";

export const nextWords = (next: NonNullable<View["next"]>, solo?: boolean) =>
  ({ start: t.nextStart, skip: t.filmSkip, options: t.nextOptions, close: t.nextClose, board: t.nextBoard, map: t.nextMap, slide: t.nextSlide, podium: solo ? t.showResult : t.nextPodium })[next];

/** The controls of whoever just hosts the game: lets people in and moves it on. */
export function Host({ code }: { code: string }) {
  const game = useLive(code, "host");
  const { view, link } = game;
  const [ending, setEnding] = useState(false);
  const [failed, setFailed] = useState("");
  const [picking, setPicking] = useState(false);
  const suspense = useSuspense(view);
  const [setting, setSetting] = useState(false);
  useAwake();
  useEffect(() => void (view?.phase === "podium" && played()), [view?.phase]);
  useTune(view, game.say, link === "live");
  const asks = useOtherDevice(code, game);
  const hears = Boolean(view?.sounds && view.way !== "friends"); // unless a big screen makes the sound of the game
  const [sounds] = useState(() => aloneSound(serverNow));
  const held = useHeld(view ?? { phase: "lobby", since: 0 }); // heard beside a big screen, it tells the answer no sooner
  useEffect(() => sounds.show(hears && (link === "live" || link === "lost") ? view : null, held), [view, link, hears, held]);
  useEffect(() => () => sounds.show(null), []);
  // Whoever plays too has their place among the players, not here; but another device of theirs stays beside it, with all that is here and no answers early.
  const beside = view?.way === "friends" && !passOf(code, "host")?.plays;
  useEffect(() => void (view?.way === "friends" && !beside && takePlace(code, true)), [view?.way]);
  const quizId = view?.quizId ?? passOf(code, "host")?.quizId; // another device may have changed it
  const isOn = Boolean(view) && link !== "gone" && !game.refused && view!.phase !== "podium" && (view!.phase !== "lobby" || view!.players > 0);
  const [leaving, setLeaving] = useState(false);
  const leave = () => setLeaving(true);
  const asksToLeave = isOn && !beside; // the game goes on with the page they play on
  const out = useRef(goHome);
  out.current = asksToLeave ? leave : goHome;
  useHold(Boolean(view) && link !== "gone" && !game.refused && !leaving, () => out.current());

  // The same keys as a presentation, whatever was pressed last.
  useEffect(() => {
    if (!view?.next) return;
    const press = (e: KeyboardEvent) => {
      if (!isNext(e) || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      game.say({ t: "next", phase: view.phase, index: view.index });
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, [view]);

  if (game.refused === "host" && asks) return <><TopBar /><Loading /></>;
  if (game.refused === "host") return <Notice title={t.notHost}><p>{t.notHostHint}</p><a class="btn big" href="/">{t.home}</a></Notice>;
  if (link === "gone") return <GameOver />;
  if (!view || (view.way === "friends" && !beside)) return <><TopBar /><Loading /></>;

  const next = () => game.say({ t: "next", phase: view.phase, index: view.index });
  // An open question goes by its own clock, paused or not. Where they play too, only what there is to read is paused, and only in a game that moves by itself.
  const flows = Boolean(view.battle?.land) && view.phase !== "podium"; // a battle goes on by itself: there is only the pause, for whoever wants to say something
  const reads = view.phase === "reveal" || view.phase === "board" || view.phase === "map" || view.slide?.type === "info";
  const pauses = beside ? reads && (view.auto || view.held) : (view.next !== null || flows) && view.phase !== "lobby" && view.phase !== "open";
  return (
    <div class={`host ${view.battle ? "on-map" : ""}`}>
      <TopBar onBack={out.current} last={<><button type="button" class="round" aria-haspopup="dialog" aria-label={t.share} title={t.share} onClick={() => shareGame(code, pick(view.title, lang.value))}><Icon name="share" /></button><button type="button" class="round" aria-haspopup="dialog" aria-label={t.gameSettings} title={t.gameSettings} onClick={() => setSetting(true)}><Icon name="gear" /></button></>}><strong class="host-title"><Words of={view.title} /></strong></TopBar>
      <LinkLost link={link} />
      {link === "live" && <SoundWaits />}
      <main class={`host-main ${view.phase === "lobby" ? "gathers" : ""}`}>
        {view.phase !== "lobby" && view.screens! > 0 && <div class="music-line"><MusicStop /></div>}
        {view.phase === "lobby" ? <Gather view={view} code={code} say={game.say} />
          : view.phase === "map" ? <HostMap view={view} />
          : view.phase === "podium" ? <>
            <div class="card host-card">
              <p class="tag">{isSolo(view) ? t.wellPlayed : t.podiumNow}</p>
              {view.timeUp && <p class="time-up">{t.timeUp}</p>}
              {suspense ? <p class="host-waits">{t.whoWon}</p> : view.battle?.land ? <><h2>{signs(mapWon(view).title)}</h2><MapEnd view={view} /></> : view.teams ? <TeamList view={view} /> : <ol class="host-top">{view.top!.filter((p) => p.score > 0).map((p) => <li key={p.id}>{!isSolo(view) && <Medal place={p.rank} />}<strong>{p.name}</strong><span>{num(p.score)}</span></li>)}</ol>}
              <div class="row">
                <button type="button" class="btn" onClick={() => game.say({ t: "again" })}><Icon name="play" />{t.playAgain}</button>
                <button type="button" class="btn quiet" onClick={() => setPicking(true)}>{t.pickAnother}</button>
              </div>
            </div>
            <Suggestions view={view} chooses say={game.say} />
          </>
          : <Now view={view} />}
      </main>
      {(view.next || pauses) && (
        <div class="host-next">
          {view.next && <button type="button" class={`btn huge ${view.next === "close" ? "quiet" : ""}`} disabled={link !== "live" || (view.next === "start" && !view.players)} onClick={next}>
            {view.next === "start" && <Icon name="play" />}{view.phase === "watch" ? t.filmSkip : nextWords(view.next, isSolo(view))}{view.movesAt && view.phase !== "watch" ? <Countdown until={view.movesAt} /> : view.next !== "start" && view.next !== "close" && <Icon name="next" />}
          </button>}
          {pauses && (
            <button type="button" class="btn quiet hold" disabled={link !== "live"} onClick={() => game.say({ t: "auto", on: !view.auto })}><Icon name={view.auto ? "pause" : "play"} />{view.auto ? t.pause : view.phase === "watch" || beside ? t.readOn : t.goOn}</button>
          )}
        </div>
      )}
      {setting && (
        <Settings view={view} code={code} say={game.say} live={link === "live"} hears={hears} onClose={() => setSetting(false)}>
          {view.phase === "podium" && quizId && <button type="button" class="btn quiet" onClick={() => startGame(quizId, { hosts: true, apart: view.apart }).then(() => setSetting(false), (e) => setFailed(wordsOf(e)))}>{t.newRoom}</button>}
          {view.phase === "podium" ? <button type="button" class="btn quiet" onClick={goHome}>{t.leaveYes}</button> // the others may still look at how it ended
            : view.phase === "lobby" ? <button type="button" class="btn quiet" disabled={link !== "live"} onClick={() => (game.say({ t: "end" }), dropPass(code, "host"), goHome())}>{t.leave}</button>
            : <button type="button" class="btn quiet" disabled={link !== "live"} onClick={() => setEnding(true)}>{t.end}</button>}
          {failed && <p class="error" role="alert">{failed}</p>}
        </Settings>
      )}
      {leaving && <Ask question={t.leaveAsk} yes={t.leaveYes} no={t.leaveNo} onYes={goHome} onClose={() => setLeaving(false)}><p>{view.auto ? t.leaveHostAuto : t.leaveHostHeld} {inStoreApp ? t.leaveBackApp : passOf(code, "host")?.by ? t.leaveBackAnywhere : t.leaveBackHere} <WayBack code={code} path={`/host/${code}`} /></p></Ask>}
      {ending && <Ask question={t.endAsk} yes={t.end} onYes={() => (game.say({ t: "end" }), goHome())} onClose={() => setEnding(false)} />}
      <Reading view={view} say={game.say} live={link === "live"} busy={setting || ending || leaving || picking} />
      {picking && <PickQuiz code={code} onClose={() => setPicking(false)} />}
    </div>
  );
}

/** Another quiz for the same people: their own ones first, then the public ones. */
export function PickQuiz({ code, alone, onClose }: { code: string; alone?: boolean; onClose: () => void }) {
  const [mine, setMine] = useState<QuizCard[]>([]);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => {
    if (me.value === undefined) await loadMe();
    if (me.value) setMine((await quizzes.mine()).filter((q) => !q.public));
  };
  useEffect(() => void load().catch((e) => setFailed(wordsOf(e))), []);
  const choose = async (id: string) => {
    setBusy(true);
    setFailed("");
    await changeGame(code, id).then(onClose, (e) => (setFailed(wordsOf(e)), setBusy(false)));
  };
  const rows = (some: QuizCard[], told?: (id: string) => string | null) => (
    <ul class="pick-list">
      {some.map((q) => (
        <li key={q.id}><button type="button" disabled={busy} onClick={() => choose(q.id)}><Window seed={q.id} /><span><strong>{pick(q.title, lang.value) || t.untitled}</strong><small>{counted(q.questions, "question")}{told?.(q.id) && ` · ${told(q.id)}`}</small></span></button></li>
      ))}
    </ul>
  );
  return (
    <Dialog onClose={onClose} label={t.pickAnother}>
      <h2>{t.pickAnother}</h2>
      <p>{alone ? t.wayAloneHint : t.pickAnotherHint}</p>
      {failed && <p class="error" role="alert">{failed}</p>}
      {mine.length > 0 && <>{rows(mine)}<h3>{t.publicOnes}</h3></>}
      <Find>{rows}</Find>
    </Dialog>
  );
}

/** The seconds left until the game takes this step by itself. */
function Countdown({ until }: { until: number }) {
  return <b class="countdown" aria-hidden="true">{Math.ceil(useLeft(until) / 1000)}</b>;
}

/** Before the start: how people come in, who came, and the big screen. All that is set once is in the settings. */
function Gather({ view, code, say }: { view: View; code: string; say: Live["say"] }) {
  const shared = () => tell({ step: "quiz shared" });
  return (
    <>
      <div class="gather">
        <section class="card join-card">
          <QR text={joinAddress(code)} label={joinAddress(code)} />
          <div>
            <h2>{t.peopleJoin}</h2>
            <p>{t.peopleJoinHint}</p>
            <p class="address"><b>{location.host}</b><span>{t.code}</span><b class="code">{spaced(code)}</b></p>
            <div class="invites"><CopyLink text={joinAddress(code)} onSend={shared} /><WhatsApp url={joinAddress(code)} onSend={shared} /></div>
          </div>
        </section>
        <WallCard view={view} code={code} />
        <WarmAll view={view} say={say} />
      </div>
      <People view={view} say={say} />
    </>
  );
}

/** The big screen in one line. On a computer it opens at once; how to have it on another machine is one press further. */
function WallCard({ view, code }: { view: View; code: string }) {
  const [open, setOpen] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const how = () => setOpen(true);
  return (
    <section class={`card wall-card ${view.screens ? "on" : ""}`}>
      <Icon name={view.screens ? "check" : "screen"} />
      <h2>{view.screens ? t.screenOpen : t.wallIfYouLike}</h2>
      {inHand() ? <button type="button" class="btn small quiet" onClick={how}>{t.wallHow}</button> : (
        <div class="row">
          <button type="button" class="link" onClick={how}>{t.wallElsewhere}</button>
          <button type="button" class="btn small quiet" onClick={async () => setBlocked(!(await openProjector(code)))}>{view.screens ? t.openAnother : t.openScreen}</button>
        </div>
      )}
      {view.screens! > 0 && <div class="music-line"><MusicStop /></div>}
      {blocked && <p class="error" role="alert">{t.popupBlocked}</p>}
      {open && <Dialog onClose={() => setOpen(false)} label={t.wallIfYouLike}><div class="wall-window"><h2>{t.wallIfYouLike}</h2><ScreenButton view={view} code={code} /></div></Dialog>}
    </section>
  );
}

/** Everyone in the game, each with a button that removes them; not whoever looks, when they play too. */
function People({ view, say }: { view: View; say: Live["say"] }) {
  return (
    <section class="card people">
      <h2>{counted(view.players, "player")}</h2>
      {!view.players && <p>{t.noPlayers}</p>}
      {view.teams && !view.me ? <TeamPeople view={view} say={say} kicks /> : <ul>
        {view.names!.map((p) => (
          <li key={p.id} class={p.here ? "" : "away"}>
            <span>{p.name}{!p.here && <small> · {p.gone ? t.away : t.paused}</small>}</span>
            {view.phase !== "lobby" && <b>{num(p.score)}</b>}
            {p.id === view.me?.id ? <small>{t.you}</small> : <button type="button" class="round tiny" aria-label={`${t.remove}: ${p.name}`} title={t.remove} onClick={() => say({ t: "kick", id: p.id })}><Icon name="close" /></button>}
          </li>
        ))}
      </ul>}
    </section>
  );
}

/** Behind the gear: all that is set once or seldom, beside the game, which goes on. What can't be changed any more isn't shown. Whoever plays too has the same, but for what their own page before the start shows already. `children`: what ends the game. */
function Settings({ view, code, say, live, hears, onClose, children }: { view: View; code: string; say: Live["say"]; live: boolean; hears: boolean; onClose: () => void; children: ComponentChildren }) {
  const early = view.phase === "lobby", hosts = !view.me;
  return (
    <Dialog onClose={onClose} label={t.gameSettings}>
      <h2 class="settings-name">{t.gameSettings}</h2>
      <div class="host-settings">
        {!early && !hosts && <section><h3>{t.invite}</h3><Invite url={joinAddress(code)} /></section>}
        {early && hosts && <section><h3>{t.playAsk}</h3><PlayOrHost plays={view.way === "friends"} disabled={!live} onChange={() => (view.way === "friends" ? say({ t: "lead", plays: false }) : (willPlay(code), say({ t: "lead", plays: true })))} /></section>}
        {early && !view.battle && (
          <section>
            <h3>{t.pace}</h3>
            <Pace view={view} say={say} />
          </section>
        )}
        {early && !(view.me && passOf(code, "host") === null) && <section><h3>{t.mapOf}</h3><BattleChoice battle={view.battle} say={say} /></section>}
        {early && hosts && <section><h3>{t.inTeams}</h3><TeamChoice view={view} say={say} /></section>}
        <section><h3>{t.roomAsk}</h3><RoomChoice view={view} say={say} /></section>
        <section><h3>{t.soundPanel}</h3>{hears && <OwnSound />}<MusicButton /></section>
        {!early && <section class="wall-window"><h3>{view.screens ? t.screenOpen : t.wallIfYouLike}</h3><ScreenButton view={view} code={code} /></section>}
        {!(early && hosts) && <People view={view} say={say} />}
        {children && <div class="host-ends">{children}</div>}
      </div>
    </Dialog>
  );
}

/** Whether everyone is in one room, asked before a game with friends, and whether the players hear it, which follows from that until it is changed. Whoever opened the game may change both at any time. */
function RoomChoice({ view, say }: { view: View; say: Live["say"] }) {
  const pick = (apart: boolean) => apart !== view.apart && say({ t: "room", apart });
  const wall = Boolean(view.screens) && (view.muted || view.way === "hall"); // it sounds in place of this page
  return (
    <>
      <div class="team-choice two" role="group" aria-label={t.roomAsk}>
        <button type="button" aria-pressed={!view.apart} onClick={() => pick(false)}>{t.oneRoom}</button>
        <button type="button" aria-pressed={Boolean(view.apart)} onClick={() => pick(true)}>{t.manyPlaces}</button>
      </div>
      <Switch on={Boolean(view.muted)} title={t.mutePlayers} hint={!view.muted ? t.roomApartHint : !view.screens ? t.mutedHint : view.hereToo ? t.mutedBoth : t.mutedWall} onChange={(on) => say({ t: "mute", on })} />
      {wall && <Switch on={Boolean(view.hereToo)} title={t.hearHere} hint={t.hearHereHint} onChange={(on) => say({ t: "hear", on })} />}
    </>
  );
}

/** The same for who plays too, with what follows from it: a room may have a TV, now or later; elsewhere each one hears the game. */
export function RoomCard({ view, say }: { view: View; say: Live["say"] }) {
  return (
    <section class="room-card">
      <h2>{t.roomAsk}</h2>
      <RoomChoice view={view} say={say} />
      <MusicButton />
    </section>
  );
}

/** A television, for who is in one room: its address. An online game with friends becomes one in a room as soon as that is opened. */
export function TvCard({ view }: { view: View }) {
  const [open, setOpen] = useState(false);
  if (!open && !view.screens) return <button type="button" class="btn small quiet" onClick={() => setOpen(true)}><Icon name="screen" />{t.wallIfYouLike}</button>;
  return <div class="card team-card tv-card"><h2>{view.screens ? t.screenOpen : t.wallIfYouLike}</h2>{view.screens ? view.muted && <p>{t.mutedWall}</p> : <div class="wall-window"><ScreenButton view={view} code={view.code} hint={view.apart ? t.tvMakesRoom : undefined} /></div>}</div>;
}

/** Before the start: whether the game moves on by itself, and when it shows the leaderboard. A battle always does, and has none. */
const Pace = ({ view, say }: { view: View; say: Live["say"] }) => (
  <>
    <Switch on={view.auto!} title={t.auto} hint={t.autoHint} onChange={(on) => say({ t: "auto", on })} />
    <LeaderboardEvery every={view.leaderboardEvery} questions={view.questions} onChange={(every) => say({ t: "leaderboard", every: every ?? null })} />
  </>
);

/** For whoever opened the game and plays in it: the same settings, from the lobby to the end, with a big screen or without. */
export function HostButton({ view, say, live }: { view: View; say: Live["say"]; live: boolean }) {
  const [open, setOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const { phase } = view, on = phase !== "lobby" && phase !== "podium";
  useTune(view, say, true);
  return (
    <>
      <button type="button" class="round controls" aria-haspopup="dialog" aria-label={t.gameSettings} title={t.gameSettings} onClick={() => setOpen(true)}><Icon name="gear" /></button>
      {open && (
        <Settings view={view} code={view.code} say={say} live={live} hears={false} onClose={() => setOpen(false)}>
          {on && (
            <>
              {phase !== "open" && (!view.next || phase === "watch") && <button type="button" class="btn quiet" disabled={!live} onClick={() => say({ t: "auto", on: view.held === true })}><Icon name={view.held ? "play" : "pause"} />{view.held ? t.readOn : t.pause}</button>}
              <button type="button" class="btn quiet" disabled={!live} onClick={() => setEnding(true)}>{t.end}</button>
            </>
          )}
        </Settings>
      )}
      {ending && <Ask question={t.endAsk} yes={t.end} onYes={() => (say({ t: "end" }), goHome())} onClose={() => setEnding(false)} />}
    </>
  );
}

/** The big screen, on a phone better opened elsewhere (`inHand`): anywhere by its address or here in a window of its own: the address shows the game and cannot lead it. */
function ScreenButton({ view, code, hint = t.wallHint }: { view: View; code: string; hint?: string }) {
  const [blocked, setBlocked] = useState(false);
  const here = (
    <button type="button" class={`btn ${view.screens || inHand() ? "quiet small" : ""}`} onClick={async () => setBlocked(!(await openProjector(code)))}>
      <Icon name="screen" />{inHand() ? t.openHere : view.screens ? t.openAnother : t.openScreen}
    </button>
  );
  return (
    <>
      <p>{hint}</p>
      <p class="address"><b>{location.host}{address(`/screen/${code}`)}</b></p>
      <div class="row">
        <CopyLink text={location.origin + address(`/screen/${code}`)} label={t.copyScreen} said={t.copiedScreen} />
        {inHand() && here}
      </div>
      {!inHand() && <><p>{t.openScreenHint}</p>{here}</>}
      {blocked && <p class="error" role="alert">{t.popupBlocked}</p>}
    </>
  );
}

/** The map of a battle, as the players see it. */
function HostMap({ view }: { view: View }) {
  const battle = view.battle!, shapes = useShapes(battle.country), { title, hint } = mapSays(view, shapes);
  return <div class="card host-card host-map"><h1>{signs(title)}</h1>{hint && <p>{signs(hint)}</p>}<Turns view={view} /><LandMap shapes={shapes} battle={battle} label={t.mapOf} /><Sides view={view} /></div>;
}

/** What everyone sees now. The right answer comes to the host when it comes to everyone: with a big screen, after the same breath. */
export function Now({ view }: { view: View }) {
  const { phase } = view;
  const slide = useHeld(view) && view.slide ? { ...view.slide, ...(view.slide.typed && { options: undefined }), correct: undefined, counts: undefined, reference: undefined, explanation: undefined } : view.slide;
  const left = useLeft(phase === "open" ? view.closesAt : 0);
  if (!slide) return null;
  const aloud = slide.aloud && phase === "ready";
  return (
    <div class="card host-card">
      <div class="host-line">
        {!view.battle && <span class="tag">{fill(t.placeOf, { n: view.index + 1, all: view.total })}</span>}
        {phase === "open" && <span class="tag">{Math.ceil(left / 1000)} s</span>}
        {(phase === "open" || phase === "reveal") && !view.battle && <span class="tag">{fill(t.answeredOf, { n: num(view.answered), all: num(view.players) })}</span>}
        {phase === "board" && <span class="tag">{t.boardNow}</span>}
        {slide.points !== undefined && slide.points !== USUAL_POINTS && <span class="tag">{worth(slide.points)}</span>}
        {slide.many && !slide.correct?.length && <span class="tag">{t.pickAll}</span>}
      </div>
      {view.battle?.fight && <FightBar view={view} told={phase === "reveal" && Boolean(slide.correct?.length)} />}
      {aloud && <div class="aloud"><Icon name="ear" /><div><strong>{t.readThis}</strong><p>{t.readThisHint}</p></div></div>}
      {phase === "watch" && <p class="tag">{view.stopped ? t.filmStopped : t.filmPlays}</p>}
      {slide.media && (slide.media.kind === "picture" ? <Look of={slide.media} /> : <img class="look-film" src={slide.media.poster} alt="" />)}
      <h1><Words of={slide.text!} /></h1>
      {slide.body && <p class="body"><Words of={slide.body} /></p>}
      {slide.typed && (slide.options?.length ? <><div class="tiles small-tiles"><RightOne typed={slide.typed} right={slide.options} /></div>{slide.counts && !view.battle && <HowMany typed={slide.typed} counts={slide.counts} />}</> : <p class="tag">{slide.typed === "number" ? t.onPhoneNumber : t.onPhoneText}</p>)}
      {slide.options && !slide.typed && (
        <div class="tiles small-tiles">
          {slide.options.map((o, n) => (
            <Tile key={n} n={n} text={o} state={slide.correct?.length ? (slide.correct.includes(n) ? "right" : "dim") : undefined}>
              {slide.counts && <b class="tile-count">{slide.counts[n]}</b>}
              {slide.correct?.includes(n) && <span class="tick"><Icon name="check" /></span>}
            </Tile>
          ))}
        </div>
      )}
      {slide.reference && (slide.reference.ro || slide.reference.en) && <p class="fine"><Verse slide={slide} /></p>}
      {slide.explanation && <div class="why-card"><b>{t.explanation}</b><Why slide={slide} /></div>}
      {phase === "ready" && view.opensAt > 0 && <p class="fine">{t.opensAlone}</p>}
    </div>
  );
}
