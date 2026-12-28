import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { USUAL_POINTS } from "../../shared/limits";
import type { Names, View } from "../../shared/protocol";
import type { Text } from "../../shared/text";
import { call } from "../api";
import { Avatar, Shape } from "../art";
import { InstallOffer, played } from "../install";
import { type Live, passOf, useAwake, useLeft, useLive } from "../live";
import { Invite } from "../online";
import { useReports } from "../report";
import { back, useHold } from "../route";
import { feelAnswer, feelView } from "../feel";
import { Ask, Back, Icon, LanguageButton, LinkLost, Loading, NamePick, Notice, Tile, TimeLeft, Words, sizeOf, useCount } from "../ui";
import { TeamDoor, TeamList, TeamStanding, TeamTag, teamEnd } from "../teams";
import { End, Entry, GoOn, Lobby, NextLobby, Reveal, Standing } from "./together";
import { counted, lang, num, streak, t, worth } from "../words";

const PODIUM_MS = 6500; // the big screen says first who won

/** The phone: what one player sees. */
export function Play({ code }: { code: string }) {
  const game = useLive(code, "player");
  const { view, link } = game;
  const [missing, setMissing] = useState(false);
  useAwake();
  useEffect(() => {
    // The socket says it too, but only this can tell a wrong code from a game that has ended.
    // Somebody else's game alone is no game for whoever comes by its link.
    call<{ at?: string; alone?: boolean }>("GET", `/api/games/${code}`).then(({ at, alone }) => (at ? location.replace(`${at}/${code}`) : alone && !passOf(code, "host") && setMissing(true)), (e) => e.fault === "missing" && setMissing(true));
  }, [code]);

  useEffect(() => void (view && feelView(code, view)), [view]);

  // Opened from an invitation to a team: straight into it, once there is a player to let in. The address then says no more of it, so that a reload is no second try.
  const [invitation, setInvitation] = useState(() => new URLSearchParams(location.search).get("team"));
  const here = Boolean(view?.me) && link === "live";
  useEffect(() => {
    if (!invitation || !here) return;
    if (view!.phase === "lobby" && view!.teamLimit !== undefined) game.say({ t: "enter", key: invitation });
    setInvitation(null);
    history.replaceState(history.state, "", location.pathname);
  }, [invitation, here]);

  // Waiting for others needs no question: going away is leaving (see useLive).
  const inside = Boolean(view?.me) && view!.phase !== "podium" && !(view!.way !== "hall" && view!.phase === "lobby") && link !== "gone" && link !== "removed" && link !== "elsewhere";
  const [leaving, setLeaving] = useState(false);
  const leave = () => setLeaving(true);
  useHold(inside && !leaving, leave);

  // An online game's room closes soon after its end, while people may still be looking at it.
  const over = view?.way === "online" && view.phase === "podium";
  const reports = useReports(code, view, link === "gone");
  const never = missing && !view && !reports.some;
  if (link === "gone" && !over) return <><Notice title={never ? t.errMissing : t.goneTitle}><p>{never ? t.noGame : t.goneBody}</p>{reports.some && reports.buttonAfter}<a class="btn sapphire big" href="/">{t.home}</a></Notice>{reports.window}</>;
  if (link === "removed") return <Notice title={t.removedTitle}><p>{t.removedBody}</p><button type="button" class="btn sapphire big" onClick={game.retry}>{t.joinTitle}</button></Notice>;
  if (link === "elsewhere") return <Notice title={t.elsewhereTitle}><p>{t.elsewhereBody}</p><button type="button" class="btn sapphire big" onClick={game.retry}>{t.playHere}</button></Notice>;
  if (!view) return <main class="play"><header class="play-top"><Back /></header><Loading /></main>;

  const { me, slide } = view;
  const apart = view.way !== "hall", alone = view.way === "alone";
  const result = me?.result;
  const closed = view.phase === "reveal" || view.phase === "board";
  const mood = closed && result ? (result.right ? "good" : "bad") : "";
  return (
    <div class={`play ${mood}`}>
      <header class="play-top">
        <Back onBack={inside ? leave : undefined} />
        {me ? <><Avatar id={me.id} />{me.team === undefined ? <strong class="play-name">{me.name || t.you}</strong> : <div class="play-who"><strong class="play-name">{me.name}</strong><TeamTag n={me.team} /></div>}<span class="pill">{num(me.score)}</span></> : <strong class="play-name">{t.appName}</strong>}
        {(!inside || view.phase === "lobby") && <LanguageButton />}
      </header>
      {!over && <LinkLost link={link} />}
      {leaving && <Ask question={t.leaveAsk} yes={t.leaveYes} no={t.leaveNo} onYes={back} onClose={() => setLeaving(false)}><p>{alone ? t.leaveAlone : apart ? t.leaveApart : t.leavePlayer}</p></Ask>}
      {!me && view.way === "online" ? (view.phase !== "lobby" || game.refused ? <NextLobby quizId={view.quizId!} /> : <Entry view={view} game={game} />)
        : !me ? <NameForm title={view.title} game={game} invited={Boolean(invitation) && view.teamLimit !== undefined && view.phase === "lobby"} />
        : apart && view.phase === "lobby" ? <Lobby view={view} me={me} say={game.say} refused={game.refused} />
        : apart && view.phase === "podium" ? <End view={view} me={me} say={game.say} live={link === "live"} report={reports.buttonAfter} />
        : apart && closed ? (result ? <Reveal view={view} me={me} say={game.say} report={reports.button} /> : <main class="play-mid"><div class="bob big-avatar"><Avatar id={me.id} /></div><h1>{t.youAreIn}</h1><p>{t.fromNext}</p></main>)
        : view.phase === "lobby" && view.teamLimit !== undefined ? <main class="play-mid wait"><h1>{t.youAreIn}</h1><TeamDoor view={view} me={me} say={game.say} refused={game.refused === "team"} /></main>
        : view.phase === "lobby" || ((closed || view.phase === "podium") && !result) ? (
          <main class="play-mid">
            <div class="bob big-avatar"><Avatar id={me.id} /></div>
            <h1>{t.youAreIn}</h1>
            <p>{view.phase === "podium" ? t.nextGame : view.phase === "lobby" ? t.seeYourName : t.nextQuestion}</p>
            {view.phase === "lobby" && <Invite code={code} />}
            {view.teams && <TeamStanding view={view} me={me} />}
          </main>
        )
        : view.phase === "podium" ? <Final view={view} me={me} report={reports.buttonAfter} />
        : slide?.type === "info" ? (
          <main class="play-mid"><div class="card pop"><h1><Words of={slide.text!} /></h1>{slide.body && <p class="body"><Words of={slide.body} /></p>}</div>{alone && <GoOn view={view} say={game.say} />}</main>
        )
        : view.phase === "ready" ? <Ready view={view} />
        : view.phase === "open" ? <Question key={view.index} view={view} flag={reports.flag} report={reports.button} live={link === "live"} onAnswer={(choice) => (game.say({ t: "answer", index: view.index, choice }), feelAnswer(code, view.index))} />
        : <Outcome view={view} me={me} result={result!} report={reports.button} />}
      {reports.window}
    </div>
  );
}

