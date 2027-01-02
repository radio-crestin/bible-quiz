import { useState } from "preact/hooks";
import { type ToServer, type View, isSolo } from "../shared/protocol";
import { sameName } from "../shared/names";
import { LIMIT, type MAX_TEAMS, MEMBERS, NAMED, OWN_FROM, type Team } from "../shared/teams";
import { Invite } from "./online";
import { Dialog, Icon, IsAway, Medal, QR, joinAddress } from "./ui";
import { TeamNames, keptNames } from "./team-names";
import { counted, lang, num, place, t } from "./words";
import { PLACES } from "./words-teams";

/** As the host called it. In a battle the sides have the colours of the map: styles/battle.css. Else teams that are dealt have a colour and are called by it; those that players make are called by a place, and share eight colours. None is one of the four answers'. */
export function teamName(view: Pick<View, "teamNames" | "battle">, n: number): string {
  const written = Object.values(view.teamNames ?? {}), [name, round] = readyFor(n, Boolean(view.battle));
  if (view.teamNames?.[n]) return view.teamNames[n];
  // The host may have called another team so: that name is passed over, and no two are called the same.
  for (let i = 1, before = round; ; i++) if (!written.some((other) => sameName(other, numbered(name, i))) && before-- === 0) return numbered(name, i);
}
const numbered = (name: string, i: number) => (i > 1 ? `${name} ${i}` : name);
export const readyName = (n: number, onMap?: boolean) => numbered(readyFor(n, onMap)[0], readyFor(n, onMap)[1] + 1);
/** A team's colour or place, and how many had the same place before it. */
function readyFor(n: number, onMap = false): [name: string, round: number] {
  if (n < OWN_FROM) return [t[`${onMap ? "side" : "team"}${n}` as "team0"], 0];
  return [PLACES[(n - OWN_FROM) % PLACES.length]![lang.value === "ro" ? 0 : 1], Math.floor((n - OWN_FROM) / PLACES.length)];
}
export const teamLook = (n: number) => `team-${n < OWN_FROM ? n : (n - OWN_FROM) % 8}`;
/** How wide a name is, in small letters, for styles that make it fit: on one line, on two, and its longest word. Capitals are wider. */
export function widths(name: string) {
  const wide = (text: string) => [...text].reduce((sum, c) => sum + (/[mw]/i.test(c) ? 1.4 : /\p{Lu}/u.test(c) ? 1.2 : 1), 0);
  const words = name.split(" "), all = wide(name);
  const half = Math.min(all, ...words.slice(1).map((_, i) => Math.max(wide(words.slice(0, i + 1).join(" ")), wide(words.slice(i + 1).join(" ")))));
  return { "--letters": all, "--half": half, "--word": Math.max(...words.map(wide)) };
}
export const isLong = (name: string) => name.length > 11;
export const TeamTag = ({ view, n }: { view: Pick<View, "teamNames" | "battle">; n: number }) => <b class={`team-tag ${teamLook(n)} ${isLong(teamName(view, n)) ? "long-name" : ""}`} style={widths(teamName(view, n))}>{teamName(view, n)}</b>;

type Me = NonNullable<View["me"]>;
/** The names of a team in one line, `me` before the others, and how many more there are. */
export function namesOf(team: Team, most: number, me?: Me | null): string {
  const named = (team.members ?? []).filter((m) => m.id !== me?.id).map((m) => m.name);
  if (me?.team === team.n) named.unshift(me.name);
  const shown = named.slice(0, most);
  const more = team.size - shown.length;
  return shown.length ? shown.join(", ") + (more > 0 ? ` +${num(more)}` : "") : team.size ? counted(team.size, "player") : t.noneInTeam; // in the middle of a game nobody is told who is in the others
}

