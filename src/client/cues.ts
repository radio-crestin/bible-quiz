/** The recorded sounds of a game (docs/sounds.md), and when each is heard. Only the big screen plays them, and the page of a player who is alone or somewhere else (alone.ts); a file is loaded only once it wakes. */
import { HOLD_MS } from "./pace";
import { sound } from "./sound";
import { bufferOf } from "./sound-files";
import { type Kind, PART, lengthOf, next, take } from "./tunes";

const CUES = ["join", "question", "answers", "last", "hold", "right", "board", "climb", "roll", "roll-long", "third", "second", "win", "boom1", "boom2", "boom3", "boom4"] as const;
const ALONE = ["question", "answers", "last", "right", "wrong", "board", "win"] as const;
/** What is heard on a battle's map, over all else: land that is won or lost, an attack, a tower or a whole base that falls, towers that are built, and a defence that held. Asked for only once a battle begins. */
const BATTLE = ["land", "land-lost", "charge", "tower", "base", "built", "holds"] as const;
export type Cue = (typeof CUES)[number] | (typeof ALONE)[number] | (typeof BATTLE)[number];
/** Whether somebody plays alone in this window: each sound of theirs has a calmer one, `alone-` and its name, as long and with its strokes at the same moments. */
let calm = false;
/** In a battle something is heard every few seconds, for a quarter of an hour: so the sounds that any game has are softer there, as its own are. */
const HUSH = 0.6;
let hushed = false;
const MORE = 0.25; // a tune's file begins with this much of nothing, so that no browser's cut of an mp3 is heard
const AHEAD = 8; // seconds before a tune ends, the file of the next one is asked for
/** How slowly one tune goes and another comes, in seconds: both at once, so that one turns into the other. */
const OVER = 2.4;
const REST = 0.9;
const LAST = 5, RINGS = 1.5; // seconds of `last` before its stroke, which falls when the time is up, and after it
const ROLLS = { roll: 0.95, "roll-long": 2.6 } as const;
const HOLD = HOLD_MS / 1000;

const files = new Map<string, Promise<AudioBuffer | null>>();
/** `cue`: one of the sounds, or a tune by its name. */
function load(cue: Cue | { tune: string }): Promise<AudioBuffer | null> {
  const { audio } = sound.desk!;
  const name = typeof cue === "object" ? `tunes/${cue.tune}` : `sounds/${calm && ([...ALONE, ...BATTLE] as readonly Cue[]).includes(cue) ? `alone-${cue}` : cue}`;
  let file = files.get(name);
  if (!file) {
    file = bufferOf(name, audio).catch(() => (files.delete(name), null)); // asked for again the next time
    files.set(name, file);
  }
  return file;
}
const thinking = (): Kind => (calm ? "alone-think" : "think");

interface Voice { by?: "music" | "tension" | "effects"; /** `all`: also a stroke that would ring out. */ stop: (fade?: number, all?: boolean) => void }
const voices = new Set<Voice>(); // all that is heard, or about to be
const NEAR = 0.25; // the server's clock and this one agree to about this
/** Plays one from second `from` of it, `at` seconds from now. One that must fit what is on the screen is entered late rather than played late; a short one that comes too late is left out. */
function start(cue: Cue | { tune: string }, { at = 0, from = 0, long, rings = 0, fits = false, by = "effects", comes, ebbs = 0, waits = 0.3 }: { at?: number; from?: number; long?: number; rings?: number; fits?: boolean; by?: "music" | "tension" | "effects"; /** how loud, next to its file, and how slowly it comes in */ comes?: { to: number; in: number }; /** how slowly it goes once it was played for `long` */ ebbs?: number; /** how late, in seconds, it may still come */ waits?: number } = {}): Voice {
  const { desk } = sound;
  if (!desk || !sound.awake) return { stop: () => {} };
  const { audio } = desk, due = audio.currentTime + at, tune = typeof cue === "object", out = audio.createGain();
  if (hushed && by === "effects" && !(BATTLE as readonly unknown[]).includes(cue)) out.gain.value = HUSH;
  let source: AudioBufferSourceNode | null = null, over = false;
  out.connect(desk[by]);
  void load(cue).then((file) => {
    if (tune) files.delete(`tunes/${cue.tune}`); // a minute of music takes 20 MB here, and comes from the browser's own store the next time
    if (!file || over) return void voices.delete(voice);
    const late = Math.max(0, audio.currentTime - due);
    if (late > (fits ? (long ?? Infinity) : waits)) return void voices.delete(voice);
    source = audio.createBufferSource();
    source.buffer = file;
    source.onended = () => voices.delete(voice);
    source.connect(out);
    if (comes) {
      out.gain.value = comes.in ? 0 : comes.to;
      if (comes.in) out.gain.setTargetAtTime(comes.to, due + late, comes.in / 3);
    }
    source.start(due + late, (tune ? MORE : 0) + from + (fits ? late : 0));
    if (long === undefined) return;
    if (ebbs) out.gain.setTargetAtTime(0, due + long, ebbs / 3);
    source.stop(due + long + ebbs * 2);
  });
  const voice: Voice = {
    by,
    stop(fade = 0.09, all = false) {
      if (!all && rings && audio.currentTime > due + long! - rings - NEAR) return; // its stroke has fallen, or is about to: it rings out
      over = true;
      out.gain.setTargetAtTime(0, audio.currentTime, fade / 3);
      source?.stop(audio.currentTime + fade * 2);
    },
  };
  voices.add(voice);
  return voice;
}

