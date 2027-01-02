import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { USUAL_POINTS } from "../../shared/limits";
import { type Ranked, type Tune, type View, isSolo } from "../../shared/protocol";
import { Logo } from "../art";
import { cues } from "../cues";
import { Film, Look, useSoon } from "../film";
import { type Shell, sky } from "../fireworks";
import { Graph } from "../graph";
import { type Live, passOf, serverNow, useAwake, useHeld, useLeft, useLive } from "../live";
import { LandMap, MapEnd, Sides, mapSays, mapWon, useShapes } from "../battle";
import { DRUMS_MS, MAP_END_MS, PLACES_MS, TEAMS_AFTER_MS, isShown, suspenseUntil } from "../pace";
import { back } from "../route";
import { follow, refused, wallMusic } from "../music";
import { CopyLink } from "../online";
import { sound } from "../sound";
import { WallVerse } from "../wall-verse";
import { Walls } from "../walls";
import { SoundButton } from "./music";
import { useStore } from "../store";
import { RightOne } from "../typed";
import { AwayNow, Back, Icon, IsAway, LanguageButton, LinkLost, Loading, Medal, Notice, QR, Said, Tile, TimeBar, Words, joinAddress, sizeOf, spaced, useCount, useMoment, useWait } from "../ui";
import { pick } from "../../shared/text";
import { counted, lang, num, t, worth } from "../words";
import { fill } from "../words-look";
import { TeamTag, inGame, isLong, namesOf, placeOf, teamLook, teamName, widths } from "../teams";
import type { Team } from "../../shared/teams";
import { isNext } from "../keys";
import { WallSuggestions } from "../suggested";
import { nextWords } from "./host";
import { browser } from "../tune";

