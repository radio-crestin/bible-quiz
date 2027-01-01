import type { Phase, Role, Way } from "./protocol";

/**
 * What is counted of how the site is used, and all of it: src/worker/posthog.ts passes it on to PostHog. The lists are closed, so a name,
 * a game's code or anything typed has no way in. The privacy page says the same: change the two together.
 */
export const PAGES = ["/", "/play", "/game", "/host", "/screen", "/top", "/quiz", "/quizzes", "/results", "/login", "/forgot", "/new-password", "/account", "/privacy", "/terms", "/assistants", "/consent", "/panel", "/panel/quiz", "/make", "/other"] as const;
export const QUIZ_STEPS = ["quiz opened", "quiz made", "quiz saved", "quiz shared"] as const;
export const GAME_STEPS = ["game joined", "game started", "game finished"] as const;
export const WAYS = ["hall", "friends", "online", "alone"] as const satisfies Way[];

export type Page = (typeof PAGES)[number];
export type GameStep = (typeof GAME_STEPS)[number];
export type Step = { step: "page visited"; page: Page } | { step: (typeof QUIZ_STEPS)[number] } | { step: GameStep; way: Way };

/** Which page an address is, without what tells one game or one quiz from another. */
export function pageOf(path: string): Page {
  if (/^\/\d{6}$/.test(path)) return "/game";
  if (/^\/panel\/./.test(path)) return "/panel/quiz";
  const page = path.replace(/^(\/(?:host|screen|top|make|quiz|quizzes))\/.*$/, "$1");
  return PAGES.find((known) => known === page) ?? "/other";
}

type Seen = { phase: Phase; role: Role; me?: unknown };
/** In a game that is under way, as one of its players or as its host. A big screen is nobody. */
const plays = (v: Seen) => v.phase !== "lobby" && v.phase !== "podium" && (v.role === "host" || (v.role === "player" && Boolean(v.me)));
/** What a new picture of the game means for whoever looks at it. `before`: the one before it, null after a reload, which is no new start. `joined`: they came into the game since then. */
export function stepOf(before: Seen | null, now: Seen, joined = false): GameStep | null {
  if (plays(now)) return (before ? !plays(before) : joined) ? "game started" : null;
  return before && plays(before) && now.phase === "podium" ? "game finished" : null;
}
