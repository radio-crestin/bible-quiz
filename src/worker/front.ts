/** The list as the home page opens for whoever is not signed in: by far the most asked for, and in a rush by hundreds each second. */
import { sql } from "drizzle-orm";
import { quiz } from "../db/schema";
import type { Database } from "../host/db";
import { type OnShelf, inOrder } from "./plays";
import { Quizzes } from "./quizzes";

/** How many quizzes come at first: src/client/find.tsx. */
export const FRONT = 24;
const FRONTS = 40;

interface Front { json: string; ids: string[]; versions: Map<string, number> }
const fronts = new WeakMap<OnShelf[], { made: (Promise<Front> | undefined)[]; turn: number }>();

async function make(db: Database, shelf: OnShelf[]): Promise<Front> {
  const order = inOrder(shelf, "mixed"), ids = order.ids.slice(0, FRONT);
  const versions = await versionsOf(db, ids); // before the quizzes themselves: a change in between is then seen the next time
  return { json: JSON.stringify({ ...order, some: await new Quizzes(db, null).some(ids) }), ids, versions };
}

/**
 * Each visitor has an order of their own, until there are more of them than FRONTS for one reading of the shelf. From then on these orders go round.
 * One is given only while each of its quizzes is still public and as it was: whoever takes a quiz of theirs back, however they do it, finds it nowhere from then on.
 */
export async function front(db: Database, shelf: OnShelf[]): Promise<string> {
  const all = fronts.get(shelf) ?? { made: [], turn: 0 };
  fronts.set(shelf, all);
  const place = all.turn++ % FRONTS;
  for (let known = all.made[place]; known; known = all.made[place]) {
    const { json, ids, versions } = await known, now = await versionsOf(db, ids);
    if (now.size === versions.size && ids.every((id) => now.get(id) === versions.get(id))) return json;
    if (all.made[place] === known) break; // or else another one has just made it anew
  }
  const next = make(db, shelf);
  all.made[place] = next;
  next.catch(() => void (all.made[place] === next && (all.made[place] = undefined))); // the next one to ask tries again
  return (await next).json;
}

const looks = new WeakMap<Database, { next: { ids: Set<string>; read: Promise<Map<string, number>> } | null; last: Promise<unknown> }>();
/** Which of these quizzes are public now, and in which version. Whoever asks while others are being answered goes with all who do, in one question to the database. */
function versionsOf(db: Database, ids: string[]): Promise<Map<string, number>> {
  const at = looks.get(db) ?? { next: null, last: Promise.resolve() };
  looks.set(db, at);
  if (!at.next) {
    const asked = new Set<string>();
    const read = at.last.then(async () => {
      at.next = null;
      const results = await db.often("their versions", (read) => read.select({ id: quiz.id, version: quiz.version }).from(quiz).where(sql`${quiz.public} = 1 AND ${quiz.id} = ANY(${sql.placeholder("ids")}::text[])`), { ids: [...asked] });
      return new Map(results.map((q) => [q.id, q.version]));
    });
    at.last = read.catch(() => {});
    at.next = { ids: asked, read };
  }
  for (const id of ids) at.next.ids.add(id);
  return at.next.read.then((all) => new Map(ids.flatMap((id) => (all.has(id) ? [[id, all.get(id)!] as const] : []))));
}
