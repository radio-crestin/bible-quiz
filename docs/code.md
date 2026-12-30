# Where things are in the code

| | |
|---|---|
| `src/shared` | The quiz format, how a table becomes a quiz and back (`table.ts`), what keeps a quiz from being played, scores, and the messages of a live game |
| `src/worker` | The API (the site's own pages ask for `/api/…` at `/-/…`, which Cloudflare's limit for the whole domain does not count: a hall on one Wi-Fi has one address), sign-in (Better Auth), MCP, and the rooms: `game.ts` has the rules, `room.ts` the sockets and the clock, `online.ts` the lobbies, `mail.ts` the emails and their limits, `robots.ts` who plays with somebody alone there, `results.ts` the leaderboards, `source.ts` whether the code is public: the home page links to it only then (`SOURCE` in `src/settings.ts`) |
| `src/host` | What runs a site written for Cloudflare on our own servers, and knows nothing about quizzes: `db.ts` has D1's calls over PostgreSQL, `live.ts` its Durable Objects, `serve.ts` the server, `copy.ts` moves the data both ways |
| `src/server.ts`, `src/prepare.ts` | The site, and what comes before each new version of it |
| `src/client` | The pages (Preact), the sounds (made in the browser, no files) and the drawings |
| `content` | The first 12 ready quizzes. A change goes online with the next version (`src/worker/shelf.ts`), and starts the leaderboards of the changed ones again |
| `content/bible` | The English text of the Bible: the [Berean Standard Bible](https://berean.bible), in the public domain, made by `scripts/make/bible.py`. The Romanian one (Cornilescu, corrected) is not here: `src/worker/chapters.ts` asks for it at versete-biblice.ro, a chapter at a time (`BIBLE_RO` in `src/settings.ts`), and remembers it until the site starts again |
| `content/resurse-crestine` | The questions of [Resurse Creștine](https://biblia.resursecrestine.ro/intrebari-concurs-biblic), each once, one to a line. Under their licence, [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/): name them with a link, nothing commercial, the same licence for what is made from it. The English, the subjects and the verses marked `ours` are added here. `left-out.tsv`: those that are not used, each with the reason |
| `scripts/quizzes` | Makes the themed quizzes from those questions. They go online with the next version |
| `scripts` | The local site, and the tools: [what each one does](../scripts/README.md) |
| `migrations` | The database |
| `plugin` | The plugin for ChatGPT and Claude |
| `server.json` | How the site is listed in the open MCP registry |

A quiz as JSON is described in [the plugin's guide](../plugin/skills/bible-quiz/SKILL.md).

The first 12 ready quizzes were made from [Bible trivia by liaaron1](https://huggingface.co/datasets/liaaron1/bibile_trivia_alpaca) (Apache-2.0): chosen, corrected, given verses and translated.
