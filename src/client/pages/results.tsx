import { useEffect, useState } from "preact/hooks";
import type { Rung } from "../../shared/rating";
import type { OwnResult, Place, SoloGame } from "../../shared/results";
import type { Text } from "../../shared/text";
import { Failed, call, useWho, wordsOf } from "../api";
import { Window } from "../art";
import { myRank, myResults, removeResults, removeSolo, soloGames, useOnTop } from "../mine";
import { Row, playOnline, useAct } from "../online";
import { Rank } from "../rank";
import { Ask, Icon, Loading, Notice, Page, Words } from "../ui";
import { counted, day, num, place, t, unit } from "../words";
import { fill } from "../words-look";
import { OnTop } from "./me";

/** Loads what a page shows, and again when asked, or when somebody else is signed in (`by`): nobody is left with a list that is not theirs. */
function useLoad<T>(from: () => Promise<T>, by?: string) {
  const [got, setGot] = useState<T | null>(null);
  const [failed, setFailed] = useState("");
  const load = async () => (setFailed(""), await from().then(setGot, (e) => setFailed(wordsOf(e))));
  useEffect(() => void load(), [by]);
  return { got, failed, load };
}

/** A quiz's public leaderboard. */
export function Top({ quizId }: { quizId: string }) {
  const who = useWho();
  const { got, failed, load } = useLoad(async () => {
    const [board, [mine]] = await Promise.all([call<{ title: Text; top: Place[] }>("GET", `/api/quizzes/${quizId}/top`), myResults(quizId)]);
    return { ...board, mine };
  }, who?.id);
  const [removing, setRemoving] = useState(false);
  const { act, busy, failed: notDone } = useAct();
  if (failed) return <Notice title={t.topTitle}><p class="error" role="alert">{failed}</p><button type="button" class="btn big" onClick={load}>{t.again}</button><a class="link" href="/">{t.home}</a></Notice>;
  if (!got) return <Page title={t.topTitle}><Loading /></Page>;
  const { title, top, mine } = got;
  const row = (r: Place, n: number) => <Row key={n} place={n} name={r.name} me={n === mine?.place} note={n === mine?.place ? t.you : undefined}>{num(r.score)}<small>{counted(r.hits, "rightAnswer")}</small>{r.alone && <small>{t.playedAlone}</small>}</Row>;
  return (
    <>
      <Page title={<Words of={title} />} lead={<><strong>{t.topTitle}.</strong> {t.topHint} {t.topHalf}</>} more={<button type="button" class="btn" disabled={busy} onClick={() => act(() => playOnline(quizId))}><Icon name="globe" />{t.playOnline}</button>}>
        {!top.length ? <div class="card nothing"><p>{t.topEmpty}</p></div> : <ol class="rows">{top.map((r, i) => row(r, i + 1))}{mine && mine.place > top.length && row(mine, mine.place)}</ol>}
        {notDone && <p class="error" role="alert">{notDone}</p>}
        {mine && <button type="button" class="btn quiet" disabled={busy} onClick={() => setRemoving(true)}><Icon name="trash" />{t.removeResult}</button>}
      </Page>
      {removing && <Ask question={t.removeResultAsk} yes={t.removeResult} onClose={() => setRemoving(false)} onYes={() => act(async () => (await removeResults(who?.id, quizId), await load()))} />}
    </>
  );
}

