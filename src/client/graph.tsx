import { scaleOf } from "../shared/score";
import { OptionIcon, TILES, icons } from "./art";
import { useStore } from "./store";
import { Icon } from "./ui";
import { num } from "./words";

/**
 * How many chose each answer: a column for each, in its colour and in the order of the answers, with the number on it and a scale beside them.
 * Under its foot the right one has its mark, and so has the wrong one that this player chose (`mine`).
 */
export function Graph({ counts, correct, mine = [] }: { counts: number[]; correct: number[]; mine?: number[] }) {
  const marks = scaleOf(Math.max(...counts)), top = marks.at(-1)!;
  const drawn = useStore(icons);
  return (
    <div class="graph" style={{ "--digits": num(top).length }}>
      <Icon name="people" />
      <div class="graph-in">
        {marks.map((n) => <span key={`at ${n}`} class={`graph-line ${n && n < top ? "between" : ""}`} style={{ "--at": n / top }}><small>{num(n)}</small></span>)}
        {counts.map((n, i) => <div key={i} class={`bar ${TILES[i]!.name} ${correct.includes(i) ? "is-right" : ""}`} style={{ "--part": n / top }}><i /><b><OptionIcon n={i} />{num(n)}</b></div>)}
      </div>
      <div class="graph-feet">
        {counts.map((_, i) => (
          <span key={i} class={drawn ? TILES[i]!.name : undefined}>
            <OptionIcon n={i} />
            {correct.includes(i) ? <span class="tick pop"><Icon name="check" /></span> : mine.includes(i) && <span class="oops pop"><Icon name="close" /></span>}
          </span>
        ))}
      </div>
    </div>
  );
}
