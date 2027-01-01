import { useEffect, useRef, useState } from "preact/hooks";
import { type BattleView, COUNTRIES, type Country, FREE } from "../shared/battle";
import type { ToServer, View } from "../shared/protocol";
import { type Text, pick as inLang, plain } from "../shared/text";
import { countryName, useCountry } from "./country";
import { useLeft } from "./live";
import { teamLook, teamName } from "./teams";
import { Dialog, Icon, TimeBar } from "./ui";
import { counted, lang, num, t } from "./words";
import { fill } from "./words-look";

type Me = NonNullable<View["me"]>;
/** A map as scripts/make/maps.ts drew it, 1000 units long. `at`: the middle of a region, and `room`: how far its border is from there. */
interface Shapes { w: number; h: number; regions: { name: string | Text; at: [number, number]; room: number; d: string }[] }

const known = new Map<Country, Shapes>();
/** Only the map that is played for is loaded. The files are found when the first one is asked for: see pictures.ts. */
function load(country: Country): Promise<Shapes> {
  const files = import.meta.glob<Shapes>("./lands/*.json", { import: "default" });
  return files[`./lands/${country}.json`]!();
}
export function useShapes(country: Country | undefined): Shapes | null {
  const [, draw] = useState(0);
  useEffect(() => {
    if (!country || known.has(country)) return;
    let over = false;
    const ask = (again: number) => {
      load(country).then((shapes) => (known.set(country, shapes), over || draw((n) => n + 1)), () => over || setTimeout(ask, again, Math.min(2 * again, 8000)));
    };
    ask(500);
    return () => void (over = true);
  }, [country]);
  return (country && known.get(country)) ?? null;
}
const regionName = (shapes: Shapes | null, region: number) => { const name = shapes?.regions[region]?.name ?? "…"; return typeof name === "string" ? name : inLang(name, lang.value); };

const TURRET = "M216,216H200V115.31L211.31,104A15.86,15.86,0,0,0,216,92.69V48a16,16,0,0,0-16-16H180a8,8,0,0,0-8,8V64H148V40a8,8,0,0,0-8-8H116a8,8,0,0,0-8,8V64H84V40a8,8,0,0,0-8-8H56A16,16,0,0,0,40,48V92.69A15.86,15.86,0,0,0,44.69,104L56,115.31V216H40a8,8,0,0,0,0,16H216a8,8,0,0,0,0-16ZM112,168a16,16,0,0,1,32,0v48H112Z";
const NEAR_PX = 70; // a finger that falls beside a region means the closest one
const TOO_SOON_MS = 400; // a press that was still meant for what stood there before

