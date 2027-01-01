# Very many people at once

```sh
bun run load                                   # 1,000 people: small games, games of 500, a lost connection, a restart, the list and the search
bun run load --only play,halls                 # some of it
bun run load --only none --more 10000,15000    # more people, to see where it ends, then 200 to see that it is well again
bun run load --cpus 4                          # the site with more processors than online
bun run load --copies 3                        # three copies of the site, with a Redis between them; one after another is replaced, and one is killed
bun run load --copies 3 --only redis,full --away 360   # Redis goes away in the middle of the games, for so many seconds; then it is full
bun run load --image ghcr.io/…:1f43327b        # another version, to compare with
```

It needs Docker, and asks only a copy of the site it starts itself, with every ready quiz and the limits the site has online: 2 processors and 1,536 MB for the site, 1 processor and 512 MB for PostgreSQL. Every answer, point and place is checked. The other options are at the top of [scripts/load/run.ts](scripts/load/run.ts).

## On a processor like the live server's
Measured on 2026-12-31 on a server with the live one's processor (Intel Broadwell), calm, with the live limits. Everybody arrives within 20 seconds, or within 10 when they are 1,000. Times are in milliseconds: the usual one (half are faster), then the slowest 1 in 100. A phone adds its own way to the site.

| People at once | join | next question or leaderboard | public list | search | site | what went wrong |
| --- | --- | --- | --- | --- | --- | --- |
| 1,000, small and big games | 7, 182 | 10, 62 | 5, 56 | 12, 61 | 24% of a processor, 141 MB | nothing |
| 1,000, two games of 500 | 9, 67 | 22, 67 | 8, 73 | 16, 199 | 36%, 162 MB | nothing |
| 5,000, in 280 games | 248, 7,629 | 16, 193 | 9, 248 | 18, 344 | 55%, 230 MB | nothing |
| 10,000, in 556 games | 13,613, 23,898 | 24, 1,512 | 6, 450 | 11, 569 | 54%, 317 MB | 88 came to an online game that had just begun |
| 10,000, on the version before (`1f43327b`) | 32,306, 87,377 | 155, 1,458 | 49, 17,377 | 168, 15,495 | 102%, 410 MB | over 1,500 requests failed, 32 people did not see the end |

- 1,000 people play well. With 5,000, all play to the end, but the last to join wait over 7 seconds. With 10,000, all play to the end too, but half of them wait 14 seconds at the door; once they are in, the game goes on quickly for most.
- After 5,000 and 10,000, 200 new people had the usual times again, with nothing restarted.
- **What it runs out of is the site's one thread**, which was at 100% while people came in; the database and the other threads were nearly idle. With 4 processors in place of 2 it was no faster (join 11,861, 29,490).

## One copy and three
Measured on 2026-12-31 on Superfactory VM (`sf-superfactory-548c50`, 32 threads of an Intel Broadwell, as the live servers have), with the live limits for each copy, a Redis with 1 processor and 128 MB, and people led to any copy. One copy, three, one, three, one after the other; each number is the worse of the two rounds. Other projects worked on that computer too: its load was between 3 and 25. Times as above: the usual one, then the slowest 1 in 100.

| People at once | | one copy | three copies |
| --- | --- | --- | --- |
| 1,000, small and big games | join | 10, 200 | 31, 246 |
| | next question or leaderboard | 16, 84 | 24, 97 |
| | public list | 7, 68 | 9, 116 |
| 1,000, two games of 500 | join | 18, 172 | 15, 89 |
| | next question or leaderboard | 33, 257 | 30, 83 |
| 5,000, in 280 games | join | 79, 2,316 | 44, 775 |
| | next question or leaderboard | 18, 495 | 25, 136 |
| | public list | 8, 429 | 8, 159 |
| 10,000, in 556 games | join | 20,954, 28,406 | 460, 2,231 |
| | answer | 15, 2,025 | 3, 122 |
| | next question or leaderboard | 55, 3,783 | 29, 212 |
| | public list | 28, 587 | 17, 206 |
| | came to an online game that had just begun | 101 | 16 |

