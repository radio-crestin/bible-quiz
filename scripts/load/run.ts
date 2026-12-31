/**
 * Very many people at once, on a copy of the site with the limits it has online: bun run load [--people 1000] [--only play,halls,lost,restart,kill,redis,full,noise,list] [--away 60] [--more 2000,4000] [--questions 3] [--copies 1] [--image <one>] [--profile <folder>] [--limit <seconds>] [--cpus 2] [--memory 10]
 * They come in, answer, and see the end; then all of them lose their connection at once, and the site starts again under them; then others only look through the list
 * and search. --more: with so many people, one after another, to see where it ends. Each answer, point and place is checked. --questions: in each game, 0 for whole quizzes. --cpus: how many processors the site may use, to see what more would bring.
 * --copies: so many copies of the site, with a Redis between them, and each person at any of them. Then the site "starts again" one copy after another, and with "kill" one of them ends without a word. With "redis" Redis ends in the middle of the games and stays away for --away seconds, while others come and play; with "full" it is full, and throws away old keys or refuses new ones.
 * --memory: it stops by itself once all of it, the people too, takes so many GB of this machine.
 * It takes some minutes, needs Docker, and writes a table and a JSON file. It never asks any other site: it starts its own copy (copy.ts). For a real site, a hall that behaves well: scripts/hall.ts.
 */
import { readFileSync } from "node:fs";
import { hostname, loadavg } from "node:os";
import type { Way } from "../../src/shared/protocol";
import { Copy, LIMITS, ORIGIN, type Use } from "./copy";
import type { Part, Said, Told } from "./crowd";
import { ask, now } from "./phone";

const said = (name: string) => { const i = Bun.argv.indexOf(`--${name}`); return i < 0 ? undefined : Bun.argv[i + 1]; };
const people = Number(said("people") ?? 1000), more = (said("more") ?? "").split(",").filter(Boolean).map(Number);
const only = said("only")?.split(","), wants = (stage: string) => !only || only.includes(stage);
const questions = Number(said("questions") ?? 3);
const file = said("out") ?? ".local/load.json";
const HALL = 500; // the most players of one game: MAX_PLAYERS in src/worker/game.ts
const PROCESSES = Number(said("processes") ?? 12), COPIES = Number(said("copies") ?? 1), MEMORY = 1000 * Number(said("memory") ?? 10);

interface Row { stage: string; what: string; n: number; half: number; slow: number; worst: number }
interface Stage { stage: string; people: number; games: number; seconds: number; ends: number; wrong: Record<string, number>; stories: Record<string, string>; rows: Row[]; use: Record<string, Use>; lag: number; load: number[]; memory: number; own: number; away?: number; unheard?: number }

// ---------------------------------------------------------------- the processes with the people
type Child = { proc: Bun.Subprocess; tell(m: Told): void; next<T extends Said["t"]>(t: T, what?: string): Promise<Extract<Said, { t: T }>>; joined: number };
function crowd(): Child {
  const waiting: { t: string; what?: string; ok: (m: any) => void }[] = [], early: Said[] = [];
  const fits = (m: Said, t: string, what?: string) => m.t === t && (what === undefined || (m as { what?: string }).what === what);
  const child: Child = {
    joined: 0,
    proc: Bun.spawn(["bun", `${import.meta.dir}/crowd.ts`], {
      stdio: ["ignore", "inherit", "inherit"],
      ipc(m: Said) {
        if (m.t === "joined") return void (child.joined = m.n);
        const i = waiting.findIndex((w) => fits(m, w.t, w.what));
        if (i < 0) early.push(m);
        else waiting.splice(i, 1)[0]!.ok(m);
      },
    }),
    tell: (m) => child.proc.send(m),
    next: (t, what) => {
      const i = early.findIndex((m) => fits(m, t, what));
      return i < 0 ? new Promise((ok) => waiting.push({ t, what, ok })) : Promise.resolve(early.splice(i, 1)[0] as never);
    },
  };
  return child;
}

// ---------------------------------------------------------------- the games
let asked = 0;
/** Another home for each small game; all the halls are in one building, on one Wi-Fi. */
const BUILDING = "10.99.0.1";
const address = () => `10.${100 + ((++asked >> 16) & 63)}.${(asked >> 8) & 255}.${asked & 255}`;
let turn = 0, hall = ""; // the code of the last large one
const nextQuiz = () => quizzes[(turn = (turn + 7) % quizzes.length)]!;

