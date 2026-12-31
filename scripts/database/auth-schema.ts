/**
 * Prints the tables Better Auth needs, from the settings in src/worker/auth.ts, as in migrations/0001_accounts.sql: bun scripts/database/auth-schema.ts
 * After an upgrade that needs more columns, compare, add them in a new migration, and say them in src/db/schema.ts.
 */
import { getMigrations } from "better-auth/db/migration";
import { Database } from "../../src/host/db";
import { startPostgres } from "../../src/host/testing";
import { authFor } from "../../src/worker/auth";

const server = await startPostgres();
const DB = new Database(server.url("postgres"));
const { compileMigrations } = await getMigrations(authFor({ DB, BETTER_AUTH_SECRET: "only-to-read-the-settings-0123456789" } as Env, "https://example.com").options);
console.log(await compileMigrations());
await DB.close();
await server.stop();
