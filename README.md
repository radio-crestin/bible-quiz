# Bible Quiz

A live quiz game like Kahoot, about the Bible, in Romanian and English. One screen for the room, a phone for each player.

- **Play in the same room:** pick a quiz, choose **In the same room**, and open the big screen on the projector. People scan the QR code, or type the site's address and the 6 digits. When all are in, press **Start the game**: it then moves on by itself. The host can pause it, or switch this off and lead each step.
- **Play with friends:** send them a link. Everyone plays on their own phone, whoever sent it too, with no big screen.
- **Play online:** wait in a lobby with whoever is there. The game starts and goes on by itself, and each public quiz has a leaderboard.
- **Names:** everyone gets a random funny Bible name; nobody types one.
- **The big screen** has a public address, `https://<your site>/screen/<code>`: copy it from the host's page to open it on another computer. It only shows the game; it can't lead it.
- **Make quizzes:** under **My quizzes**, on a computer or a phone; from an Excel, CSV or JSON file (the import window has a sample of each); or by asking Claude (the plugin, MCP, or web MCP in Chrome).
- **Runs on Cloudflare:** one Worker with its Durable Objects (the live rooms and the online lobbies) and one D1 database (accounts, quizzes and leaderboards). Nothing else.

## On your machine
```sh
bun install
bun run dev      # http://127.0.0.1:8787 (another port: PORT=9000 bun run dev)
bun run check    # types
bun run test     # with `bun run dev` running (another address: TEST_URL=…)
```

## Put it online
```sh
bunx wrangler login   # or set CLOUDFLARE_API_TOKEN
bun run deploy
```
The first time, add the site's address, on a domain of the same Cloudflare account: `bun run deploy --domain quiz.example.org`. It also makes the database and the sign-in secret, and writes the database's id in `wrangler.jsonc`: commit that change.

Then make your account on the site, and make it the owner's: `bun run owner you@example.com`. **The owner is the only one who can put quizzes in the public list.**

## Claude
```
/plugin marketplace add radio-crestin/bible-quiz
/plugin install bible-quiz@bible-quiz
```
Any other assistant that speaks MCP: `https://<your site>/mcp`. In Chrome, the page itself offers the same tools through web MCP, which Chrome is still trying out (`chrome://flags/#enable-webmcp-testing`).

## What online games keep
Before a lobby, each player chooses whether to be on the leaderboard. Who says no is shown to nobody, and nothing about them is kept. Who says yes has one row for each quiz, their best game: the random name, the points, the right answers and the date. It goes after 30 days, or as soon as they remove it. No account, email or address is kept with it: a random secret in a cookie of their browser is all that says it is theirs, and the site keeps only hashes made from it, another one for each quiz.

A board is by points, which are more the faster a right answer is. Boards are never added up, and one starts again when anything in its quiz's questions, answers or points changes.

## Where things are
| | |
|---|---|
| `src/shared` | The quiz format, how a table becomes a quiz and back (`table.ts`), what keeps a quiz from being played, scores, and the messages of a live game |
| `src/worker` | The API, sign-in (Better Auth), MCP, and the rooms: `game.ts` has the rules, `room.ts` the sockets and the clock, `online.ts` the lobbies, `results.ts` the leaderboards |
| `src/client` | The pages (Preact), the sounds (made in the browser, no files) and the drawings |
| `content` | The ready quizzes. After a change: `bun run seed 0006_more_quizzes` writes the migration that brings it online, and starts the leaderboards of the changed ones again |
| `migrations` | The database |
| `plugin` | The Claude plugin |

A quiz as JSON is described in [the plugin's guide](plugin/skills/bible-quiz/SKILL.md).

The ready quizzes were made from [Bible trivia by liaaron1](https://huggingface.co/datasets/liaaron1/bibile_trivia_alpaca) (Apache-2.0): chosen, corrected, given verses and translated.
