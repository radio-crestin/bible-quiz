<div align="center">

<img src="public/logo.svg" width="88" alt="">

# Bible Quiz

**A live quiz game about the Bible, in Romanian and English.**<br>
Everyone plays on their own phone, in one room or anywhere, with a big screen if there is one.

<a href="https://concurs.versete-biblice.ro"><img src="docs/images/play.png" width="260" alt="Play now at concurs.versete-biblice.ro"></a>

<a href="https://concurs.versete-biblice.ro"><img src="docs/images/game.webp" alt="A question of a live game on the big screen, and the same question on a player's phone"></a>

</div>

## How to play

1. **Open [concurs.versete-biblice.ro](https://concurs.versete-biblice.ro)** and press **Play**. You need no account and nothing to install. The questions are others each time; a quiz on one subject is in the list of quizzes.
2. **Choose the game:** win the regions of a map, or play a quiz for points. **Then with whom:** other players, who have a minute to join unless you start without them, or your friends, online or in the same room.
3. **Call your friends in:** send them the link, let them scan the QR code, or tell them the 6 digits.
4. **Answer on your phone.** The faster you are right, the more points you get. On the map you choose your base, win free land with right answers, then attack the others and defend your three towers. The right answer comes with its Bible verse.

<div align="center">

<a href="docs/images/join.webp"><img src="docs/images/join.webp" width="400" alt="The big screen with the game's address, code and QR code and the names of those who joined, and a phone where somebody types their name"></a>
<a href="docs/images/answer.webp"><img src="docs/images/answer.webp" width="400" alt="The right answer, with its verse and how many chose each one, on the big screen, and the points it brought on a phone"></a>
<a href="docs/images/host.webp"><img src="docs/images/host.webp" width="400" alt="The page of whoever leads the game: the question, what people answered, and a button to go on"></a>
<a href="docs/images/end.webp"><img src="docs/images/end.webp" width="400" alt="The end of the game: the first three on the podium, and a player's own result on their phone"></a>

</div>

For a room with a projector or a TV, open the big screen from the game's page. To make a quiz of your own, open **Create**: write it there, bring it from Excel, or [ask ChatGPT or Claude](https://concurs.versete-biblice.ro/assistants) for it.

## For developers

| Part | Made with |
|---|---|
| Language | [TypeScript](https://www.typescriptlang.org), for the pages and the server |
| Pages | [Preact](https://preactjs.com), built with [Vite](https://vite.dev) |
| Server | [Bun](https://bun.sh) and [Hono](https://hono.dev); live games go over WebSockets. One process is enough; [several](docs/deploy.md#several-copies) can share the work, with [Redis](https://redis.io) between them |
| Database | [PostgreSQL](https://www.postgresql.org) |
| Sign-in | [Better Auth](https://www.better-auth.com) |

### Start it locally

You need [Bun](https://bun.sh) 1.4 or newer, on Linux or a Mac with an Apple chip. PostgreSQL comes with the packages. To add pictures and videos to a quiz, it also needs [ffmpeg](https://ffmpeg.org).

```sh
git clone https://github.com/radio-crestin/bible-quiz.git
cd bible-quiz
bun install
bun run dev
```

Open http://127.0.0.1:8787. The site has the quizzes of Resurse Creștine, and builds itself again when you change a file. Its data stays in `.local`: delete that folder to start afresh. The emails it would send are shown at http://127.0.0.1:8788. For another port: `PORT=9000 bun run dev`.

### Check a change

```sh
bun run check                          # the types, of the site and of the app
bun run test:full                      # the types and every test, on a site of its own
bun run test:full tests/live.test.ts   # only some of the tests; plain `bun test` is only for those that need no site
bun run test:release                   # the most important tests, in a few minutes: what each release passes
bun run load                           # 1,000 people at once, on a copy of the site in Docker with its limits online: LOAD.md
```

### Project structure

```
src/
  client/      the pages, their styles, pictures and sounds
  server.ts    where the server starts
  worker/      the API, sign-in, live games, leaderboards
  shared/      what both use: the quiz format, the rules for points, the messages of a game
  host/        the web server, the database and the WebSockets under it
content/       the questions of the ready quizzes, and the Bible in English
migrations/    the database's tables
tests/         the tests
scripts/       the local site, and the tools, each kind in its own folder
plugin/        the plugin for ChatGPT and Claude
app/           the app for iPhone and Android: the same screens, drawn by the phone
home/          the page at versete-biblice.ro
docs/          everything below
```

### Help make it better

Everybody is welcome, in Romanian or in English: report a problem, bring an idea, or send a change. [How to help](CONTRIBUTING.md) says how to begin. A security problem goes [to us alone](SECURITY.md), not in an issue.

### Read more

- [The game, in detail](docs/game.md), and what it keeps about players
- [Where things are in the code](docs/code.md), and [what each script does](scripts/README.md)
- [Put it online](docs/deploy.md): Docker and the settings
- [The app for iPhone and Android](docs/app.md), and what the stores still need
- [ChatGPT, Claude and other assistants](docs/assistants.md), and [how to list the plugin](docs/directories.md)
- [Hymns](docs/hymns.md) and [sounds](docs/sounds.md): where they come from

## Where the questions come from

- [Resurse Creștine](https://biblia.resursecrestine.ro/intrebari-concurs-biblic): most of the ready quizzes. Their questions are under [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/): name them, sell nothing made from them, and share it under the same licence.
- [ebiblia.pro](https://ebiblia.pro/#quiz): used on our site with the approval of its makers. Its questions are not in this repository, so a site you start has none of them.
- The English Bible text is the [Berean Standard Bible](https://berean.bible), in the public domain.

## Licence

The code is under the [MIT licence](LICENSE): use it, change it and share it. The questions and a few other parts belong to others and keep their own licence: [what you may use, and how](docs/licences.md).
