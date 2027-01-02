import { useEffect, useRef, useState } from "preact/hooks";
import { nameOf } from "../../shared/names";
import { isNamed } from "../../shared/random";
import type { View } from "../../shared/protocol";
import type { Text } from "../../shared/text";
import { aloneSound } from "../alone";
import { call, takePlace } from "../api";
import { Reading, reading } from "../bible";
import { Logo } from "../art";
import { Watch, useSoon } from "../film";
import { feelAnswer, feelMoved, feelView } from "../feel";
import { type Live, passOf, serverNow, useAwake, isFrozen, useHeld, useLive } from "../live";
import { FightBar, MapScene, fightSays } from "../battle";
import { rememberView } from "../memory";
import { GoOn, Mine, Pause, Turn, useTold } from "../phone";
import { keepName, useName } from "../mine";
import { useOpinion } from "../opinion";
import { useReports } from "../report";
import { Score } from "../score";
import { address, goHome, useHold } from "../route";
import { useStore } from "../store";
import { TeamList, TeamStanding, TeamTag } from "../teams";
import { GameOver, WayBack, Ask, Back, Icon, LanguageButton, LinkLost, Loading, NameField, Notice, Words, signs, sizeOf } from "../ui";
import { Walls } from "../walls";
import { WarmUp, useWarmUp } from "../warm-up";
import { t } from "../words";
import { fill } from "../words-look";
import { HostButton } from "./host";
import { SoundButton, SoundWaits } from "./music";
import { Board, End, Entry, Lobby, LobbySettings, NextLobby } from "./together";

