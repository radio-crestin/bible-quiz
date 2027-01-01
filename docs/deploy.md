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
- `APPLE_CLIENT_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` and `APPLE_TEAM` together turn on Apple sign-in: see [Signing in with Apple](#signing-in-with-apple).
- `FIREBASE_KEY`, a service account's key as Firebase gives it, lets the site tell an Android phone with the [app](app.md) that a game starts; the Apple key above does the same for iPhones, once it is ticked for **Apple Push Notifications service** too. The site hands these words to `fcm.googleapis.com` and `api.push.apple.com`.

`src/prepare.ts` runs while the version before still answers. The tables of all domains change together or not at all, so if it fails, that version goes on with its data as it was. A change that has to wait for a busy table lets the visitors through and tries again. The new version looks for itself, too: until every migration has run it answers nobody.

One copy runs at a time for a database, as the games live in its memory. A second one waits until the first has stopped. When it stops, every browser connects to the next one by itself, and the games get back the time in between. With `REDIS_URL` as many copies as you like run beside each other: see [Several copies](#several-copies).

It has to reach `eu.i.posthog.com` on port 443, or no steps are counted; all else works without it.

To move the site, set its old address in `MOVED_FROM` and the new one in `MOVED_TO`: old links lead to the new address, and assistants that were connected at the old one go on there.

**A site where versions are tried first:** see [A test site](#a-test-site).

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

## Several copies
`REDIS_URL=redis://:password@redis:6379` lets several copies of the site run beside each other, as one site. Whoever comes may be led to any of them, each time to another one: the proxy needs no "sticky" sessions.

**How it works.** All games are dealt out in 128 shares, and each copy has some of them. PostgreSQL's locks say which: a copy has a share for as long as its connection holds that lock, and it saves over the same connection, so two copies can never save the same game (`src/host/shares.ts`, `locks.ts`). A phone at another copy than its game's is passed on through Redis, and nobody notices (`src/host/link.ts`). Redis also counts the limits and whose wishes are at work, once for all copies, and lends the pages' files between two versions while a new one comes.

**What stops, and what then happens**
| | |
|---|---|
| A copy is told to stop | It goes on for 3 seconds, while nobody new is sent to it any more. Then it saves its games, the others have them at once, and its browsers connect again by themselves |
| A copy is killed | The others have its games within about 2 seconds, as they were at most a quarter of a second before. If its whole server is gone, PostgreSQL needs up to 25 seconds to notice; a phone that is still led to it gives up after 8 seconds and tries again |
| Redis | No game is lost, as nothing is in Redis alone. Each copy goes on with its own games. Whoever is at another copy than their game tries again until they come to the right one: a third of the tries do, so most are back within seconds and a few need most of a minute. New games begin at the copy that was asked. Limits count for each copy by itself until Redis is back. Signing out and a new password work as always: a key from before is refused by its game at once, and a page that is open with it leads the game no more some seconds after Redis is back |
| PostgreSQL | The games go on in memory, and are saved once it is back. Whoever signs in meanwhile is told that it failed, and can again as soon as it answers |
| A copy's server, while somebody there signs in | PostgreSQL counts them as signing in for up to 25 seconds more. A new password waits for that; everybody else's sign-in waits 5 seconds at most |

**Redis** needs no disk: `redis-server --save "" --maxmemory 100mb --maxmemory-policy allkeys-lru --client-output-buffer-limit pubsub 64mb 32mb 60 --tcp-keepalive 10`, with a password, 256 MB of memory (what waits for a slow copy comes on top of the 100 MB), version 7 or newer. When it is full it forgets what nobody asked for the longest: counts of limits and lent page files, never anything a game needs. Whoever can reach it can speak for the site: open it to the site's copies alone, never to the internet. If its server fails, let it start on another one after 30 seconds (tolerations), not after the 5 minutes that Kubernetes waits by itself.

**PostgreSQL's connections.** Each copy takes at most 7, and 2 more for each other domain in `SITES`. While a new version comes there is one copy more. So 3 copies with one other domain take at most 4 × 9 = 36. Without `REDIS_URL` the one copy takes at most 16, and 4 for each other domain.

**In Kubernetes:** 3 replicas on different servers, at most one of them away at a time (a PodDisruptionBudget of 2), `/readyz` for readiness, at least 30 seconds to stop. A new version comes one copy after another, the new one first (`maxSurge: 1`, `maxUnavailable: 0`).

**From one copy to several**, in two steps: a copy that has all games alone and copies that share them never run together, and whoever comes second waits.
1. Still one replica, and the old one stops before the new one starts (`maxSurge: 0`, `maxUnavailable: 1`): set `REDIS_URL`. It must be ready before the next step.
2. Three replicas, and the new one first, as above.

**When nobody plays:** `live_sockets` and `live_objects` in `/metrics` (at `METRICS_PORT`) are 0 at every copy. Look for some minutes, as a phone that sleeps is away for a while.

Back the same way: one replica first, then take `REDIS_URL` out, or go back to a version that doesn't know it.

**Two versions side by side.** For about a minute in each deploy a copy of the new version may ask one of the old version for something, and the other way round. So a room's methods that others call (`src/worker/room.ts`, `online.ts`, `vault.ts`) may get one more argument at the end, but never change what the ones before it mean; a new method fails for the few who need it in that minute.

**Pictures and videos:** `src/files.ts` may run in several copies too, each with a disk of its own and an address of its own, on servers of their own. `MEDIA_URL` names them all, with commas. All pieces of a file go to the same one. A finished picture is shown whichever of them is away.

## Signing in with Apple
It needs a paid [developer account at Apple](https://developer.apple.com/programs/). Under **Certificates, Identifiers & Profiles** there:

1. **Identifiers › App IDs:** the app's own, `ro.versetebiblice.concurs`, with **Sign In with Apple** switched on.
2. **Identifiers › Services IDs:** a new one, such as `ro.versetebiblice.concurs.web`. This is `APPLE_CLIENT_ID`. Switch **Sign In with Apple** on, choose the App ID above, and add each domain with its return URL, `https://<domain>/api/auth/callback/apple`. Apple takes no `localhost` and no plain http.
3. **Keys:** a new one with **Sign In with Apple**, for the same App ID. Its ID is `APPLE_KEY_ID`; the `.p8` file, which can be downloaded only once, is `APPLE_PRIVATE_KEY` (its line breaks may be written as `\n`). Keep that one as a secret.
4. `APPLE_TEAM` is the ten letters and digits at the top right.
5. **Services › Sign in with Apple for Email Communication:** the domain that the site's emails come from (`MAIL_FROM`). Whoever hides their email gets an address at Apple instead, and Apple passes on only what comes from there. Without this step they never get the email for a new password.

The key itself never leaves the site: Apple gets words signed with it, each good for five minutes. When somebody deletes their account here, the site tells Apple, as [Apple asks](https://developer.apple.com/support/offering-account-deletion-in-your-app).

## A test site
Each release runs at a second site before it goes online, so that it can be tried as it will really be. It is the same image with a database, a `BETTER_AUTH_SECRET` and an address of its own, and it shares nothing with the real one.
- `TRIAL_OF=https://quiz.example.org` names the real site. Every page then says "Site de probă" along its left edge, and the home page leads to the real one. Every answer tells a search not to list it. No email goes out and no step is counted, even if the keys for both are there (`src/worker/trial.ts`).
- `MOVED_TO` is its own address, `MOVED_FROM` is empty.
- `AI_A_DAY=50`: how many quizzes described in words it makes in a day, as each costs a little. The real site makes 1,000.
- Without `MEDIA_URL` and Google's two keys it has no uploads and no Google sign-in. Nobody can prove a mailbox there, so name its owner yourself: `bun src/owner.ts you@example.com`, once they have an account.
- **The version that was tried is the one that goes online.** Build the image once, for the test site. The real one then takes the same image: read the tag that the test site runs, and build nothing.

## More than one domain
`SITES='{"quiz.example.org": {"APP_NAME": "Joc Biblic", "MAIL_FROM": "quiz@example.org"}, "quiz.example.net": {}}'` makes each of these a site of its own. It has its own accounts, quizzes, games, results and history, in a part of the same database named after it (a PostgreSQL schema), so nothing that is asked at one domain can reach another's. `src/prepare.ts` makes that part and puts the ready quizzes in it; the database's user must be allowed to make schemas. One more domain is one more name there, with no new code. Everything from before stays with the main site.

- A domain may have its own `APP_NAME`, the site's name in Romanian (in English it is Bible Quiz everywhere), `MAIL_FROM`, `CONTACT` (where answers go) and `CONTROLLER` (who the privacy page names). Without its own `MAIL_FROM` its emails come from the main one's, with its own name and links in them. The 100 emails a day are for all domains together, and the last 20 for the main one; so are the quizzes that may be asked of the AI in a day.
- Google sign-in needs `https://<domain>/api/auth/callback/google` among the client's redirect addresses, and Apple's needs `https://<domain>/api/auth/callback/apple` among the Services ID's return URLs.
- The proxy in front must set `CF-Connecting-IP` for each domain by itself. Whoever holds a domain's DNS could stand in the way there: so nothing that signs somebody in at one domain is good at another.
- Its owner may keep every usual setting of their Cloudflare. The pages of these domains ask it not to change them (`no-transform`): it would hide email addresses, hold scripts back and add its own count of visitors.
- **Where the owner's Cloudflare comes over plain http** (its encryption mode "Flexible"): a proxy that sends every http request to https sends the visitor round and round. Give that name a small proxy of its own on port 80. It answers no other name, lets in only [Cloudflare's addresses](https://www.cloudflare.com/ips/), redirects nothing, and passes on the `X-Forwarded-Proto` and `CF-Connecting-IP` that Cloudflare sends. What goes between Cloudflare and the site, passwords too, is then not encrypted: "Full (strict)" and a certificate are better, whenever the owner can change it.
- To take a domain off, take its name out. Its part of the database stays until you drop it.
