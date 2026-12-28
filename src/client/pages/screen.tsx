import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { USUAL_POINTS } from "../../shared/limits";
import type { Ranked, Tune, View } from "../../shared/protocol";
import { Avatar, Logo, OptionIcon, TILES, Window } from "../art";
import { confetti } from "../confetti";
import { passOf, serverNow, useAwake, useLeft, useLive } from "../live";
import { back } from "../route";
import { follow, refused, wallMusic } from "../music";
import { play, sound } from "../sound";
import { MusicButton, muted } from "./music";
import { useStore } from "../store";
import { Back, Icon, LanguageButton, LinkLost, Loading, Notice, QR, Tile, Words, joinAddress, sizeOf, spaced, useCount, useMoment } from "../ui";
import { counted, num, t, unit, worth } from "../words";
import { TeamTag, inGame, namesOf, placeOf, teamLook, teamName } from "../teams";
import type { Team } from "../../shared/teams";
import { isNext } from "../keys";
import { nextWords } from "./host";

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
  const heard = useStore(awake), noSong = useStore(refused);
  const [inWindow, setInWindow] = useState(false);
  const idle = useIdle();
  useAwake();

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
    if (now.phase !== "podium") sound.duck(1.2);
    if (now.phase === "ready" || now.phase === "info") play.question();
    if (now.phase === "open") play.open();
    if (now.phase === "reveal") play.close();
    if (now.phase === "board") play.board();
    if (now.phase === "lobby" && before.phase === "podium") play.question();
  });
  const band = useRef<ReturnType<typeof wallMusic> | null>(null);
  const on = Boolean(view) && (link === "live" || link === "lost");
  useEffect(() => {
    if (!on) return;
    band.current = wallMusic();
    return () => (band.current?.stop(), (band.current = null));
  }, [on]);
  useEffect(() => void band.current?.play(view?.phase === "lobby" ? "lobby" : view?.phase === "open" ? "think" : null), [on, view?.phase]);
  // What the host chooses at another computer comes with the game. In the host's own browser it is here already, and sooner.
  useEffect(() => {
    if (!view?.music || passOf(code, "host")) return;
    const last = JSON.parse(sessionStorage.getItem("bq:said") ?? "{}") as { code?: string; music?: Tune }; // also from before a reload
    sessionStorage.setItem("bq:said", JSON.stringify({ code, music: view.music }));
    follow(view.music, last.code === code ? last.music : undefined);
  }, [view]);
  const people = view?.players ?? 0;
  const were = useRef(people);
  useEffect(() => {
    if (view?.phase === "lobby" && people > were.current) play.join();
    were.current = people;
  }, [people]);

  if (link === "gone") return <Notice title={view ? t.thanks : t.goneTitle}><Logo /><p>{t.screenGone}</p><a class="btn quiet" href="/">{t.home}</a></Notice>;
  if (!view) return <>{link === "lost" && <header class="top"><Back /></header>}<LinkLost link={link} /><Loading /></>;
  const next = () => game.say({ t: "next", phase: view.phase, index: view.index });
  return (
    <div class={`wall ${isFull ? "is-full" : ""} ${idle ? "idle" : ""}`}>
      <LinkLost link={link} />
      <div class="big-in" key={`${view.phase === "ready" || view.phase === "open" || view.phase === "reveal" ? "ask" : view.phase}-${view.index}`}>
        {view.phase === "lobby" ? <Lobby view={view} />
          : view.phase === "podium" ? <Podium view={view} />
          : view.phase === "board" ? view.teams ? <TeamBoard view={view} /> : <Board view={view} />
          : view.phase === "info" ? <Info view={view} />
          : <Question view={view} />}
      </div>
      <div class="big-controls">
        {view.next && (view.next !== "start" || view.players > 0) && <button type="button" class="btn small quiet" onClick={next}>{nextWords(view.next)}<Icon name="next" /></button>}
        <button type="button" class="round" aria-label={t.leaveScreen} title={t.leaveScreen} onClick={leaveScreen}><Icon name="close" /></button>
        <LanguageButton /><SoundButton /><MusicButton onWall />
        <button type="button" class="round" aria-label={isFull ? t.leaveFull : t.fullScreenKey} title={isFull ? t.leaveFull : t.fullScreenKey} onClick={toggleFull}><Icon name={isFull ? "small" : "full"} /></button>
      </div>
      {(isFull || inWindow) && (!heard || noSong) && <p class="lost" role="status">{t.soundWaits}</p>}
      {!isFull && !inWindow && (
        <div class="big-start">
          <button type="button" class="btn gold huge" onClick={() => (setInWindow(true), toggleFull())} autoFocus><Icon name="full" />{t.fullScreen}</button>
          <p>{t.fullScreenHint}</p>
          <button type="button" class="link" onClick={() => setInWindow(true)}>{t.withoutFull}</button>
        </div>
      )}
    </div>
  );
}

