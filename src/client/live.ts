import { useEffect, useRef, useState } from "preact/hooks";
import { icons } from "./art";
import { heldUntil } from "./pace";
import { tell as tellStep } from "./steps";
import { useStore } from "./store";
import { lang, speakAs, speakOwn } from "./words";
import type { Question } from "../shared/quiz";
import { stepOf } from "../shared/steps";
import { CLOSED, type Chosen, type Places, type Refusal, type Role, type ToClient, type ToServer, type View, ownWay } from "../shared/protocol";

export type Link = "joining" | "live" | "lost" | "gone" | "removed" | "elsewhere";
const FOR_GOOD: Record<number, Link> = { [CLOSED.gone]: "gone", [CLOSED.removed]: "removed", [CLOSED.elsewhere]: "elsewhere" };
const BEAT_MS = 10_000;
/** So long a connection may take to open. One that was led to a server that has just failed would wait for minutes. */
const OPEN_MS = 8000;

/** What this browser keeps of a game, so that a reload or a lost connection comes back as the same person. */
interface Pass { id?: string; token: string; quizId?: string; /** Whoever opened the game plays in it, too. */ plays?: boolean; alone?: boolean; /** The account that started the game, if any. */ by?: string }
const key = (code: string, as: "host" | "player") => `bq:${as}:${code}`;
export const passOf = (code: string, as: "host" | "player"): Pass | null => JSON.parse(localStorage.getItem(key(code, as)) ?? "null");
export const keepPass = (code: string, as: "host" | "player", pass: Pass) => localStorage.setItem(key(code, as), JSON.stringify(pass));
/** The games this browser is in, by their codes. */
export const passes = () => Object.keys(localStorage).flatMap((k) => {
  const [, as, code] = /^bq:(host|player):(\d{6})$/.exec(k) ?? [];
  if (!code) return [];
  const { plays = false, alone = false } = passOf(code, "host") ?? {};
  return plays && as === "player" ? [] : [{ as: as as "host" | "player", code, plays, alone }]; // who opened a game to play in it has two
});
export const dropPass = (code: string, as: "host" | "player") => localStorage.removeItem(key(code, as));
/** The games taken off this browser's list: one of the account's own would else come back to it, as the server still has it. */
const LEFT = "bq:left";
export const leftGames = (): string[] => JSON.parse(localStorage.getItem(LEFT) ?? "[]");
export const leaveOut = (code: string) => localStorage.setItem(LEFT, JSON.stringify([...leftGames().filter((c) => c !== code), code].slice(-20)));
/** This browser is in that game no more, neither as a player nor as whoever opened it. The game itself goes on. */
export const dropGame = (code: string) => (dropPass(code, "host"), dropPass(code, "player"));

/** The server's clock: every screen counts by it, whatever this device thinks the time is. Alone it stands still while nobody looks, or while a window has their whole attention, from `frozen` until the server says that the game goes on. */
let offset = 0, frozen = 0;
export const serverNow = () => frozen || Date.now() + offset;
export const isFrozen = () => frozen > 0;
const isHidden = () => document.visibilityState === "hidden";

export interface Live {
  view: View | null;
  link: Link;
  refused: Refusal | null;
  chosen: Chosen | null; // who chose what, once this player asked
  places: Places | null; // and the leaderboard
  warmUps: Question[] | null; // and the warm-up questions, in the lobby
  say(message: ToServer): void;
  stand(still: boolean): void; // alone: a window is open for which the game and its clock wait, as they do while the page is hidden
  retry(): void;
}

