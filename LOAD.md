# Very many people at once

```sh
bun run load                                   # 1,000 people: small games, games of 500, a lost connection, a restart, the list and the search
bun run load --only play,halls                 # some of it
bun run load --only none --more 10000,15000    # more people, to see where it ends, then 200 to see that it is well again
bun run load --image ghcr.io/…:1f43327b        # another version, to compare with
```

It needs Docker, and asks only a copy of the site it starts itself, with every ready quiz and the limits the site has online: 2 processors and 1,536 MB for the site, 1 processor and 512 MB for PostgreSQL. Every answer, point and place is checked. The other options are at the top of [scripts/load/run.ts](scripts/load/run.ts).

## What was measured on 2026-12-30
Before is the version that was online (`1f43327b`), after is the one this file came with, together with the live numbers and leaderboards. Both on the same machine (Ryzen 9 5900X), one after the other, with nothing heavy beside them. Times are in milliseconds: the usual one (half are faster), then the slowest 1 in 100. They are those of the copy itself: a phone adds its own way to the site, and a slower processor its own time. For 10,000 people, after is, line by line, the worse of two runs of the finished version: the rush at the door differs from run to run (the slowest 1 in 100 joined within 419 and 904).

| 1,000 people | before | after |
| --- | --- | --- |
| Join, small and big games | 5, 74 | 2, 56 |
| Join, two games of 500 | 5, 31 | 2, 14 |
| Answer, two games of 500 | under 1, 1 | under 1, 7 |
| Next question or leaderboard, small and big games | 8, 52 | 4, 18 |
| Next question or leaderboard, two games of 500 | 16, 51 | 7, 18 |
| Public list, 60 visitors a second | 5, 95 | 2, 8 |
| Search, 60 visitors a second | 1,281, 1,956, and 234 refused | 4, 13, none refused |
| Site, two games of 500 | 19% of a processor, 167 MB | 10%, 145 MB |
| Database, two games of 500 | 8% of a processor, 67 MB | 2%, 68 MB |
| Database, 60 visitors a second | 98% of a processor, 89 MB | 23%, 71 MB |

| 10,000 people, arriving within 20 seconds, in 556 games | before | after |
| --- | --- | --- |
| Join | 817, 11,839 | 8, 904 |
| Answer | under 1, 74 | under 1, 26 |
| Next question or leaderboard | 14, 184 | 8, 164 |
| Public list | 4, 1,590 | 2, 112 |
| Search | 27, 5,016 | 5, 119 |
| Site | 53% of a processor, 381 MB | 34%, 324 MB |
| Database | 15% of a processor, 139 MB | 9%, 126 MB |

No answer was lost, nobody was thrown out, and everybody saw the end: also in whole quizzes, after all lost their connection at once (all back within 0.6 seconds), after the site started again under them (away for 1 second, all back within 1.6), and while a stranger joined and left one of the games 12,000 times.

## Where it ends
- **15,000 people** arriving within 20 seconds, in 834 games: all of them saw the end. Joining took 62 ms, and 3.9 seconds for the slowest 1 in 100; the next question 6 and 266 ms; 414 MB. 13 came to an online game at the very moment it began and were told so. A minute later 200 new people had the usual times again, with nothing restarted. Nobody tried more.
- What it runs out of is the site's one process, which uses one processor for nearly everything: not memory, nor the database. The rush at the door costs more than the games.
- **On a slower machine the end comes sooner.** On an old Intel Broadwell server, busy with other work, the same 10,000 people all saw the end and nothing went wrong, but half of them waited 33 seconds to join and the slowest 1 in 100 38 seconds; the next question took 0.9 and 3.9 seconds, and the site used 94% of a processor. An earlier state of this work, on another machine, had 5,000 people play well and failed some of 10,000. So how fast one processor of the live servers is decides how many can come at once: these tables are not a promise for them.

## What makes it hold
- What is the same for everybody is made once: the home page, its list (40 orders a minute, which then go round, each given only while all its quizzes are still public and unchanged: `src/worker/front.ts`), its subjects, and what a step of a game tells all phones.
- Whoever waits to write keeps no database connection. Games that begin or end at the same time are written together: `src/host/db.ts`, `src/worker/plays.ts`.
- When the whole site runs late, comings and goings are told together, up to four times more seldom. Joining, answering and the next question wait for nothing: `src/worker/room.ts`.
