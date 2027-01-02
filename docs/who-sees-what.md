# Who sees what

What the server gives to each person, and what each may change. `tests/who.test.ts` reads the tables below and asks the running site as each of these people. It fails when an address, a tool or a game message is not here, or answers somebody it should not.

## The people

| Who | What the server gives them | What they may change |
|---|---|---|
| Visitor | The public quizzes' titles, subjects and how often each is played; for a quiz they describe or put together, the questions found, each with its verse. On a public quiz's own page, its questions with their options too. Never which is right, though now and then the verse gives it away; the leaderboards: the names, points and right answers of people with an account who did not take themselves off; the title of a game whose code they have | Nothing that is somebody's. They may start a game with a public quiz, and join one |
| Player | Their game as it goes: the question, then its options, and once it is over the right answer, the verse and the explanation; the names in the lobby, the first five when the leaderboard is shown, and up to 40 with their points when they open it themselves during a game without teams; their own points, and once a question is over who chose what | Their own name, answer and team; a report about a question they were asked; how the game seemed to them |
| Who came late | What the players see, as the game goes, and no answer before them | Nothing in that game; from the next one on they are a player |
| Host | The game they opened: everyone's name and points, the question with its options a moment before the others. The right answer only when everybody gets it | Their game: its pace, the teams, who is in it, the next quiz |
| Signed-in person | All of the above, their own account and quizzes whole, what players reported in their own quizzes, and the public quizzes with their right answers, to make quizzes from | Their own account and quizzes. Another person's private quiz answers them as if it did not exist, until its maker shares its link: then they may play it, and read none of it |
| A domain's owner | What the site's owner sees, but of their own domain alone | The public list of that domain |
| The site's owner | How many people, quizzes and games there are; everybody's name, email and quizzes; which games were played, without who played; what players wrote after a game, without who wrote it; their own notes on questions | Which quizzes are public, what is in any quiz, from its page in Admin, a wrong question in every quiz that has it, and their own notes |

An assistant (ChatGPT, Claude) that a person let in works on that person's quizzes. It learns neither their name nor their email.

## The addresses

"Anyone" needs nothing. "Signed in" answers 401 to a visitor. "Player" and "host" need the key that their browser was given when they joined or opened the game. "Owner" answers everyone else as an address that does not exist: it is whoever looks after the domain that is asked, for that domain alone. Only the site's owner, on the main site, may ask it about another domain, with `?site=`.

