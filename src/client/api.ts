import type { Country } from "../shared/battle";
import { useEffect } from "preact/hooks";
import type { Question, Quiz } from "../shared/quiz";
import type { AdminQuizFull } from "../worker/admin";
import type { QuizCard, QuizFull, Subject } from "../worker/quizzes";
import type { Text } from "../shared/text";
import type { Viewer } from "../worker/auth";
import { type Order, type Report, type Sort, ownWay } from "../shared/protocol";
import { isRandom } from "../shared/random";
import { dropGame, keepPass, passOf, passes } from "./live";
import { forget, tasteFor } from "./memory";
import { go } from "./route";
import { tell, tellSaved } from "./steps";
import { store, useStore } from "./store";
import { notRight, t } from "./words";
import { WRITE_TO } from "../shared/media";
import { fill } from "./words-look";

export type { QuizCard, QuizFull, Subject, Viewer };

/** What the server refused, with words for the person. */
export class Failed extends Error {
  constructor(readonly fault: string, readonly at?: { path: (string | number)[]; code: string }, /** In English, for an assistant. */ readonly detail?: string) {
    super(fault);
  }
  get words(): string {
    const said: Record<string, string> = {
      signin: t.errSignin, owner: t.errOwner, missing: t.errMissing, taken: t.nameTaken, playing: t.errPlaying, host: t.notHost, problems: t.errProblems, full: t.errFull, slow: t.errSlow, offline: t.errOffline, changed: t.changedTitle, account: t.otherAccount, "mail-often": t.mailOften, "mail-full": t.mailFull, ai: t.errAI, "ai-often": t.aiOften, "ai-nobody": t.aiNobody, "ai-full": t.aiFull,
      big: fill(t.bigFileNoSize, { email: WRITE_TO }), room: fill(t.noRoomFile, { email: WRITE_TO }), kind: t.wrongFile, busy: t.busyFiles, away: t.awayFiles, preparing: t.errPreparing, hidden: fill(t.errHidden, { email: WRITE_TO }),
    };
    return this.fault === "invalid" ? `${t.errInvalid} ${notRight(this.at)}` : (said[this.fault] ?? t.errServer);
  }
}
export const wordsOf = (error: unknown) => (error instanceof Failed ? error.words : t.errServer);

/** With three copies of the site, all but 1 in 10,000 come to the right one in so many. */
const TRIES = 24, AGAIN_MS = 300;

export async function call<T>(method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const init: RequestInit = { method, signal };
  if (body !== undefined) Object.assign(init, { body: JSON.stringify(body), headers: { "content-type": "application/json" } });
  for (let tries = 1; ; tries++) {
    let response: Response;
    try {
      response = await fetch(ownWay(url), init);
    } catch {
      throw new Failed("offline");
    }
    // Nothing was done: the game is at another copy of the site, and the next try may come to that one.
    if (response.status === 503 && tries < TRIES && ((await response.clone().json().catch(() => null)) as { again?: boolean } | null)?.again) await new Promise((ok) => setTimeout(ok, AGAIN_MS));
    else return answerOf<T>(response);
  }
}
async function answerOf<T>(response: Response): Promise<T> {
  const type = response.headers.get("content-type") ?? "";
  const answer = type.includes("json") ? ((await response.json()) as { error?: string; code?: string; at?: Failed["at"]; detail?: string } | null) : null;
  if (!response.ok) throw new Failed(response.status === 429 && !answer?.error ? "slow" : (answer?.error ?? answer?.code ?? "server"), answer?.at, answer?.detail);
  return answer as T;
}

