/**
 * Prints the tables Better Auth needs, from the settings in src/worker/auth.ts, as in migrations/0001_accounts.sql: bun scripts/auth-schema.ts
 * After an upgrade that needs more columns, compare, add them in a new migration, and say them in src/db/schema.ts.
 */
import { getMigrations } from "better-auth/db/migration";
import { Database } from "../src/host/db";
import { startPostgres } from "../src/host/testing";
import { authFor } from "../src/worker/auth";

const server = await startPostgres();
const DB = new Database(server.url("postgres"));
const { options } = authFor({ DB, OWNER_EMAIL: "", SITE: "", BETTER_AUTH_SECRET: "only-to-read-the-settings-0123456789" } as unknown as Env, "https://example.com");
const { compileMigrations } = await getMigrations({ ...options, database: DB.pool }); // it writes them only for a database that it asks itself
console.log(await compileMigrations());
await DB.close();
await server.stop();
