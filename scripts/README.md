# The scripts

Those that you run often are here, as `bun run dev` and `bun run test:full`. The others have a folder each, by what they are for.

| | |
|---|---|
| `dev.ts` | The whole site on this machine, with a PostgreSQL of its own. `COPIES=3 bun run dev` starts three copies of it at the same address, as online |
| `test-full.ts` | The types and every test, on a site that it starts and stops itself |
| `test-release.ts` | What a release is tested with, as `bun run test:release`: the types and the most important tests, in parts side by side, each on a site of its own |
| `beside.ts` | Pages of the app beside the same pages of the website, as pictures: `bun run beside /en/play`. [The app](../docs/app.md) says when |
| `local/` | What these need: `site.ts` starts the site for the tests. `mailbox.ts` shows the emails it would send. `pages.ts` builds the pages again as they change. `pretend-ai.ts` stands in for the AI that chooses questions, `pretend-bible.ts` for versete-biblice.ro in tests, `bucket.ts` for the place where pictures and videos are kept. `several.ts` leads people to the copies of the site in turns |
| `quizzes/` | Makes the ready quizzes from the questions in `content`. The site runs these too, before each new version (`src/prepare.ts`) |
| `make/` | Made files that are in the repository: the English Bible (`bible.py`), the hymns (`hymns.py`), the sounds of the game (`sounds.py`), its music (`tunes.py`), the maps that sides fight for (`maps.ts`, with what is on them in `lands.ts`), two pictures for the app (`app-pictures.ts`) and the README's pictures (`pictures.ts`), which plays a real game and takes them. After a change to how the game looks, take them again |
| `load/` | Many people at once: `hall.ts` plays a hall of 500 phones and 20 smaller games |
| `database/` | `auth-schema.ts` prints the tables that sign-in needs, for a new migration |
| `cloudflare/` | `move.ts` moves the data between Cloudflare, where the site was, and PostgreSQL |

Each one says at its top how to run it, always from the top folder of the repository.