/** The same before the start, with a sign at whoever is away. */
function Gathered({ view, team, most, me }: { view: View; team: Team; most: number; me?: Me | null }) {
  const away = new Set(view.phase === "lobby" ? view.names?.filter((p) => !p.here && p.id !== me?.id).map((p) => p.id) : []);
  const others = (team.members ?? []).filter((m) => m.id !== me?.id), shown = me?.team === team.n ? [{ id: me.id, name: me.name }, ...others].slice(0, most) : others.slice(0, most);
  if (!shown.some((m) => away.has(m.id))) return <p>{namesOf(team, most, me)}</p>;
  const more = team.size - shown.length;
  return <p>{shown.map((m, i) => <span key={m.id}>{i > 0 && ", "}{m.name}{away.has(m.id) && <IsAway />}</span>)}{more > 0 && ` +${num(more)}`}</p>;
}

/** Every team with who is in it: on a phone, and on the host's page at the end. Before the start, how many each has; then its place and points. */
export function TeamList({ view, me }: { view: View; me?: Me | null }) {
  const waiting = view.phase === "lobby", over = view.phase === "podium";
  return (
    <ol class={`team-list ${over ? "over" : ""}`} aria-label={t.teamsNow}>
      {inGame(view).map((team) => (
        <li key={team.n} class={`${teamLook(team.n)} ${me?.team === team.n ? "mine" : ""} ${over && placeOf(view, team) === 1 ? "best" : ""}`} aria-current={me?.team === team.n || undefined}>
          {!waiting && <Medal place={placeOf(view, team)} />}
          <div><strong style={widths(teamName(view, team.n))}>{teamName(view, team.n)}{me?.team === team.n && <small>{over && placeOf(view, team) === 1 ? "" : " · "}{t.yourTeam}</small>}</strong><Gathered view={view} team={team} most={over ? MEMBERS : 6} me={me} /></div>
          <b>{num(waiting ? team.size : team.score)}</b>
        </li>
      ))}
      {over && view.moreTeams! > 0 && <li class="team-average">+{counted(view.moreTeams!, "team")}</li>}
      {!waiting && <li class="team-average">{t.averageHint}</li>}
    </ol>
  );
}

/** On a phone: every team when they are told, as with the leaderboard; between those, the place and points of one's own. */
export function TeamStanding({ view, me }: { view: View; me: Me }) {
  if (view.teams!.some((team) => team.members)) return <TeamList view={view} me={me} />;
  const own = view.teams!.find((team) => team.n === me.team);
  return own && !isSolo(view) && view.teams!.some((team) => team.score) ? <p class="pill rank">{t.yourTeam}: {place(own.rank)}<small>{t.average} {num(own.score)}</small></p> : null;
}

/** A team that nobody came to is not shown once the game is on. */
export const inGame = (view: View) => view.teams!.filter((team) => view.phase === "lobby" || team.size || team.score);

/** Without a point anywhere there is no place, as among players; nor without another team. */
export const placeOf = (view: View, team: Team) => (!isSolo(view) && view.teams!.some((other) => other.score) ? team.rank : "–");

/** What the end is for this player's team, if it came first. */
export function teamEnd(view: View, me: Me): string | null {
  if (isSolo(view)) return null;
  const first = view.teams?.filter((team) => team.rank === 1 && team.score) ?? [];
  return !first.some((team) => team.n === me.team) ? null : first.length > 1 ? t.teamTied : t.teamWon;
}

