import { OptionIcon, TILES, icons } from "./art";
import { useStore } from "./store";
import { Icon, useCount } from "./ui";
import { num } from "./words";

/** The columns rise one after another, each with its number counting on top of it; when the last one stands, the marks land (graph.css has `--starts`, `--rise` and `--ends` from here). */
const STARTS_MS = 350, STEP_MS = 110, RISE_MS = 750;

/**
 * How many chose each answer: a column for each, in its colour and in the order of the answers, with the number on it. The highest one is as high as there is room.
 * Under its foot the right one has its mark, and so has the wrong one that this player chose (`mine`).
 */
export function Graph({ counts, correct, mine = [] }: { counts: number[]; correct: number[]; mine?: number[] }) {
  const most = Math.max(1, ...counts), drawn = useStore(icons);
  return (
    <div class="graph" style={{ "--rise": `${RISE_MS}ms`, "--ends": `${STARTS_MS + (counts.length - 1) * STEP_MS + RISE_MS * 0.8}ms` }}>
      <div class="graph-in">
        {counts.map((count, i) => <Column key={i} n={i} count={count} part={count / most} right={correct.includes(i)} />)}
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

function Column({ n, count, part, right }: { n: number; count: number; part: number; right: boolean }) {
  const starts = STARTS_MS + n * STEP_MS, now = useCount(count, 0, RISE_MS, starts);
  return <div class={`bar ${TILES[n]!.name} ${right ? "is-right" : ""}`} style={{ "--part": part, "--starts": `${starts}ms` }}><span class="bar-in"><i /><b><OptionIcon n={n} />{num(now)}</b></span></div>;
}