/** The phone: what one player sees. */
export function Play({ code }: { code: string }) {
  const game = useLive(code, "player");
  const { view, link } = game;
  const [missing, setMissing] = useState(false);
  const warm = useWarmUp(game);
  useAwake();
  useSoon(view);
  useEffect(() => {
    // The socket says it too, but only this can tell a wrong code from a game that has ended.
    // Somebody else's game alone is no game for whoever comes by its link.
    call<{ at?: string; alone?: boolean }>("GET", `/api/games/${code}`).then(({ at, alone }) => (at ? location.replace(at + address(`/${code}`)) : alone && !passOf(code, "host") && setMissing(true)), (e) => e.fault === "missing" && setMissing(true));
  }, [code]);

  useEffect(() => void (view && (feelView(code, view), rememberView(view))), [view]);
  const [sounds] = useState(() => aloneSound(serverNow, isFrozen));
  useEffect(() => () => sounds.show(null), []);

  // Opened from an invitation to a team: straight into it, once there is a player to let in. The address then says no more of it, so that a reload is no second try.
  const [invitation, setInvitation] = useState(() => new URLSearchParams(location.search).get("team"));
  const here = Boolean(view?.me) && link === "live";
  useEffect(() => {
    if (!invitation || !here) return;
    if (view!.phase === "lobby" && view!.teamLimit !== undefined) game.say({ t: "enter", key: invitation });
    setInvitation(null);
    history.replaceState(history.state, "", location.pathname);
  }, [invitation, here]);

  // Whoever goes out of a game comes to the first page, also by the browser's own way back. Waiting for others needs no question: going away is leaving (see useLive).
  const joined = Boolean(view?.me) && link !== "gone" && link !== "removed" && link !== "elsewhere", inside = joined && view!.phase !== "podium" && view!.phase !== "lobby";
  const [leaving, setLeaving] = useState(false);
  const leave = () => setLeaving(true);
  const out = useRef(goHome);
  out.current = inside ? leave : goHome;
  useHold(joined && !leaving, () => out.current());

  // Whoever opened the game may just host it: once the room knows, they go to its controls, also where they chose it on another device of theirs.
  const hosting = useRef(false);
  const host = () => (view?.way === "hall" ? takePlace(code, false) : ((hosting.current = true), game.say({ t: "lead", plays: false })));
  useEffect(() => void ((hosting.current || passOf(code, "host")?.plays) && view?.way === "hall" && takePlace(code, false)), [view]);

  // An online game's room closes soon after its end, while people may still be looking at it.
  const over = view?.way === "online" && view.phase === "podium";
  const opinion = useOpinion(view);
  const held = useHeld(view ?? { phase: "lobby", since: 0 });
  useEffect(() => sounds.show(link === "live" || link === "lost" ? view : null, held), [view, link, held]);
  // While the big screen holds its breath, the right answer is told nowhere: not in the window for reporting it either.
  const reports = useReports(code, view && held ? { ...view, slide: { ...view.slide!, correct: undefined, reference: undefined, explanation: undefined } } : view, link === "gone");
  // Alone nobody else waits, so the game stands still for whoever writes a report, also while a question's clock runs, and goes on with the time that was left.
  useEffect(() => game.stand(reports.holds), [reports.holds]);
  // It also waits for whoever reads a verse in its chapter, or is asked whether to leave, with the answer in front of them.
  const reads = useStore(reading) !== null;
  const busy = view?.way === "alone" && (view.phase === "reveal" || view.phase === "info") && (leaving || reads), holds = useRef(false), wasReading = useRef(false);
  useEffect(() => {
    if (busy ? view.held : !holds.current) return; // paused already, and not by a window
    holds.current = busy;
    // The window was no time to read the explanation; and whoever closes a verse finds the answer as they left it, and not the next question.
    game.say({ t: "auto", on: !busy, anew: wasReading.current || Boolean(view?.slide?.explanation) });
    wasReading.current = reads;
  }, [busy]);
  const never = missing && !view && !reports.some;
  if (link === "gone" && !over) return <>{never ? <Notice title={t.errMissing}><p>{t.noGame}</p><a class="btn big" href="/">{t.home}</a></Notice> : <GameOver corner={reports.some && reports.buttonAfter} />}{reports.window}</>;
  if (link === "removed") return <Notice title={t.removedTitle}><p>{t.removedBody}</p><button type="button" class="btn big" onClick={game.retry}>{t.joinTitle}</button></Notice>;
  if (link === "elsewhere") return <Notice title={t.elsewhereTitle}><p>{t.elsewhereBody}</p><button type="button" class="btn big" onClick={game.retry}>{t.playHere}</button></Notice>;
  if (!view) return <main class="play"><header class="play-top"><Back /><span class="play-corner"><LanguageButton /></span></header><Loading /></main>;

  const { me, slide } = view;
  const alone = view.way === "alone";
  const closed = view.phase === "reveal" || view.phase === "board";
  const asked = me && slide?.type === "question" && view.phase !== "watch" && (!closed || me.result || me.watches) ? me : null;
  const ended = me && view.phase === "podium";
  const skips = me?.leads && view.phase === "watch" && (alone || !view.spread || (!view.movesAt && !view.stopped)); // its button needs the room of their place
  // Whoever leads and takes each step has the next one where the pause is in a game that moves by itself. Alone there is nothing to pause then.
  const onMap = me && view.phase === "map" && view.battle?.land ? me : null;
  const fights = asked && view.battle?.fight ? view.battle.fight : null, looksOn = fights && !fights.sides.includes(me!.team!);
  const steps = !view.held && !view.movesAt, hold = !me?.leads ? undefined : alone ? !(steps && closed) && <Pause view={view} say={game.say} /> : view.next ? <GoOn view={view} say={game.say} label={t.goNext} /> : <Pause view={view} say={game.say} words />;
  const waiting = !inside || view.phase === "lobby";
  return (
    <div class={`play ${view.phase === "podium" ? "night" : ""} ${view.battle ? "on-map" : ""}`}>
      <Walls view={view} once />
      {view.teams && me && <Moved view={view} me={me} />}
      <header class={waiting ? "play-top" : "play-top on"}>
        <Back onBack={joined ? (inside ? leave : () => opinion.first(goHome)) : undefined} />
        {me?.watches && !ended ? <span class="pill watches"><Icon name="eye" />{t.youWatch}</span> : me && (slide || onMap) && !ended ? <Score view={view} me={me} game={!alone && view.players > 1 && !view.battle ? game : undefined} /> : slide ? <span class="pill">{fill(t.placeOf, { n: view.index + 1, all: view.total })}</span> : !me && <Logo />}
        <span class="play-corner">{me && !alone && passOf(code, "host") && view.names && <HostButton view={view} say={game.say} live={link === "live"} />}{ended ? reports.buttonAfter : asked && reports.button}{me && view.sounds && <SoundButton alone />}<LanguageButton />{me && view.way === "online" && view.phase === "lobby" && <LobbySettings view={view} me={me} say={game.say} refused={game.refused} />}</span>
      </header>
      {!over && <LinkLost link={link} />}
      {me && link === "live" && <SoundWaits />}
      {leaving && <Ask question={t.leaveAsk} yes={t.leaveYes} no={t.leaveNo} onYes={() => (game.say({ t: "gone" }), goHome())} onClose={() => setLeaving(false)}><p>{alone ? t.leaveAlone : view?.way === "online" ? t.leaveOnline : t.leaveApart} <WayBack code={code} path={`/${code}`} /></p></Ask>}
      {fights && <Fighting view={view} me={me!} />}
      {!me && view.way === "online" ? (view.phase !== "lobby" || (game.refused && game.refused !== "taken") ? <NextLobby quizId={view.quizId!} battle={view.battle?.country} /> : <Entry view={view} game={game} />)
        : !me ? <NameForm title={isNamed(view.quizId) ? view.title : undefined} game={game} late={view.phase === "podium" ? t.justEnded : view.phase !== "lobby" ? t.hasBegun : undefined} invited={Boolean(invitation) && view.teamLimit !== undefined && view.phase === "lobby"} onHost={view.phase === "lobby" && passOf(code, "host") ? host : undefined} />
        : warm.on ? <WarmUp view={view} warm={warm} />
        : view.phase === "lobby" ? <Lobby view={view} me={me} say={game.say} refused={game.refused} onHost={host} onWarmUp={warm.open} />
        : ended ? <End view={view} me={me} say={game.say} live={link === "live"} opinion={opinion} />
        : onMap ? <MapScene view={view} me={onMap} say={game.say} live={link === "live"} />
        : slide && view.phase === "watch" ? <Watch view={view} say={game.say} />
        : fights ? <Turn key={view.index} view={view} me={me} live={link === "live"} onAnswer={(choice) => (game.say({ t: "answer", index: view.index, choice }), feelAnswer(code, view.index))} watches={looksOn ? closed ? fightSays(view, me) : "" : undefined} standing={closed && !looksOn ? <Outcome says={fightSays(view, me)} /> : <></>} team={me.team !== undefined && <TeamTag view={view} n={me.team} />} />
        : asked ? <Turn key={view.index} view={view} me={me} live={link === "live"} onAnswer={(choice) => (game.say({ t: "answer", index: view.index, choice }), feelAnswer(code, view.index))} {...(!alone && { ...scores(view, me), others: view.players > 1 ? game : undefined })} goOn={alone && <GoOn view={view} say={game.say} />} pause={hold} team={me.team !== undefined && <TeamTag view={view} n={me.team} />} />
        : slide?.type === "info" ? <Info slide={slide} />
        : (
          <main class="play-mid">
            <p>{t.youAreIn}</p>
            <h1 class="who-am-i pop">{me.name}</h1>
            {me.team !== undefined && !view.battle?.alone && <TeamTag view={view} n={me.team} />}
            {view.teams && <TeamStanding view={view} me={me} />}
          </main>
        )}
      {onMap && <Mine view={view} me={onMap}>{onMap.team !== undefined && <TeamTag view={view} n={onMap.team} />}</Mine>}
      {me && slide && !asked && <Mine view={view} me={me} action={skips ? <SkipFilm view={view} say={game.say} /> : me.leads && view.phase === "watch" ? false : me.leads && slide.type === "info" ? <>{!(alone && steps) && hold}{alone && <GoOn view={view} say={game.say} />}</> : undefined}>{me.team !== undefined && <TeamTag view={view} n={me.team} />}</Mine>}
      {reports.window}
      {opinion.window}
      <Reading view={view} say={!alone && view.way !== "online" && (me?.leads || passOf(code, "host")) ? game.say : undefined} live={link === "live"} busy={reports.open || leaving} />
    </div>
  );
}

