/**
 * Every table of the site, as Drizzle knows it. What makes them is migrations/: write the change there, in a new file, and say it here too.
 * tests/tables.test.ts compares the two. No table but `mail`, `wish` and the live ones names its part of the database: each domain has its own (src/sites.ts).
 */
import { type SQL, sql } from "drizzle-orm";
import { type AnyPgColumn, bigint, boolean, customType, doublePrecision, index, integer, jsonb, PgSchema, pgTable, primaryKey, smallint, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import type { MediaKind, Standing, Wrong } from "../shared/media";
import type { Part } from "../shared/parts";
import type { Way } from "../shared/protocol";
import type { Level } from "../shared/ranks";

const time = () => timestamp({ withTimezone: true });
/** Milliseconds, or any whole number that may pass two thousand million. */
const whole = (name = "") => bigint(name, { mode: "number" });
const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });
/** Kept by the database itself, from the quiz as it is written: migrations/0002_quizzes.sql. */
const made = (how: string) => text().generatedAlwaysAs(sql.raw(how));
/** What all domains share, wherever it is asked from. */
const shared = new PgSchema("public");

// ---------------------------------------------------------------- accounts: the names are Better Auth's

export const user = pgTable("user", {
  id: text().primaryKey(), name: text().notNull(), email: text().notNull().unique("user_email_key"), emailVerified: boolean().notNull(), image: text(),
  createdAt: time().notNull().defaultNow(), updatedAt: time().notNull().defaultNow(),
  /** Whether they want to be on the online leaderboards; null: they never said, and are. */
  onTop: boolean(),
  /** The name that is shown there: the last one that stood beside the words that say so. */
  topName: text(),
});

export const session = pgTable("session", {
  id: text().primaryKey(), expiresAt: time().notNull(), token: text().notNull().unique("session_token_key"), createdAt: time().notNull().defaultNow(), updatedAt: time().notNull(),
  ipAddress: text(), userAgent: text(), userId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
}, (t) => [index("session_userId_idx").on(t.userId)]);

export const account = pgTable("account", {
  id: text().primaryKey(), accountId: text().notNull(), providerId: text().notNull(), userId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text(), refreshToken: text(), idToken: text(), accessTokenExpiresAt: time(), refreshTokenExpiresAt: time(), scope: text(), password: text(),
  createdAt: time().notNull().defaultNow(), updatedAt: time().notNull(),
}, (t) => [index("account_userId_idx").on(t.userId)]);

export const verification = pgTable("verification", {
  id: text().primaryKey(), identifier: text().notNull(), value: text().notNull(), expiresAt: time().notNull(), createdAt: time().notNull().defaultNow(), updatedAt: time().notNull().defaultNow(),
}, (t) => [index("verification_identifier_idx").on(t.identifier)]);

export const jwks = pgTable("jwks", {
  id: text().primaryKey(), publicKey: text().notNull(), privateKey: text().notNull(), createdAt: time().notNull(), expiresAt: time(), alg: text(), crv: text(),
});

export const oauthClient = pgTable("oauthClient", {
  id: text().primaryKey(), clientId: text().notNull().unique("oauthClient_clientId_key"), clientSecret: text(), clientDiscoveryId: text(), disabled: boolean(), skipConsent: boolean(), enableEndSession: boolean(),
  subjectType: text(), scopes: jsonb(), clientCredentialsScopes: jsonb(), userId: text().references(() => user.id, { onDelete: "cascade" }), createdAt: time(), updatedAt: time(), name: text(), uri: text(), icon: text(),
  contacts: jsonb(), tos: text(), policy: text(), softwareId: text(), softwareVersion: text(), softwareStatement: text(), redirectUris: jsonb().notNull(), postLogoutRedirectUris: jsonb(), backchannelLogoutUri: text(),
  backchannelLogoutSessionRequired: boolean(), tokenEndpointAuthMethod: text(), applicationType: text(), jwks: text(), jwksUri: text(), grantTypes: jsonb(), responseTypes: jsonb(), requirePKCE: boolean(),
  dpopBoundAccessTokens: boolean(), referenceId: text(), metadata: jsonb(),
}, (t) => [index("oauthClient_userId_idx").on(t.userId)]);

export const oauthResource = pgTable("oauthResource", {
  id: text().primaryKey(), identifier: text().notNull().unique("oauthResource_identifier_key"), name: text().notNull(), accessTokenTtl: integer(), refreshTokenTtl: integer(), signingAlgorithm: text(), signingKeyId: text(),
  allowedScopes: jsonb(), customClaims: jsonb(), dpopBoundAccessTokensRequired: boolean(), disabled: boolean(), createdAt: time(), updatedAt: time(), policyVersion: integer(), metadata: jsonb(),
});

