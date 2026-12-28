/**
 * Puts the page on versete-biblice.ro: bun home/deploy.ts. Needs `bunx wrangler login` in the Cloudflare account that has the domain.
 * It starts only once the quiz's address works, and compares what the API answers before and after: one difference, or a check that fails, and the page comes off again.
 * --remove: takes the page off; versete-biblice.ro opens the API's documentation again, as before.
 */
const SITE = "https://versete-biblice.ro";
const QUIZ = "https://concurs.versete-biblice.ro";
const WRANGLER = ["bunx", "wrangler@4.177.0"];
const CONFIG = ["--config", `${import.meta.dir}/wrangler.jsonc`];

/** The API's addresses, one of each kind; the last three are its own answers next to ours. */
const API = [
  "/api/docs", "/api/doc", "/api/swagger", "/llms.txt", "/robots.txt", "/publica", "/api/v1/mcp",
  "/api/v1/bible/translations", "/api/v1/bible/vdcc/reference?reference=ioan%203:16",
  "/api/v1/bible/vdcc/passage?book=john&chapter=3&verse=16&endVerse=18",
  "/api/v1/bible/quotes?bibleTranslationSlug=vdcc", "/api/v1/bible/daily-verse?bibleTranslationSlug=vdcc&date=2025-11-05",
  "/api", "/home", "/no-such-page",
];

const get = (url: string) => fetch(url, { redirect: "manual", signal: AbortSignal.timeout(30_000) });

async function answers(): Promise<Map<string, string>> {
  return new Map(await Promise.all(API.map(async (path) => {
    const r = await get(SITE + path);
    const body = new Bun.CryptoHasher("sha256").update(await r.arrayBuffer()).digest("hex").slice(0, 12);
    return [path, [r.status, r.headers.get("content-type"), r.headers.get("location"), body].join(" ")] as const;
  })));
}
const differences = (a: Map<string, string>, b: Map<string, string>) => API.filter((path) => a.get(path) !== b.get(path)).map((path) => `${path}\n  before: ${a.get(path)}\n  now:    ${b.get(path)}`);

async function wrangler(...args: string[]) {
  const code = await Bun.spawn([...WRANGLER, ...args, ...CONFIG], { env: { ...process.env, WRANGLER_SEND_METRICS: "false" }, stdio: ["ignore", "inherit", "inherit"] }).exited;
  if (code) throw new Error(`wrangler ${args[0]} failed`);
}

/** A change reaches Cloudflare's machines within seconds, not at once: asks again for up to a minute. */
async function until(what: () => Promise<boolean>): Promise<boolean> {
  for (const end = Date.now() + 60_000; Date.now() < end; await Bun.sleep(3000)) if (await what().catch(() => false)) return true;
  return false;
}
const isOurs = async () => (await (await get(SITE + "/")).text()).includes("concurs.versete-biblice.ro");
const isBefore = async () => (await get(SITE + "/")).headers.get("location")?.endsWith("/api/docs") ?? false;

async function remove() {
  // A failed delete says nothing by itself (perhaps there was no page yet): what the address opens decides.
  const failure = await wrangler("delete", "--force").then(() => "", (error: Error) => ` (${error.message})`);
  if (!(await until(isBefore))) throw new Error(`${SITE} is not back as it was${failure}: in Cloudflare's dashboard, delete the Worker versete-biblice-home and its two routes.`);
  console.log(`The page is off: ${SITE} opens the API's documentation again.`);
}

if (import.meta.main) {
  if (Bun.argv.includes("--remove")) {
    await remove();
    process.exit();
  }
  const quiz = await get(`${QUIZ}/api/tools`).then((r) => r.json() as Promise<{ name: string }[]>).catch(() => []);
  if (!Array.isArray(quiz) || !quiz.some((tool) => tool.name === "list_quizzes")) throw new Error(`${QUIZ} does not answer as the quiz yet. Nothing was changed.`);

  const before = await answers();
  const unsteady = differences(before, await answers());
  if (unsteady.length) throw new Error(`The API's answers change by themselves, so they can't be compared. Nothing was changed.\n${unsteady.join("\n")}`);

  // From here on, whatever goes wrong takes the page off: a comparison that could not be made counts as a difference.
  try {
    await wrangler("deploy");
    if (!(await until(isOurs))) throw new Error("The page did not show up.");
    const changed = differences(before, await answers());
    if (changed.length) throw new Error(`The API answered differently:\n${changed.join("\n")}`);
  } catch (error) {
    console.error(`\n${error}\nTaking the page off again.`);
    await remove();
    process.exit(1);
  }
  console.log(`\n${SITE} shows the page; all ${API.length} API addresses answer as before.`);
}
