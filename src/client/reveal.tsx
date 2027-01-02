import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { View } from "../shared/protocol";
import { drum } from "./feel";
import { serverNow, useLeft } from "./live";
import { MapEnd } from "./battle";
import { DRUMS_MS, MAP_END_MS, PLACES_MS, suspenseUntil } from "./pace";
import { TeamTag, inGame } from "./teams";
import { Called, Icon, Medal } from "./ui";
import { num, t } from "./words";

const [FIRST, SECOND, THIRD] = PLACES_MS;
/** The end is on, and the winner not told yet: for as long everywhere, so that no page tells it before another. */
export const useSuspense = (view: View | null) => useLeft(view ? suspenseUntil(view) : 0) > 0;

/** On a phone, until the winner is told: the third and the second place, then the drums. Beside a big screen, which shows them, only the drums, which the hand feels. */
export function Suspense(props: { view: View }) {
  return props.view.battle?.land ? <MapSuspense {...props} /> : <Places {...props} />;
}

/** In a battle, the map as it was before the last question, and the drums. */
function MapSuspense({ view }: { view: View }) {
  useEffect(() => {
    const wait = view.since + MAP_END_MS - DRUMS_MS - serverNow(), timer = wait > -DRUMS_MS / 2 ? setTimeout(() => drum(DRUMS_MS), Math.max(0, wait)) : undefined;
    return () => clearTimeout(timer);
  }, []);
  return <main class="map-scene suspense"><div class="map-says"><h1>{t.whoWonMap}</h1></div><MapEnd view={view} me={view.me} told={false} /></main>;
}

function Places({ view }: { view: View }) {
  const [age, setAge] = useState(() => serverNow() - view.since);
  useEffect(() => {
    const at = (ms: number, what: () => void) => (ms > age ? [setTimeout(() => (setAge(ms), what()), ms - age)] : []);
    const timers = [...at(THIRD, () => {}), ...at(SECOND, () => {}), ...at(FIRST - DRUMS_MS, () => drum(DRUMS_MS))]; // what is heard: alone.ts
    return () => timers.forEach(clearTimeout);
  }, []);
  // Two in the same place are told together, at the end, when it is the first.
  const all: { key: string; rank: number; score: number; name: ComponentChildren }[] = view.teams ? inGame(view).map((team) => ({ key: `${team.n}`, rank: team.rank, score: team.score, name: <TeamTag view={view} n={team.n} /> })) : view.top!.map((p) => ({ key: p.id, rank: p.rank, score: p.score, name: <strong><Called id={p.id} name={p.name} /></strong> }));
  const [, second, third] = all.map((one) => (one.rank > 1 && one.score ? one : undefined));
  const drums = age >= FIRST - DRUMS_MS;
  return (
    <main class={`play-mid suspense ${drums ? "drums" : ""}`}>
      <span class="look-up"><Icon name="cup" /></span>
      <h1>{t.whoWon}</h1>
      {!view.screens && (
        <ol>
          <li class="unknown"><Medal place={1} /><strong aria-hidden="true">?</strong></li>
          {[second, third].map((one, i) => one && age >= [SECOND, THIRD][i]! && <li key={one.key} class="pop"><Medal place={one.rank} />{one.name}<b>{num(one.score)}</b></li>)}
        </ol>
      )}
    </main>
  );
}