const MOVED_MS = 6000;
/** The host put this player in another team: said over the top edge, where no question or answer is, and gone by itself. Whoever looks elsewhere sees it once they are back. */
function Moved({ view, me }: { view: View; me: NonNullable<View["me"]> }) {
  const [told, setTold] = useState(false);
  useEffect(() => {
    if (!me.moved) return setTold(false);
    let end: ReturnType<typeof setTimeout>;
    const tell = () => {
      if (document.visibilityState === "hidden" || !feelMoved(view.code, me.moved!)) return;
      setTold(true);
      end = setTimeout(() => setTold(false), MOVED_MS);
    };
    tell();
    document.addEventListener("visibilitychange", tell);
    return () => (clearTimeout(end), document.removeEventListener("visibilitychange", tell));
  }, [me.moved]);
  return <div class="moved-place" role="status">{told && me.team !== undefined && <p key={me.moved} class="moved-note">{t.movedYou} <TeamTag view={view} n={me.team} /></p>}</div>;
}

/** For everyone at once: alone, or in one room, where whoever leads sees that it is enough. In different places each one has a way past it of their own. */
const SkipFilm = ({ view, say }: { view: View; say: Live["say"] }) => <button type="button" class="btn go skip" aria-label={t.filmSkip} onClick={() => say({ t: "next", phase: view.phase, index: view.index })}><span class="long">{t.filmSkip}</span><span class="brief">{t.filmSkipBrief}</span><Icon name="next" /></button>;