| Address | Who | What it gives | What it changes |
|---|---|---|---|
| `GET /*` | anyone | The pages and their files | |
| `GET /healthz` | anyone | "ok": the site runs | |
| `GET /readyz` | anyone | "ok" or "not ready": whether the site can answer now | |
| `GET /robots.txt` | anyone | What programs may read, and where the sitemap is | |
| `GET /sitemap.xml` | anyone | The addresses of the pages that a search may show: the public quizzes, the lists of them, and the pages that are only text | |
| `GET /llms.txt` | anyone | What the site is and where those pages are, for an assistant | |
| `GET /:page` | anyone | Any of those pages as Markdown, by its address with `.md` after it. Of a quiz, what `GET /api/quizzes/:id/page` gives | |
| `GET /site.webmanifest` | anyone | The name, colours and icons that the site is installed with | |
| `GET /pictures/:name` | anyone | The picture of what a ready quiz is about | |
| `GET /top/:id` | anyone | The page of a leaderboard; for a quiz that is gone, the way to the one in its place | |
| `GET /en/top/:id` | anyone | The same in English | |
| `GET /.well-known/openai-apps-challenge` | anyone | The proof for ChatGPT's directory that the address is ours | |
| `GET /.well-known/mcp-registry-auth` | anyone | The same, for the MCP registry | |
| `GET /.well-known/apple-app-site-association` | anyone | Which links an iPhone may open in the app; nothing until the app has an Apple account | |
| `GET /.well-known/assetlinks.json` | anyone | The same for Android; nothing until the app is at Google Play | |
| `GET /.well-known/*` | anyone | Where an assistant signs a person in | |
| `POST /.well-known/*` | anyone | Nothing | |
| `GET /api/app/updates` | anyone | The newest version of the app's own screens, if it is newer than the one that asks | |
| `GET /hymns/:name` | anyone | One of the site's own hymns, for the app | |
| `GET /tunes/:name` | anyone | One of the tunes that the game plays, for the app | |
| `GET /api/site` | anyone | Whether Google and Apple sign-in, emails and quizzes described in words work here, whether there are quizzes from ebiblia.pro, and who answers for people's data | |
| `GET /api/now` | anyone | How many people are in games or about to play, and how many wait for others online: two numbers | |
| `POST /api/ranking` | anyone | The best at playing online: the names that they have on the leaderboards, and their ratings. Nobody who took themselves off, or has no name there. And their own place among them, which nobody else is told: by their account, or without one by the random key of their browser | |
| `GET /api/where` | anyone | The country that Cloudflare sees the asker in, for the map of a battle: theirs alone, and kept nowhere | |
| `GET /api/source` | anyone | The link to the code, once it is public | |
| `GET /api/bible/:lang/:book/:chapter` | anyone | A chapter of the Bible | |
| `POST /api/steps` | anyone | Nothing, not even whether it was counted | Counts a step, with nothing about who took it |
| `GET /api/me` | anyone | The person's own account; to a visitor, nothing | |
| `POST /api/forgot` | anyone | Nothing: the answer is the same whether there is such an account or not | Sends that address a link for a new password |
| `POST /api/forgot/link` | anyone | Whether an emailed link still works | |
| `POST /api/me/memory` | signed in | What they themselves got right and wrong, on all their devices, for their own next questions | Adds what this device knows |
| `POST /api/me/name` | signed in | | Their nickname, and their name on the leaderboards where the page said so beside it |
| `POST /api/me/top` | signed in | | Whether they are on the leaderboards. Off, their results leave them at once |
| `GET /api/me/rank` | signed in | Their own place among all who play online, with the three above and the one below: the place, the rating, the name shown on the leaderboards, and who passed them or was passed in their last game. Not whose account | |
| `POST /api/me/rank` | signed in | | What the browser with this key won and lost online without an account becomes theirs, if they have played nothing online yet; else it is forgotten |
| `POST /api/me/rated` | signed in | The key that says to one online game whose rating it moves. The others in it are not told | |
| `GET /api/me/data` | signed in | All that is kept about them | |
| `GET /api/me/alone` | signed in | The finished games they played alone, that their own account keeps | |
| `DELETE /api/me/alone` | signed in | | One of those games of theirs, or all |
| `GET /api/quizzes` | anyone | Cards of the public quizzes, without the questions. With `mine`, one's own: signed in only | |
| `GET /api/quizzes/:id/page` | anyone | What the page of a public quiz says: its title, subject, sources, and its questions with their options. Never which is right, nor the verse or the explanation; of a question of ebiblia.pro, only that there is one. Of a quiz that is in no list but whose maker shared its link, its title, description and how many questions it has, and nothing of them. Any other quiz looks as if it did not exist | |
| `GET /api/listed` | anyone | How many public quizzes there are of each theme, and what they are about | |
| `GET /api/listed/:theme` | anyone | The names of the public quizzes of a theme | |
| `GET /api/subjects` | anyone | What the public quizzes are about | |
| `GET /api/order` | anyone | The public quizzes in order | |
| `POST /api/quizzes` | signed in | The new quiz | Makes a private quiz |
| `POST /api/quizzes/check` | signed in | What is wrong with a file | |
| `POST /api/media` | signed in | The id of a picture or video they are about to send | Takes room for it, out of their own |
| `GET /api/media` | signed in | How far a file is, and where it is once it is ready, to whoever has its id, which cannot be guessed. Not whose it is | |
| `PUT /api/media/:id` | signed in | How much of it has come | The next piece of one's own file |
| `DELETE /api/media/:id` | signed in | | Deletes one's own file, unless a quiz has it. Another person's stays, and they are not told so |
| `GET /media/:id/:name`, `HEAD /media/:id/:name` | anyone | The way to a file, by a link that ends: to whoever has its id, which only those who are shown the file are told | |
| `POST /api/wish` | anyone | Questions of the public quizzes for what the person describes, each with its verse; the options and right answers only to whoever is signed in. Meanwhile, what is being done: which step, and nothing about it | One more of the day's wishes is counted; when they are nearly used up, the site's owner gets an email that says how many |
| `POST /api/questions` | anyone | Questions of the public quizzes with some words, each with its verse. To whoever is signed in, with their options and right answers; to a visitor without them, and only the first 100 for the same words | |
| `POST /api/made` | signed in | The new quiz | Makes a private quiz of public questions and of those the person wrote, which then waits for the owner's approval |
| `GET /api/quizzes/:id` | signed in | A quiz with its right answers: one's own, or a public one | |
| `PUT /api/quizzes/:id` | signed in | The quiz as saved | One's own quiz. A public one leaves the list until it is approved again |
| `PUT /api/quizzes/:id/public` | signed in | The quiz | The public list: refused to all but the owner |
| `PUT /api/quizzes/:id/share` | signed in | The quiz | Asks for one's own quiz to be public, or takes it back |
| `POST /api/quizzes/:id/link` | signed in | The quiz | Shares the link of one's own quiz: from then on whoever has the link may play it. Whether it is in the public list does not change. Not one that the site's owner hides |
| `DELETE /api/quizzes/:id` | signed in | | Deletes one's own quiz |
| `GET /api/quizzes/:id/top` | anyone | A public quiz's leaderboard: the name each account chose for it, its points and right answers, and whether it was a game alone. Not whose account | |
| `GET /api/reports` | signed in | What players reported in one's own quizzes, without who wrote it | |
| `POST /api/reports/dismiss` | signed in | | Those reports |
| `POST /api/reports/correct` | signed in | How many quizzes were corrected | That question in one's own quizzes; the owner, in all |
| `POST /api/games` | anyone | A game's code, and the key to host it | Opens a game with a public quiz, one's own, or one whose maker shared its link, for points or for a country's map |
| `GET /api/games/:code` | anyone | The title of the game with this code, and whether it is over | |
| `GET /api/games/:code/ws` | anyone | The game, as below | As below |
| `GET /api/games` | signed in | The games that their own account opened and that are still there: code, title, and whether each is over | |
| `POST /api/games/:code/host` | signed in | A key to run the game, for another device of the account that opened it. Any other account is told that there is no such game | |
| `PUT /api/games/:code/quiz` | host | | The game's next quiz |
| `POST /api/games/:code/shown` | player | The questions whose right answer they have seen | |
| `POST /api/games/:code/reports` | player | | Reports one of the questions they were asked |
| `POST /api/games/:code/opinion` | player | | Keeps how the game seemed to them, and what would make it better, without who they are. Who only watched that game may not |
| `POST /api/games/:code/keep` | signed in | Whether their account has it now: a finished game that they played alone, as whoever has its player's key | Keeps it with their account |
| `POST /api/games/:code/top` | signed in | | Puts a finished game, as whoever has its player's key, on the quiz's leaderboard: once, for one account, under the name that stood beside the words that say so. The points come from the game |
| `GET /api/online` | anyone | The public quizzes where people wait to play, for which map, and how many | |
| `POST /api/online` | anyone | The code of the lobby to wait in | Opens a lobby for a public quiz, for a country's map, or for questions from the parts of the Bible that they chose; or leaves one that others wait in with only the parts that all of them chose |
| `POST /api/online/again` | anyone | The code of the lobby where the rematch starts | As whoever has its player's key: says to the others of an online game that is over that they want a rematch, and opens its lobby if the quiz is still public |
| `POST /api/results/key` | signed in | The key that says to an online game of one quiz which account plays, unless it took itself off the leaderboards | The name it is shown under there, typed beside the words that say so |
| `GET /api/results` | anyone | The account's own results on the leaderboards, and those that this browser won before they belonged to accounts | |
| `DELETE /api/results` | anyone | | The same: takes them off. An account's only from a page that was drawn for it, and while it is signed in |
| `GET /api/tools` | anyone | What the tools below are | |
| `POST /api/tools/:name` | anyone | As the tools below | As the tools below |
| `ALL /mcp` | assistant | The tools below, for the person who let it in | As the tools below |
| `GET /api/admin/now` | owner | How many play now, and which quizzes. Neither the codes nor the names | |
| `GET /api/admin/days` | owner | Games and players of each day | |
| `GET /api/admin/opinions` | owner | What players wrote after a game in the last year, on which quiz, how it was played and when. Not who wrote it | |
| `GET /api/admin/games` | owner | The games of the last year, without who played | |
| `GET /api/admin/people` | owner | Everybody's name, email, how they sign in, how many quizzes they have, and how many they may describe in a day | |
| `PUT /api/admin/people/searches` | owner | How many it is now | How many quizzes a day one person of that domain may describe |
| `GET /api/admin/quizzes` | owner | All quizzes, private ones too, each with its maker | |
| `GET /api/admin/quizzes/:id` | owner | One of them whole, with its pictures and videos | |
| `PUT /api/admin/quizzes/:id` | owner | The quiz as saved | Any quiz, whoever made it: it stays theirs, and public or private as it was |
| `POST /api/admin/quizzes/:id/approve` | owner | The quiz | Lets a shared quiz into the public list |
| `POST /api/admin/quizzes/:id/refuse` | owner | The quiz | Keeps it out, with a reason for its maker |
| `PUT /api/admin/quizzes/:id/hidden` | owner | The quiz | Hides somebody's quiz from everybody but its maker, from whoever has its link too; or shows it again, where it stood |
| `GET /api/admin/warm-up` | owner | This domain's own warm-up questions, and whether they are used | |
| `PUT /api/admin/warm-up` | owner | The same, as they are now | Those questions, and whether they are used |
| `GET /api/admin/sites` | owner | The site's owner alone: every domain, how much there is on each, and who looks after it | |
| `POST /api/admin/owners` | owner | The site's owner alone: who looks after a domain now | Names somebody, who gets an email with a link |
| `DELETE /api/admin/owners` | owner | The site's owner alone: who looks after a domain now | Takes somebody off the list, at once |
| `GET /api/admin/doubts` | owner | The questions of the ready quizzes that are wrong or doubtful, each with its reason and proposal, and those already decided | |
| `POST /api/admin/doubts/decide` | owner | How many quizzes changed | Corrects that question, keeps it, or takes it out of the ready quizzes |
| `POST /api/admin/doubts/undo` | owner | | Takes such a decision back |
| `GET /api/admin/questions` | owner | Each of the site's own questions: how many people were right and wrong, how hard we think it is, and how hard it is by both. Nothing of who | |
| `GET /api/admin/notes` | owner | The notes that this domain's owners wrote for themselves on questions. No other address gives any of them | |
| `GET /api/admin/notes/list` | owner | The same, each with its question and a quiz that has it | |
| `PUT /api/admin/notes` | owner | The note as it is now | Writes, changes or takes away the note on one question |
| `POST /api/auth/sign-up/email` | anyone | Their own new account. Says when the email has one already | Makes an account |
| `POST /api/auth/sign-in/email` | anyone | Their own account; the same refusal for a wrong password and for no account | Signs in |
| `POST /api/auth/sign-in/social` | anyone | The way to Google or Apple | |
| `POST /api/auth/app/begin` | anyone | The app for phones begins a sign-in with Google or Apple: a proof that it keeps, and its fingerprint | |
| `GET /api/app/sign-in/:way` | anyone | The same way to Google or Apple, for the phone's browser that the app opens over itself | |
| `GET /api/auth/app/hand` | anyone | The way back from there into the app: a code that works once, for a minute, and only with that proof. Only for a sign-in just made at Google or Apple; the browser is signed out again | |
| `POST /api/auth/app/take` | anyone | A session for the app, to whoever brings that code with its proof | Signs in |
| `GET /api/auth/callback/google` | anyone | The way back from Google | Signs in |
| `GET /api/auth/callback/apple` | anyone | The way back from Apple | Signs in |
| `POST /api/auth/callback/apple` | anyone | The same address with what Apple's form says, for the browser to ask again | |
| `GET /api/auth/error` | anyone | A page that says that signing in failed | |
| `POST /api/auth/sign-out` | anyone | | Ends this browser's sign-in |
| `POST /api/auth/reset-password` | anyone | | The password of whoever has the emailed link |
| `POST /api/auth/link-social` | signed in | The way to Google or Apple | Adds Google or Apple to their account |
| `POST /api/auth/delete-user` | signed in | | Deletes their account, with its password |
| `GET /api/auth/oauth2/public-client` | signed in | The name of an assistant that asks to be let in | |
| `POST /api/auth/oauth2/consent` | signed in | | Lets an assistant in, or not |
| `GET /api/auth/.well-known/oauth-authorization-server` | anyone | Where an assistant signs a person in | |
| `GET /api/auth/jwks` | anyone | The public half of the key that signs assistants' keys | |
| `POST /api/auth/oauth2/register` | anyone | The number of an assistant that is new here. It opens nothing yet | |
| `GET /api/auth/oauth2/authorize` | anyone | The page where the person says yes | |
| `POST /api/auth/oauth2/authorize` | anyone | The same | |
| `POST /api/auth/oauth2/token` | anyone | An assistant's keys, for the code that the person's yes gave it | |
| `POST /api/auth/oauth2/revoke` | anyone | | An assistant's own key |
| `POST /api/auth/oauth2/introspect` | anyone | Whether an assistant's own key is still good | |

