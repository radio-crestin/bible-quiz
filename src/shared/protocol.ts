import type { BattleView, Country } from "./battle";
import type { Place } from "./bible";
import type { Shown } from "./media";
import type { Question } from "./quiz";
import type { OwnTeam, Team, Unmet } from "./teams";
import type { Lang, Text } from "./text";
import type { Typed } from "./typed";
import type { QuizCard } from "../worker/quizzes";

/** `watch`: a video, before the time to answer it begins, or on a page of its own. `map`: in a battle, whenever something happens on its map. */
export type Phase = "lobby" | "watch" | "ready" | "open" | "reveal" | "board" | "map" | "info" | "podium";
export type Role = "host" | "screen" | "player";
/**
 * How a game is played. With others by its link, in one room or anywhere: whoever opened it plays too ("friends"), or just hosts it ("hall"), and may change that until the start. With whoever is online. Or by one person alone.
 * The phones show everything in each. A big screen is an extra, for the first two.
 */
export type Way = "hall" | "friends" | "online" | "alone";

/** How the public quizzes are put in order: mixed anew each time (or, for a search, the closest first), the most played first, or the hardest. */
export const SORTS = ["mixed", "played", "hardest"] as const;
export type Sort = (typeof SORTS)[number];
/** A whole list in its order, and its first quizzes. `told`: what it is sorted by, for those that have it: how many games, or how many answers in a hundred were right. `early`: how many are left out until they are played more. */
export interface Order { ids: string[]; some: QuizCard[]; told: Record<string, number>; early?: number }

/** How a robot's id begins, wherever players are listed: see src/worker/robots.ts. */
export const ROBOT = "robot-";
export const isRobot = ({ id }: { id: string }) => id.startsWith(ROBOT);

/** `gained` and `before`: the points since the leaderboard was last shown, and the place then. */
export interface Ranked { id: string; name: string; score: number; rank: number; gained: number; before: number }

/** The slide as a role may see it now: no field holds more than what is on show. */
export interface SlideView {
  type: "question" | "info" | "video";
  text: Text | null; // null: the question is read aloud
  id?: string; // the question's own, on a phone from the moment it opens: to report it
  body?: Text;
  media?: Shown; // a picture, from the question to its answer; a video only while it is on
  typed?: Typed; // players write the answer: `options` are then the right ones, and none until the question closed
  options?: Text[]; // from the moment the question opens
  correct?: number[]; // once it closed, for everyone (the host's page: empty until then)
  counts?: number[]; // how many chose each option or, of what they wrote, how many were right, close and far (typed.ts), once it closed; not to somebody who plays alone
  reference?: Text;
  explanation?: Text; // why, where the quiz's maker wrote it
  explains?: boolean; // to phones, from the start: there will be one, so that its place is kept and the answers never move
  wordy?: number; // to phones, from the start: the letters of all its answers together, when they are many, so that their place is larger
  points?: number;
  many?: boolean; // more than one option is right
  aloud?: boolean; // the host's panel alone: they read it aloud
}

/** `close`: a number near the right one, which earns a part of the points. */
export interface Result { right: boolean; close?: boolean; answered: boolean; points: number; /** In a battle: the question was for others. */ watched?: true; streak: number; behind: { name: string; gap: number; robot?: true } | null }

/** Who looks at something else now, or has lost the line, while the game goes on: the last few by name, and how many there are besides. */
export interface Paused { names: { id: string; name: string }[]; more: number }
/** Some of the players: whoever asks first, then the best placed. `more` have a name too, `unnamed` did not agree to be shown. */
export interface Some { names: { id: string; name: string }[]; more: number; unnamed: number }
/** Who chose what, for a player who asks once the question is over: at each of its options (or, where they wrote it, who was right, close and far, and not what they wrote), and whoever gave no answer. */
export interface Chosen { t: "chosen"; index: number; options: Some[]; none: Some }
/** The leaderboard as it is now, for a player who opens it: the best, and how many come after them. */
export interface Places { t: "places"; top: Ranked[]; more: number }

