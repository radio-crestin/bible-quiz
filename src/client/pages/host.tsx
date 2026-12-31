import { Look } from "../film";
import { useEffect, useState } from "preact/hooks";
import { USUAL_POINTS } from "../../shared/limits";
import { type View, isSolo } from "../../shared/protocol";
import { pick } from "../../shared/text";
import { aloneSound } from "../alone";
import { type QuizCard, changeGame, loadMe, me, quizzes, startGame, takePlace, wordsOf } from "../api";
import { Window } from "../art";
import { Reading, Verse, Why } from "../bible";
import { played } from "../install";
import { type Live, dropPass, passOf, serverNow, useAwake, useHeld, useLeft, useLive } from "../live";
import { isNext } from "../keys";
import { CopyLink, WhatsApp } from "../online";
import { openProjector } from "../projector";
import { Find } from "../find";
import { address, back, go, useHold } from "../route";
import { tell } from "../steps";
import { useStore } from "../store";
import { music } from "../music";
import { TeamChoice, TeamList, TeamPeople } from "../teams";
import { MusicButton, SoundButton, SoundWaits, muted } from "./music";
import { Ask, Dialog, Icon, LeaderboardEvery, LinkLost, Loading, Medal, Notice, Pace, PlayOrHost, QR, Switch, Tile, TopBar, Words, joinAddress, spaced } from "../ui";
import { counted, lang, num, t, worth } from "../words";
import { fill } from "../words-look";

export const nextWords = (next: NonNullable<View["next"]>, solo?: boolean) =>
  ({ start: t.nextStart, skip: t.filmSkip, options: t.nextOptions, close: t.nextClose, board: t.nextBoard, slide: t.nextSlide, podium: solo ? t.showResult : t.nextPodium })[next];

/** The big screens may be on another computer: they are told of the music chosen here. */
function useTune(say: Live["say"], live: boolean) {
  const { choice, loud, effects } = useStore(music), off = useStore(muted);
  useEffect(() => {
    if (!live) return;
    const settled = setTimeout(() => say({ t: "music", choice, loud, effects, off }), 250); // not each step of the slider
    return () => clearTimeout(settled);
  }, [live, choice, loud, effects, off]);
}