export const oauthClientResource = pgTable("oauthClientResource", {
  id: text().primaryKey(), clientId: text().notNull().references(() => oauthClient.clientId, { onDelete: "cascade" }), resourceId: text().notNull().references(() => oauthResource.identifier, { onDelete: "cascade" }),
  metadata: jsonb(), createdAt: time(),
}, (t) => [index("oauthClientResource_clientId_idx").on(t.clientId), index("oauthClientResource_resourceId_idx").on(t.resourceId), uniqueIndex("oauthClientResource_clientId_resourceId_uidx").on(t.clientId, t.resourceId)]);

export const oauthRefreshToken = pgTable("oauthRefreshToken", {
  id: text().primaryKey(), token: text().notNull().unique("oauthRefreshToken_token_key"), clientId: text().notNull().references(() => oauthClient.clientId, { onDelete: "cascade" }), sessionId: text().references(() => session.id, { onDelete: "set null" }),
  userId: text().notNull().references(() => user.id, { onDelete: "cascade" }), referenceId: text(), authorizationCodeId: text(), resources: jsonb(), requestedUserInfoClaims: jsonb(), expiresAt: time().notNull(), createdAt: time().notNull(),
  revoked: time(), rotatedAt: time(), rotationReplayResponse: text(), rotationReplayExpiresAt: time(), authTime: time(), confirmation: jsonb(), scopes: jsonb().notNull(),
}, (t) => [index("oauthRefreshToken_clientId_idx").on(t.clientId), index("oauthRefreshToken_sessionId_idx").on(t.sessionId), index("oauthRefreshToken_userId_idx").on(t.userId), index("oauthRefreshToken_authorizationCodeId_idx").on(t.authorizationCodeId)]);

export const oauthAccessToken = pgTable("oauthAccessToken", {
  id: text().primaryKey(), token: text().notNull().unique("oauthAccessToken_token_key"), clientId: text().notNull().references(() => oauthClient.clientId, { onDelete: "cascade" }), sessionId: text().references(() => session.id, { onDelete: "set null" }),
  userId: text().references(() => user.id, { onDelete: "cascade" }), referenceId: text(), authorizationCodeId: text(), resources: jsonb(), requestedUserInfoClaims: jsonb(), refreshId: text().references(() => oauthRefreshToken.id, { onDelete: "cascade" }),
  expiresAt: time().notNull(), createdAt: time().notNull(), revoked: time(), confirmation: jsonb(), scopes: jsonb().notNull(),
}, (t) => [index("oauthAccessToken_clientId_idx").on(t.clientId), index("oauthAccessToken_sessionId_idx").on(t.sessionId), index("oauthAccessToken_userId_idx").on(t.userId), index("oauthAccessToken_authorizationCodeId_idx").on(t.authorizationCodeId), index("oauthAccessToken_refreshId_idx").on(t.refreshId)]);

export const oauthConsent = pgTable("oauthConsent", {
  id: text().primaryKey(), clientId: text().notNull().references(() => oauthClient.clientId, { onDelete: "cascade" }), userId: text().references(() => user.id, { onDelete: "cascade" }), referenceId: text(), resources: jsonb(),
  requestedUserInfoClaims: jsonb(), scopes: jsonb().notNull(), createdAt: time().notNull(), updatedAt: time().notNull(),
}, (t) => [index("oauthConsent_clientId_idx").on(t.clientId), index("oauthConsent_userId_idx").on(t.userId)]);

export const oauthClientAssertion = pgTable("oauthClientAssertion", { id: text().primaryKey(), expiresAt: time().notNull() });

export const rateLimit = pgTable("rateLimit", { id: text().primaryKey(), key: text().notNull().unique("rateLimit_key_key"), count: integer().notNull(), lastRequest: whole().notNull() });

/** The tables above, by the names Better Auth asks for them. */
export const accounts = { user, session, account, verification, jwks, oauthClient, oauthResource, oauthClientResource, oauthRefreshToken, oauthAccessToken, oauthConsent, oauthClientAssertion, rateLimit };

/** Who looks after this domain, besides the one that OWNER_EMAIL names. */
export const owner = pgTable("owner", { email: text().primaryKey(), addedAt: whole("added_at").notNull() });

// ---------------------------------------------------------------- quizzes and what is played

/** Facts about the site itself: migrations/0002_quizzes.sql names them. */
export const site = pgTable("site", { key: text().primaryKey(), value: text().notNull() });