const full = {
  get value() { return document.fullscreenElement !== null; },
  watch(tell: () => void) {
    document.addEventListener("fullscreenchange", tell);
    return () => document.removeEventListener("fullscreenchange", tell);
  },
};
const toggleFull = () => (full.value ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
/** Its own window closes; a screen opened in a tab, from the link, goes to the site instead. */
const leaveScreen = () => (window.close(), void setTimeout(back, 150));
const awake = { get value() { return sound.awake; }, watch: sound.watch };

/** The projector: what the whole room sees. */
export function BigScreen({ code }: { code: string }) {
  const game = useLive(code, "screen");
  const { view, link } = game;
  const isFull = useStore(full);
  const held = useHeld(view ?? { phase: "lobby", since: 0 });
  const heard = useStore(awake), noSong = useStore(refused);
  const [inWindow, setInWindow] = useState(false);
  const idle = useIdle();
  useAwake();
  useSoon(view);

  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "f" && !e.ctrlKey && !e.metaKey) return void toggleFull();
      if (!isNext(e) || !view?.next || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      game.say({ t: "next", phase: view.phase, index: view.index });
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, [view]);

  useMoment(view, (now, before) => {
    if ((now.phase === "ready" && before.phase !== "watch") || now.phase === "info" || (now.phase === "lobby" && before.phase === "podium")) cues.question();
    if (now.phase === "open") cues.answers(Math.max(0, now.opensAt - serverNow()) / 1000);
    if (now.phase === "reveal") cues.answer();
    if (now.phase === "board" || now.phase === "map") cues.board();
  });
  const taken = view?.phase === "map" ? view.battle!.took?.length ?? 0 : 0;
  useEffect(() => void (taken && cues.taken()), [taken]);
  useEffect(() => {
    if (!heard) return;
    cues.prepare();
    if (view?.phase === "open") cues.think((view.closesAt - serverNow()) / 1000);
  }, [heard, view?.phase, view?.index]);
  useEffect(() => cues.quiet, []);
  const band = useRef<ReturnType<typeof wallMusic> | null>(null);
  const on = Boolean(view) && (link === "live" || link === "lost");
  useEffect(() => {
    if (!on) return;
    band.current = wallMusic();
    return () => (band.current?.stop(), (band.current = null));
  }, [on]);
  useEffect(() => {
    const wait = view ? suspenseUntil(view) - serverNow() : 0, waits = view?.phase === "lobby" || view?.phase === "podium"; // at the end the waiting tune comes once the winner is known
    band.current?.play(waits && wait <= 0 ? "lobby" : "rest");
    if (!waits || wait <= 0) return;
    const timer = setTimeout(() => band.current?.play("lobby"), wait);
    return () => clearTimeout(timer);
  }, [on, view?.phase]);
  // What the host chooses at another computer comes with the game. What was chosen in this very browser is here already, and sooner.
  useEffect(() => {
    if (!view?.music) return;
    const last = JSON.parse(sessionStorage.getItem("bq:said") ?? "{}") as { code?: string; music?: Tune }; // also from before a reload
    sessionStorage.setItem("bq:said", JSON.stringify({ code, music: view.music }));
    if (view.music.by ? view.music.by === browser() : passOf(code, "host")) return;
    follow(view.music, last.code === code ? last.music : undefined);
  }, [view]);
  const people = view?.players ?? 0;
  const were = useRef(people);
  useEffect(() => {
    if (view?.phase === "lobby" && people > were.current) cues.join();
    were.current = people;
  }, [people]);

  if (link === "gone") return <Notice title={view ? t.thanks : t.goneTitle}><Logo /><p>{t.screenGone}</p><a class="btn quiet" href="/">{t.home}</a></Notice>;
  if (!view) return <>{link === "lost" && <header class="top"><Back /></header>}<LinkLost link={link} /><Loading /></>;
  const next = () => game.say({ t: "next", phase: view.phase, index: view.index });
  return (
    <div class={`wall ${isFull ? "is-full" : ""} ${idle ? "idle" : ""} ${view.phase === "podium" ? "night" : ""}`}>
      <Walls view={view} />
      <LinkLost link={link} />
      <div class="big-in" key={`${view.phase === "ready" || view.phase === "open" || view.phase === "reveal" ? "ask" : view.phase}-${view.index}`}>
        {view.phase === "lobby" ? <Lobby view={view} />
          : view.phase === "map" ? <WallMap view={view} />
          : view.phase === "podium" ? view.battle?.land ? <MapPodium view={view} /> : <Podium view={view} />
          : view.phase === "board" ? view.teams ? <TeamBoard view={view} /> : <Board view={view} />
          : view.phase === "watch" ? <WallFilm view={view} say={game.say} />
          : view.phase === "info" ? <Info view={view} />
          : <Question view={view} />}
      </div>
      {view.verse && !held && <WallVerse key={JSON.stringify(view.verse)} place={view.verse} />}
      <div class="big-controls">
        {view.next && (view.next !== "start" || view.players > 0) && <button type="button" class="btn small" onClick={next}>{nextWords(view.next, isSolo(view))}<Icon name="next" /></button>}
        <SoundButton /><LanguageButton />
        <button type="button" class="round" aria-label={isFull ? t.leaveFull : t.fullScreenKey} title={isFull ? t.leaveFull : t.fullScreenKey} onClick={toggleFull}><Icon name={isFull ? "small" : "full"} /></button>
        <button type="button" class="round" aria-label={t.leaveScreen} title={t.leaveScreen} onClick={leaveScreen}><Icon name="close" /></button>
      </div>
      {(isFull || inWindow) && (!heard || noSong) && <p class="lost" role="status">{t.soundWaits}</p>}
      {!isFull && !inWindow && (
        <div class="big-start">
          <button type="button" class="btn huge" onClick={() => (setInWindow(true), toggleFull())} autoFocus><Icon name="full" />{t.fullScreen}</button>
          <p>{t.fullScreenHint}</p>
          <button type="button" class="link" onClick={() => setInWindow(true)}>{t.withoutFull}</button>
        </div>
      )}
    </div>
  );
}