/** The controls of whoever just hosts the game: lets people in and moves it on. */
export function Host({ code }: { code: string }) {
  const game = useLive(code, "host");
  const { view, link } = game;
  const [ending, setEnding] = useState(false);
  const [failed, setFailed] = useState("");
  const [picking, setPicking] = useState(false);
  useAwake();
  useEffect(() => void (view?.phase === "podium" && played()), [view?.phase]);
  const begun = Boolean(view) && view!.phase !== "lobby";
  useEffect(() => void (begun && scrollTo(0, 0)), [begun]); // the last choice before the start is far down: the first question is at the top
  useTune(game.say, link === "live");
  const hears = Boolean(view?.sounds && view.way !== "friends"); // unless a big screen makes the sound of the game
  const [sounds] = useState(() => aloneSound(serverNow));
  const held = useHeld(view ?? { phase: "lobby", since: 0 }); // heard beside a big screen, it tells the answer no sooner
  useEffect(() => sounds.show(hears && (link === "live" || link === "lost") ? view : null, held), [view, link, hears, held]);
  useEffect(() => () => sounds.show(null), []);
  // Whoever plays too has their place among the players, not here.
  useEffect(() => void (view?.way === "friends" && takePlace(code, true)), [view?.way]);
  const quizId = passOf(code, "host")?.quizId;
  const isOn = Boolean(view) && link !== "gone" && !game.refused && view!.phase !== "podium" && (view!.phase !== "lobby" || view!.players > 0);
  const [leaving, setLeaving] = useState(false);
  const leave = () => setLeaving(true);
  useHold(isOn && !leaving, leave);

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

  if (game.refused === "host") return <Notice title={t.notHost}><p>{t.notHostHint}</p><a class="btn big" href="/">{t.home}</a></Notice>;
  if (link === "gone") return <Notice title={t.goneTitle}><a class="btn big" href="/">{t.home}</a></Notice>;
  if (!view || view.way === "friends") return <><TopBar /><Loading /></>;

  const next = () => game.say({ t: "next", phase: view.phase, index: view.index });
  return (
    <div class="host">
      <TopBar onBack={isOn ? leave : undefined} corner={hears && <SoundButton alone />}><strong class="host-title"><Words of={view.title} /></strong></TopBar>
      <LinkLost link={link} />
      {link === "live" && <SoundWaits />}
      <main class="host-main">
        <section class="host-now">
          {view.phase === "lobby" ? <Steps view={view} code={code} onEvery={(every) => game.say({ t: "leaderboard", every: every ?? null })} say={game.say} />
            : view.phase === "podium" ? (
              <div class="card host-card">
                <p class="tag">{isSolo(view) ? t.wellPlayed : t.podiumNow}</p>
                {view.teams ? <TeamList view={view} /> : <ol class="host-top">{view.top!.filter((p) => p.score > 0).map((p) => <li key={p.id}>{!isSolo(view) && <Medal place={p.rank} />}<strong>{p.name}</strong><span>{num(p.score)}</span></li>)}</ol>}
                {view.level && !view.teams ? <p class="fine">{fill(t.levelMore, { n: num(view.level), place: view.top!.at(-1)!.rank })}</p> : null}
                <div class="row">
                  <button type="button" class="btn" onClick={() => game.say({ t: "again" })}><Icon name="play" />{t.playAgain}</button>
                  <button type="button" class="btn quiet" onClick={() => setPicking(true)}>{t.pickAnother}</button>
                </div>
              </div>
            )
            : <Now view={view} />}
          {view.next && (
            <div class="host-next">
              <button type="button" class={`btn huge ${view.next === "close" && !view.untimed ? "quiet" : ""}`} disabled={link !== "live" || (view.next === "start" && !view.players)} onClick={next}>
                {view.next === "start" && <Icon name="play" />}{view.phase === "watch" ? t.filmSkip : nextWords(view.next, isSolo(view))}{view.movesAt && view.phase !== "watch" ? <Countdown until={view.movesAt} /> : view.next !== "start" && (view.untimed || view.next !== "close") && <Icon name="next" />}
              </button>
              {view.phase !== "lobby" && view.phase !== "open" && !view.untimed && ( // an open question goes by its own clock, paused or not
                <button type="button" class="btn quiet hold" disabled={link !== "live"} onClick={() => game.say({ t: "auto", on: !view.auto })}><Icon name={view.auto ? "pause" : "play"} />{view.auto ? t.pause : view.phase === "watch" ? t.readOn : t.goOn}</button>
              )}
            </div>
          )}
        </section>
        <aside class="host-side">
          {view.phase !== "lobby" && <><ScreenButton view={view} code={code} /><MusicButton /></>}
          {view.phase === "lobby" && <div class="card play-or-host"><h2>{t.playAsk}</h2><PlayOrHost plays={false} disabled={link !== "live"} onChange={() => game.say({ t: "lead", plays: true })} /></div>}
          <div class={`card room-host ${view.phase === "lobby" ? "early" : ""}`}><h2>{t.roomAsk}</h2><RoomChoice view={view} say={game.say} /></div>
          <div class="card people">
            <h2>{counted(view.players, "player")}</h2>
            {!view.players && <p>{t.noPlayers}</p>}
            {view.teams ? <TeamPeople view={view} say={game.say} kicks /> : <ul>
              {view.names!.map((p) => (
                <li key={p.id} class={p.here ? "" : "away"}>
                  <span>{p.name}{!p.here && <small> · {p.gone ? t.away : t.paused}</small>}</span>
                  {view.phase !== "lobby" && <b>{num(p.score)}</b>}
                  <button type="button" class="round tiny" aria-label={`${t.remove}: ${p.name}`} title={t.remove} onClick={() => game.say({ t: "kick", id: p.id })}><Icon name="close" /></button>
                </li>
              ))}
            </ul>}
          </div>
          {view.phase === "podium" || view.phase === "lobby"
            ? <button type="button" class="btn quiet" disabled={link !== "live"} onClick={() => (game.say({ t: "end" }), dropPass(code, "host"), go("/"))}>{t.leave}</button>
            : <button type="button" class="btn quiet" disabled={link !== "live"} onClick={() => setEnding(true)}>{t.end}</button>}
          {failed && <p class="error" role="alert">{failed}</p>}
          {view.phase === "podium" && quizId && <button type="button" class="btn quiet" onClick={() => startGame(quizId, { hosts: true, apart: view.apart }).catch((e) => setFailed(wordsOf(e)))}>{t.newRoom}</button>}
        </aside>
      </main>
      {leaving && <Ask question={t.leaveAsk} yes={t.leaveYes} no={t.leaveNo} onYes={back} onClose={() => setLeaving(false)}><p>{view.untimed ? t.leaveHostFree : view.auto ? t.leaveHostAuto : t.leaveHostHeld}</p></Ask>}
      {ending && <Ask question={t.endAsk} yes={t.end} onYes={() => game.say({ t: "end" })} onClose={() => setEnding(false)} />}
      <Reading view={view} />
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
  return <b class="countdown" aria-hidden="true">{Math.ceil(useLeft(until, 200) / 1000)}</b>;
}

function Steps({ view, code, onEvery, say }: { view: View; code: string; onEvery: (every?: number) => void; say: Live["say"] }) {
  const shared = () => tell({ step: "quiz shared" });
  return (
    <ol class="steps">
      <li class={`card ${view.players ? "done" : ""}`}>
        <h2>{t.peopleJoin}</h2>
        <p>{t.peopleJoinHint}</p>
        <div class="join-by">
          <QR text={joinAddress(code)} label={joinAddress(code)} />
          <div>
            <p class="address"><b>{location.host}</b><span>{t.code}</span><b class="code">{spaced(code)}</b></p>
            <div class="invites"><CopyLink text={joinAddress(code)} onSend={shared} /><WhatsApp url={joinAddress(code)} onSend={shared} /></div>
          </div>
        </div>
      </li>
      <li class={`card ${view.screens ? "done" : ""}`}>
        <h2>{view.screens ? t.screenOpen : t.wallIfYouLike}</h2>
        <ScreenButton view={view} code={code} />
        <MusicButton />
      </li>
      <li class="card">
        <h2>{t.inTeams}</h2>
        <TeamChoice view={view} say={say} />
      </li>
      <li class="card">
        <h2>{t.startWhenReady}</h2>
        <p>{counted(view.players, "player")} · {counted(view.questions, "question")}</p>
        <Pace view={view} say={say} hosts />
        <LeaderboardEvery every={view.leaderboardEvery} questions={view.questions} onChange={onEvery} />
      </li>
    </ol>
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
  const [open, setOpen] = useState(false);
  return (
    <section class="room-card">
      <h2>{t.roomAsk}</h2>
      <RoomChoice view={view} say={say} />
      {view.apart && !open && !view.screens ? <button type="button" class="link" onClick={() => setOpen(true)}>{t.wallIfYouLike}</button>
        : <div class="wall-window"><ScreenButton view={view} code={view.code} /><MusicButton /></div>}
    </section>
  );
}

/** For whoever opened the game and plays in it: all its controls, from the lobby to the end, with a big screen or without. */
export function HostButton({ view, say }: { view: View; say: Live["say"] }) {
  const [open, setOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const { me, phase } = view, on = phase !== "lobby" && phase !== "podium";
  useTune(say, true);
  return (
    <>
      <button type="button" class="round controls" aria-haspopup="dialog" aria-label={t.controls} title={t.controls} onClick={() => setOpen(true)}><Icon name="gear" /></button>
      {open && (
        <Dialog onClose={() => setOpen(false)} label={t.controls}>
          <div class="host-window">
            <h2>{t.controls}</h2>
            {on && (
              <div class="row">
                {phase !== "open" && !view.untimed && <button type="button" class="btn small" onClick={() => say({ t: "auto", on: view.held === true })}><Icon name={view.held ? "play" : "pause"} />{view.held ? t.readOn : t.pause}</button>}
                <button type="button" class="btn small quiet" onClick={() => setEnding(true)}>{t.end}</button>
              </div>
            )}
            <RoomCard view={view} say={say} />
            <section class="people">
              <h2>{counted(view.players, "player")}</h2>
              <ul>
                {view.names!.map((p) => (
                  <li key={p.id} class={p.here ? "" : "away"}>
                    <span>{p.name}{!p.here && <small> · {p.gone ? t.away : t.paused}</small>}</span>
                    {phase !== "lobby" && <b>{num(p.score)}</b>}
                    {p.id === me!.id ? <small>{t.you}</small> : <button type="button" class="round tiny" aria-label={`${t.remove}: ${p.name}`} title={t.remove} onClick={() => say({ t: "kick", id: p.id })}><Icon name="close" /></button>}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </Dialog>
      )}
      {ending && <Ask question={t.endAsk} yes={t.end} onYes={() => (setOpen(false), say({ t: "end" }))} onClose={() => setEnding(false)} />}
    </>
  );
}

const inHand = matchMedia("(pointer: coarse)").matches; // a phone or a tablet: the picture for the hall belongs on another screen

/** The big screen, anywhere by its address or here in a window of its own: the address shows the game and cannot lead it. */
function ScreenButton({ view, code }: { view: View; code: string }) {
  const [blocked, setBlocked] = useState(false);
  const here = (
    <button type="button" class={`btn ${view.screens || inHand ? "quiet small" : ""}`} onClick={async () => setBlocked(!(await openProjector(code)))}>
      <Icon name="screen" />{inHand ? t.openHere : view.screens ? t.openAnother : t.openScreen}
    </button>
  );
  return (
    <>
      <p>{t.wallHint}</p>
      <p class="address"><b>{location.host}{address(`/screen/${code}`)}</b></p>
      <div class="row">
        <CopyLink text={location.origin + address(`/screen/${code}`)} label={t.copyScreen} said={t.copiedScreen} />
        {inHand && here}
      </div>
      {!inHand && <><p>{t.openScreenHint}</p>{here}</>}
      {blocked && <p class="error" role="alert">{t.popupBlocked}</p>}
    </>
  );
}

/** What everyone sees now. The right answer comes to the host when it comes to everyone: with a big screen, after the same breath. */
function Now({ view }: { view: View }) {
  const { phase } = view;
  const slide = useHeld(view) && view.slide ? { ...view.slide, correct: undefined, counts: undefined, reference: undefined, explanation: undefined } : view.slide;
  const left = useLeft(phase === "open" ? view.closesAt : 0, 200);
  if (!slide) return null;
  const aloud = slide.aloud && phase === "ready";
  return (
    <div class="card host-card">
      <div class="host-line">
        <span class="tag">{fill(t.placeOf, { n: view.index + 1, all: view.total })}</span>
        {phase === "open" && !view.untimed && <span class="tag">{Math.ceil(left / 1000)} s</span>}
        {(phase === "open" || phase === "reveal") && <span class="tag">{fill(t.answeredOf, { n: num(view.answered), all: num(view.players) })}</span>}
        {phase === "board" && <span class="tag">{t.boardNow}</span>}
        {slide.points !== undefined && slide.points !== USUAL_POINTS && <span class="tag">{worth(slide.points)}</span>}
        {slide.many && !slide.correct?.length && <span class="tag">{t.pickAll}</span>}
      </div>
      {aloud && <div class="aloud"><Icon name="ear" /><div><strong>{t.readThis}</strong><p>{t.readThisHint}</p></div></div>}
      {phase === "watch" && <p class="tag">{view.stopped ? t.filmStopped : t.filmPlays}</p>}
      {slide.media && (slide.media.kind === "picture" ? <Look of={slide.media} /> : <img class="look-film" src={slide.media.poster} alt="" />)}
      <h1><Words of={slide.text!} /></h1>
      {slide.body && <p class="body"><Words of={slide.body} /></p>}
      {slide.options && (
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
