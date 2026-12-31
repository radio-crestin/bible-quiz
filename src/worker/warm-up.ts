import { eq, sql } from "drizzle-orm";
import { site } from "../db/schema";
import type { Database } from "../host/db";
import { playable } from "../shared/check";
import { LIMITS, type Question, type Quiz, question, type Slide } from "../shared/quiz";
import { notAsked, type WarmUp } from "../shared/warm-up";
import { Refused } from "./quizzes";

const KEY = "warm-up";

/** Off, and none written, until the domain's owner says otherwise. */
export async function warmUpOf(db: Database): Promise<WarmUp> {
  const [kept] = await db.read.select({ value: site.value }).from(site).where(eq(site.key, KEY));
  if (!kept) return { on: false, questions: [], version: 0 };
  const { on, questions, version } = JSON.parse(kept.value) as WarmUp;
  return { on, questions: questions.map((q) => question.parse(q)), version };
}

/** `version` is the one that was read: what another window changed meanwhile is not written over. With no question left there is nothing to turn on. */
export async function setWarmUp(db: Database, { on, questions, version }: WarmUp): Promise<WarmUp> {
  const now: WarmUp = { on: on && questions.length > 0, questions, version: version + 1 }, value = JSON.stringify(now);
  await db.write(async (db) => {
    const [kept] = await db.select({ version: sql<number>`(${site.value}::json ->> 'version')::int` }).from(site).where(eq(site.key, KEY));
    if ((kept?.version ?? 0) !== version) throw new Refused("changed");
    await db.insert(site).values({ key: KEY, value }).onConflictDoUpdate({ target: site.key, set: { value } });
  });
  return now;
}

/**
 * What people may play while they wait for a game with this quiz: its own questions, or some of the site's, drawn anew for each game. None where the quiz has its warm-up off.
 * Never one that the game itself asks (`slides`). They have no id, so nobody can report them.
 */
export async function warmUpToPlay(db: Database, slides: Slide[], own?: Quiz["warmUp"]): Promise<Question[] | undefined> {
  if (own?.on === false) return undefined;
  let questions = notAsked(own?.questions ?? [], slides);
  if (!own?.questions.length) {
    const set = await warmUpOf(db);
    questions = set.on ? some(notAsked(set.questions, slides), LIMITS.warmUp) : [];
  }
  return questions.length ? (playable({ slides: questions }) as Question[]).map(({ id: _, ...q }) => q) : undefined;
}

/** So many of them, in an order of chance. */
function some<T>(all: T[], most: number): T[] {
  const left = [...all];
  return Array.from({ length: Math.min(most, all.length) }, () => left.splice(Math.floor(Math.random() * left.length), 1)[0]!);
}