/** A quiz that players would like next, once a game is over: how many of them, and the first few by name. */
export interface Suggestion { id: string; title: Text; questions: number; votes: number; names: string[] }

export interface View {
  t: "view";
  role: Role;
  code: string;
  way: Way;
  quizId?: string; // online: for the next game, and its leaderboard; of questions at random: so that nothing is said of them; anywhere at the end: it is not offered again
  title: Text;
  phase: Phase;
  index: number; // the slide's number from 0, -1 in the lobby
  total: number; // slides; 0 in a battle, which asks for as long as it lasts
  questions: number; // and how many of them are questions; 0 there too
  opensAt: number; // server time, ms
  closesAt: number;
  since: number; // when this phase began
  now: number;
  players: number;
  answered: number;
  solo?: boolean; // to a host or a big screen: there is only one to be seen. A player has their own, in `me`
  timeUp?: boolean; // at the end: it stopped here because it had lasted as long as a game may
  slide: SlideView | null;
  soon?: Shown; // while the answer or a text is read: the picture or video that comes next, so that a slow line can begin to load it
  spread?: boolean; // with a video, or before one: people are in different places, so each page plays it, and each may pass over it alone
  sounds?: boolean; // this page makes the game's sound
  apart?: boolean; // to whoever opened the game: whether people are in different places
  muted?: boolean; // and whether the players' pages are silent
  hereToo?: boolean; // and whether their own page sounds beside a big screen
  icons?: boolean; // each option carries its icon
  leaderboardEvery?: number; // in the lobby, to the host and to friends: as in the quiz's format
  warmUp?: boolean; // in the lobby, where there are warm-up questions: whether whoever leads sent everybody to them
  next: "start" | "skip" | "options" | "close" | "board" | "map" | "slide" | "podium" | null; // what the host's button does, or that of whoever leads and plays, where they take each step
  names?: { id: string; name: string; here: boolean; gone?: boolean; score: number; ready?: boolean; team?: number; watches?: true }[]; // host and projector, and whoever opened the game and plays in it; any other phone only in the lobby: with many players, only some
  moreNames?: number; // and how many there are besides
  unnamed?: number; // online: how many play, or wait in the lobby, who did not agree to be shown
  auto?: boolean; // to the host, and before the start to whoever leads and plays: the game moves on by itself
  movesAt?: number; // and when it does next (server time); 0 while it waits for the host, or for the question's own clock
  stopped?: boolean; // while a video is on: whoever leads the game stopped it or, alone, went away
  held?: boolean; // among friends and alone: somebody paused it, to read
  frozen?: number; // alone, while its player is away: when the clock stopped (server time)
  paused?: Paused; // with others, from the first question to the last: who is away
  boardNext?: boolean; // to a phone, with the answer: the leaderboard comes before the next question, or in a battle the map
  battle?: BattleView; // a game for the regions of a map: its sides are `teams`, whose score is what they have
  screens?: number; // how many big screens show this game
  music?: Tune; // to a projector, and to every device of the host: what they chose for it
  verse?: Place; // with the answer, to everyone but a phone without a name: what whoever leads the game has open in the Bible
  lang?: Lang; // to everyone but whoever opened the game: the language of its host, for the projector and for each player who has chosen none
  top?: Ranked[]; // only when the leaderboard is shown, and at the end
  suggested?: Suggestion[]; // at the end of a game that has a host: what the players would like next, the first one first; with many, those that most want
  moreSuggested?: number; // and how many there are besides
  teams?: Team[]; // in a game played in teams, the best first: all of them before the start and to the host, or else the first and one's own
  moreTeams?: number; // how many there are that this page is not told of, before the start and at the end
  teamNames?: Record<number, string>; // what the host called some of the teams, by their `n`; the others have their ready names
  namesWritten?: string[]; // to whoever opened the game, before the start: all the names they wrote, also those that no team has yet
  teamLimit?: number; // where players make their own teams: the most players in one
  me?: {
    id: string; name: string; score: number; rank: number; choice: number[] | null; /** What they wrote themselves: `choice` is then empty. */ said?: string; result: Result | null;
    hits: number; // right answers so far
    rating?: { from: number; to: number; place: number; kept?: true }; // online, at the end: what the game did to theirs, by this place among all, with those who are not shown; `kept`: with their account
    again?: { names: string[]; more: number }; // online, at the end: which of the others want a rematch
    ready: boolean; // online: in the lobby, would rather not wait for more people
    shown: boolean; // false: the others do not see this player, whose place is then the one they would have
    called?: boolean; // in the lobby: their phone tells them when the game starts
    solo?: boolean; // nobody to compare with, as the others went away, never came, or did not agree to be shown: then no place is told anywhere
    leads: boolean; // with friends: may start the game, and another one. Alone: always
    watches?: true; // came once the game was on: sees it as the players do, answers nothing, and plays in the next one
    team?: number; // which one of `teams`, by its `n`
    moved?: number; // when the host last put them in another team: told once, on their own phone
    asks?: number; // the team they ask to be let into
    unmet?: Unmet;
    wants?: string; // which of `suggested` is theirs, by its id
    own?: OwnTeam; // before the start, in a team that players made
  };
}

