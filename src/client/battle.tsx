import type { ComponentChildren } from "preact";
import { useEffect, useId, useRef, useState } from "preact/hooks";
import { type BattleView, COUNTRIES, type Country, FREE, type Land, type News } from "../shared/battle";
import type { ToServer, View } from "../shared/protocol";
import type { Team } from "../shared/teams";
import { pick as inLang, plain } from "../shared/text";
import { answerSaid } from "../shared/typed";
import { countryName, useCountry } from "./country";
import { ICONS, type IconName } from "./icons";
import { type Shapes, shapesOf } from "./lands";
import { serverNow, useLeft } from "./live";
import { ringsOf } from "./outline";
import { teamLook, teamName } from "./teams";
import { CHIP, DUST, FOOT, PLACES, Towers, WIDE, rimOf, towerOf } from "./towers";
import { Dialog, Icon, TimeBar, useCount } from "./ui";
import { counted, lang, num, t } from "./words";
import { BATTLE } from "./words-battle";
import { fill } from "./words-look";

type Me = NonNullable<View["me"]>;
const known = new Map<Country, Shapes>();
export function useShapes(country: Country | undefined): Shapes | null {
  const [, draw] = useState(0);
  useEffect(() => {
    if (!country || known.has(country)) return;
    let over = false;
    const ask = (again: number) => {
      shapesOf(country).then((shapes) => (known.set(country, shapes), over || draw((n) => n + 1)), () => over || setTimeout(ask, again, Math.min(2 * again, 8000)));
    };
    ask(500);
    return () => void (over = true);
  }, [country]);
  return (country && known.get(country)) ?? null;
}
const regionName = (shapes: Shapes | null, region: number) => { const name = shapes?.regions[region]?.name ?? "…"; return typeof name === "string" ? name : inLang(name, lang.value); };

const NEAR_PX = 70; // a finger that falls beside a region means the closest one
const TOO_SOON_MS = 400; // a press that was still meant for what stood there before
const PX = 256; // the side of an icon's own square

/** An icon on the map, its middle at this point. All parts of the map lie side by side in the drawing, none in another: so the app can dress each one from the style sheets too. */
const sign = (key: string, name: IconName, look: string, [x, y]: readonly [number, number], size: number) => <path key={key} class={look} transform={`translate(${x - size / 2} ${y - size / 2}) scale(${size / PX})`} d={ICONS[name]} />;
/** Words on the map, in the middle of this point. */
const words = (key: string, look: string, [x, y]: readonly [number, number], size: number, said: string | number) => <text key={key} class={look} x={x} y={y + size * 0.35} font-size={size} text-anchor="middle">{said}</text>;

/** How each region looked when a battle was seen last, also under a question, where there is no map: so that what changed meanwhile can be seen changing. */
const seen = { looks: [] as string[], was: [] as string[], news: "", n: 0 };
/** What changed with the news that is told now: how the regions looked before. Null: nothing did. */
export function changeOf({ stage, land, marks = {}, news = [] }: Pick<BattleView, "stage" | "land" | "marks" | "news">): { n: number; was: string[] } | null {
  if (!stage || !land) return null;
  const marker = new Map(Object.entries(marks).map(([side, r]) => [r, Number(side)]));
  const looks = land.owners.map((owner, r) => (owner !== FREE ? teamLook(owner) : marker.has(r) ? `${teamLook(marker.get(r)!)} marked` : "")), told = JSON.stringify(news);
  if (looks.join() !== seen.looks.join()) Object.assign(seen, { was: seen.looks.length === looks.length ? seen.looks : looks, looks, news: told, n: seen.n + 1 });
  return news.length && told === seen.news && seen.was.join() !== looks.join() ? { n: seen.n, was: seen.was } : null;
}

/** A colour that runs over some regions, in a circle that grows from a point until it has filled them: from where they were attacked, or from the middle. */
function pourOver({ regions }: Shapes, all: number[], from: readonly [number, number], outside: boolean) {
  const far = all.flatMap((r) => ringsOf(regions[r]!.d).flat()).map(([x, y]) => Math.hypot(x - from[0], y - from[1])), to = Math.ceil(Math.max(...far)) + 4;
  return { at: from, from: outside ? Math.floor(Math.min(...far)) - 4 : 0, to };
}