/** Turns off all that the big screen plays, music and effects. */
function SoundButton() {
  const off = useStore(muted);
  return <button type="button" class="round" aria-pressed={off} aria-label={off ? t.soundOn : t.soundOff} title={off ? t.soundOn : t.soundOff} onClick={() => sound.mute(!off)}><Icon name={off ? "mute" : "sound"} /></button>;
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

const JoinPill = ({ code }: { code: string }) => <span class="pill join-pill">{location.host} · <b>{spaced(code)}</b></span>;

/** People's names, as large as they all fit. The newest first, so that everyone finds their name as they join; whoever finds no room any more is counted above. */
function NameList({ names, small }: { names: NonNullable<View["names"]>; small?: boolean }) {
  const [unseen, setUnseen] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const ul = list.current!;
    const all = [...ul.children] as HTMLElement[], fits = (li: HTMLElement) => li.offsetTop + li.offsetHeight <= ul.clientHeight && li.scrollWidth <= li.clientWidth;
    const fit = () => {
      for (const size of ["3", "2.6", "2.2", "1.9", "1.7", ...(small ? ["1.4", "1.2", "1.05"] : [])]) {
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
      <ul ref={list}>{names.toReversed().slice(0, 60).map((p) => <li key={p.id} class={p.here ? "" : "away"}><Avatar id={p.id} />{p.name}</li>)}</ul>
      {small && unseen > 0 && <b class="team-more">+{num(unseen)}</b>}
    </>
  );
}

/** As many names as there is room for, one after the other, and how many more there are. */
function NameText({ names }: { names: string[] }) {
  const text = useRef<HTMLParagraphElement>(null);
  const all = names.join(", ");
  useLayoutEffect(() => {
    const p = text.current!;
    const fit = () => {
      for (let n = names.length; n >= 0; n--) {
        const more = names.length - n;
        p.textContent = names.slice(0, n).join(", ") + (more ? ` +${num(more)}` : "");
        if (p.scrollHeight <= p.clientHeight) break;
      }
    };
    fit();
    const size = new ResizeObserver(fit);
    size.observe(p);
    return () => size.disconnect();
  }, [all]);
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
  const across = limit === undefined ? (boxes === 3 ? 3 : 2) : boxes <= 4 ? 2 : boxes <= 9 ? 3 : 4;
  return (
    <>
      <div class={`lobby-teams ${across > 2 && limit !== undefined ? "crowded" : ""}`} style={{ "--across": across }}>
        {alone.length > 0 && <section class="team-none"><h2>{t.noTeamYet} <span>{num(alone.length)}</span></h2>{people(alone)}</section>}
        {shown.map(({ n, size }) => (
          <section key={n} class={teamLook(n)}><h2><TeamTag n={n} />{limit === undefined ? num(size) : `${size}/${limit}`}</h2>{people(names.filter((p) => p.team === n))}</section>
        ))}
      </div>
      {all.length > shown.length && <p class="lobby-more">+{counted(all.length - shown.length, "team")}</p>}
    </>
  );
}

function Lobby({ view }: { view: View }) {
  const names = view.names!;
  return (
    <div class="lobby">
      <div class="lobby-join card">
        <QR text={joinAddress(view.code)} label={`${t.scan}: ${joinAddress(view.code)}`} />
        <div>
          <p class="lobby-scan">{t.scan}</p>
          <p>{t.orGoTo} <b>{location.host}</b></p>
          <p>{t.withCode}</p>
          <p class="lobby-code">{spaced(view.code)}</p>
        </div>
      </div>
      <div class="lobby-title"><Logo /><h1><Words of={view.title} /></h1></div>
      <div class="lobby-people">
        <p class="lobby-count">{names.length ? <><b>{num(names.length)}</b> {unit(names.length, "player")}</> : t.waiting}</p>
        {view.teams ? (
          <TeamBoxes view={view} />
        ) : <NameList names={names} />}
      </div>
    </div>
  );
}

function Info({ view }: { view: View }) {
  const slide = view.slide!;
  return (
    <div class="scene info">
      <div class="scene-top"><span class="pill">{view.index + 1} / {view.total}</span><JoinPill code={view.code} /></div>
      <div class={`card question pop ${sizeOf(slide.text!, [30, 60, 110, 170])}`}><h1><Words of={slide.text!} /></h1></div>
      {slide.body && (slide.body.ro || slide.body.en) && <p class={`info-body ${sizeOf(slide.body, [80, 200, 350])}`}><Words of={slide.body} /></p>}
    </div>
  );
}

function Question({ view }: { view: View }) {
  const slide = view.slide!;
  const { phase } = view;
  const soon = useLeft(view.opensAt, 40);
  const left = useLeft(phase === "open" ? view.closesAt : 0, 100);
  const seconds = Math.ceil(left / 1000);
  useEffect(() => {
    if (phase === "open" && seconds > 0 && seconds <= 5) play.tick(seconds);
  }, [seconds]);
  const closed = phase === "reveal";
  const open = closed || (phase === "open" && soon === 0);
  // The question glides up to make room for its options.
  const card = useRef<HTMLDivElement>(null);
  const was = useRef(0);
  useLayoutEffect(() => {
    const top = card.current!.offsetTop;
    if (was.current && Math.abs(was.current - top) > 2) card.current!.animate([{ transform: `translateY(${was.current - top}px)` }, { transform: "none" }], { duration: 450, easing: "cubic-bezier(.3, 1.3, .5, 1)" });
    was.current = top;
  });
  const most = Math.max(1, ...(slide.counts ?? []));
  return (
    <div class={`scene ask-scene ${open ? "opened" : ""}`}>
      <div class="scene-top">
        <span class="pill">{view.index + 1} / {view.total}</span>
        {slide.points !== USUAL_POINTS && <span class={`pill ${slide.points! > USUAL_POINTS ? "gold-pill" : ""}`}>{worth(slide.points!)}</span>}
        <JoinPill code={view.code} />
      </div>
      {slide.text ? <div ref={card} class={`card question pop ${sizeOf(slide.text, [30, 60, 110, 170])}`}><h1><Words of={slide.text} /></h1></div>
        : <div ref={card} class="card question aloud-card pop">{!closed && <Icon name="ear" />}<h1>{!closed ? t.listen : slide.correct!.length > 1 ? t.rightAnswers : t.rightAnswer}</h1></div>}
      <div class="ask-middle">
        {phase === "ready" ? (
          view.opensAt > 0 && <div class="fill" style={{ "--part": 1 - soon / (view.opensAt - view.since) }} />
        ) : closed ? (
          <>
            <div class="bars">
              {slide.counts!.map((n, i) => (
                <div key={i} class={`bar ${TILES[i]!.name} ${slide.correct!.includes(i) ? "right" : "dim"}`} style={{ "--part": n / most }}>
                  <b>{n}{slide.correct!.includes(i) && <Icon name="check" />}</b><i /><OptionIcon n={i} />
                </div>
              ))}
            </div>
            {slide.reference && (slide.reference.ro || slide.reference.en) && <p class="verse pop"><Icon name="check" /><Words of={slide.reference} /></p>}
          </>
        ) : open && (
          <>
            <div class={`ring ${seconds <= 5 ? "hurry" : ""}`} role="timer" style={{ "--part": left / (view.closesAt - view.opensAt) }}><b>{seconds}</b></div>
            <Window seed={`${view.code}-${view.index}`} />
            <div class="answers"><b key={view.answered} class="bump">{num(view.answered)}</b><span>{unit(view.answered, "answer")}</span></div>
          </>
        )}
      </div>
      {open && <div class={`tiles of-${slide.options!.length}`}>
        {slide.options!.map((o, n) => (
          <Tile key={n} n={n} text={o} state={closed ? (slide.correct!.includes(n) ? "right" : "dim") : undefined}>
            {closed && <b class="tile-count">{slide.counts![n]}</b>}
            {closed && slide.correct!.includes(n) && <span class="tick"><Icon name="check" /></span>}
          </Tile>
        ))}
      </div>}
    </div>
  );
}

function Board({ view }: { view: View }) {
  const top = view.top!;
  // From the places they had to the ones they earned.
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setMoved(true), 1300);
    return () => clearTimeout(timer);
  }, []);
  const before = [...top].sort((a, b) => a.before - b.before);
  return (
    <div class="scene board">
      <h1>{t.scores}</h1>
      <ol style={{ "--rows": top.length }}>
        {top.map((p, i) => <Row key={p.id} p={p} row={moved ? i : before.indexOf(p)} moved={moved} />)}
      </ol>
    </div>
  );
}

