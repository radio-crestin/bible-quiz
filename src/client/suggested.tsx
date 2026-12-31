import { useEffect, useRef, useState } from "preact/hooks";
import type { View } from "../shared/protocol";
import { changeGame } from "./api";
import { Window } from "./art";
import type { Live } from "./live";
import { useAct } from "./online";
import { Icon, Words } from "./ui";
import { counted, num, t } from "./words";
import { fill } from "./words-look";

/** A suggestion comes or goes above what the host is about to press: a press that soon after was meant for what lay there before. */
const MOVED_MS = 500;
/** Whether what is suggested changed just now, and so what lies where. */
export function useMoved(view: View): () => boolean {
  const ids = view.suggested?.map((one) => one.id).join() ?? "", last = useRef({ ids, at: -Infinity });
  if (last.current.ids !== ids) last.current = { ids, at: performance.now() };
  return () => performance.now() - last.current.at < MOVED_MS;
}

const more = (n = 0) => n > 0 && <p class="more-suggested">{n === 1 ? t.suggestedOneMore : fill(t.suggestedMore, { n: num(n) })}</p>;
const who = ({ names, votes }: { names: string[]; votes: number }) => names.join(", ") + (votes > names.length ? ` +${num(votes - names.length)}` : "");

/** At the end of a game that has a host: what the players would like next. The host's press takes everyone there; a player's says that they want it too, or not any more. */
export function Suggestions({ view, chooses, say }: { view: View; chooses: boolean; say: Live["say"] }) {
  const { act, busy, failed } = useAct();
  const moved = useMoved(view);
  const title = useRef<HTMLHeadingElement>(null), any = Boolean(view.suggested), [below, setBelow] = useState(false);
  useEffect(() => {
    if (!any) return setBelow(false);
    const seen = new IntersectionObserver(([one]) => setBelow(!one!.isIntersecting && one!.boundingClientRect.top > 0), { threshold: 1 });
    seen.observe(title.current!);
    return () => seen.disconnect();
  }, [any]);
  if (!view.suggested) return null;
  const mine = view.me?.wants;
  const press = (id: string) => (chooses ? moved() || void act(() => changeGame(view.code, id)) : say({ t: "suggest", quizId: id === mine ? null : id }));
  return (
    <section class="card next-ones suggested" aria-live="polite">
      <h2 ref={title}>{t.suggested}</h2>
      <p>{chooses ? t.suggestedChoose : t.suggestedHint}</p>
      <ul class="pick-list">
        {view.suggested.map((one) => (
          <li key={one.id}>
            <button type="button" disabled={busy} aria-pressed={chooses ? undefined : one.id === mine} onClick={() => press(one.id)}>
              <Window seed={one.id} />
              <span><strong><Words of={one.title} /></strong><small>{who(one)}</small></span>
              <b class="votes"><span aria-hidden="true">{one.id === mine && <Icon name="check" />}{num(one.votes)}</span><span class="spoken">{counted(one.votes, "player")}</span></b>
              {chooses && <Icon name="play" />}
            </button>
          </li>
        ))}
      </ul>
      {more(view.moreSuggested)}
      {failed && <p class="error" role="alert">{failed}</p>}
      {/* Further down than what this screen shows, a suggestion would be seen by nobody: this says that there are some. */}
      {below && <button type="button" class="btn quiet suggested-below" onClick={() => title.current!.scrollIntoView({ block: "center" })}>{t.suggested}<b class="votes">{num(view.suggested.length + (view.moreSuggested ?? 0))}</b><Icon name="down" /></button>}
    </section>
  );
}

/** The same on the big screen, over the winners. Nobody chooses there. */
export function WallSuggestions({ view }: { view: View }) {
  if (!view.suggested) return null;
  return (
    <section class="wall-suggested">
      <header><h2>{t.suggested}</h2>{view.moreSuggested ? more(view.moreSuggested) : <p>{t.suggestedWall}</p>}</header>
      <ul>
        {view.suggested.map((one) => (
          <li key={one.id} class="pop"><Window seed={one.id} /><span><strong><Words of={one.title} /></strong><small>{who(one)}</small></span><b class="votes">{num(one.votes)}</b></li>
        ))}
      </ul>
    </section>
  );
}
