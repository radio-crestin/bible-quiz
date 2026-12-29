# The sounds of the big screen

Every sound of a game, but for the hymns ([HYMNS.md](HYMNS.md)): the waiting tune, the tension while people think, the right answer, the podium, the fireworks. Only the big screen plays them: no button and no phone makes a sound.

**Composed for this game** on 2026-12-28 by `scripts/sounds.py`, all in D, so that they go with the hymns. They are ours and nobody else's.

**Instruments:** the [MuseScore General](https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/) sound set, under the MIT licence (Frank Wen, Michael Cowgill, S. Christian Collins). It is not in this project: only music played with it is. The fireworks and the rising air before the last second are made from noise in the same script.

| File | When |
|---|---|
| `lobby` | While people join; goes round after 19.2 seconds |
| `join` | Someone comes in |
| `question`, `answers` | A question appears, then its answers |
| `think` | While they think: one heartbeat a second; goes round after 8 seconds |
| `last` | The last five seconds, up to the stroke at zero |
| `hold`, `right` | The breath before the answer, and the answer |
| `board`, `climb` | The table, and the places changing |
| `roll`, `third`, `second`, `roll-long`, `win` | The podium |
| `boom1` to `boom4` | One firework each |

`lobby`, `think` and `last` have the volume of the music, all the others that of the effects.

`lobby` and `think` have a quarter of a second more at both ends, so that the round can be cut inside the file.