/** The map as it is now: each side's regions in its colour with what they are worth, its base with the towers that stand, what is marked or attacked. What has just changed hands fills with its new colour. `onTake`: this player may choose one of `pick.from`. */
export function LandMap({ shapes, battle, label, onTake, mine }: { shapes: Shapes | null; battle?: BattleView; label: string; onTake?: (region: number) => void; mine?: number }) {
  const svg = useRef<SVGSVGElement>(null), id = useId(), change = battle ? changeOf(battle) : null;
  if (!shapes) return <div class="land-map waits" />;
  const { w, h, regions } = shapes, { land, marks = {}, news = [], fight } = battle ?? {}, from = battle?.pick?.from ?? [], choices = onTake ? from : [];
  const tap = (e: MouseEvent) => {
    if (!onTake || !choices.length) return;
    const on = Number((e.target as Element).getAttribute("data-r") ?? -1);
    if (choices.includes(on)) return onTake(on);
    const screen = svg.current!.getScreenCTM()!, { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(screen.inverse());
    const far = (r: number) => Math.hypot(regions[r]!.at[0] - x, regions[r]!.at[1] - y) * screen.a - regions[r]!.room * screen.a;
    const closest = choices.reduce((a, b) => (far(b) < far(a) ? b : a));
    if (far(closest) < NEAR_PX) onTake(closest);
  };
  const keys = (r: number) => (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") (e.preventDefault(), onTake!(r)); };
  const marker = new Map(Object.entries(marks).map(([side, r]) => [r, Number(side)]));
  const lookOf = (r: number) => { const owner = land?.owners[r] ?? FREE; return owner !== FREE ? teamLook(owner) : marker.has(r) ? `${teamLook(marker.get(r)!)} marked` : ""; };
  const about = (what: News["what"]) => news.find((one) => one.what === what), fell = about("fell"), tower = about("tower"), held = about("held"), stands = about("base"), rebuilt = about("rebuilt");
  const fresh = news.flatMap(({ what, region }) => (region !== undefined && ["base", "won", "took", "rebuilt"].includes(what) ? [region] : []));
  const aim = about("attack"), target = aim && aim.side !== aim.of ? aim.region : undefined;
  // What changed hands, each side's together: the land of a base that fell in one wave from there, any other from the region beside it that was theirs already.
  const changed = change ? regions.flatMap((_, r) => (change.was[r] !== lookOf(r) ? [r] : [])) : [];
  const pours = [...new Set(changed.map(lookOf))].map((look) => {
    const all = changed.filter((r) => lookOf(r) === look), middle = regions[all[0]!]!.at, far = ([x, y]: readonly [number, number]) => Math.hypot(x - middle[0], y - middle[1]);
    const near = look && !look.endsWith("marked") && !fell ? regions.flatMap(({ at }, r) => (change!.was[r] === look ? [at] : [])) : [];
    return { look, all, ...pourOver(shapes, all, fell ? regions[fell.region!]!.at : near.length ? near.reduce((a, b) => (far(b) < far(a) ? b : a)) : middle, near.length > 0) };
  });
  const isNew = new Set(changed), n = change?.n ?? 0;
  // A number steps aside from a base that would cover it, as far as its own region reaches.
  const castles = (land?.bases ?? []).flatMap((base, r) => (base === FREE ? [] : [{ at: regions[r]!.at, wide: castleWide(shapes, r) }]));
  const besideBases = (at: readonly [number, number]): readonly [number, number] => castles.reduce<readonly [number, number]>(([x, y], { at: [a, b], wide }) => {
    const [dx, dy] = [x - a, y - (b - wide * 0.1)], [across, up] = [wide / 2 + 30, wide * 0.52 + 14], how = Math.hypot(dx / across, dy / up);
    return how >= 1 || how === 0 ? [x, y] : [x + Math.max(-26, Math.min(26, dx / how - dx)), y + Math.max(-26, Math.min(26, dy / how - dy))];
  }, at);
  return (
    <svg ref={svg} class={`land-map ${choices.length ? `picks ${teamLook(battle!.pick!.side)}` : ""}`} viewBox={`-14 -12 ${w + 28} ${h + 38}`} role={onTake ? "group" : "img"} aria-label={label} onClick={onTake && tap}>
      {pours.map(({ look, all }, i) => <clipPath key={`clip${look}`} id={`${id}-${i}`}>{all.map((r) => <path key={r} d={regions[r]!.d} />)}</clipPath>)}
      {regions.map(({ d }, r) => <path key={`s${r}`} class="shore" d={d} />)}
      <g class="under" transform="translate(0 14)">{regions.map(({ d }, r) => <path key={r} d={d} />)}</g>
      {regions.map(({ d }, r) => {
        const look = lookOf(r), free = choices.includes(r);
        return <path key={`${r} ${isNew.has(r) ? "fills" : look}`/* another one once it is filled, so that its old colour does not fade away a second time */} data-r={r} d={d} class={`region ${isNew.has(r) ? change!.was[r] : look} ${free ? (land!.owners[r] === FREE ? "may" : "aim") : ""}`} {...(free && { role: "button", tabIndex: 0, "aria-label": regionName(shapes, r), "aria-pressed": r === mine, onKeyDown: keys(r) })} />;
      })}
      {pours.flatMap(({ look, at: [cx, cy], from, to }, i) => ["pour", "front"].map((part) => <circle key={`${part}${n}${look}`} class={`${part} ${look} ${fell ? "wave" : ""}`} cx={cx} cy={cy} r={to} style={{ "--from": `${from}px` }} clip-path={`url(#${id}-${i})`} />))}
      {changed.map((r) => <path key={`b${r}`} class="border" d={regions[r]!.d} />)}
      {choices.flatMap((r) => [<path key={`gu${r}`} class="ring-under" d={regions[r]!.d} />, <path key={`g${r}`} class={`edge ${land!.owners[r] === FREE ? "" : "aims"} ${r === mine ? "mine" : ""}`} d={regions[r]!.d} />])}
      {fresh.flatMap((r) => [<path key={`fu${r}`} class="ring-under" d={regions[r]!.d} />, <path key={`f${r}`} class="fresh" d={regions[r]!.d} />])}
      {target !== undefined && <path key="target-under" class="ring-under" d={regions[target]!.d} />}
      {target !== undefined && <path key="target" class={`target ${teamLook(aim!.side!)}`} d={regions[target]!.d} />}
      {!aim && fight?.region !== undefined && fight.from !== fight.to && <path class="fresh" d={regions[fight.region]!.d} />}
      {regions.flatMap(({ at, room }, r) => {
        const owner = land?.owners[r] ?? FREE, marked = marker.get(r);
        if ((land?.bases[r] ?? FREE) !== FREE) return [];
        if (owner !== FREE) return words(`w${r} ${land!.worth[r]}`, `worth on-${owner} ${fell && isNew.has(r) ? "late" : isNew.has(r) ? "new" : ""}`, besideBases(at), Math.max(27, Math.min(36, room * 0.78)), land!.worth[r]!);
        const size = Math.max(44, Math.min(70, room * 1.5));
        return marked === undefined ? [] : [sign(`m${r}`, "flag", "flagged-edge", at, size), sign(`n${r}`, "flag", `flagged ${teamLook(marked)}`, at, size)];
      })}
      {(land?.bases ?? []).flatMap((base, r) => (base === FREE ? [] : castleAt(shapes, r, teamLook(base), land!.towers[base]!, tower?.region === r ? "falls" : stands?.region === r ? "stands" : rebuilt?.region === r ? "rises" : held?.region === r ? "holds" : "", n)))}
      {fell && castleAt(shapes, fell.region!, teamLook(fell.of!), 0, "falls swept", n)}
      {target !== undefined && attackOn(shapes, land!, aim!.side!, target)}
      {mine !== undefined && choices.includes(mine) && <path class="chosen" transform={`translate(${regions[mine]!.at[0] - 32} ${regions[mine]!.at[1] - 32}) scale(.25)`} d={ICONS.check} />}
    </svg>
  );
}

/** How wide a base is drawn on the map, which is 1000 units long: as large as leaves the regions beside it their numbers. */
const castleWide = ({ regions }: Shapes, r: number) => { const [x, y] = regions[r]!.at; return Math.max(104, Math.min(148, 1.3 * Math.min(...regions.flatMap(({ at: [a, b] }, other) => (other === r ? [] : [Math.hypot(a - x, b - y)]))))); };
/** Stones that fly as a tower falls: where to, in the tower's own measure. */
const CHIPS = ["far-left", "left", "right", "far-right"] as const;
/**
 * A base with its three towers; of those that fell only their stones are left. `now`: one of them has just come down ("falls"), and it was the last one ("swept"), all have just been built ("stands"), one again ("rises"), or they have held out ("holds").
 * Each part that moves is a group in another one that has its place, and moves about the foot of its tower: the app moves them in the same way.
 */
function castleAt(shapes: Shapes, r: number, look: string, towers: number, now: string, n: number) {
  const [x, y] = shapes.regions[r]!.at, by = castleWide(shapes, r) / WIDE, swept = now.includes("swept") ? "swept" : "";
  const put = (key: string, as: string, place: number, what: ComponentChildren, down = 0) => <g key={`${key} ${r} ${now ? n : ""}`} class="place" transform={`translate(${(x + place * by).toFixed(1)} ${(y + (FOOT + down) * by).toFixed(1)}) scale(${by.toFixed(3)})`}><g class={as}>{what}</g></g>;
  const all = PLACES.map(({ x: place, last, great }, i) => ({ place, great, i, stands: towers > last, falls: now.startsWith("falls") && towers === last, moves: now === "stands" ? `rises in-${i}` : now === "rises" && towers - 1 === last ? "rises" : now === "holds" ? "holds" : "" }));
  const layer = (part: string, of: typeof rimOf) => all.flatMap(({ place, great, i, stands, falls, moves }) => [
    ...(stands ? [] : [put(`${part} ruin ${i}`, `ruin ${falls ? "comes" : ""} ${swept}`, place, of(great, false), great ? 5 : 0)]),
    ...(stands || falls ? [put(`${part} ${i} ${stands}`, `tower ${look} ${falls ? `falls ${place < 0 ? "left" : "right"}` : moves}`, place, of(great, true), great ? 5 : 0)] : []),
  ]);
  const fall = all.find(({ falls }) => falls);
  return [...layer("rim", rimOf), ...layer("tower", towerOf), ...(fall ? [...CHIPS.map((to) => put(`chip ${to}`, `chip ${to}`, fall.place, CHIP)), put("dust", "dust", fall.place, DUST, 6)] : [])];
}

/** From the closest region of whoever attacks, over the map into the one that they want. */
function attackOn({ regions }: Shapes, land: Land, from: number, to: number) {
  const [x, y] = regions[to]!.at, own = land.owners.flatMap((owner, r) => (owner === from ? [regions[r]!.at] : [])), far = ([a, b]: [number, number]) => Math.hypot(a - x, b - y);
  if (!own.length) return [];
  const [a, b] = own.reduce((one, other) => (far(other) < far(one) ? other : one)), bend = 0.22, mid = [(a + x) / 2 + (y - b) * bend, (b + y) / 2 - Math.abs(x - a) * bend];
  const way = Math.atan2(y - mid[1]!, x - mid[0]!), back = 34, tip = [x - Math.cos(way) * 6, y - Math.sin(way) * 6], wing = (by: number) => `${tip[0]! - Math.cos(way + by) * back} ${tip[1]! - Math.sin(way + by) * back}`;
  const d = `M${a} ${b}Q${mid[0]} ${mid[1]} ${tip[0]! - Math.cos(way) * 16} ${tip[1]! - Math.sin(way) * 16}`, side = teamLook(from);
  return [<path key="way-edge" class="way-edge" d={d} pathLength={1} />, <path key="way" class={`way ${side}`} d={d} pathLength={1} />, <path key="tip" class={`tip ${side}`} d={`M${tip[0]} ${tip[1]}L${wing(0.55)}L${wing(-0.55)}Z`} />];
}

/** Whoever plays alone has no name of their own, and who hides theirs is called by a colour: to themselves both are "you". */
export const sideName = (view: View, n: number, me?: Me | null) => (me && (!me.name || !view.teamNames?.[n]) && view.battle?.alone && me.team === n ? t.you : teamName(view, n));
/** A robot has its sign wherever it is named. */
const isBot = (view: View, n: number) => Boolean(view.battle!.robots?.includes(n));
/** Who has the most points now, or nobody, where two have as many. */
function leaderOf(view: View): number | undefined {
  const [first, second] = view.teams!.toSorted((a, b) => b.score - a.score);
  return first && second && first.score > second.score ? first.n : undefined;
}

/** The sides, always in the same places: their points and what just came or went, how many towers stand, who leads, and who is out. */
export function Sides({ view, me }: { view: View; me?: Me | null }) {
  const sides = view.teams!.toSorted((a, b) => a.n - b.n), { land, out = [], pick, fight, turns, stage } = view.battle!, leader = stage === "base" ? undefined : leaderOf(view);
  const now = pick?.side ?? (fight?.from !== undefined ? fight.from : turns?.all[turns.round]?.[turns.turn]), mark = view.phase === "map" && now !== undefined && !(fight && fight.from === undefined);
  return (
    <div class="standing-now">
    <div class="shares" role="img" aria-label={`${t.shares}: ${sides.map((team) => `${sideName(view, team.n, me)} ${num(team.score)}`).join(", ")}`}>{sides.filter((team) => team.score > 0).map((team) => <i key={team.n} class={teamLook(team.n)} style={{ flexGrow: team.score }} />)}</div>
    <ol class={`sides of-${sides.length}`}>
      {sides.map((team) => <SideCard key={team.n} view={view} team={team} me={me} out={out.includes(team.n)} leads={leader === team.n} turn={mark && now === team.n} towers={land!.bases.includes(team.n) ? land!.towers[team.n]! : undefined} />)}
    </ol>
    </div>
  );
}
function SideCard({ view, team: { n, score, size, gained }, me, out, leads, turn, towers }: { view: View; team: Team; me?: Me | null; out: boolean; leads: boolean; turn: boolean; towers?: number }) {
  const shown = useCount(score, score - gained, 700, 250), { alone } = view.battle!;
  return (
    <li class={`${teamLook(n)} ${me?.team === n ? "me" : ""} ${turn ? "turn-now" : ""} ${out ? "is-out" : ""}`} aria-current={me?.team === n || undefined}>
      {leads && <span class="leads"><Icon name="crown" /><span class="spoken">{t.leads}</span></span>}
      <b>{num(shown)}</b>
      <span><strong>{isBot(view, n) && <Icon name="robot" />}<span>{sideName(view, n, me)}</span></strong>{!alone && !me && <small>{counted(size, "player")}</small>}</span>
      {out ? <small class="fell">{t.hasFallen}</small> : towers !== undefined && <Towers left={towers} label={`${t.theTowers}: ${towers}`} />}
      {gained !== 0 && view.phase === "map" && <em key={view.since} class={`gain ${gained < 0 ? "loss" : ""}`}>{gained > 0 ? "+" : "−"}{num(Math.abs(gained))}</em>}
    </li>
  );
}

/** Whose turn it was, is and will be, round by round, each as a pennant in its colour. In the last round it goes by the points, so nobody knows it yet. */
export function Turns({ view }: { view: View }) {
  const { turns, stage, out = [] } = view.battle!;
  if (!turns || (stage !== "war" && stage !== "claim")) return null;
  const sides = view.teams!.length;
  return (
    <ol class="turns-row" aria-label={t.whoseTurn}>
      {turns.all.map((all, round) => (
        <li key={round} class={round < turns.round ? "past" : round === turns.round ? "now" : ""}>
          {(all.length ? all : Array.from({ length: sides - out.length }, () => undefined)).map((side, i) => <i key={i} class={`${side === undefined ? "unknown" : teamLook(side)} ${side !== undefined && out.includes(side) ? "gone" : ""} ${round === turns.round && i === Math.min(turns.turn, all.length - 1) && !view.battle!.news?.some(({ what }) => what === "war") ? "at" : ""}`} />)}
        </li>
      ))}
    </ol>
  );
}

/** What is said to this player's side: to one person, or to all of a team. */
const toMe = (view: View, key: BattleWord) => { const team = `${key}Team`; return !view.battle!.alone && team in BATTLE ? t[team as BattleWord] : t[key]; };
type BattleWord = keyof typeof BATTLE;

/** What the map says now, to this player or, without one, to a whole room. */
export function mapSays(view: View, shapes: Shapes | null, me?: Me | null): { title: string; hint?: string } {
  const { pick, news = [], stage, revenge, fight, land } = view.battle!, mine = me?.team, own = (n?: number) => mine !== undefined && n === mine;
  const who = (n?: number) => (n === undefined ? "" : sideName(view, n, me)), region = (r?: number) => (r === undefined ? "" : regionName(shapes, r).replaceAll("–", "–\u200a")/* a hair of space: Android breaks a long one anywhere but at its dashes */), to = (key: BattleWord) => toMe(view, key);
  const left = (side: number) => fill(t.towersLeft, { n: land!.towers[side]! });
  if (pick) {
    if (!own(pick.side)) {
      const out = mine !== undefined && view.battle!.out?.includes(mine);
      if (stage === "war") return { title: fill(t.attacksSoon, { who: who(pick.side) }), hint: mine !== undefined && !out ? to("attacksSoonHint") : undefined };
      return { title: fill(stage === "base" ? t.picksBase : t.takes, { who: who(pick.side) }) };
    }
    if (stage === "base") return { title: to("pickBase"), hint: t.pickBaseHint };
    if (stage === "claim") return { title: to("pickFree"), hint: to("pickFreeHint") };
    if (stage === "share") return { title: to("pickClose"), hint: to("pickCloseHint") };
    return { title: to("attackWhom"), hint: revenge ? fill(to("revenge"), { who: who(revenge.side), region: region(revenge.region) }) : pick.from?.some((r) => land!.owners[r] === mine) ? to("rebuildHint") : t.attackHint };
  }
  const first = news.find((one) => own(one.side)) ?? news[0];
  if (!first) return stage === "base" ? { title: t.mapEmpty, hint: t.mapEmptyHint } : { title: t.questionComes };
  const { what, side, of } = first, names = { who: who(side), region: region(first.region) };
  const isBase = land!.bases[first.region ?? -1] === of;
  switch (what) {
    case "base": return { title: fill(own(side) ? to("gotBase") : t.putBase, names) };
    case "marked": return { title: fill(own(side) ? to("youMarked") : t.marked, names) };
    case "won": return { title: fill(own(side) ? to("youTook") : t.tookIt, names), hint: news.filter((one) => one !== first).map((one) => fill(t.tookToo, { who: who(one.side), region: region(one.region) })).join(" · ") || undefined };
    case "none": return { title: t.noneTook, hint: t.noneTookHint };
    case "war": return { title: t.warBegins, hint: t.warBeginsHint };
    case "last": return { title: t.lastRound, hint: t.lastRoundHint };
    case "attack":
      if (side === of) return { title: own(side) ? to("youBuild") : fill(t.builds, names), hint: t.buildHint };
      if (own(of)) return { title: fill(to(isBase ? "attacksBase" : "attacksYou"), names), hint: isBase ? left(of!) : fill(to("attacksYouHint"), names) };
      return { title: fill(own(side) ? to(isBase ? "youAttackBase" : "youAttack") : isBase ? t.attacksTheirs : t.attacks, names), hint: [fill(t.defends, { who: who(of) }), isBase && left(of!)].filter(Boolean).join(" ") };
    case "took": return { title: fill(own(side) ? to("youTook") : own(of) ? to("lostYours") : t.tookIt, names), hint: own(of) ? to("lostHint") : undefined };
    case "held": {
      const gained = view.teams!.find((team) => team.n === side)!.gained;
      return gained ? { title: own(side) ? to(isBaseOf(land!, first.region, side) ? "youHeldBase" : "youHeld") : fill(t.held, names) } : { title: t.noneTook, hint: t.heldHint };
    }
    case "tower": return { title: fill(own(side) ? to("youFelled") : own(of) ? to("felledYours") : t.felled, names), hint: `${left(of!)}. ${t.attackGoesOn}` };
    case "fell": return own(side) ? { title: to("youConquered"), hint: to("youConqueredHint") } : own(of) ? { title: to("yourBaseFell"), hint: fill(to("yourBaseFellHint"), names) } : { title: fill(t.conquered, names), hint: fill(t.conqueredHint, { who: who(of) }) };
    case "rebuilt": return { title: t.rebuilt };
    case "decided": return { title: fill(t.decided, names) };
  }
  return { title: fight ? t.questionComes : t.battle };
}
const isBaseOf = (land: Land, region?: number, side?: number) => region !== undefined && land.bases[region] === side;

/** On a phone: the map, whenever something happens on it. Whoever's turn it is chooses their region here. */
export function MapScene({ view, me, say, live }: { view: View; me: Me; say: (m: ToServer) => void; live: boolean }) {
  const battle = view.battle!, { pick } = battle, shapes = useShapes(battle.country), chooses = Boolean(pick?.from);
  const [sent, setSent] = useState<{ since: number; region: number } | null>(null), came = useRef([0, 0]);
  useEffect(() => void (!live && setSent(null)), [live]); // the line fell before the server had it
  if (came.current[0] !== pick?.since) came.current = [pick?.since ?? 0, Date.now()];
  const left = Math.ceil(useLeft(pick?.from ? pick.until : 0) / 1000);
  const mine = pick && sent?.since === pick.since ? sent.region : pick?.mine;
  const take = (region: number) => {
    if (!live || region === mine || Date.now() - came.current[1]! < TOO_SOON_MS) return;
    setSent({ since: pick!.since, region });
    say({ t: "take", region });
  };
  const { title, hint } = mapSays(view, shapes, me), [news] = battle.news ?? [], bad = news && news.of === me.team && news.side !== me.team && ["attack", "took", "tower", "fell"].includes(news.what), good = news && news.side === me.team && ["took", "won", "held", "tower", "fell", "rebuilt", "decided"].includes(news.what) && (news.what !== "held" || view.teams!.some((team) => team.n === me.team && team.gained));
  return (
    <main class={`map-scene ${chooses ? "my-turn" : bad ? "under-attack" : good ? "good-news" : ""}`}>
      <div class={`map-says ${bad ? teamLook(news!.side!) : ""}`} role="status"><h1 key={title} class={`pop ${title.length > 44 ? "long" : title.length > 26 ? "some" : ""}`}>{title}</h1>{hint && <p>{hint}</p>}</div>
      <div class="map-time">{chooses ? <TimeBar way="goes" since={pick!.since} until={pick!.until}><b class={left <= 3 ? "beat" : ""}>{left}</b></TimeBar> : <Turns view={view} />}</div>
      <LandMap shapes={shapes} battle={battle} mine={mine} label={t.mapOf} onTake={chooses ? take : undefined} />
      <Sides view={view} me={me} />
    </main>
  );
}

/** Once the answer is told: what it means for whoever had it, and for those who looked on. */
export function fightSays(view: View, me?: Me | null): string {
  const { why, from, to, base, result = [] } = view.battle!.fight!, won = result.filter((one) => one.won).map((one) => one.side), mine = me?.team, own = mine !== undefined && won.includes(mine);
  const in_ = mine !== undefined && view.battle!.fight!.sides.includes(mine);
  if (why === "claim") return own ? toMe(view, "regionYours") : in_ ? t.regionFree : won.length ? "" : t.noneTook;
  if (why === "share" || why === "decide") return own ? "" : won.length ? fill(t.wasClosest, { who: sideName(view, won[0]!, me) }) : t.noneTook;
  if (why === "rebuild") return won.length ? t.towerUp : t.towerDown;
  if (from !== undefined && won.includes(from)) return base ? t.towerFalls : t.attackWon;
  return to !== undefined && won.includes(to) ? t.attackHeld : why === "duel" && result.every((one) => one.right > 0) ? t.goesToNumber : t.noneTook;
}

/** Over a question of a battle: for whom it is, and in an attack who attacks whom. Whoever has answered is ticked at once, so the others feel it; once it is over, how each did. `told`: it may be said now. */
export function FightBar({ view, me, told }: { view: View; me?: Me | null; told: boolean }) {
  const fight = view.battle?.fight;
  if (view.battle) changeOf(view.battle); // the map is seen again only after the question
  useLeft(fight?.done?.length ? Math.max(...fight.done.map(({ at }) => at)) : 0);
  if (!fight) return null;
  const { why, sides, from, to, base, done = [], result = [] } = fight, land = view.battle!.land!, duel = from !== undefined && to !== undefined && from !== to, number = Boolean(view.slide?.typed === "number");
  const about = why === "claim" ? t.claimAsk : why === "share" ? t.closestAsk : why === "tie" ? t.tieAsk : why === "rebuild" ? t.rebuildAsk : why === "decide" ? t.decideAsk : "";
  const one = (n: number) => {
    const how = told ? result.find((some) => some.side === n) : undefined, quick = !told && view.phase === "open" && done.some(({ side, at }) => side === n && at <= serverNow());
    const size = view.teams!.find((team) => team.n === n)?.size ?? 1;
    return (
      <li key={n} class={`${teamLook(n)} ${me?.team === n ? "me" : ""} ${how?.won ? "won" : how && (!how.right || result.some((some) => some.won)) ? "beaten" : ""} ${quick ? "quick" : ""}`}>
        {isBot(view, n) && <Icon name="robot" />}<strong>{sideName(view, n, me)}</strong>
        {base && n === to && <Towers left={land.towers[n]!} label={`${t.theTowers}: ${land.towers[n]}`} />}
        {quick && <i class="pop ready"><Icon name="check" /><span class="spoken">{t.hasAnswered}</span></i>}
        {how && (number ? <b class="pop">{how.said === undefined ? "–" : answerSaid("number", { ro: how.said, en: how.said }, lang.value)}{how.ms !== undefined && <small>{seconds(how.ms)}</small>}</b>
          : size > 1 ? <b class="pop">{Math.round(how.right * 100)}%</b> : <i class={`pop ${how.right ? "knew" : "missed"}`}><Icon name={how.right ? "check" : "close"} /><span class="spoken">{how.right ? t.right : t.wrong}</span></i>)}
      </li>
    );
  };
  return (
    <div class={`fight ${duel ? "duel" : ""} ${number ? "numbers" : ""}`}>
      <ol class={`of-${sides.length}`}>{duel ? <>{one(from)}<li class="versus" aria-hidden="true"><Icon name="sword" /></li>{one(to)}</> : sides.map(one)}</ol>
      {about && <p>{about}</p>}
    </div>
  );
}
const seconds = (ms: number) => `${(ms / 1000).toLocaleString(lang.value === "ro" ? "ro-RO" : "en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;

/** Which sides won the map, and what is said of it. Whoever came close hears how little was missing. */
export function mapWon(view: View, me?: Me | null): { title: string; won: boolean; missed?: string } {
  const first = view.teams!.filter((team) => team.rank === 1), [one] = first, own = first.some((team) => me !== null && me !== undefined && team.n === me.team), mine = view.teams!.find((team) => team.n === me?.team);
  if (first.length > 1) return { title: t.mapTied, won: own };
  const short = mine && !own && !view.battle!.out?.includes(mine.n) ? one!.score - mine.score : 0;
  return { title: own ? (view.battle!.alone ? t.youWonMap : t.weWonMap) : fill(t.wonMap, { who: sideName(view, one!.n, me) }), won: own, ...(short > 0 && short <= CLOSE && { missed: fill(toMe(view, "missedBy"), { n: counted(short, "point") }) }) };
}
const CLOSE = 600; // points: one more region, taken from whoever won, would have been enough

/** The end of a battle: the map as it is, and what each side has. */
export function MapEnd({ view, me }: { view: View; me?: Me | null }) {
  const battle = view.battle!, shapes = useShapes(battle.country);
  return <div class="map-end"><LandMap shapes={shapes} battle={battle} label={t.mapOf} /><Sides view={view} me={me} /></div>;
}
/** What this player's side did in it. */
export function Deeds({ view, me }: { view: View; me: Me }) {
  const { took, held, towers } = view.battle!.deeds![me.team!]!;
  return <dl class="facts deeds">{([[took, t.deedsTook], [held, t.deedsHeld], [towers, t.deedsTowers], [me.hits, t.deedsRight]] as const).map(([n, what]) => <div key={what} class="pop"><dd>{num(n)}</dd><dt>{what}</dt></div>)}</dl>;
}

/** Every country that has a map: the one they are likely to mean first, then all of them by their names, and the world. */
export function CountryList({ now, onPick }: { now: Country; onPick: (country: Country) => void }) {
  const [asked, setAsked] = useState(""), near = useCountry();
  const named = COUNTRIES.map((code) => ({ code, name: countryName(code) })), first = [...new Set<Country>([now, near])];
  const others = named.filter(({ code }) => !first.includes(code) && code !== "world").sort((a, b) => a.name.localeCompare(b.name, lang.value));
  const all = [...first.map((code) => named.find((one) => one.code === code)!), ...(first.includes("world") ? [] : named.filter(({ code }) => code === "world")), ...others];
  const some = all.filter(({ name }) => plain(name).includes(plain(asked)));
  return (
    <div class="countries">
      <label class="find-country"><Icon name="search" /><span class="spoken">{t.findCountry}</span><input type="search" value={asked} placeholder={t.findCountry} onInput={(e) => setAsked(e.currentTarget.value)} /></label>
      <ul>{some.map(({ code, name }) => <li key={code}><button type="button" aria-pressed={code === now} onClick={() => onPick(code)}><Icon name={code === "world" ? "globe" : "map"} /><b>{name}</b>{code === now && <Icon name="check" />}</button></li>)}</ul>
      {!some.length && <p role="status">{t.noCountry}</p>}
    </div>
  );
}

/** Before the start: which map they play for, and the way to another one. */
export function BattleChoice({ battle, say }: { battle?: BattleView; say: (m: ToServer) => void }) {
  const [open, setOpen] = useState(false), near = useCountry();
  return (
    <>
      <button type="button" class="switch" role="switch" aria-checked={Boolean(battle)} onClick={() => say({ t: "battle", country: battle ? null : near })}><i /><span><strong>{t.battle}</strong><small>{t.battleHint}</small></span></button>
      {battle && <p class="of-country"><Icon name="map" /><b>{countryName(battle.country)}</b><button type="button" class="btn small quiet" onClick={() => setOpen(true)}>{t.change}</button></p>}
      {open && battle && <Dialog onClose={() => setOpen(false)} label={t.whichMap}><h2>{t.whichMap}</h2><CountryList now={battle.country} onPick={(country) => (say({ t: "battle", country }), setOpen(false))} /></Dialog>}
    </>
  );
}