export function useLive(code: string, role: Role): Live {
  const [view, setView] = useState<View | null>(null);
  const [link, setLink] = useState<Link>("joining");
  const [refused, setRefused] = useState<Refusal | null>(null);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [places, setPlaces] = useState<Places | null>(null);
  const [warmUps, setWarmUps] = useState<Question[] | null>(null);
  const [round, setRound] = useState(0);
  const socket = useRef<WebSocket | null>(null), goodbye = useRef(false);
  const still = useRef(false), stands = useRef(() => {});

  useEffect(() => {
    let over = false;
    let tries = 0;
    let patience = OPEN_MS;
    let again: ReturnType<typeof setTimeout> | undefined;
    let beat: ReturnType<typeof setInterval> | undefined;
    let heard = 0;
    let best = Infinity;
    let seen: View | null = null;
    let joined = false;
    let spoken: string | undefined;
    const as = role === "player" ? "player" : "host";
    const isAway = () => isHidden() || still.current;

    const open = () => {
      clearTimeout(again);
      const ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}${ownWay(`/api/games/${code}/ws`)}`);
      socket.current = ws;
      const tell = (m: ToServer) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m));
      setTimeout(() => {
        if (ws.readyState !== WebSocket.CONNECTING) return;
        patience = Math.min(patience * 2, 4 * OPEN_MS); // it may be a slow network, or very many at the site's door, where whoever tries again is the last in line
        lost(ws);
      }, patience);
      ws.onopen = () => {
        patience = OPEN_MS;
        heard = Date.now();
        best = Infinity;
        const pass = passOf(code, as);
        // Among friends the one who opened the game plays too: their phone has both passes.
        tell({ t: "hello", role, id: pass?.id, token: pass?.token, host: role === "player" ? passOf(code, "host")?.token : undefined, lang: lang.value, away: isAway() || undefined });
        for (let i = 0; i < 4; i++) setTimeout(() => tell({ t: "clock", c: Date.now() }), i * 250);
        beat = setInterval(() => {
          if (Date.now() - heard > BEAT_MS * 2) return lost(ws);
          if (ws.readyState === WebSocket.OPEN) ws.send("ping");
        }, BEAT_MS);
      };
      ws.onmessage = ({ data }) => {
        heard = Date.now();
        if (data === "pong") return;
        const m = JSON.parse(data) as ToClient;
        if (m.t === "clock") {
          // The quickest answer tells the time best.
          const trip = Date.now() - m.c;
          if (trip < best) [best, offset] = [trip, m.s - (m.c + trip / 2)];
        } else if (m.t === "view") {
          if (best === Infinity) offset = m.now - Date.now();
          tries = 0;
          icons.set(m.icons ?? false);
          if (m.lang && m.lang !== spoken) speakAs((spoken = m.lang)); // told in every view: only a new one changes the page
          const step = stepOf(seen, m, joined);
          if (joined) tellStep({ step: "game joined", way: m.way });
          if (step) tellStep({ step, way: m.way });
          joined = false;
          if (m.frozen || !isAway()) frozen = m.frozen ?? 0;
          if (m.phase !== "reveal" && m.phase !== "board") setChosen(null); // the next game in this room has a question with the same number
          setView((seen = m));
          setLink("live");
        } else if (m.t === "tally") setView((v) => v && { ...v, players: m.players, answered: m.answered });
        else if (m.t === "paused") setView((v) => v && { ...v, paused: m });
        else if (m.t === "chosen") setChosen(m);
        else if (m.t === "places") setPlaces(m);
        else if (m.t === "joined") {
          joined = true; // the picture that comes next says which game it is
          keepPass(code, "player", { id: m.id, token: m.token });
          setRefused(null);
        } else if (m.t === "warmUp") setWarmUps(m.questions);
        else setRefused(m.why);
      };
      ws.onclose = ({ code: why }) => {
        if (socket.current !== ws) return;
        const last = FOR_GOOD[why];
        if (!last) return lost(ws);
        over = true;
        clearInterval(beat);
        // Over for good; but a player may still report a question of it, and shows with this that they played.
        if (last === "removed" || (last === "gone" && as === "host")) dropPass(code, as);
        setLink(last);
      };
    };
    const lost = (ws: WebSocket) => {
      if (over || socket.current !== ws) return;
      socket.current = null;
      clearInterval(beat);
      ws.close();
      setLink("lost");
      again = setTimeout(open, Math.min(400 * 2 ** tries++, 5000) * (0.7 + Math.random() * 0.6));
    };
    // A phone that wakes up, or finds its network again, does not wait for the next try.
    // Looking away pauses its player, and coming back ends that, but not while a window is open for which the game waits.
    const look = () => {
      const ws = socket.current, away = isAway();
      if (ws?.readyState === WebSocket.OPEN && role === "player") ws.send(JSON.stringify({ t: "away", on: away } satisfies ToServer));
      if (away && seen?.way === "alone" && seen.phase !== "podium") frozen ||= serverNow();
    };
    stands.current = () => over || look();
    const wake = () => {
      if (over) return;
      look();
      if (isHidden()) return;
      const ws = socket.current;
      if (!ws) return open();
      if (ws.readyState !== WebSocket.OPEN) return;
      const asked = Date.now();
      ws.send("ping");
      setTimeout(() => heard < asked && lost(ws), 2500);
    };
    open();
    addEventListener("online", wake);
    addEventListener("focus", wake); // some browsers say only this when they come back
    document.addEventListener("visibilitychange", wake);
    return () => {
      over = true;
      frozen = 0;
      clearTimeout(again);
      clearInterval(beat);
      removeEventListener("online", wake);
      removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
      const ws = socket.current;
      socket.current = null;
      // Whoever goes away from a lobby on their phone has left it: nobody waits for them.
      if (ws?.readyState === WebSocket.OPEN && seen?.me && seen.phase === "lobby") {
        ws.send(JSON.stringify({ t: "leave" } satisfies ToServer));
        dropPass(code, as);
        goodbye.current = true;
      }
      // The server takes no word any more from whoever has hung up, not even one that came just before: the last one is given its time.
      if (goodbye.current) setTimeout(() => ws?.close(), 250);
      else ws?.close();
      goodbye.current = false;
    };
  }, [code, role, round]);

  useEffect(() => speakOwn, []);
  // A question is open for as long as its words take in the languages on the screens.
  const shown = useStore(lang), told = useRef(shown);
  useEffect(() => {
    if (told.current === shown) return;
    told.current = shown;
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify({ t: "lang", lang: shown } satisfies ToServer));
  }, [shown]);

  return {
    view, link, refused, chosen, places, warmUps,
    say: (m) => {
      if (["join", "create", "ask", "enter"].includes(m.t)) setRefused(null);
      if (m.t === "gone" || m.t === "end") goodbye.current = true;
      if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(m));
    },
    stand: (on) => {
      if (still.current === on) return;
      still.current = on;
      stands.current();
    },
    retry: () => {
      setRefused(null);
      setLink("joining");
      setRound((n) => n + 1);
    },
  };
}

/** Where there is a big screen, the right answer waits a breath after the last answer, there and on every phone alike. */
export const useHeld = (view: Pick<View, "phase" | "since" | "screens">) => useLeft(heldUntil(view), 50) > 0;

/** Draws again as time passes, until the server's clock reaches `until`; gives the time left in ms. */
export function useLeft(until: number, every = 100): number {
  const [, draw] = useState(0);
  const left = Math.max(0, until - serverNow());
  useEffect(() => {
    if (until <= serverNow()) return;
    const timer = setInterval(() => {
      draw((n) => n + 1);
      if (until <= serverNow()) clearInterval(timer);
    }, every);
    const end = setTimeout(() => draw((n) => n + 1), until - serverNow() + 1); // that moment itself is not missed, however seldom it draws
    return () => (clearInterval(timer), clearTimeout(end));
  }, [until, every]);
  return left;
}

/** The seconds left until then by the server's clock, each drawn once, as it comes: a screen with a countdown has nothing to do in between. */
export function useSeconds(until: number): number {
  const [, draw] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const next = () => { const left = until - serverNow(); if (left > 0) timer = setTimeout(() => (draw((n) => n + 1), next()), (left % 1000 || 1000) + 1); };
    next();
    return () => clearTimeout(timer);
  }, [until]);
  return Math.ceil(Math.max(0, until - serverNow()) / 1000);
}

/** Keeps the screen lit while a game is on, where the browser can. */
export function useAwake() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const ask = async () => {
      if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
      lock = (await navigator.wakeLock?.request("screen").catch(() => null)) ?? null;
      if (over) void lock?.release();
    };
    void ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      over = true;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release();
    };
  }, []);
}
