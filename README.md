# Bible Quiz

A live quiz game like Kahoot, about the Bible, in Romanian and English. One screen for the room, a phone for each player.

- **Play:** pick a quiz, press **Start this quiz**, and open the big screen on the projector. People scan the QR code, or type the site's address and the 6 digits. Everyone gets a random name from the Bible with a number, like Miriam 27. When all are in, press **Start the game**: it then moves on by itself. The host can pause it, or switch this off and lead each step.
- **The big screen** has a public address, `https://<your site>/screen/<code>`: copy it from the host's page to open it on another computer. It only shows the game; it can't lead it.
- **Make quizzes:** under **My quizzes**, on a computer or a phone; from an Excel, CSV or JSON file (the import window has a sample of each); or by asking ChatGPT or Claude: `/assistants` on the site says how to connect them.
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

## ChatGPT, Claude and other assistants
The site is an MCP server at `https://<your site>/mcp`. Whoever connects an assistant signs in and allows it; it then works on that person's quizzes only, and learns nothing else about them. In Chrome, the page itself offers the same tools through web MCP, which Chrome is still trying out (`chrome://flags/#enable-webmcp-testing`).

`plugin/` is the plugin for both: ChatGPT reads `plugin.json` and `mcp.json`, Claude reads `.claude-plugin/plugin.json` and `.mcp.json`, and the guide in `skills/` is the same. Each build packs ChatGPT's file at `/chatgpt-plugin.zip`. With this repository, Claude Code installs it by `/plugin install bible-quiz --marketplace radio-crestin/bible-quiz`.

### In the directories
A new version has a new number in `plugin/plugin.json`, `plugin/.claude-plugin/plugin.json` and `server.json`. Put the site online first, then:

- **ChatGPT and Codex:** download `/chatgpt-plugin.zip` from the site and upload it at [platform.openai.com/plugins](https://platform.openai.com/plugins). The first time, that page gives a code that proves the address is yours: put it in `OPENAI_CHALLENGE` in `wrangler.jsonc` and deploy.
- **Claude:** at [claude.ai/directory/manage](https://claude.ai/directory/manage), send in `https://<your site>/mcp` as an MCP connector. The plugin itself can be sent in too, from a public GitHub repository.
- **The open MCP registry**, which other directories copy from: `mcp-publisher login http --domain <your site> --private-key <the key>`, then `mcp-publisher publish` with `server.json`. The open half of the key is `MCP_REGISTRY_PROOF` in `wrangler.jsonc`; if the key is lost, make a new pair.

## Where things are
| | |
|---|---|
| `src/shared` | The quiz format, how a table becomes a quiz and back (`table.ts`), what keeps a quiz from being played, scores, and the messages of a live game |
| `src/worker` | The API, sign-in (Better Auth), MCP, and the rooms: `game.ts` has the rules, `room.ts` the sockets and the clock |
| `src/client` | The pages (Preact), the sounds (made in the browser, no files) and the drawings |
| `content` | The ready quizzes. After a change: `bun run seed 0006_more_quizzes` writes the migration that brings it online |
| `migrations` | The database |
| `plugin` | The plugin for ChatGPT and Claude |
| `server.json` | How the site is listed in the open MCP registry |

A quiz as JSON is described in [the plugin's guide](plugin/skills/bible-quiz/SKILL.md).

The ready quizzes were made from [Bible trivia by liaaron1](https://huggingface.co/datasets/liaaron1/bibile_trivia_alpaca) (Apache-2.0): chosen, corrected, given verses and translated.