/** So many people: halls of 500, and the rest at home and in small groups, in each way that a game can be played. */
function groups(count: number, halls: number, size: number): { way: Way; seats: number; screens: number }[] {
  const all: { way: Way; seats: number; screens: number }[] = Array.from({ length: halls }, () => ({ way: "hall", seats: size, screens: 1 }));
  for (let left = count - halls * size, i = 0; left > 0; i++) {
    const [way, seats] = ([["hall", 12], ["friends", 5], ["online", 4], ["alone", 1], ["friends", 8], ["hall", 25]] as const)[i % 6]!;
    all.push({ way, seats: Math.min(seats, left), screens: Number(way === "hall") });
    left -= seats;
  }
  return all;
}

async function stage(name: string, count: number, halls: number, during?: (joined: () => number) => Promise<number | void>, visits = 3, size = HALL) {
  const watch = copy.watch(), began = now(), many = groups(count, halls, size);
  console.log(`\n${name}: ${count} people in ${many.length} games…`);
  const wrong: Record<string, number> = {}, opened: number[] = [];
  const parts: Part[][] = children.map(() => []);
  let to = 0;
  await Promise.all(many.map(async ({ way, seats, screens }) => {
    const from = seats === size && count <= 2 * HALL ? BUILDING : address(), quizId = nextQuiz();
    let game: { code?: string; token?: string } = {};
    if (way !== "online") {
      const asks = now();
      const made = await ask<{ code: string; token: string }>({ at: copy.at, origin: ORIGIN, from }, "POST", "/-/games", { quizId, friends: way === "friends", alone: way === "alone" }).catch((e: Error) => ({ status: e.name, body: {} }));
      if (made.status !== 201) return void (wrong[`no game: ${made.status}`] = (wrong[`no game: ${made.status}`] ?? 0) + 1);
      opened.push(now() - asks);
      game = made.body;
      if (seats === size) hall = game.code!;
    }
    const split = seats > 50 ? children.length : 1;
    for (let i = 0; i < split; i++) parts[to++ % parts.length]!.push({ way, ...game, quizId, seats: Math.floor(seats / split) + Number(i < seats % split), of: seats, lead: !i, from, screens });
  }));
  for (const [i, child] of children.entries()) child.joined = 0, child.tell({ t: "play", parts: parts[i]!, orders: { join: Math.min(20_000, count * 10), think: [500, 4000], pace: 1000, ask: halls * HALL === count ? 1 : 0.2 } });
  let over = false;
  const looking = (async () => { while (!over && visits) children[0]!.tell({ t: "visit", each: 1000 / visits, seconds: 5, searches: 0.4, cookies, words }), await children[0]!.next("ended", "visit"); })();
  const away = await during?.(() => children.reduce((n, c) => n + c.joined, 0));
  const limit = setTimeout(() => { for (const c of children) c.tell({ t: "enough" }); }, 1000 * Number(said("limit") ?? 60 + 40 * (questions || 12)));
  await Promise.all(children.map((c) => c.next("ended", "play")));
  clearTimeout(limit);
  over = true;
  await looking;
  return finish(name, count, many.length, began, watch, wrong, { "open a game": opened }, away ?? undefined);
}

async function finish(name: string, count: number, games: number, began: number, watch: ReturnType<Copy["watch"]>, wrong: Record<string, number>, times: Record<string, number[]>, away?: number) {
  for (const c of children) c.tell({ t: "report" });
  const reports = await Promise.all(children.map((c) => c.next("report"))), { use, lag } = await watch.end();
  const stories: Record<string, string> = {}, pressed = new Map(reports.flatMap((r) => r.pressed));
  times["next step"] = reports.flatMap((r) => r.steps.flatMap(([at, when]) => (pressed.has(at) ? [Math.max(0, when - pressed.get(at)!)] : [])));
  for (const r of reports) {
    for (const [what, ms] of Object.entries(r.times)) (times[what] ??= []).push(...ms);
    for (const [what, n] of Object.entries(r.wrong)) wrong[what] = (wrong[what] ?? 0) + n;
    Object.assign(stories, r.stories);
  }
  const ends = times["reached the end"]?.length ?? 0;
  delete times["reached the end"];
  if (times["came and left"]) console.log(`The stranger came and left ${times["came and left"].length} times.`);
  const rows = ORDER.filter((what) => times[what]?.length).map((what): Row => {
    const all = times[what]!.sort((a, b) => a - b), at = (share: number) => Math.round(all[Math.ceil((all.length - 1) * share)]!);
    return { stage: name, what, n: all.length, half: at(0.5), slow: at(0.99), worst: at(1) };
  });
  const done: Stage = { stage: name, people: count, games, seconds: Math.round((now() - began) / 1000), ends, wrong, stories, rows, use, lag, load: loadavg().map((n) => Math.round(n)), memory: Math.round(mostMemory), own: Math.round(Math.max(...reports.map((r) => r.lag))), away };
  if (count && ends < count) wrong["did not reach the end"] = count - ends;
  // Whoever opens the site in those seconds finds nobody there: that is what a restart is.
  if (away) for (const what of Object.keys(wrong)) if (what.endsWith(": TypeError")) (done.unheard = (done.unheard ?? 0) + wrong[what]!), delete wrong[what];
  const stopped = await copy.stopped();
  if (stopped) wrong[`the site stopped: ${stopped}`] = 1;
  stages.push(done);
  show(done);
}
const ORDER = ["open a game", "join", "answer", "next step", "opens", "chosen", "places", "back", "the page", "account", "subjects", "the list", "search"];

