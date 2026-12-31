"""
Makes the sounds of the game in src/client/sounds: see docs/sounds.md.
Real drums, strings, harp and brass, all in D, so that they go with the hymns.

  uv venv v && uv pip install --python v/bin/python numpy scipy && uv pip install --python v/bin/python --no-deps tinysoundfont
  v/bin/python scripts/make/sounds.py <MuseScore_General.sf3> src/client/sounds [names, or none for all of them]
"""
import subprocess, sys, numpy as np, tinysoundfont
from scipy.signal import fftconvolve, butter, sosfilt
R = 44100
rng = np.random.default_rng(5)
synth = tinysoundfont.Synth(gain=-6, samplerate=R)
font = synth.sfload(sys.argv[1])
INS = dict(piano=0, bells=14, tremolo=44, pizz=45, harp=46, timpani=47, strings=48, slow=49, choir=52, trumpet=56, trombone=57, horn=60, brass=61, glock=9, celesta=8, taiko=116, bass=43, cello=42)

def play(notes, long):
    """notes: (second, instrument, midi note or drum, how loud 1-127, how long)"""
    names = sorted({n[1] for n in notes}); ch = {}
    free = [c for c in range(16) if c != 9]
    for n in names:
        ch[n] = 9 if n == "drums" else free.pop(0)
        if n == "drums": synth.program_select(9, font, 128, 48)
        else: synth.program_select(ch[n], font, 0, INS[n])
    ev = sorted([(a, 1, ch[i], int(k), int(v)) for a, i, k, v, l in notes] + [(a + l, 0, ch[i], int(k), 0) for a, i, k, v, l in notes])
    out, at = [], 0
    for t, on, c, k, v in ev:
        n = int(t * R) - at
        if n > 0: out.append(np.frombuffer(synth.generate(n), np.float32).reshape(-1, 2).copy()); at += n
        synth.noteon(c, k, v) if on else synth.noteoff(c, k)
    n = int(long * R) - at
    if n > 0: out.append(np.frombuffer(synth.generate(n), np.float32).reshape(-1, 2).copy())
    synth.generate(R * 4)  # what still rings is not the next sound's
    return np.concatenate(out)[: int(long * R)].astype(np.float64)

def hall(x, secs=2.2, wet=.28, extra=1.6):
    n = int(secs * R); t = np.arange(n) / R
    ir = rng.standard_normal((n, 2)) * np.exp(-6.9 * t / secs)[:, None]
    ir = sosfilt(butter(2, [160, 5200], "band", fs=R, output="sos"), ir, axis=0); ir[: int(.018 * R)] = 0
    ir /= np.sqrt((ir ** 2).sum(0))
    x = np.vstack([x, np.zeros((int(extra * R), 2))])
    return x + wet * np.stack([fftconvolve(x[:, i], ir[:, i])[: len(x)] for i in (0, 1)], 1)

def ramp(x, points):
    t = np.arange(len(x)) / R; a, b = zip(*points)
    return x * np.interp(t, a, b)[:, None]

