import type { Database } from "../host/db";
import type { LiveHost, Namespace } from "../host/live";
import type { atOnce } from "../host/serve";
import type { SETTINGS } from "../settings";
import type { Alone } from "./alone";
import type { Online } from "./online";
import type { Media } from "./media";
import type { PostHog } from "./posthog";
import type { Push } from "./push";
import type { GameRoom } from "./room";
import type { Vault } from "./vault";

declare global {
  interface Limit { limit(asked: { key: string }): Promise<{ success: boolean }> }
  /** All that the site has around it: src/server.ts puts it together. */
  interface Env extends Record<keyof typeof SETTINGS, string> {
    /** Which domain this is, "" for the main one: src/sites.ts. All below is its own, but for the pages and the limits. */
    SITE: string;
    /** The other domains, at the main one alone. Only whoever OWNER_EMAIL names gets to them: index.ts. */
    OTHERS: ReadonlyMap<string, Env>;
    /** The main one, at the other domains alone. For what is public there, and nothing else: listed.ts. */
    MAIN?: Pick<Env, "DB" | "MOVED_TO" | "APP_NAME">;
    DB: Database;
    ASSETS: { fetch(asked: Request | URL | string): Promise<Response> };
    ROOMS: Namespace<GameRoom>;
    VAULT: Namespace<Vault>;
    ONLINE: Namespace<Online>;
    /** All copies of the site, as each has some of the rooms: what only the copy itself knows is asked of all. */
    COPIES: Pick<LiveHost, "askAll">;
    /** Whoever signs in, or changes how they do: see index.ts. */
    SIGNING_IN: Alone;
    /** The pictures and videos of the quizzes. */
    MEDIA: Media;
    UPLOADS: Limit;
    UPLOADS_WIDE: Limit;
    STEPS: PostHog;
    TOLD: Limit;
    GAMES: Limit;
    REPORTS: Limit;
    OPINIONS: Limit;
    NEW_ANSWERS: Limit;
    PLAYERS: Limit;
    REQUESTS: Limit;
    SEARCHES: Limit;
    GAMES_WIDE: Limit;
    SEARCHES_WIDE: Limit;
    FILES: Limit;
    CHAPTERS: Limit;
    /** Whose wishes are at work: choose.ts. */
    WISHING: ReturnType<typeof atOnce>;
    /** What signing in with Apple needs, if the site has it. */
    APPLE?: import("./apple").Apple;
    /** Words to the phones of who asked for them in the app: push.ts. */
    PUSH: Push;
    // Secrets. Without Google's two there is no Google sign-in, without Telnyx's no "Forgot your password?", and without OpenRouter's nobody can say in words what quiz they want.
    BETTER_AUTH_SECRET: string;
    GOOGLE_CLIENT_ID?: string;
    GOOGLE_CLIENT_SECRET?: string;
    TELNYX_API_KEY?: string;
    OPENROUTER_API_KEY?: string;
  }
}
