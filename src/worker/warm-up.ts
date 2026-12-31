import { eq, sql } from "drizzle-orm";
import { site } from "../db/schema";
import type { Database } from "../host/db";
import { playable } from "../shared/check";
import { type Question, question } from "../shared/quiz";
import type { WarmUp } from "../shared/warm-up";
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

/** What a game that is opened now begins with. They belong to no quiz: they earn nothing, are seen by everyone, and have no id by which they could be reported. */
export async function warmUpToPlay(db: Database): Promise<Question[] | undefined> {
  const { on, questions } = await warmUpOf(db);
  if (!on || !questions.length) return undefined;
  return (playable({ slides: questions }) as Question[]).map(({ id: _, ...q }) => ({ ...q, points: 0, showText: true }));
}
