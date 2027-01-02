import { plugin } from "bun";
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { HOLD_MS } from "../src/client/pace";
import type { Kind } from "../src/client/tunes";
import type { View } from "../src/shared/protocol";

// The browser's sound, as far as the big screen uses it.
class Param {
  value = 1;
  plan: [to: number, from: number, slowly: number][] = [];
  setTargetAtTime(to: number, from: number, slowly: number) { this.plan.push([to, from, slowly]); return this; }
  cancelScheduledValues(from: number) { this.plan = this.plan.filter(([, at]) => at < from); }
  /** Where it ends up. */
  get last() { return this.plan.toSorted((a, b) => a[1] - b[1]).at(-1)?.[0]; }
}
const browser = { held: false };
const gains: { gain: Param; into?: unknown }[] = [];
class Context {
  currentTime = 10; state = "suspended"; destination = {};
  onstatechange: (() => void) | null = null;
  constructor() { context = this; }
  /** Without a touch it stays silent (`held`), as after a reload; or it says that it runs and does not (`dead`), as on an iPhone after another app. */
  held = browser.held; dead = false; closed = false; slow = 0;
  resume() { if (this.held && !touching) return new Promise<void>(() => {}); return this.slow ? new Promise<void>((r) => timer(() => r(this.become("running")), this.slow)) : this.become("running"); }
  suspend() { return this.become("suspended"); }
  close() { this.closed = true; return this.become("closed"); }
  become(state: string) { this.state = state; queueMicrotask(() => this.onstatechange?.()); return Promise.resolve(); }
  node = () => ({ connect: (to: unknown) => to });
  createGain() { const one = { gain: new Param(), into: undefined as unknown, connect(to: unknown) { return (one.into = to); } }; gains.push(one); return one; }
  createDynamicsCompressor = this.node; createMediaElementSource = this.node;
  decodeAudioData = async (all: { name: string }) => all;
  createBufferSource() {
    const one = { buffer: { name: "" }, loop: false, loopStart: 0, loopEnd: 0, at: NaN, from: 0, until: Infinity, into: undefined as unknown, connect(to: unknown) { return (one.into = to); }, start(at: number, from = 0) { [one.at, one.from] = [at, from]; }, stop(at: number) { one.until = at; } };
    sources.push(one);
    return one;
  }
}
interface Source { buffer: { name: string }; loop: boolean; loopStart: number; loopEnd: number; at: number; from: number; until: number }
const sources: Source[] = [];
let slow = 0; // milliseconds that a file takes to come
const real = globalThis.fetch; // every test file shares one: only the sounds are made up here
globalThis.fetch = (async (file: string, ...how: RequestInit[]) => { if (!/^\.\/(sounds|tunes)\//.test(String(file))) return real(file, ...how); if (slow) await new Promise((r) => setTimeout(r, slow)); return { ok: true, arrayBuffer: async () => ({ name: file.replace(/^\.\/\w+\//, "").replace(".mp3", "") }) }; }) as never;
let context: Context, touching = false;
/** Its clock moves in the time that the page gives it before it looks whether it does. */
const timer = globalThis.setTimeout;
const waiting: { act: () => void; at: number }[] = []; // what the music does only seconds from now: see `passes`
let round = 0; // a timer of a test that is over does nothing in the next one
const watched = ((act: (...given: unknown[]) => void, ms?: number, ...more: unknown[]) => {
  const mine = round;
  if (ms! > 5000 && context) { const one = { act: () => mine === round && act(...more), at: context.currentTime + ms! / 1000 }; waiting.push(one); return one as never; }
  return timer(() => {
    if (mine !== round) return;
    if (ms! >= 300 && context?.state === "running" && !context.dead) context.currentTime += 1e-6;
    act(...more);
  }, ms);
}) as typeof setTimeout; // only while this file runs: every test file shares one
/** As in Safari: it plays by itself only once it was opened during a touch. */
class Player {
  static all: Player[] = [];
  opened = false; src = ""; paused = true; loop = false;
  constructor() { Player.all.push(this); }
  load() { if (touching) this.opened = true; }
  removeAttribute() { this.src = ""; }
  pause() { this.paused = true; }
  async play() { if (!this.opened && !touching) throw Object.assign(new Error(), { name: "NotAllowedError" }); this.paused = false; }
}
const kept = new Map<string, string>(), on = new Map<string, Set<() => void>>();
Object.assign(globalThis, {
  AudioContext: Context, Audio: Player, BroadcastChannel: undefined,
  localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
  addEventListener: (what: string, act: () => void) => { if (!on.has(what)) on.set(what, new Set()); on.get(what)!.add(act); },
  removeEventListener: (what: string, act: () => void) => void on.get(what)?.delete(act),
});
delete (globalThis as any).BroadcastChannel;
const page = { visibilityState: "visible", listeners: new Set<() => void>(), addEventListener: (_: string, act: () => void) => void page.listeners.add(act), removeEventListener: (_: string, act: () => void) => void page.listeners.delete(act) };
plugin({ name: "vite's list of files", setup: (b) => void b.onLoad({ filter: /src\/client\/(music|cues|sound-files)\.ts(\?|$)/ }, async ({ path }) => ({ loader: "ts", contents: (await Bun.file(path.replace(/\?.*/, "")).text()).replace(/import\.meta\.glob<string>\([^)]*\)/g, "new Proxy({}, { get: (_, name) => String(name) })") })) });
const { sound } = await import("../src/client/sound");
const { follow, lone, music, refused, setLone, setMusic, wallMusic } = await import("../src/client/music");
const { cues } = await import("../src/client/cues");
const { TUNES, lengthOf, take } = await import("../src/client/tunes");
const { aloneSound, soundWaits, wakeAlone } = await import("../src/client/alone");

const touch = (what = "pointerdown") => { touching = true; for (const act of [...(on.get(what) ?? [])]) act(); touching = false; };
const settle = () => new Promise((r) => setTimeout(r, 5));
const playing = () => Player.all.filter((p) => !p.paused).map((p) => p.src.replace("./hymns/", ""));
let wall: ReturnType<typeof wallMusic> | null = null;
beforeAll(() => { (globalThis as any).document = page; globalThis.setTimeout = watched; });
const forget = globalThis.clearTimeout;
beforeAll(() => { globalThis.clearTimeout = ((one: never) => (waiting.includes(one) ? void waiting.splice(waiting.indexOf(one), 1) : forget(one))) as typeof clearTimeout; });
afterAll(() => { delete (globalThis as any).document; globalThis.setTimeout = timer; globalThis.clearTimeout = forget; });
beforeEach(() => { round++; wall?.stop(); wall = null; sound.mute(false); setMusic({ choice: "none", loud: 50, effects: 100 }); cues.quiet(); sources.length = 0; waiting.length = 0; });

test("the host's choice may come before the big screen was ever touched", async () => {
  wall = wallMusic();
  expect(() => follow({ choice: "holy-holy-holy", loud: 50, off: true })).not.toThrow();
  expect(() => follow({ choice: "holy-holy-holy", loud: 50, off: false })).not.toThrow();
  touch(); await settle();
  expect(playing()).toEqual(["holy-holy-holy.mp3"]);
});

test("a hymn chosen long after the touch starts by itself, one player for all, and the next choice replaces it", async () => {
  wall = wallMusic();
  wall.play("lobby");
  touch(); touch("click"); await settle();
  setMusic({ choice: "amazing-grace" }); await settle();
  expect(playing()).toEqual(["amazing-grace.mp3"]);
  setMusic({ choice: "silent-night" }); await settle();
  expect(playing()).toEqual(["silent-night.mp3"]);
  setMusic({ choice: "none" }); await settle();
  expect(playing()).toEqual([]);
  expect(Player.all.length).toBe(1);
  expect(refused.value).toBe(false);
});

test("a song that the browser holds back is said to be, and starts at the next touch", async () => {
  wall = wallMusic();
  touch(); await settle();
  Player.all[0]!.opened = false;
  setMusic({ choice: "abide-with-me" }); await settle();
  expect([playing(), refused.value]).toEqual([[], true]);
  touch("click"); await settle();
  expect([playing(), refused.value]).toEqual([["abide-with-me.mp3"], false]);
});

test("a touch that changes nothing tells nobody: a page drawn again in the middle of a click undoes the click", async () => {
  wall = wallMusic();
  touch(); await settle();
  let told = 0;
  const leave = sound.watch(() => told++);
  for (const what of ["pointerdown", "click", "keydown"]) touch(what);
  await settle();
  leave();
  expect(told).toBe(0);
});

test("a volume changed while the music steps back for an effect stays changed", async () => {
  wall = wallMusic();
  touch(); await settle();
  const band = gains[1]!.gain;
  sound.duck(8);
  expect(band.last).toBeCloseTo(0.5 ** 1.5);
  setMusic({ loud: 0 });
  expect(band.last).toBe(0);
  sound.duck(2); // another effect meanwhile
  expect(band.last).toBe(0);
  setMusic({ loud: 100 });
  expect(band.last).toBe(1);
  expect(band.plan.some(([to, from]) => to === 0.25 && from === context.currentTime)).toBe(true); // and it is still held back for now
});

test("a big screen elsewhere takes only what the host changed, and names that it knows", () => {
  const first = { choice: "amazing-grace", loud: 40, off: false };
  follow(first);
  expect(music.value).toMatchObject({ choice: "amazing-grace", loud: 40 });
  setMusic({ choice: "own", own: { at: 1, name: "A noastră" } }); // added at the big screen itself
  follow({ ...first, loud: 70 }, first);
  follow({ ...first, loud: 70, off: true }, { ...first, loud: 70 });
  expect([music.value.choice, music.value.loud, sound.muted]).toEqual(["own", 70, true]);
  follow({ choice: "joyful-joyful", loud: 70, off: true }, { ...first, loud: 70, off: true });
  expect(music.value.choice).toBe("joyful-joyful");
  setMusic({ own: undefined });
  for (const choice of ["own", "constructor", "no-such-hymn"]) {
    follow({ ...first, choice });
    expect(music.value.choice).toBe("none");
  }
});

test("the effects have a volume of their own; pulled down to nothing, the music no longer steps back for them", async () => {
  wall = wallMusic();
  touch(); await settle();
  const [, band, hits] = gains.map((g) => g.gain);
  setMusic({ loud: 100, effects: 25 });
  expect([band!.last, hits!.last]).toEqual([1, 0.125]);
  sound.duck(8, 0);
  expect(band!.plan.some(([to, from]) => to === 0 && from === context.currentTime)).toBe(true);
  setMusic({ effects: 0 });
  expect([band!.plan.at(-1)![0], hits!.last]).toEqual([1, 0]);
  expect(band!.plan.some(([to]) => to === 0)).toBe(false);
  // the host's choice at another computer; one from a page opened before the update says nothing of the effects
  const said = { choice: "none", loud: 100, off: false };
  follow({ ...said, effects: 40 }, said);
  expect(music.value.effects).toBe(40);
  follow({ ...said, loud: 60 }, { ...said, effects: 40 });
  expect([music.value.loud, music.value.effects]).toEqual([60, 40]);
});

test("the host stops the music at any moment and starts it again: the hymn and the tension are silent, the effects go on, and it stays so until then", async () => {
  wall = wallMusic();
  touch(); await settle();
  const [, band, hits] = gains.map((g) => g.gain);
  const said = { choice: "amazing-grace", loud: 100, effects: 25, off: false };
  follow(said); await settle();
  follow({ ...said, stopped: true }, said);
  expect([band!.last, hits!.last, sound.muted]).toEqual([0, 0.125, false]);
  sound.duck(1); // an effect, for which the music steps back and comes again
  setMusic({ loud: 80 });
  expect(band!.last).toBe(0);
  follow(said, { ...said, stopped: true });
  setMusic({ loud: 100 });
  expect(band!.last).toBe(1);
  expect(playing()).toEqual(["amazing-grace.mp3"]);
});

/** Which moment a sound is for: alone each has a calmer one, `alone-` and the same name (a test of its own below); and a tune is one of several, with a number. */
const cueOf = (source: Source) => source.buffer.name.replace(/^alone-/, "").replace(/-\d$/, "");
/** In the order of the files that come, and then the music, whose files come when they come: `rest` is the quiet one between questions, silent under the thinking. */
const LAST = ["think", "last", "lobby", "rest"], inOrder = (all: Source[]) => all.toSorted((a, b) => LAST.indexOf(cueOf(a)) - LAST.indexOf(cueOf(b)));
const names = () => inOrder(sources).map(cueOf), going = () => inOrder(sources.filter((s) => s.until > context.currentTime + 1.5)).map(cueOf);
const heard = () => inOrder(sources).map((source) => [cueOf(source), source.at, source.until] as const).map(([name, at, until]) => [name, +(at - context.currentTime).toFixed(2) + 0, +(until - context.currentTime).toFixed(2)]);
test("a page opened again has the volumes that were saved, also when the music is the game's own", async () => {
  touch(); await settle();
  const [, band, hits] = gains;
  const again: string = "../src/client/music?again"; // the same file once more, as in a page that opens
  for (const [choice, loud, effects] of [["game", 25, 0], ["none", 25, 0], ["holy-holy-holy", 100, 25]] as const) {
    [sound.music, sound.effects] = [1, 1]; // as the sound is before anybody says how loud
    kept.set("bq:music", JSON.stringify({ choice, loud, effects }));
    const opened = ((await import(`${again}-${choice}`)) as typeof import("../src/client/music")).wallMusic();
    touch(); await settle();
    opened.play("lobby"); await settle();
    const [music, others] = [band!.gain.last, hits!.gain.last];
    opened.stop();
    expect([choice, music, others]).toEqual([choice, (loud / 100) ** 1.5, (effects / 100) ** 1.5]);
  }
});

test("the tension ends exactly when the time does, however late the big screen was opened", async () => {
  wall = wallMusic();
  touch(); await settle();
  cues.think(20); await settle();
  expect(heard()).toEqual([["think", 0, 21], ["last", 15, 21.5]]);
  for (const left of [5, 3.2, 0.4]) {
    sources.length = 0;
    cues.think(left); await settle();
    expect(names()).toEqual(left > 2 ? ["think", "last"] : ["last"]);
    expect(inOrder(sources).at(-1)!.at + 5 - inOrder(sources).at(-1)!.from - context.currentTime).toBeCloseTo(left); // its stroke is at five seconds in the file
  }
  sources.length = 0;
  cues.think(0); await settle();
  expect(sources).toEqual([]);
});

test("everyone answered: the thinking fades within the breath before the answer; the time ran out: its last stroke rings under the breath before the answer", async () => {
  wall = wallMusic();
  touch(); await settle();
  cues.think(20); await settle();
  context.currentTime += 6;
  cues.answer(); await settle();
  expect(heard().map(([name, , until]) => [name, Number(until) <= 2 * 0.8 * (HOLD_MS / 1000) + 0.01])).toEqual([["hold", false], ["right", false], ["think", true], ["last", true]]);
  const at = (name: string) => sources.find((s) => cueOf(s) === name)!.at;
  expect(at("right") - at("hold")).toBeCloseTo(HOLD_MS / 1000);
  sources.length = 0;
  cues.think(4); await settle();
  context.currentTime += 3.9; // the reveal comes a moment before this clock's zero
  cues.answer(); await settle();
  expect(heard().find(([name]) => name === "last")).toEqual(["last", -3.9, 1.6]);
});

test("a sound that comes too late from the network is left out, or entered where it should be by now", async () => {
  wall = wallMusic();
  touch(); await settle();
  slow = 20;
  cues.climb(); cues.roll(2.6);
  context.currentTime += 1; // a second has gone by before the files are here
  await new Promise((r) => setTimeout(r, 60));
  slow = 0;
  expect(sources.map((s) => [s.buffer.name, s.from])).toEqual([["roll-long", 1]]);
  context.currentTime += 1;
  cues.climb(); await settle(); // now it is here
  expect(sources.at(-1)!.buffer.name).toBe("climb");
  // What happens on a battle's map may be a little late: a slow phone draws it late too. After that it belongs to nothing any more.
  const later = async (by: number, cue: "tower" | "base") => { slow = 20; cues.onMap(cue); context.currentTime += by; await new Promise((r) => setTimeout(r, 60)); slow = 0; return sources.at(-1)!.buffer.name; };
  expect([await later(0.8, "tower"), await later(1.3, "base")]).toEqual(["tower", "tower"]);
});

/** Lets the music's own timers, which look ahead by seconds, run at once: each moves the clock as far as it waited. */
async function passes(seconds: number) {
  const until = context.currentTime + seconds;
  for (let due = waiting.toSorted((a, b) => a.at - b.at)[0]; due && due.at <= until; due = waiting.toSorted((a, b) => a.at - b.at)[0]) {
    waiting.splice(waiting.indexOf(due), 1);
    context.currentTime = Math.max(context.currentTime, due.at);
    due.act();
    await settle();
  }
  context.currentTime = until;
}
/** What is heard of each tune, one after another: [its name, from, until]. */
const line = (kind: string) => sources.filter((s) => cueOf(s) === kind).map((s) => [s.buffer.name, s.at, Math.min(s.until, s.at + lengthOf(kind as Kind, s.buffer.name) - (s.from - 0.25))] as const);

test("while people wait one tune follows another with no gap between them, through the music's volume, and none comes again before all were heard", async () => {
  kept.delete("bq:heard");
  wall = wallMusic();
  touch(); await settle();
  cues.music("lobby"); cues.music("lobby"); await settle();
  expect(names()).toEqual(["lobby"]); // asked for twice, heard once
  const [, band, hits] = gains;
  expect(gains.at(-1)!.into).toBe(band);
  cues.join(); await settle();
  expect(gains.at(-1)!.into).toBe(hits);
  await passes(600);
  const all = line("lobby"), count = Object.keys(TUNES.lobby).length;
  expect(all.length).toBeGreaterThan(8);
  all.slice(1).forEach(([, from], i) => expect(from).toBeCloseTo(all[i]![2]));
  all.slice(1).forEach(([name], i) => expect(name).not.toBe(all[i]![0]));
  expect(new Set(all.slice(0, count).map(([name]) => name)).size).toBe(count);
  cues.music(null);
  const many = sources.length;
  for (const tune of sources.filter((s) => cueOf(s) === "lobby").slice(-2)) expect(tune.until - context.currentTime).toBeWithin(1, 5);
  await passes(200);
  expect(sources.length).toBe(many); // no other comes after it
});

test("from game to game the tunes go on where they were: all are heard before any comes again, also after the page was opened anew", async () => {
  for (const kind of Object.keys(TUNES) as Kind[]) {
    const all = Object.keys(TUNES[kind]).sort();
    kept.delete("bq:heard");
    const { take } = (await import(`../src/client/tunes?first-${kind}`)) as typeof import("../src/client/tunes");
    const before = [take(kind), take(kind)];
    const again = (await import(`../src/client/tunes?again-${kind}`)) as typeof import("../src/client/tunes"), after: string[] = [];
    while (before.length + after.length < all.length) after.push(again.take(kind));
    expect([...before, ...after].sort()).toEqual(all);
    for (let i = 0, last = [...before, ...after].at(-1)!; i < 40; i++) {
      const name = again.take(kind);
      expect(name).not.toBe(last);
      last = name;
    }
  }
  kept.set("bq:heard", "not json");
  expect(Object.keys(TUNES.think)).toContain(take("think"));
});

test("the time is up just where a part of the thinking tune ends, however long the question is, and a long one goes on to another tune", async () => {
  wall = wallMusic();
  touch(); await settle();
  for (const left of [3, 7.3, 10, 20, 20, 30, 32, 60, 90, 120]) {
    sources.length = 0;
    const up = context.currentTime + left;
    cues.think(left); await settle();
    await passes(left);
    const all = line("think"), [first] = sources.filter((s) => cueOf(s) === "think"), last = sources.filter((s) => cueOf(s) === "think").at(-1)!;
    expect(first!.at).toBeCloseTo(up - left);
    expect(all.length).toBe(left <= 32 ? 1 : 1 + Math.ceil((left - 32) / 32));
    all.slice(1).forEach(([name, from], i) => (expect(name).not.toBe(all[i]![0]), expect(from).toBeCloseTo(all[i]![2])));
    const inFile = last.from - 0.25 + up - last.at;
    expect(Math.abs(inFile / 8 - Math.round(inFile / 8))).toBeLessThan(0.001);
    expect(inFile).toBeLessThanOrEqual(32.001);
    expect(last.until).toBeCloseTo(up + 1);
    cues.quiet();
  }
});

test("between two moments one music fades into the other: nothing is cut off, nothing comes at once, and under the answer it is there again", async () => {
  wall = wallMusic();
  touch(); await settle();
  const [, band] = gains.map((g) => g.gain), of = (source: Source) => (source as unknown as { into: { gain: Param } }).into.gain;
  const slowly = (gain: Param, to: number) => gain.plan.some(([aim, , slow]) => aim === to && slow >= 0.2);
  cues.music("lobby"); await settle();
  const lobby = sources[0]!;
  expect([of(lobby).value, of(lobby).plan.length, slowly(of(lobby), 1)]).toEqual([0, 1, true]); // from nothing
  cues.question(); cues.music("rest"); await settle();
  expect(slowly(of(lobby), 0)).toBe(true);
  expect(lobby.until - context.currentTime).toBeGreaterThan(2); // both are heard for a while
  const rest = sources.find((s) => cueOf(s) === "rest")!;
  expect(of(rest).value).toBe(0);
  cues.think(20); await settle();
  const think = sources.find((s) => cueOf(s) === "think")!;
  expect([of(think).value, slowly(band!, 0)]).toEqual([0, true]);
  expect(of(think).plan.at(-1)![0]).toBe(0); // gone when the time is up, not cut
  context.currentTime += 6;
  cues.answer(); await settle();
  expect(slowly(of(think), 0)).toBe(true);
  expect(rest.until).toBe(Infinity); // it went on, unheard
  const back = band!.plan.findLast(([to]) => to > 0)!;
  expect([back[0], back[2] >= 0.5]).toEqual([band!.last!, true]);
  expect(back[1] - context.currentTime).toBeWithin(HOLD_MS / 1000, HOLD_MS / 1000 + 2);
  // An answer that comes early gives the music back then, not when the time would have been up.
  cues.think(60); await settle();
  cues.quiet();
  expect(band!.plan.filter(([, from]) => from > context.currentTime)).toEqual([]);
  expect(band!.last).toBeGreaterThan(0);
});

test("every tune's file is there, as long as it is said to be, and no other", () => {
  const all = Object.values(TUNES).flatMap((kind) => Object.entries(kind));
  expect(readdirSync("src/client/tunes").sort()).toEqual(all.map(([name]) => `${name}.mp3`).sort());
  for (const [name, long] of all) {
    const file = readFileSync(`src/client/tunes/${name}.mp3`), at = file.indexOf("Xing") < 0 ? file.indexOf("Info") : file.indexOf("Xing"); // how many frames it has
    const frames = file.readUInt32BE(at + 8), rate = long > 50 && name.startsWith("lobby") || name.startsWith("think") ? 32_000 : 24_000, seconds = (frames * (rate === 32_000 ? 1152 : 576)) / rate;
    expect([name, Math.abs(seconds - 0.25 - long - 2.5) < 0.2]).toEqual([name, true]); // a quarter of a second before it, and its end that rings out
    expect(file.length).toBeLessThan(700_000);
  }
});

test("the sound under a question goes on like music and has the music's volume, whatever tune was chosen; what strikes once has the effects'", async () => {
  wall = wallMusic();
  touch(); await settle();
  const [, band, hits, tension] = gains, through = () => gains.at(-1)!.into;
  setMusic({ choice: "amazing-grace", loud: 100, effects: 0 });
  const usual = tension!.gain.last!;
  expect(usual).toBeGreaterThan(0);
  cues.think(20); await settle();
  expect(names()).toEqual(["think", "last"]);
  expect(gains.slice(-2).map((g) => g.into)).toEqual([tension, tension]);
  expect(band!.gain.plan.some(([to, from]) => to === 0 && from === context.currentTime)).toBe(true); // the hymn is silent under it, also with no effects to be heard
  setMusic({ loud: 25 });
  expect(tension!.gain.last).toBeCloseTo(usual / 8);
  setMusic({ loud: 0 });
  expect([tension!.gain.last, band!.gain.last]).toEqual([0, 0]);
  setMusic({ effects: 100 });
  expect(tension!.gain.last).toBe(0);
  for (const cue of [cues.question, cues.climb, cues.answer]) { cue(); await settle(); expect(through()).toBe(hits); }
});

/** A game played alone, as its player's page sees it. */
const aloneAt = (phase: View["phase"], index: number, more: object = {}) => ({ way: "alone", sounds: true, phase, index, opensAt: 0, closesAt: 0, me: { score: 0, result: null }, ...more }) as unknown as View;
async function playsAlone(run: (show: (view: View | null, held?: boolean) => Promise<void>) => Promise<void>) {
  const sounds = aloneSound(() => 0);
  try {
    await run(async (view, held) => { sounds.show(view, held); await settle(); });
  } finally {
    sounds.show(null);
  }
}

test("whoever plays alone hears the question, its answers, the tension, whether they were right, and a tune at the end", () => playsAlone(async (show) => {
  wakeAlone(); await settle(); // the press that starts it
  await show(aloneAt("ready", 0));
  expect(names()).toEqual(["question", "rest"]);
  sources.length = 0;
  await show(aloneAt("open", 0, { opensAt: 200, closesAt: 20_200 }));
  expect(heard()).toEqual([["answers", 0.2, Infinity], ["think", 0, 21.2], ["last", 15.2, 21.7]]);
  await show(aloneAt("open", 0, { opensAt: 200, closesAt: 20_200 })); // the same moment told again
  expect(sources.length).toBe(3);
  context.currentTime += 4;
  for (const [index, right, answered, cue, after] of [[0, true, true, "right", 0], [1, false, true, "wrong", 0], [2, false, false, "wrong", 0.6]] as const) {
    await show(aloneAt("ready", index));
    sources.length = 0;
    await show(aloneAt("reveal", index, { me: { score: 0, result: { right, answered } } }));
    expect(heard()).toEqual([[cue, after, Infinity]]); // at once: no breath before it
  }
  sources.length = 0;
  await show(aloneAt("podium", 2, { me: { score: 900 } }));
  expect(names()).toEqual(["win"]); // alone the quiet music goes on under the end, and into the next game
  sources.length = 0;
  await show(aloneAt("ready", 0)); // once more
  expect(names()).toEqual(["question"]);
}));

test("alone every sound is the calmer one, from the first question to the end; with others, and on the big screen after it, none is", async () => {
  touch(); await settle();
  const files = readdirSync("src/client/sounds");
  const whole = (way: string) => playsAlone(async (show) => {
    sources.length = 0;
    if (way === "alone") { wakeAlone(); await settle(); }
    await show(aloneAt("lobby", -1, { way }));
    for (const [index, right] of [true, false].entries()) {
      await show(aloneAt("ready", index, { way }));
      await show(aloneAt("open", index, { way, closesAt: 20_000 }));
      await show(aloneAt("reveal", index, { way, me: { score: 0, result: { right, answered: true } } }));
    }
    for (const score of [900, 0]) { await show(aloneAt("board", 1, { way })); await show(aloneAt("podium", score, { way, me: { score } })); }
  });
  for (const way of ["alone", "friends", "online", "alone"]) {
    await whole(way);
    const all = new Set(sources.map((s) => s.buffer.name)), start = way === "alone" ? "alone-" : "";
    const tunes = [...all].filter((name) => /-\d$/.test(name));
    expect([way, [...all].filter((name) => !tunes.includes(name)).sort()]).toEqual([way, ["answers", "board", "last", "question", "right", "win", "wrong"].map((name) => start + name)]);
    for (const name of all) if (!tunes.includes(name)) expect(files).toContain(`${name}.mp3`);
    expect([way, [...new Set(tunes.map((name) => name.replace(/-\d$/, "")))].sort()]).toEqual([way, way === "alone" ? ["alone-think", "rest"] : ["lobby", "rest", "think"]]);
  }
  sources.length = 0;
  cues.question(); await settle();
  expect(sources.map((s) => s.buffer.name)).toEqual(["question"]);
});

test("a battle has sounds of its own: land won, land lost, an attack, a tower and a base that fall; what others do among themselves is quieter, and with the sound off there is none", () => playsAlone(async (show) => {
  const files = readdirSync("src/client/sounds"); let since = 1;
  const at = (what: string, side: number, of?: number) => [{ what, side, of, region: 4 }], map = (news: object[], more: object = {}) => aloneAt("map", 3, { way: "online", since: since++, movesAt: 0, teams: [0, 1, 2].map((n) => ({ n, gained: 100 })), me: { score: 0, team: 0 }, battle: { land: {}, news }, ...more });
  wakeAlone(); await settle();
  await show(aloneAt("reveal", 3, { way: "online", me: { score: 0, team: 0 } }));
  const hears = async (news: object[], more?: object) => { const from = gains.length; sources.length = 0; await show(map(news, more)); return sources.filter((s) => !/-\d$/.test(s.buffer.name)).map((s) => [s.buffer.name, s.at > context.currentTime + 1 ? "after it" : "at once", gains.slice(from).some((g) => g.gain.value < 1 && g.gain.value > 0) ? "quieter" : "in full"]); };
  for (const [news, heard] of [
    [at("attack", 1, 0), [["charge", "at once", "in full"]]], [at("took", 0, 1), [["land", "at once", "in full"]]], [at("won", 0), [["land", "at once", "in full"]]], [at("took", 1, 0), [["land-lost", "at once", "in full"]]],
    [at("tower", 0, 1), [["tower", "at once", "in full"]]], [at("fell", 0, 1), [["base", "at once", "in full"]]], [at("fell", 1, 0), [["base", "at once", "in full"], ["land-lost", "after it", "in full"]]],
    [at("rebuilt", 0), [["built", "at once", "in full"]]], [at("held", 0, 1), [["holds", "at once", "in full"]]],
    [at("took", 1, 2), [["land", "at once", "quieter"]]], [at("tower", 1, 2), [["tower", "at once", "quieter"]]],
    [[...at("won", 2), ...at("won", 0)], [["land", "at once", "in full"]]], // their own, whoever is told first
  ] as const) expect([news, await hears(news as object[])]).toEqual([news, heard] as never);
  for (const name of ["land", "land-lost", "charge", "tower", "base", "built", "holds"]) expect(files).toContain(`${name}.mp3`), expect(files).toContain(`alone-${name}.mp3`);
  setLone({ off: true });
  expect(await hears(at("tower", 0, 1))).toEqual([]);
  setLone({ off: false });
  // The sounds that every game has are softer in a battle, and in the next game as they always were.
  const told = async (more: object) => { await show(aloneAt("open", 4, { way: "online", closesAt: 20_000, ...more })); const from = gains.length; await show(aloneAt("reveal", 4, { way: "online", me: { score: 0, team: 0, result: { right: true, answered: true } }, ...more })); return Math.min(...gains.slice(from).map((g) => g.gain.value).filter(Boolean)); };
  expect(await told({ battle: { land: {} } })).toBe(0.6);
  expect(await told({})).toBe(1);
}));

test("no sound of a battle is louder than the quiz's own, neither with others nor alone", async () => {
  /** The loudest 400 ms of a file, which is what an ear goes by. */
  const loud = async (name: string) => {
    const all = new Int16Array(await new Response(Bun.spawn(["ffmpeg", "-v", "error", "-i", `src/client/sounds/${name}.mp3`, "-ac", "1", "-ar", "8000", "-f", "s16le", "-"]).stdout).arrayBuffer()), some = 3200;
    let sum = 0, most = 0;
    all.forEach((x, i) => { sum += x * x - (i < some ? 0 : all[i - some]! ** 2); most = Math.max(most, sum); });
    return Math.sqrt(most / some) / 32768;
  };
  for (const of of ["", "alone-"]) {
    const [quiet, ...battle] = await Promise.all(["board", "land", "land-lost", "charge", "tower", "base", "built", "holds"].map((name) => loud(of + name)));
    for (const one of battle) expect(one).toBeWithin(0.02, quiet! * 0.95);
  }
});

test("alone, nothing is heard with the sound off, behind another tab, or once they left; back again, the tension ends with the time as before", () => playsAlone(async (show) => {
  touch(); await settle();
  await show(aloneAt("open", 0, { closesAt: 20_000 }));
  for (const [away, back] of [
    [() => setLone({ off: true }), () => setLone({ off: false })],
    [() => { page.visibilityState = "hidden"; page.listeners.forEach((l) => l()); }, () => { page.visibilityState = "visible"; page.listeners.forEach((l) => l()); }],
  ] as const) {
    expect(going()).toEqual(["think", "last", "rest"]);
    away();
    expect(going()).toEqual([]);
    sources.length = 0;
    await show(aloneAt("reveal", 0, { me: { score: 0, result: { right: true, answered: true } } }));
    await show(aloneAt("open", 1, { closesAt: 20_000 }));
    expect(sources).toEqual([]);
    back(); await settle();
    expect(heard()).toEqual([["think", 0, 21], ["last", 15, 21.5], ["rest", 0, Infinity]]);
  }
  await show(aloneAt("podium", 1, { me: { score: 900 } }));
  expect(going()).toEqual(["win", "rest"]);
  await show(null);
  expect(going()).toEqual([]);
  sources.length = 0;
  setLone({ off: true }); setLone({ off: false }); await settle();
  expect([sources.length, page.listeners.size]).toEqual([0, 0]);
}));

test("alone, back on the page nothing is heard until the server says that the game goes on, and then the tension ends with the time that was left", async () => {
  touch(); await settle();
  let stands = false;
  const sounds = aloneSound(() => 0, () => stands), show = async (closesAt: number) => { sounds.show(aloneAt("open", 0, { closesAt })); await settle(); };
  await show(20_000);
  stands = true;
  page.visibilityState = "hidden"; page.listeners.forEach((l) => l());
  sources.length = 0;
  page.visibilityState = "visible"; page.listeners.forEach((l) => l()); await settle();
  expect(sources).toEqual([]);
  stands = false;
  await show(12_000);
  expect(heard()).toEqual([["think", 0, 13], ["last", 7, 13.5], ["rest", 0, Infinity]]);
  sounds.show(null);
});

test("whoever plays with others from somewhere else hears the same as alone; with a big screen open, the answer only after its breath", () => playsAlone(async (show) => {
  touch(); await settle();
  for (const way of ["hall", "friends", "online"]) {
    await show(aloneAt("ready", 0, { way }));
    sources.length = 0;
    await show(aloneAt("open", 0, { way, closesAt: 20_000 }));
    expect(names()).toEqual(["answers", "think", "last"]);
    sources.length = 0;
    const answer = aloneAt("reveal", 0, { way, me: { score: 900, result: { right: true, answered: true } } });
    await show(answer, true);
    expect(sources).toEqual([]);
    await show(answer, false);
    expect(names()).toEqual(["right"]);
    await show(aloneAt("podium", 0, { way, me: { score: 900 } }));
    expect(going()).toEqual(["win", "lobby"]);
    await show(aloneAt("lobby", -1, { way, sounds: false })); // now they are all in one room
    expect(going()).toEqual([]);
  }
}));

test("a player's page makes no sound where everyone is in one room, also when it was heard before", () => playsAlone(async (show) => {
  touch(); await settle();
  for (const way of ["hall", "friends"]) for (const phase of ["ready", "open", "reveal", "board", "podium"] as const) await show(aloneAt(phase, 0, { way, sounds: undefined, closesAt: 20_000, me: { score: 900, result: { right: true, answered: true } } }));
  expect(sources).toEqual([]);
}));

test("how loud a game alone is, and whether it is off, never reaches the big screen, nor the other way round", () => playsAlone(async (show) => {
  touch(); await settle();
  const [out, band, hits] = gains.map((g) => g.gain);
  const wallKept = () => [kept.get("bq:music"), kept.get("bq:muted")], before = wallKept();
  await show(aloneAt("ready", 0));
  setLone({ loud: 25, effects: 0, off: true });
  expect([out!.last, band!.last, hits!.last]).toEqual([0, 0.125, 0]);
  expect([wallKept(), sound.muted, music.value.loud, music.value.effects]).toEqual([before, false, 50, 100]);
  await show(null); // the same window goes on as a host's: it sounds as the big screen's
  expect([out!.last! > 0, band!.last, hits!.last]).toEqual([true, 0.5 ** 1.5, 1]);
  sound.mute(true);
  setMusic({ loud: 0 });
  expect(out!.last).toBe(0);
  setLone({ loud: 100, effects: 100, off: false });
  await show(aloneAt("open", 0, { closesAt: 20_000 }));
  expect([out!.last! > 0, going()]).toEqual([true, ["answers", "think", "last", "rest"]]);
  setMusic({ effects: 5 }); // at a host's page beside it
  expect([hits!.last, lone.value]).toEqual([1, { loud: 100, effects: 100, off: false }]);
}));

const turn = async (to: "hidden" | "visible") => { page.visibilityState = to; page.listeners.forEach((l) => l()); await settle(); };
const checked = () => new Promise((r) => setTimeout(r, 380)); // the page has looked whether the sound's clock moves

test("back from another app the sound goes on by itself, in step with the game; where the phone keeps it cut off, one touch brings it back", () => playsAlone(async (show) => {
  touch(); await settle();
  for (const cut of ["not at all", "says that it runs", "stays interrupted"]) for (const way of ["alone", "friends", "online"]) {
    sources.length = 0; // each has a clock of its own
    await show(aloneAt("open", 0, { way, closesAt: 20_000 }));
    expect(going()).toEqual(["think", "last", "rest"]);
    const mine = context;
    await turn("hidden");
    expect([going(), mine.state]).toEqual([[], "suspended"]); // nothing goes on in a pocket
    [mine.dead, mine.held] = [cut === "says that it runs", cut === "stays interrupted"];
    sources.length = 0;
    await turn("visible");
    await checked();
    const alive = cut === "not at all";
    expect([going(), soundWaits.value]).toEqual(alive ? [["think", "last", "rest"], false] : [[], true]); // and says that it waits for a touch
    if (!alive) sources.length = 0;
    touch("touchend"); await settle();
    expect(heard().slice(-3)).toEqual([["think", 0, 21], ["last", 15, 21.5], ["rest", 0, Infinity]]); // the stroke falls when the time is up, as if they had never left
    expect([context === mine, mine.closed, soundWaits.value]).toEqual([alive, !alive, false]);
    await show(null);
  }
}));

test("a sound that takes its time to start again is waited for, and asks for no touch once it plays", () => playsAlone(async (show) => {
  touch(); await settle();
  await show(aloneAt("open", 0, { closesAt: 20_000 }));
  await turn("hidden");
  context.slow = 500;
  sources.length = 0;
  await turn("visible");
  await checked();
  expect(going()).toEqual([]);
  await checked();
  expect([going(), soundWaits.value]).toEqual([["think", "last", "rest"], false]);
  // The same where it says that it runs, but its clock starts only later.
  await turn("hidden");
  [context.slow, context.dead] = [0, true];
  await turn("visible");
  await checked();
  expect(soundWaits.value).toBe(true);
  context.dead = false;
  sources.length = 0;
  await checked();
  expect([going(), soundWaits.value]).toEqual([["think", "last", "rest"], false]);
}));

test("whoever comes back later finds the game where it is now: no stroke of a moment that has passed, and none for what they missed", () => playsAlone(async (show) => {
  touch(); await settle();
  await show(aloneAt("open", 0, { closesAt: 20_000 }));
  await turn("hidden");
  sources.length = 0;
  await turn("visible");
  await show(aloneAt("reveal", 3, { since: -60_000, me: { score: 0, result: { right: true, answered: true } } }));
  expect(going()).toEqual(["rest"]);
  await show(aloneAt("ready", 4));
  expect(going()).toEqual(["question", "rest"]);
}));

test("a page opened again waits for one touch, says so, and then has the sound", () => playsAlone(async (show) => {
  sound.renew(); // as after a reload
  browser.held = true;
  try {
    await show(aloneAt("open", 2, { way: "friends", closesAt: 20_000 }));
    expect([going(), soundWaits.value]).toEqual([[], true]);
    touch("click"); await settle();
    expect([going(), soundWaits.value]).toEqual([["think", "last", "rest"], false]);
  } finally { browser.held = false; sound.renew(); }
}));

test("nobody is told to touch the page for a sound that they turned off, or that is not to be heard there", () => playsAlone(async (show) => {
  sound.renew();
  browser.held = true;
  try {
    setLone({ off: true });
    await show(aloneAt("open", 0, { way: "friends", closesAt: 20_000 }));
    expect(soundWaits.value).toBe(false);
    setLone({ off: false });
    expect(soundWaits.value).toBe(true);
    await show(aloneAt("open", 0, { way: "friends", sounds: false }));
    expect(soundWaits.value).toBe(false);
  } finally { browser.held = false; sound.renew(); setLone({ off: false }); }
}));

test("the tune plays while people wait in the lobby, for whoever is in, and fades away under the first question", () => playsAlone(async (show) => {
  touch(); await settle();
  for (const way of ["friends", "online"]) {
    await show(aloneAt("lobby", -1, { way, me: undefined })); // still choosing a name
    expect(going()).toEqual([]);
    await show(aloneAt("lobby", -1, { way }));
    expect(going()).toEqual(["lobby"]);
    await show(aloneAt("lobby", -1, { way })); // somebody else came
    expect(going()).toEqual(["lobby"]);
    setLone({ off: true });
    expect(going()).toEqual([]);
    await show(aloneAt("lobby", -1, { way }));
    expect(going()).toEqual([]);
    setLone({ off: false }); await settle();
    expect(going()).toEqual(["lobby"]);
    await show(aloneAt("ready", 0, { way }));
    expect(going()).toEqual(["question", "lobby", "rest"]); // one turns into the other
    expect(sources.find((s) => cueOf(s) === "lobby" && s.until === Infinity)).toBeUndefined();
    sources.length = 0;
    await show(aloneAt("lobby", -1, { way, sounds: undefined })); // all in one room
    expect(sources).toEqual([]);
  }
}));

test("whoever only hosts a game in different places hears it too, on the host's page", () => playsAlone(async (show) => {
  touch(); await settle();
  const host = { role: "host", way: "hall", me: undefined };
  await show(aloneAt("lobby", -1, host));
  expect(going()).toEqual(["lobby"]);
  for (const [phase, cue] of [["ready", "question"], ["open", "answers"], ["reveal", "right"], ["podium", "win"]] as const) {
    sources.length = 0;
    await show(aloneAt(phase, 0, { ...host, closesAt: 20_000 }));
    expect(names()[0]).toBe(cue);
  }
}));

test("at the end the drums are heard before the winner is told, on every page that sounds, and not by whoever turned the sound off", async () => {
  touch(); await settle();
  for (const off of [false, true]) {
    let now = 3350; // the drums begin at 3400, and the winner is told at 6000
    const sounds = aloneSound(() => now), top = [{ score: 900, rank: 1 }, { score: 500, rank: 2 }];
    setLone({ off });
    sources.length = 0;
    sounds.show(aloneAt("podium", 1, { way: "friends", since: 0, top, me: { score: 900 } })); await settle();
    expect(names()).toEqual(off ? [] : ["rest"]); // the quiet music, until the drums
    await Bun.sleep(90);
    expect(names()).toEqual(off ? [] : ["roll-long", "rest"]);
    sounds.show(null);
    now = 5950;
    sources.length = 0;
    const later = aloneSound(() => now);
    later.show(aloneAt("podium", 1, { way: "friends", since: 0, top, me: { score: 900 } })); await settle();
    now = 6000;
    await Bun.sleep(90);
    expect(names()).toEqual(off ? [] : ["win", "lobby", "rest"]); // one turns into the other
    later.show(null);
  }
  setLone({ off: false });
});

test("a volume that somebody sets from now on stays, also the one that was usual before", async () => {
  const [set, own] = [kept.get("bq:music"), kept.get("bq:alone")];
  setMusic({ loud: 50, effects: 70 }); setLone({ loud: 50, effects: 70 });
  const opened = await import(`../src/client/music?${"set"}`);
  expect([opened.music.value, opened.lone.value]).toMatchObject([{ loud: 50, effects: 70 }, { loud: 50, effects: 70 }]);
  setLone({ loud: 100, effects: 100 });
  for (const [key, was] of [["bq:music", set], ["bq:alone", own]] as const) was === undefined ? kept.delete(key) : kept.set(key, was);
});

test("who never set the volume starts at 25 for the music and 45 for the effects; a volume that was set stays", async () => {
  const [set, own] = [kept.get("bq:music"), kept.get("bq:alone")];
  try {
    for (const [saved, loud, effects] of [
      [undefined, 25, 45], [{ choice: "none", off: true, loud: 50, effects: 70 }, 25, 45], [{ loud: 40, effects: 55, v: 2 }, 25, 45], [{ loud: 40, effects: 55, v: 3 }, 25, 45], // the old usual ones, kept with another choice
      [{ loud: 50, effects: 30 }, 50, 30], [{ loud: 0, effects: 100 }, 0, 100], [{ loud: 50, effects: 70, v: 2 }, 50, 70], [{ loud: 40, effects: 55, v: 4 }, 40, 55], [{ loud: 40, effects: 50, v: 3 }, 40, 50],
    ] as const) {
      for (const key of ["bq:music", "bq:alone"]) saved ? kept.set(key, JSON.stringify(saved)) : kept.delete(key);
      const opened = await import(`../src/client/music?usual=${loud}-${effects}-${encodeURIComponent(JSON.stringify(saved ?? 0))}`);
      expect([opened.music.value, opened.lone.value]).toMatchObject([{ loud, effects }, { loud, effects }]);
    }
  } finally { for (const [key, was] of [["bq:music", set], ["bq:alone", own]] as const) was === undefined ? kept.delete(key) : kept.set(key, was); }
});

test("a phone starts quieter than the big screen, in all that it plays itself; the big screen opened from it does not, and a volume that was moved stays", async () => {
  const keys = ["bq:music", "bq:alone"], before = keys.map((key) => kept.get(key)), real = globalThis.matchMedia;
  sound.renew();
  const [, band, hits] = (await sound.wake(), gains.slice(-4)); // out, band, hits, tension
  const gain = () => [band!.gain.last!, hits!.gain.last!];
  try {
    for (const phone of [false, true]) {
      (globalThis as any).matchMedia = (query: string) => ({ matches: phone && query === "(pointer: coarse)" });
      const own = phone ? [15, 20] : [25, 45];
      for (const [i, [saved, music, lone]] of ([
        [undefined, [25, 45], own],
        [{ off: true, loud: 50, effects: 70 }, [25, 45], own], [{ off: true, loud: 40, effects: 55, v: 2 }, [25, 45], own], // only the switch was used
        [{ off: true, loud: 20, effects: 25, v: 3 }, [20, 25], phone ? own : [20, 25]], [{ off: true, loud: 40, effects: 55, v: 3 }, [25, 45], phone ? [40, 55] : own], // a phone had its own usual ones by then, for what it plays itself
        [{ loud: 40, effects: 60, v: 2 }, [40, 60], [40, 60]], [{ loud: 40, effects: 55, v: 4 }, [40, 55], [40, 55]],
      ] as const).entries()) {
        for (const key of keys) saved ? kept.set(key, JSON.stringify(saved)) : kept.delete(key);
        const opened = (await import(`../src/client/music?device=${phone ? "phone" : "computer"}-${i}`)) as typeof import("../src/client/music");
        expect([opened.music.value.loud, opened.music.value.effects, opened.lone.value.loud, opened.lone.value.effects]).toEqual([...music, ...lone]);
        if (i) continue;
        const tried = gain(), hall = opened.wallMusic(), big = gain();
        hall.stop();
        opened.playsAlone(true);
        const played = gain();
        opened.playsAlone(false);
        expect(big.map((n) => n.toFixed(3))).toEqual(["0.125", "0.302"]);
        for (const heard of [tried, played]) heard.forEach((n, part) => (phone ? expect(n).toBeLessThan(big[part]! * 0.6) : expect(n).toBeCloseTo(big[part]!)));
      }
    }
  } finally {
    globalThis.matchMedia = real;
    keys.forEach((key, i) => (before[i] === undefined ? kept.delete(key) : kept.set(key, before[i]!)));
  }
});

test("another device of the host tells the room only what was changed on it, and keeps a song that is not there", async () => {
  const { changed, heard: merged } = await import("../src/client/tune");
  const room = { choice: "own", loud: 40, effects: 55, off: false, stopped: false, by: "one" }, agreed = { choice: "none", loud: 40, effects: 55, off: false, stopped: false };
  expect(changed(agreed, agreed, room)).toBeNull();
  expect(changed({ ...agreed, stopped: true }, agreed, room)).toEqual({ ...room, stopped: true });
  expect(changed(agreed, agreed, undefined)).toEqual(agreed); // the first word is the device's that opened it
  // A volume moved here this very moment is not taken back by what comes meanwhile.
  expect(merged({ ...room, choice: "silent-night", loud: 20 }, { ...agreed, loud: 90 }, agreed)).toMatchObject({ choice: "silent-night", loud: 90 });
});
