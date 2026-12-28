import { plugin } from "bun";
import { beforeEach, expect, test } from "bun:test";

// The browser's sound, as far as the big screen uses it.
class Param {
  value = 1;
  plan: [to: number, from: number][] = [];
  setTargetAtTime(to: number, from: number) { this.plan.push([to, from]); return this; }
  cancelScheduledValues(from: number) { this.plan = this.plan.filter(([, at]) => at < from); }
  /** Where it ends up. */
  get last() { return this.plan.toSorted((a, b) => a[1] - b[1]).at(-1)?.[0]; }
}
const gains: { gain: Param }[] = [];
class Context {
  currentTime = 10; state = "suspended"; destination = {};
  onstatechange: (() => void) | null = null;
  constructor() { context = this; }
  resume() { this.state = "running"; queueMicrotask(() => this.onstatechange?.()); return Promise.resolve(); }
  node = () => ({ connect: (to: unknown) => to });
  createGain() { const one = { gain: new Param(), ...this.node() }; gains.push(one); return one; }
  createDynamicsCompressor = this.node; createMediaElementSource = this.node;
}
let context: Context, touching = false;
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
plugin({ name: "vite's list of files", setup: (b) => void b.onLoad({ filter: /src\/client\/music\.ts$/ }, async ({ path }) => ({ loader: "ts", contents: (await Bun.file(path).text()).replace(/import\.meta\.glob<string>\([^)]*\)/, "new Proxy({}, { get: (_, name) => String(name) })") })) });
const { sound } = await import("../src/client/sound");
const { follow, music, refused, setMusic, wallMusic } = await import("../src/client/music");

const touch = (what = "pointerdown") => { touching = true; for (const act of [...(on.get(what) ?? [])]) act(); touching = false; };
const settle = () => new Promise((r) => setTimeout(r, 5));
const playing = () => Player.all.filter((p) => !p.paused).map((p) => p.src.replace("./hymns/", ""));
let wall: ReturnType<typeof wallMusic> | null = null;
beforeEach(() => { wall?.stop(); wall = null; sound.mute(false); setMusic({ choice: "none", loud: 50 }); });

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
