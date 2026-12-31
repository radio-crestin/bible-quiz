import { useEffect, useRef, useState } from "preact/hooks";
import type { View } from "../../shared/protocol";
import { runToo } from "../api";
import { type Live, dropPass } from "../live";
import { go } from "../route";
import { TeamChoice, TeamList, TeamPeople } from "../teams";
import { Ask, Icon, LeaderboardEvery, LinkLost, PlayOrHost, TopBar, Words, spaced } from "../ui";
import { counted, num, t } from "../words";
import { fill } from "../words-look";
import { PickQuiz, RoomCard, nextWords } from "./host";

/** A device that has no key to the game asks for one, once: it gets it where the account that opened the game is signed in. True while it waits for the answer. */
export function useOtherDevice(code: string, game: Live): boolean {
  const asked = useRef(false), [asks, setAsks] = useState(true);
  useEffect(() => {
    if (game.refused !== "host" || asked.current) return;
    asked.current = true;
    void runToo(code).then((may) => (may ? game.retry() : setAsks(false)));
  }, [game.refused]);
  return asks;
}

/** The controls of whoever opened the game and plays in it, on another device than the one they play on. It shows what a big screen does, so that nobody sees the answers early. */
export function Beside({ view, game }: { view: View; game: Live }) {
  const { say, link } = game, { phase, slide } = view;
  const [ending, setEnding] = useState(false), [picking, setPicking] = useState(false);
  const live = link === "live", lobby = phase === "lobby", over = phase === "podium", reads = phase === "reveal" || phase === "board" || slide?.type === "info";
  return (
    <div class="host">
      <TopBar><strong class="host-title"><Words of={view.title} /></strong></TopBar>
      <LinkLost link={link} />
      <main class="host-main">
        <section class="host-now">
          <div class="card host-card">
            <p class="tag">{lobby ? `${t.code} ${spaced(view.code)}` : over ? t.podiumNow : fill(t.placeOf, { n: view.index + 1, all: view.total })}</p>
            {slide?.text && <h2><Words of={slide.text} /></h2>}
            {phase === "open" && <p>{fill(t.answeredOf, { n: view.answered, all: view.players })}</p>}
            {lobby && <><TeamChoice view={view} say={say} /><LeaderboardEvery every={view.leaderboardEvery} questions={view.questions} onChange={(every) => say({ t: "leaderboard", every: every ?? null })} /></>}
            {over && view.teams && <TeamList view={view} />}
            <div class="row">
              {view.next && <button type="button" class="btn big" disabled={!live || (lobby && !view.players)} onClick={() => say({ t: "next", phase, index: view.index })}>{lobby && <Icon name="play" />}{phase === "watch" ? t.filmSkip : nextWords(view.next)}</button>}
              {reads && <button type="button" class="btn big" disabled={!live} onClick={() => say({ t: "auto", on: view.held === true })}><Icon name={view.held ? "play" : "pause"} />{view.held ? t.readOn : t.pause}</button>}
              {over && <><button type="button" class="btn" disabled={!live} onClick={() => say({ t: "again" })}><Icon name="play" />{t.playAgain}</button><button type="button" class="btn quiet" onClick={() => setPicking(true)}>{t.pickAnother}</button></>}
            </div>
          </div>
        </section>
        <aside class="host-side">
          {lobby && <div class="card play-or-host"><h2>{t.playAsk}</h2><PlayOrHost plays disabled={!live} onChange={() => say({ t: "lead", plays: false })} /></div>}
          <div class="card"><RoomCard view={view} say={say} /></div>
          <div class="card people">
            <h2>{counted(view.players, "player")}</h2>
            {view.teams ? <TeamPeople view={view} say={say} kicks /> : <ul>
              {view.names!.map((p) => (
                <li key={p.id} class={p.here ? "" : "away"}>
                  <span>{p.name}{!p.here && <small> · {p.gone ? t.away : t.paused}</small>}</span>
                  {!lobby && <b>{num(p.score)}</b>}
                  <button type="button" class="round tiny" aria-label={`${t.remove}: ${p.name}`} title={t.remove} onClick={() => say({ t: "kick", id: p.id })}><Icon name="close" /></button>
                </li>
              ))}
            </ul>}
          </div>
          {lobby || over
            ? <button type="button" class="btn quiet" disabled={!live} onClick={() => (say({ t: "end" }), dropPass(view.code, "host"), go("/"))}>{t.leave}</button>
            : <button type="button" class="btn quiet" disabled={!live} onClick={() => setEnding(true)}>{t.end}</button>}
        </aside>
      </main>
      {ending && <Ask question={t.endAsk} yes={t.end} onYes={() => say({ t: "end" })} onClose={() => setEnding(false)} />}
      {picking && <PickQuiz code={view.code} onClose={() => setPicking(false)} />}
    </div>
  );
}