/** The site gives the name, so nobody is asked for their own. */
function NameForm({ title, game, invited }: { title: Text; game: Live; invited: boolean }) {
  const live = game.link === "live";
  const [who, setWho] = useState<keyof Names | null>(null);
  const name = who && game.names?.[who];
  const another = () => game.say({ t: "names", lang: lang.value });
  useEffect(() => void (live && another()), [live, lang.value, game.refused]);
  return (
    <main class="play-mid">
      <form class="card join pop" onSubmit={(e) => (e.preventDefault(), name && game.say({ t: "join", name }))}>
        <p class="tag"><Words of={title} /></p>
        {invited && <p class="invited">{t.invited}</p>}
        <h1>{t.yourName}</h1>
        <NamePick names={live ? game.names : null} who={who} onWho={setWho} onOther={another} />
        <button type="submit" class="btn emerald big" disabled={!live || !name}>{t.letsGo}</button>
        <p class="error" role="alert">{game.refused === "full" ? t.refusedFull : ""}</p>
        <a class="link fine" href="/privacy" target="_blank">{t.privacy}</a>
      </form>
    </main>
  );
}

function Ready({ view }: { view: View }) {
  const slide = view.slide!;
  const left = useLeft(view.opensAt, 200);
  return (
    <main class="play-mid">
      {slide.text ? <div class={`card question pop ${sizeOf(slide.text, [40, 80, 130, 180])}`}><h1><Words of={slide.text} /></h1></div>
        : <><div class="big-icon"><Icon name="ear" /></div><h1>{t.listen}</h1></>}
      <p class="soon">{slide.points === USUAL_POINTS ? t.getReady : worth(slide.points!)}</p>
      {view.opensAt > 0 && <div class="fill" style={{ "--part": 1 - left / (view.opensAt - view.since) }} />}
    </main>
  );
}