/** Over a question of a battle, who answers it; and with the answer, how they did. */
const Fighting = ({ view, me }: { view: View; me: NonNullable<View["me"]> }) => <FightBar view={view} me={me} told={useTold(view)} />;
/** And what that does to the map, which comes next. */
const Outcome = ({ says }: { says: string }) => (says ? <p class="standing outcome pop"><b>{signs(says)}</b></p> : <></>);

/** What stands beside the answer: the own place, or the team's; and the leaderboard, when it is time for it. */
function scores(view: View, me: NonNullable<View["me"]>) {
  if (view.teams?.some((team) => team.members)) return { standing: <></>, after: <TeamList view={view} me={me} /> };
  return { standing: view.teams && <TeamStanding view={view} me={me} />, after: view.top && <Board view={view} me={me} always={view.phase === "board"} /> };
}

/** Before the game, or to watch one that has begun: everyone types the name that the others will see. */
function NameForm({ title, game, late, invited, onHost }: { /** None where the questions are drawn at random. */ title?: Text; game: Live; /** The game has begun: what that means for who comes now. */ late?: string; invited: boolean; onHost?: () => void }) {
  const live = game.link === "live";
  const [typed, setTyped] = useName();
  const [tried, setTried] = useState("");
  const name = nameOf(typed);
  const join = () => name && (keepName(name), setTried(name), game.say({ t: "join", name }));
  return (
    <main class="play-mid">
      <form class="card join pop" onSubmit={(e) => (e.preventDefault(), join())}>
        {title && <p class="tag"><Words of={title} /></p>}
        {late && <p class="invited"><Icon name="eye" />{late}</p>}
        {invited && <p class="invited">{t.invited}</p>}
        <h1><label for="name">{t.yourName}</label></h1>
        <NameField name={typed} onName={setTyped} wrong={game.refused === "taken" && name === tried ? t.nameTaken : game.refused === "full" ? t.refusedFull : ""} />
        <button type="submit" class="btn big" disabled={!live || !name}>{t.letsGo}</button>
        {onHost && <button type="button" class="link" disabled={!live} onClick={onHost}>{t.justHost}</button>}
        <a class="link fine" href="/privacy" target="_blank">{t.privacy}</a>
      </form>
    </main>
  );
}

const Info = ({ slide }: { slide: NonNullable<View["slide"]> }) => (
  <main class="play-mid"><div class={`card info-card pop ${sizeOf(slide.body ?? { ro: "", en: "" }, [120, 300])}`}><h1><Words of={slide.text!} /></h1>{slide.body && <p><Words of={slide.body} /></p>}</div></main>
);
