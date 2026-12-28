/**
 * Leaves the quizzes made from the questions of Resurse Creștine in the database: bun scripts/ready/load.ts --local | --remote
 * Run by `bun run dev` and `bun run deploy`. It does something only when the quizzes are not the ones it left there last.
 * On the site its own clock then puts them on the shelf, some each hour (src/worker/shelf.ts says why); on this machine they all go in at once.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PUT } from "../../src/worker/shelf";
import { wrangler } from "../wrangler";
import { type Made, collection, compose } from "./compose";

const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;
const mark = (made: Made[]) => new Bun.CryptoHasher("sha256").update(JSON.stringify(made)).digest("hex").slice(0, 16);

/** Some of each theme in every part, so that from the first hour there is something of everything. */
function mixed<T extends { quiz: Made["quiz"] }>(made: T[]): T[] {
  const themes = Map.groupBy(made, (m) => m.quiz.theme);
  return [...themes.values()].flatMap((some) => some.map((m, i) => ({ m, at: (i + 0.5) / some.length }))).sort((a, b) => a.at - b.at).map(({ m }) => m);
}

const PART = 85_000; // one statement may have 100 KB
export function parts(made: Made[]): string[] {
  const all: string[][] = [[]];
  let size = 0;
  for (const { id, quiz, position } of mixed(made.map((m, i) => ({ ...m, position: 100 + i })))) {
    const one = JSON.stringify({ id, position, quiz });
    const bytes = Buffer.byteLength(quote(one));
    if (size + bytes > PART && all.at(-1)!.length) all.push([]), (size = 0);
    all.at(-1)!.push(one);
    size += bytes;
  }
  const ids = made.map((m) => m.id).sort();
  const stretches = Array.from({ length: Math.ceil(ids.length / 200) }, (_, k) => ids.slice(k * 200, (k + 1) * 200));
  return [
    ...all.map((some) => `{"quizzes":[${some.join(",")}]}`),
    ...stretches.map((keep, k) => JSON.stringify({ from: k ? keep[0] : "rc-", to: stretches[k + 1]?.[0] ?? "rc.", keep })), // "." comes right after "-"
  ];
}

/** `now`: puts them on the shelf too, all at once. */
export const sql = (made: Made[], now = false): string => [
  "DELETE FROM ready_part;",
  ...parts(made).map((data, n) => `INSERT INTO ready_part VALUES (${n}, ${quote(data)});`),
  `INSERT INTO site (key, value) VALUES ('ready', ${quote(mark(made))}) ON CONFLICT (key) DO UPDATE SET value = excluded.value;`,
  ...(now ? parts(made).flatMap(() => PUT.map((s) => `${s};`)) : []),
].join("\n");

if (import.meta.main) {
  const remote = process.argv.includes("--remote");
  const run = async (...args: string[]) => {
    const { ok, out } = await wrangler(["d1", "execute", "DB", remote ? "--remote" : "--local", "--yes", "--json", ...args], { quiet: true });
    if (!ok) throw new Error(`The ready quizzes could not be put in the database\n${out}`);
    return out;
  };
  const made = compose(await collection());
  if ((await run("--command", "SELECT value FROM site WHERE key = 'ready'")).includes(`"${mark(made)}"`)) console.log(`The ${made.length} ready quizzes are there already, or on their way in`);
  else {
    const folder = await mkdtemp(join(tmpdir(), "ready-quizzes-"));
    try {
      await Bun.write(join(folder, "ready.sql"), sql(made, !remote));
      await run("--file", join(folder, "ready.sql"));
    } finally {
      await rm(folder, { recursive: true });
    }
    console.log(remote ? `${made.length} ready quizzes are in the database. The site shows some more of them each hour` : `${made.length} ready quizzes put in the database`);
  }
}
