import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { USUAL_POINTS } from "../../shared/limits";
import type { Names, View } from "../../shared/protocol";
import type { Text } from "../../shared/text";
import { call, takePlace } from "../api";
import { Avatar } from "../art";
import { type Live, passOf, useAwake, useLeft, useLive } from "../live";
import { useReports } from "../report";
import { back, useHold } from "../route";
import { feelAnswer, feelView } from "../feel";
import { Ask, Back, Icon, LanguageButton, LinkLost, Loading, NamePick, Notice, PlayOrHost, Tile, TimeLeft, Words, sizeOf } from "../ui";
import { TeamStanding, TeamTag } from "../teams";
import { End, Entry, GoOn, Lobby, NextLobby, Reveal } from "./together";
import { lang, num, t, worth } from "../words";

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
  const inside = Boolean(view?.me) && view!.phase !== "podium" && view!.phase !== "lobby" && link !== "gone" && link !== "removed" && link !== "elsewhere";
  const [leaving, setLeaving] = useState(false);
  const leave = () => setLeaving(true);
  useHold(inside && !leaving, leave);

  // Whoever opened the game may just host it: once the room knows, they go to its controls.
  const hosting = useRef(false);
  const host = () => (view?.way === "hall" ? takePlace(code, false) : ((hosting.current = true), game.say({ t: "lead", plays: false })));
  useEffect(() => void (hosting.current && view?.way === "hall" && takePlace(code, false)), [view]);

  // An online game's room closes soon after its end, while people may still be looking at it.
  const over = view?.way === "online" && view.phase === "podium";
  const reports = useReports(code, view, link === "gone");
  const never = missing && !view && !reports.some;
  if (link === "gone" && !over) return <><Notice title={never ? t.errMissing : t.goneTitle}><p>{never ? t.noGame : t.goneBody}</p>{reports.some && reports.buttonAfter}<a class="btn sapphire big" href="/">{t.home}</a></Notice>{reports.window}</>;
  if (link === "removed") return <Notice title={t.removedTitle}><p>{t.removedBody}</p><button type="button" class="btn sapphire big" onClick={game.retry}>{t.joinTitle}</button></Notice>;
  if (link === "elsewhere") return <Notice title={t.elsewhereTitle}><p>{t.elsewhereBody}</p><button type="button" class="btn sapphire big" onClick={game.retry}>{t.playHere}</button></Notice>;
  if (!view) return <main class="play"><header class="play-top"><Back /></header><Loading /></main>;

  const { me, slide } = view;
  const alone = view.way === "alone";
  const result = me?.result;
  const closed = view.phase === "reveal" || view.phase === "board";
  const mood = view.phase === "reveal" && result ? (result.right ? "good" : "bad") : "";
  return (
    <div class={`play ${mood}`}>
      <header class="play-top">
        <Back onBack={inside ? leave : undefined} />
        {me ? <><Avatar id={me.id} />{me.team === undefined ? <strong class="play-name">{me.name || t.you}</strong> : <div class="play-who"><strong class="play-name">{me.name}</strong><TeamTag n={me.team} /></div>}<span class="pill">{num(me.score)}</span></> : <strong class="play-name">{t.appName}</strong>}
        {(!inside || view.phase === "lobby") && <LanguageButton />}
      </header>
      {!over && <LinkLost link={link} />}
      {leaving && <Ask question={t.leaveAsk} yes={t.leaveYes} no={t.leaveNo} onYes={back} onClose={() => setLeaving(false)}><p>{alone ? t.leaveAlone : t.leaveApart}</p></Ask>}
      {!me && view.way === "online" ? (view.phase !== "lobby" || game.refused ? <NextLobby quizId={view.quizId!} /> : <Entry view={view} game={game} />)
        : !me ? <NameForm title={view.title} game={game} invited={Boolean(invitation) && view.teamLimit !== undefined && view.phase === "lobby"} onHost={view.phase === "lobby" && passOf(code, "host") ? host : undefined} />
        : view.phase === "lobby" ? <Lobby view={view} me={me} say={game.say} refused={game.refused} onHost={host} />
        : view.phase === "podium" && (result || me.leads || view.way === "online") ? <End view={view} me={me} say={game.say} live={link === "live"} report={reports.buttonAfter} />
        : closed && result ? <Reveal view={view} me={me} say={game.say} report={reports.button} />
        : closed || view.phase === "podium" ? (
          <main class="play-mid">
            <div class="bob big-avatar"><Avatar id={me.id} /></div>
            <h1>{t.youAreIn}</h1>
            <p>{view.phase === "podium" ? t.nextGame : t.fromNext}</p>
            {view.teams && <TeamStanding view={view} me={me} />}
          </main>
        )
        : slide?.type === "info" ? (
          <main class="play-mid"><div class="card pop"><h1><Words of={slide.text!} /></h1>{slide.body && <p class="body"><Words of={slide.body} /></p>}</div>{alone && <GoOn view={view} say={game.say} />}</main>
        )
        : view.phase === "ready" ? <Ready view={view} />
        : <Question key={view.index} view={view} flag={reports.flag} report={reports.button} live={link === "live"} onAnswer={(choice) => (game.say({ t: "answer", index: view.index, choice }), feelAnswer(code, view.index))} />}
      {reports.window}
    </div>
  );
}

/** The site gives the name, so nobody is asked for their own. */
function NameForm({ title, game, invited, onHost }: { title: Text; game: Live; invited: boolean; onHost?: () => void }) {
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
        {onHost && <div class="play-or-host"><h2>{t.playAsk}</h2><PlayOrHost plays disabled={!live} onChange={onHost} /></div>}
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
