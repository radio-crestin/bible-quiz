"""
Makes the music of the game in src/client/tunes: see docs/sounds.md.
Each tune is written here, note by note, and played by the same instruments as the sounds (sounds.py says how to get them). With `names`, only those are made.

  v/bin/python scripts/make/tunes.py <MuseScore_General.sf3> src/client/tunes [names]
"""
import re, subprocess, sys, zlib
from multiprocessing import Pool
import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

R, PAD = 44100, .25
INS = dict(piano=0, celesta=8, glock=9, box=10, vibes=11, marimba=12, dulcimer=15, guitar=24, bass=32, tremolo=44, pizz=45, harp=46, timpani=47, strings=48, slow=49, choir=52, horn=60, oboe=68, clarinet=71, flute=73, cello=42, kalimba=108)
SCALE = dict(C=0, D=2, E=4, F=5, G=7, A=9, B=11)
def midi(name):
    step, sign, octave = re.fullmatch(r"([A-G])([#b]?)(\d)", name).groups()
    return SCALE[step] + (sign == "#") - (sign == "b") + 12 * (int(octave) + 1)
def line(text, at=0, up=0):
    """"A4:1.5 B4:.5 | r:2 D4+F4:1": notes and their beats; a note without beats is as long as the one before. Gives (beat, note, how hard, beats)."""
    out, long = [], 1
    for word in text.replace("|", " ").split():
        names, _, beats = word.partition(":"); long = float(beats or long)
        hard = 1.15 if names.endswith("!") else 1
        if names != "r": out += [(at, midi(k) + up, hard, long) for k in names.rstrip("!").split("+")]
        at += long
    return out
# each chord in the middle, and its bass
CHORD = {"D": (57, 62, 66), "Dm": (57, 62, 65), "D5": (57, 62, 69), "G": (59, 62, 67), "Gm": (58, 62, 67), "A": (57, 61, 64), "A7": (55, 61, 64), "Bb": (58, 62, 65), "C": (55, 60, 64), "F": (57, 60, 65), "Bm": (59, 62, 66), "Em": (55, 59, 64), "F#m": (57, 61, 66), "Eb": (58, 63, 67), "Cm": (55, 60, 63), "Dm7": (57, 60, 65), "Gmaj": (59, 62, 66), "Em7": (59, 62, 67), "Asus": (57, 62, 64), "Dadd": (57, 64, 66), "Eo": (58, 64, 67)}
BASS = {"D": 38, "G": 43, "A": 45, "B": 47, "C": 48, "F": 41, "E": 40}
def root(name):
    low = name.split("/")[1] if "/" in name else re.match(r"[A-G][#b]?", name)[0]
    k = BASS[low[0]] + (low[1:] == "#") - (low[1:] == "b"); return k if k < 46 else k - 12
def chord(name): return CHORD[name.split("/")[0]]
def bars(names, each=4):
    return [(i * each, n) for i, n in enumerate(names.replace("|", " ").split())]
def pads(names, each=4, at=0, up=0):
    return [(at + b, k + up, 1, each * 1.02) for b, n in bars(names, each) for k in chord(n)]
def arp(names, order, step, each=4, at=0, up=0, long=1.6):
    """The chord's notes one by one: 0 its bass an octave up, 1 to 3 its own, 4 to 6 the same an octave higher, `.` nothing. None rings into the next chord."""
    out, marks = [], order.split()
    for b, n in bars(names, each):
        ks = (root(n) + 12, *chord(n), *(k + 12 for k in chord(n)))
        out += [(at + b + i * step, ks[int(m[0])] + up, 1.15 if i % 4 == 0 else .92, min(step * long, each - i * step)) for i, m in enumerate(marks) if m != "."]
    return out
def low(names, beat, each=4, at=0, up=0):
    """`beat`: "0:1 0:1.5 7:.5": steps above the root, and beats."""
    out = []
    for b, n in bars(names, each):
        t = b
        for w in beat.split():
            s, _, d = w.partition(":"); d = float(d or 1)
            if s != "r": out.append((at + t, root(n) + (12 if s == "7" and "/" in n else int(s)) + up, 1.1 if t == b else .95, d * .9))
            t += d
    return out
