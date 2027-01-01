import type { Tune as Chosen } from "../shared/protocol";
import type { Text } from "../shared/text";
import { cues } from "./cues";
import { sound } from "./sound";
import { inHand, store } from "./store";

/** Where each comes from, and that it is free to use: docs/hymns.md. */
export const HYMNS = {
  "amazing-grace": { ro: "Mărețul har", en: "Amazing Grace" },
  "holy-holy-holy": { ro: "Sfânt, sfânt, sfânt", en: "Holy, Holy, Holy" },
  "what-a-friend": { ro: "O, ce Prieten am în Isus", en: "What a Friend We Have in Jesus" },
  "nearer-my-god": { ro: "Mai aproape, Doamne", en: "Nearer, My God, to Thee" },
  "abide-with-me": { ro: "Rămâi cu mine", en: "Abide with Me" },
  "joyful-joyful": { ro: "Oda bucuriei", en: "Joyful, Joyful, We Adore Thee" },
  "silent-night": { ro: "Noapte de vis", en: "Silent Night" },
} satisfies Record<string, Text>;
type Hymn = keyof typeof HYMNS;
const FILES = import.meta.glob<string>("./hymns/*.mp3", { eager: true, query: "?url", import: "default" });

/** `own`: when the person's own song was chosen, and its name. The song itself is in this browser's own store, and nowhere else. */
export interface Music { choice: Hymn | "game" | "own" | "none"; loud: number; effects: number; own?: { at: number; name: string }; /** The host stopped it: the effects go on. */ stopped?: boolean; /** A song of the host's own plays, which is on another device of theirs. */ elsewhere?: boolean }
const KEY = "bq:music", LONE = "bq:alone";
const USUAL: Music = { choice: "game", loud: 25, effects: 45 };
/** What a phone itself plays starts quieter: it is near the ear, and the big screen has a hall to fill. */
const OWN = inHand() ? { loud: 15, effects: 20 } : { loud: USUAL.loud, effects: USUAL.effects };
const volume = (n: unknown, usual: number) => (typeof n === "number" && n >= 0 && n <= 100 ? n : usual);

/** Whatever was chosen, both volumes were kept with it. These were the usual ones, by the version they were kept with: they say that nobody had moved them, and the usual ones of today count. */
const WAS: Record<number, { loud: number; effects: number }> = { 0: { loud: 50, effects: 70 }, 2: { loud: 40, effects: 55 }, 3: { loud: 40, effects: 55 } }, SINCE = 4;
const WAS_NEAR: typeof WAS = { ...WAS, 3: { loud: 20, effects: 25 } }; // what a phone itself plays had its own by then
function saved<T extends { loud: number; effects: number }>(key: string): Partial<T> {
  const { v = 0, ...kept } = JSON.parse(localStorage.getItem(key) ?? "{}") as Partial<T> & { v?: number }, was = (key === LONE && inHand() ? WAS_NEAR : WAS)[v];
  return was && kept.loud === was.loud && kept.effects === was.effects ? { ...kept, loud: undefined, effects: undefined } as Partial<T> : kept as Partial<T>;
}
const save = (key: string, value: object) => localStorage.setItem(key, JSON.stringify({ ...value, v: SINCE }));