/** True when the mouse has not moved for a while: its arrow and the buttons go away. */
function useIdle() {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer = setTimeout(() => setIdle(true), 3000);
    const moved = () => {
      clearTimeout(timer);
      setIdle(false);
      timer = setTimeout(() => setIdle(true), 3000);
    };
    for (const e of ["pointermove", "pointerdown", "focusin"]) addEventListener(e, moved);
    return () => {
      clearTimeout(timer);
      for (const e of ["pointermove", "pointerdown", "focusin"]) removeEventListener(e, moved);
    };
  }, []);
  return idle;
}

/** Along the lower edge of every scene: how far the game is, how to come in, and what belongs to the moment. It never grows: `full`, a long reference takes the address's room. */
const Foot = ({ view, full, children }: { view: View; full?: boolean; children?: ComponentChildren }) => (
  <footer class="foot"><b>{fill(t.placeOf, { n: view.index + 1, all: view.total })}</b><span>{!full && <>{location.host} · {spaced(view.code)}</>}</span><AwayNow view={view} most={3} />{children}</footer>
);

/** People's names, as large as they all fit. The newest first, so that everyone finds their name as they join; whoever finds no room any more is counted. */
function NameList({ names, small }: { names: NonNullable<View["names"]>; small?: boolean }) {
  const [unseen, setUnseen] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const ul = list.current!;
    const all = [...ul.children] as HTMLElement[], fits = (li: HTMLElement) => li.offsetTop + li.offsetHeight <= ul.clientHeight && li.scrollWidth <= li.clientWidth;
    const fit = () => {
      for (const size of ["3", "2.6", "2.2", "1.9", "1.7", ...(small ? ["1.4", "1.2", "1.05"] : names.length > 40 ? ["1.5"] : [])]) {
        ul.style.setProperty("--size", size);
        if (all.every(fits)) break;
      }
      const seen = all.filter((li) => li.offsetTop + li.offsetHeight <= ul.clientHeight);
      for (const li of all) li.style.visibility = seen.includes(li) ? "" : "hidden";
      setUnseen(names.length - seen.length);
    };
    fit();
    const size = new ResizeObserver(fit);
    size.observe(ul);
    return () => size.disconnect();
  }, [names]);
  return (
    <>
      <ul ref={list}>{names.toReversed().slice(0, 60).map((p) => <li key={p.id} class={p.here ? "" : "away"}>{p.name}{!p.here && <IsAway />}</li>)}</ul>
      {unseen > 0 && <b class={small ? "team-more" : "more-people"}>+{num(unseen)}</b>}
    </>
  );
}

/** As many names as there is room for, one after the other, and how many more there are. */
function NameText({ names, more: besides = 0 }: { names: string[]; more?: number }) {
  const text = useRef<HTMLParagraphElement>(null);
  const all = names.join(", ");
  useLayoutEffect(() => {
    const p = text.current!;
    const fit = () => {
      for (let n = names.length; n >= 0; n--) {
        const more = names.length - n + besides;
        p.textContent = names.slice(0, n).join(", ") + (more ? ` +${num(more)}` : "");
        if (p.scrollHeight <= p.clientHeight) break;
      }
    };
    fit();
    const size = new ResizeObserver(fit);
    size.observe(p);
    return () => size.disconnect();
  }, [all, besides]);
  return <p ref={text} />;
}

const BOXES = 16;
/** Who is in which team as they gather, and who has none yet. Where players make many teams, the newest that find room, and how many more there are. */
function TeamBoxes({ view }: { view: View }) {
  const names = view.names!, limit = view.teamLimit;
  const alone = names.filter((p) => p.team === undefined);
  const room = BOXES - (alone.length ? 1 : 0), all = view.teams!.toSorted((a, b) => a.n - b.n);
  const shown = all.slice(-room), boxes = shown.length + (alone.length ? 1 : 0);
  // In small boxes the names are only text: more of them can be read so.
  const people = (some: typeof names) => (limit === undefined || boxes <= 6 ? <NameList names={some} small /> : <NameText names={some.toReversed().map((p) => p.name)} />);
  const across = limit === undefined ? (boxes === 3 ? 3 : 2) : boxes < 2 ? 1 : boxes <= 4 ? 2 : boxes <= 9 ? 3 : 4;
  return (
    <>
      <div class={`lobby-teams ${across > 2 && limit !== undefined ? "crowded" : ""}`} style={{ "--across": across }}>
        {alone.length > 0 && <section class="team-none"><h2>{t.noTeamYet} <span>{num(alone.length)}</span></h2>{people(alone)}</section>}
        {shown.map(({ n, size }) => (
          <section key={n} class={teamLook(n)}><h2><TeamTag view={view} n={n} /><span>{limit === undefined ? num(size) : `${size}/${limit}`}</span></h2>{people(names.filter((p) => p.team === n))}</section>
        ))}
      </div>
      {all.length > shown.length && <p class="lobby-more">+{counted(all.length - shown.length, "team")}</p>}
    </>
  );
}

