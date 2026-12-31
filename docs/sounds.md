# The sounds of the game

Every sound of a game, but for the hymns ([hymns.md](hymns.md)): the waiting tune, the tension while people think, the right answer, the podium, the fireworks. The big screen plays them, and the page of each player who is not in one room with the others: alone, online, and among friends in different places (`src/client/alone.ts`). In one room only the page of whoever opened the game does, or the big screen in its place, or both if they want. They can silence the players, or let them hear it, at any time. No button ever makes a sound.

**Composed for this game** on 2026-12-28 (`wrong` on 2026-12-29) by `scripts/make/sounds.py`, all in D, so that they go with the hymns. They are ours and nobody else's.

**Instruments:** the [MuseScore General](https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/) sound set, under the MIT licence (Frank Wen, Michael Cowgill, S. Christian Collins). It is not in this project: only music played with it is. The fireworks and the rising air before the last second are made from noise in the same script.

| File | When |
|---|---|
| `lobby` | While people wait in the lobby, on the big screen or on each one's own page; goes round after 19.2 seconds |
| `join` | Someone comes in; in a battle for the map, a region is won |
| `question`, `answers` | A question appears, then its answers |
| `think` | While they think: one heartbeat a second; goes round after 8 seconds |
| `last` | The last five seconds, up to the stroke at zero |
| `hold`, `right` | The breath before the answer, and the answer |
| `wrong` | Alone: the answer, when theirs was not right |
| `board`, `climb` | The table, or the map of a battle, and the places changing |
| `roll`, `third`, `second`, `roll-long`, `win` | The podium |
| `boom1` to `boom4` | One firework each |

On a player's own page, `right` comes at once, with no breath before it; at the end comes `win`, or `board` for whoever has no points, then `lobby` until the next game.

**A game played alone has calmer ones** (2026-12-31): `alone-` before the name, for `lobby`, `question`, `answers`, `think`, `last`, `right`, `wrong`, `board` and `win`. They are for a harp, a celesta, slow strings and at the end a far choir, with no drums and no brass, and are softer too. Each comes at the same moment as the other: `alone-lobby` goes round after 19.2 seconds, `alone-think` after 8, and the soft chord of `alone-last` falls at five seconds, when the time is up. Everybody who plays with others, wherever they are, hears the usual ones, and so does the big screen.

`lobby`, `think` and `last` have the volume of the music, all the others that of the effects.

The big screen starts at 40 for the music and 55 for the effects, and so does a player's page on a computer; on a phone or a tablet it is 20 and 25 (`src/client/music.ts`). Whoever moves a volume keeps theirs.

`lobby` and `think`, and their calmer ones, have a quarter of a second more at both ends, so that the round can be cut inside the file.