/** What the server says about the site itself. */
export interface Site { google: boolean; apple: boolean; /** The kinds of phones that can be told something while the app is closed. */ calls: ("ios" | "android")[]; mail: boolean; /** Whether people can say in words what quiz they want. */ ai: boolean; /** Whether it has the quizzes from ebiblia.pro. */ ebiblia: boolean; files: boolean; controller: string; contact: string }
export const siteFacts = () => call<Site>("GET", "/api/site");
/** A question of the public quizzes, whole, and what is chosen of them for a wish: src/worker/choose.ts. */
export interface Picked { id: string; text: Text; options: { text: Text; correct?: boolean }[]; reference?: Text }
export interface Chosen { title: Text; wanted: number; questions: Picked[]; sources: NonNullable<Quiz["source"]>[] }
/** What the server does for a wish, told as it begins. */
export type Step = "verses" | "questions" | "choosing";
/** Questions for a wish. The answer comes in lines: each step, and then all the questions at once. */
export async function choose(wish: string, not: string[], onStep: (step: Step) => void): Promise<Chosen> {
  let response: Response;
  try {
    response = await fetch(ownWay("/api/wish"), { method: "POST", body: JSON.stringify({ wish, not }), headers: { "content-type": "application/json", accept: "text/event-stream" } });
  } catch {
    throw new Failed("offline");
  }
  if (!response.ok) await answerOf(response); // it says why
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  for (let text = ""; ; ) {
    const { value, done } = await reader.read().catch(() => { throw new Failed("offline"); });
    text += value ?? "";
    const lines = text.split("\n\n");
    text = lines.pop()!;
    for (const line of lines) {
      const told = JSON.parse(line.slice("data: ".length)) as { step?: Step; done?: Chosen; error?: string };
      if (told.error) throw new Failed(told.error);
      if (told.done) return told.done;
      if (told.step) onStep(told.step);
    }
    if (done) throw new Failed("offline"); // it broke off
  }
}
/** Where the site's code can be read, once everyone can. */
export const source = store<string | null>(null);
export const loadSource = () => call<{ url: string | null }>("GET", "/api/source").then(({ url }) => source.set(url), () => {});

/** Who is signed in: undefined until the server says. */
export type Me = Viewer & { reports: number; waiting?: number; doubts?: number }; // reports: the questions reported to them; for the site's owner alone, waiting: the quizzes that wait for their yes, doubts: the questions that do
export const me = store<Me | null | undefined>(undefined);
export const loadMe = async () => me.set(await call<Me | null>("GET", "/api/me").catch(() => null));
/** Who is signed in, looked at again on coming back from another window: someone else may have signed in there meanwhile, and the page is then theirs. */
export function useWho() {
  useEffect(() => {
    const look = () => call<Me | null>("GET", "/api/me").then((now) => (now?.id !== me.value?.id || now?.onTop !== me.value?.onTop || now?.topName !== me.value?.topName) && me.set(now), () => {});
    addEventListener("focus", look);
    return () => removeEventListener("focus", look);
  }, []);
  return useStore(me);
}

const asked = (of: object) => new URLSearchParams(Object.entries(of).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));
/** Where the browser keeps the name last played with: see mine.ts. */
export const LAST_NAME = "bq:name";
/** Where it keeps what strangers see its player as, and what the site gave for that: see mine.ts. */
export const SEEN_AS = "bq:seen-as", GIVEN = "bq:seen-as:given";
/** What the points of this browser's player in the ranking go by, while they have no account: a random key, made with their first online game. */
export const GUEST = "bq:guest";
/** Signed out, or deleted: whoever comes next to this computer doesn't get the games that this account leads, nor its place in them, nor sees or is given the names it played with. */
export function signedOut() {
  for (const name of [LAST_NAME, SEEN_AS, GIVEN, GUEST]) localStorage.removeItem(name);
  forget();
  for (const { as, code } of passes()) if (as === "host" && passOf(code, as)?.by) dropGame(code);
  me.set(null);
}