The numbers for Prometheus (`/metrics`: memory, speed, how many games) are on a port of their own, which the internet does not reach. To anyone who asks for it at the site, `/metrics` is a page like any other.

The sign-in library has other addresses. They are closed: `SIGN_IN` in `src/worker/index.ts` names the open ones.

## The tools

For an assistant, and for the one in the browser. "Signed in" is refused without a person.

| Tool | Who | What it gives | What it changes |
|---|---|---|---|
| `list_quizzes` | anyone | Cards of the public quizzes. With `mine`, the person's own: signed in only | |
| `list_question_tags` | anyone | The subjects to search by | |
| `get_quiz` | signed in | A quiz with its right answers: the person's own, or a public one | |
| `search_questions` | signed in | The questions of the public quizzes, with their right answers | |
| `create_quiz` | signed in | | Makes a private quiz |
| `add_slides` | signed in | | One of the person's own quizzes |
| `update_quiz` | signed in | | The same |
| `delete_quiz` | signed in | | The same |

## In a game

The code is the key to a game: whoever has it can come in, and can open its big screen, which shows the names that a hall sees. Who only has the code, and has not typed a name yet, is told no names.

What each may say. "Leader" is the host or, among friends, whoever opened the game (once they are gone, the first one there).

| Message | Who |
|---|---|
| `hello`, `lang`, `clock` | anyone |
| `watched`: the video is over on this page, which ends it for nobody else | anyone |
| `join` | anyone |
| `ready`, `name`, `answer`, `take`, `gone`, `leave` | player |
| `call`: in the lobby, in the app, their phone tells them when the game starts, or need not. Nobody is shown which phone; it is forgotten as the game starts, and with the player | player |
| `away`: their page is hidden, or looked at again, which stops the game for nobody else | player |
| `whoChose`, `places` | player |
| `warmUp`: in the lobby, the warm-up questions with their right answers, which their page then asks by itself | player |
| `suggest`: which public quiz they would like next, once the game is over. Which one is played only the host chooses | player |
| `create`, `ask`, `answerTo`, `enter`, `quit` | player |
| `next`, `auto`, `leaderboard`, `again` | leader |
| `warmAll`: in the lobby, everybody's phone to the warm-up, or back | leader |
| `read`: with the answer, the Bible verse they have open, which everyone who plays and the big screens then see; never online | leader |
| `room`, `mute`, `hear`, `music`, `lead`, `kick`, `teams`, `limit`, `teamNames`, `battle`, `move`, `end` | host |

