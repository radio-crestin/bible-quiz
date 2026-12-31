# Where things are in the code

| | |
|---|---|
| `src/shared` | The quiz format, how a table becomes a quiz and back (`table.ts`), what keeps a quiz from being played, scores, and the messages of a live game |
| `src/worker` | The API (the site's own pages ask for `/api/…` at `/-/…`, which Cloudflare's limit for the whole domain does not count: a hall on one Wi-Fi has one address), sign-in (Better Auth), MCP, and the rooms: `game.ts` has the rules, `room.ts` the sockets and the clock, `online.ts` the lobbies, `mail.ts` the emails and their limits, `robots.ts` who plays with somebody alone there, `results.ts` the leaderboards, `admin.ts` what the site's owner sees and approves, `waiting.ts` their daily email, `playing.ts` who plays right now, `listed.ts` what a search and an assistant read (each public quiz, the lists, Markdown, the sitemap, `llms.txt`), `source.ts` whether the code is public: the home page links to it only then (`SOURCE` in `src/settings.ts`) |
| `src/files.ts`, `src/files` | The program that keeps the pictures and videos of the quizzes |
| `src/host` | What runs a site written for Cloudflare on our own servers, and knows nothing about quizzes: `db.ts` has the two ways into PostgreSQL, through Drizzle: `read`, and `write`, one after another and whole or not at all; `live.ts` its Durable Objects, `serve.ts` the server, `copy.ts` moves the data both ways |
| `src/server.ts`, `src/prepare.ts` | The site, and what comes before each new version of it |
| `src/client` | The pages (Preact), the sounds (made in the browser, no files) and the drawings |
| `content` | What the ready quizzes and the Bible in a game are made from |
| `content/bible` | The English text of the Bible: the [Berean Standard Bible](https://berean.bible), in the public domain, made by `scripts/make/bible.py`. The Romanian one (Cornilescu, corrected) is not here: `src/worker/chapters.ts` asks for it at versete-biblice.ro, a chapter at a time (`BIBLE_RO` in `src/settings.ts`), and remembers it until the site starts again |
| `content/resurse-crestine` | The questions of [Resurse Creștine](https://biblia.resursecrestine.ro/intrebari-concurs-biblic), each once, one to a line. Under their licence, [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/): name them with a link, nothing commercial, the same licence for what is made from it. The English, the subjects and the verses marked `ours` are added here. `left-out.tsv`: those that are not used, each with the reason. The doubtful ones are [listed](#questions-in-doubt). `doubts.json`: 80 of them, each with what is wrong and a proposal, for the site's owner to decide about in the admin (`scripts/quizzes/doubts.ts`). Until then a question stays as it is; what was decided is in the database and is put over every new version (`src/worker/decided.ts`). A change goes online with the next version (`src/worker/shelf.ts`); a quiz whose questions or right answers change starts its leaderboard again, one whose words are corrected keeps it |
| `EBIBLIA_QUIZZES` | A setting, kept with the site's keys, and no folder: 95 questions of [ebiblia.pro](https://ebiblia.pro/#quiz) that Resurse Creștine doesn't have. Its makers let our site use them, but not everybody, so they are not in this repository. Without it a new site has only the quizzes of Resurse Creștine. `scripts/quizzes/pack.ts` makes it from two files, and the files from it |
| `scripts/quizzes` | Makes the themed quizzes from those questions. They go online with the next version |
| `scripts` | The local site, and the tools: [what each one does](../scripts/README.md) |
| `migrations`, `src/db/schema.ts` | The database: what makes its tables, and what Drizzle knows of them. For a change, write a new file in `migrations` that only adds, as the version before goes on meanwhile and may come back, and say it in `schema.ts`: the tests compare the two. A file that has run online keeps its name and its text |
| `plugin` | The plugin for ChatGPT and Claude |
| `server.json` | How the site is listed in the open MCP registry |

A quiz as JSON is described in [the plugin's guide](../plugin/skills/bible-quiz/SKILL.md).

Who is given what by the server, and may change what, is in [who-sees-what.md](who-sees-what.md): a new address, tool or game message goes there too, or the tests fail.

## What a search and an assistant read
A public quiz has a page at `/quiz/<id>`, and stands in the lists at `/quizzes` and `/quizzes/<theme>`; in English all of them are under `/en/`. The server writes their words, title, description, picture and facts for a search (`src/worker/listed.ts`, `head.ts`), and the browser draws the same ones (`src/client/pages/quiz.tsx`): what both say is in `src/shared/listed.ts`. With `.md` after its address each page is Markdown. `/sitemap.xml`, `/robots.txt` and `/llms.txt` are made for the domain that is asked.

- All of it is read from the database, or checked against it, each time it is asked for, so a quiz that is not public any more is gone at the next request.
- No page says which answer is right, nor the verse or the explanation. Of a question of ebiblia.pro it only says that there is one.
- The ready quizzes are on every domain. A search is told of one address for each, at the main site.
- A new page is kept out of a search unless the server gives it a title and a description of its own: `x-robots-tag` in `src/worker/index.ts`.

## Questions in doubt
These questions are on the site as they are; the list says what is in doubt by the Bible text. It is for people to read; what the site's owner decides about in the admin is in `content/resurse-crestine/doubts.json`, and a test compares the two.

- [resurse-crestine.tsv](doubtful-questions/resurse-crestine.tsv): the questions whose marked answer, or what they say, is in doubt. 78 of them are also a report, each as it is now and as it would be right, with the verse: [PDF](doubtful-questions/intrebari-gresite.pdf), [JSON](doubtful-questions/intrebari-gresite.json).