/** The map with whose each region is. `gold`: those that may be chosen now, `mine`: the one that is; `fresh`: those just won. */
export function LandMap({ shapes, owners, castles, gold = [], mine, fresh = [], label, onTake }: { shapes: Shapes | null; owners?: readonly number[]; castles?: readonly number[]; gold?: readonly number[]; mine?: number; fresh?: readonly number[]; label: string; onTake?: (region: number) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  if (!shapes) return <div class="land-map waits" />;
  const { w, h, regions } = shapes;
  const tap = (e: MouseEvent) => {
    if (!onTake || !gold.length) return;
    const on = Number((e.target as Element).getAttribute("data-r") ?? -1);
    if (gold.includes(on)) return onTake(on);
    const screen = svg.current!.getScreenCTM()!, { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(screen.inverse());
    const far = (r: number) => Math.hypot(regions[r]!.at[0] - x, regions[r]!.at[1] - y) * screen.a - regions[r]!.room * screen.a;
    const closest = gold.reduce((a, b) => (far(b) < far(a) ? b : a));
    if (far(closest) < NEAR_PX) onTake(closest);
  };
  const keys = (r: number) => (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") (e.preventDefault(), onTake!(r)); };
  return (
    <svg ref={svg} class={`land-map ${gold.length ? "picks" : ""}`} viewBox={`-14 -12 ${w + 28} ${h + 38}`} role={onTake ? "group" : "img"} aria-label={label} onClick={tap}>
      <g class="under" transform="translate(0 14)">{regions.map(({ d }, r) => <path key={r} d={d} />)}</g>
      {regions.map(({ d }, r) => {
        const owner = owners?.[r] ?? FREE, free = gold.includes(r);
        return <path key={r} data-r={r} d={d} class={`region ${owner === FREE ? "" : teamLook(owner)} ${free ? "gold" : ""}`} {...(free && onTake && { role: "button", tabIndex: 0, "aria-label": regionName(shapes, r), "aria-pressed": r === mine, onKeyDown: keys(r) })} />;
      })}
      {gold.map((r) => <path key={`g${r}`} class={`edge ${r === mine ? "mine" : ""}`} d={regions[r]!.d} />)}
      {fresh.map((r) => <path key={`f${r}`} class="fresh" d={regions[r]!.d} />)}
      {castles?.map((side, r) => { if (side === FREE) return null; const { at: [x, y], room } = regions[r]!, size = Math.max(34, Math.min(64, room * 1.5)); return <path key={`c${r}`} class="castle" transform={`translate(${x - size / 2} ${y - size / 2}) scale(${size / 256})`} d={TURRET} />; })}
      {mine !== undefined && gold.includes(mine) && <path class="chosen" transform={`translate(${regions[mine]!.at[0] - 32} ${regions[mine]!.at[1] - 32}) scale(.25)`} d="M232.49,80.49l-128,128a12,12,0,0,1-17,0l-56-56a12,12,0,1,1,17-17L96,183,215.51,63.51a12,12,0,0,1,17,17Z" />}
    </svg>
  );
}

/** Whoever plays alone has no name of their own, and who hides theirs is called by a colour: to themselves both are "you". */
export const sideName = (view: View, n: number, me?: Me | null) => (me && (!me.name || !view.teamNames?.[n]) && view.battle?.alone && me.team === n ? t.you : teamName(view, n));

/** How many regions each side has, always in the same places. */
export function Sides({ view, me }: { view: View; me?: Me | null }) {
  const sides = view.teams!.toSorted((a, b) => a.n - b.n), most = Math.max(...sides.map((side) => side.score));
  return (
    <ol class={`sides of-${sides.length}`}>
      {sides.map(({ n, score, size }) => (
        <li key={n} class={`${teamLook(n)} ${me?.team === n ? "me" : ""} ${score === most ? "ahead" : ""}`} aria-current={me?.team === n || undefined}>
          {view.battle!.robots?.includes(n) && <Icon name="robot" />}<b key={score}>{num(score)}</b><span><strong>{sideName(view, n, me)}</strong>{!view.battle!.alone && !me && <small>{counted(size, "player")}</small>}</span>
        </li>
      ))}
    </ol>
  );
}

/** What the map says now, to this player or, without one, to a whole room. */
export function mapSays(view: View, shapes: Shapes | null, me?: Me | null): { title: string; hint?: string } {
  const { pick, took = [], secret, alone } = view.battle!, taken = took.at(-1);
  const who = (n: number) => sideName(view, n, me), own = (n?: number) => me !== null && me !== undefined && n === me.team;
  if (view.index < 0) return { title: t.battle, hint: t.battleHint };
  if (pick?.from) return { title: secret ? (pick.left > 1 ? t.takeTwo : t.takeLast) : t.takeOne, hint: secret ? t.takeLastHint : alone ? t.takeOneHint : t.takeTeamHint };
  if (secret && !own(taken?.side)) return { title: t.secretTwo, hint: t.secretHint };
  if (pick?.side !== undefined) return { title: fill(t.takes, { who: who(pick.side) }) };
  if (!taken) return { title: t.noneTook, hint: t.noneTookHint };
  const region = secret ? took.map((one) => regionName(shapes, one.region)).join(" + ") : regionName(shapes, taken.region), from = !secret && taken.from !== FREE ? who(taken.from) : null;
  const said = own(taken.side) ? (alone ? [t.youTook, t.youTookFrom] : [t.weTook, t.weTookFrom]) : [t.tookIt, !own(taken.from) ? t.tookFrom : alone ? t.tookYours : t.tookOurs];
  return { title: fill(from ? said[1]! : said[0]!, { who: who(taken.side), region, from: from ?? "" }), hint: secret ? t.takeLastHint : undefined };
}

/** On a phone: the map before the first question and after each. The winners of the question choose their region here. */
export function MapScene({ view, me, say, live }: { view: View; me: Me; say: (m: ToServer) => void; live: boolean }) {
  const battle = view.battle!, { land, pick, took } = battle, shapes = useShapes(battle.country), chooses = Boolean(pick?.from);
  const [sent, setSent] = useState<{ since: number; region: number } | null>(null), came = useRef([0, 0]);
  useEffect(() => void (!live && setSent(null)), [live]); // the line fell before the server had it
  if (came.current[0] !== pick?.since) came.current = [pick?.since ?? 0, Date.now()];
  const left = Math.ceil(useLeft(pick?.from ? pick.until : 0, 100) / 1000);
  const mine = pick && sent?.since === pick.since ? sent.region : pick?.mine;
  const take = (region: number) => {
    if (!live || region === mine || Date.now() - came.current[1]! < TOO_SOON_MS) return;
    setSent({ since: pick!.since, region });
    say({ t: "take", region });
  };
  const { title, hint } = mapSays(view, shapes, me);
  return (
    <main class="map-scene">
      <div class="map-says" role="status"><h1 key={title} class={`pop ${title.length > 44 ? "long" : title.length > 26 ? "some" : ""}`}>{title}</h1>{hint && <p>{hint}</p>}</div>
      <div class="map-time">{chooses && <TimeBar way="goes" since={pick!.since} until={pick!.until}><b class={left <= 3 ? "beat" : ""}>{left}</b></TimeBar>}</div>
      <LandMap shapes={shapes} owners={land!.owners} castles={land!.castles} gold={pick?.from} mine={mine} fresh={pick ? [] : took?.map((one) => one.region)} label={t.mapOf} onTake={chooses ? take : undefined} />
      <Sides view={view} me={me} />
    </main>
  );
}

/** Which sides won the map, and what is said of it. */
export function mapWon(view: View, me?: Me | null): { title: string; won: boolean } {
  const first = view.teams!.filter((team) => team.rank === 1), [one] = first, own = first.some((team) => me !== null && me !== undefined && team.n === me.team);
  if (first.length > 1) return { title: t.mapTied, won: own };
  return { title: own ? (view.battle!.alone ? t.youWonMap : t.weWonMap) : fill(t.wonMap, { who: sideName(view, one!.n, me) }), won: own };
}

/** The end of a battle. Until the winner is told, as it was before the last question; then what that one brought turns to its colour. */
export function MapEnd({ view, me, told }: { view: View; me?: Me | null; told: boolean }) {
  const { country, land, took = [] } = view.battle!, shapes = useShapes(country), owners = [...land!.owners];
  if (!told) for (const { region, from } of took.toReversed()) owners[region] = from;
  const before = told ? view : { ...view, teams: view.teams!.map((team) => ({ ...team, score: owners.filter((owner) => owner === team.n).length })) };
  return <div class="map-end"><LandMap shapes={shapes} owners={owners} castles={land!.castles} fresh={told ? took.map((one) => one.region) : []} label={t.mapOf} /><Sides view={before} me={me} /></div>;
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

/** Before the start: which map they play for, and the way to another one. `more`: whoever runs the game may play for points instead. */
export function BattleChoice({ battle, enough, say }: { battle?: BattleView; enough: boolean; say: (m: ToServer) => void }) {
  const [open, setOpen] = useState(false), near = useCountry();
  return (
    <>
      <button type="button" class="switch" role="switch" aria-checked={Boolean(battle)} disabled={!enough} onClick={() => say({ t: "battle", country: battle ? null : near })}><i /><span><strong>{t.battle}</strong><small>{enough ? t.battleHint : t.battleFew}</small></span></button>
      {battle && <p class="of-country"><Icon name="map" /><b>{countryName(battle.country)}</b><button type="button" class="btn small quiet" onClick={() => setOpen(true)}>{t.change}</button></p>}
      {open && battle && <Dialog onClose={() => setOpen(false)} label={t.whichMap}><h2>{t.whichMap}</h2><CountryList now={battle.country} onPick={(country) => (say({ t: "battle", country }), setOpen(false))} /></Dialog>}
    </>
  );
}