/** Whether this page tells of no place. */
export const isSolo = ({ me, solo }: View) => Boolean(me ? me.solo : solo);

/** A question a player may report: it is, or was, on their screen. */
export interface Reportable {
  id: string; // the question's own
  number: number; // among the questions, from 1
  text: Text | null; // null: it was read aloud
  answer: Text[]; // the right ones; none while the question is still open
  reference: Text;
  sent: boolean; // this player has reported it
}

/** What players wrote about one question, for whoever looks after it. An empty answer counts further different ones. */
export interface Report { question: Question; quizzes: { id: string; title: Text }[]; answers: { answer: string; times: number }[]; ids: number[] }

/** Where a phone with the app is told something while the app is closed: what its own system gave the app for that. */
export interface Phone { system: "ios" | "android"; token: string }

export type ToServer =
  | { t: "hello"; role: Role; token?: string; id?: string; host?: string; lang?: Lang; away?: boolean } // `host`: a player who opened this game, for their friends or to play alone
  | { t: "lang"; lang: Lang } // the language on this screen is another one now
  | { t: "join"; name: string; key?: string; rated?: string; guest?: string; shown?: boolean } // online: `rated`, the game moves the rating of the account that the site gave this key to; `guest`, or the points that go with this key of a browser without an account; `shown`, the others in the game may see the name; `key`: and it goes on the leaderboard, for the account that the site gave this key to
  | { t: "away"; on: boolean } // a player's page is hidden, or looked at again: alone the game waits, with others it goes on
  | { t: "ready" } // online, in the lobby: once everyone here says so, it starts
  | { t: "call"; phone: Phone | null } // a player in the lobby, in the app: their phone tells them when the game starts; null: it need not
  | { t: "name"; name: string } // the same, by somebody whose result goes on no leaderboard: what the others see them as from now on
  | { t: "watched"; index: number } // a page that plays a video: it is over there, or cannot be played
  | { t: "leave" } // a player, for good: nobody waits for them any more
  | { t: "gone" } // a player who leaves in the middle of a game: their points stay, should they come back
  | { t: "answer"; index: number; choice: number[] | string } // a text: what they wrote, where the question asks for that
  | { t: "warmUp" } // a player in the lobby: asks for the warm-up questions, which their page then asks by itself
  | { t: "warmAll"; on: boolean } // whoever leads, in the lobby: everybody to the warm-up, or back
  | { t: "whoChose" } // a player, once the question is over
  | { t: "places" } // a player, in the middle of a game
  | { t: "suggest"; quizId: string | null } // a player, at the end of a game that has a host: what they would like next, one at a time; null: nothing any more
  | { t: "next"; phase: Phase; index: number } // what the host saw when pressing: a late second press does nothing
  | { t: "room"; apart: boolean } // whoever opened the game: whether people are in different places
  | { t: "mute"; on: boolean } // and whether the players' pages are silent
  | { t: "hear"; on: boolean } // and whether their own page sounds beside a big screen
  | ({ t: "music" } & Tune) // for the projectors, which may be on another computer
  | { t: "read"; place: Place | null } // and has these verses open in the Bible, which everyone then sees; null: closed. Alone and online nobody is shown it
  | { t: "lead"; plays: boolean } // whoever opened the game, before the start: plays too, or just hosts
  | { t: "auto"; on: boolean; anew?: boolean } // `anew`: with no host, what is on has its whole time again after the pause, instead of going on at once. off, in the middle of a game: a pause. Among friends and alone, only while there is something to read; never online
  | { t: "leaderboard"; every: number | null } // in the lobby: after how many questions it is shown; null: as often as usual
  | { t: "kick"; id: string }
  // `names`: those that the host wrote for an earlier game, for one that has none yet
  | { t: "teams"; teams: number; names?: string[] } // before the start: 2, 3 or 4, or 0 for none; the same again mixes them again
  | { t: "limit"; players: number; names?: string[] } // before the start: players make their own teams, with at most so many in one
  | { t: "battle"; country: Country | null } // before the start: for the map of this country; null: for points
  | { t: "take"; region: number } // in a battle, a player of the side that chooses now: this one
  | { t: "teamNames"; names: string[] } // before the start: what the teams are called, the first one first; "" for a ready name
  | { t: "move"; id: string; team: number | null } // null: into a new team, where players make them
  // A player, about their own team, before the start:
  | { t: "create" }
  | { t: "ask"; team: number | null } // to be let in; null: not any more
  | { t: "answerTo"; id: string; yes: boolean } // somebody who asked to be let into this player's team
  | { t: "enter"; key: string } // by an invitation
  | { t: "quit" } // the team, not the game
  | { t: "end" } // to the podium; from the podium, the room closes
  | { t: "again" } // from the podium: the same players, a new game
  | { t: "clock"; c: number };

