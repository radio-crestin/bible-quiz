import type { BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint, createAuthMiddleware, getOAuthState, getSessionFromCtx } from "better-auth/api";
import { deleteSessionCookie, setSessionCookie } from "better-auth/cookies";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { APP_SCHEME } from "../shared/app";

/**
 * Signing in with Google or Apple from the app for phones. Neither lets anybody sign in inside a window of the app's own, so the app opens them in the phone's own browser, over itself. What that browser then
 * holds, the app cannot see; so the browser brings the app a code, which opens one session, once, within a minute, and only for the app that began: it alone has the proof.
 *
 *   the app      POST /api/auth/app/begin                  → the proof, and its fingerprint (`check`)
 *   the browser  GET  /api/app/sign-in/google?check=…      → Google → /api/auth/callback/google → /api/auth/app/hand?check=… → concurs://signed-in?code=…, and is signed out again
 *   the app      POST /api/auth/app/take {code, proof}     → its own session
 *
 * Another app on the same phone can open those pages too, and answer to the same kind of address. So no sign-in of the website's own is ever handed over, from before or from meanwhile, only the very one that
 * somebody has just made at Google or Apple for this: `app-signed` says which.
 * Nor does the app join Google to an account that has a password: the browser would have to be let into that account by a link, which could be sent to somebody else. That stays with the website.
 */
const print = (secret: string) => createHash("sha256").update(secret).digest("base64url"), secret = () => randomBytes(32).toString("base64url");
const CHECK = z.string().regex(/^[\w-]{43}$/), WAY = z.enum(["google", "apple"]);
const soon = (minutes: number) => new Date(Date.now() + minutes * 60_000);
/** Somebody takes a while at Google: to find a password, or to get a code by message. */
const AWAY_MINUTES = 15;

const beginning = createAuthEndpoint("/app/begin", { method: "POST" }, async (ctx) => {
  const proof = secret(), check = print(proof);
  await ctx.context.internalAdapter.createVerificationValue({ identifier: `app-began:${check}`, value: "began", expiresAt: soon(AWAY_MINUTES) });
  return ctx.json({ proof, check });
});

/** Where Google and Apple lead back to, for the beginning with this fingerprint. */
const home = (check: string) => `/api/auth/app/hand?check=${check}`;

/** Somebody is back from Google or Apple. If they went there for an app that began, and it has not been too long, the session made just now is the one to hand over. */
const signing = createAuthMiddleware(async (ctx) => {
  const { internalAdapter: all, newSession } = ctx.context, to = newSession && (await getOAuthState())?.callbackURL, check = to ? to.slice(home("").length) : "";
  if (!newSession || !CHECK.safeParse(check).success || to !== home(check) || !(await all.consumeVerificationValue(`app-began:${check}`))) return;
  await all.createVerificationValue({ identifier: `app-signed:${check}`, value: newSession.session.id, expiresAt: soon(1) });
});

const handing = createAuthEndpoint("/app/hand", { method: "GET", query: z.object({ check: CHECK, error: z.string().max(100).optional() }) }, async (ctx) => {
  const { internalAdapter: all } = ctx.context, { check, error } = ctx.query, signed = error ? null : await all.consumeVerificationValue(`app-signed:${check}`);
  const session = signed && (await getSessionFromCtx(ctx, { disableCookieCache: true })), fresh = session && session.session.id === signed.value ? session : null;
  const back = (says: Record<string, string>) => ctx.redirect(`${APP_SCHEME}://signed-in?${new URLSearchParams(says)}`);
  if (!fresh) throw back({ error: error ?? "late" });
  // The browser was only borrowed: it is signed out again.
  await all.deleteSession(fresh.session.token);
  deleteSessionCookie(ctx);
  const code = secret();
  await all.createVerificationValue({ identifier: `app-code:${print(code)}`, value: `${fresh.user.id} ${check}`, expiresAt: soon(1) }); // by the id in front, a new password closes it: lockOut in people.ts
  throw back({ code });
});

const taking = createAuthEndpoint("/app/take", { method: "POST", body: z.object({ code: z.string().max(100), proof: z.string().max(100) }) }, async (ctx) => {
  const { internalAdapter: all } = ctx.context, kept = await all.consumeVerificationValue(`app-code:${print(ctx.body.code)}`), [who = "", check] = kept?.value.split(" ") ?? [];
  const user = check && check === print(ctx.body.proof) ? await all.findUserById(who) : null;
  if (!user) throw ctx.error("BAD_REQUEST", { code: "LATE" });
  await setSessionCookie(ctx, { session: await all.createSession(user.id), user });
  return ctx.json({ ok: true });
});

export const inApp = () => ({ id: "in-app", endpoints: { beginning, handing, taking }, hooks: { after: [{ matcher: ({ path }) => path === "/callback/:id", handler: signing }] } }) satisfies BetterAuthPlugin;

/** The way to Google or Apple from the phone's browser, and back to where it hands the sign-in to the app. */
export async function appSignIn(auth: { api: { signInSocial: Function } }, way: string, check = "", asked: Headers): Promise<Response> {
  const back = home(check);
  if (!WAY.safeParse(way).success || !CHECK.safeParse(check).success) return new Response(null, { status: 404 });
  const answer: Response = await auth.api.signInSocial({ body: { provider: way, callbackURL: back, errorCallbackURL: back }, headers: asked, asResponse: true });
  const { url } = answer.ok ? ((await answer.json()) as { url: string }) : { url: `${back}&error=unavailable` }, headers = new Headers({ location: url, "cache-control": "no-store" });
  for (const cookie of answer.headers.getSetCookie()) headers.append("set-cookie", cookie);
  return new Response(null, { status: 302, headers });
}
