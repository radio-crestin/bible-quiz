/** The recorded sounds of a game (SOUNDS.md), and when each is heard. Only the big screen plays them; a file is loaded only once it wakes. */
import { HOLD_MS } from "./pace";
import { sound } from "./sound";

const FILES = import.meta.glob<string>("./sounds/*.mp3", { eager: true, query: "?url", import: "default" });
const CUES = ["lobby", "join", "question", "answers", "think", "last", "hold", "right", "board", "climb", "roll", "roll-long", "third", "second", "win", "boom1", "boom2", "boom3", "boom4"] as const;
export type Cue = (typeof CUES)[number];
/** Two go round. Their files hold a little more at both ends, so that no browser's cut of an mp3 is heard. */
const MORE = 0.25;
const ROUND: Partial<Record<Cue, number>> = { lobby: 19.2, think: 8 };
const LAST = 5, RINGS = 1.5; // seconds of `last` before its stroke, which falls when the time is up, and after it
const ROLLS = { roll: 0.95, "roll-long": 2.6 } as const;
const HOLD = HOLD_MS / 1000;

const files = new Map<Cue, Promise<AudioBuffer | null>>();
function load(cue: Cue): Promise<AudioBuffer | null> {
  const { audio } = sound.desk!;
  let file = files.get(cue);
  if (!file) {
    file = fetch(FILES[`./sounds/${cue}.mp3`]!).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status))).then((all) => audio.decodeAudioData(all)).catch(() => (files.delete(cue), null)); // asked for again the next time
    files.set(cue, file);
  }
  return file;
}

interface Voice { stop: (fade?: number) => void }
const NEAR = 0.25; // the server's clock and this one agree to about this
/** Plays one from second `from` of it, `at` seconds from now. One that must fit what is on the screen is entered late rather than played late; a short one that comes too late is left out. */
function start(cue: Cue, { at = 0, from = 0, long, rings = 0, fits = false, by = "effects" }: { at?: number; from?: number; long?: number; rings?: number; fits?: boolean; by?: "music" | "tension" | "effects" } = {}): Voice {
  const { desk } = sound;
  if (!desk || !sound.awake) return { stop: () => {} };
  const { audio } = desk, due = audio.currentTime + at, round = ROUND[cue], out = audio.createGain();
  let source: AudioBufferSourceNode | null = null, over = false;
  out.connect(desk[by]);
  void load(cue).then((file) => {
    if (!file || over) return;
    const late = Math.max(0, audio.currentTime - due);
    if (late > (fits || round ? (long ?? Infinity) : 0.3)) return;
    source = audio.createBufferSource();
    source.buffer = file;
    if (round) [source.loop, source.loopStart, source.loopEnd] = [true, MORE, MORE + round];
    source.connect(out);
    source.start(due + late, (round ? MORE : 0) + from + (fits || round ? late : 0));
    if (long !== undefined) source.stop(due + long);
  });
  return {
    stop(fade = 0.09) {
      if (rings && audio.currentTime > due + long! - rings - NEAR) return; // its stroke has fallen, or is about to: it rings out
      over = true;
      out.gain.setTargetAtTime(0, audio.currentTime, fade / 3);
      source?.stop(audio.currentTime + fade * 2);
    },
  };
}

/** What gives way to whatever comes next: the tension, the breath before the answer, a drum roll. */
let held: Voice[] = [];
let lobby: Voice | null = null;
function quiet(fade?: number) {
  held.forEach((voice) => voice.stop(fade));
  held = [];
}
const one = (cue: Cue, at = 0) => (quiet(), void start(cue, { at }));

export const cues = {
  /** All of them at once, when the big screen wakes. */
  prepare: () => void (sound.desk && CUES.forEach(load)),
  quiet,
  join: () => void start("join"),
  question: () => (sound.duck(3.2, 0.1), one("question")),
  answers: (at = 0) => void start("answers", { at }), // seconds from now
  /** A heartbeat while they think, then the last five seconds, whose stroke falls when the time is up. The band is silent meanwhile. */
  think(left: number) {
    quiet();
    if (left <= 0) return;
    const calm = left - LAST;
    if (calm > 0) held.push(start("think", { long: calm + 0.04, by: "tension" }));
    held.push(start("last", { at: Math.max(0, calm), from: Math.max(0, -calm), fits: true, long: Math.min(left, LAST) + RINGS, rings: RINGS, by: "tension" }));
    sound.duck(left + 1, 0, true);
  },
  /** The breath, then the answer lights up: `HOLD_MS` later. */
  answer() {
    quiet(0.2);
    held.push(start("hold"));
    void start("right", { at: HOLD });
    sound.duck(HOLD + 3, 0);
  },
  board: () => (sound.duck(1.6), one("board")),
  climb: () => void start("climb"),
  /** Drums that end in `seconds`, when a place shows. */
  roll(seconds: number) {
    quiet();
    const cue = seconds > 1.5 ? "roll-long" : "roll", wait = seconds - ROLLS[cue];
    held.push(start(cue, { at: Math.max(0, wait), from: Math.max(0, -wait), fits: true, long: Math.min(seconds, ROLLS[cue]) + 0.4 }));
    sound.duck(seconds + 2, 0);
  },
  place: (rank: number) => one(rank === 2 ? "second" : "third"),
  win: () => (sound.duck(6, 0), one("win")),
  boom: (n: number) => void start((["boom1", "boom2", "boom3", "boom4"] as const)[n % 4]!),
  /** What the effects sound like now, for whoever moves their volume. */
  sample: () => void sound.wake().then(() => start("question")),
  /** The waiting tune, as music: round and round until told otherwise. */
  lobby(on: boolean) {
    if (on === Boolean(lobby)) return;
    if (!on) return void (lobby?.stop(0.6), (lobby = null));
    if (sound.awake) lobby = start("lobby", { by: "music" });
  },
};
