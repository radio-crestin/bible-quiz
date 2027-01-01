import { useState } from "preact/hooks";
import type { Ladder } from "../shared/rating";
import { Row } from "./online";
import { Dialog, Icon } from "./ui";
import { num, t, unit } from "./words";
import { fill } from "./words-look";

/** Where a player stands among all who play online: between those just above, to be passed, and the one just below. Who passed them in their last game, or was passed, has an arrow. How to rise is behind one button. */
export function Rank({ ladder: { rungs, was, of } }: { ladder: Ladder }) {
  const [asks, setAsks] = useState(false), mine = rungs.findIndex((r) => r.me), now = rungs[mine]?.place ?? 0;
  return (
    <section class="my-rank" aria-label={t.rankTitle}>
      <h2>{t.rankTitle}</h2>
      <p>{was !== undefined && was !== now ? fill(was > now ? t.ladderUp : t.ladderDown, { was, now }) : fill(t.ladderAt, { now, of })}</p>
      <ol class="rows">
        {rungs.map((r, i) => (
          <Row key={r.me ? "me" : `${r.place} ${r.name}`} place={r.place} name={r.me && !r.name ? t.you : r.name} me={r.me} note={r.me && r.name ? t.you : undefined}>
            {r.passed && <span class={`went ${i < mine ? "up" : "down"}`}><Icon name={i < mine ? "up" : "down"} /><span class="spoken">{i < mine ? t.wentPast : t.fellBehind}</span></span>}<span>{num(r.points)}</span><span class="spoken">{unit(r.points, "point")}</span>
          </Row>
        ))}
      </ol>
      <button type="button" class="link" onClick={() => setAsks(true)}>{t.rankUp}</button>
      {asks && (
        <Dialog label={t.rankUp} onClose={() => setAsks(false)}>
          <div class="rank-up">
            <h2>{t.rankUp}</h2>
            <ul>{[[t.rankFirst, t.rankFirstWhy], [t.rankStrong, t.rankStrongWhy], [t.rankBegin, t.rankBeginWhy]].map(([what, why]) => <li key={what}><strong>{what}</strong>{why}</li>)}</ul>
            <a class="btn" href="/play"><Icon name="globe" />{t.playOnline}</a>
          </div>
        </Dialog>
      )}
    </section>
  );
}