The host is whoever has a key of the game: the browser that opened it and, where it was opened by somebody signed in, every device that is signed in to the same account. All of them may do the same, and each is shown what the others do. A key goes with the sign-in it was given to: signed out there, or after a new password, it opens nothing, and what was open there leads nothing any more. A game opened without an account stays with its browser. A host who plays too sees on their other devices what a big screen shows, with no answers early.

What each is told, and when, is the table `TOLD` in `tests/who.test.ts`: every field of `View` (`src/shared/protocol.ts`) is there. Three rules hold for all of them:

- The options come when the question opens. Only the host has them a few seconds before, to read them aloud.
- The right answer, the verse and the explanation come once the question has closed, to the host too. Where players type the answer there are no options before that either: they are the right answers.
- What a player types as an answer goes back to them alone. The others, the host and the big screen are told only how many were right, close and far, and who.
- Online, whoever did not agree to be shown is only counted, for everybody else, also among those who are away.

## Left so on purpose

- The warm-up questions reach the players with their right answers: they earn nothing, and one with the words of a question of the game itself is left out.
- Signing up says when an email has an account already: without that, a person could not tell why they get no further. Signing in and "Forgot your password?" don't say it.
- Anyone with an account can read a public quiz with its right answers, also while it is played somewhere: public quizzes are there to make others from.
- The title of a game is told to whoever types its code, so that they know it is the right one; online also which map it is for, so that whoever comes too late goes on to the next one.
