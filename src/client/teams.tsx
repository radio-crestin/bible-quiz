import { useState } from "preact/hooks";
import type { View } from "../shared/protocol";
import { MAX_TEAMS, type Team } from "../shared/teams";
import { Avatar } from "./art";
import { Dialog, Icon } from "./ui";
import { counted, num, place, t } from "./words";

/** Teams have a colour and are called by it: never one of the four answers' colours. */
export const teamName = (n: number) => t[`team${n}` as "team0"];
export const TeamTag = ({ n }: { n: number }) => <b class={`team-tag team-${n}`}>{teamName(n)}</b>;

type Me = NonNullable<View["me"]>;
/** The names of a team in one line, `me` before the others, and how many more there are. */
export function namesOf(team: Team, most: number, me?: Me | null): string {
  const named = (team.members ?? []).filter((m) => m.id !== me?.id).map((m) => m.name);
  if (me?.team === team.n) named.unshift(me.name);
  const shown = named.slice(0, most);
  const more = team.size - shown.length;
  return shown.length ? shown.join(", ") + (more > 0 ? ` +${num(more)}` : "") : t.noneInTeam;
}

/** Every team with who is in it: on a phone, and on the host's page at the end. Before the start, how many each has; then its place and points. */
export function TeamList({ view, me }: { view: View; me?: Me | null }) {
  const waiting = view.phase === "lobby";
  return (
    <ol class="team-list" aria-label={t.teamsNow}>
      {inGame(view).map((team) => (
        <li key={team.n} class={`team-${team.n} ${me?.team === team.n ? "mine" : ""}`} aria-current={me?.team === team.n || undefined}>
          {!waiting && <span class="team-place">{placeOf(view, team)}</span>}
          <div><strong>{teamName(team.n)}{me?.team === team.n && <small> · {t.yourTeam}</small>}</strong><p>{namesOf(team, 6, me)}</p></div>
          <b>{num(waiting ? team.size : team.score)}</b>
        </li>
      ))}
    </ol>
  );
}

/** On a phone: every team when they are told, as with the leaderboard; between those, the place and points of one's own. */
export function TeamStanding({ view, me }: { view: View; me: Me }) {
  if (view.teams!.some((team) => team.members)) return <TeamList view={view} me={me} />;
  const own = view.teams!.find((team) => team.n === me.team);
  return own && view.teams!.some((team) => team.score) ? <p class="pill rank">{t.yourTeam}: {place(own.rank)}<small>{counted(own.score, "point")}</small></p> : null;
}

/** A team that nobody came to is not shown once the game is on. */
export const inGame = (view: View) => view.teams!.filter((team) => view.phase === "lobby" || team.size || team.score);

/** Without a point anywhere there is no place, as among players. */
export const placeOf = (view: View, team: Team) => (view.teams!.some((other) => other.score) ? team.rank : "–");

/** What the end is for this player's team, if it came first. */
export function teamEnd(view: View, me: Me): string | null {
  const first = view.teams?.filter((team) => team.rank === 1 && team.score) ?? [];
  return !first.some((team) => team.n === me.team) ? null : first.length > 1 ? t.teamTied : t.teamWon;
}

/** Before the start, to whoever runs the game: in teams or not, and in how many. */
export function TeamChoice({ view, onTeams }: { view: View; onTeams: (n: number) => void }) {
  const now = view.teams?.length ?? 0;
  const choices = [[0, t.noTeams], [2, t.teams2], [3, t.teams3], [4, t.teams4]] as const satisfies [0 | 2 | 3 | typeof MAX_TEAMS, string][];
  return (
    <>
      <div class="team-choice" role="group" aria-label={t.inTeams}>
        {choices.map(([n, name]) => <button key={n} type="button" aria-pressed={n === now} onClick={() => n !== now && onTeams(n)}>{name}</button>)}
      </div>
      <p>{now ? t.teamsHint : t.noTeamsHint}</p>
      {now > 0 && view.players > 1 && <button type="button" class="btn small quiet" onClick={() => onTeams(now)}>{t.mixTeams}</button>}
    </>
  );
}

/** The players by their teams, to whoever runs the game: each can be moved, and `onKick` takes one out. */
export function TeamPeople({ view, onMove, onKick }: { view: View; onMove: (id: string, team: number) => void; onKick?: (id: string) => void }) {
  const [moving, setMoving] = useState<{ id: string; name: string; team?: number } | null>(null);
  const teams = view.teams!;
  return (
    <div class="team-people">
      {teams.toSorted((a, b) => a.n - b.n).map((team) => (
        <section key={team.n} aria-label={teamName(team.n)}>
          <h3><TeamTag n={team.n} /><span>{counted(team.size, "player")}</span>{view.phase !== "lobby" && <b>{num(team.score)}</b>}</h3>
          <ul>
            {view.names!.filter((p) => p.team === team.n).map((p) => (
              <li key={p.id} class={p.here ? "" : "away"}>
                <Avatar id={p.id} /><span>{p.name}{!p.here && <small>{t.away}</small>}</span>
                {view.phase !== "lobby" && <b>{num(p.score)}</b>}
                {view.phase !== "podium" && <button type="button" class="move" aria-label={`${t.moveTo}: ${p.name}`} onClick={() => setMoving(p)}>{t.moveTo}</button>}
                {onKick && <button type="button" class="round tiny" aria-label={`${t.remove}: ${p.name}`} title={t.remove} onClick={() => onKick(p.id)}><Icon name="close" /></button>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {moving && (
        <Dialog onClose={() => setMoving(null)} label={`${moving.name}: ${t.whichTeam}`}>
          <h2>{moving.name}</h2>
          <p>{t.whichTeam}</p>
          <div class="team-pick">
            {teams.toSorted((a, b) => a.n - b.n).map(({ n }) => (
              <button key={n} type="button" class={`btn big team-${n}`} aria-pressed={n === moving.team} onClick={() => (n !== moving.team && onMove(moving.id, n), setMoving(null))}>{teamName(n)}</button>
            ))}
          </div>
        </Dialog>
      )}
    </div>
  );
}
