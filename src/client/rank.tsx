import { useState } from "preact/hooks";
import type { Rung } from "../shared/results";
import { Row, playOnline, useAct } from "./online";
import { Dialog, Icon } from "./ui";
import { num, t, unit } from "./words";

/** The one place a player sees of theirs: among everybody, between who is just above, to be passed, and who is just below. How to rise is behind one button. `quizId`: the quiz to play online for more points; without it, any. */
export function Rank({ rungs, quizId }: { rungs: Rung[]; quizId?: string }) {
  const [asks, setAsks] = useState(false), { act, busy, failed } = useAct();
  return (
    <section class="my-rank" aria-label={t.rankTitle}>
      <h2>{t.rankTitle}</h2>
      <ol class="rows">{rungs.map((r) => <Row key={r.me ? "me" : `${r.place} ${r.name}`} place={r.place} name={r.name} me={r.me} note={r.me ? t.you : undefined}>{num(r.points)}<small>{unit(r.points, "point")}</small></Row>)}</ol>
      <button type="button" class="btn quiet" onClick={() => setAsks(true)}>{t.rankUp}</button>
      {asks && (
        <Dialog label={t.rankUp} onClose={() => setAsks(false)}>
          <div class="rank-up">
            <h2>{t.rankUp}</h2>
            <ul>{[[t.rankFast, t.rankFastWhy], [t.rankOnline, t.rankOnlineWhy], [t.rankMany, t.rankManyWhy]].map(([what, why]) => <li key={what}><strong>{what}</strong>{why}</li>)}</ul>
            {quizId ? <button type="button" class="btn" disabled={busy} onClick={() => act(() => playOnline(quizId))}><Icon name="globe" />{t.playOnline}</button> : <a class="btn" href="/">{t.pickOne}</a>}
            {failed && <p class="error" role="alert">{failed}</p>}
          </div>
        </Dialog>
      )}
    </section>
  );
}
