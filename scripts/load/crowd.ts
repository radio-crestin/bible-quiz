/** Some of the people of the load test, in a process of their own: run.ts starts as many as it needs and tells each what to do. */
import type { Lang } from "../../src/shared/text";
import type { View, Way } from "../../src/shared/protocol";
import { Notes, Phone, type Where, ask, headersOf, now } from "./phone";

/** A game, or the part of a large one that this process has. `lead`: whoever opened it is here. */
export interface Part { way: Way; code?: string; token?: string; quizId: string; seats: number; of: number; lead: boolean; from: string; screens: number }
export interface Orders { join: number; think: [number, number]; pace: number; /** Of the players, how many open the lists of a step, all as soon as they see it. */ ask: number }
export type Told = { t: "site"; at: string[]; origin: string } | { t: "lose" } | { t: "play"; parts: Part[]; orders: Orders } | { t: "drop" } | { t: "noise"; code: string; sockets: number } | { t: "enough" } | { t: "visit"; each: number; seconds: number; searches: number; cookies: string[]; words: string[] } | { t: "report" };
export type Said = { t: "ready" } | { t: "joined"; n: number } | { t: "ended"; what: "play" | "visit" } | { t: "report"; times: Notes["times"]; wrong: Notes["wrong"]; stories: Notes["stories"]; steps: [string, number][]; pressed: [string, number][]; lag: number };

let site = { at: [] as string[], origin: "" }, notes = new Notes(), phones: Phone[] = [], lag = 0;
let steps: [string, number][] = [], pressed: [string, number][] = [];
const tell = (m: Said) => process.send!(m);
const between = (a: number, b: number) => a + Math.random() * (b - a);
const one = <T>(some: readonly T[]) => some[Math.floor(Math.random() * some.length)]!;
/** Each time it is another copy of the site, where there are several: as whoever leads people to them online does it. */
const where = (from: string) => (): Where => ({ at: one(site.at), origin: site.origin, from });
const until = async (done: () => boolean, ms: number) => { for (const end = now() + ms; !done(); await Bun.sleep(20)) if (now() > end) return false; return true; };

setInterval(((last) => () => { const t = now(); lag = Math.max(lag, t - last - 100); last = t; })(now()), 100);

/** A person opens the link of a game: the page, then its place. */
async function arrive(part: Part, lang: Lang, joined: () => void, first: boolean): Promise<Phone | null> {
  const at = where(part.from), began = now();
  let { code } = part, key: string | undefined;
  try {
    // By the link, or half of them by the home page, which asks for its list first.
    const home = !code || Math.random() < 0.5;
    const page = await ask(at(), "GET", home ? "/" : `/${code}`, undefined, { "accept-language": lang });
    if (page.status !== 200) notes.bad(`page: ${page.status}`);
    await Promise.all(["me", ...(home ? ["source", "subjects", "order?sort=mixed&count=24"] : [])].map(async (path) => {
      const { status } = await ask(at(), "GET", `/-/${path}`);
      if (status !== 200) notes.bad(`arriving, ${path}: ${status}`);
    }));
    if (part.way === "online") {
      const mine = await ask<{ key: string }>(at(), "POST", "/-/results/key", { quizId: part.quizId });
      key = mine.body.key;
      const met = await ask<{ code: string }>(at(), "POST", "/-/online", { quizId: part.quizId });
      if (met.status !== 200) return notes.bad(`online: ${met.status}`), null;
      code = met.body.code;
    } else {
      const game = await ask(at(), "GET", `/-/games/${code}`);
      if (game.status !== 200) return notes.bad(`the game's code: ${game.status}`), null;
    }
  } catch (error) {
    return notes.bad(`arriving: ${(error as Error).name}`), null;
  }
  const alone = part.way === "alone", leads = alone || (part.way === "friends" && first); // whoever opened it is one of them
  const phone = new Phone(at, code!, "player", notes, leads ? part.token : undefined, lang);
  phones.push(phone);
  let asked = false, here = false, ready = false, planned = -1;
  phone.onView = (view, before) => {
    if (!view.me && !asked && !alone) (asked = true), phone.say({ t: "join", name: `${one(NAMES)} ${Math.floor(Math.random() * 1e9)}`, key });
    if (view.me && !here) (here = true), notes.time("join", now() - began), joined();
    if (!view.me) return;
    step(part, view, before);
    if (before && before.phase !== view.phase && !alone && Math.random() < orders.ask) {
      if (view.phase === "reveal") phone.ask("whoChose");
      if (view.phase === "open") phone.ask("places");
    }
    if (view.phase === "lobby" && view.way === "online" && !ready && view.players >= part.of) (ready = true), phone.say({ t: "ready" });
    if (view.phase === "open" && planned !== view.index && view.me.choice === null) {
      planned = view.index;
      const options = view.slide!.options!.length;
      const choice = view.slide!.many ? [0, 1] : [Math.floor(Math.random() * options)], { index } = view;
      const tap = () => {
        const seen = phone.view;
        if (seen?.phase !== "open" || seen.index !== index) return;
        // The page takes no answer before the question opens, which a restart puts off.
        if (seen.opensAt > Date.now()) return void setTimeout(tap, seen.opensAt - Date.now() + 200);
        phone.answer(choice);
      };
      setTimeout(tap, Math.max(0, view.opensAt - Date.now()) + between(...orders.think));
    }
  };
  phone.open();
  return phone;
}
const NAMES = ["Ana", "Ioan", "Maria", "Ștefan", "Ruth", "Daniel", "Elena", "Pavel", "Lidia", "Timotei"];