const MANY = 14; // names: from here on the QR code gives them some of its room

/** How to come in: the address on one line, the QR code in the middle of the screen, and the game's code at its right. Teams need the room below: then the address stands beside the QR code. */
function Join({ view }: { view: View }) {
  const link = joinAddress(view.code);
  const where = <div class="join-where" style={{ "--letters": location.host.length }}><p>{t.goTo}</p><p class="join-host">{location.host}</p><CopyLink text={link} look="btn small quiet" /></div>;
  return (
    <section class="wall-join" aria-label={t.scan}>
      {!view.teams && where}
      <div class="join-ways">
        {view.teams ? where : <p class="join-scan"><Icon name="phone" />{t.scan}</p>}
        <QR text={link} label={`${t.scan}: ${link}`} />
        <div class="join-with"><p>{t.pressCode}</p><p class="join-code">{spaced(view.code)}</p></div>
      </div>
    </section>
  );
}

function Lobby({ view }: { view: View }) {
  const names = view.names!;
  return (
    <div class={`scene lobby ${view.teams ? "in-teams" : names.length > MANY ? "many" : names.length ? "" : "nobody"}`}>
      <Join view={view} />
      {view.warmUp && names.length > 0 && <p class="pill warm-up warm-now">{t.warmAllNow}</p>}
      {view.teams ? <TeamBoxes view={view} />
        : names.length ? <div class="lobby-people"><NameList names={names} /></div>
        : <div class="lobby-empty"><h1><Words of={view.title} /></h1><p>{t.waiting}</p></div>}
      <footer class="foot"><Logo /><span>{names.length || view.teams ? <Words of={view.title} /> : null}</span><b key={names.length} class="bump">{counted(names.length, "player")}</b></footer>
    </div>
  );
}

function Info({ view }: { view: View }) {
  const slide = view.slide!;
  return (
    <div class="scene info">
      <div class="scene-in">
        <div class={`sheet land ${sizeOf(slide.text!, [30, 60, 110, 170])}`}>
          <h1><Words of={slide.text!} /></h1>
          {slide.body && (slide.body.ro || slide.body.en) && <p class={`info-body ${sizeOf(slide.body, [80, 200, 350])}`}><Words of={slide.body} /></p>}
        </div>
      </div>
      <Foot view={view} />
    </div>
  );
}

/** A video, as large as the screen lets it be. */
function WallFilm({ view, say }: { view: View; say: Live["say"] }) {
  const { text, type } = view.slide!, words = text ? (text.ro || text.en) && <Words of={text} /> : type === "question" && <><Icon name="ear" />{t.listen}</>;
  return (
    <div class="scene film-scene">
      <div class="scene-in">{words && <h1 class={text ? sizeOf(text, [40, 90, 150]) : ""}>{words}</h1>}<Film view={view} say={say} /></div>
      <Foot view={view} />
    </div>
  );
}