/** The big screen's music: a hymn's name or another of the choices of client/music.ts, how loud it and the effects are (0 to 100 each), whether all its sound is off, and whether the music alone is stopped. `by`: the browser it was chosen in, which has it already. A page opened before there were two volumes sends one. */
export interface Tune { choice: string; loud: number; effects?: number; off: boolean; stopped?: boolean; by?: string }

export type Refusal = "taken" | "full" | "host" | "started" | "team";

export type ToClient =
  | View
  | { t: "joined"; id: string; token: string }
  | Chosen
  | Places
  | { t: "warmUp"; questions: Question[] }
  | { t: "tally"; players: number; answered: number }
  | ({ t: "paused" } & Paused) // to phones, in the middle of a game
  | { t: "refused"; why: Refusal }
  | { t: "clock"; c: number; s: number };

/** Why the server closes a socket for good: the client does not connect again. */
export const CLOSED = { gone: 4004, removed: 4003, elsewhere: 4001 } as const;

/**
 * The way the site's own pages ask for what is at /api/…. Cloudflare blocks an address that asks its zone for /api/ more than 30 times
 * in 10 seconds, and a whole hall has one address: there, the seventh phone could not join. The site has limits of its own.
 */
export const OWN_WAY = "/-/";
export const ownWay = (path: string) => path.replace(/^\/api\//, OWN_WAY);

/** How the key begins in the link of somebody who was named to look after a domain, so that the page knows what to say once it is over. That of a forgotten password has only letters and digits. */
export const INVITED = "o-";