/**
 * Music of one kind, tune after tune, until it is stopped. `left`: for so many seconds, and the time is up just where a part of a tune ends, so it begins with whichever part makes that so.
 */
function band(kind: Kind, { by, to = 1, comes, left }: { by: "music" | "tension"; to?: number; comes: number; left?: number }): Voice {
  const { desk } = sound;
  if (!desk || !sound.awake) return { stop: () => {} };
  const { audio } = desk, up = left === undefined ? Infinity : audio.currentTime + left;
  let playing: Voice[] = [], timer: ReturnType<typeof setTimeout>;
  const go = (due: number, slowly: number) => {
    const name = take(kind), whole = lengthOf(kind, name), rest = up - due;
    let from = 0;
    if (slowly && left !== undefined) { // the parts where it may begin; of those after which it lasts until the end, any
      const first = (((whole - left) % PART) + PART) % PART, all = Array.from({ length: whole / PART }, (_, i) => first + i * PART), fit = all.filter((one) => one + left <= whole);
      from = (fit.length ? fit : all.slice(0, 1))[Math.floor(Math.random() * (fit.length || 1))]!;
    }
    const ends = due + whole - from, goesOn = rest > whole - from + 0.01;
    playing = [...playing.slice(-1), start({ tune: name }, { at: due - audio.currentTime, from, fits: true, by, comes: { to, in: slowly }, ...(!goesOn && { long: rest, ebbs: 0.5 }) })];
    if (!goesOn) return;
    timer = setTimeout(() => {
      void load({ tune: next(kind) });
      timer = setTimeout(() => go(ends, 0), (ends - audio.currentTime - 1) * 1000); // the last one still rings when it comes
    }, (ends - audio.currentTime - AHEAD) * 1000);
  };
  go(audio.currentTime, comes);
  return { by, stop: (fade = OVER, all) => (clearTimeout(timer), playing.forEach((voice) => voice.stop(fade, all))) };
}

/** What gives way to whatever comes next: the tension, the breath before the answer, a drum roll. */
let held: Voice[] = [];
/** The music of the moment. */
let bed: { voice: Voice; kind: Kind } | null = null;
/** Lets go of what gives way, and of the thinking no faster than in `calmly` seconds. The music that it kept silent comes back, unless what is next holds it back again. */
function free(fade?: number, all?: boolean, calmly = 0) {
  const thought = held.some(({ by }) => by === "tension");
  held.forEach((voice) => voice.stop(voice.by === "tension" ? Math.max(fade ?? 0, calmly) : fade, all));
  held = [];
  if (thought) sound.duck(0);
  return thought;
}
function still(fade?: number, all?: boolean) {
  free(fade, all);
  bed?.voice.stop(fade ?? OVER, all);
  bed = null;
}
sound.onNew(() => (still(0, true), voices.clear()));
const quiet = (fade?: number) => void (free(fade, false, 0.6) && sound.desk && load({ tune: next(thinking()) }));
const one = (cue: Cue, at = 0) => (quiet(), void start(cue, { at }));
/** Alone, who presses on is not followed by the sound of what they left. */
const brief = (cue: Cue, at = 0) => (quiet(), void held.push(start(cue, { at })));