- **For 1,000 people nothing changes:** what a message between two copies costs is a few milliseconds, less than the rounds differ from each other.
- **For 10,000 the queue at the door is gone.** One copy's one thread was full while they came; three share it.
- All three share this computer's processor. So the numbers say that the copies work together and what sharing costs, not how fast three servers will be.
- Redis took a third of a processor at most, and 34 MB. PostgreSQL had up to half as much more to do as with one copy, and was never more than 59% busy with either. All of it, the people too, took 2.5 GB.
- Each answer, point and place was right in every round.

What 1,000 people see when something stops in the middle of their games, the usual one and then the slowest of all:

| | one copy | three copies |
| --- | --- | --- |
| All lose their connection at once | back after 0.7 s, 1.0 s | back after 0.8 s, 1.0 s |
| A new version goes live | the site is away for 4.1 s; back after 4.7 s, 6.3 s | one copy after another is replaced and the site is never away; back after 0.5 s, 0.8 s |
| A copy is killed, and people are still led to it for 2 seconds | not measured: all wait until it runs again | the others take its games; back after 0.6 s, 4.6 s |

What was answered in the last quarter of a second before a copy is killed is not saved yet: in one of these rounds 32 of the 1,000 had to answer again, and the question had its time again. This test also found that a phone led to a dead server could wait for two minutes; it now gives up after 8 seconds (`src/client/live.ts`).

### Without Redis, and with a full one
Measured on 2026-12-31 on a Ryzen 9 5900X with other work on it, three copies, round after round of 1,000 people in 56 games (`--only redis --away 360`, `--only full`).

| | what 1,000 people saw |
| --- | --- |
| Redis ends in the middle of their games | all played to the end, every answer and point right. Two in three lost their connection, as their phone was at another copy than their game: back after 1.3 s, the slowest 1 in 100 after 42 s, the last after 76 s |
| They come while it is away, for 8 minutes in all | new games begin at once. Half are in after 1.4 s, the slowest 1 in 100 after 42 s. Of 3,000, one did not find their game |
| It comes back in the middle of their games | nobody loses their connection by it; one who had looked for their game for 20 s came after its start. The next round was as fast as ever |
| It is full and throws away old keys (`allkeys-lru`), 5.6 million in a minute | nothing went wrong: no game has anything there. Joined after 50, 310 ms |
| It is full and refuses to write (`noeviction`), 176,000 times | nothing went wrong either. Joined after 18, 92 ms |

A phone finds its copy in a third of its tries, and waits up to 5 seconds between them: so a few are unlucky. Trying faster would take a hall on one Wi-Fi past the limit for one address. Full, Redis used up to 134 MB with its 100 MB of keys, so it gets 256.

## Before and after, on a faster machine
Measured on 2026-12-30 on a Ryzen 9 5900X, a good deal faster than the live server, so its times are only for comparing. Before is the version that was online (`1f43327b`), after is the one this file came with, together with the live numbers and leaderboards. One ran after the other, with nothing heavy beside them. For 10,000 people, after is, line by line, the worse of two runs of the finished version: the rush at the door differs from run to run (the slowest 1 in 100 joined within 419 and 904).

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

On that machine 15,000 people all saw the end too: joining took 62 ms, and 3.9 seconds for the slowest 1 in 100. Nobody tried more.

## What makes it hold
- What is the same for everybody is made once: the home page, its list (40 orders a minute, which then go round, each given only while all its quizzes are still public and unchanged: `src/worker/front.ts`), its subjects, and what a step of a game tells all phones.
- Whoever waits to write keeps no database connection. Games that begin or end at the same time are written together: `src/host/db.ts`, `src/worker/plays.ts`.
- When the whole site runs late, comings and goings are told together, up to four times more seldom. Joining, answering and the next question wait for nothing: `src/worker/room.ts`.