/** One scene from the question to its answer: each part has its place from the start, so that nothing jumps when the next one comes. */
function Question({ view }: { view: View }) {
  const slide = view.slide!, { phase } = view;
  useLeft(view.opensAt);
  const wait = useWait(view);
  const open = isShown(view, serverNow());
  const held = useHeld(view), told = phase === "reveal" && !held;
  const all = view.closesAt - view.opensAt;
  const seconds = Math.min(Math.ceil(all / 1000), Math.ceil(useLeft(phase === "open" ? view.closesAt : 0) / 1000));
  const goes = open && phase === "open", hurry = goes && seconds <= 5;
  const long = pick(slide.reference ?? { ro: "", en: "" }, lang.value).length > 36;
  const right = (n: number) => slide.correct!.includes(n);
  const canvas = useRef<HTMLCanvasElement>(null), tiles = useRef<HTMLDivElement>(null);
  const before = useRef(told);
  useEffect(() => {
    if (!told || before.current) return; // opened again later: no sparks
    const over = sky(canvas.current!);
    tiles.current!.querySelectorAll(".right").forEach((tile) => over.burst(tile));
    return over.stop;
  }, [told]);
  return (
    <div class={`scene ask-scene ${slide.media ? "with-picture" : ""}`}>
      <div class="scene-in">
        <div class={`ask-top ${told ? "told" : ""} ${told && slide.explanation ? "explained" : ""}`}>
          <div class={`sheet land ${slide.media && !told ? "pictured" : ""} ${slide.text ? sizeOf(slide.text, [30, 60, 110, 170]) : "size-1"}`}>
            {slide.points !== USUAL_POINTS && !told && <span class={`tag ${slide.points! > USUAL_POINTS ? "more-points" : ""}`}>{worth(slide.points!)}</span>}
            {slide.media && !told && <Look of={slide.media} large />}
            <h1 key={hurry ? seconds : ""} class={hurry ? "beat" : ""}>{slide.text ? <Words of={slide.text} /> : told ? slide.correct!.length > 1 && !slide.typed ? t.rightAnswers : t.rightAnswer : <><Icon name="ear" />{t.listen}</>}</h1>
          </div>
          {told && slide.explanation && <div class={`why-wall land ${sizeOf(slide.explanation, [90, 170, 260, 330])}`}><p><Words of={slide.explanation} /></p></div>}
          {told && <div class="bars"><Graph counts={slide.counts!} typed={slide.typed} correct={slide.correct!} /></div>}
        </div>
        <TimeBar {...(goes ? { way: "goes", since: view.opensAt, until: view.closesAt } : { ...wait, ...(open && { way: "off" }) })}>
          <b key={hurry ? seconds : ""} class={hurry ? "beat" : ""} style={{ "--by": 1.2 + (6 - seconds) * 0.07 }}>{seconds}</b>
        </TimeBar>
        <div ref={tiles} class={`tiles ${told ? "voted" : ""} ${slide.typed ? "writes" : ""} of-${slide.options?.length ?? 0}`}>
          {open && slide.typed ? told ? <RightOne typed={slide.typed} right={slide.options!} large /> : <div class={`tile tells ${goes ? "" : "dim"}`}><Icon name="phone" /><span class="tile-text">{slide.typed === "number" ? t.onPhoneNumber : t.onPhoneText}</span></div> : open && slide.options!.map((o, n) => (
            <Tile key={n} n={n} text={o} state={goes ? undefined : told && right(n) ? "right" : "dim"}>
              {told && right(n) && <><i class="shock" /><span class="tick pop"><Icon name="check" /></span></>}
            </Tile>
          ))}
        </div>
      </div>
      <Foot view={view} full={told && long}>
        {told ? slide.reference && (slide.reference.ro || slide.reference.en) && <b class={`verse pop ${long ? "long" : ""}`}><Words of={slide.reference} /></b>
          : open && <b key={view.answered} class="bump">{fill(t.answeredOf, { n: num(view.answered), all: num(view.players) })}</b>}
      </Foot>
      <canvas ref={canvas} class="sky over" />
    </div>
  );
}

/** From the places they had to the ones they earned: true once the rows move. */
function useClimb(moves: boolean): boolean {
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => (setMoved(true), moves && cues.climb()), 1300);
    return () => clearTimeout(timer);
  }, []);
  return moved;
}