/** When each phone saw each step, to be laid beside when the host pressed, which may have been in another process. */
function step(part: Part, view: View, before: View | null) {
  if (!before || (before.phase === view.phase && before.index === view.index)) return;
  if (part.way === "hall") steps.push([`${view.code} ${before.index} ${before.phase}`, now()]); // by what it left
  if (view.phase === "open" && before.phase === "ready" && before.opensAt) notes.time("opens", Math.max(0, now() - before.opensAt)); // by the clock, 0.4 s before anybody may answer
}

let orders: Orders = { join: 0, think: [0, 0], pace: 0, ask: 0 };
async function play(part: Part, joined: () => void) {
  const mine: Phone[] = [];
  let host: Phone | null = null;
  if (part.way === "hall" && part.lead) {
    host = new Phone(where(part.from), part.code!, "host", notes, part.token);
    phones.push(host);
    host.open();
    for (let i = 0; i < part.screens; i++) { const screen = new Phone(where(part.from), part.code!, "screen", notes); phones.push(screen); screen.open(); mine.push(screen); }
  }
  const people = await Promise.all(Array.from({ length: part.seats }, async (_, i) => {
    // Whoever opened a game among friends is there before the others.
    await Bun.sleep(part.way === "friends" && !i ? 0 : between(0, orders.join));
    return arrive(part, Math.random() < 0.9 ? "ro" : "en", joined, !i);
  }));
  for (const p of people) if (p) mine.push(p);
  const leader = host ?? (part.way === "friends" ? mine[0]! : null);
  if (leader) {
    if (!(await until(() => (leader.view?.players ?? 0) >= part.of, orders.join + 60_000))) notes.bad("not everyone came in");
    if (host) host.say({ t: "auto", on: false });
    const press = (phase: View["phase"], index: number) => {
      const { view } = leader;
      if (!view || view.phase !== phase || view.index !== index) return; // it went on meanwhile
      if (host) pressed.push([`${view.code} ${index} ${phase}`, now()]);
      leader.say({ t: "next", phase, index });
    };
    let last = "";
    for (;;) {
      const { view } = leader;
      if (leader.over || view?.phase === "podium") break; // over: also when the time of the test is
      const at = `${view?.phase} ${view?.index}`;
      if (at !== last) last = ""; // after a copy was killed the game may be a moment earlier than it was, and come to the same step again
      // A question shows by itself and closes when all have answered, or at its end.
      if (view && at !== last && (host ? ["lobby", "info", "reveal", "board"].includes(view.phase) || (view.phase === "ready" && !view.opensAt) : view.phase === "lobby")) {
        await Bun.sleep(orders.pace);
        press(view.phase, view.index);
        // One that went missing with the connection is pressed again.
        if (await until(() => `${leader.view?.phase} ${leader.view?.index}` !== at, 3000)) last = at;
      } else await Bun.sleep(20);
    }
  }
  for (const phone of mine) if (!(await until(() => phone.over || phone.view?.phase === "podium", 15 * 60_000))) notes.bad("never saw the end");
  await Bun.sleep(1000);
  for (const phone of mine) if (phone.role === "player" && !phone.over) notes.time("reached the end", 1);
  for (const phone of [...mine, ...(host ? [host] : [])]) phone.close();
}

