import { useEffect, useState } from "preact/hooks";
import { LIMITS } from "../shared/limits";
import type { View } from "../shared/protocol";
import { call } from "./api";
import { passOf } from "./live";
import { useAct } from "./online";
import { Icon } from "./ui";
import { t } from "./words";

/** How far this browser is with the two questions, and at the end of which games they came. */
const KEPT = "bq:opinion";
const ASKED = ["liked", "better"] as const;
interface Kept { at: number; games: string[] }
const kept = (): Kept => JSON.parse(localStorage.getItem(KEPT) ?? '{"at":0,"games":[]}');
/** Who answers or passes them over is never asked again. Where the next game came before they could do either, they are asked once more. */
const MOST_GAMES = 2;

const between = ". ";
const partsOf = (words: string) => words.split(between).map((part) => part.trim().replace(/\.$/, "")).filter(Boolean);

/** After somebody's first game, under its result: how it seemed to them, and then what would make it better. A suggestion writes itself in the field, and a second tap takes it out. */
export function Opinion({ view }: { view: View }) {
  const game = `${view.code}-${view.since}`;
  const [at, setAt] = useState(() => { const { at, games } = kept(); return at < ASKED.length && (games.includes(game) || games.length < MOST_GAMES) ? at : null; });
  const [words, setWords] = useState(""), [thanks, setThanks] = useState(false);
  const { act, busy, failed } = useAct();
  const keep = (part: Partial<Kept>) => localStorage.setItem(KEPT, JSON.stringify({ ...kept(), ...part }));
  useEffect(() => void (at !== null && keep({ games: [...new Set([...kept().games, game])] })), []);
  if (at === null) return null;
  if (thanks) return <section class="card opinion" role="status"><p class="opinion-thanks"><Icon name="check" />{t.opinionThanks}</p></section>;
  const now = ASKED[at]!, parts = partsOf(words), last = at === ASKED.length - 1;
  const send = () => act(async () => {
    const pass = passOf(view.code, "player");
    await call("POST", `/api/games/${view.code}/opinion`, { id: pass?.id ?? "", token: pass?.token ?? "", [now]: words });
    keep({ at: at + 1 });
    setWords("");
    if (last) setThanks(true);
    else setAt(at + 1);
  });
  const tap = (one: string) => setWords((parts.includes(one) ? parts.filter((part) => part !== one) : [...parts, one]).join(between).slice(0, LIMITS.opinion));
  return (
    <form key={now} class={`card opinion ${words ? "begun" : ""}`} onSubmit={(e) => (e.preventDefault(), words.trim() && void send())}>
      <h2 id="opinion-asks">{now === "liked" ? t.opinionLiked : t.opinionBetter}</h2>
      <div class="opinion-says" role="group" aria-label={t.opinionIdeas}>
        {(now === "liked" ? [t.likedMuch, t.likedFun, t.likedEasy, t.likedHard] : [t.betterMore, t.betterPictures, t.betterTime, t.betterGames]).map((one) => (
          <button key={one} type="button" class="theme" aria-pressed={parts.includes(one)} onClick={() => tap(one)}>{one}</button>
        ))}
      </div>
      <textarea rows={1} maxLength={LIMITS.opinion} aria-labelledby="opinion-asks" placeholder={t.opinionOwn} value={words} onInput={(e) => setWords(e.currentTarget.value)} />
      {failed && <p class="error" role="alert">{failed}</p>}
      <div class="opinion-end">
        <button type="button" class="link" disabled={busy} onClick={() => (keep({ at: ASKED.length }), setAt(null))}>{t.opinionNo}</button>
        <button type="submit" class="btn small quiet" disabled={busy || !words.trim()}>{last ? t.send : t.goNext}</button>
      </div>
      <p class="fine">{t.opinionNoName} <a href="/privacy#opinion">{t.privacy}</a></p>
    </form>
  );
}
