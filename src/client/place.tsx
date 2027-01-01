import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { type Ranked, type View, isSolo } from "../shared/protocol";
import { type Live, useHeld } from "./live";
import { Row } from "./online";
import { TeamList, placeOf } from "./teams";
import { Dialog, Icon, Loading, TimeLeft, useFits } from "./ui";
import { num, place, t } from "./words";

type Me = NonNullable<View["me"]>;

/** The best ones, and yourself wherever you are. Someone who did not agree to be shown is only on their own phone. Without a point anywhere, or with nobody else, there is no place. */
export function Scores({ top, me, solo, more = 0 }: { top: Ranked[]; me: Me; solo?: boolean; more?: number }) {
  const none = solo || !(me.score || top[0]?.score);
  const row = (p: Pick<Ranked, "id" | "name" | "rank" | "score">, note?: string) => <Row key={p.id} place={none ? 0 : p.rank} id={p.id} name={p.name} me={p.id === me.id} note={note}>{num(p.score)}</Row>;
  const listed = top.some((p) => p.id === me.id), rest = more - (listed || !me.shown || me.watches ? 0 : 1); // besides those who have a row
  const [ahead, behind] = me.shown ? [top, []] : [top.filter((p) => p.score >= me.score), top.filter((p) => p.score < me.score)]; // their places don't count whoever is not shown
  return (
    <ol class="rows">
      {ahead.map((p) => row(p))}
      {!listed && !me.watches && row(me, me.shown || solo ? undefined : t.onlyYou)}
      {behind.map((p) => row({ ...p, rank: p.rank + 1 }))}
      {rest > 0 && <li class="rest">+{num(rest)}</li>}
    </ol>
  );
}

const MOVED_MS = 3200; // how long it is said how many places it went up or down

/** How many places it went up (or down, below zero) a moment ago; a first place of all is no move. */
function useMoved(rank: number | string): number {
  const before = useRef(rank), [moved, setMoved] = useState(0);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = rank;
    setMoved(typeof was === "number" && typeof rank === "number" ? was - rank : 0);
    const over = setTimeout(() => setMoved(0), MOVED_MS);
    return () => clearTimeout(over);
  }, [rank]);
  return moved;
}

/** The own place, or the team's, beside the points for the whole game (`chip`), and a press away the leaderboard (`board`), which follows the points: it goes outside the card, whose letters are not its own. While a big screen holds its breath both stay as they were: a place that moves would tell the answer. `waits`: the new points are still on their way up, and the place changes with them. */
export function useMyPlace(view: View, game: Pick<Live, "say" | "places"> | undefined, waits: boolean) {
  const [open, setOpen] = useState(false);
  const held = useHeld(view), last = useRef<View | null>(null), shown = useRef<View | null>(null);
  if (!held) last.current = view;
  if (!waits) shown.current = last.current;
  const now = last.current, me = now?.me; // none: the page was opened in that very breath
  const then = shown.current ?? now;
  const mine = then?.me, own = then?.teams?.find((team) => team.n === mine?.team);
  const rank = own ? placeOf(then!, own) : mine && (mine.score > 0 || mine.rank > 1) ? mine.rank : "–", moved = useMoved(rank), words = useFits(rank);
  if (!game || isSolo(view)) return null; // the others left, or did not agree to be shown: there is nobody to compare with
  const said = `${own ? `${t.yourTeam}: ` : ""}${typeof rank === "number" ? place(rank) : t.noPlaceYet}`;
  return {
    chip: (
      <button type="button" class="my-place" aria-haspopup="dialog" aria-label={`${said}. ${t.boardNow}`} title={t.boardNow} onClick={() => setOpen(true)}>
        <span class={`its-place ${typeof rank === "number" && rank < 4 ? `m${rank}` : ""} ${moved > 0 ? "went-up" : moved < 0 ? "went-down" : ""}`}>
          <Icon name={own ? "people" : "cup"} /><span ref={words} class="fits"><span key={rank} class="rank-now">{typeof rank === "number" ? <><span class="long">{place(rank)}</span><span class="brief">{rank}</span></> : rank}</span></span>
          {moved !== 0 && <span class="by" aria-hidden="true">{Math.abs(moved)}</span>}
        </span>
      </button>
    ),
    board: open && now && me && <LiveBoard view={now} me={me} held={held} game={game} onClose={() => setOpen(false)} />,
  };
}

/** It lies over the game, which goes on: while a question waits for an answer, its time is on top. */
function LiveBoard({ view, me, held, game, onClose }: { view: View; me: Me; held: boolean; game: Pick<Live, "say" | "places">; onClose: () => void }) {
  const { phase, index, players } = view;
  useEffect(() => { if (!view.teams && !held) game.say({ t: "places" }); }, [phase, index, players, held]); // in that breath the server has the new points already
  const asks = phase === "open" && !me.choice;
  return (
    <Dialog onClose={onClose} label={t.boardNow}>
      <div class="live-board">
        <h2>{t.boardNow}</h2>
        {asks && <div class="still"><TimeLeft view={view} /><button type="button" class="btn small" onClick={onClose}>{t.toQuestion}</button></div>}
        {view.teams ? <TeamList view={view} me={me} /> : game.places ? <Scores top={game.places.top} more={game.places.more} me={me} /> : <Loading />}
      </div>
    </Dialog>
  );
}