export const cues = {
  /** From now on the sounds are those of a game played alone, or those of a game with others again. */
  calm: (on: boolean) => void (calm = on),
  /** All of them at once, when the big screen wakes; or those that a player's own page needs (`alone`). */
  prepare(alone = false) {
    if (!sound.desk) return;
    void load({ tune: next(thinking()) });
    (alone ? ALONE : CUES).forEach(load);
  },
  /** And those of a battle, while there is one. */
  arm(battle: boolean) {
    hushed = battle;
    if (battle && sound.desk) BATTLE.forEach(load);
  },
  quiet,
  join: () => void start("join"),
  question: () => (one("question"), sound.duck(1.8, 0.35)),
  answers: (at = 0) => void start("answers", { at }), // seconds from now
  /** A tune while they think, which ends just as the time is up; the last five seconds have a clock over it, whose stroke falls then. Whatever music there was is silent meanwhile, and comes back after it. */
  think(left: number) {
    quiet();
    if (left <= 0) return;
    if (left > 2) held.push(band(thinking(), { by: "tension", comes: 1.4, left }));
    held.push(start("last", { at: Math.max(0, left - LAST), from: Math.max(0, LAST - left), fits: true, long: Math.min(left, LAST) + RINGS, rings: RINGS, by: "tension" }));
    sound.duck(left + 1, 0, true);
  },
  /** The breath, while the music of the question fades, then the answer lights up: `HOLD_MS` later. */
  answer() {
    quiet(HOLD * 0.8);
    held.push(start("hold"));
    void start("right", { at: HOLD });
    sound.duck(HOLD + 1, 0);
  },
  board: () => (one("board"), sound.duck(1, 0.4)),
  climb: () => void start("climb"),
  /** In a battle: the map comes, and it is this player's turn; then what happens on it, one after another. `as`: how loud, next to its file, as what others win among themselves is quieter. */
  map: () => (sound.duck(1.6), brief("board")),
  turn: () => void start("climb"),
  marks: () => void start("join"),
  onMap(cue: (typeof BATTLE)[number], { as = 1, at = 0 }: { as?: number; at?: number } = {}) {
    if (!at) quiet();
    sound.duck(at + (cue === "base" ? 4.2 : 1.9), 0.25);
    held.push(start(cue, { at, waits: 1 /* a slow phone is as late with the map itself */, ...(as !== 1 && { comes: { to: as, in: 0 } }) }));
  },
  /** Drums that end in `seconds`, when a place shows. */
  roll(seconds: number) {
    quiet();
    const cue = seconds > 1.5 ? "roll-long" : "roll", wait = seconds - ROLLS[cue];
    held.push(start(cue, { at: Math.max(0, wait), from: Math.max(0, -wait), fits: true, long: Math.min(seconds, ROLLS[cue]) + 0.4 }));
    sound.duck(seconds + 2, 0);
  },
  place: (rank: number) => one(rank === 2 ? "second" : "third"),
  win: () => (one("win"), sound.duck(5, 0)),
  boom: (n: number) => void start((["boom1", "boom2", "boom3", "boom4"] as const)[n % 4]!),
  /** What the effects sound like now, for whoever moves their volume. */
  sample: () => void sound.wake().then(() => start("question")),
  /** And the music, unless it is heard already. */
  taste: () => void (!bed && !held.some(({ by }) => by === "tension") && held.push(band(thinking(), { by: "tension", comes: 0.3, left: 2 }))),
  // Alone nobody waits for the others, so there is no breath before the answer, which also says whether theirs was right.
  asks: () => (brief("question"), sound.duck(1.4, 0.35)),
  told: ({ right, answered }: { right: boolean; answered: boolean }) => (brief(right ? "right" : "wrong", answered ? 0 : 0.6), sound.duck(answered ? 0.9 : 1.5, 0.15)), // after the last stroke, when the time ran out
  over: (points: boolean) => (brief(points ? "win" : "board"), sound.duck(points ? 5 : 1.6, 0)),
  /** They went away, or want none of it: not even what still rings. */
  silence() {
    const fade = document.visibilityState === "hidden" ? 0 : 0.3; // at once where the sound stops with it: what is left of it would be heard when they are back
    still(fade, true);
    voices.forEach((voice) => voice.stop(fade, true));
  },
  /**
   * The music of this moment, until told otherwise: `lobby` while people wait, before a game and after it, `rest` between its questions. One turns into the other. `as`: how loud, next to its file.
   * Alone the quiet tunes are for both.
   */
  music(moment: "lobby" | "rest" | null, as = 1) {
    const kind = moment && (calm ? "rest" : moment);
    if (bed?.kind === kind) return;
    bed?.voice.stop();
    bed = kind && sound.awake ? { voice: band(kind, { by: "music", to: as * (kind === "rest" ? REST : 1), comes: OVER }), kind } : null;
  },
};
