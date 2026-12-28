/**
 * Prints the tables Better Auth needs, from the settings in src/worker/auth.ts:
 *   bun scripts/auth-schema.ts > migrations/0001_accounts.sql
 * After an upgrade that needs more columns, compare and add them in a new migration.
 */
import { Database } from "bun:sqlite";
import { getMigrations } from "better-auth/db/migration";
import { authFor } from "../src/worker/auth";

const env = { DB: new Database(":memory:"), BETTER_AUTH_SECRET: "only-to-read-the-settings-0123456789" } as unknown as Env;
const { compileMigrations } = await getMigrations(authFor(env, "https://example.com").options);
console.log(await compileMigrations());