/** People who look at the home page's list and search in it. Each does what src/client/find.tsx does. */
async function visit(cookie: string | undefined, searches: number, words: string[]) {
  const at = where(`10.${one([1, 2, 3])}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`)(), more = cookie ? { cookie } : undefined;
  const get = async (what: string, path: string) => {
    const from = now();
    try {
      const { status } = await ask(at, "GET", path, undefined, more);
      if (status === 200) notes.time(what, now() - from);
      else notes.bad(`${what}: ${status}`);
    } catch (error) {
      notes.bad(`${what}: ${(error as Error).name}`);
    }
  };
  await get("the page", "/");
  await Promise.all([get("account", "/-/me"), get("subjects", "/-/subjects"), get("the list", "/-/order?sort=mixed&count=24")]);
  if (Math.random() < 0.3) await get("the list", `/-/order?sort=${one(["played", "hardest", "mixed"])}&theme=${one(["people", "events", "topics", "books"])}&count=24`);
  if (Math.random() >= searches) return;
  const word = one(words);
  for (const typed of [word.slice(0, 3), word]) await Bun.sleep(between(200, 600)), await get("search", `/-/order?sort=${Math.random() < 0.8 ? "mixed" : "played"}&count=24&search=${encodeURIComponent(typed)}`);
}

/** A stranger who has a game's code: from one address, they join it, leave and join again without end, by so many sockets at once. */
let noisy = false;
async function noise(code: string) {
  const at = where("10.66.6.6")(), headers = headersOf(at) as unknown as string[];
  while (noisy) {
    const ws = new WebSocket(`${at.at.replace("http", "ws")}/-/games/${code}/ws`, { headers } as unknown as string[]);
    const done = await new Promise<string>((ok) => {
      const say = (m: object) => ws.send(JSON.stringify(m));
      let asked = false;
      ws.onopen = () => say({ t: "hello", role: "player" });
      ws.onmessage = ({ data }) => {
        const m = JSON.parse(String(data));
        if (m.t === "view" && !asked) (asked = true), say({ t: "join", name: `x${Math.floor(Math.random() * 1e9)}` });
        if (m.t === "joined") say({ t: "leave" });
      };
      ws.onclose = ({ code: why }) => ok(why === 4003 ? "came and left" : "turned away");
    });
    if (done === "came and left") notes.time(done, 1);
    else await Bun.sleep(200);
  }
}

process.on("message", async (m: Told) => {
  if (m.t === "site") site = m;
  if (m.t === "lose") Phone.mayLose = true;
  if (m.t === "play") {
    Phone.mayLose = false;
    ({ orders } = m);
    let n = 0;
    const joined = () => tell({ t: "joined", n: ++n });
    await Promise.all(m.parts.map((part) => play(part, joined)));
    phones = [];
    noisy = false;
    tell({ t: "ended", what: "play" });
  }
  if (m.t === "enough") for (const phone of phones) phone.give();
  if (m.t === "noise") (noisy = true), Array.from({ length: m.sockets }, () => void noise(m.code));
  if (m.t === "drop") for (const phone of phones) phone.drop();
  if (m.t === "visit") {
    const all: Promise<void>[] = [];
    for (const end = now() + m.seconds * 1000; now() < end; await Bun.sleep(-Math.log(1 - Math.random()) * m.each)) all.push(visit(Math.random() < 0.2 ? one(m.cookies) : undefined, m.searches, m.words));
    await Promise.all(all);
    tell({ t: "ended", what: "visit" });
  }
  if (m.t === "report") {
    tell({ t: "report", ...notes, steps, pressed, lag });
    [notes, steps, pressed, lag] = [new Notes(), [], [], 0];
  }
});
tell({ t: "ready" });