export const quiz = pgTable("quiz", {
  id: text().primaryKey(), ownerId: text("owner_id").references(() => user.id, { onDelete: "cascade" }), public: integer().notNull().default(0), position: integer().notNull().default(1000), version: integer().notNull().default(1),
  questions: integer().notNull().default(0), data: text().notNull(), createdAt: whole("created_at").notNull(), updatedAt: whole("updated_at").notNull(), n: whole().generatedByDefaultAsIdentity().unique("quiz_n_key"),
  theme: made("(data::json ->> 'theme')"), about: made("((data::json -> 'about')::text)"), card: made("quiz_card(data)"),
  share: text().$type<"no" | "waiting" | "refused">(), sharedAt: whole("shared_at"), shareWhy: text("share_why"), linked: boolean().notNull().default(false), hidden: text().$type<"public" | "other">(),
  media: text().array().generatedAlwaysAs(sql`quiz_media(data)`),
}, (t) => [index("quiz_owner").on(t.ownerId), index("quiz_public").on(t.position, t.n.desc()).where(sql`public = 1`), index("quiz_waiting").on(t.sharedAt).where(sql`share = 'waiting'`), index("quiz_media_ids").using("gin", t.media)]);

export const result = pgTable("result", {
  quizId: text("quiz_id").notNull().references(() => quiz.id, { onDelete: "cascade" }), player: text().notNull(), name: text().notNull(), score: integer().notNull(), hits: integer().notNull(), at: whole().notNull(),
  alone: boolean().notNull().default(false), userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.quizId, t.player] }), index("result_place").on(t.quizId, t.score.desc(), t.at), index("result_at").on(t.at), index("result_user").on(t.userId).where(sql`user_id IS NOT NULL`)]);

export const soloGame = pgTable("solo_game", {
  id: text().primaryKey(), userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }), quizId: text("quiz_id").references(() => quiz.id, { onDelete: "set null" }),
  title: text().notNull(), score: integer().notNull(), hits: integer().notNull(), questions: integer().notNull(), at: whole().notNull(),
}, (t) => [index("solo_game_user").on(t.userId, t.at.desc()), index("solo_game_quiz").on(t.quizId)]);

export const lower = (what: AnyPgColumn | SQL): SQL<string> => sql`lower(${what})`;
export const report = pgTable("report", {
  id: whole().primaryKey().generatedByDefaultAsIdentity(), quizId: text("quiz_id").notNull().references(() => quiz.id, { onDelete: "cascade" }), question: text().notNull(), answer: text().notNull(), times: integer().notNull().default(1),
}, (t) => [uniqueIndex("report_once").on(t.quizId, t.question, lower(t.answer))]);

export const play = pgTable("play", { quizId: text("quiz_id").primaryKey().references(() => quiz.id, { onDelete: "cascade" }), games: integer().notNull(), ended: integer().notNull(), score: integer().notNull() });

export const game = pgTable("game", {
  id: text().primaryKey(), quizId: text("quiz_id").references(() => quiz.id, { onDelete: "set null" }), way: text().notNull(), began: whole().notNull(), ended: whole(), how: text().$type<"finished" | "stopped" | "left">(),
  players: integer().notNull(), seen: integer().notNull(), questions: integer().notNull(), score: integer(),
}, (t) => [index("game_began").on(t.began.desc()), index("game_quiz").on(t.quizId)]);

/** What players said of the game at its end, with nothing about who they are: migrations/0017_opinion.sql. */
export const opinion = pgTable("opinion", { id: text().primaryKey(), at: whole().notNull(), quizId: text("quiz_id").notNull(), way: text().$type<Way>().notNull(), liked: text(), better: text() }, (t) => [index("opinion_at").on(t.at.desc())]);

/** What an account got right and wrong, and how hard each question is for everybody: migrations/0014_remembered.sql. */
export const memory = pgTable("memory", { userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }), level: doublePrecision().notNull(), known: text().notNull(), at: whole().notNull() });
export const questionPlay = pgTable("question_play", { question: text().primaryKey(), asked: integer().notNull(), hits: integer().notNull() });
/** What each of them is about and how hard we think it is, once for all domains: migrations/0016_rating.sql. src/worker/ranks.ts fills it. */
export const questionRank = shared.table("question_rank", { question: text().primaryKey(), part: text().$type<Part>(), level: smallint().$type<Level>().notNull() }, (t) => [index("question_rank_part").on(t.part)]);

/** How good each account is at playing online: migrations/0016_rating.sql. */
export const rating = pgTable("rating", { userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }), points: integer().notNull(), games: integer().notNull(), at: whole().notNull(), game: text().notNull(), was: integer().notNull() }, (t) => [index("rating_points").on(t.points.desc())]);
/** The same of somebody without an account, by the hash of their browser's key: migrations/0018_guest_rating.sql. */
export const guestRating = pgTable("guest_rating", { guest: text().primaryKey(), points: integer().notNull(), games: integer().notNull(), at: whole().notNull(), game: text().notNull(), was: integer().notNull() }, (t) => [index("guest_rating_at").on(t.at)]);

