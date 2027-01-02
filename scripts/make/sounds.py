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
cues["join"] = hall(play([(0, "harp", 74, 70, .6), (.08, "harp", 81, 62, .8)], .7), 1.4, .2, .7)
# a question comes: a deep stroke, strings open under it
cues["question"] = hall(ramp(play([(0, "timpani", 38, 104, 1.5), (0, "drums", 36, 88, 1), (.02, "strings", 38, 62, 1.5), (.02, "strings", 45, 56, 1.5), (.1, "tremolo", 62, 50, 1.4), (.1, "tremolo", 69, 46, 1.4), (.0, "bells", 62, 46, 1.5)], 2), [(0, 1), (1.4, 1), (2, 0)]))
# its four answers land
cues["answers"] = hall(play([(i * .13, ins, k + o, v, .5) for i, k in enumerate([62, 65, 69, 74]) for ins, o, v in (("pizz", 0, 92), ("harp", 0, 78), ("harp", 12, 50))], 1.0), 1.4, .22, .9)
# the last five seconds, over whichever tune is on (tunes.py): a clock, a heart that goes twice as fast, air that rises and a drum that rolls up, then a stroke at zero. Nothing but D, which goes with them all
n = []
for s in range(5):
    v = 44 + s * 9
    n += beat(s, v) + (beat(s + .5, v * .8) if s > 1 else []) + [(s + h, "drums", 37 if h else 76, v + 10 - h * 20, .1) for h in (0, .5)]
n += [(3.5 + i * .0625, "timpani", 38, 26 + i * 2.2, .1) for i in range(24)]
last = hall(play(n, 5.0), 1.5, .2, 1.5); up = swell(3.2) * .05; last[int(1.8 * R): int(1.8 * R) + len(up)] += up
last += np.vstack([np.zeros((5 * R, 2)), hall(play([(0, "timpani", 38, 100, 1), (0, "drums", 36, 84, 1), (0, "pizz", 50, 90, .5), (0, "harp", 50, 80, 1), (0, "harp", 57, 70, 1)], 1.0), 2, .4, .5)])[: len(last)]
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
cues["alone-question"] = mild(hall(ramp(play([(0, "harp", 50, 58, 1.8), (.16, "harp", 57, 50, 1.6), (.32, "harp", 66, 52, 1.5)] + pad(0, 1.7, (50, 57, 62), 46), 2), [(0, 1), (1.3, 1), (2, 0)]), 2.6, .34))
cues["alone-answers"] = mild(hall(play([(i * .13, "harp", k, 50 - i * 3, .9) for i, k in enumerate([62, 66, 69, 74])], 1.1), 2, .32, 1.1))
# the last five seconds, over whichever tune is on: one high note a second, two at the end, and a soft chord says that the time is up
n = [(a, "celesta", 74, 36 + i * 3, .8) for i, a in enumerate((0, 1, 2, 3, 3.5, 4, 4.5))] + [(a, "harp", 62, 34 + i * 3, .8) for i, a in enumerate((0, 1, 2, 3, 4))]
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

# A battle for a map. Each goes with what is seen: the land fills in a second, a tower shakes for 0.4 s and is down at 1 s, a fallen base is followed by one wave over all its land.
def stones(long, many, first=0., low=300, high=2600):  # blocks that strike each other and the ground, thick at first and then here and there
    n = int(long * R); x = np.zeros((n, 2))
    for _ in range(many):
        a = int((first + rng.beta(1.1, 3.2) * (long - first - .25)) * R); m = int(rng.uniform(.025, .11) * R); t = np.arange(m) / R; f = rng.uniform(low, high) ** .5 * low ** .5
        c = sosfilt(butter(2, [f * .6, min(f * 2.2, 9000)], "band", fs=R, output="sos"), rng.standard_normal(m)) * np.exp(-t * rng.uniform(38, 90)) * rng.uniform(.25, 1); p = rng.uniform(.2, .8)
        x[a: a + m, 0] += c * (1 - p); x[a: a + m, 1] += c * p
    return x / np.abs(x).max()
def rumble(long, top=170):  # the ground under them
    n = int(long * R); return .62 * sosfilt(butter(3, top, "low", fs=R, output="sos"), rng.standard_normal((n, 2)), axis=0) * 9
