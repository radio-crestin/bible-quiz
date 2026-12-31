import { useEffect, useState } from "preact/hooks";
import { nameOf } from "../shared/names";
import type { View } from "../shared/protocol";
import { isRandom } from "../shared/random";
import { type OwnResult, countedAlone } from "../shared/results";
import { call, quizzes, useWho, wordsOf } from "./api";
import { passOf } from "./live";
import { keepName, keepTopName, myResults, onTopNow, setOnTop, soloGames, topName, useName, useOnTop } from "./mine";
import { useAct } from "./online";
import { Dialog, Icon, NameField } from "./ui";
import { counted, num, place, t } from "./words";
import { fill } from "./words-look";

/** The last game that was kept, with which account, and the last one put on the leaderboard: what its player deleted since then does not come back with this page. */
const DONE = "bq:solo";
interface Done { kept?: string; ranked?: string }
const done = (): Done => JSON.parse(localStorage.getItem(DONE) ?? "{}");
const mark = (what: Done) => localStorage.setItem(DONE, JSON.stringify({ ...done(), ...what }));

/** Keeps a finished game played alone with the account, as soon as there is one: also after signing in on its last page. `on`: the game was played alone. */
export function useKept(view: View, on: boolean) {
  const who = useWho(), game = `${view.code}-${view.since}`, [kept, setKept] = useState<boolean | null>(null), [failed, setFailed] = useState("");
  const keep = async () => {
    if (!on || !who) return;
    setFailed("");
    try {
      const before = done().kept === `${game} ${who.id}`;
      const is = before ? (await soloGames()).some(({ id }) => id === game) : (await call<{ kept: boolean }>("POST", `/api/games/${view.code}/keep`, passOf(view.code, "player"))).kept;
      if (is) mark({ kept: `${game} ${who.id}` });
      setKept(is);
    } catch (e) {
      setFailed(wordsOf(e));
    }
  };
  useEffect(() => void (setKept(null), keep()), [who?.id, game]);
  return { who, kept, failed, keep };
}

/** At the end of a game played alone: that it is kept, or how to keep it, and its place on the leaderboard. All of it can be left alone. */
export function SoloEnd({ view, score, kept: { who, kept, failed, keep }, onSign }: { view: View; score: number; kept: ReturnType<typeof useKept>; onSign: () => void }) {
  if (who === undefined) return null;
  return (
    <section class="card solo-end pop">
      {who === null ? <><h2>{t.soloAsk}</h2><p>{t.soloAskHint}</p><button type="button" class="btn" onClick={onSign}>{t.signIn}</button></>
        : failed ? <p class="error" role="alert">{failed} <button type="button" class="link" onClick={() => void keep()}>{t.again}</button></p>
        : kept ? <p role="status"><Icon name="check" /> {t.soloKept} <a class="link" href="/results">{t.myResults}</a></p> : null}
      {score > 0 && view.quizId && !isRandom(view.quizId) && <Ranked key={who?.id} view={view} quizId={view.quizId} score={score} signedIn={who !== null} />}
    </section>
  );
}

/** Its place on the quiz's leaderboard, or the way there. Whoever said yes, and chose a name for it with this account, is put there at once, under that name; anybody else is asked, and sees the name first. */
function Ranked({ view, quizId, score, signedIn }: { view: View; quizId: string; score: number; signedIn: boolean }) {
  const onTop = useOnTop(), game = `${view.code}-${view.since}`;
  const [open, setOpen] = useState(false); // a quiz that is not public has no leaderboard
  const [mine, setMine] = useState<OwnResult | null>(null);
  const [asks, setAsks] = useState(false);
  const { act, busy, failed, fault } = useAct();
  const look = async () => setMine((await myResults(quizId))[0] ?? null);
  const rank = async (name: string) => {
    await call("POST", `/api/games/${view.code}/top`, { ...passOf(view.code, "player"), name });
    mark({ ranked: game });
    keepTopName(name);
    await look();
  };
  useEffect(() => void act(async () => {
    if (!(await quizzes.some([quizId])).length) return;
    const name = topName();
    if (done().ranked === game) await look();
    else if (signedIn && name && (await onTopNow())) await rank(name); // a yes from before is only used while it still stands
    setOpen(true);
  }), []);
  if (!open && !failed) return null;
  const yes = (name: string) => act(async () => {
    if (!onTop) await setOnTop(true);
    keepName(name);
    await rank(name);
    setAsks(false);
  });
  const no = () => act(async () => (await setOnTop(false), setAsks(false)));
  return (
    <div>
      {mine ? <p><Icon name="cup" /> <strong>{place(mine.place)}</strong> {fill(t.soloPlace, { name: mine.name, points: counted(mine.score, "point") })} <a class="link" href={`/top/${quizId}`}>{t.topTitle}</a></p>
        : onTop === false ? <p>{t.topOff} <button type="button" class="link" onClick={() => setAsks(true)}>{t.change}</button></p>
        : open && <button type="button" class="btn quiet" disabled={busy || onTop === undefined} onClick={() => setAsks(true)}>{t.soloTop}</button>}
      {(mine || onTop !== false) && <p class="fine">{fill(t.soloHalf, { half: num(countedAlone(score)), all: num(score) })}</p>}
      {failed && !asks && <p class="error" role="alert">{failed}</p>}
      {asks && <AskName busy={busy} failed={fault === "taken" ? t.nameTaken : failed} onYes={yes} onNo={no} onClose={() => setAsks(false)} />}
    </div>
  );
}

/** The question that comes before an online game (Entry in pages/together.tsx), with the name in it: nobody typed one to play alone. */
function AskName({ busy, failed, onYes, onNo, onClose }: { busy: boolean; failed: string; onYes: (name: string) => void; onNo: () => void; onClose: () => void }) {
  const [typed, setTyped] = useName(topName() ?? ""), name = nameOf(typed);
  return (
    <Dialog onClose={onClose} label={t.askTop}>
      <form class="join" onSubmit={(e) => (e.preventDefault(), name && !busy && onYes(name))}>
        <h1>{t.askTop}</h1>
        <label for="name">{t.yourName}</label>
        <NameField name={typed} onName={setTyped} wrong={failed} />
        <ul class="kept">{[t.topSees, t.topHalf, t.topKeeps, t.topRemove].map((fact) => <li key={fact}><Icon name="check" /><span>{fact}</span></li>)}</ul>
        <div class="pair">
          <button type="submit" class="btn quiet big" disabled={busy || !name}>{t.topYes}</button>
          <button type="button" class="btn quiet big" disabled={busy} onClick={onNo}>{t.topNo}</button>
        </div>
      </form>
    </Dialog>
  );
}