/** Before the start, to whoever runs the game: in teams or not, in how many, or in those that the players make. */
export function TeamChoice({ view, say }: { view: View; say: (m: ToServer) => void }) {
  const own = view.teamLimit !== undefined;
  const now = own ? null : view.teams?.length ?? 0;
  const choices = [[0, t.noTeams], [2, t.teams2], [3, t.teams3], [4, t.teams4]] as const satisfies [0 | 2 | 3 | typeof MAX_TEAMS, string][];
  const largest = Math.max(LIMIT.least, ...(own ? view.teams!.map((team) => team.size) : []));
  return (
    <>
      <div class="team-choice" role="group" aria-label={t.inTeams}>
        {choices.map(([n, name]) => <button key={n} type="button" aria-pressed={n === now} onClick={() => n !== now && say({ t: "teams", teams: n, names: keptNames() })}>{name}</button>)}
        {!view.battle && <button type="button" class="wide" aria-pressed={own} onClick={() => own || say({ t: "limit", players: LIMIT.usual, names: keptNames() })}>{t.ownTeams}</button>}
      </div>
      {own && (
        <label class="team-limit">{t.mostInTeam}
          <select value={view.teamLimit} onChange={(e) => say({ t: "limit", players: Number(e.currentTarget.value) })}>
            {Array.from({ length: LIMIT.most - LIMIT.least + 1 }, (_, i) => LIMIT.least + i).map((n) => <option key={n} value={n} disabled={n < largest}>{counted(n, "player")}</option>)}
          </select>
        </label>
      )}
      <p>{own ? t.ownTeamsHint : view.battle ? (now ? t.battleTeams : t.battleNoTeams) : now ? t.teamsHint : t.noTeamsHint}</p>
      {view.teams && (
        <div class="row">
          {!own && now! > 0 && view.players > 1 && <button type="button" class="btn small quiet" onClick={() => say({ t: "teams", teams: now! })}>{t.mixTeams}</button>}
          <TeamNames view={view} say={say} />
        </div>
      )}
    </>
  );
}

/** On a phone before the start, where players make their own teams: one's own team and who asks to be let in; or making one, and asking to join another. */
export function TeamDoor({ view, me, say, refused }: { view: View; me: Me; say: (m: ToServer) => void; refused: boolean }) {
  const limit = view.teamLimit!;
  const teams = view.teams!.toSorted((a, b) => Number(a.size >= limit) - Number(b.size >= limit) || a.n - b.n);
  const own = teams.find((team) => team.n === me.team);
  if (own) {
    const url = `${joinAddress(view.code)}?team=${me.own!.key}`;
    return (
      <section class="team-door">
        {refused && <p class="error" role="alert">{t.teamGone}</p>}
        <ol class="team-list"><li class={`${teamLook(own.n)} mine`}><div><strong>{teamName(view, own.n)}<small> · {t.yourTeam}</small></strong><Gathered view={view} team={own} most={limit} me={me} /></div><b>{own.size}/{limit}</b></li></ol>
        <div aria-live="polite">
          {own.size < limit && me.own!.asking.map((p) => (
            <div key={p.id} class="card asks">
              <p><strong>{p.name}</strong> {t.wantsIn}</p>
              <button type="button" class="btn small" aria-label={`${t.letIn}: ${p.name}`} onClick={() => say({ t: "answerTo", id: p.id, yes: true })}>{t.letIn}</button>
              <button type="button" class="btn small quiet" aria-label={`${t.notIn}: ${p.name}`} onClick={() => say({ t: "answerTo", id: p.id, yes: false })}>{t.notIn}</button>
            </div>
          ))}
        </div>
        {own.size < limit && (
          <div class="card team-invite">
            <QR text={url} label={t.inviteTeam} />
            <div><p>{t.inviteTeamHint}</p><Invite url={url} /></div>
          </div>
        )}
        <button type="button" class="link" onClick={() => say({ t: "quit" })}>{t.quitTeam}</button>
      </section>
    );
  }
  return (
    <section class="team-door">
      {refused && <p class="error" role="alert">{t.teamGone}</p>}
      {me.unmet && <p class="unmet" role="status"><TeamTag view={view} n={me.unmet.n} /> {me.unmet.why === "no" ? t.saidNo : t.filledUp}</p>}
      <button type="button" class="btn big" onClick={() => say({ t: "create" })}><Icon name="plus" />{t.createTeam}</button>
      <p class="fine">{t.createTeamHint}</p>
      <h2>{t.orAsk}</h2>
      {!teams.length && <p>{t.noTeamsToAsk}</p>}
      <ol class="team-list">
        {teams.map((team) => {
          const asked = me.asks === team.n, full = team.size >= limit;
          return (
            <li key={team.n} class={`${teamLook(team.n)} ${full ? "full" : ""}`}>
              <div><strong>{teamName(view, team.n)}<small> · {team.size}/{limit}</small></strong>{asked ? <p>{t.askedHint}</p> : <Gathered view={view} team={team} most={NAMED} />}</div>
              {full ? <span>{t.teamFull}</span>
                : <button type="button" class="btn small quiet" aria-label={`${asked ? t.cancelAsk : t.askIn}: ${teamName(view, team.n)}`} onClick={() => say({ t: "ask", team: asked ? null : team.n })}>{asked ? t.cancelAsk : t.askIn}</button>}
            </li>
          );
        })}
      </ol>
      {view.moreTeams! > 0 && <p>+{counted(view.moreTeams!, "team")}</p>}
    </section>
  );
}

