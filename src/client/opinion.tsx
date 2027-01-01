import { useEffect, useMemo, useState } from "preact/hooks";
import { LIMITS } from "../shared/limits";
import type { View } from "../shared/protocol";
import { call } from "./api";
import { passOf } from "./live";
import { useAct } from "./online";
import { ENJOY_MS } from "./pace";
import { useSuspense } from "./reveal";
import { back, useHold } from "./route";
import { Dialog, Icon } from "./ui";
import { t } from "./words";

/** How far this browser is with the two questions, and at the end of which games they came. */
const KEPT = "bq:opinion";
const ASKED = ["liked", "better"] as const;
interface Kept { at: number; games: string[] }
const kept = (): Kept => JSON.parse(localStorage.getItem(KEPT) ?? '{"at":0,"games":[]}');
/** Who answers or passes them over is never asked again. Where the next game came before they could do either, they are asked once more. */
const MOST_GAMES = 2;
const keep = (part: Partial<Kept>) => localStorage.setItem(KEPT, JSON.stringify({ ...kept(), ...part }));

const between = ". ";
const partsOf = (words: string) => words.split(between).map((part) => part.trim().replace(/\.$/, "")).filter(Boolean);

/**
 * After somebody's first game: how it seemed to them, and then what would make it better. The end of the game is theirs first. The questions come in a window once they have stayed a while, or as they leave.
 * `first`: does something that leaves the page, after the questions where they are still to come. `due`: they belong to this end, asked already or not. Nothing that others wait for goes through it.
 */
export function useOpinion(view: View | null) {
  const isOver = view?.phase === "podium" && Boolean(view.me) && !view.me!.watches, game = isOver ? `${view.code}-${view.since}` : "";
  const due = useMemo(() => { const { at, games } = kept(); return game !== "" && at < ASKED.length && (games.includes(game) || games.length < MOST_GAMES); }, [game]);
  const [over, setOver] = useState(""), [open, setOpen] = useState<{ then?: () => void } | null>(null);
  const waits = useSuspense(view), asks = due && over !== game && !waits, isOpen = asks && open !== null;
  const first = (then: () => void) => (asks && !isOpen ? setOpen({ then }) : then());
  useEffect(() => setOpen(null), [game]); // the next game came meanwhile
  useHold(asks && !isOpen, () => setOpen({ then: back }));
  useEffect(() => {
    if (!asks || isOpen) return;
    let stayed = 0;
    const timer = setInterval(() => {
      // Only while the result itself is looked at: not behind another window, nor in a pocket.
      if (document.visibilityState === "hidden" || document.querySelector("dialog[open]") || !document.querySelector("main.finish")) return;
      if ((stayed += STEP_MS) >= ENJOY_MS) setOpen({});
    }, STEP_MS);
    return () => clearInterval(timer);
  }, [asks, isOpen]);
  const close = () => {
    const then = open?.then;
    setOver(game);
    setOpen(null);
    then?.();
  };
  return { due, first, window: isOpen && view && <Opinion view={view} game={game} onClose={close} /> };
}
const STEP_MS = 500, THANKS_MS = 1800;

/** One question at a time. A suggestion writes itself in the field, and a second tap takes it out. Whoever closes the window passes over what is left. */
function Opinion({ view, game, onClose }: { view: View; game: string; onClose: () => void }) {
  const [at, setAt] = useState(() => kept().at), [words, setWords] = useState(""), [thanks, setThanks] = useState(false);
  const { act, busy, failed } = useAct();
  useEffect(() => keep({ games: [...new Set([...kept().games, game])] }), []);
  const close = () => (keep({ at: ASKED.length }), onClose());
  useEffect(() => {
    if (!thanks) return;
    const timer = setTimeout(close, THANKS_MS);
    return () => clearTimeout(timer);
  }, [thanks]);
  const now = ASKED[at] ?? ASKED[0], parts = partsOf(words), last = at === ASKED.length - 1;
  const send = () => act(async () => {
    const pass = passOf(view.code, "player");
    await call("POST", `/api/games/${view.code}/opinion`, { id: pass?.id ?? "", token: pass?.token ?? "", [now]: words });
    keep({ at: at + 1 });
    if (last) return setThanks(true);
    setWords("");
    setAt(at + 1);
  });
  const tap = (one: string) => setWords((parts.includes(one) ? parts.filter((part) => part !== one) : [...parts, one]).join(between).slice(0, LIMITS.opinion));
  const title = now === "liked" ? t.opinionLiked : t.opinionBetter;
  return (
    <Dialog onClose={close} label={title}>
      {thanks ? <p class="opinion-thanks" role="status"><Icon name="check" />{t.opinionThanks}</p> : (
        <form key={now} class="opinion" onSubmit={(e) => (e.preventDefault(), words.trim() && void send())}>
          <h2 id="opinion-asks">{title}</h2>
          <div class="opinion-says" role="group" aria-label={t.opinionIdeas}>
            {(now === "liked" ? [t.likedMuch, t.likedFun, t.likedEasy, t.likedHard] : [t.betterMore, t.betterPictures, t.betterTime, t.betterGames]).map((one) => (
              <button key={one} type="button" class="theme" aria-pressed={parts.includes(one)} onClick={() => tap(one)}>{one}</button>
            ))}
          </div>
          <textarea rows={1} maxLength={LIMITS.opinion} aria-labelledby="opinion-asks" placeholder={t.opinionOwn} value={words} onInput={(e) => setWords(e.currentTarget.value)} />
          {failed && <p class="error" role="alert">{failed}</p>}
          <button type="submit" class="btn" disabled={busy || !words.trim()}>{last ? t.send : t.goNext}</button>
          <button type="button" class="link" disabled={busy} onClick={close}>{t.opinionNo}</button>
          <p class="fine">{t.opinionNoName} <a href="/privacy#opinion" target="_blank">{t.privacy}</a></p>
        </form>
      )}
    </Dialog>
  );
}
