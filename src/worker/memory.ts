import { eq } from "drizzle-orm";
import { memory } from "../db/schema";
import type { Database } from "../host/db";
import { type Known, type Memory, NEW, together } from "../shared/memory";

const read = ({ level, at, known }: typeof memory.$inferSelect): Memory => ({ level, at, known: JSON.parse(known) as Known });

/** What this account got right and wrong, on all its devices, with what one of them adds now. */
export const remember = (db: Database, userId: string, more: Memory): Promise<Memory> => db.write(async (db) => {
  const [had] = await db.select().from(memory).where(eq(memory.userId, userId)).for("update"), all = together(had ? read(had) : NEW, more);
  const row = { level: all.level, at: all.at, known: JSON.stringify(all.known) };
  await db.insert(memory).values({ userId, ...row }).onConflictDoUpdate({ target: memory.userId, set: row });
  return all;
});

/** For the file with all that the site has about somebody. */
export const rememberedOf = async (db: Database, userId: string): Promise<Memory | null> => {
  const [had] = await db.read.select().from(memory).where(eq(memory.userId, userId));
  return had ? read(had) : null;
};