def drum(marks, step, key, count, at=0, each=4):
    return [(at + bar * each + i * step, key, {"x": 1, "o": .6, "-": .35}[m], step) for bar in range(count) for i, m in enumerate(marks.replace(" ", "")) if m != "."]

# Each tune: beats a minute, its beats, how much of a hall, how bright at most, and its parts: (instrument, how loud next to the others in dB, where from left to right, notes)
def tunes():
    T = {}
    # WAITING: people come in, and the end of a game. A minute each.
    A, B, last = "D Bm G A D Bm G A", "G D/F# Em A Bm G Em A", "D Bm G A Bm G Asus A"
    walk = "0 2 3 4 3 2 3 2"
    T["lobby-1"] = (100, 96, .24, 9000, [
        ("harp", 0, -.2, arp(A, walk, .5) + arp(B, "0 1 2 3 4 3 2 1", .5, at=32) + arp(last, walk, .5, at=64)),
        ("slow", -11, 0, pads(A) + pads(B, at=32) + pads(last, at=64)),
        ("pizz", -5, .1, low(A, "0:2 7:2") + low(B, "0:2 7:1 0:1", at=32) + low(last, "0:2 7:2", at=64)),
        ("flute", -3, .25, line("B4:1.5 C#5:.5 D5:2 | A4:1.5 F#4:.5 A4:2 | G4:1.5 A4:.5 B4:1 G4 | A4:3 r:1 | D5:1.5 C#5:.5 B4:2 | B4:1 A4 G4 D5 | E5:1.5 D5:.5 B4:1 G4 | A4:3 r:1", 32)),
        ("celesta", -9, .35, line("r:2 F#5:1 A5 | r:2 D5:1 F#5 | r:2 B5:1 A5 | r:4 | r:2 A5:1 F#5 | r:2 D5:1 B4 | r:2 G5:1 B5 | A5:3 r:1", 0) + line("F#5:1.5 E5:.5 D5:2 | D5:1.5 E5:.5 F#5:2 | G5:1.5 F#5:.5 D5:2 | E5:3 r:1 | F#5:1.5 E5:.5 D5:2 | B5:1.5 A5:.5 G5:2 | A5:2 D5 | C#5:3 r:1", 64)),
    ])
    A, B, last = "D G D A Bm G Em A", "Bm F#m G D Em G Asus A", "D G Bm A G D Em A"
    pick = "0 2 3 2 1 3 2 3"
    T["lobby-2"] = (96, 96, .2, 9000, [
        ("guitar", 0, -.25, arp(A, pick, .5, long=2.5) + arp(B, "0 . 3 2 1 2 3 2", .5, at=32, long=2.5) + arp(last, pick, .5, at=64, long=2.5)),
        ("bass", -4, 0, low(A, "0:1.5 0:.5 7:2") + low(B, "0:3 7:1", at=32) + low(last, "0:1.5 0:.5 7:2", at=64)),
        ("clarinet", -3, .2, line("A4:1 D5 E5 F#5 | G5:1.5 F#5:.5 D5:2 | A4:1 D5 E5 F#5 | E5:3 r:1 | D5:1.5 C#5:.5 B4:2 | D5:1.5 B4:.5 G4:2 | G4:1 B4 D5 B4 | C#5:3 r:1")),
        ("vibes", -6, .35, line("F#5:2 D5 | C#5:2 A4 | B4:2 D5 | A4:3 r:1 | G5:2 E5 | D5:2 B4 | D5:2 E5 | C#5:3 r:1", 32)),
        ("slow", -12, 0, pads(B, at=32) + pads(last, at=64)),
        ("flute", -4, .2, line("F#5:1.5 E5:.5 D5:1 A4 | B4:2 D5 | F#5:1.5 E5:.5 D5:1 B4 | E5:3 r:1 | G5:1 F#5 E5 D5 | A4:2 F#4 | G4:1 A4 B4 D5 | C#5:2 A4", 64)),
        ("kit", -15, .3, drum("-.o. -.o.", .5, 70, 24)),
    ])
    A, B, last = "D D G A D Bm Em A", "G A F#m Bm G A D A", "D Bm G A G Bm Em A"
    T["lobby-3"] = (112, 112, .18, 9000, [
        ("marimba", 0, -.2, arp(A, "1 . 2 3 . 2 3 .", .5) + arp(B, "1 3 2 . 3 2 1 .", .5, at=32) + arp(last, "1 . 2 3 . 2 3 .", .5, at=64) + arp("D G Em A", "1 . . 2 . . 3 .", .5, at=96)),
        ("pizz", -3, .05, low(A, "0:1 r:.5 0:.5 7:1 12:1") + low(B, "0:1 r:1 7:1 r:1", at=32) + low(last, "0:1 r:.5 0:.5 7:1 12:1", at=64) + low("D G Em A", "0:2 7:2", at=96)),
        ("glock", -9, .35, line("r:.5 D5 F#5 A5 B5:1 A5 | r:4 | r:.5 B4 D5 G5 A5:1 G5 | E5:2 r | r:.5 D5 F#5 A5 B5:1 A5 | F#5:2 D5 | r:.5 E5 G5 B5 A5:1 G5 | E5:2 r")),
        ("oboe", -5, .2, line("B4:1 D5 G5:1.5 F#5:.5 | E5:3 r:1 | C#5:1 F#5 A5:1.5 G5:.5 | F#5:3 r:1 | B4:1 D5 G5:1.5 F#5:.5 | E5:1 C#5 A4 C#5 | D5:3 r:1 | r:4", 32)),
        ("flute", -5, .2, line("A4:.5 D5 F#5:1 E5 D5 | F#5:1.5 D5:.5 B4:2 | B4:.5 D5 G5:1 F#5 D5 | E5:3 r:1 | G5:1.5 F#5:.5 D5:2 | F#5:1.5 E5:.5 D5:2 | G5:1 F#5 E5 B4 | C#5:3 r:1", 64)),
        ("slow", -13, 0, pads(B, at=32) + pads("D G Em A", at=96)),
        ("kit", -13, .25, drum("..o. ..o.", .5, 54, 28)),
    ])
    # BETWEEN: under the answer, the table and the next question, which people read and the host talks over. Few notes, and slow ones.
    A, B = "D G Bm A G D Em A", "Bm G D A G F#m Em Asus"
    T["rest-1"] = (72, 64, .34, 3600, [
        ("harp", 0, -.25, arp(A, "0 2 3 5 . 3 2 .", .5, long=3) + arp(B, "0 . 2 3 5 . 3 .", .5, at=32, long=3)),
        ("slow", -7, .1, pads(A) + pads(B, at=32)),
        ("celesta", -8, .3, line("r:2 A5:1 F#5 | r:4 | r:2 F#5:1 D5 | r:4 | r:2 D5:1 G5 | F#5:3 r:1 | r:4 | E5:3 r:1") + line("D5:2 F#5 | G5:3 r:1 | A5:2 F#5 | E5:3 r:1 | D5:2 B4 | A4:3 r:1 | B4:2 G4 | A4:3 r:1", 32)),
    ])
    A, B = "G D Em Bm G D Asus A", "Em G D A Em Bm G A"
    T["rest-2"] = (76, 64, .3, 3600, [
        ("guitar", 0, -.25, arp(A, "0 2 3 2 . 3 2 .", .5, long=3) + arp(B, "0 . 3 . 2 . 3 .", .5, at=32, long=3)),
        ("vibes", -5, .3, line("D5:3 r:1 | F#5:2 E5 | r:4 | D5:3 r:1 | B4:3 r:1 | A4:2 D5 | E5:3 r:1 | r:4") + line("G5:2 E5 | D5:3 r:1 | r:2 F#5 | E5:3 r:1 | G5:2 F#5 | D5:3 r:1 | B4:2 D5 | C#5:3 r:1", 32)),
        ("slow", -9, 0, pads(A) + pads(B, at=32)),
        ("bass", -6, 0, low(A, "0:4") + low(B, "0:4", at=32)),
    ])
    A, B = "D Bm Em A F#m G Em A", "G A Bm G Em A D Asus"
    T["rest-3"] = (69, 64, .36, 3400, [
        ("piano", 0, -.15, arp(A, "0 2 3 . 5 . 3 .", .5, long=3) + arp(B, "0 3 . 5 . 3 2 .", .5, at=32, long=3)),
        ("cello", -7, .2, line("F#3:4 | D3:4 | G3:2 B3 | A3:4 | C#4:3 A3:1 | B3:4 | G3:2 E3 | E3:4") + line("B3:3 D4:1 | C#4:4 | D4:2 B3 | G3:4 | E3:2 G3 | A3:4 | F#3:3 A3:1 | A3:4", 32)),
        ("slow", -9, 0, pads(A) + pads(B, at=32)),
        ("box", -11, .35, line("r:3 A5:.5 F#5 | r:4 | r:3 G5:.5 B5 | r:4 | r:3 F#5:.5 A5 | r:4 | r:3 E5:.5 G5 | r:4", 32)),
    ])
    A, B = "Bm G D A Bm G Em A", "D A G D Em Bm G A"
    T["rest-4"] = (74, 64, .34, 3500, [
        ("vibes", 0, .2, arp(A, "0 . 3 . 2 . 5 .", .5, long=4) + arp(B, "0 . 2 3 . 5 . .", .5, at=32, long=4)),
        ("harp", -5, -.3, arp(A, ". 2 . 3 . . . 3", .5, long=3) + arp(B, ". . . . 3 . 2 3", .5, at=32, long=3)),
        ("choir", -10, 0, pads(A) + pads(B, at=32)),
        ("clarinet", -6, -.05, line("F#4:3 E4:1 | D4:4 | r:4 | E4:3 C#4:1 | D4:3 F#4:1 | G4:4 | r:4 | A4:4") + line("F#4:2 A4 | E4:4 | r:4 | F#4:4 | G4:2 B4 | F#4:4 | r:4 | E4:4", 32)),
    ])
    # THINKING, with others: two beats a second, as the clock goes. Every eight seconds a part begins on D, and there the time may be up.
    tick = lambda key, marks, db, pan=.3: ("kit", db, pan, drum(marks, .5, key, 16))
    P = ["Dm Dm Gm A", "Dm Bb Gm A", "F C Gm A", "Dm Bb Eo A"]; W = " ".join(P)
    T["think-1"] = (120, 64, .18, 8000, [  # on tiptoe
        ("pizz", 0, -.1, line("D3:1 F3 A3 F3 | D3 F3 E3 C#3 | G3 Bb3 A3 G3 | A3 G3 E3 C#3 | D3 F3 A3 C4 | Bb3 A3 F3 D3 | G3 Bb3 D4 Bb3 | A3 E3 C#3 A2 | F3 A3 C4 A3 | C3 E3 G3 E3 | G3 D3 Bb2 D3 | A3 E3 C#3 E3 | D3 A3 F3 A3 | Bb3 F3 D3 F3 | E3 G3 Bb3 G3 | A3 G3 E3 C#3", up=-12) + line("r:.5 A3+F4 r A3+F4 r A3+F4 r A3+F4 " * 2 + "r:.5 Bb3+D4 r Bb3+D4 r Bb3+D4 r Bb3+D4 | r:.5 C#4+E4 r C#4+E4 r C#4+E4 r:1 ") ),
        ("clarinet", 0, .2, line("r:1 A4:.5 Bb4 A4:1 F4 | r:1 E4:.5 F4 D4:2 | r:1 G4:.5 A4 Bb4:1 D5 | C#5:1.5 Bb4:.5 A4:2 | r:4 | r:1 D5:.5 C5 Bb4:1 F4 | r:1 G4:.5 Bb4 D5:1 Bb4 | A4:3 r:1 | C5:1.5 A4:.5 F4:1 A4 | G4:1.5 E4:.5 C4:1 E4 | D4:1 G4 Bb4 D5 | C#5:3 r:1 | r:1 A4:.5 Bb4 A4:1 F4 | r:1 F4:.5 G4 F4:1 D4 | E4:1 G4 Bb4 G4 | A4:3 r:1")),
        ("box", -9, .35, line("r:4 | r:4 | r:4 | r:4 | A5:1 F5 D5 F5 | r:4 | Bb5:1 G5 D5 G5 | r:4", 0) + line("r:4 | r:2 D6:.5 C6 Bb5:1 | r:4 | r:2 C#6:.5 Bb5 A5:1", 48)),
        ("slow", -12, 0, pads(" ".join(P[2:]), at=32)),
        tick(76, "o.-. o.-.", -14),
    ])
    P = ["Dm7 G Dm7 C", "Dm7 G Bb C", "F G Bb C", "Dm7 G Bb A"]; W = " ".join(P)
    T["think-2"] = (120, 64, .16, 8500, [  # wood
        ("marimba", 0, -.2, arp(" ".join(P[:2]), "1 . 3 2 . 3 2 .", .5) + arp(P[2], "1 3 2 3 1 3 2 3", .5, at=32) + arp(P[3], "1 . 3 2 . 3 2 .", .5, at=48)),
        ("bass", -3, 0, low(W, "0:1.5 0:1.5 7:1")),
        ("vibes", -4, .25, line("r:4 | r:4 | A4:1.5 C5:1.5 D5:1 | C5:2 G4 | F5:1.5 E5:1.5 C5:1 | D5:3 r:1 | r:1 D5 F5 D5 | E5:3 r:1 | A5:1.5 G5:1.5 F5:1 | G5:1.5 F5:1.5 D5:1 | F5:1.5 D5:1.5 Bb4:1 | C5:3 r:1 | r:1 A4 C5 D5 | B4:3 r:1 | D5:1.5 C5:1.5 Bb4:1 | C#5:3 r:1")),
        tick(70, "--o- --o-", -13), ("kit", -15, -.3, drum("...o ..o.", .5, 75, 12, at=16)),
    ])
    P = ["D A Bm G", "D A G A", "Bm G D A", "G D Em A"]; W = " ".join(P)
    T["think-3"] = (120, 64, .2, 8500, [  # a thumb piano
        ("kalimba", 0, -.15, arp(" ".join(P[:2]), "1 2 3 . 2 3 . 2", .5, up=12) + arp(" ".join(P[2:]), "1 . 3 2 . 3 1 2", .5, at=32, up=12)),
        ("bass", -4, 0, low(W, "0:1 r:.5 7:.5 12:1 7:1")),
        ("harp", -5, .25, line("r:4 | r:4 | F#4:1 B4 D5 B4 | G4:1 B4 D5:2 | F#5:1.5 E5:.5 D5:1 A4 | C#5:2 E5 | D5:1.5 B4:.5 G4:1 B4 | A4:3 r:1 | D5:1 F#5 B5:2 | B5:1 G5 D5:2 | A5:1.5 F#5:.5 D5:2 | E5:3 r:1 | D5:1 B4 G4 B4 | A4:1 D5 F#5:2 | G5:1 E5 B4 E5 | C#5:3 r:1")),
        ("slow", -13, 0, pads(" ".join(P[1:3]), at=16)),
        tick(70, "-.o. -.o-", -14),
    ])
    P = ["D D Eb D", "Gm D Cm D", "Eb D Cm D", "D Gm Cm D"]; W = " ".join(P)
    T["think-4"] = (120, 64, .2, 8000, [  # on the road, in the scale of the East
        ("guitar", 0, -.15, line("D4:1 Eb4:.5 F#4 G4:1 F#4 | Eb4:.5 F#4 Eb4 D4:1.5 r:1 | G4:1 A4:.5 Bb4 A4:1 G4 | F#4:3 r:1 | Bb4:1 A4:.5 G4 A4:1 Bb4 | A4:.5 G4 F#4 A4:1.5 r:1 | G4:.5 F#4 Eb4 G4 F#4 Eb4 D4 C4 | D4:3 r:1 | G4:1 Bb4:.5 A4 G4:1 Bb4 | A4:1.5 F#4:.5 D4:2 | Eb4:.5 G4 C5 G4 Eb4 G4 C5:1 | D5:1 C5:.5 Bb4 A4:2 | D5:1 C5:.5 Bb4 A4 G4 F#4:1 | G4:1 Bb4 D5 Bb4 | C5:.5 Bb4 A4 G4 F#4 Eb4 C4:1 | D4:3 r:1")),
        ("dulcimer", -7, .3, arp(" ".join(P[:2]), ". . 3 . . 3 . 3", .5) + arp(" ".join(P[2:]), "2 . 3 2 . 3 2 3", .5, at=32)),
        ("cello", -6, 0, [(b, k, 1, 4.05) for b, n in bars(W) for k in {"D": (50, 57), "Eb": (51, 58), "Gm": (50, 55), "Cm": (48, 55)}[n]]),
        ("kit", -7, .1, drum("x..o x.o.", .5, 64, 16)), ("kit", -13, -.25, drum("..-. ..o-", .5, 54, 12, at=16)),
    ])
    P = ["Dm A/C# F/C G/B Bb Gm A A", "Dm A/C# F/C G/B Bb Gm A A"]; W = " ".join(P * 2)
    T["think-5"] = (120, 64, .2, 8500, [  # clockwork
        ("celesta", 0, .2, arp(W, "3 2 1 2", .5, each=2, up=12)),
        ("pizz", 0, -.15, low(W, "0:1 12:1", each=2)),
        ("strings", -6, 0, line("A4:1.5 F4:.5 | E4:2 | C5:1.5 A4:.5 | G4:2 | F4:1 G4 | Bb4:1 G4 | A4:3 r:1 | D5:1.5 A4:.5 | C#5:1 E5 | F5:1.5 C5:.5 | D5:2 | D5:1 Bb4 | G4:1 Bb4 | A4:3 r:1", 16)),
        ("clarinet", -5, .1, line("F4:1 A4 | E4:1 A4 | F4:1 C5 | D5:1 B4 | Bb4:1.5 F4:.5 | G4:1 D5 | C#5:3 r:1", 48)),
        tick(76, "x.-. o.-.", -14),
    ])
    P = ["Dm Dm Gm Dm", "Bb C Gm A", "Dm Dm Gm Dm", "Bb C Gm A"]; W = " ".join(P)
    T["think-6"] = (120, 64, .16, 8000, [  # by night
        ("bass", 0, 0, line("D2:1.5 F2:.5 G2:1 A2 | r:.5 C3 A2 G2 F2:1 D2 | G2:1.5 Bb2:.5 C3:1 D3 | r:.5 C3 A2 F2 D2:2 | Bb2:1.5 D3:.5 F2:1 Bb2 | C3:1.5 G2:.5 E2:1 C3 | G2:1 Bb2 D3 Bb2 | A2:1 G2 E2 C#2 " * 2, up=12)),
        ("vibes", -2, .25, line("r:1.5 C4+F4+A4:.5 r:2 | r:1.5 C4+F4+A4:.5 r:1 C4+F4:1 | r:1.5 Bb3+D4+F4:.5 r:2 | r:1.5 C4+F4+A4:.5 r:2 | r:1.5 D4+F4+A4:.5 r:2 | r:1.5 E4+G4+Bb4:.5 r:2 | r:1.5 Bb3+D4+A4:.5 r:2 | r:1.5 C#4+G4+Bb4:.5 r:2 " * 2)),
        ("flute", -3, -.2, line("r:1 A4:.5 C5 D5:1.5 C5:.5 | A4:3 r:1 | r:1 G4:.5 Bb4 D5:1.5 C5:.5 | A4:3 r:1 | F5:1.5 D5:.5 Bb4:2 | E5:1.5 C5:.5 G4:2 | D5:1 Bb4 G4 Bb4 | A4:3 r:1", 32)),
        ("piano", -6, -.2, line("r:3 A4:.5 C5 | D5:2 r | r:3 Bb4:.5 C5 | D5:2 r | r:4 | r:2 G4:.5 A4 Bb4:1 | r:4 | r:2 A4:.5 Bb4 C#5:1")),
        tick(42, "-.o- -.o-", -14), ("kit", -14, -.1, drum(".... o...", .5, 37, 16)),
    ])
    # THINKING, alone: one beat a second, and nothing that ticks.
    def calm(order, *parts): return " ".join(parts), order
    W = "D G Bm A D Em G A"
    T["alone-think-1"] = (60, 32, .32, 3200, [
        ("harp", 0, -.2, arp(W, "0 2 3 5 3 2 3 2", .5, long=3)), ("slow", -7, .1, pads(W)),
        ("celesta", -7, .3, line("r:4 | r:4 | F#5:1.5 D5:.5 B4:2 | C#5:3 r:1 | F#5:1.5 E5:.5 D5:2 | G5:1 E5 B4:2 | D5:1.5 B4:.5 G4:2 | A4:3 r:1")),
    ])
    W = "Dm Bb F C Dm Gm Bb A"
    T["alone-think-2"] = (60, 32, .28, 3400, [
        ("guitar", 0, -.2, arp(W, "0 1 2 3 2 1 2 3", .5, long=3)), ("slow", -9, .1, pads(W)),
        ("flute", -6, .2, line("r:4 | D5:2 F5 | C5:3 A4:1 | G4:3 r:1 | A4:2 D5 | Bb4:3 G4:1 | F4:2 D4 | E4:3 r:1")),
    ])
    W = "D Bm G A D F#m Em A"
    T["alone-think-3"] = (60, 32, .32, 3200, [
        ("vibes", 0, .2, arp(W, "0 . 2 3 . 5 3 .", .5, long=4)), ("cello", -7, -.15, line("F#3:4 | D3:3 F#3:1 | G3:4 | E3:4 | F#3:3 A3:1 | A3:4 | G3:2 B3 | A3:4")),
        ("slow", -10, 0, pads(W)),
    ])
    W = "Dm C Bb A Dm F Gm A"
    T["alone-think-4"] = (60, 32, .34, 3300, [
        ("piano", 0, -.15, arp(W, "0 2 3 5 . 3 2 .", .5, long=3)), ("slow", -7, 0, pads(W)),
        ("box", -8, .3, line("r:2 A5:1 F5 | r:4 | r:2 F5:1 D5 | r:4 | r:2 D5:1 A5 | C6:3 r:1 | r:2 Bb5:1 G5 | r:4")),
    ])
    W = "D Em G A Bm G Em A"
    T["alone-think-5"] = (60, 32, .32, 3300, [
        ("kalimba", 0, .15, arp(W, "1 3 2 . 3 . 2 3", .5, up=12)), ("harp", -4, -.25, low(W, "0:2 7:2", up=12)), ("choir", -11, 0, pads(W)),
        ("clarinet", -7, .05, line("r:4 | r:4 | D4:2 B4 | A4:3 r:1 | F#4:2 D4 | G4:3 r:1 | E4:2 G4 | A4:3 r:1")),
    ])
    return T