/** What all copies of the site take together. */
const sites = (use: Stage["use"]) => Object.entries(use).filter(([who]) => who.startsWith("site"));
const share = (u: Use) => `${Math.round((100 * u.cpu) / Math.max(1, u.seconds))}% of a processor (most ${Math.round(100 * u.cpuMost)}%), ${Math.round(u.memoryMost)} MB, held up ${u.heldUp.toFixed(1)} s`;
function show({ rows, use, lag, load, memory, seconds, ends, people, wrong, stories, own, away, unheard = 0 }: Stage) {
  console.table(rows.map(({ what, n, half, slow, worst }) => ({ what, times: n, "half within, ms": half, "99 of 100 within": slow, slowest: worst })));
  for (const [who, one] of Object.entries(use)) console.log(`${who}: ${share(one)}`);
  if (COPIES > 1) console.log(`all copies: ${Math.round(sites(use).reduce((sum, [, u]) => sum + (100 * u.cpu) / Math.max(1, u.seconds), 0))}% of a processor`);
  console.log(`the site's longest pause ${lag} ms; this machine, ${hostname()}: load ${load.join(", ")}; all of the test took at most ${memory} MB so far`);
  console.log(`${seconds} s${people ? `, ${ends} of ${people} saw the end` : ""}${away ? `, ${COPIES > 1 ? "a copy" : "the site"} was away for ${away.toFixed(1)} s, when ${unheard} requests of visitors had no answer` : ""}; the test's own longest pause ${own} ms`);
  console.log(Object.keys(wrong).length ? `WRONG: ${JSON.stringify(wrong)}` : "Nothing went wrong.");
  for (const [what, story] of Object.entries(stories)) console.log(`  the first "${what}":\n    ${story}`);
}

// ---------------------------------------------------------------- the whole of it
const stages: Stage[] = [];
let children: Child[] = [];
const clean = async () => { for (const c of children) c.proc.kill("SIGKILL"); await Copy.remove(); };
/** This machine has others on it: past MEMORY all of it ends at once. */
let mostMemory = 0;
const weigh = () => {
  const people = [process.pid, ...children.map((c) => c.proc.pid)].reduce((sum, pid) => { try { return sum + (Number(readFileSync(`/proc/${pid}/statm`, "utf8").split(" ")[1]) * 4096) / 1e6; } catch { return sum; } }, 0);
  const now = people + (started?.memory() ?? 0);
  mostMemory = Math.max(mostMemory, now);
  if (now > MEMORY) console.error(`\nSTOPPED: all of the test takes ${Math.round(now)} MB, more than --memory allows`), void clean().then(() => process.exit(2));
};
let started: Copy | null = null;
setInterval(weigh, 1000).unref();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void clean().then(() => process.exit(1)));
LIMITS.site.cpus = Number(said("cpus") ?? LIMITS.site.cpus);
console.log(`${hostname()}, load ${loadavg().map((n) => n.toFixed(1)).join(", ")}: ${COPIES === 1 ? "one copy" : `${COPIES} copies`} of the site`);
const copy = (started = await Copy.start(said("image"), questions, said("profile"), COPIES));
/** What people look for: the subjects, and words of the questions, some of which are in nearly every quiz. */
const words = (await copy.sql(`SELECT DISTINCT word FROM (SELECT about::json ->> 'ro' AS word FROM quiz WHERE public = 1 UNION ALL
  (SELECT regexp_split_to_table(slide -> 'text' ->> 'ro', '[^[:alpha:]]+') FROM (SELECT data FROM quiz WHERE public = 1 ORDER BY id LIMIT 100) some_of, json_array_elements(data::json -> 'slides') slide)) said WHERE length(word) BETWEEN 4 AND 30 ORDER BY word`)).split("\n");