export const quizzes = {
  mine: () => call<QuizCard[]>("GET", "/api/quizzes?mine"),
  /** A whole list in its order, and the first of it; then the next ones, by their ids. */
  order: (of: { sort: Sort; search?: string; theme?: string; about?: string; count: number }) => call<Order>("GET", `/api/order?${asked(of)}`),
  some: (ids: string[]) => call<QuizCard[]>("GET", `/api/quizzes?${asked({ ids })}`),
  subjects: () => call<Subject[]>("GET", "/api/subjects"),
  get: (id: string) => call<QuizFull>("GET", `/api/quizzes/${id}`),
  /** As the editor takes it: the site's owner opens anybody's there, and saves it with `correct`. */
  toEdit: async (id: string): Promise<QuizFull> => {
    const own = await quizzes.get(id).catch((e) => { if (!me.value?.owner || !(e instanceof Failed) || e.fault !== "missing") throw e; });
    if (own && (own.mine || !me.value?.owner)) return own;
    const { version, standing, why, hidden, link, quiz, problems } = await call<AdminQuizFull>("GET", `/api/admin/quizzes/${id}`);
    return { id, version, public: standing === "public", mine: false, shared: { standing, asked: true, ...(why && { why }), ...(link && { link }), ...(hidden && { hidden }) }, quiz, problems };
  },
  correct: (id: string, version: number, quiz: Quiz) => call<QuizFull>("PUT", `/api/admin/quizzes/${id}`, { version, quiz }),
  /** The site's owner hides somebody's quiz from everybody else, or shows it again. */
  hide: (id: string, hidden: boolean, version: number) => call<AdminQuizFull>("PUT", `/api/admin/quizzes/${id}/hidden`, { hidden, version }),
  /** Of the questions that are here, by their ids, and of those they wrote. */
  make: (title: Text, questions: (string | Pick<Question, "text" | "options" | "reference" | "explanation">)[]) => call<QuizFull>("POST", "/api/made", { title, questions }).then((made) => (tell({ step: "quiz made" }), made)),
  create: (quiz: unknown) => call<QuizFull>("POST", "/api/quizzes", quiz).then((made) => (tell({ step: "quiz made" }), made)),
  /** The quiz as it would be saved, and what is still to be finished in it. */
  check: (quiz: unknown) => call<{ quiz: Quiz; problems: QuizFull["problems"] }>("POST", "/api/quizzes/check", quiz),
  save: (id: string, version: number, quiz: Quiz) => call<QuizFull>("PUT", `/api/quizzes/${id}`, { version, quiz }).then((kept) => (tellSaved(id), kept)),
  publish: (id: string, on: boolean) => call<QuizFull>("PUT", `/api/quizzes/${id}/public`, on),
  share: (id: string, on: boolean) => call<QuizFull>("PUT", `/api/quizzes/${id}/share`, on),
  /** Opens it to whoever has its link. */
  link: (id: string) => call<QuizFull>("POST", `/api/quizzes/${id}/link`),
  remove: (id: string) => call<null>("DELETE", `/api/quizzes/${id}`),
};

export const reports = {
  list: () => call<Report[]>("GET", "/api/reports"),
  dismiss: (ids: number[]) => call<null>("POST", "/api/reports/dismiss", ids),
  correct: (quizId: string, was: Question, now: Question) => call<{ quizzes: number }>("POST", "/api/reports/correct", { quizId, was, now }),
};

/** Another quiz in the same room: everyone in it stays. */
export async function changeGame(code: string, quizId: string) {
  const pass = passOf(code, "host")!;
  await call("PUT", `/api/games/${code}/quiz`, { quizId, token: pass.token, taste: isRandom(quizId) ? tasteFor(pass.alone === true) : undefined });
  keepPass(code, "host", { ...pass, quizId });
}

/** A running game of the account that is signed in: src/worker/hosting.ts. */
export interface Hosted { code: string; title: Text; way: "hall" | "friends"; over: boolean }
/** The games this account runs, on whichever device they were opened. */
export const hosted = () => (me.value ? call<Hosted[]>("GET", "/api/games") : Promise.resolve([]));
/** This browser may run the game from now on, too, if it is signed in to the account that opened it. */
export async function runToo(code: string): Promise<boolean> {
  try {
    if (me.value === undefined) await loadMe();
    if (!me.value) return false;
    const { token, quizId } = await call<{ token: string; quizId?: string }>("POST", `/api/games/${code}/host`);
    keepPass(code, "host", { token, quizId, plays: false, by: me.value.id });
    return true;
  } catch {
    return false;
  }
}

/** Whoever opened a game goes to their place in it, or to its controls. */
export function takePlace(code: string, plays: boolean) {
  const pass = passOf(code, "host");
  if (pass) keepPass(code, "host", { ...pass, plays });
  go(plays ? `/${code}` : `/host/${code}`, { replace: true });
}

/** Whoever opened the game plays in it from this device: once the room knows, they go to their place. */
export function willPlay(code: string) {
  const pass = passOf(code, "host");
  if (pass) keepPass(code, "host", { ...pass, plays: true });
}

/** Opens a new room and takes this browser to a place in the game; or, for who just hosts it, to its controls. */
export async function startGame(quizId: string, { replace = false, hosts = false, alone = false, apart = false, battle }: { replace?: boolean; hosts?: boolean; alone?: boolean; apart?: boolean; battle?: Country } = {}) {
  const taste = isRandom(quizId) ? tasteFor(alone) : undefined;
  const { code, token, ...game } = await call<{ code: string; token: string; hosts: boolean }>("POST", "/api/games", { quizId, friends: !hosts && !alone && "unless-aloud", alone, apart, battle, taste });
  const plays = !game.hosts;
  keepPass(code, "host", { token, quizId, plays, alone, by: me.value?.id });
  go(plays ? `/${code}` : `/host/${code}`, { replace });
}
