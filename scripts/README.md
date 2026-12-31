# The scripts

The two that you run every day are here, as `bun run dev` and `bun run test:full`. The others have a folder each, by what they are for.

| | |
|---|---|
| `dev.ts` | The whole site on this machine, with a PostgreSQL of its own. `COPIES=3 bun run dev` starts three copies of it at the same address, as online |
| `test-full.ts` | The types and every test, on a site that it starts and stops itself |
| `local/` | What `dev.ts` needs: `mailbox.ts` shows the emails it would send. `pages.ts` builds the pages again as they change. `pretend-ai.ts` stands in for the AI that chooses questions, `pretend-bible.ts` for versete-biblice.ro in tests, `bucket.ts` for the place where pictures and videos are kept. `several.ts` leads people to the copies of the site in turns |
| `quizzes/` | Makes the ready quizzes from the questions in `content`. The site runs these too, before each new version (`src/prepare.ts`) |
| `make/` | Made files that are in the repository: the English Bible (`bible.py`), the hymns (`hymns.py`) and the sounds of the game (`sounds.py`) |
| `load/` | Many people at once: `hall.ts` plays a hall of 500 phones and 20 smaller games |
| `database/` | `auth-schema.ts` prints the tables that sign-in needs, for a new migration |
| `cloudflare/` | `move.ts` moves the data between Cloudflare, where the site was, and PostgreSQL |

Each one says at its top how to run it, always from the top folder of the repository.