function Question({ view, live, flag, report, onAnswer }: { flag: ComponentChildren; report: ComponentChildren; view: View; live: boolean; onAnswer: (choice: number[]) => void }) {
  const slide = view.slide!;
  const soon = useLeft(view.opensAt, 40);
  const [chosen, setChosen] = useState<number[]>([]);
  const [said, setSaid] = useState<number[] | null>(null);
  // Sent, but the line fell before the server had it: the player may answer again.
  useEffect(() => void (!live && setSaid(null)), [live]);
  const mine = view.me!.choice ?? said;
  const give = (choice: number[]) => {
    if (!live || mine || !choice.length) return;
    setSaid(choice);
    onAnswer(choice);
  };
  if (soon > 0) return <main class="play-mid"><p class="soon">{t.getReady}</p></main>;
  if (mine)
    return (
      <main class="play-mid">
        <div class="sent pop">{mine.map((n) => <Tile key={n} n={n} text={slide.options![n]!} />)}</div>
        <h1>{t.sent}</h1>
        {view.way !== "alone" && <p>{t.waitOthers}</p>}
        <TimeLeft view={view} />
        {report}
      </main>
    );
  return (
    <main class="play-question">
      {slide.text ? <div class={`card question ${sizeOf(slide.text, [40, 80, 130, 180])}`}><h1><Words of={slide.text} /></h1></div> : <p class="soon"><Icon name="ear" /> {t.readAloud}</p>}
      <TimeLeft view={view}>{flag}</TimeLeft>
      {slide.many && <p class="many">{t.pickAll}</p>}
      <div class={`tiles of-${slide.options!.length}`}>
        {slide.options!.map((o, n) => (
          <Tile key={n} n={n} text={o} pressed={slide.many ? chosen.includes(n) : undefined} state={chosen.includes(n) ? "mine" : undefined}
            onPick={() => (slide.many ? setChosen(chosen.includes(n) ? chosen.filter((c) => c !== n) : [...chosen, n]) : give([n]))} />
        ))}
      </div>
      {slide.many && <button type="button" class="btn gold big" disabled={!chosen.length} onClick={() => give(chosen)}>{t.send}</button>}
    </main>
  );
}

function Outcome({ view, me, result, report }: { report: ComponentChildren; view: View; me: NonNullable<View["me"]>; result: NonNullable<NonNullable<View["me"]>["result"]> }) {
  const slide = view.slide;
  const gained = useCount(result.points, 0, 900, 250);
  return (
    <main class="play-mid outcome">
      <div class="verdict pop"><Icon name={result.right ? "check" : "close"} /></div>
      <h1>{result.right ? t.right : result.answered ? t.wrong : t.late}</h1>
      {result.right && result.points > 0 && <p class="gained">+{num(gained)}</p>}
      {result.streak > 1 && <p class="streak"><Shape name="flame" />{streak(result.streak)}</p>}
      {!result.right && slide?.correct && (
        <div class="card answer">
          <span>{slide.correct.length > 1 ? t.rightAnswers : t.rightAnswer}</span>
          {slide.correct.map((n) => <strong key={n}><Words of={slide.options![n]!} /></strong>)}
        </div>
      )}
      {slide?.reference && (slide.reference.ro || slide.reference.en) && <p class="verse"><Words of={slide.reference} /></p>}
      {view.teams ? <TeamStanding view={view} me={me} /> : slide?.points !== 0 && <Standing me={me} result={result} />}
      {report}
    </main>
  );
}

function Final({ view, me, report }: { report: ComponentChildren; view: View; me: NonNullable<View["me"]> }) {
  const waiting = useLeft(view.since + PODIUM_MS, 250) > 0;
  useEffect(() => void (waiting || played()), [waiting]);
  if (waiting) return <main class="play-mid"><div class="big-icon bob"><Icon name="screen" /></div><h1>{t.lookUp}</h1></main>;
  return (
    <main class="play-mid">
      {view.teams ? null : me.score > 0 ? <div class={`medal pop m${me.rank}`}><span>{t.finalPlace}</span><strong>{me.rank}</strong></div> : <div class="bob big-avatar"><Avatar id={me.id} /></div>}
      <h1>{teamEnd(view, me) ?? t.wellPlayed}</h1>
      {view.teams && <><TeamList view={view} me={me} /><p>{t.yourPoints}</p></>}
      <p class="gained">{counted(me.score, "point")}</p>
      <a class="btn sapphire" href="/">{t.home}</a>
      {report}
      <InstallOffer after={4000} />
    </main>
  );
}