/** Questions of the ready quizzes that are wrong or doubtful, and what the site's owner decided about them. What each part holds: migrations/0009_doubts.sql. */
export const doubt = pgTable("doubt", {
  question: text().primaryKey(), position: integer().notNull().default(0), doubt: text(), decision: text().$type<"taken" | "written" | "kept" | "out">(), decidedAt: whole("decided_at"), was: text(), became: text(), places: text(),
});

/** What an owner notes for themselves about a question: migrations/0012_question_note.sql. Only src/worker/notes.ts asks for it. */
export const questionNote = pgTable("question_note", { question: text().primaryKey(), quizId: text("quiz_id").references(() => quiz.id, { onDelete: "set null" }), said: text().notNull(), at: whole().notNull() });

/** The pictures and videos of people's quizzes. What each part says: migrations/0007_media.sql. */
export const media = pgTable("media", {
  id: text().primaryKey(), ownerId: text("owner_id").references(() => user.id, { onDelete: "set null" }), state: text().$type<Standing["state"]>().notNull(), why: text().$type<Wrong>(), kind: text().$type<MediaKind>(), sent: whole().notNull(), size: whole().notNull(),
  width: integer(), height: integer(), seconds: doublePrecision(), sound: integer(), madeAt: whole("made_at").notNull(), unusedSince: whole("unused_since"),
}, (t) => [index("media_owner").on(t.ownerId)]);

/** How many quizzes were asked for in words in a day, for all domains together: they cost the one who runs them all. migrations/0006_wish.sql. */
export const wish = shared.table("wish", { day: text().notNull(), who: text().notNull(), n: integer().notNull() }, (t) => [primaryKey({ columns: [t.day, t.who] })]);
/** How many a day somebody may, where an owner of this domain said so: migrations/0011_wish_limit.sql. */
export const wishLimit = pgTable("wish_limit", { userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }), searches: integer().notNull() });

/** How many emails went out in a day, from all domains together: they share one sender's good name. */
export const mail = shared.table("mail", { day: text().notNull(), what: text().notNull(), n: integer().notNull(), asked: integer().notNull().default(1) }, (t) => [primaryKey({ columns: [t.day, t.what] })]);

// ---------------------------------------------------------------- the games being played: src/host/live.ts. One process has those of all domains, each under its own kind.

export const live = shared.table("live", { kind: text().notNull(), name: text().notNull(), key: text().notNull(), value: text().notNull() }, (t) => [primaryKey({ columns: [t.kind, t.name, t.key] })]);
export const liveAlarm = shared.table("live_alarm", { kind: text().notNull(), name: text().notNull(), at: whole().notNull() }, (t) => [primaryKey({ columns: [t.kind, t.name] })]);

/** Which account opened each running game: src/worker/hosting.ts. */
export const hosting = pgTable("hosting", { code: text().primaryKey(), userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }), at: whole().notNull() }, (t) => [index("hosting_user").on(t.userId)]);

// ---------------------------------------------------------------- the two searches: the database fills them itself, migrations/0003_search.sql

export const quizSearch = pgTable("quiz_search", { id: text().primaryKey(), theme: text(), words: tsvector().notNull(), asks: text().array().notNull() }, (t) => [index("quiz_search_words").using("gin", t.words), index("quiz_search_asks").using("gin", t.asks)]);
export const questionSearch = pgTable("question_search", {
  n: whole().generatedAlwaysAsIdentity(), id: text().primaryKey(), quizId: text("quiz_id").notNull(), nth: integer().notNull(), refs: text().notNull(), words: tsvector().notNull(),
}, (t) => [index("question_search_words").using("gin", t.words), index("question_search_quiz").on(t.quizId), uniqueIndex("question_search_n").on(t.n)]);

// ---------------------------------------------------------------- the Bible, and which of its verses the questions are about: migrations/0010_verses.sql

/** Every verse in each language of the site, once for all domains. src/worker/verses.ts fills it. */
export const verse = shared.table("verse", { lang: text().$type<"ro" | "en">().notNull(), at: integer().notNull(), said: text().notNull(), words: tsvector().notNull().generatedAlwaysAs(sql`words(said, 'A'::"char")`) }, (t) => [primaryKey({ columns: [t.lang, t.at] }), index("verse_words").using("gin", t.words)]);
/** The database fills it itself, beside question_search. */
export const questionVerse = pgTable("question_verse", {
  n: whole().notNull().references(() => questionSearch.n, { onDelete: "cascade" }), chapter: integer().notNull(), first: integer().notNull(), last: integer().notNull(),
}, (t) => [index("question_verse_chapter").on(t.chapter), index("question_verse_n").on(t.n)]);
