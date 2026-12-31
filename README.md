# Bible Quiz

A live quiz game like Kahoot, about the Bible, in Romanian and English. A phone for each player, and a big screen for the room if there is one.

- **Play with friends, in one room or anywhere:** pick a quiz, choose **With friends**, and send the link; or let people scan the QR code, or type the site's address and the 6 digits. Whoever opens it says whether everyone is in one room: if not, each player's page makes the sound; if so, only theirs does, and the game can go on a TV, which then sounds in its place. They can also mute the players, or let them hear the game, whatever the room. That can change at any time, also while playing, under the host's controls (the gear). Whoever opened the game plays too, or just hosts it (**I'll just host**), and can change that until the start. Nobody sees the right answer before the question closes, not even the host. How long a question is open follows the number of its words, from 12 to 60 seconds, unless whoever made the quiz chose a time for it. The phones show everything: the questions, the leaderboard and the podium. The game moves on by itself; a host can pause it, or switch this off and lead each step. The leaderboard is shown about every 10 questions, once in the middle of a shorter game; whoever makes a quiz, or starts it, can choose after how many. A question may have an explanation, which everyone reads with the right answer: the game then waits longer, by its number of words, and whoever opened it can pause it to read. A phone that can trembles shortly at each new question and answer.
- **The big screen** is an extra, for a projector or a TV: open it from the game's page, or on any other computer at its public address, `https://<your site>/screen/<code>`. It only shows the game; opened from the link it can't lead it. It has the sounds of the game ([SOUNDS.md](SOUNDS.md)), which grow tense in the last seconds, and plays music softly between questions: the game's own, a hymn, or a song of the host's own, which stays in their browser ([HYMNS.md](HYMNS.md)). Whoever opened the game sets how loud each is; in one room the players' phones make no sound unless whoever opened the game wants it; the page of somebody who plays alone, or from somewhere else, does, and has the sounds of the game, and a button for how loud they are.
- **Play in teams:** with friends, chosen before the start. Either whoever runs the game puts the players in 2, 3 or 4 teams: everyone gets one at random, and the host can mix them again or move anyone. Or the players make their own teams, as many as they like, with a limit on the players in each: they create one and invite others by a link or a QR code, or ask to be let into another. A team has its players' points together.
- **Play online:** wait in a lobby with whoever is there. The game starts and goes on by itself, and each public quiz has a leaderboard. Whoever waits alone for 50 seconds gets two to four robots to play with: everyone sees that they are robots, and they are never on the leaderboard.
- **Play alone:** pick a quiz and the first question comes at once. There is no name, no waiting and no leaderboard. After each answer it goes on by itself, or at once when you press Continue.
- **Find a quiz:** the home page mixes them anew at each visit, and can list the most played first, or the hardest: those with the fewest right answers, once they were played to the end 5 times. It counts games, never who played.
- **Call others in:** while a game waits to start, each player can send its link on WhatsApp, or copy it.
- **Two languages, two addresses:** the English pages are under `/en/`, the Romanian ones have no word for it (`src/shared/address.ts`). A link that somebody sends opens in the language it was sent in. An address without a language, like that of a QR code, opens in the reader's own. In the pages every link is written without a language, and `src/client/route.ts` adds it.
- **Random questions:** anyone chooses how many, about the whole Bible, a theme or one subject, and plays them alone, with friends or online. Four general quizzes stand among the ready ones too. Each game draws other questions from all the ready quizzes, mixed over the parts of the Bible; everyone in a game gets the same ones, and there is no leaderboard, as no two games can be compared.
- **Names:** everyone types the name they play with, or presses a button for a funny one, like Sleepy Camel. The browser remembers it for the next game.
- **Read the verse:** once the answer is shown, its Bible verse opens in its chapter, with the verse marked: the one under the answers, and an explanation that is a verse or names one. Alone the game waits meanwhile; with others the window says how long there is, and closes when the next question or slide comes.
- **Make quizzes:** under **My quizzes**, on a computer or a phone; from an Excel, CSV or JSON file (the import window has a sample of each); or by asking ChatGPT or Claude: `/assistants` on the site says how to connect them.
- **Pictures and videos:** a question can have a picture or a video, up to 100 MB each, and a video can have a page of its own between two questions. A video comes before its question, and the time to answer begins once it ends. In one room only the big screen plays it, and the music waits; elsewhere each phone does. One that does not load never stops the game.
- **Describe a quiz:** whoever has an account writes what they want ("20 easy questions about Moses, for children"), and an AI chooses fitting questions from those on the site. It never writes one, and can only name questions that are here. They take out what they don't want, add others by searching, then play the quiz or keep it.
- **Fix a wrong question:** a player reports it from the phone and writes the answer they think is right. Its maker (for the ready quizzes, the site's owner) finds it under **My quizzes**, and corrects it in every quiz that has it, or dismisses it.
- **Runs in one process** (Bun) with a PostgreSQL database: the pages, the accounts and every live game. A game goes on after the site restarts.

## On your machine
```sh
bun install
bun run dev      # http://127.0.0.1:8787 (another port: PORT=9000 bun run dev), with a PostgreSQL of its own; its data is in .local
bun run check    # types
bun run test:full # the types and every test, on a site and a PostgreSQL it starts itself
bun run test:full tests/live.test.ts # some of the tests, in the same way; plain `bun test` is only for those that need no site
bun scripts/hall.ts http://127.0.0.1:8787 # a hall of 500 phones and 20 smaller games at once
bun run load # 1,000 people at once, on a copy of the site in Docker with its limits online: LOAD.md
```

## Put it online
```sh
docker build --platform linux/amd64 -t quiz .
docker run --env-file settings quiz src/prepare.ts   # before each new version: the tables and the ready quizzes. Go on only if it ends well
docker run --env-file settings -p 8080:8080 quiz
```
It needs a PostgreSQL 17 or newer (UTF-8) and these settings; `src/server.ts` and `src/settings.ts` have the rest:
- `DATABASE_URL`, and `BETTER_AUTH_SECRET`: a long random text that signs the sign-in cookies. Another one signs everyone out.
- `PORT`, and `HOSTS`: the main site's addresses, with commas. It answers for no other but those in `SITES`, as the links in its emails are made from them.
- `SITES`: other domains, if there are any: see [More than one domain](#more-than-one-domain).
- `BEHIND_PROXY=1` behind a proxy that sets `X-Forwarded-Proto` and `CF-Connecting-IP`, and only if nothing else can reach the site.
- `OWNER_EMAIL`: whose the site is, see below.
- `METRICS_PORT`: numbers for Prometheus, on a port of their own. Never open it to the internet.
- `MEDIA_URL` and `MEDIA_SECRET` turn on pictures and videos: see below.
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` turn on Google sign-in.

`src/prepare.ts` runs while the version before still answers. The tables of all domains change together or not at all, so if it fails, that version goes on with its data as it was. A change that has to wait for a busy table lets the visitors through and tries again. The new version looks for itself, too: until every migration has run it answers nobody.

Run only one at a time for a database: the games live in its memory. A second one waits until the first has stopped. When it stops, every browser connects to the next one by itself, and the games get back the time in between.

### More than one domain
`SITES='{"quiz.example.org": {"MAIL_FROM": "quiz@example.org"}, "quiz.example.net": {}}'` makes each of these a site of its own. It has its own accounts, quizzes, games, results and history, in a part of the same database named after it (a PostgreSQL schema), so nothing that is asked at one domain can reach another's. `src/prepare.ts` makes that part and puts the ready quizzes in it; the database's user must be allowed to make schemas. One more domain is one more name there, with no new code. Everything from before stays with the main site.

- A domain may have its own `MAIL_FROM`, `CONTACT` (where answers go) and `CONTROLLER` (who the privacy page names). Without its own `MAIL_FROM` its emails come from the main one's, with its own name and links in them. The 100 emails a day are for all domains together, and the last 20 for the main one; so are the quizzes that may be asked of the AI in a day.
- Google sign-in needs `https://<domain>/api/auth/callback/google` among the client's redirect addresses.
- The proxy in front must set `CF-Connecting-IP` for each domain by itself. Whoever holds a domain's DNS could stand in the way there: so nothing that signs somebody in at one domain is good at another.
- Its owner may keep every usual setting of their Cloudflare. The pages of these domains ask it not to change them (`no-transform`): it would hide email addresses, hold scripts back and add its own count of visitors.
- To take a domain off, take its name out. Its part of the database stays until you drop it.

It has to reach `eu.i.posthog.com` on port 443, or no steps are counted; all else works without it.

To move the site, set its old address in `MOVED_FROM` and the new one in `MOVED_TO`: old links lead to the new address, and assistants that were connected at the old one go on there.

**The site was on Cloudflare** (a Worker, Durable Objects, D1) until it moved to its own servers. `scripts/move.ts` takes its data from there, compares every row, and can bring it back.

**Pictures and videos** are kept by a second program from the same image, `src/files.ts`, so that no file can ever stop a game. It needs a private S3 bucket (`S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`), 3 GB of room at `MEDIA_FOLDER` for the files on their way, about 1 GB of memory, and `MEDIA_SECRET`, any 32 letters or more. The site gets the same `MEDIA_SECRET`, and this program's address in `MEDIA_URL`. Only the site asks it: never open it to the internet.
- A file comes in pieces of at most 2 MB. It is taken for what its first bytes say, never for its name. ffmpeg makes two sizes of it, with nothing of what was written in it about who made it, where and when. It runs with no network and no more than so much memory, time and disk (`src/files/cage.ts`).
- Browsers load the finished files from the bucket itself, each by a link that ends after a few hours.
- One person may keep 1 GB, and all of them together 200 GB (`src/worker/media.ts`). A file that no quiz has had for a day is deleted.
- On your machine `bun run dev` starts all of it, with a stand-in for the bucket (`scripts/bucket.ts`). It needs ffmpeg.

**Forgotten passwords:** `TELNYX_API_KEY` turns on the emails that let people choose a new one, sent through [Telnyx](https://developers.telnyx.com/docs/messaging/email/quickstart), or through what `TELNYX_URL` names and takes the same requests. The key is the one for that address. They come from `MAIL_FROM`, on a domain that Telnyx has checked. Without the key `src/prepare.ts` stops before it changes anything: to go online without these emails, empty `MAIL_FROM`. Sign-in then shows no way to ask. The site sends at most 100 emails a day, 3 to one address, and one internet address may ask 10 times (`A_DAY` in `src/worker/mail.ts`). On your machine `bun run dev` sends none: it shows them at the next port, http://127.0.0.1:8788. With `TELNYX_API_KEY=…` in `.local/secrets` it sends them.

**Quizzes described in words:** `OPENROUTER_API_KEY` turns them on, through [OpenRouter](https://openrouter.ai) and the model in `AI_MODEL`: Claude Haiku 5.5. One quiz costs about a fifth of a US cent. A day has at most 500 for everyone, 20 for a person and 100 for a network; whoever has no account shares 20 with the others on their network, and all of them together have half of the day's (`WISHES` in `src/worker/choose.ts`), so less than 2 dollars, even if all were big ones; set a limit for the key at OpenRouter too, or, when OpenRouter passes it on to a key of your own at Anthropic, there: that use costs nothing at OpenRouter, so its limit does not see it. Without the key the page only has the search by hand. On your machine `bun run dev` asks nobody: a few lines of its own choose the questions (`scripts/pretend-ai.ts`), unless `.local/secrets` has the key.

**Whose the site is:** set `OWNER_EMAIL` to your address where the site runs (never in this repository, which is public), and sign in with it. The account counts as the owner's only once the mailbox is proven to be yours: sign in with Google, or choose a new password once through **Forgot your password?** and the link in the email; that also signs out whoever may have made an account with your address before. Without `OWNER_EMAIL`, `bun src/owner.ts you@example.com` names the owner, where the site runs.

The owner has **Admin** beside the other pages, at `/admin`: who plays right now and how that went by day and by week, every quiz, the accounts, and the history of games for a year. Under Questions are those with problems: the doubtful ones of the ready quizzes one at a time, each with what is wrong, its verse and a proposal, and those that players reported. One tap takes the proposal, keeps the question or takes it out of the ready quizzes, or the owner writes their own; any of it can be undone, and every new version keeps it. To everyone else there is nothing at that address, nor at `/api/admin/`. It never has passwords, sign-in codes, codes of games or players' names.

**With more than one domain**, whoever `OWNER_EMAIL` names has all of them, from the main one: the pages of **Admin** show the domain they choose there, and under **Domains** they name by email who looks after each. The site writes to them, and the link in that email lets them choose a password and in; or they sign in with Google there. They see and change that domain alone. At another domain, `OWNER_EMAIL` is an owner of that one like the others.

**The public list** is the owner's: whoever makes a quiz is asked whether to share it, and it waits until the owner has read it and approved it. A public quiz that its maker changes leaves the list and waits again. When new ones wait, each owner of that domain gets one email a day at most, after 8 in the morning in Romania, among the site's 100.

## ChatGPT, Claude and other assistants
The site is an MCP server at `https://<your site>/mcp`. Whoever connects an assistant signs in and allows it; it then works on that person's quizzes only, and learns nothing else about them. In Chrome, the page itself offers the same tools through web MCP, which Chrome is still trying out (`chrome://flags/#enable-webmcp-testing`).

`plugin/` is the plugin for both: ChatGPT reads `plugin.json` and `mcp.json`, Claude reads `.claude-plugin/plugin.json` and `.mcp.json`, and the guide in `skills/` is the same. Each build packs ChatGPT's file at `/chatgpt-plugin.zip`. With this repository, Claude Code installs it by `/plugin install bible-quiz --marketplace radio-crestin/bible-quiz`.

### In the directories
[DIRECTORIES.md](DIRECTORIES.md) has each step and each answer for ChatGPT's and Claude's. For a new version, put a new number in `plugin/plugin.json`, `plugin/.claude-plugin/plugin.json` and `server.json`, and deploy first.

The open MCP registry, which other directories copy from, takes `server.json`: `mcp-publisher login http --domain concurs.versete-biblice.ro --private-key <the key>`, then `mcp-publisher publish`. The open half of the key is `MCP_REGISTRY_PROOF` in `src/settings.ts`; if the key is lost, make a new pair and deploy.

## What PostHog is told
Which steps people take: a page visited, a quiz opened, made, saved and shared, a game joined, started and finished. `src/shared/steps.ts` is the whole list, and nothing outside it is let through: no name, email, game code, quiz, or anything typed. A page tells the site, and the site tells [PostHog](https://eu.posthog.com), so no visitor's internet address goes there, no script of theirs runs, and a page never waits for it. The steps of one visit share a random number that lives only while the page is open: whoever comes back is a new visit. Who has Do Not Track or Global Privacy Control on is not counted.

Each player and the host count as one: ten who play a game are ten "game joined". "quiz saved" counts once for each time the quiz is opened to be changed.

Only what is told at `MOVED_TO`, or at a domain in `SITES`, is passed on. `bun run dev` and the tests never send anything there: http://127.0.0.1:8788/steps shows what they would. `POSTHOG_URL` and `POSTHOG_TOKEN` name another project; an empty one turns it off.

## What online games keep
Before their first online game, each player is asked whether to be on the leaderboard. The answer is kept with their account, or in the browser without one, and is changed on the account page. Who says no is shown to nobody, and nothing about them is kept. Who says yes has one row for each quiz, their best game: the name they played with, the points, the right answers and the date. It goes after 30 days, or as soon as they remove it. No account, email or address is kept with it: a random secret in a cookie of their browser is all that says it is theirs, and the site keeps only hashes made from it, another one for each quiz.

A board is by points, which are more the faster a right answer is. Boards are never added up, and one starts again when anything in its quiz's questions, answers or points changes.

## Where things are
| | |
|---|---|
| `src/shared` | The quiz format, how a table becomes a quiz and back (`table.ts`), what keeps a quiz from being played, scores, and the messages of a live game |
| `src/worker` | The API (the site's own pages ask for `/api/…` at `/-/…`, which Cloudflare's limit for the whole domain does not count: a hall on one Wi-Fi has one address), sign-in (Better Auth), MCP, and the rooms: `game.ts` has the rules, `room.ts` the sockets and the clock, `online.ts` the lobbies, `mail.ts` the emails and their limits, `robots.ts` who plays with somebody alone there, `results.ts` the leaderboards, `admin.ts` what the site's owner sees and approves, `waiting.ts` their daily email, `playing.ts` who plays right now, `source.ts` whether the code is public: the home page links to it only then (`SOURCE` in `src/settings.ts`) |
| `src/files.ts`, `src/files` | The program that keeps the pictures and videos of the quizzes |
| `src/host` | What runs a site written for Cloudflare on our own servers, and knows nothing about quizzes: `db.ts` has D1's calls over PostgreSQL, `live.ts` its Durable Objects, `serve.ts` the server, `copy.ts` moves the data both ways |
| `src/server.ts`, `src/prepare.ts` | The site, and what comes before each new version of it |
| `src/client` | The pages (Preact), the sounds (made in the browser, no files) and the drawings |
| `content/bible` | The English text of the Bible: the [Berean Standard Bible](https://berean.bible), in the public domain, made by `scripts/bible.py`. The Romanian one (Cornilescu, corrected) is not here: `src/worker/chapters.ts` asks for it at versete-biblice.ro, a chapter at a time (`BIBLE_RO` in `src/settings.ts`), and remembers it until the site starts again |
| `content/resurse-crestine` | The questions of [Resurse Creștine](https://biblia.resursecrestine.ro/intrebari-concurs-biblic), each once, one to a line. Under their licence, [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/): name them with a link, nothing commercial, the same licence for what is made from it. The English, the subjects and the verses marked `ours` are added here. `left-out.tsv`: those that are not used, each with the reason. `in-doubt.tsv`: those that are used although their marked answer, or what they say, is in doubt by the Bible text. `report`: 78 of them as a PDF and as JSON, each as it is now and as it would be right, with the verse; for people to read. `doubts.json`: those 78 and two more, each with what is wrong and a proposal, for the site's owner to decide about in the admin (`scripts/ready/doubts.ts`; another source may have such a list in its own folder). Until then a question stays as it is; what was decided is in the database and is put over every new version (`src/worker/decided.ts`). A change goes online with the next version (`src/worker/shelf.ts`); a quiz whose questions or right answers change starts its leaderboard again, one whose words are corrected keeps it |
| `content/ebiblia` | The questions of [ebiblia.pro](https://ebiblia.pro/#quiz) that Resurse Creștine doesn't have: 95 of the 11,345 there. They are used with the approval of its makers, asked for by the site's owner on 2026-12-30; each quiz names them with a link. `quizzes.json`: which question stands in which quiz, each in one. `copies.tsv`: which question of ours each other one repeats. `left-out.tsv`: those with a fault, with the reason. `right-answers.tsv`: every question where the right answer they marked differs from ours or from the Bible text, and what the text says; ours stay as they are, those of the new questions are corrected |
| `content/removed` | The first 12 ready quizzes, which are not from Resurse Creștine and are not on the site any more: a copy, with how to bring them back |
| `scripts/ready` | Makes the themed quizzes from those questions. They go online with the next version |
| `migrations`, `src/db/schema.ts` | The database: what makes its tables, and what Drizzle knows of them. For a change, write a new file in `migrations` that only adds, as the version before goes on meanwhile and may come back, and say it in `schema.ts`: the tests compare the two. A file that has run online keeps its name and its text |
| `plugin` | The plugin for ChatGPT and Claude |
| `server.json` | How the site is listed in the open MCP registry |

A quiz as JSON is described in [the plugin's guide](plugin/skills/bible-quiz/SKILL.md).

Who is given what by the server, and may change what, is in [docs/who-sees-what.md](docs/who-sees-what.md): a new address, tool or game message goes there too, or the tests fail.