function Board({ view }: { view: View }) {
  const top = view.top!;
  const before = [...top].sort((a, b) => a.before - b.before);
  const moved = useClimb(top.some((p, i) => before[i] !== p));
  return (
    <div class="scene board">
      <div class="scene-in">
        <h1>{t.scores}</h1>
        <ol style={{ "--rows": top.length }}>
          {top.map((p, i) => <Row key={p.id} p={p} row={moved ? i : before.indexOf(p)} moved={moved} solo={isSolo(view)} />)}
        </ol>
      </div>
      <Foot view={view} />
    </div>
  );
}

function Row({ p, row, moved, solo }: { p: Ranked; row: number; moved: boolean; solo?: boolean }) {
  const score = useCount(moved ? p.score : p.score - p.gained, p.score - p.gained, 800);
  const place = solo ? 0 : !moved ? row + 1 : p.score > 0 ? p.rank : 0; // the same points share a place; without any there is none
  return (
    <li style={{ "--row": row }} class={place === 1 ? "first" : ""}>
      <Medal place={place} /><strong>{p.name}</strong>
      {p.gained > 0 && <em>+{num(p.gained)}</em>}<b>{num(score)}</b>
    </li>
  );
}

/** The teams instead of the players, with who is in them. */
function TeamBoard({ view }: { view: View }) {
  const teams = inGame(view);
  const before = teams.toSorted((a, b) => a.before - b.before || a.n - b.n);
  const moved = useClimb(teams.some((team, i) => before[i] !== team));
  return (
    <div class="scene board">
      <div class="scene-in">
      <h1>{t.teamsNow} <small>{t.averages}</small></h1>
      <ol class={`by-team of-${teams.length}`} style={{ "--rows": teams.length }}>
        {teams.map((team, i) => <TeamRow key={team.n} team={team} name={teamName(view, team.n)} place={moved ? placeOf(view, team) : ""} row={moved ? i : before.indexOf(team)} moved={moved} names={teams.length > 3 ? 3 : 6} />)}
      </ol>
      </div>
      <Foot view={view} />
    </div>
  );
}

function TeamRow({ team, name, place, row, moved, names }: { team: Team; name: string; place: number | string; row: number; moved: boolean; names: number }) {
  const score = useCount(moved ? team.score : team.score - team.gained, team.score - team.gained, 800);
  return (
    <li style={{ "--row": row }} class={`team-row ${teamLook(team.n)}`}>
      <Medal place={place} /><div><strong style={widths(name)}>{name}</strong><p>{namesOf(team, names)}</p></div>
      {team.gained > 0 && <em>+{num(team.gained)}</em>}<b>{num(score)}</b>
    </li>
  );
}

/** Once the winner had their moment: every team, with its score and who is in it, the best one large. The lower edge is left free. */
function AllTeams({ view }: { view: View }) {
  const teams = inGame(view), best = teams.filter((team) => team.rank === 1), others = teams.filter((team) => team.rank > 1);
  const across = others.length < 4 ? others.length : others.length === 4 ? 2 : others.length < 10 ? 3 : others.length < 13 ? 4 : 5;
  const own = (some: Team[], narrow: boolean) => (narrow && some.some((team) => isLong(teamName(view, team.n))) ? "own-line" : ""); // a long name has a line of its own in a narrow box
  const box = (team: Team, first: boolean) => (
    <li key={team.n} class={`${teamLook(team.n)} ${first ? "best" : ""}`}>
      <h2>{first ? <Icon name="cup" /> : <Medal place={placeOf(view, team)} />}<strong style={widths(teamName(view, team.n))}><span>{teamName(view, team.n)}</span></strong><b>{num(team.score)}</b></h2>
      <NameText names={(team.members ?? []).map((m) => m.name)} more={team.size - (team.members ?? []).length} />
    </li>
  );
  return (
    <>
      <h1>{t.teamsNow} <small>{t.averages}</small></h1>
      <ol class={own(best, best.length > 1)} style={{ "--across": Math.min(best.length, 3) }}>{best.map((team) => box(team, true))}</ol>
      {others.length > 0 && <ol class={`others ${others.length > 6 ? "many" : ""} ${own(others, across > 2)} ${others.length === 3 && own(others, true) ? "one-row" : ""}`} style={{ "--across": across }}>{others.map((team) => box(team, false))}</ol>}
      {view.moreTeams! > 0 && <p class="lobby-more">+{counted(view.moreTeams!, "team")}</p>}
    </>
  );
}