function Row({ p, row, moved }: { p: Ranked; row: number; moved: boolean }) {
  const score = useCount(moved ? p.score : p.score - p.gained, p.score - p.gained, 800);
  const place = !moved ? row + 1 : p.score > 0 ? p.rank : 0; // the same points share a place; without any there is none
  return (
    <li style={{ "--row": row }} class={place === 1 ? "first" : ""}>
      <span class="place">{place || "–"}</span><Avatar id={p.id} /><strong>{p.name}</strong>
      {p.gained > 0 && <em>+{num(p.gained)}</em>}<b>{num(score)}</b>
    </li>
  );
}

/** The teams instead of the players, with who is in them. */
function TeamBoard({ view }: { view: View }) {
  const teams = inGame(view);
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setMoved(true), 1300);
    return () => clearTimeout(timer);
  }, []);
  const before = teams.toSorted((a, b) => a.before - b.before || a.n - b.n);
  return (
    <div class="scene board">
      <h1>{t.teamsNow}</h1>
      <ol class={`by-team of-${teams.length}`} style={{ "--rows": teams.length }}>
        {teams.map((team, i) => <TeamRow key={team.n} team={team} place={moved ? placeOf(view, team) : ""} row={moved ? i : before.indexOf(team)} moved={moved} names={teams.length > 3 ? 4 : 8} />)}
      </ol>
    </div>
  );
}