def play(ins, notes, long):
    drums = ins == "kit"; c = 9 if drums else 0
    synth.program_select(c, font, 128 if drums else 0, 0 if drums else INS[ins])
    ev = sorted([(a, 1, k, v) for a, k, v, l in notes] + [(a + l, 0, k, 0) for a, k, v, l in notes]); out, at = [], 0
    def on_to(t):
        nonlocal at
        n = int(t * R) - at
        if n > 0: out.append(np.frombuffer(synth.generate(n), np.float32).reshape(-1, 2).copy()); at += n
    for t, on, k, v in ev:
        on_to(t); synth.noteon(c, int(k), int(v)) if on else synth.noteoff(c, int(k))
    on_to(long); synth.generate(R * 4)  # what still rings is not the next part's
    return np.concatenate(out)[: int(long * R)].astype(np.float64)
def heard(x):  # how loud it is to an ear, in dB, without its silences
    y = sosfilt(butter(1, 150, "high", fs=R, output="sos"), x, axis=0); y = y + .6 * sosfilt(butter(1, 1500, "high", fs=R, output="sos"), y, axis=0)
    m = int(.4 * R); p = (y[: len(y) // m * m] ** 2).sum(1).reshape(-1, m).mean(1) + 1e-12
    return 10 * np.log10(p[p > p.max() * .03].mean())
TAIL = 2.5
def ready(font_at):  # once for each worker: the set takes seconds to open
    import tinysoundfont
    global synth, font
    synth = tinysoundfont.Synth(gain=-6, samplerate=R); font = synth.sfload(font_at)
def make(job):
    name, (pace, beats, wet, top, parts), to = job
    rng = np.random.default_rng(zlib.crc32(name.encode())); beat = 60 / pace; long = beats * beat; whole = np.zeros((int((long + TAIL) * R), 2))
    for ins, db, pan, notes in parts:
        soft = ins in ("slow", "choir", "cello", "strings")
        # nobody plays like a machine: a few milliseconds and a little strength, more or less
        hand = [(max(0, a * beat + (0 if a == 0 else rng.normal(0, .006))), k, np.clip(74 * v * rng.normal(1, .06), 20, 120), l * beat) for a, k, v, l in notes if a < beats]
        x = play(ins, hand, long + TAIL)
        x *= 10 ** ((db - 20 - heard(x)) / 20); x *= np.array([1 - max(0, pan), 1 + min(0, pan)])
        if soft: x *= np.interp(np.arange(len(x)) / R, [0, .6, long, long + 1.5], [.3, 1, 1, 0])[:, None]
        whole += x
    n = int(2.4 * R); t = np.arange(n) / R; ir = rng.standard_normal((n, 2)) * np.exp(-6.9 * t / 2.4)[:, None]
    ir = sosfilt(butter(2, [180, 5000], "band", fs=R, output="sos"), ir, axis=0); ir[: int(.018 * R)] = 0; ir /= np.sqrt((ir ** 2).sum(0))
    whole = whole + wet * np.stack([fftconvolve(whole[:, i], ir[:, i])[: len(whole)] for i in (0, 1)], 1)
    whole = sosfilt(butter(1, top, "low", fs=R, output="sos"), whole, axis=0)
    whole *= np.interp(np.arange(len(whole)) / R, [0, long + .6, long + TAIL], [1, 1, 0])[:, None]
    whole *= 10 ** ((LOUD[re.sub(r"-\d+$", "", name)] - heard(whole)) / 20); peak = np.abs(whole).max()
    if peak > .9: whole = np.tanh(whole / .9) * .9
    x = np.vstack([np.zeros((int(PAD * R), 2)), whole]); rate = 32000 if top > 5000 else 24000
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(R), "-ac", "2", "-i", "-", "-map_metadata", "-1", "-ar", str(rate), "-c:a", "libmp3lame", "-q:a", "6", f"{to}/{name}.mp3"], input=(x * 32767).astype(np.int16).tobytes(), check=True)
    return f"{name:15} {long:6.2f} s and {TAIL} more  {heard(whole):.1f} dB  peak {peak:.2f}"
LOUD = {"lobby": -24, "rest": -26, "think": -22, "alone-think": -24}
if __name__ == "__main__":
    wanted = sys.argv[3:]
    with Pool(8, ready, [sys.argv[1]]) as pool:
        for said in pool.imap(make, [(name, tune, sys.argv[2]) for name, tune in tunes().items() if not wanted or name in wanted]): print(said, flush=True)
