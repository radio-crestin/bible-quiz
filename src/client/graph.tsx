import { OptionIcon, TILES, icons } from "./art";
import { useStore } from "./store";
import { Icon, RobotSign, useCount } from "./ui";
import { LOOKS, kindsOf } from "./typed";
import type { Typed } from "../shared/typed";
import { type Some, isRobot } from "../shared/protocol";
import { num, t } from "./words";

/** The columns rise one after another, each with its number counting on top of it; when the last one stands, the marks land (graph.css has `--starts`, `--rise` and `--ends` from here). */
const STARTS_MS = 350, STEP_MS = 110, RISE_MS = 750;

/**
 * How many chose each answer: a column for each, in its colour and in the order of the answers, with the number on it. The highest one is as high as there is room.
 * Under its foot the right one has its mark, and so has the wrong one that this player chose (`mine`).
 * Of answers they wrote (`typed`), a column for those that were right, close and far, with its name under it.
 * `people`: who chose each of them, by name under its column: this player first, then the best of the others, and how many there are besides.
 */
export function Graph({ counts, correct, mine = [], typed, people, me }: { counts: number[]; correct: number[]; mine?: number[]; typed?: Typed; people?: Some[]; me?: string }) {
  const kinds = typed && kindsOf(typed), most = Math.max(1, ...counts), drawn = useStore(icons);
  return (
    <div class="graph" style={{ "--rise": `${RISE_MS}ms`, "--ends": `${STARTS_MS + (counts.length - 1) * STEP_MS + RISE_MS * 0.8}ms` }}>
      <div class="graph-in">
        {counts.map((count, i) => <Column key={i} n={i} count={count} part={count / most} right={kinds ? i === 0 : correct.includes(i)} look={kinds ? LOOKS[kinds[i]!.look] : TILES[i]!.name} />)}
      </div>
      <div class="graph-feet">
        {kinds ? kinds.map(({ look, name }) => <span key={look}><span class="its-kind">{name}</span></span>) : counts.map((_, i) => (
          <span key={i} class={drawn ? TILES[i]!.name : undefined}>
            <OptionIcon n={i} />
            {correct.includes(i) ? <span class="tick pop"><Icon name="check" /></span> : mine.includes(i) && <span class="oops pop"><Icon name="close" /></span>}
          </span>
        ))}
      </div>
      {people && <div class="graph-names">{people.map((some, i) => <Names key={i} some={some} me={me} />)}</div>}
    </div>
  );
}

const NAMED = 2; // under a column; the third line says how many more there are
/** "Sandala G.", where a column is too narrow for the whole name. */
const brief = (name: string) => name.replace(/^(\S+) (\p{L})\S.*$/u, "$1 $2.");
const Name = ({ name }: { name: string }) => (brief(name) === name ? <>{name}</> : <><span class="name-all">{name}</span><span class="name-short">{brief(name)}</span></>);
function Names({ some: { names, more, unnamed }, me }: { some: Some; me?: string }) {
  const all = names.length + more + unnamed, told = names.slice(0, all === NAMED + 1 && names.length === all ? all : NAMED);
  return <span>{told.map((p) => <b key={p.id} class={p.id === me ? "me" : isRobot(p) ? "of-robot" : ""}>{isRobot(p) && <RobotSign />}{p.id === me ? t.you : isRobot(p) ? <span>{p.name}</span> : <Name name={p.name} />}</b>)}{all > told.length && <small>+{num(all - told.length)}</small>}</span>;
}

function Column({ n, count, part, right, look }: { n: number; count: number; part: number; right: boolean; look: string }) {
  const starts = STARTS_MS + n * STEP_MS, now = useCount(count, 0, RISE_MS, starts);
  return <div class={`bar ${look} ${right ? "is-right" : ""}`} style={{ "--part": part, "--starts": `${starts}ms` }}><span class="bar-in"><i /><b><OptionIcon n={n} />{num(now)}</b></span></div>;
}