/** The map of a battle and how many regions each side has: before the first question, and after each. */
function WallMap({ view }: { view: View }) {
  const { country, land, took, pick } = view.battle!, shapes = useShapes(country), { title, hint } = mapSays(view, shapes);
  return (
    <div class="scene wall-map">
      <div class="scene-in">
        <header><h1 key={title} class={title.length > 60 ? "long" : ""}><Said text={title} /></h1><p>{hint}</p></header>
        <LandMap shapes={shapes} owners={land!.owners} castles={land!.castles} fresh={pick ? [] : took?.map((one) => one.region)} label={t.mapOf} />
        <Sides view={view} />
      </div>
      {view.index < 0 ? <footer class="foot"><Logo /><span><Words of={view.title} /></span></footer> : <Foot view={view} />}
    </div>
  );
}

/** Its end: the map as it was, the drums, and then what the last question brought, and who won. */
function MapPodium({ view }: { view: View }) {
  const [told, setTold] = useState(() => serverNow() >= view.since + MAP_END_MS), canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const night = sky(canvas.current!), timers: ReturnType<typeof setTimeout>[] = [], age = serverNow() - view.since;
    const at = (ms: number, what: () => void) => void (ms > age && timers.push(setTimeout(what, ms - age)));
    at(MAP_END_MS - DRUMS_MS, () => cues.roll(DRUMS_MS / 1000));
    at(MAP_END_MS, () => (setTold(true), cues.win(), matchMedia("(prefers-reduced-motion: reduce)").matches && night.still(SHOW.slice(2, 7).map(([, x, y, look]) => [x, y, look]))));
    SHOW.forEach(([ms, x, y, look], i) => at(MAP_END_MS + ms, () => night.shell(x, y, { ...look, onBoom: () => cues.boom(i) })));
    return () => (timers.forEach(clearTimeout), night.stop());
  }, []);
  return (
    <div class={`scene wall-map ended ${told ? "" : "drums"}`}>
      <canvas ref={canvas} class="sky" />
      <div class="scene-in"><header><h1 key={`${told}`} class="pop">{told ? <Said text={mapWon(view).title} /> : t.whoWonMap}</h1></header><MapEnd view={view} told={told} /></div>
      {told && <WallSuggestions view={view} />}
    </div>
  );
}

/** The sky once the first place is known: when after it, where, and what opens there. */
const SHOW: [at: number, x: number, y: number, look: Shell][] = [
  [-750, 24, 24, {}], [-690, 77, 20, {}],
  [150, 12, 42, { kind: "ring", color: "#5aa2ff", size: 0.8 }], [500, 88, 38, { color: "#ff6b7d", late: "#ffe3a0", size: 0.85 }], [810, 50, 17, { kind: "willow", color: "#ffd45a", size: 1.15 }],
  [1750, 20, 22, { color: "#8fb2fe" }], [2050, 82, 18, { kind: "ring", color: "#5fd08a", size: 0.95 }], [2700, 33, 14, { late: "#ff6b7d", size: 0.8 }], [3050, 68, 30, { color: "#5aa2ff", size: 0.7 }],
  [3700, 14, 20, { kind: "willow", color: "#ffd45a" }], [3850, 86, 20, { kind: "willow", color: "#ffd45a" }],
  [5600, 30, 26, { color: "#ff6b7d", late: "#ffe3a0", size: 0.9 }], [6300, 72, 22, { kind: "ring", color: "#8fb2fe" }], [7400, 16, 32, { color: "#5fd08a", size: 0.8 }], [8100, 86, 30, { kind: "willow", color: "#ffd45a" }],
];

