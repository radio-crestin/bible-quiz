/** The way out of every sound, and how loud it is. Only the big screen, the window where its music is chosen, and the page of a player, or of a host, who is not in one room with the others (alone.ts) make one: what they play is in cues.ts and music.ts. */

let audio: AudioContext | null = null;
let out: GainNode;
/** What goes on and on has the volume of the music, what strikes once that of the effects. The band, a tune, steps back for the rest; the tension under a question does not. */
let band: GainNode, tension: GainNode, hits: GainNode;
const TENSE = 1.25; // it has the ear to itself
let level = 1, hit = 1;
let softUntil = 0, soft = 0.25, replaced = false; // the band is held back till then, to this part of its volume; or something else of the music plays instead
let muted = localStorage.getItem("bq:muted") === "1";
let own: boolean | null = null; // whether somebody who plays alone here wants no sound: theirs then counts, not the big screen's
const silent = () => own ?? muted;
const watchers = new Set<() => void>();

const GOES = 0.35, COMES = 0.8; // how slowly the band steps back, and is there again: after three times as many seconds nearly all of it is
const LOUD = 1.5; // before the compressor, which keeps many sounds at once from crackling
/** A video is on, with a sound of its own: the music and the tension under a question are silent meanwhile. */
let film = false;
/** A phone cuts a page's sound off when another app comes in front, or it is locked. Back again it may say that it runs, with a clock that stands still, or refuse to go on: only a new one, made in a touch, is heard then for certain. */
let stuck = false, ran = false;
let vain = 0; // touches that started nothing: here no touch helps
const renewed = new Set<() => void>();
const runs = () => audio?.state === "running" && !stuck;
const LIVES_MS = 350; // until then its clock must have moved
/** Whether it is really heard, a moment from now. */
let looks = 0;
function look(then?: (lives: boolean) => void, again = 9) {
  const mine = audio!, from = mine.currentTime, turn = ++looks;
  setTimeout(() => {
    if (turn !== looks || mine !== audio) return;
    const lives = mine.state === "running" && mine.currentTime > from, before = runs();
    stuck = mine.state === "running" && !lives;
    then?.(lives);
    if (before !== runs()) tell();
    if (stuck && again > 0) look(undefined, again - 1); // a slow one may only need longer
  }, LIVES_MS);
}
/** Browsers allow sound only after a touch or a key in the same window. */
function wake(): Promise<void> {
  if (!audio) {
    [stuck, ran] = [false, false];
    audio = new AudioContext();
    out = audio.createGain();
    out.gain.value = silent() ? 0 : LOUD;
    out.connect(audio.createDynamicsCompressor()).connect(audio.destination);
    band = audio.createGain();
    band.gain.value = film ? 0 : level;
    band.connect(out);
    hits = audio.createGain();
    hits.gain.value = hit;
    hits.connect(out);
    tension = audio.createGain();
    tension.gain.value = film ? 0 : level * TENSE;
    tension.connect(out);
    audio.onstatechange = () => ((ran ||= audio?.state === "running"), tell());
  }
  return audio.state === "running" ? Promise.resolve() : audio.resume().catch(() => {}); // an iPhone also calls it "interrupted", after a call or a lock
}
function renew() {
  if (!audio) return;
  const old = audio;
  old.onstatechange = null;
  void old.close?.().catch(() => {});
  audio = null;
  softUntil = 0; // the next one counts its seconds from the start
  for (const forget of renewed) forget();
}
const tell = () => watchers.forEach((w) => w());
/** The music's volume from now on: also while it is held back, so that a slider pulled down then stays down. For effects that nobody hears it does not step back. `slowly`: how it comes back, or follows a slider. */
function setBand(slowly = 0.1) {
  if (!audio) return;
  const now = audio.currentTime;
  band.gain.cancelScheduledValues(now);
  tension.gain.cancelScheduledValues(now);
  tension.gain.setTargetAtTime(film ? 0 : level * TENSE, now, slowly);
  if (film) return void band.gain.setTargetAtTime(0, now, slowly);
  if (softUntil > now && (hit || replaced)) band.gain.setTargetAtTime(level * soft, now, GOES).setTargetAtTime(level, softUntil, COMES);
  else band.gain.setTargetAtTime(level, now, slowly);
}
function hush(on: boolean, alone = own) {
  [muted, own] = [on, alone];
  if (audio) out.gain.setTargetAtTime(silent() ? 0 : LOUD, audio.currentTime, 0.03);
  tell();
}
// The host's page and the big screen are two windows of one browser: the switch in either turns off both.
globalThis.addEventListener("storage", (e: StorageEvent) => e.key === "bq:muted" && hush(e.newValue === "1"));

export const sound = {
  get muted() {
    return muted;
  },
  get awake() {
    return runs();
  },
  /** The browser holds it back until a touch. */
  get waits() {
    return !runs() && vain < 2;
  },
  /** Nothing is to be heard in this window. */
  get silent() {
    return silent();
  },
  film(on: boolean) {
    if (film === on) return;
    film = on;
    setBand(on ? GOES : COMES);
  },
  wake,
  /** Nobody looks at the page any more. It lets go of the sound by itself, before the phone cuts it off. */
  rest: () => void (audio?.state === "running" && audio.suspend().catch(() => {})),
  /** They look at it again: by itself where the browser lets it, or else at the first touch. */
  back() {
    if (!audio) return;
    void wake();
    look();
  },
  renew,
  /** What was going on in the old one is gone with it, when a new one takes its place. */
  onNew: (forget: () => void) => void renewed.add(forget),
  /**
   * The first touch or key anywhere in this window wakes the sound, for as long as the page that makes it is open. `then` runs in each, while it still counts as one.
   * Nobody is told of a touch that changes nothing: the page would be drawn again in the middle of a click, and undo it.
   */
  wakeOnTouch(then: () => void) {
    const events = ["pointerdown", "touchend", "click", "keydown"]; // a press of the finger counts only as it ends, and Safari has no click where nothing can be pressed
    const touched = () => {
      if (!runs()) {
        if (audio && (stuck || (ran && audio.state !== "running"))) renew();
        void wake();
        look((lives) => (vain = lives ? 0 : vain + 1));
      }
      then();
    };
    for (const event of events) addEventListener(event, touched, { capture: true });
    return () => events.forEach((event) => removeEventListener(event, touched, { capture: true }));
  },
  /** A song's way out, through the music's volume. */
  carry(song: HTMLAudioElement) {
    audio!.createMediaElementSource(song).connect(band);
  },
  set music(loud: number) {
    level = loud;
    setBand();
  },
  set effects(loud: number) {
    hit = loud;
    if (audio) hits.gain.setTargetAtTime(loud, audio.currentTime, 0.05);
    setBand();
  },
  /** The band steps back while something else is to be heard: to a part of its volume, or to nothing. `instead`: for the tension, which is music too. What is said last counts. */
  duck(seconds: number, to = 0.25, instead = false) {
    if (audio) softUntil = audio.currentTime + seconds;
    [soft, replaced] = [to, instead];
    setBand(COMES);
  },
  /** Where recorded sounds go, once the first touch woke it. */
  get desk() {
    return audio && { audio, music: band, tension, effects: hits };
  },
  mute(on: boolean) {
    localStorage.setItem("bq:muted", on ? "1" : "0");
    hush(on);
  },
  /** While somebody plays alone in this window, their own choice; then null. */
  alone: (off: boolean | null) => hush(muted, off),
  watch(watcher: () => void) {
    watchers.add(watcher);
    return () => void watchers.delete(watcher);
  },
};