/** The players by their teams, to whoever runs the game: each can be moved, and `onKick` takes one out. */
export function TeamPeople({ view, say, kicks }: { view: View; say: (m: ToServer) => void; kicks?: boolean }) {
  const [moving, setMoving] = useState<{ id: string; name: string; team?: number } | null>(null);
  const teams = view.teams!.toSorted((a, b) => a.n - b.n);
  const own = view.teamLimit !== undefined;
  const people = (team?: number) => (
    <ul>
      {view.names!.filter((p) => p.team === team).map((p) => (
        <li key={p.id} class={p.here ? "" : "away"}>
          <span>{p.name}{!p.here && !p.watches && <small>{p.gone ? t.away : t.paused}</small>}</span>
          {view.phase !== "lobby" && !p.watches && <b>{num(p.score)}</b>}
          {view.phase !== "podium" && !p.watches && <button type="button" class="move" aria-label={`${t.moveTo}: ${p.name}`} onClick={() => setMoving(p)}>{t.moveTo}</button>}
          {kicks && <button type="button" class="round tiny" aria-label={`${t.remove}: ${p.name}`} title={t.remove} onClick={() => say({ t: "kick", id: p.id })}><Icon name="close" /></button>}
        </li>
      ))}
    </ul>
  );
  const alone = view.names!.filter((p) => p.team === undefined).length;
  const without = view.phase === "lobby" ? t.noTeamYet : t.whoWatches; // once the game is on, everybody who plays has one
  const move = (team: number | null) => (team !== moving!.team && say({ t: "move", id: moving!.id, team }), setMoving(null));
  return (
    <div class="team-people">
      {alone > 0 && <section aria-label={without}><h3>{without}<span>{counted(alone, "player")}</span></h3>{people()}</section>}
      {teams.map((team) => (
        <section key={team.n} aria-label={teamName(view, team.n)}>
          <h3><TeamTag view={view} n={team.n} /><span>{own ? `${team.size}/${view.teamLimit}` : counted(team.size, "player")}</span>{view.phase !== "lobby" && <b><small>{t.average}</small> {num(team.score)}</b>}</h3>
          {people(team.n)}
        </section>
      ))}
      {moving && (
        <Dialog onClose={() => setMoving(null)} label={`${moving.name}: ${t.whichTeam}`}>
          <h2>{moving.name}</h2>
          <p>{t.whichTeam}</p>
          <div class="team-pick">
            {teams.map(({ n, size }) => (
              <button key={n} type="button" class={`btn big ${teamLook(n)}`} aria-pressed={n === moving.team} disabled={own && n !== moving.team && size >= view.teamLimit!} onClick={() => move(n)}>{teamName(view, n)}</button>
            ))}
            {own && <button type="button" class="btn big quiet" onClick={() => move(null)}><Icon name="plus" />{t.newTeam}</button>}
          </div>
        </Dialog>
      )}
    </div>
  );
}
