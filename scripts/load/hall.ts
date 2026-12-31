/**
 * A whole hall at once, on a real site: bun scripts/load/hall.ts https://quiz.example.org [--players 500] [--games 20] [--in 8] [--flood 0]
 * One game with so many phones and, at the same time, smaller ones with 8 each (--in), all played to the end. It says how long after
 * the host's press each phone showed the next step, and who lost their connection. --flood: so many games full of sockets that only make noise.
 */
import { READY, Seat } from "../../tests/support";

const site = Bun.argv[2]!;
const option = (name: string, usual: number) => (Bun.argv.includes(`--${name}`) ? Number(Bun.argv[Bun.argv.indexOf(`--${name}`) + 1]) : usual);
const [players, games, small, flood, pace] = [option("players", 500), option("games", 20), option("in", 8), option("flood", 0), option("pace", 0)];
const local = /127\.0\.0\.1|localhost/.test(site);

let asked = 0;
async function game(): Promise<{ code: string; token: string }> {
  // From one address a site gives 20 games a minute. On this machine each may say that it comes from another.
  const headers = { origin: site, "content-type": "application/json", ...(local && { "cf-connecting-ip": `10.9.8.${++asked}` }) };
  for (;;) {
    const answer = await fetch(`${site}/-/games`, { method: "POST", headers, body: JSON.stringify({ quizId: READY }) });
    if (answer.ok) return answer.json() as Promise<{ code: string; token: string }>;
    if (answer.status !== 429) throw new Error(`no game: ${answer.status}`);
    await Bun.sleep(5000);
  }
}
const lost: number[] = [];
let ended = false;
async function join(code: string, count: number) {
  const seats: Seat[] = [];
  while (seats.length < count) seats.push(...(await Promise.all(Array.from({ length: Math.min(50, count - seats.length) }, () => Seat.player(code, {}, site)))));
  return seats;
}
const waits: number[] = [];
/** Leads a game from its lobby to the podium, and notes how long each phone waited for each step. */
async function play({ code, token }: { code: string; token: string }, seats: Seat[]) {
  const host = await Seat.open(code, { role: "host", token }, site);
  await host.until((s) => s.view !== null);
  host.say({ t: "auto", on: false });
  await host.until((s) => s.view!.auto === false);
  while (host.view!.phase !== "podium") {
    const { phase, index } = host.view!;
    if (phase === "open") {
      await Bun.sleep(Math.max(0, host.view!.opensAt - host.view!.now) + 50);
      for (const seat of seats) setTimeout(() => seat.answer(Math.floor(Math.random() * 4)), Math.random() * 800);
      await host.until((s) => s.view!.phase !== "open", 30_000); // it closes when everyone has answered
    } else {
      const from = performance.now();
      host.next();
      await Promise.all([host, ...seats].map(async (seat) => {
        await seat.until((s) => s.view!.phase !== phase || s.view!.index !== index, 30_000);
        if (seat !== host) waits.push(performance.now() - from);
      }));
    }
    if (pace) await Bun.sleep(pace);
  }
  await Promise.all(seats.map((s) => s.phase("podium")));
  return host;
}
/** Sockets that never join, each asking for the time as often as the site lets it. */
async function noise(code: string) {
  const seats: Seat[] = [];
  while (seats.length < 590) seats.push(...(await Promise.all(Array.from({ length: 59 }, () => Seat.open(code, { role: "player" }, site)))));
  while (!ended) {
    for (const seat of seats) if (seat.closed === null) seat.say({ t: "clock", c: 0 });
    await Bun.sleep(205);
  }
}

const began = performance.now();
const all = [await game(), ...(await Promise.all(Array.from({ length: games }, game)))];
for (let i = 0; i < flood; i++) void noise((await game()).code);
if (flood) await Bun.sleep(3000);
const halls = await Promise.all(all.map(({ code }, i) => join(code, i ? small : players)));
for (const seats of halls) for (const seat of seats) void seat.until((s) => s.closed !== null, 3_600_000).then(() => !ended && lost.push(seat.closed!), () => {});
console.log(`${halls.flat().length} phones in ${all.length} games after ${((performance.now() - began) / 1000).toFixed(1)} s`);
const start = performance.now();
await Promise.all(all.map((one, i) => play(one, halls[i]!)));
ended = true;
waits.sort((a, b) => a - b);
const at = (share: number) => `${Math.round(waits[Math.floor((waits.length - 1) * share)]!)} ms`;
console.log(`All played to the end in ${((performance.now() - start) / 1000).toFixed(1)} s. Lost connections: ${lost.length}`);
console.log(`From the host's press to each phone, ${waits.length} times: half within ${at(0.5)}, 99 of 100 within ${at(0.99)}, the slowest ${at(1)}`);
process.exit(lost.length ? 1 : 0);
