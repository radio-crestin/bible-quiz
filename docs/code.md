# Where things are in the code

| | |
|---|---|
| `src/shared` | The quiz format, how a table becomes a quiz and back (`table.ts`), what keeps a quiz from being played, scores, what players type as an answer (`typed.ts`), and the messages of a live game |
| `src/worker` | The API (the site's own pages ask for `/api/…` at `/-/…`, which Cloudflare's limit for the whole domain does not count: a hall on one Wi-Fi has one address), sign-in (Better Auth), MCP, and the rooms: `game.ts` has the rules, `room.ts` the sockets and the clock, `battle.ts` and `land.ts` the battle for a map, `supply.ts` the questions that it asks for as long as it lasts, `random.ts` and `order.ts` which questions are drawn and in which order, `memory.ts` what an account got right and wrong, `online.ts` the lobbies, `mail.ts` the emails and their limits, `robots.ts` who plays with somebody who is still alone when it starts, `results.ts` the leaderboards, `admin.ts` what the site's owner sees and approves, `notes.ts` what they note for themselves about a question, `opinions.ts` what players said of the game at its end, `waiting.ts` their daily email, `playing.ts` who plays right now, `listed.ts` what a search and an assistant read (each public quiz, the lists, Markdown, the sitemap, `llms.txt`), `source.ts` whether the code is public: the home page links to it only then (`SOURCE` in `src/settings.ts`) |
| `src/files.ts`, `src/files` | The program that keeps the pictures and videos of the quizzes |
| `src/host` | What runs a site written for Cloudflare on our own servers, and knows nothing about quizzes: `db.ts` has the two ways into PostgreSQL, through Drizzle: `read`, and `write`, one after another and whole or not at all; `live.ts` its Durable Objects, `shares.ts` and `locks.ts` which copy of the site has which of them, `link.ts` what passes between the copies through Redis, `serve.ts` the server, `copy.ts` moves the data both ways |
| `src/server.ts`, `src/prepare.ts` | The site, and what comes before each new version of it |
| `src/client` | The pages (Preact), the sounds (made in the browser, no files) and the drawings. `start.tsx` is the way into a game, one question on each screen, `battle.tsx` the map, `lands` the map of each country, made by `scripts/make/maps.ts` from [Natural Earth](https://www.naturalearthdata.com), and `src/shared/near.ts` which of its regions touch. `scripts/make/stands.ts` finds where in each region the towers of a base stand, wholly inside it; run it again after a change to the towers' drawing |
| `content` | What the ready quizzes and the Bible in a game are made from |
| `content/numbers.tsv` | The questions with a number that a battle asks: the ready ones by their ids, and the site's own |
| `content/bible` | The English text of the Bible: the [Berean Standard Bible](https://berean.bible), in the public domain, made by `scripts/make/bible.py`. The Romanian one (Cornilescu, corrected) is not here, as nobody says that it may be given to everyone: the site that runs asks for it once at versete-biblice.ro (`BIBLE_RO` in `src/settings.ts`), about a hundred times in a minute, and then has it in its database, beside the English one (`src/worker/verses.ts`) |
| `content/resurse-crestine` | The questions of [Resurse Creștine](https://biblia.resursecrestine.ro/intrebari-concurs-biblic), each once, one to a line. Under their licence, [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/): name them with a link, nothing commercial, the same licence for what is made from it. The English, the subjects and the verses marked `ours` are added here. `left-out.tsv`: those that are not used, each with the reason. The doubtful ones are [listed](#questions-in-doubt). `doubts.json`: 80 of them, each with what is wrong and a proposal, for the site's owner to decide about in the admin (`scripts/quizzes/doubts.ts`). Until then a question stays as it is; what was decided is in the database and is put over every new version (`src/worker/decided.ts`). A change goes online with the next version (`src/worker/shelf.ts`); a quiz whose questions or right answers change starts its leaderboard again, one whose words are corrected keeps it |
| `EBIBLIA_QUIZZES` | A setting, kept with the site's keys, and no folder: 95 questions of [ebiblia.pro](https://ebiblia.pro/#quiz) that Resurse Creștine doesn't have. Its makers let our site use them, but not everybody, so they are not in this repository. Without it a new site has only the quizzes of Resurse Creștine. `scripts/quizzes/pack.ts` makes it from two files, and the files from it |
| `scripts/quizzes` | Makes the themed quizzes from those questions. They go online with the next version |
| `scripts` | The local site, and the tools: [what each one does](../scripts/README.md) |
| `migrations`, `src/db/schema.ts` | The database: what makes its tables, and what Drizzle knows of them. For a change, write a new file in `migrations` that only adds, as the version before goes on meanwhile and may come back, and say it in `schema.ts`: the tests compare the two. A file that has run online keeps its name and its text |
| `plugin` | The plugin for ChatGPT and Claude |
| `app` | The [app for iPhone and Android](app.md): the screens of `src/client`, drawn with the phone's own views. What a screen does otherwise there is in a file `x.native.ts` beside it |
| `server.json` | How the site is listed in the open MCP registry |

## How a described quiz finds its questions

"The end of the year" is in none of our questions. So, in `src/worker/choose.ts`:

1. A subject of ours, as "Moses", or the name of a public quiz brings its questions at once, and no model is asked.
2. Else a model says where to look: places in the Bible, our subjects, words in both languages. In the same answer it names the quiz in both languages; where that can't be used, the name comes from our subjects.
3. The database gives the 50 questions that come closest (`src/worker/seek.ts`): by their verses, their subject, the words in the question, in its verses and in the public quizzes that ask it. `question_verse` says which verses a question is about; the database fills it itself.
4. The model says which of the 50 fit. It is asked twice at the same moment, the second time with the list turned round: what both answers have comes first. That takes no longer than once, and fits about as well as letting it think, which took 5 seconds more. Where all that is in a place fits, as for "Exodus 1-5", it isn't asked again.

Of the model's own words people see only the quiz's name, and they can change it. An assistant that searches for itself (`closest` in `search_questions`) gets step 3 alone.

After a change to the prompts, try narrow wishes several times with the real model, such as "Tihic", "măslini", "5 about Ruth, 5 about Esther, 5 about Deborah"; one good run proves nothing.

Measured on 2026-12-31 on a fast PC, 17 wishes three times each: from 8.3 to 2.7 seconds in the middle, the slowest from 16.9 to 4.3, and from 0.15 to 0.09 US cents a search; the old way found nothing in 15 of 48 searches, this one always something. Of the questions it chose, 71 to 73 in 100 were marked as fitting well by the same model with time to think, and of the old way's, which were fewer, 78; 5 and 1 as not belonging there.

 Each step is told to the page as it begins (`src/worker/events.ts`).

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
