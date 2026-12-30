# Very many people at once

```sh
bun run load                                   # 1,000 people: small games, games of 500, a lost connection, a restart, the list and the search
bun run load --only play,halls                 # some of it
bun run load --only none --more 5000,10000     # more people, to see where it ends, then 200 to see that it is well again
bun run load --image ghcr.io/…:1f43327b        # another version, to compare with
```

It needs Docker, and asks only a copy of the site it starts itself, with every ready quiz and the limits the site has online: 2 processors and 1,536 MB for the site, 1 processor and 512 MB for PostgreSQL. Every answer, point and place is checked. The other options are at the top of [scripts/load/run.ts](scripts/load/run.ts).

## What was measured on 2026-12-30
Before is the version that was online (`1f43327b`), after is the one this file came with. Times are in milliseconds: the usual one (half are faster), then the slowest 1 in 100. The times are those of the copy itself: a phone adds its own way to the site.

| 1,000 people | before | after |
| --- | --- | --- |
| Join, in small and big games | 16, 256 | 9, 184 |
| Join, two games of 500 | 41, 313 | 9, 64 |
| Answer, two games of 500 | 1, 12 | 1, 5 |
| Next question or leaderboard, small and big games | 20, 138 | 8, 30 |
| Next question or leaderboard, two games of 500 | 45, 167 | 17, 33 |
| Public list, 60 visitors a second | 53, 277 | 5, 26 |
| Search, 60 visitors a second | 2,445, 4,508, and 379 refused | 8, 24, none refused |
| Site, two games of 500 | 47% of a processor, 147 MB | 27%, 118 MB |
| Database, two games of 500 | 17% of a processor, 71 MB | 5%, 58 MB |
| Database, 60 visitors a second | 97% of a processor, 73 MB | 43%, 73 MB |

No answer was lost, nobody was thrown out, and all 1,000 saw the end: also in whole quizzes, after all lost their connection at once (back within 4.2 seconds, most of it the phones' own wait before they try again), and after the site started again under them (away for 1 to 2 seconds, all back within 3.3).

## Where it ends
- **5,000 people** arriving within 20 seconds, in 280 games: all of them played to the end. The next question took 12 and 141 ms, joining 124 ms and 2.5 seconds; 211 MB.
- **10,000 people** arriving within 20 seconds: too many at once. Half waited over 33 seconds to join, some requests for the list or for an online game failed (500), and 9,950 played to the end. Those who were in a game played on well: the next question took 16 and 538 ms; 361 MB. A minute later 200 new people had the usual times again, with nothing restarted.
- What it runs out of is the site's one process, which uses one processor for nearly everything: not memory, nor the database. The rush at the door is what costs, more than the games.