/** Everything the leaderboards keep about this browser's player, what their account played alone, and the way to remove each. */
export function MyResults() {
  const onTop = useOnTop(), who = useWho();
  const { got: found, failed, load } = useLoad(() => Promise.all([myResults(), myRank().catch((e) => { if (!(e instanceof Failed) || e.fault !== "signin") throw e; return null; }), call<Rung[]>("GET", "/api/ranking")]), who?.id), [got, ladder, best = []] = found ?? [];
  const [removing, setRemoving] = useState<OwnResult | "all" | null>(null);
  const { act, busy, failed: notDone } = useAct();
  return (
    <>
      <Page title={t.myResults}>
        {who && <section class="card"><OnTop onChange={load} /></section>}
        {ladder && ladder.rungs.length > 0 && <div class="card"><Rank ladder={ladder} /></div>}
        {found && <section class="card best"><h2>{t.topOfAll}</h2>{best.length ? <ol class="rows">{best.slice(0, 10).map((r, i) => <Row key={i} place={r.place} name={r.name}>{num(r.points)}<small>{unit(r.points, "point")}</small></Row>)}</ol> : <p>{t.noRanking}</p>}</section>}
        <header class="own-head"><h2>{t.onBoards}</h2></header>
        {(failed || notDone) && <p class="error" role="alert">{failed || notDone} {failed && <button type="button" class="link" onClick={load}>{t.again}</button>}</p>}
        {!got ? !failed && <Loading /> : !got.length ? <div class="card nothing"><p>{who && onTop === false ? t.topOff : who ? t.noResults : t.noResultsGuest}</p><a class="btn" href="/">{t.pickOne}</a></div> : (
          <>
            <ul class="own">
              {got.map((r) => (
                <li key={`${r.quizId} ${r.until}`} class="card">
                  <a href={`/top/${r.quizId}`}><Window seed={r.quizId} /><span><strong><Words of={r.title} /></strong><small>{r.name}</small><small>{place(r.place)} · {counted(r.score, "point")} · {counted(r.hits, "rightAnswer")}{r.alone && ` · ${t.playedAlone}`}</small><small>{goesOn(r.until)}</small></span></a>
                  <button type="button" class="round" disabled={busy} title={t.removeResult} aria-label={t.removeResult} onClick={() => setRemoving(r)}><Icon name="trash" /></button>
                </li>
              ))}
            </ul>
            <button type="button" class="btn ruby" disabled={busy} onClick={() => setRemoving("all")}><Icon name="trash" />{t.removeAll}</button>
          </>
        )}
        {who !== undefined && <SoloGames key={who?.id} of={who?.id} />}
      </Page>
      {removing && (
        <Ask question={removing === "all" ? t.removeAllAsk : t.removeResultAsk} yes={removing === "all" ? t.removeAll : t.removeResult} onClose={() => setRemoving(null)}
          onYes={() => act(async () => (await removeResults(who?.id, removing === "all" ? undefined : removing.quizId), await load()))} />
      )}
    </>
  );
}

/** The games that the account played alone, the last one first. `of`: the account, if somebody is signed in. */
function SoloGames({ of }: { of?: string }) {
  const { got, failed, load } = useLoad<SoloGame[]>(async () => (of ? soloGames() : []));
  const [removing, setRemoving] = useState<SoloGame | "all" | null>(null);
  const { act, busy, failed: notDone } = useAct();
  const facts = (g: SoloGame) => <span><strong><Words of={g.title} /></strong><small>{counted(g.score, "point")} · {fill(t.placeOf, { n: g.hits, all: g.questions })} {t.hitsRight}</small><small>{day(g.at)}</small></span>;
  return (
    <>
      <header class="own-head"><h2>{t.soloGames}</h2>{of && <p>{t.soloGamesHint}</p>}</header>
      {(failed || notDone) && <p class="error" role="alert">{failed || notDone} {failed && <button type="button" class="link" onClick={load}>{t.again}</button>}</p>}
      {!of ? <div class="card nothing"><p>{t.soloGamesSign}</p><a class="btn" href="/account">{t.signIn}</a></div>
        : !got ? !failed && <Loading /> : !got.length ? <div class="card nothing"><p>{t.soloGamesNone}</p></div> : (
          <>
            <ul class="own">
              {got.map((g) => (
                <li key={g.id} class="card">
                  {g.quizId ? <a href={`/quiz/${g.quizId}`}><Window seed={g.quizId} />{facts(g)}</a> : <div class="own-gone">{facts(g)}</div>}
                  <button type="button" class="round" disabled={busy} title={t.removeGame} aria-label={t.removeGame} onClick={() => setRemoving(g)}><Icon name="trash" /></button>
                </li>
              ))}
            </ul>
            <button type="button" class="btn ruby" disabled={busy} onClick={() => setRemoving("all")}><Icon name="trash" />{t.removeGames}</button>
          </>
        )}
      {removing && (
        <Ask question={removing === "all" ? t.removeGamesAsk : t.removeGameAsk} yes={removing === "all" ? t.removeGames : t.removeGame} onClose={() => setRemoving(null)}
          onYes={() => act(async () => (await removeSolo(of!, removing === "all" ? undefined : removing.id), await load()))} />
      )}
    </>
  );
}
const goesOn = (until: number) => `${t.goesOn} ${day(until)}`;
