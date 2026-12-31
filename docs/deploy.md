# Put it online

```sh
docker build --platform linux/amd64 -t quiz .
docker run --env-file settings quiz src/prepare.ts   # before each new version: the tables and the ready quizzes. Go on only if it ends well
docker run --env-file settings -p 8080:8080 quiz
```
It needs a PostgreSQL 17 or newer (UTF-8) and these settings; `src/server.ts` and `src/settings.ts` have the rest:
- `DATABASE_URL`, and `BETTER_AUTH_SECRET`: a long random text that signs the sign-in cookies. Another one signs everyone out.
- `OWNER_EMAIL`: whose the site is, see below.
- `PORT`, and `HOSTS`: the main site's addresses, with commas. It answers for no other but those in `SITES`, as the links in its emails are made from them.
- `SITES`: other domains, if there are any: see [More than one domain](#more-than-one-domain).
- `BEHIND_PROXY=1` behind a proxy that sets `X-Forwarded-Proto` and `CF-Connecting-IP`, and only if nothing else can reach the site.
- `METRICS_PORT`: numbers for Prometheus, on a port of their own. Never open it to the internet.
- `EBIBLIA_QUIZZES`: the quizzes of ebiblia.pro, which only our own site may use ([why](licences.md)). `src/prepare.ts` reads it. Without it, or when it can't be read, a line in the log says so and all else works; those that are online already stay.
- `MEDIA_URL` and `MEDIA_SECRET` turn on pictures and videos: see below.
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` turn on Google sign-in.

`src/prepare.ts` runs while the version before still answers. The tables of all domains change together or not at all, so if it fails, that version goes on with its data as it was. A change that has to wait for a busy table lets the visitors through and tries again. The new version looks for itself, too: until every migration has run it answers nobody.

Run only one at a time for a database: the games live in its memory. A second one waits until the first has stopped. When it stops, every browser connects to the next one by itself, and the games get back the time in between.

It has to reach `eu.i.posthog.com` on port 443, or no steps are counted; all else works without it.

To move the site, set its old address in `MOVED_FROM` and the new one in `MOVED_TO`: old links lead to the new address, and assistants that were connected at the old one go on there.

**The site was on Cloudflare** (a Worker, Durable Objects, D1) until it moved to its own servers. `scripts/cloudflare/move.ts` takes its data from there, compares every row, and can bring it back.

**Pictures and videos** are kept by a second program from the same image, `src/files.ts`, so that no file can ever stop a game. It needs a private S3 bucket (`S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`), 3 GB of room at `MEDIA_FOLDER` for the files on their way, about 1 GB of memory, and `MEDIA_SECRET`, any 32 letters or more. The site gets the same `MEDIA_SECRET`, and this program's address in `MEDIA_URL`. Only the site asks it: never open it to the internet.
- A file comes in pieces of at most 2 MB. It is taken for what its first bytes say, never for its name. ffmpeg makes two sizes of it, with nothing of what was written in it about who made it, where and when. It runs with no network and no more than so much memory, time and disk (`src/files/cage.ts`).
- Browsers load the finished files from the bucket itself, each by a link that ends after a few hours.
- One person may keep 1 GB, and all of them together 200 GB (`src/worker/media.ts`). A file that no quiz has had for a day is deleted.
- On your machine `bun run dev` starts all of it, with a stand-in for the bucket (`scripts/local/bucket.ts`). It needs ffmpeg.

**Forgotten passwords:** `TELNYX_API_KEY` turns on the emails that let people choose a new one, sent through [Telnyx](https://developers.telnyx.com/docs/messaging/email/quickstart), or through what `TELNYX_URL` names and takes the same requests. The key is the one for that address. They come from `MAIL_FROM`, on a domain that Telnyx has checked. Without the key `src/prepare.ts` stops before it changes anything: to go online without these emails, empty `MAIL_FROM`. Sign-in then shows no way to ask. The site sends at most 100 emails a day, 3 to one address, and one internet address may ask 10 times (`A_DAY` in `src/worker/mail.ts`). On your machine `bun run dev` sends none: it shows them at the next port, http://127.0.0.1:8788. With `TELNYX_API_KEY=…` in `.local/secrets` it sends them.

**Quizzes described in words:** `OPENROUTER_API_KEY` turns them on, through [OpenRouter](https://openrouter.ai) and the model in `AI_MODEL`: Claude Haiku 5.5. One quiz costs about a fifth of a US cent. A day has at most 1,000 for everyone, 20 for a person and 100 for a network; whoever has no account shares 20 with the others on their network, and all of them together have half of the day's (`WISHES` in `src/worker/choose.ts`), so less than 4 dollars, even if all were big ones; once 800 were asked for in a day, `OWNER_EMAIL` gets an email, one a day at most; set a limit for the key at OpenRouter too, or, when OpenRouter passes it on to a key of your own at Anthropic, there: that use costs nothing at OpenRouter, so its limit does not see it. Without the key the page only has the search by hand. On your machine `bun run dev` asks nobody: a few lines of its own choose the questions (`scripts/local/pretend-ai.ts`), unless `.local/secrets` has the key.

**Whose the site is:** set `OWNER_EMAIL` to your address where the site runs (never in this repository, which is public), and sign in with it. The account counts as the owner's only once the mailbox is proven to be yours: sign in with Google, or choose a new password once through **Forgot your password?** and the link in the email; that also signs out whoever may have made an account with your address before. Without `OWNER_EMAIL`, `bun src/owner.ts you@example.com` names the owner, where the site runs.

The owner has **Admin** beside the other pages, at `/admin`: who plays right now and how that went by day and by week, every quiz, the accounts, and the history of games for a year. Under Questions are those with problems: the doubtful ones of the ready quizzes one at a time, each with what is wrong, its verse and a proposal, and those that players reported. One tap takes the proposal, keeps the question or takes it out of the ready quizzes, or the owner writes their own; any of it can be undone, and every new version keeps it. On any question there, the owner can write a note for themselves; Questions › With notes has them all, and nothing outside Admin ever shows one. To everyone else there is nothing at that address, nor at `/api/admin/`. It never has passwords, sign-in codes, codes of games or players' names.

**With more than one domain**, whoever `OWNER_EMAIL` names has all of them, from the main one: the pages of **Admin** show the domain they choose there, and under **Domains** they name by email who looks after each. The site writes to them, and the link in that email lets them choose a password and in; or they sign in with Google there. They see and change that domain alone. At another domain, `OWNER_EMAIL` is an owner of that one like the others.

**The public list** is the owner's: whoever makes a quiz is asked whether to share it, and it waits until the owner has read it and approved it. A public quiz that its maker changes leaves the list and waits again. When new ones wait, each owner of that domain gets one email a day at most, after 8 in the morning in Romania, among the site's 100.

## More than one domain
`SITES='{"quiz.example.org": {"APP_NAME": "Joc Biblic", "MAIL_FROM": "quiz@example.org"}, "quiz.example.net": {}}'` makes each of these a site of its own. It has its own accounts, quizzes, games, results and history, in a part of the same database named after it (a PostgreSQL schema), so nothing that is asked at one domain can reach another's. `src/prepare.ts` makes that part and puts the ready quizzes in it; the database's user must be allowed to make schemas. One more domain is one more name there, with no new code. Everything from before stays with the main site.

- A domain may have its own `APP_NAME`, the site's name in Romanian (in English it is Bible Quiz everywhere), `MAIL_FROM`, `CONTACT` (where answers go) and `CONTROLLER` (who the privacy page names). Without its own `MAIL_FROM` its emails come from the main one's, with its own name and links in them. The 100 emails a day are for all domains together, and the last 20 for the main one; so are the quizzes that may be asked of the AI in a day.
- Google sign-in needs `https://<domain>/api/auth/callback/google` among the client's redirect addresses.
- The proxy in front must set `CF-Connecting-IP` for each domain by itself. Whoever holds a domain's DNS could stand in the way there: so nothing that signs somebody in at one domain is good at another.
- Its owner may keep every usual setting of their Cloudflare. The pages of these domains ask it not to change them (`no-transform`): it would hide email addresses, hold scripts back and add its own count of visitors.
- **Where the owner's Cloudflare comes over plain http** (its encryption mode "Flexible"): a proxy that sends every http request to https sends the visitor round and round. Give that name a small proxy of its own on port 80. It answers no other name, lets in only [Cloudflare's addresses](https://www.cloudflare.com/ips/), redirects nothing, and passes on the `X-Forwarded-Proto` and `CF-Connecting-IP` that Cloudflare sends. What goes between Cloudflare and the site, passwords too, is then not encrypted: "Full (strict)" and a certificate are better, whenever the owner can change it.
- To take a domain off, take its name out. Its part of the database stays until you drop it.