function read(): Music {
  try {
    const { choice, loud, effects, own, stopped } = saved<Music>(KEY);
    const known = choice && (Object.hasOwn(HYMNS, choice) || choice === "none" || (choice === "own" && own));
    return { choice: known ? choice : USUAL.choice, loud: volume(loud, USUAL.loud), effects: volume(effects, USUAL.effects), own, stopped: stopped === true };
  } catch {
    return USUAL;
  }
}
/** What the host chose. It is kept in this browser, so the big screen opened from here has it at once. */
export const music = store<Music>(read());
const heard = (n: number) => (n / 100) ** 1.5; // half way sounds like half as loud
/** How loud the game is for somebody who plays alone, and whether it is off: kept apart, so that a phone silenced in the evening silences no big screen on Sunday. */
export interface Lone { loud: number; effects: number; off: boolean }
function readLone(): Lone {
  try {
    const { loud, effects, off } = saved<Lone>(LONE);
    return { loud: volume(loud, OWN.loud), effects: volume(effects, OWN.effects), off: off === true };
  } catch {
    return { ...OWN, off: false };
  }
}
export const lone = store<Lone>(readLone());
export function setLone(change: Partial<Lone>) {
  lone.set({ ...lone.value, ...change });
  save(LONE, lone.value);
}
let alone = false, tastes = false, walls = 0; // `tastes`: the host listens to one before choosing it, also while the big screen's is stopped; `walls`: this window is the big screen
const loudness = () => {
  const { loud, effects } = alone ? lone.value : music.value, near = !alone && !walls; // the big screen's volume, tried out on the host's own device: on a phone as much quieter as all that it plays
  sound.music = !alone && !tastes && music.value.stopped ? 0 : heard(near ? (loud * OWN.loud) / USUAL.loud : loud);
  sound.effects = heard(near ? (effects * OWN.effects) / USUAL.effects : effects);
};
/** From here until told otherwise somebody plays alone in this window, and hears it as they chose. */
export function playsAlone(on: boolean) {
  alone = on;
  loudness();
  sound.alone(on ? lone.value.off : null);
}
lone.watch(() => alone && playsAlone(true));
globalThis.addEventListener("storage", (e: StorageEvent) => e.key === LONE && lone.set(readLone()));
music.watch(loudness);
loudness(); // what was kept counts from the first sound on
globalThis.addEventListener("storage", (e: StorageEvent) => e.key === KEY && music.set(read()));
export function setMusic(change: Partial<Music>) {
  music.set({ ...music.value, ...(change.choice && { elsewhere: false }), ...change });
  save(KEY, music.value);
}

/**
 * The host, at another computer, chose this. Only what is new since `before` counts: what was picked at the big screen itself stays when the host moves the volume.
 * A song of theirs is not here: then nothing plays, unless this browser has one too.
 */
export function follow({ choice, loud, effects, off, stopped = false }: Chosen, before?: Chosen) {
  const here = Object.hasOwn(HYMNS, choice) || choice === "game" || (choice === "own" && music.value.own);
  if (choice !== before?.choice) setMusic({ choice: here ? (choice as Music["choice"]) : "none", elsewhere: choice === "own" && !here });
  if (loud !== before?.loud) setMusic({ loud });
  if (effects !== undefined && effects !== before?.effects) setMusic({ effects });
  if (stopped !== (before && before.stopped === true)) setMusic({ stopped });
  if (off !== before?.off) sound.mute(off);
}

