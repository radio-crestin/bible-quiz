# The hymns on the big screen

Seven hymns, without words. The tune and the harmony of each are in the public domain, in the United States and in the European Union: whoever wrote them died more than 70 years ago, or the unsigned harmony was printed more than 100 years ago. No licence asks for a credit; this page is the record.

**Scores:** [Open Hymnal](https://openhymnal.org/), edition 2026.11, the MIDI and ABC files. Each score there says "copyright: public domain" for its tune and harmony. What Open Hymnal itself added is in the public domain too: [Copying](https://openhymnal.org/copying.html). Read on 2026-12-28.

| File | Hymn | Tune | Harmony | Number in Open Hymnal |
|---|---|---|---|---|
| `amazing-grace.mp3` | Amazing Grace | New Britain, 1831 | Edwin O. Excell (1851–1921), 1900 | 219 |
| `holy-holy-holy.mp3` | Holy, Holy, Holy | Nicaea, John B. Dykes (1823–1876), 1861 | Hymns Ancient and Modern, 1869 | 148 |
| `what-a-friend.mp3` | What a Friend We Have in Jesus | Charles C. Converse (1832–1918), 1868 | Book of Hymns and Tunes, 1874 | 285 |
| `nearer-my-god.mp3` | Nearer, My God, to Thee | Bethany, Lowell Mason (1792–1872), 1856 | Lowell Mason, 1859 | 228 |
| `abide-with-me.mp3` | Abide with Me | Eventide, William H. Monk (1823–1889), 1861 | William H. Monk, 1861 | 218 |
| `joyful-joyful.mp3` | Joyful, Joyful, We Adore Thee | Ode to Joy, Ludwig van Beethoven (1770–1827), adapted by Edward Hodges, 1824 | The Methodist Hymnal, 1905 | 296 |
| `silent-night.mp3` | Silent Night | Franz X. Gruber (1787–1863), 1818 | Concordia Kinderchöre, 1908 | 78 |

**Recordings:** made for this game on 2026-12-28 by `scripts/make/hymns.py`: one stanza, played twice, softly, on a piano with strings behind it, all in D so that they go with the game's own sounds. They are ours and nobody else's, and as free to use as the scores.

**Instruments:** the [MuseScore General](https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/) sound set, under the MIT licence (Frank Wen, Michael Cowgill, S. Christian Collins). It is not in this project: only music played with it is.

To add one: put its score in `scripts/make/hymns.py`, run it as it says there, add the file's name and both titles to `HYMNS` in `src/client/music.ts`, and its row here.
