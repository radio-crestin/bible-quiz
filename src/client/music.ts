import type { Text } from "../shared/text";
import { type Tune, loop, sound } from "./sound";
import { store } from "./store";

/** Where each comes from, and that it is free to use: HYMNS.md. */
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
export interface Music { choice: Hymn | "game" | "own" | "none"; loud: number; own?: { at: number; name: string } }
const KEY = "bq:music";
const USUAL: Music = { choice: "game", loud: 50 };

function read(): Music {
  try {
    const { choice, loud, own } = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Music>;
    const known = choice && (choice in HYMNS || choice === "none" || (choice === "own" && own));
    return { choice: known ? choice : USUAL.choice, loud: typeof loud === "number" && loud >= 0 && loud <= 100 ? loud : USUAL.loud, own };
  } catch {
    return USUAL;
  }
}
/** What the host chose. It is kept in this browser, so the big screen opened from here has it at once. */
export const music = store<Music>(read());
const loudness = () => void (sound.music = (music.value.loud / 100) ** 1.5);
music.watch(loudness);
globalThis.addEventListener("storage", (e: StorageEvent) => e.key === KEY && music.set(read()));
export function setMusic(change: Partial<Music>) {
  music.set({ ...music.value, ...change });
  localStorage.setItem(KEY, JSON.stringify(music.value));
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
let on: { what: string; stop: () => void } | null = null;
/** Plays this, round and round, instead of what was playing. A song is loaded only now. */
function put(choice: Music["choice"] | null, tune: Tune | null) {
  loop(choice === "game" ? tune : null);
  const what = choice === null || choice === "game" || choice === "none" ? "" : choice === "own" ? `own ${music.value.own?.at}` : choice;
  if ((on?.what ?? "") === what) return;
  on?.stop();
  on = null;
  if (!what) return;
  loudness();
  const song = new Audio();
  let over = false, at = "";
  on = { what, stop: () => { over = true; song.pause(); song.removeAttribute("src"); URL.revokeObjectURL(at); } };
  song.loop = true;
  sound.carry(song);
  void (async () => {
    if (choice === "own") {
      const file = await songs<Blob | undefined>("readonly", (all) => all.get("own")).catch(() => undefined);
      if (!file || over) return;
      song.src = at = URL.createObjectURL(file);
    } else song.src = FILES[`./hymns/${choice}.mp3`]!;
    await song.play().catch(() => {});
  })();
}

/** The host listens before choosing: meanwhile the big screen, if it is open in this browser, holds its own. */
const windows = "BroadcastChannel" in globalThis ? new BroadcastChannel("bq:music") : null;
let listening = false;
export function listen(choice: Music["choice"] | null) {
  if (choice) sound.wake();
  if (Boolean(choice) !== listening) windows?.postMessage((listening = Boolean(choice)));
  put(choice, "lobby");
}
addEventListener("pagehide", () => listening && listen(null));

/** The big screen's music, from here until `stop`: `tune` says what the game's own would play now. */
export function wallMusic() {
  let tune: Tune | null = null, held: ReturnType<typeof setTimeout> | undefined, open = true;
  const now = () => open && sound.awake && put(held ? null : music.value.choice, held ? null : tune);
  const hold = ({ data }: MessageEvent<boolean>) => {
    clearTimeout(held);
    held = data ? setTimeout(() => ((held = undefined), now()), 180_000) : undefined; // should that window vanish
    now();
  };
  windows?.addEventListener("message", hold);
  const leave = [music.watch(now), sound.watch(now), sound.wakeOnTouch()];
  return {
    play: (next: Tune | null) => ((tune = next), now()),
    stop: () => ((open = false), clearTimeout(held), leave.forEach((l) => l()), windows?.removeEventListener("message", hold), put(null, null)),
  };
}
