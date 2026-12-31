import type { Way } from "../shared/protocol";
import type { Text } from "../shared/text";

/** A room with somebody in it now. Neither its code nor who is there: the site's owner needs to know only how many. */
export interface Live { title: Text; way: Way; people: number; playing: boolean; waiting: boolean; since: number }

/** The rooms where a player's page is open. They live in this process alone, and so does this list: after a restart it is whole again as soon as the phones are back. */
export const rooms = new Set<{ live(): Live | null; at(env: Env): boolean }>();

/** Those of one domain. */
export function playingNow(env: Env) {
  const all = [...rooms].flatMap((room) => (room.at(env) && room.live()) || []);
  const sum = (some: Live[]) => ({ games: some.length, people: some.reduce((n, l) => n + l.people, 0) });
  const games = all.filter((l) => l.playing).sort((a, b) => b.people - a.people);
  return { playing: sum(games), waiting: sum(all.filter((l) => l.waiting)), games: games.slice(0, 50) };
}