def crash(long, at, heavy):  # a tower trembles, breaks and comes down at `at`
    n = int(long * R); t = np.arange(n) / R; x = rumble(long) * np.interp(t, [0, .05, at, at + .12, at + .5, long], [0, .18, .3, 1, .4, 0])[:, None] * heavy
    x += 1.35 * np.vstack([np.zeros((int(at * R), 2)), stones(long - at, int(120 * heavy))])[:n]; k = int(.3 * R)  # a phone's small speaker plays these, not the ground
    x[int(at * R): int(at * R) + k] += 1.5 * heavy * sosfilt(butter(2, [260, 2600], "band", fs=R, output="sos"), rng.standard_normal((k, 2)), axis=0) * np.exp(-np.arange(k) / R * 16)[:, None]
    x[: int(at * R)] += .3 * stones(at, 26, 0, 700, 4200)[: int(at * R)]
    return x / np.abs(x).max()
def together(*parts):
    x = np.zeros((max(int(a * R) + len(p) for a, p in parts), 2))
    for a, p in parts: x[int(a * R): int(a * R) + len(p)] += p
    return x
def air(long, v): return swell(long, 250, 3800) * v
def ebb(notes, long): return ramp(play(notes, long), [(0, 1), (long - .35, 1), (long, 0)])  # what still rings goes, and is not cut off
for soft in (False, True):  # alone: a harp, a celesta and slow strings in place of brass and drums, and the stones from farther away
    of, edge = ("alone-", mild) if soft else ("", lambda x, top=0: x)
    # a region is won: up the chord as the colour runs, and open as it has filled the land
    up = [(i * .1, "harp", k, 62 + i * 3, .9) for i, k in enumerate([50, 57, 62, 66, 69, 74, 78])] + ([] if soft else [(i * .1, "pizz", k, 58 + i * 4, .3) for i, k in enumerate([50, 57, 62, 66, 69, 74, 78])])
    up += [(.72, "celesta" if soft else "glock", k, 52, 1) for k in (81, 86)] + [(.72, "slow" if soft else "strings", k, 50 if soft else 64, .8) for k in (50, 57, 62, 66)] + ([] if soft else [(.72, "horn", k, 62, .6) for k in (57, 62, 66)] + [(.72, "timpani", 38, 84, .6)])
    cues[of + "land"] = edge(hall(ebb(up, 1.75), 1.9, .28, 1))
    # one is lost: down in the minor, and a soft stroke at the bottom
    down = [(i * .17, ins, k + o, v, .5) for i, k in enumerate([69, 65, 62, 57]) for ins, o, v in ((("harp", 0, 58), ("harp", -12, 46)) if soft else (("pizz", 0, 84), ("cello", -12, 78), ("harp", -12, 52)))]
    down += [(.68, "slow", k, 44 if soft else 60, .9) for k in (38, 50, 53, 57)] + ([] if soft else [(.68, "timpani", 38, 88, .8), (.68, "trombone", 38, 56, .7)])
    cues[of + "land-lost"] = edge(hall(ebb(down, 1.9), 1.9, .28, .9), 2800)
    # somebody attacks: a call of two notes over drums that come near; alone, strings that lean in
    call = [(a, "slow", k, v, l) for a, l, v, ks in ((0, .5, 46, (50, 57)), (.42, 1, 58, (50, 57, 62, 65))) for k in ks] + [(a, "harp", k, 56, .6) for a, k in ((0, 50), (.2, 50), (.42, 62), (.5, 65))]
    if not soft:
        call = [(a, ins, k, v, l) for a, l, v, ks in ((0, .17, 84, (50, 57)), (.19, .17, 88, (50, 57)), (.38, .95, 100, (57, 62, 65))) for k in ks for ins in ("horn", "trombone")]
        call += [(a, "taiko", 38, v, .4) for a, v in ((0, 92), (.19, 78), (.38, 112), (.66, 64), (.85, 74), (1.04, 88))] + [(.38, "timpani", 38, 100, .8), (0, "tremolo", 50, 50, 1.3), (0, "tremolo", 57, 46, 1.3)]
    cues[of + "charge"] = edge(hall(ramp(play(call, 1.5), [(0, 1), (1.2, 1), (1.5, 0)]), 1.9, .26, .9), 3000)
    # a tower falls; and the last one, with all that stood around it: the wave over the land is air that rises, and a wide open fifth
    low = [(.42, "timpani", 38, 62 if soft else 108, 1)] if not soft else [(.42, "bass", 38, 62, .9)]
    cues[of + "tower"] = edge(hall(together((0, .5 * crash(1.7, .42, .8)), (0, ebb(low, 1.5) * 1.5)), 1.5, .2, .6), 1500)
    wave = [(1, "slow" if soft else "strings", k, 52 if soft else 76, 2) for k in (38, 50, 57, 62, 69)] + [(1 + i * .16, "harp", k, 60, 1.2) for i, k in enumerate([50, 57, 62, 69, 74, 81, 86])]
    wave += [] if soft else [(2.55, "brass", k, 84, .9) for k in (50, 57, 62)] + [(2.55, "timpani", 38, 104, 1), (.42, "timpani", 38, 118, 1), (.42, "taiko", 38, 110, 1)]
    cues[of + "base"] = edge(hall(together((0, .62 * crash(2.5, .42, 1.25)), (.9, air(1.7, .12)), (0, ebb(wave, 3.7) * 1.8)), 2.2, .28, 1.2), 2200)
    # towers are built: three blocks set one on the other, a little higher each time
    knock = [(a, ins, k, v, .35) for a, k in ((.25, 62), (.4, 66), (.6, 69)) for ins, v in ((("harp", 62), ("celesta", 42)) if soft else (("pizz", 92), ("harp", 70), ("glock", 40)))]
    cues[of + "built"] = edge(hall(together((0, ebb(knock + [(.6, "slow" if soft else "horn", k, 52, .7) for k in (50, 57, 62)], 1.6) * 2), *[(a, .16 * stones(.3, 5, 0, 260, 900)) for a in (.25, .4, .6)]), 1.5, .24, .8))
    # it has held out: a firm stroke that gives nothing away
    firm = [(0, "harp", k, 62, .8) for k in (50, 57, 62, 69)] + ([(0, "slow", k, 48, .8) for k in (50, 57, 62)] if soft else [(0, "horn", k, 86, .5) for k in (50, 57, 62)] + [(0, "timpani", 38, 104, .8), (0, "bells", 74, 66, 1.2), (.16, "timpani", 38, 78, .6)])
    cues[of + "holds"] = edge(hall(ebb(firm, 1.4), 1.8, .28, .9))

