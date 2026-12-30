"""
Makes content/bible/en.txt, the English text that opens from a verse in a game: the Berean Standard Bible, in the public domain (https://berean.bible).
A chapter to a line: its book and number, then each verse after a tab. A verse that this translation leaves out, as John 5:4, is empty there.

  curl -O https://ebible.org/Scriptures/engbsb_usfx.zip && unzip engbsb_usfx.zip engbsb_usfx.xml
  python3 scripts/make/bible.py engbsb_usfx.xml > content/bible/en.txt
"""
import re, sys
import xml.etree.ElementTree as ET

LEFT_OUT = {"f", "x", "s", "id", "h", "toc", "languageCode"}  # notes, headings, names
verse = None
chapters = []  # (book from 1, chapter, {verse: words})


def add(words):
    if verse and words:
        chapters[-1][2][verse] = chapters[-1][2].get(verse, "") + words


def walk(part):
    global verse
    if part.tag not in LEFT_OUT and part.get("sfm") not in {"mt", "ms", "mr", "r"}:
        if part.tag == "book":
            walk.book = getattr(walk, "book", 0) + 1
        elif part.tag == "c":
            verse = None
            chapters.append((walk.book, int(part.get("id")), {}))
        elif part.tag == "v":
            verse = int(part.get("id"))
        elif part.tag == "ve":
            verse = None
        add(" " if part.tag in {"p", "q", "b"} else "")
        add(part.text)
        for inner in part:
            walk(inner)
    else:
        add(" ")
    add(part.tail)


walk(ET.parse(sys.argv[1]).getroot())
for number, chapter, verses in chapters:
    said = [re.sub(r" (?=[,.;:!?”’)])", "", " ".join(verses.get(n, "").split())) for n in range(1, max(verses) + 1)]
    print(f"{number} {chapter}", *said, sep="\t")