function Podium({ view }: { view: View }) {
  // Without points there is no place; a team without any still stands beside those that have some.
  const top: { key: string; team?: Team; name: string; score: number; rank: number }[] = isSolo(view) ? [] : !view.teams ? view.top!.filter((p) => p.score > 0).map((p) => ({ ...p, key: p.id }))
    : view.teams.some((team) => team.score) ? inGame(view).slice(0, view.teams.length > 4 ? 3 : 4).map((team) => ({ key: `${team.n}`, team, name: teamName(view, team.n), score: team.score, rank: team.rank })) : [];
  const rises = (i: number) => (top[i]?.rank === 1 ? PLACES_MS[0] : PLACES_MS[i]!); // two in the first place are told together
  const [age, setAge] = useState(() => serverNow() - view.since);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!top.length) return;
    const night = sky(canvas.current!), [first, second, third, fourth] = PLACES_MS;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, what: () => void) => void (ms > age && timers.push(setTimeout(what, ms - age))); // opened again later: what was before then is over
    at(fourth, () => setAge(fourth));
    if (top[2] && top[2].rank > 1) at(third - 890, () => cues.roll(0.89)), at(third, () => (setAge(third), cues.place(3)));
    if (top[1] && top[1].rank > 1) at(second - 930, () => cues.roll(0.93)), at(second, () => (setAge(second), cues.place(2)));
    at(first - DRUMS_MS, () => (setAge(first - DRUMS_MS), cues.roll(DRUMS_MS / 1000)));
    at(first - 950, () => setAge(first - 950));
    at(first, () => (setAge(first), cues.win(), matchMedia("(prefers-reduced-motion: reduce)").matches && night.still(SHOW.slice(2, 7).map(([, x, y, look]) => [x, y, look]))));
    SHOW.forEach(([ms, x, y, look], i) => at(first + ms, () => night.shell(x, y, { ...look, onBoom: () => cues.boom(i) })));
    if (view.teams) at(first + TEAMS_AFTER_MS, () => setAge(first + TEAMS_AFTER_MS));
    return () => (timers.forEach(clearTimeout), night.stop());
  }, []);
  const drums = age >= PLACES_MS[0] - DRUMS_MS && age < PLACES_MS[0];
  if (top.length && view.teams && age >= PLACES_MS[0] + TEAMS_AFTER_MS) return <div class="scene podium all-teams"><canvas ref={canvas} class="sky" /><AllTeams view={view} /><WallSuggestions view={view} /></div>;
  const shown = top.length ? PLACES_MS.filter((_, i) => top[i] && age >= rises(i)).length : 0;
  return (
    <div class={`scene podium ${top.length ? "" : "none"} ${top.length && age >= PLACES_MS[0] ? "won" : top.length && age >= PLACES_MS[0] - 950 ? "last" : `after-${shown}`} ${top.length && drums ? "drums" : ""}`}>
      <canvas ref={canvas} class="sky" />
      <i class="beam left" /><i class="beam" />
      <h1>{isSolo(view) ? t.wellPlayed : top.length ? t.winners : t.thanks}</h1>
      {isSolo(view) && view.top?.slice(0, 1).map((p) => <p key={p.id} class="by-myself"><strong>{p.name}</strong><span>{counted(p.score, "point")}</span></p>)}
      {top.length > 0 && drums && <p class="who-is-first" aria-hidden="true">?</p>}
      {(!top.length || age >= PLACES_MS[0]) && <WallSuggestions view={view} />}
      <div class={`stands of-${top.length}`}>
        {[1, 0, 2, 3].map((i) => {
          const p = top[i];
          return p && (
            <div key={i} class={`stand s${p.rank} ${age >= rises(i) ? "up" : ""}`}>
              <div class="winner"><Medal place={p.rank} />{p.team ? <TeamTag view={view} n={p.team.n} /> : <strong style={{ "--letters": p.name.length }}>{p.name}</strong>}<span>{num(p.score)}{p.team && <small> {t.onAverage}</small>}</span>{p.team && <p>{namesOf(p.team, 4)}</p>}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