LOUD = {"wrong": .1, "join": .07, "last": .1, "question": .15, "answers": .11, "hold": .11, "right": .17, "board": .1, "climb": .1, "roll": .12, "roll-long": .15, "third": .17, "second": .17, "win": .19, "boom1": .11, "boom2": .09, "boom3": .1, "boom4": .08, "land": .055, "land-lost": .055, "charge": .055, "tower": .06, "base": .07, "built": .045, "holds": .05}  # a battle's come every few seconds: none is louder than the quietest others
LOUD |= {f"alone-{name}": LOUD[name] * soft for name, soft in dict(question=.4, answers=.6, last=.6, right=.6, wrong=.65, board=.65, win=.55, land=.8, charge=.75, tower=.75, base=.75, built=.8, holds=.8, **{"land-lost": .8}).items()}
def power(x):  # the loudest 400 ms
    m = min(int(.4 * R), len(x) - 1); c = np.cumsum(np.concatenate([[0], (x ** 2).mean(1)])); return np.sqrt(((c[m:] - c[:-m]) / m).max())
for name, x in cues.items():
    if sys.argv[3:] and name not in sys.argv[3:]: continue
    x = x * LOUD[name] / power(x); peak = np.abs(x).max()
    if peak > .95: x = x * .95 / peak
    x[-int(.03 * R):] *= np.linspace(1, 0, int(.03 * R))[:, None]
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(R), "-ac", "2", "-i", "-", "-map_metadata", "-1", "-c:a", "libmp3lame", "-q:a", "6", f"{sys.argv[2]}/{name}.mp3"], input=(x * 32767).astype(np.int16).tobytes(), check=True)
    print(f"{name:10} {len(x) / R:5.2f} s  loudest {power(x):.3f}  peak {np.abs(x).max():.2f}")
