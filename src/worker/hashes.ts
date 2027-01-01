import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** What a phone or a browser proves itself with: made here or there, and only its hash is kept. */
export const newSecret = () => randomBytes(18).toString("base64url");
export const secretHash = (secret: string) => createHash("sha256").update(secret).digest("hex");
export const matches = (secret: unknown, hash: string) =>
  typeof secret === "string" && timingSafeEqual(Buffer.from(secretHash(secret)), Buffer.from(hash));

/** What a browser without an account is known by, so that its points in the ranking stay between two games. It makes one itself. */
export const isGuestKey = (said: unknown): said is string => typeof said === "string" && /^[\da-f]{32}$/.test(said);

/** Says to a game's room which account plays: the site gives it to that account's page alone, for one quiz, and the page hands it on. Nobody else can make one. */
const signed = (secret: string, userId: string, quizId: string) => createHmac("sha256", secret).update(`leaderboard ${quizId} ${userId}`).digest("hex");
export const accountKey = (secret: string, userId: string, quizId: string) => `${userId}.${signed(secret, userId, quizId)}`;
/** In place of a quiz: the game whose end moves the account's rating. */
export const ratingFor = (code: string) => `rating ${code}`;
export function accountOf(secret: string, key: unknown, quizId: string): string | undefined {
  const at = typeof key === "string" ? key.lastIndexOf(".") : -1;
  if (at < 1) return;
  const userId = (key as string).slice(0, at), given = Buffer.from((key as string).slice(at + 1)), right = Buffer.from(signed(secret, userId, quizId));
  return given.length === right.length && timingSafeEqual(given, right) ? userId : undefined;
}
