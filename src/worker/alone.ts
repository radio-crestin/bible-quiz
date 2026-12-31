import type { Client, PoolClient } from "pg";
import type { Database } from "../host/db";

/**
 * Many at a time, or one alone, each in the order they came: whoever wants to be alone waits for those who are inside, and whoever comes after waits for it.
 * But only for the ones that came before: however many ask to be alone, one after another, everyone else has their turn too.
 * It holds within this process and, with `across`, for all copies of the site.
 */
export class Alone {
  private inside = 0;
  private closed = false; // the one inside is alone
  private line: { alone: boolean; enter: () => void }[] = [];

  constructor(private readonly across?: Across) {}

  among<T>(work: () => Promise<T>): Promise<T> {
    return this.turn(false, work);
  }

  alone<T>(work: () => Promise<T>): Promise<T> {
    return this.turn(true, work);
  }

  private async turn<T>(alone: boolean, work: () => Promise<T>): Promise<T> {
    await new Promise<void>((enter) => {
      this.line.push({ alone, enter });
      this.next();
    });
    try {
      return await (this.across ? this.across.turn(alone, work) : work());
    } finally {
      this.inside--;
      this.closed = false;
      this.next();
    }
  }

  private next() {
    for (let first; (first = this.line[0]) && !this.closed && !(first.alone && this.inside); ) {
      this.line.shift();
      this.inside++;
      this.closed = first.alone;
      first.enter();
    }
  }
}

/** The two locks: whoever wants to be alone holds the door first, so that nobody comes in any more, and then has the room once it is empty. */
const DOOR = "7015006, 0", ROOM = "7015006, 1";
const AGAIN_MS = 15;

/**
 * The same between the copies of the site, by locks of PostgreSQL and not by Redis: what depends on it is who gets into an account. All of a copy's locks are on one connection, so nobody who waits takes one more;
 * but a connection never waits for itself, so within the copy Alone comes first. Nobody waits at a lock there either: it is asked for again and again, as the others here use the same connection.
 */
export class Across {
  private connection: Promise<PoolClient> | null = null;
  constructor(private readonly db: Database) {}

  private get client(): Promise<PoolClient> {
    if (this.connection) return this.connection;
    const next = this.db.pool.connect().then((client) => {
      client.on("error", () => {});
      (client as unknown as Client).once("end", () => { if (this.connection === next) this.connection = null, client.release(true); });
      return client;
    });
    next.catch(() => void (this.connection === next && (this.connection = null)));
    return (this.connection = next);
  }

  private last: Promise<unknown> = Promise.resolve();
  /** One question after another: they share the connection. */
  private ask(client: PoolClient, sql: string) {
    const said = this.last.then(() => client.query<{ got: boolean }>(`SELECT ${sql} AS got`));
    this.last = said.catch(() => {});
    return said;
  }

  private async lock(client: PoolClient, sql: string) {
    while (!(await this.ask(client, sql)).rows[0]!.got) await new Promise((ok) => setTimeout(ok, AGAIN_MS));
  }

  async turn<T>(alone: boolean, work: () => Promise<T>): Promise<T> {
    const client = await this.client, held: string[] = [];
    const take = async (sql: string, back: string) => (await this.lock(client, sql), void held.push(back));
    try {
      if (alone) await take(`pg_try_advisory_lock(${DOOR})`, `pg_advisory_unlock(${DOOR})`), await take(`pg_try_advisory_lock(${ROOM})`, `pg_advisory_unlock(${ROOM})`);
      // Through the door and into the room, and the door is free again: one after the other, as CASE has it.
      else await take(`CASE WHEN pg_try_advisory_lock_shared(${DOOR}) THEN CASE WHEN pg_try_advisory_lock_shared(${ROOM}) THEN pg_advisory_unlock_shared(${DOOR}) ELSE NOT pg_advisory_unlock_shared(${DOOR}) END ELSE false END`, `pg_advisory_unlock_shared(${ROOM})`);
      return await work();
    } finally {
      if (held.length) await this.ask(client, `(${held.join(", ")}) IS NOT NULL`).catch(() => {}); // a connection that ended took them along
    }
  }

  async close() {
    const client = await this.connection?.catch(() => null);
    this.connection = null;
    client?.release(true);
  }
}
