import { useEffect, useState } from "preact/hooks";
import { nameOf } from "../shared/names";
import type { View } from "../shared/protocol";
import { isRandom } from "../shared/random";
import { type OwnResult, type Standing, countedAlone } from "../shared/results";
import { Failed, type Me, call, me, quizzes, useWho, wordsOf } from "./api";
import { passOf } from "./live";
import { keepName, myRank, myResults, onTopNow, setOnTop, soloGames, useName, useOnTop } from "./mine";
import { playOnline, useAct } from "./online";
import { Icon, NameField, NameOnTop } from "./ui";
import { counted, num, place, t } from "./words";
import { fill } from "./words-look";

/** The last game that was kept, with which account, and the last one put on the leaderboard: what its player deleted since then does not come back with this page. */
const DONE = "bq:solo";
interface Done { kept?: string; ranked?: string }
const done = (): Done => JSON.parse(localStorage.getItem(DONE) ?? "{}");
const mark = (what: Done) => localStorage.setItem(DONE, JSON.stringify({ ...done(), ...what }));
const isMissing = (error: unknown) => error instanceof Failed && error.fault === "missing";
/** Which game, and with whom. */
const by = (view: View, who: Me) => `${view.code}-${view.since} ${who.id}`;

/** Keeps a finished game played alone with the account, as soon as there is one: also after signing in on its last page. */
export function useKept(view: View) {
  const who = useWho(), [kept, setKept] = useState<boolean | null>(null), [failed, setFailed] = useState("");
  const keep = async () => {
    if (view.way !== "alone" || !who) return;
    setFailed("");
    try {
      const game = by(view, who);
      if (done().kept === game) return setKept((await soloGames()).some(({ id }) => game.startsWith(`${id} `)));
      await call("POST", `/api/games/${view.code}/keep`, passOf(view.code, "player"));
      mark({ kept: game });
      setKept(true);
    } catch (e) {
      if (!isMissing(e)) setFailed(wordsOf(e)); // it counts for somebody else already, or its room is gone
    }
  };
  useEffect(() => void (setKept(null), keep()), [who?.id, view.since]);
  return { who, kept, failed, keep };
}

/** Whether the quiz has a leaderboard; null until that is known. */
function useBoard(quizId: string | undefined) {
  const [has, setHas] = useState<boolean | null>(null);
  useEffect(() => void (quizId && !isRandom(quizId) ? quizzes.some([quizId]).then((some) => some.length > 0, () => false) : Promise.resolve(false)).then(setHas), [quizId]);
  return has;
}

/** At the end of a game played alone or online: one offer to whoever has no account; else that it is kept, and their places. It lies under the buttons, so that nothing moves away from the finger. */
export function EndCard({ view, score, kept: { who, kept, failed, keep }, onSign }: { view: View; score: number; kept: ReturnType<typeof useKept>; onSign: (ranked: boolean) => void }) {
  const alone = view.way === "alone", board = useBoard(view.quizId), counts = board === true && score > 0;
  if (who === undefined || board === null || (!alone && !board) || (!alone && !who && !score)) return null;
  if (!who) return (
    <section class="card end-card pop">
      <h2>{t.scoreAsk}</h2>
      <p>{counts ? t.endOffer : t.endOfferKept}</p>
      <button type="button" class="btn" onClick={() => onSign(counts)}>{t.signIn}</button>
      {counts && alone && <p class="fine">{fill(t.soloHalf, { half: num(countedAlone(score)), all: num(score) })}</p>}
    </section>
  );
  return (
    <section class="card end-card pop">
      {failed ? <p class="error" role="alert">{failed} <button type="button" class="link" onClick={() => void keep()}>{t.again}</button></p>
        : kept && <p role="status"><Icon name="check" /> {t.soloKept} <a class="link" href="/results">{t.myResults}</a></p>}
      <Ranked key={who.id} view={view} who={who} board={board} score={score} />
    </section>
  );
}

/** Puts the game on the quiz's leaderboard, and says where its player stands there and among all. Whoever's name never stood beside the words that it is shown there sees it so first; whoever took themselves off sees only the way back. */
function Ranked({ view, who, board, score }: { view: View; who: Me; board: boolean; score: number }) {
  const alone = view.way === "alone", quizId = view.quizId!, onTop = useOnTop();
  const [mine, setMine] = useState<OwnResult | null>(null), [all, setAll] = useState<Standing | null>(null), [names, setNames] = useState(false);
  const [typed, setTyped] = useName(who.name), name = nameOf(typed);
  const { act, busy, failed } = useAct();
  const rank = async (name?: string) => {
    const game = by(view, who);
    if (board && score > 0 && done().ranked !== game) {
      await call("POST", `/api/games/${view.code}/top`, { ...passOf(view.code, "player"), name }).catch((e) => { if (!isMissing(e)) throw e; }); // its room is gone: what is there already stays
      mark({ ranked: game });
      if (name) {
        keepName(name);
        me.set({ ...me.value!, topName: name, name: me.value!.name || name });
      }
      setNames(false);
    }
    const [[own], total] = await Promise.all([board ? myResults(quizId) : [], myRank()]);
    setMine(own ?? null);
    setAll(total);
  };
  /** A yes from before is only used while it still stands. */
  const start = async () => {
    if (!(await onTopNow())) return;
    if (me.value?.topName) await rank();
    else setNames(board && score > 0);
  };
  useEffect(() => void act(start), []);
  if (onTop === false) return <div><p>{t.topOff}</p><button type="button" class="btn quiet" disabled={busy} onClick={() => act(async () => (await setOnTop(true), await start()))}>{t.topBack}</button>{failed && <p class="error" role="alert">{failed}</p>}</div>;
  if (names) return (
    <form class="join" onSubmit={(e) => (e.preventDefault(), name && act(() => rank(name)))}>
      <label for="name">{t.yourName}</label>
      <NameField name={typed} onName={setTyped} wrong={failed} />
      <NameOnTop />
      <button type="submit" class="btn" disabled={busy || !name}>{t.nicknameDone}</button>
      <button type="button" class="link" disabled={busy} onClick={() => act(() => setOnTop(false))}>{t.topNotMe}</button>
    </form>
  );
  if (!mine && !all) return failed ? <p class="error" role="alert">{failed} <button type="button" class="link" onClick={() => act(start)}>{t.again}</button></p> : null;
  return (
    <div>
      <dl class="ranks">
        {mine && <div><dt>{t.rankHere}</dt><dd>{place(mine.place)}</dd><dd><small>{counted(mine.score, "point")}</small></dd></div>}
        {all && <div><dt>{t.rankAll}</dt><dd>{place(all.place)}</dd><dd><small>{fill(t.rankOf, { all: num(all.of) })}</small></dd></div>}
      </dl>
      {mine && <p>{fill(t.rankAs, { name: mine.name })} <a class="link" href={`/top/${quizId}`}>{t.seeBoard}</a></p>}
      {alone && <p class="fine">{board && score > 0 && `${fill(t.soloHalf, { half: num(countedAlone(score)), all: num(score) })} `}{t.rankMore}</p>}
      {alone && board && <button type="button" class="btn quiet" disabled={busy} onClick={() => act(() => playOnline(quizId))}><Icon name="globe" />{t.playOnline}</button>}
      {failed && <p class="error" role="alert">{failed}</p>}
    </div>
  );
}
