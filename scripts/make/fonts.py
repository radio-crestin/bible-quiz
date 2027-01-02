"""The app's letters, from the website's own: one small file for each weight, as a phone wants them.
uv run --with fonttools --with brotli python scripts/make/fonts.py   (once; the files are in app/fonts/)
Beside them, how wide each letter of the questions is, in thousandths of its size: app/measure.ts counts lines with it.
"Loud" is Rubik. "Calm" is Atkinson Hyperlegible Next with the digits of Figtree, as in src/client/styles/base.css: its own zero has a stroke through it."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from fontTools.merge import Merger
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.ttLib.scaleUpem import scale_upem
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[2]
LETTERS = [*range(0x20, 0x7F), *range(0xA0, 0x180), 0x218, 0x219, 0x21A, 0x21B, *range(0x2010, 0x2028), 0x2030, 0x2039, 0x203A, 0x2044, 0x2060, 0x20AC, 0x2122, 0x2190, 0x2192, 0x2212, 0x25BE]
DIGITS = list(range(0x30, 0x3A))


def part(name, files, weight, letters):
    font = instantiateVariableFont(TTFont(ROOT / f"node_modules/@fontsource-variable/{name}/files/{files}-wght-normal.woff2"), {"wght": weight})
    options = Options(layout_features=["kern", "tnum", "mark", "mkmk", "ccmp", "locl"], hinting=False, notdef_outline=True)
    its = Subsetter(options)
    its.populate(unicodes=letters)
    its.subset(font)
    if font["head"].unitsPerEm != 1000: scale_upem(font, 1000)
    font.flavor = None
    return font


with TemporaryDirectory() as folder:
    for family, weight, parts in [
        *[("Loud", w, [("rubik", "rubik-latin", LETTERS), ("rubik", "rubik-latin-ext", LETTERS)]) for w in (700, 800, 900)],
        *[("Calm", w, [("atkinson-hyperlegible-next", "atkinson-hyperlegible-next-latin", [c for c in LETTERS if c not in DIGITS]), ("atkinson-hyperlegible-next", "atkinson-hyperlegible-next-latin-ext", LETTERS), ("figtree", "figtree-latin", DIGITS)]) for w in (500, 600, 700, 800)],
    ]:
        files = []
        for i, (name, file, letters) in enumerate(parts):
            files.append(f"{folder}/{i}.ttf")
            part(name, file, weight, letters).save(files[-1])
        font = Merger().merge(files)
        style = {500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black"}[weight]
        names = font["name"]
        names.names = []
        for at, said in {1: f"{family} {style}", 2: "Regular", 3: f"{family} {weight}", 4: f"{family} {style}", 5: "Version 1.0", 6: f"{family}-{style}", 13: "SIL Open Font License 1.1", 16: family, 17: style}.items():
            names.setName(said, at, 3, 1, 0x409)
            names.setName(said, at, 1, 0, 0)
        font["OS/2"].usWeightClass = weight
        to = ROOT / f"app/fonts/{family}-{weight}.ttf"
        to.parent.mkdir(exist_ok=True)
        font.save(to)
        if (family, weight) == ("Calm", 700):
            wide, letters = font["hmtx"], font.getBestCmap()
            (ROOT / "app/fonts/widths.json").write_text(json.dumps({chr(c): wide[name][0] for c, name in sorted(letters.items())}, ensure_ascii=False, separators=(",", ":")))
        missing = [chr(c) for c in map(ord, "ăâîșțĂÂÎȘȚ0123456789„”’…–") if c not in font.getBestCmap()]
        print(to.name, f"{to.stat().st_size / 1000:.0f} KB", "missing: " + "".join(missing) if missing else "")
