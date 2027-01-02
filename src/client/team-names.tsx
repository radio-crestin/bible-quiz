import { useState } from "preact/hooks";
import type { ToServer, View } from "../shared/protocol";
import { NAME_MOST, nameOf, sameName } from "../shared/names";
import { MOST_NAMES } from "../shared/teams";
import { readyName, teamLook } from "./teams";
import { Dialog, Icon } from "./ui";
import { t } from "./words";

/** Where the browser keeps the names that its host wrote, for their next game with teams. */
const NAMES = "bq:team-names";
export const keptNames = (): string[] | undefined => JSON.parse(localStorage.getItem(NAMES) ?? "null") ?? undefined;

/** Before the start, to whoever runs a game with teams: a button, and the window where they write what the teams are called. */
export function TeamNames({ view, say }: { view: View; say: (m: ToServer) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" class="btn small quiet" onClick={() => setOpen(true)}><Icon name="pencil" />{t.nameTeams}</button>
      {open && <Dialog onClose={() => setOpen(false)} label={t.nameTeams}><Names view={view} onSave={(names) => (localStorage.setItem(NAMES, JSON.stringify(names)), say({ t: "teamNames", names }), setOpen(false))} /></Dialog>}
    </>
  );
}

function Names({ view, onSave }: { view: View; onSave: (names: string[]) => void }) {
  const own = view.teamLimit !== undefined; // players make them, nobody knows how many
  const [names, setNames] = useState(() => view.namesWritten ?? keptNames() ?? []);
  const [boxes, setBoxes] = useState(own ? Math.max(4, names.length) : view.teams!.length);
  const [wrong, setWrong] = useState("");
  const all = Array.from({ length: Math.max(boxes, names.length) }, (_, i) => names[i] ?? "");
  const save = () => {
    if (all.slice(0, boxes).some((name) => name.trim() && !nameOf(name))) return setWrong(t.nameWithoutLetters);
    const called = all.slice(0, boxes).map((name, i) => nameOf(name) ?? (own ? "" : readyName(i, Boolean(view.battle)))).filter(Boolean);
    if (called.some((name, i) => called.slice(0, i).some((other) => sameName(name, other)))) return setWrong(t.sameTeamName);
    onSave(all.map((name) => nameOf(name) ?? ""));
  };
  return (
    <form class="team-names" onSubmit={(e) => (e.preventDefault(), save())}>
      <h2>{t.nameTeams}</h2>
      <p>{own ? t.nameOwnHint : t.nameTeamsHint}</p>
      <ol>
        {all.slice(0, boxes).map((name, i) => (
          <li key={i} class={own ? undefined : teamLook(i)}>
            <input value={name} maxLength={NAME_MOST} placeholder={own ? `${t.nameOfTeam} ${i + 1}` : readyName(i, Boolean(view.battle))} aria-label={`${t.nameOfTeam} ${i + 1}`} autoComplete="off" enterKeyHint="done"
              onInput={(e) => (setNames(all.with(i, e.currentTarget.value)), setWrong(""))} />
          </li>
        ))}
      </ol>
      {own && boxes < MOST_NAMES && <button type="button" class="link" onClick={() => setBoxes(boxes + 1)}>{t.oneMoreName}</button>}
      {wrong && <p class="error" role="alert">{wrong}</p>}
      <button type="submit" class="btn big">{t.saveNames}</button>
    </form>
  );
}
