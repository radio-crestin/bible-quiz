/** Every sound of the game, made by the browser itself: no files to load, nobody's rights. */

let audio: AudioContext | null = null;
let out: GainNode;
let muted = localStorage.getItem("bq:muted") === "1";
const watchers = new Set<() => void>();

/** Browsers allow sound only after a touch or a key: the first one, anywhere, wakes it. */
const LOUD = 1.5; // before the compressor, which keeps many sounds at once from crackling
function wake() {
  if (!audio) {
    audio = new AudioContext();
    out = audio.createGain();
    out.gain.value = muted ? 0 : LOUD;
    const even = audio.createDynamicsCompressor();
    out.connect(even).connect(audio.destination);
  }
  if (audio.state === "suspended") void audio.resume().then(tell);
  tell();
}
const tell = () => watchers.forEach((w) => w());
for (const event of ["pointerdown", "keydown"]) addEventListener(event, wake, { capture: true });

export const sound = {
  get muted() {
    return muted;
  },
  get awake() {
    return audio?.state === "running";
  },
  mute(on: boolean) {
    muted = on;
    localStorage.setItem("bq:muted", on ? "1" : "0");
    if (audio) out.gain.setTargetAtTime(on ? 0 : LOUD, audio.currentTime, 0.03);
    tell();
  },
  watch(watcher: () => void) {
    watchers.add(watcher);
    return () => void watchers.delete(watcher);
  },
};

type Wave = OscillatorType;
interface Note { f: number; to?: number; at?: number; long?: number; loud?: number; wave?: Wave; soft?: number }

function note({ f, to, at = 0, long = 0.2, loud = 0.2, wave = "triangle", soft = 0.005 }: Note) {
  if (!audio) return;
  const t = Math.max(audio.currentTime, 0) + at;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(f, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + long);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(loud, t + soft);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + long);
  osc.connect(gain).connect(out);
  osc.start(t);
  osc.stop(t + long + 0.02);
}

let hiss: AudioBuffer | null = null;
function wind({ at = 0, long = 0.3, loud = 0.15, from = 600, to = 3000, q = 1 }) {
  if (!audio) return;
  if (!hiss) {
    hiss = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
    const data = hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const t = audio.currentTime + at;
  const source = audio.createBufferSource();
  const filter = audio.createBiquadFilter();
  const gain = audio.createGain();
  source.buffer = hiss;
  source.loop = true;
  filter.type = "bandpass";
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, t);
  filter.frequency.exponentialRampToValueAtTime(to, t + long);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(loud, t + long * 0.3);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + long);
  source.connect(filter).connect(gain).connect(out);
  source.start(t);
  source.stop(t + long + 0.02);
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const bell = (midi: number, at = 0, loud = 0.16, long = 0.9) => {
  note({ f: hz(midi), at, loud, long, wave: "sine" });
  note({ f: hz(midi) * 2.01, at, loud: loud * 0.4, long: long * 0.6, wave: "sine" });
  note({ f: hz(midi) * 3.9, at, loud: loud * 0.15, long: long * 0.25, wave: "sine" });
};
const run = (notes: number[], step: number, loud = 0.16, long = 0.9) => notes.forEach((n, i) => bell(n, i * step, loud, long));

export const play = {
  tap: () => note({ f: 520, to: 340, long: 0.07, loud: 0.4, wave: "square" }),
  join: () => run([72, 79 + Math.floor(Math.random() * 3) * 2], 0.07, 0.13, 0.5),
  question: () => (wind({ long: 0.5, from: 300, to: 2400, loud: 0.12 }), run([62, 69, 74, 78], 0.09, 0.14, 1.2)),
  open: () => [0, 1, 2, 3].forEach((i) => note({ f: 380 + i * 110, to: 760 + i * 160, at: i * 0.06, long: 0.1, loud: 0.26 })),
  tick: (left: number) => note({ f: left <= 1 ? 1320 : 880 + (5 - left) * 60, long: 0.09, loud: 0.42, wave: "square" }),
  lock: () => (note({ f: 180, to: 90, long: 0.16, loud: 0.8, wave: "sine" }), bell(76, 0.05, 0.22, 0.4)),
  close: () => [0, 7, 12].forEach((n) => note({ f: hz(45 + n), long: 1.8, loud: 0.14, wave: "triangle", soft: 0.01 })),
  right: () => (run([72, 76, 79, 84, 88], 0.07, 0.18, 0.9), wind({ at: 0.25, long: 0.7, from: 4000, to: 9000, loud: 0.05, q: 3 })),
  wrong: () => (note({ f: hz(58), to: hz(55), long: 0.3, loud: 0.2 }), note({ f: hz(53), to: hz(46), at: 0.22, long: 0.55, loud: 0.2 })),
  board: () => (wind({ long: 0.6, from: 400, to: 5000, loud: 0.14 }), run([67, 71, 74, 79], 0.1, 0.12, 0.7)),
  drum: (seconds: number) => {
    for (let at = 0; at < seconds; at += 0.055) wind({ at, long: 0.05, from: 260, to: 180, loud: 0.3 + 0.9 * (at / seconds), q: 0.7 });
  },
  crash: () => (wind({ long: 1.4, from: 7000, to: 3000, loud: 0.22, q: 0.4 }), note({ f: 90, to: 40, long: 0.5, loud: 0.4, wave: "sine" })),
  win: () => {
    const melody: [number, number][] = [[67, 0], [67, 0.14], [67, 0.28], [72, 0.42], [71, 0.8], [72, 0.96], [76, 1.12], [79, 1.45]];
    for (const [n, at] of melody) for (const add of [0, 4, 7]) note({ f: hz(n + add), at, long: at > 1.3 ? 1.6 : 0.24, loud: 0.09, wave: "sawtooth", soft: 0.015 });
    run([84, 88, 91, 96, 100], 0.09, 0.1, 1.2);
  },
};
export type Effect = keyof typeof play;

/** Two loops: a warm one while people join, a tighter one while they think. */
const TUNES = {
  lobby: { beat: 0.27, chords: [[50, 57, 62, 66], [47, 54, 59, 62], [43, 50, 59, 62], [45, 52, 57, 61]], loud: 0.07 },
  think: { beat: 0.2, chords: [[50, 57, 62, 65], [46, 53, 58, 62], [48, 55, 60, 64], [45, 52, 57, 61]], loud: 0.06 },
};
const PATTERN = [0, 2, 3, 2, 1, 2, 3, 1];
let playing: { tune: keyof typeof TUNES; stop: () => void } | null = null;

export function music(tune: keyof typeof TUNES | null) {
  if (playing?.tune === tune) return;
  playing?.stop();
  playing = null;
  if (!tune || !audio) return;
  const { beat, chords, loud } = TUNES[tune];
  let step = 0;
  let next = audio.currentTime + 0.05;
  const ahead = () => {
    while (audio && next < audio.currentTime + 0.4) {
      const chord = chords[Math.floor(step / 8) % chords.length]!;
      const at = next - audio.currentTime;
      if (step % 8 === 0) note({ f: hz(chord[0]! - 12), at, long: beat * 7, loud: loud * 1.6, soft: 0.03 });
      if (step % 4 === 2) wind({ at, long: 0.05, from: 6000, to: 8000, loud: loud * 0.5, q: 2 });
      bell(chord[PATTERN[step % 8]!]! + 12, at, loud, beat * 3);
      next += beat;
      step++;
    }
  };
  ahead();
  const timer = setInterval(ahead, 120);
  playing = { tune, stop: () => clearInterval(timer) };
}