// The person's own song
const MOST = 40 * 1024 * 1024;
export class NoSong extends Error {
  constructor(readonly why: "kind" | "big" | "room") {
    super(why);
  }
}
function songs<T>(mode: IDBTransactionMode, act: (all: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((ok, no) => {
    const open = indexedDB.open("bible-quiz", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("songs");
    open.onerror = () => no(open.error);
    open.onsuccess = () => {
      const work = open.result.transaction("songs", mode), asked = act(work.objectStore("songs"));
      work.oncomplete = () => (open.result.close(), ok(asked.result));
      work.onabort = work.onerror = () => (open.result.close(), no(work.error));
    };
  });
}
/** Whether this browser can play the file: its name and what it says it is can both be wrong. */
const plays = (file: Blob) => new Promise<boolean>((ok) => {
  const song = new Audio(), at = URL.createObjectURL(file);
  const end = (can: boolean) => (clearTimeout(late), song.removeAttribute("src"), URL.revokeObjectURL(at), ok(can));
  const late = setTimeout(end, 10_000, false);
  song.onloadeddata = () => end(song.duration > 0);
  song.onerror = () => end(false);
  song.preload = "auto";
  song.src = at;
});
export async function takeSong(file: File) {
  if (/^(video|image|text)\//.test(file.type)) throw new NoSong("kind");
  if (file.size > MOST) throw new NoSong("big");
  if (!(await plays(file))) throw new NoSong("kind");
  await songs("readwrite", (all) => all.put(file, "own")).catch(() => { throw new NoSong("room"); });
  void navigator.storage?.persist?.().catch(() => {}); // so that the browser doesn't clear it when it wants room
  setMusic({ choice: "own", own: { at: Date.now(), name: file.name.replace(/\.\w{2,4}$/, "").slice(0, 80) } });
}
export async function dropSong() {
  setMusic({ choice: music.value.choice === "own" ? "none" : music.value.choice, own: undefined });
  await songs("readwrite", (all) => all.delete("own")).catch(() => {});
}

// Playing
/** One player for every song. Safari lets a page start a song by itself only in a player that was opened by a touch: `ready` is called in each. */
let player: HTMLAudioElement | null = null;
sound.onNew(() => ((player = null), (on = null)));
/** The browser would not start the song: the next touch does. */
export const refused = store(false);
function ready() {
  if (!player) {
    player = new Audio();
    player.loop = true;
    sound.carry(player);
  }
  if (!on) player.load();
}
let on: { what: string; at: string } | null = null;
function start() {
  const mine = on;
  player!.play().then(() => mine === on && refused.set(false), (e: Error) => mine === on && e.name === "NotAllowedError" && refused.set(true));
}
type Moment = "lobby" | "rest";
/** Plays this, round and round, instead of what was playing. A song is loaded only now. The game's own goes with the `moment`: while people wait, or between two questions. */
function put(choice: Music["choice"] | null, moment: Moment) {
  cues.music(choice === "game" ? moment : null);
  const what = choice === null || choice === "game" || choice === "none" ? "" : choice === "own" ? `own ${music.value.own?.at}` : choice;
  if ((on?.what ?? "") === what) return void (refused.value && start());
  if (on) {
    player!.pause();
    player!.removeAttribute("src");
    URL.revokeObjectURL(on.at);
    on = null;
    refused.set(false);
  }
  if (!what) return;
  loudness();
  const mine = (on = { what, at: "" });
  if (choice !== "own") {
    player!.src = FILES[`./hymns/${choice}.mp3`]!;
    return start();
  }
  void songs<Blob | undefined>("readonly", (all) => all.get("own")).catch(() => undefined).then((file) => {
    if (!file || mine !== on) return;
    player!.src = mine.at = URL.createObjectURL(file);
    start();
  });
}

/** The host listens before choosing: meanwhile the big screen, if it is open in this browser, holds its own. */
const windows = "BroadcastChannel" in globalThis ? new BroadcastChannel("bq:music") : null;
let listening = false;
export function listen(choice: Music["choice"] | null) {
  tastes = Boolean(choice);
  loudness();
  if (choice) {
    void sound.wake().then(() => listening && put(choice, "lobby")); // the first time, it is awake only then
    ready();
  }
  if (Boolean(choice) !== listening) windows?.postMessage((listening = Boolean(choice)));
  put(choice, "lobby");
}
addEventListener("pagehide", () => listening && listen(null));

/** The big screen's music, from here until `stop`. */
export function wallMusic() {
  let moment: Moment = "rest", held: ReturnType<typeof setTimeout> | undefined, open = true;
  walls++;
  loudness();
  const now = () => void (open && sound.awake && player && put(held ? null : music.value.choice, moment));
  const hold = ({ data }: MessageEvent<boolean>) => {
    clearTimeout(held);
    held = data ? setTimeout(() => ((held = undefined), now()), 180_000) : undefined; // should that window vanish
    now();
  };
  windows?.addEventListener("message", hold);
  const seen = () => document.visibilityState !== "hidden" && sound.back();
  document.addEventListener("visibilitychange", seen);
  const leave = [music.watch(now), sound.watch(now), sound.wakeOnTouch(() => (ready(), now())), () => document.removeEventListener("visibilitychange", seen)];
  return {
    play: (next: Moment) => ((moment = next), now()),
    stop: () => (open && walls--, (open = false), loudness(), clearTimeout(held), leave.forEach((l) => l()), windows?.removeEventListener("message", hold), put(null, "rest")),
  };
}
