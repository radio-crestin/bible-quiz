# The sounds of the game

Every sound of a game, but for the hymns ([hymns.md](hymns.md)): the music while people wait, think and read, the right answer, the podium, the fireworks. The big screen plays them, and the page of each player who is not in one room with the others: alone, online, and among friends in different places (`src/client/alone.ts`). In one room only the page of whoever opened the game does, or the big screen in its place, or both if they want. They can silence the players, or let them hear it, at any time. No button ever makes a sound.

**Composed for this game:** the sounds on 2026-12-28 (`wrong` on 2026-12-29, a battle's on 2027-01-02) by `scripts/make/sounds.py`, the music on 2027-01-01 by `scripts/make/tunes.py`, note by note, all in D or close to it, so that they go with the hymns. They are ours and nobody else's.

**Instruments:** the [MuseScore General](https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/) sound set, under the MIT licence (Frank Wen, Michael Cowgill, S. Christian Collins). It is not in this project: only music played with it is. The fireworks and the rising air before the last second are made from noise in the same script.

| File | When |
|---|---|
| `join` | Someone comes in; in a battle for the map, a region is marked |
| `question`, `answers` | A question appears, then its answers |
| `last` | The last five seconds, over whichever tune is on, up to the stroke at zero |
| `hold`, `right` | The breath before the answer, and the answer |
| `wrong` | Alone: the answer, when theirs was not right |
| `board`, `climb` | The table, or the map of a battle, and the places changing; on their own page, it is a player's turn on the map |
| `roll`, `third`, `second`, `roll-long`, `win` | The podium |
| `boom1` to `boom4` | One firework each |
| `land`, `land-lost` | In a battle for the map: a region is won, as its colour runs over it; or a player loses one of theirs |
| `charge` | Somebody attacks; the war begins, and its last round |
| `tower`, `base` | A tower trembles and comes down; the last one, and then the wave over all the land of its base |
| `built`, `holds` | The towers of a base stand, or one stands again; a defence has held |

**A battle is soft** (the site's owner, 2027-01-02): something happens every few seconds, so none of its sounds is louder than `board`, and the sounds of every game, as `right` and `win`, are played at 0.6 of their volume while it lasts (`HUSH` in `src/client/cues.ts`). A player hears what happens between the others more quietly still. Its sounds go with what is seen: a tower breaks after 0.42 seconds, and its stones are high enough for a phone's small speaker, which plays nothing of a deep rumble. What the phone lets them feel then is in `src/client/feel.ts`.

On a player's own page, `right` comes at once, with no breath before it; at the end comes `win`, or `board` for whoever has no points, then the waiting music until the next game.

**A game played alone has calmer ones** (2026-12-31): `alone-` before the name, for `question`, `answers`, `last`, `right`, `wrong`, `board` and `win`, and for all of a battle's. They are for a harp, a celesta, slow strings and at the end a far choir, with no drums and no brass, and are softer too. Each comes at the same moment as the other. Everybody who plays with others, wherever they are, hears the usual ones, and so does the big screen.

## The music

Eighteen tunes in `src/client/tunes`, listed with their lengths in `src/client/tunes.ts`:

| Tunes | When |
|---|---|
| `lobby-1` to `3`, a minute each | While people wait in the lobby, and after the winner is told |
| `rest-1` to `4`, a little less | The quiet music under the next question, the answer and the table; alone, also at the end |
| `think-1` to `6`, 32 seconds | While they think |
| `alone-think-1` to `5`, 32 seconds | The same for who plays alone: no drums, nothing that ticks |

- **No tune comes again before the others of its kind were heard.** The browser remembers which were (`bq:heard`), so the next game goes on with the others. Where a wait is longer than a tune, another one follows it without a gap.
- **A thinking tune ends with the time.** It is made of parts of eight seconds, each beginning on D. It starts at whichever place makes the end of a part fall where the time is up, so two questions with the same tune rarely sound alike. A new one must keep this: two beats a second (alone: one), 32 seconds, each part back on D.
- **One moment fades into the next** over about two seconds (`cues.music` and `cues.think` in `src/client/cues.ts`). The quiet music goes on unheard while people think, and is there again under the answer. Where the host chose a hymn or a song of their own, that one does the same.

What we learned from Kahoot, by reading about it (nothing of its music is used): its waiting tune lasts over two minutes, where ours went round after 19 seconds; its thinking music is made for the time of the question and ends with it; its tunes come in many styles, yet share a family sound; and what teachers complain about most is the ticking, and that there is no calmer choice.

## How loud

The music has one volume, whatever strikes once has that of the effects; `last` goes with the music.

The big screen starts at 25 for the music and 45 for the effects, and so does a player's page on a computer; on a phone or a tablet it is 15 and 20 (`src/client/music.ts`). Whoever moves a volume keeps theirs.