const quizzes = (await copy.sql(questions ? "SELECT id FROM quiz WHERE id LIKE 'load-%' ORDER BY id" : "SELECT id FROM quiz WHERE questions BETWEEN 8 AND 12 ORDER BY id")).split("\n");
children = Array.from({ length: PROCESSES }, crowd);
let failed = true;
const cookies: string[] = [];
const tellAll = () => { for (const c of children) c.tell({ t: "site", at: copy.all, origin: ORIGIN }); };
try {
  await Promise.all(children.map((c) => c.next("ready")));
  tellAll();
  // Some of those who look at the list have an account.
  for (let i = 0; i < 20; i++) {
    const { status, headers } = await ask({ at: copy.at, origin: ORIGIN, from: `10.90.0.${i}` }, "POST", "/api/auth/sign-up/email", { name: "Ana", email: `ana${i}@example.com`, password: "a-long-password-1" });
    if (status !== 200) throw new Error(`no account: ${status}`);
    cookies.push(headers.getSetCookie().map((c) => c.split(";")[0]).join("; "));
  }
  const settled = async (joined: () => number, share = 0.98) => { for (const end = now() + 120_000; joined() < people * share && now() < end;) await Bun.sleep(100); };
  if (wants("play")) await stage("usual", people, Math.floor(people / 2 / HALL));
  if (wants("halls")) await stage("only games of 500", people, Math.floor(people / HALL));
  if (wants("lost"))
    await stage("all lose their connection at once", people, Math.floor(people / 2 / HALL), async (joined) => {
      await settled(joined);
      await Bun.sleep(5000 + Math.random() * 10_000);
      for (const c of children) c.tell({ t: "drop" });
    });
  if (wants("restart"))
    await stage("the site starts again", people, Math.floor(people / 2 / HALL), async (joined) => {
      await settled(joined);
      await Bun.sleep(5000 + Math.random() * 10_000);
      return copy.restart(tellAll);
    });
  if (wants("kill") && COPIES > 1)
    await stage("a copy ends without a word", people, Math.floor(people / 2 / HALL), async (joined) => {
      await settled(joined);
      await Bun.sleep(5000 + Math.random() * 5000);
      for (const c of children) c.tell({ t: "lose" });
      await copy.kill(tellAll);
      return 2;
    });
  if (wants("redis") && COPIES > 1) {
    const some = Math.floor(people / 2 / HALL), lose = () => { for (const c of children) c.tell({ t: "lose" }); }, away = 1000 * Number(said("away") ?? 60);
    let gone = 0;
    await stage("Redis ends in the middle of the games", people, some, async (joined) => {
      await settled(joined);
      lose();
      await copy.redisGoes();
      gone = now();
    });
    while (now() - gone < away) await stage(`Redis is away since ${Math.round((now() - gone) / 1000)} s`, people, some, async () => lose());
    await stage("Redis comes back in the middle of the games", people, some, async (joined) => {
      lose();
      await settled(joined);
      console.log(`Redis was away for ${Math.round((now() - gone) / 1000)} s`);
      await copy.redisComes();
    });
    await stage("and after that", people, some);
  }
  if (wants("full") && COPIES > 1) for (const policy of ["allkeys-lru", "noeviction"] as const) {
    let over = false;
    const filling = (async () => { let last = ""; while (!over) last = await copy.redisFull(policy), await Bun.sleep(500); return last; })();
    await stage(`Redis is full, ${policy}`, people, Math.floor(people / 2 / HALL));
    over = true;
    console.log(await filling);
  }
  if (wants("noise"))
    await stage("a stranger joins and leaves without end", people, 1, async (joined) => {
      await settled(joined);
      children[0]!.tell({ t: "noise", code: hall, sockets: 20 });
    }, 3, HALL - 30); // with room for them
  if (wants("list")) for (const each of [20, 60]) {
    const watch = copy.watch(), began = now();
    console.log(`\n${each} people a second open the home page, half of them search…`);
    for (const c of children) c.tell({ t: "visit", each: (1000 * children.length) / each, seconds: 10, searches: 0.5, cookies, words });
    await Promise.all(children.map((c) => c.next("ended", "visit")));
    await finish(`home page, ${each} a second`, 0, 0, began, watch, {}, {});
  }
  for (const count of more) await stage(`${count} people`, count, Math.floor(count / 2 / HALL));
  if (more.length && !said("profile")) await stage("and after that", 200, 0); // it is well again by itself
  if (said("profile")) await copy.halt();
  const errors = await copy.logs();
  if (errors) console.log(`\nThe site's own errors:\n${errors.slice(0, 4000)}`);
  await Bun.write(file, JSON.stringify({ at: new Date().toISOString(), machine: hostname(), copies: COPIES, image: said("image") ?? "this code", limits: LIMITS, stages, errors: errors.slice(0, 20_000) }, null, 1));
  console.log(`\nAll of it: ${file}`);
  failed = stages.some((s) => Object.keys(s.wrong).length && !more.includes(s.people));
} finally {
  await clean();
}
process.exit(failed ? 1 : 0);
