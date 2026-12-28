import { useEffect, useState } from "preact/hooks";
import type { OwnResult, Place } from "../../shared/results";
import type { Text } from "../../shared/text";
import { call, wordsOf } from "../api";
import { Window } from "../art";
import { myResults, removeResults } from "../mine";
import { Row, playOnline, useAct } from "../online";
import { Ask, Icon, Loading, Notice, TopBar, Words } from "../ui";
import { counted, day, num, place, t } from "../words";

/** Loads what a page shows, and again when asked. */
function useLoad<T>(from: () => Promise<T>) {
  const [got, setGot] = useState<T | null>(null);
  const [failed, setFailed] = useState("");
  const load = async () => (setFailed(""), await from().then(setGot, (e) => setFailed(wordsOf(e))));
  useEffect(() => void load(), []);
  return { got, failed, load };
}

/** A quiz's public leaderboard. */
export function Top({ quizId }: { quizId: string }) {
  const { got, failed, load } = useLoad(async () => {
    const [board, [mine]] = await Promise.all([call<{ title: Text; top: Place[] }>("GET", `/api/quizzes/${quizId}/top`), myResults(quizId)]);
    return { ...board, mine };
  });
  const [removing, setRemoving] = useState(false);
  const { act, busy, failed: notDone } = useAct();
  if (failed) return <Notice title={t.topTitle}><p class="error" role="alert">{failed}</p><button type="button" class="btn sapphire big" onClick={load}>{t.again}</button><a class="link" href="/">{t.home}</a></Notice>;
  if (!got) return <><TopBar /><Loading /></>;
  const { title, top, mine } = got;
  const row = (r: Place, n: number) => <Row key={n} place={n} name={r.name} me={n === mine?.place} note={n === mine?.place ? t.you : undefined}>{num(r.score)}<small>{counted(r.hits, "rightAnswer")}</small></Row>;
  return (
    <>
      <TopBar />
      <main class="top-page">
        <p class="pill">{t.topTitle}</p>
        <h1><Words of={title} /></h1>
        <p class="fine">{t.topHint}</p>
        {!top.length ? <p>{t.topEmpty}</p> : <ol class="rows">{top.map((r, i) => row(r, i + 1))}{mine && mine.place > top.length && row(mine, mine.place)}</ol>}
        {notDone && <p class="error" role="alert">{notDone}</p>}
        <button type="button" class="btn amber big" disabled={busy} onClick={() => act(() => playOnline(quizId))}><Icon name="globe" />{t.playOnline}</button>
        {mine && <button type="button" class="btn quiet" disabled={busy} onClick={() => setRemoving(true)}><Icon name="trash" />{t.removeResult}</button>}
        <a class="link" href="/results">{t.myResults}</a>
      </main>
      {removing && <Ask question={t.removeResultAsk} yes={t.removeResult} onClose={() => setRemoving(false)} onYes={() => act(async () => (await removeResults(quizId), await load()))} />}
    </>
  );
}

/** Everything the leaderboards keep about this browser's player, and the way to remove it. */
export function MyResults() {
  const { got, failed, load } = useLoad(() => myResults());
  const [removing, setRemoving] = useState<OwnResult | "all" | null>(null);
  const { act, busy, failed: notDone } = useAct();
  return (
    <>
      <TopBar />
      <main class="top-page">
        <h1>{t.myResults}</h1>
        {got && got.length > 0 && <p class="fine">{t.myResultsHint}</p>}
        {(failed || notDone) && <p class="error" role="alert">{failed || notDone} {failed && <button type="button" class="link" onClick={load}>{t.again}</button>}</p>}
        {!got ? !failed && <Loading /> : !got.length ? <p>{t.noResults}</p> : (
          <>
            <ul class="own">
              {got.map((r) => (
                <li key={r.quizId} class="card">
                  <a href={`/top/${r.quizId}`}><Window seed={r.quizId} wide /><span><strong><Words of={r.title} /></strong><small>{r.name}</small><small>{place(r.place)} · {counted(r.score, "point")} · {counted(r.hits, "rightAnswer")}</small><small>{goesOn(r.until)}</small></span></a>
                  <button type="button" class="round" disabled={busy} title={t.removeResult} aria-label={t.removeResult} onClick={() => setRemoving(r)}><Icon name="trash" /></button>
                </li>
              ))}
            </ul>
            <button type="button" class="btn ruby" disabled={busy} onClick={() => setRemoving("all")}><Icon name="trash" />{t.removeAll}</button>
          </>
        )}
        <a class="link" href="/">{t.home}</a>
      </main>
      {removing && (
        <Ask question={removing === "all" ? t.removeAllAsk : t.removeResultAsk} yes={removing === "all" ? t.removeAll : t.removeResult} onClose={() => setRemoving(null)}
          onYes={() => act(async () => (await removeResults(removing === "all" ? undefined : removing.quizId), await load()))} />
      )}
    </>
  );
}
const goesOn = (until: number) => `${t.goesOn} ${day(until)}`;