function TeamRow({ team, place, row, moved, names }: { team: Team; place: number | string; row: number; moved: boolean; names: number }) {
  const score = useCount(moved ? team.score : team.score - team.gained, team.score - team.gained, 800);
  return (
    <li style={{ "--row": row }} class={`team-row ${teamLook(team.n)}`}>
      <span class="place">{place}</span><div><strong>{teamName(team.n)}</strong><p>{namesOf(team, names)}</p></div>
      {team.gained > 0 && <em>+{num(team.gained)}</em>}<b>{num(score)}</b>
    </li>
  );
}

const STEPS = [5200, 2600, 900, 300]; // when the first, second, third and, in teams, fourth places appear

function Podium({ view }: { view: View }) {
  // Without points there is no place; a team without any still stands beside those that have some.
  const top: { key: string; team?: Team; name: string; score: number; rank: number }[] = !view.teams ? view.top!.filter((p) => p.score > 0).map((p) => ({ ...p, key: p.id }))
    : view.teams.some((team) => team.score) ? inGame(view).slice(0, view.teams.length > 4 ? 3 : 4).map((team) => ({ key: `${team.n}`, team, name: teamName(team.n), score: team.score, rank: team.rank })) : [];
  const [age, setAge] = useState(() => serverNow() - view.since);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const left = (STEPS[0]! - age) / 1000;
    if (top.length && left > 0) sound.duck(left + 3); // until after the fanfare
    const timers = STEPS.flatMap((at, i) => {
      if (at <= age || !top[i]) return []; // opened again later: this one is up already
      const show = () => (setAge(at), i ? play.lock() : (play.crash(), play.win()), !i && canvas.current && confetti(canvas.current));
      const steps = [setTimeout(show, at - age)];
      if (!i && age < 3200) steps.push(setTimeout(() => play.drum((at - 3200) / 1000), 3200 - age));
      return steps;
    });
    return () => timers.forEach(clearTimeout);
  }, []);
  return (
    <div class="scene podium">
      <h1>{top.length ? t.winners : t.thanks}</h1>
      <div class={`stands of-${top.length}`}>
        {[1, 0, 2, 3].map((i) => {
          const p = top[i];
          return (
            <div key={i} class={`stand s${p?.rank ?? i + 1} ${p && age >= STEPS[i]! ? "up" : ""} ${p ? "" : "none"} ${p?.team ? teamLook(p.team.n) : ""}`}>
              {p && <><div class={`winner ${p.team ? "team-winner" : ""}`}>{p.team ? <><TeamTag n={p.team.n} /><p>{namesOf(p.team, 6)}</p></> : <><Avatar id={p.key} /><strong>{p.name}</strong></>}<span>{num(p.score)}</span></div><div class="block"><b>{p.rank}</b></div></>}
            </div>
          );
        })}
      </div>
      <canvas ref={canvas} class="confetti" />
    </div>
  );
}
