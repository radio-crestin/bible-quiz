/**
 * What a release is tested with: bun run test:release. The types, the build, and the tests of what a mistake would hurt most: live games, the pages, the host's devices, teams, who sees what,
 * sign-in, the domains, the database's updates, describing a quiz. In parts, side by side, each on a site and a database of its own. Every test there is: bun run test:full.
 */
import { settings, startSite } from "./local/site";

const files = (...names: string[]) => names.map((name) => `tests/${name}.test.ts`);
const PARTS: Record<string, { files: string[]; site: boolean; env?: Record<string, string> }> = {
  ...Object.fromEntries([1, 2, 3, 4].map((n) => [`pages ${n}/4`, { files: files("pages"), site: true, env: { TEST_PART: `${n}/4` } }])),
  "live games": { files: files("live", "hosting", "who"), site: true },
  "sign-in and domains": { files: files("domains", "google", "people", "admin"), site: true },
  "describing a quiz, search": { files: files("wish", "mcp", "verses", "listed"), site: true },
  "rules of a game": { files: files("game", "lobby", "teams", "apart", "alone", "next", "pace", "session", "shown", "look", "sound", "words", "docs", "source"), site: false },
  "the database": { files: ["src/host", ...files("prepare", "tables", "run", "quizzes")], site: false },
};

const only = process.argv.slice(2); // names of parts, to run just those
const parts = Object.entries(PARTS).filter(([name]) => !only.length || only.some((word) => name.includes(word)));
if (!parts.length) throw new Error(`No such part. There are: ${Object.keys(PARTS).join(", ")}`);

const began = Date.now(), seconds = (since = began) => `${Math.round((Date.now() - since) / 1000)} s`;
const run = (cmd: string[], env: Record<string, string | undefined> = process.env) => Bun.spawn(cmd, { env, stdio: ["ignore", "pipe", "pipe"] });
/** What it said is told in one piece: several run at once. */
async function told(title: string, it: ReturnType<typeof run>, since = Date.now()) {
  const [out, err, code] = await Promise.all([new Response(it.stdout).text(), new Response(it.stderr).text(), it.exited]);
  console.log(`\n$ ${title}   # ${code ? `FAILED (${code})` : "passed"}, ${seconds(since)}\n${out}${err}`);
  return code;
}

const before = await Promise.all([told("bun run check", run(["bun", "run", "check"])), told("bunx vite build", run(["bunx", "vite", "build"]))]);
if (before.some(Boolean)) process.exit(1);

// As many at once as the machine gives cores for; the others wait for one to end.
const waiting = [...parts], failed: string[] = [];
await Promise.all(Array.from({ length: Math.max(2, Number(process.env.SF_TEST_WORKERS ?? navigator.hardwareConcurrency)) }, async () => {
  for (let next; (next = waiting.shift()); ) {
    const [name, part] = next, env = { ...(await settings()), ...part.env }, since = Date.now();
    const site = part.site ? await startSite(env, { built: true }) : null;
    if (site) console.log(`${name}: the site ${site.up ? "answers" : "did not start"}, ${seconds(since)}`);
    const code = site?.up === false ? 1 : await told(`${name}: bun test ${part.files.join(" ")}`, run(["bun", "test", ...part.files], { ...env, ...(site && { TEST_STARTED: "1" }) }));
    site?.stop();
    if (code) failed.push(name);
  }
}));
console.log(`\n${parts.length} parts in ${seconds()}. ${failed.length ? `Failed: ${failed.join(", ")}` : "All passed."}`);
process.exit(failed.length ? 1 : 0);