def swell(long, lo=300, hi=5000):  # air that rises: noise through a band that opens
    n = int(long * R); x = rng.standard_normal((n, 2)); out = np.zeros_like(x); steps = 48
    for i in range(steps):
        f = lo * (hi / lo) ** (i / steps); y = sosfilt(butter(2, [f * .7, min(f * 1.4, 18000)], "band", fs=R, output="sos"), x[max(0, i * n // steps - 2000): (i + 1) * n // steps + 2000], axis=0)
        a = max(0, i * n // steps - 2000); w = np.hanning(len(y))[:, None]; out[a: a + len(y)] += y * w * (i / steps) ** 2
    return out / np.abs(out).max()

def boom(far=1.0, crackle=.5):  # one firework, from noise and a real bass drum
    n = int(2.6 * R); t = np.arange(n) / R
    body = sosfilt(butter(2, 240 / far, "low", fs=R, output="sos"), rng.standard_normal((n, 2)), axis=0) * np.exp(-t * 4.2)[:, None]
    crack = sosfilt(butter(2, [500, 3200 / far], "band", fs=R, output="sos"), rng.standard_normal((n, 2)), axis=0) * np.exp(-t * 26)[:, None]
    sub = np.sin(2 * np.pi * (38 * t + 26 * (1 - np.exp(-t * 9)) / 9 * 3)) * np.exp(-t * 5)
    x = 2.6 * body + .5 * crack + .55 * sub[:, None]
    if crackle:
        for _ in range(int(90 * crackle)):
            a = int((.32 + rng.beta(1.6, 3) * 1.5) * R); m = int(rng.uniform(.002, .007) * R); p = rng.uniform(.15, .85)
            c = sosfilt(butter(2, 2200, "high", fs=R, output="sos"), rng.standard_normal(m)) * np.exp(-np.arange(m) / m * 5) * rng.uniform(.05, .22) * crackle
            x[a: a + m, 0] += c * (1 - p); x[a: a + m, 1] += c * p
    return hall(x / np.abs(x).max(), 2.8, .35, .4)

D = 38  # D2
def beat(at, v=70):  # a heart: two soft strokes on the timpani
    return [(at, "timpani", D, v, .3), (at + .23, "timpani", D, v * .62, .3)]
def pulse(at, notes, v, step=.25, ins="cello"):
    return [(at + i * step, ins, k, v * (1.12 if i % 4 == 0 else .9 if i % 2 else 1), step * .55) for i, k in enumerate(notes)]

cues = {}
# while people join: a harp that walks, warm strings under it, nineteen seconds that go round
walk = [(50, 57, 62, 66, 69), (47, 54, 62, 66, 71), (43, 50, 59, 62, 67), (45, 52, 61, 64, 69)] * 2
def lobby():
    n = []
    for bar, ks in enumerate(walk):
        at, late = bar * 2.4, bar >= 4
        n += [(at + i * .3, "harp", ks[j] + 12 * (j > 0), [66, 46, 52, 48, 58, 46, 52, 44][i], 1.1) for i, j in enumerate([0, 2, 3, 2, 4, 3, 2, 3] if late else [0, 2, 3, 4, 3, 2, 3, 2])]
        n += [(at, "slow", k, 34, 2.38) for k in ks[1:4]] + [(at, "pizz", ks[0], 62, .5), (at + 1.2, "pizz", ks[1], 48, .5)]
        if late: n += [(at + .6, "celesta", ks[3] + 12, 34, 1), (at + 1.8, "celesta", ks[4] + 12, 30, 1)]
    return n
def round_and_round(notes, long, secs, wet):  # played twice and the second turn kept: its start holds the end of the first, so nobody hears a seam
    x = hall(play(notes + [(a + long, *r) for a, *r in notes], 2 * long), secs, wet, 0)
    x = x[int(long * R): int(2 * long * R)]; pad = int(PAD * R)
    return np.vstack([x[-pad:], x, x[:pad]])  # a little more on both sides: what a browser cuts at the ends of an mp3 is not missed
PAD = .25
cues["lobby"] = round_and_round(lobby(), 19.2, 2.2, .22)
cues["join"] = hall(play([(0, "harp", 74, 70, .6), (.08, "harp", 81, 62, .8)], .7), 1.4, .2, .7)
# a question comes: a deep stroke, strings open under it
cues["question"] = hall(ramp(play([(0, "timpani", 38, 104, 1.5), (0, "drums", 36, 88, 1), (.02, "strings", 38, 62, 1.5), (.02, "strings", 45, 56, 1.5), (.1, "tremolo", 62, 50, 1.4), (.1, "tremolo", 69, 46, 1.4), (.0, "bells", 62, 46, 1.5)], 2), [(0, 1), (1.4, 1), (2, 0)]))
# its four answers land
cues["answers"] = hall(play([(i * .13, ins, k + o, v, .5) for i, k in enumerate([62, 65, 69, 74]) for ins, o, v in (("pizz", 0, 92), ("harp", 0, 78), ("harp", 12, 50))], 1.0), 1.4, .22, .9)
# thinking: eight seconds that go round, in step with the clock (one second = one heartbeat)
line = [[50, 50, 53, 50], [57, 50, 53, 50], [50, 50, 53, 50], [58, 50, 57, 53], [46, 46, 53, 46], [55, 46, 53, 46], [45, 45, 52, 45], [55, 45, 52, 49]]
def think(v=1.0):
    n = []
    for s, four in enumerate(line):
        n += beat(s, 56 * v) + pulse(s, four, 66 * v) + pulse(s, [four[0] - 12, 0, four[0] - 12, 0][:1], 70 * v, ins="bass")
        n += [(s + .5, "pizz", {0: 74, 1: 77, 2: 74, 3: 81, 4: 77, 5: 74, 6: 76, 7: 73}[s], 44 * v, .3)]
    for a, ks in ((0, (50, 57, 65)), (4, (46, 53, 62)), (6, (45, 52, 61))):
        n += [(a, "tremolo", k, 30 * v, (4 if a == 0 else 2) - .05) for k in ks]
    return n
cues["think"] = round_and_round(think(), 8, 1.6, .2)
# the last five seconds: twice the pulse, the strings climb, a drum rolls up, then everything stops at zero
n = []
for s in range(5):
    v = 70 + s * 9
    n += beat(s, v) + beat(s + .5, v * .9)
    root = [50, 51, 52, 53, 55][s]
    n += pulse(s, [root, root, root + 3, root, root + 7, root, root + 3, root], v * .95, .125)
    n += [(s, "tremolo", k, 40 + s * 15, 1.0) for k in (root + 12, root + 19, root + 24)]
    n += [(s + h, "drums", 37 if h else 76, 60 + s * 8, .1) for h in (0, .5)]
    n += [(s, "bass", root - 12, v, .9)]
n += [(3 + i * .0625, "timpani", 45, 34 + i * 2.4, .1) for i in range(32)]
last = play(n, 5.0); last[-int(.02 * R):] *= np.linspace(1, 0, int(.02 * R))[:, None]
last = hall(last, 1.5, .2, 1.5); up = swell(3.2) * .1; last[int(1.8 * R): int(1.8 * R) + len(up)] += up
last += np.vstack([np.zeros((5 * R, 2)), hall(play([(0, "timpani", 38, 118, 1), (0, "drums", 36, 110, 1), (0, "bass", 26, 100, .5)], 1.0), 2, .4, .5)])[: len(last)]
cues["last"] = last
# the breath before the answer: one low, held note
cues["hold"] = hall(ramp(play([(0, "bass", 38, 60, 1.3), (0, "tremolo", 50, 52, 1.3), (0, "tremolo", 57, 48, 1.3), (0, "tremolo", 63, 40, 1.3)] + [(i * .055, "timpani", 38, 20 + i * 2.2, .1) for i in range(24)], 1.35), [(0, .3), (1.3, 1), (1.35, 0)]), 1.2, .15, .5)
# the right answer lights: D major, everything opens
r = [(i * .032, "harp", k, 74, 1.4) for i, k in enumerate([50, 54, 57, 62, 66, 69, 74, 78, 81, 86, 90, 93])]
r += [(.36, "horn", k, 84, 1.5) for k in (50, 57, 62, 66)] + [(.36, "trumpet", k, 66, 1.4) for k in (69, 74)] + [(.36, "strings", k, 78, 1.9) for k in (38, 50, 57, 66, 74, 78)]
r += [(.36, "timpani", 38, 100, 1), (.36, "drums", 49, 58, 2), (.36, "bells", 74, 70, 1.8), (.5, "glock", 86, 60, 1), (.62, "glock", 90, 56, 1), (.74, "glock", 93, 60, 1.2)]
cues["right"] = hall(ramp(play(r, 2.9), [(0, 1), (2.1, 1), (2.9, 0)]), 2.2, .28, 1.4)
# the table: light steps, then one climbs
cues["board"] = hall(play([(i * .09, "pizz", k, 78, .3) for i, k in enumerate([62, 66, 69, 74, 78])] + [(i * .09, "harp", k, 60, .6) for i, k in enumerate([62, 66, 69, 74, 78])] + [(.45, "strings", k, 44, 1) for k in (62, 66, 69)], 1.6), 1.5, .22, .8)
cues["climb"] = hall(play([(i * .075, ins, k, v, .4) for i, k in enumerate([62, 64, 66, 69, 71, 74]) for ins, v in (("harp", 80), ("glock", 46))] + [(.45, "bells", 74, 60, 1)], 1.3), 1.5, .22, .8)
# the podium: a roll that grows, a stroke for each place, then the fanfare
def roll(long, top):
    k = int(long / .055); return hall(play([(i * .055, "timpani", 45 if long > 1 else 38, 26 + (top - 26) * (i / k) ** 1.6, .1) for i in range(k)] + [(i * .055 + .02, "drums", 38, 14 + (top - 44) * (i / k) ** 2, .05) for i in range(k)] + [(0, "tremolo", q, 30 + top / 4, long) for q in (45, 57, 64)], long), 1.3, .2, .4)
cues["roll"], cues["roll-long"] = roll(.95, 88), roll(2.6, 118)
place = lambda ks: hall(play([(0, "timpani", 38, 108, 1), (0, "drums", 36, 100, 1), (0, "drums", 49, 40, 1.5)] + [(0, "brass", k, 84, .55) for k in ks], 1.3), 2, .3, 1)
cues["third"], cues["second"] = place((50, 57, 62)), place((55, 59, 62, 67))
f = []
for a, l, ks in [(0, .16, (62, 66, 69)), (.18, .16, (62, 66, 69)), (.36, .16, (62, 66, 69)), (.54, .5, (66, 69, 74)), (1.08, .22, (64, 67, 71)), (1.32, .22, (66, 69, 74)), (1.56, 2.6, (69, 74, 78, 81))]:
    f += [(a, "trumpet", k, 96, l) for k in ks[-3:]] + [(a, "horn", k - 12, 92, l) for k in ks] + [(a, "trombone", ks[0] - 12, 90, l)] + [(a, "strings", k, 70, l) for k in ks]
f += [(0, "timpani", 38, 112, .5), (.54, "timpani", 38, 104, .5), (1.08, "timpani", 45, 96, .3), (1.56, "timpani", 38, 118, 1), (0, "drums", 49, 78, 3), (1.56, "drums", 49, 92, 3), (0, "drums", 36, 100, 1), (1.56, "drums", 36, 110, 1)]
f += [(1.56 + i * .07, "bells", k, 60, 1.6) for i, k in enumerate((74, 78, 81, 86))] + [(1.56 + i * .05, "glock", k, 60, 1) for i, k in enumerate((86, 90, 93, 98))] + [(1.56, "choir", k, 74, 2.8) for k in (62, 66, 69, 74)] + [(1.56 + i * .0625, "timpani", 45, 60 - i * .8, .1) for i in range(1, 36)]
cues["win"] = hall(ramp(play(f, 5.2), [(0, 1), (4.2, 1), (5.2, 0)]), 2.6, .3, 1.6)
for i, (far, cr) in enumerate([(1, .7), (1.35, .9), (1.15, .3), (1.7, 1)]): cues[f"boom{i + 1}"] = boom(far, cr)
# alone, a wrong answer: two soft steps down, no scolding
cues["wrong"] = hall(play([(a, ins, k + o, v, l) for a, k, l in ((0, 69, .3), (.2, 65, .9)) for ins, o, v in (("pizz", 0, 80), ("harp", 0, 66), ("harp", -12, 50))] + [(.2, "slow", k, 46, .8) for k in (50, 57)], 1.2), 1.5, .24, .9)

# A game played alone: the same moments, softer and calmer. A harp, a celesta and slow strings; no drums, no brass, no trembling strings, nothing that hurries.
def pad(at, long, ks, v=34, ins="slow"):
    return [(at, ins, k, v, long) for k in ks]
def mild(x, top=3400):  # the edge taken off: as if from the next room
    return sosfilt(butter(1, top, "low", fs=R, output="sos"), x, axis=0)
n = []
for bar, ks in enumerate(walk):  # the same four chords as with others, half as many notes
    at = bar * 2.4
    n += [(at + i * .6, "harp", ks[j] + 12 * (i > 0), [50, 36, 40, 34][i], 2) for i, j in enumerate([0, 2, 4, 3] if bar % 2 else [0, 3, 2, 4])] + pad(at, 2.45, ks[1:4], 38)
cues["alone-lobby"] = mild(round_and_round(n, 19.2, 3, .34))
cues["alone-question"] = mild(hall(ramp(play([(0, "harp", 50, 58, 1.8), (.16, "harp", 57, 50, 1.6), (.32, "harp", 66, 52, 1.5)] + pad(0, 1.7, (50, 57, 62), 46), 2), [(0, 1), (1.3, 1), (2, 0)]), 2.6, .34))
cues["alone-answers"] = mild(hall(play([(i * .13, "harp", k, 50 - i * 3, .9) for i, k in enumerate([62, 66, 69, 74])], 1.1), 2, .32, 1.1))
# thinking: one quiet note a second over long chords, eight seconds that go round
n = [(s, "harp", k, 44 if s % 2 == 0 else 36, 1.6) for s, k in enumerate([62, 69, 66, 69, 59, 67, 61, 64])]
for a, ks in ((0, (50, 57, 66)), (2, (47, 54, 62)), (4, (43, 50, 59)), (6, (45, 52, 61))): n += pad(a, 2.05, ks, 40)
cues["alone-think"] = mild(round_and_round(n, 8, 2.6, .32), 3000)
# the last five seconds: the notes climb and come twice a second at the end, and a soft chord says that the time is up
n = [(a, "harp", k, 46 + i * 2, 1) for i, (a, k) in enumerate(((0, 62), (1, 64), (2, 66), (3, 67), (3.5, 69), (4, 71), (4.5, 73)))] + [(a, "celesta", k, 34, .9) for a, k in ((3, 79), (4, 83))]
n += pad(0, 3.02, (45, 52, 57), 40) + pad(3, 2, (45, 52, 61, 64), 46)
x = play(n, 5); x[-int(.05 * R):] *= np.linspace(1, 0, int(.05 * R))[:, None]
x = hall(x, 2, .28, 1.5); end = hall(play([(0, "harp", 50, 62, 1), (.03, "harp", 62, 54, 1), (.06, "harp", 69, 50, 1), (0, "celesta", 74, 44, 1)] + pad(0, .9, (50, 57), 40), 1), 2.2, .36, .5)
x[5 * R: 5 * R + len(end)] += end[: len(x) - 5 * R]
cues["alone-last"] = mild(x)
cues["alone-right"] = mild(hall(ramp(play([(i * .08, "harp", k, 56, 1.6) for i, k in enumerate([50, 57, 62, 66, 69, 74])] + [(.48, "celesta", 78, 46, 1.4), (.6, "celesta", 81, 42, 1.4)] + pad(.1, 2.1, (50, 57, 62, 66), 48), 2.6), [(0, 1), (1.6, 1), (2.6, 0)]), 2.6, .34, 1), 4200)
cues["alone-wrong"] = mild(hall(play([(0, "harp", 64, 46, .9), (.26, "harp", 62, 42, 1.2)] + pad(.2, 1, (50, 57), 36), 1.4), 2.2, .32, .9), 2800)
cues["alone-board"] = mild(hall(play([(i * .15, "harp", k, 48, 1.1) for i, k in enumerate([62, 66, 69, 74])] + pad(.3, 1.2, (50, 57, 62), 36), 1.7), 2.2, .32, .9))
# the end: the harp opens the chord twice, the strings and a far choir under it
n = [(i * .16, "harp", k, 56, 2) for i, k in enumerate([43, 50, 59, 62, 67, 71])] + pad(0, 1.55, (43, 50, 59, 67), 48)
n += [(1.5 + i * .14, "harp", k, 60, 2.6) for i, k in enumerate([38, 50, 57, 62, 66, 69, 74, 78])] + pad(1.5, 3.2, (38, 50, 57, 62, 66), 52) + pad(1.5, 3.2, (62, 66, 69), 40, "choir") + [(2.7 + i * .2, "celesta", k, 44, 1.6) for i, k in enumerate((78, 81, 86))]
cues["alone-win"] = mild(hall(ramp(play(n, 5.2), [(0, 1), (3.8, 1), (5.2, 0)]), 3, .36, 1.6), 4200)

LOUD = {"wrong": .1, "lobby": .075, "join": .07, "think": .12, "last": .17, "question": .15, "answers": .11, "hold": .11, "right": .17, "board": .1, "climb": .1, "roll": .12, "roll-long": .15, "third": .17, "second": .17, "win": .19, "boom1": .11, "boom2": .09, "boom3": .1, "boom4": .08}
LOUD |= {f"alone-{name}": LOUD[name] * soft for name, soft in dict(lobby=.55, question=.4, answers=.6, think=.5, last=.5, right=.6, wrong=.65, board=.65, win=.55).items()}
def power(x):  # the loudest 400 ms
    m = min(int(.4 * R), len(x) - 1); c = np.cumsum(np.concatenate([[0], (x ** 2).mean(1)])); return np.sqrt(((c[m:] - c[:-m]) / m).max())
for name, x in cues.items():
    if sys.argv[3:] and name not in sys.argv[3:]: continue
    x = x * LOUD[name] / power(x); peak = np.abs(x).max()
    if peak > .95: x = x * .95 / peak
    if not name.endswith(("lobby", "think")): x[-int(.03 * R):] *= np.linspace(1, 0, int(.03 * R))[:, None]
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(R), "-ac", "2", "-i", "-", "-map_metadata", "-1", "-c:a", "libmp3lame", "-q:a", "6", f"{sys.argv[2]}/{name}.mp3"], input=(x * 32767).astype(np.int16).tobytes(), check=True)
    print(f"{name:10} {len(x) / R:5.2f} s  loudest {power(x):.3f}  peak {np.abs(x).max():.2f}")
