"""
Makes the recordings of src/client/hymns from the scores of Open Hymnal: see docs/hymns.md.
One stanza played twice, softly, on a piano with strings behind it, in D.

  uv venv v && uv pip install --python v/bin/python mido numpy && uv pip install --python v/bin/python --no-deps tinysoundfont
  v/bin/python scripts/make/hymns.py <folder with Open Hymnal's MIDI files> <MuseScore_General.sf3>
"""
import glob, subprocess, sys
import mido, numpy as np, tinysoundfont

RATE = 44100
# number in Open Hymnal, file, beats a minute, beats in a stanza, and in the introduction before it
HYMNS = [
    (219, "amazing-grace", 84, 48, 12),
    (148, "holy-holy-holy", 88, 64, 8),
    (285, "what-a-friend", 84, 64, 8),
    (228, "nearer-my-god", 132, 96, 24),
    (296, "joyful-joyful", 104, 64, 8),
    (218, "abide-with-me", 80, 64, 16),
    (78, "silent-night", 54, 36, 6),
]
KEYS = {"C": 60, "Db": 61, "D": 62, "Eb": 63, "E": 64, "F": 65, "G": 67, "Ab": 68, "A": 69, "Bb": 70}
PIANO, STRINGS, WARM = 0, 1, 2


def record(folder, sounds, number, name, bpm, stanza, intro):
    score = mido.MidiFile(glob.glob(f"{folder}/{number:03}.*")[0])
    key = next(x.key for t in score.tracks for x in t if x.type == "key_signature")
    voices = []  # soprano, alto, tenor, bass: (from beat, to beat, note)
    for track in score.tracks[1:]:
        now, on, notes = 0, {}, []
        for x in track:
            now += x.time
            if x.type == "note_on" and x.velocity:
                on.setdefault(x.note, []).append(now)
            elif x.type in ("note_off", "note_on") and on.get(x.note):
                notes.append((on[x.note].pop(0) / score.ticks_per_beat, now / score.ticks_per_beat, x.note))
        voices.append(sorted(notes))
    up = 62 - KEYS[key]
    up = up if up >= -6 else up + 12

    synth = tinysoundfont.Synth(gain=-6, samplerate=RATE)
    font = synth.sfload(sounds)
    for channel, program in ((PIANO, 0), (STRINGS, 49), (WARM, 89)):
        synth.program_select(channel, font, 0, program)

    beat, rng, played = 60 / bpm, np.random.default_rng(7), []  # played: (second, channel, note, how loud, until)
    first = min(v[0][0] for v in voices) + intro
    for turn in range(2):
        for k, voice in enumerate(voices):
            for a, b, note in voice:
                if not first - 1e-6 <= a < first + stanza - 1e-6:
                    continue
                at, long, note = (a - first + turn * stanza) * beat, (b - a) * beat, note + up
                lift = 4 * np.sin(np.pi * min(1, (a - first) / stanza))  # a stanza breathes
                soft = [66, 46, 44, 52][k] + lift + (3 if (a - first) % 4 < 0.01 else 0) + rng.integers(-3, 4)
                played.append((at + rng.uniform(0, 0.012) + k * 0.004, PIANO, note, int(soft), at + long * 1.02))
                if k == 0 and turn == 1:  # the second time also an octave above, lightly
                    played.append((at + 0.01, PIANO, note + 12, int(soft - 24), at + long))
                if k > 0:
                    played.append((at, STRINGS, note, int(34 + 10 * turn + lift), at + long * 1.05))
                if k == 3:
                    played.append((at, WARM, note, 24, at + long))

    steps = [(at, 1, c, n, v) for at, c, n, v, _ in played] + [(end, 0, c, n, 0) for _, c, n, _, end in played]
    out, done = np.zeros((int((2 * stanza * beat + 4) * RATE) + 1, 2), np.float32), 0
    for at, on, c, n, v in sorted(steps, key=lambda x: x[:2]):
        if int(at * RATE) > done:
            out[done : int(at * RATE)] = np.frombuffer(bytes(synth.generate(int(at * RATE) - done)), np.float32).reshape(-1, 2)
            done = int(at * RATE)
        synth.noteon(c, n, v) if on else synth.noteoff(c, n)
    out[done:] = np.frombuffer(bytes(synth.generate(len(out) - done)), np.float32).reshape(-1, 2)

    # A room around it: a second and a half of soft, darkening echo.
    size = int(1.9 * RATE)
    room = rng.normal(size=(size, 2)) * np.exp(-np.arange(size) / RATE / 0.42)[:, None]
    for i in range(2):
        room[:, i] = np.convolve(room[:, i], np.hanning(28) / np.hanning(28).sum(), "same")
    room[: int(0.012 * RATE)] = 0
    room /= np.sqrt((room**2).sum(0))
    whole = 1 << int(np.ceil(np.log2(len(out) + size)))
    echo = np.fft.irfft(np.fft.rfft(out, whole, axis=0) * np.fft.rfft(room, whole, axis=0), whole, axis=0)[: len(out)]
    mix, fade = 0.86 * out + 0.30 * echo, int(2.2 * RATE)
    mix[-fade:] *= np.linspace(1, 0, fade)[:, None] ** 1.5
    mix /= np.abs(mix).max() * 1.12
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(RATE), "-ac", "2", "-i", "-", "-af", "highpass=f=45,lowpass=f=9000,loudnorm=I=-20:TP=-2:LRA=9"]
        + ["-ar", "44100", "-c:a", "libmp3lame", "-q:a", "6", "-joint_stereo", "1", "-map_metadata", "-1", "-id3v2_version", "0", f"src/client/hymns/{name}.mp3"],
        input=(mix * 32767).astype("<i2").tobytes(),
        check=True,
    )


for hymn in HYMNS:
    if len(sys.argv) < 4 or hymn[1] in sys.argv[3:]:  # one alone: its file's name at the end
        record(sys.argv[1], sys.argv[2], *hymn)
