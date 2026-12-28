# Bible Quiz

A live quiz game like Kahoot, about the Bible, in Romanian and English. One screen for the room, a phone for each player.

- **Play:** pick a quiz, press **Start this quiz**, and open the big screen on the projector. People scan the QR code, or type the site's address and the 6 digits. Everyone gets a random funny Bible name. When all are in, press **Start the game**: it then moves on by itself. The host can pause it, or switch this off and lead each step.
- **The big screen** has a public address, `https://<your site>/screen/<code>`: copy it from the host's page to open it on another computer. It only shows the game; it can't lead it.
- **Make quizzes:** under **My quizzes**, on a computer or a phone; from an Excel, CSV or JSON file (the import window has a sample of each); or by asking Claude (the plugin, MCP, or web MCP in Chrome).
- **Runs on Cloudflare:** one Worker with its Durable Objects (the live rooms) and one D1 database (accounts and quizzes). Nothing else.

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

## Where things are
| | |
|---|---|
| `src/shared` | The quiz format, how a table becomes a quiz and back (`table.ts`), what keeps a quiz from being played, scores, and the messages of a live game |
| `src/worker` | The API, sign-in (Better Auth), MCP, and the rooms: `game.ts` has the rules, `room.ts` the sockets and the clock |
| `src/client` | The pages (Preact), the sounds (made in the browser, no files) and the drawings |
| `content` | The first 12 ready quizzes. After a change: `bun run seed 0008_more_quizzes` writes the migration that brings it online |
| `content/resurse-crestine` | The questions of [Resurse Creștine](https://biblia.resursecrestine.ro/intrebari-concurs-biblic), each once, one to a line. Under their licence, [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/): name them with a link, nothing commercial, the same licence for what is made from it. The English, the subjects and the verses marked `ours` are added here. `left-out.tsv`: those that are not used, each with the reason |
| `scripts/ready` | Makes the themed quizzes from those questions; `bun run dev` and `bun run deploy` put them in the database |
| `migrations` | The database |
| `plugin` | The Claude plugin |

A quiz as JSON is described in [the plugin's guide](plugin/skills/bible-quiz/SKILL.md).

The first 12 ready quizzes were made from [Bible trivia by liaaron1](https://huggingface.co/datasets/liaaron1/bibile_trivia_alpaca) (Apache-2.0): chosen, corrected, given verses and translated.
