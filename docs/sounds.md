# The sounds of the game

Every sound of a game, but for the hymns ([hymns.md](hymns.md)): the waiting tune, the tension while people think, the right answer, the podium, the fireworks. The big screen plays them, and the page of somebody who plays alone, who has no big screen (`src/client/alone.ts`). In every other game the phones make no sound, and no button ever does.

**Composed for this game** on 2026-12-28 (`wrong` on 2026-12-29) by `scripts/make/sounds.py`, all in D, so that they go with the hymns. They are ours and nobody else's.

**Instruments:** the [MuseScore General](https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/) sound set, under the MIT licence (Frank Wen, Michael Cowgill, S. Christian Collins). It is not in this project: only music played with it is. The fireworks and the rising air before the last second are made from noise in the same script.

| File | When |
|---|---|
| `lobby` | While people join; goes round after 19.2 seconds |
| `join` | Someone comes in |
| `question`, `answers` | A question appears, then its answers |
| `think` | While they think: one heartbeat a second; goes round after 8 seconds |
| `last` | The last five seconds, up to the stroke at zero |
| `hold`, `right` | The breath before the answer, and the answer |
| `wrong` | Alone: the answer, when theirs was not right |
| `board`, `climb` | The table, and the places changing |
| `roll`, `third`, `second`, `roll-long`, `win` | The podium |
| `boom1` to `boom4` | One firework each |

Alone, `right` comes at once, with no breath before it; at the end comes `win`, or `board` for whoever has no points, then `lobby` until the next game.

`lobby`, `think` and `last` have the volume of the music, all the others that of the effects.

`lobby` and `think` have a quarter of a second more at both ends, so that the round can be cut inside the file.
