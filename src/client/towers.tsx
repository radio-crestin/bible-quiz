/**
 * The towers of a base in a battle for a map: on the map, on each side's card and over a question. One drawing for all, in strong light and shade with a white rim, so that it is seen at once on any land where it is as small as a fingernail.
 * Each part has its colour written on it, as the app takes from the style sheets only what a whole tower does; the roofs have the colour of the side, as letters would have it.
 */
type Part = [d: string, fill: string, line?: [colour: string, wide: number]];
const LINE = "#0d1b5e", LIGHT = "#fff8e6", STONE = "#f2dcae", SHADE = "#c4975a", RIM = "#fff";
const ROOF = "currentColor", DARK = "#0000004d", SHINE = "#ffffff80";

/** A slim tower that stands on 0,0 and is 128 high without its flag: its rim, its flag in two parts, then the tower. */
const SLIM = "M-22 0Q0 7 22 0L17-13V-55L25-65V-92H19L0-128L-19-92H-25V-65L-17-55V-13Z";
const TOWER: Part[] = [
  [SLIM, RIM, [RIM, 23]],
  ["M0-127V-154", "none", [LINE, 5]],
  ["M1-153L28-144L1-134Z", RIM, [LINE, 4.5]],
  [SLIM, LINE, [LINE, 11]],
  ["M-21-85L0-128L21-85Z", ROOF],
  ["M0-128L21-85H6Z", DARK],
  ["M-4-117L-14-92H-8Z", SHINE],
  ["M-17-58H17V-13L22 0Q0 7-22 0L-17-13Z", STONE],
  ["M-17-58H-7V-13L-9 4Q-16 3-22 0L-17-13Z", LIGHT],
  ["M17-58H7V-13L9 4Q16 3 22 0L17-13Z", SHADE],
  ["M-25-92Q-20-90-14-89V-81Q-10-80-5-80V-88Q0-87.500 5-88V-80Q10-80 14-81V-89Q20-90 25-92V-65L17-55Q0-51-17-55L-25-65Z", STONE],
  ["M-25-92Q-20-90-14-89V-81L-11-80.500V-53.500L-17-55L-25-65Z", LIGHT],
  ["M25-92Q20-90 14-89V-81L9-80.500L8-53L17-55L25-65Z", SHADE],
  ["M-17-54Q0-50 17-54M-17-12Q0-8 17-12", "none", [LINE, 4]],
  ["M-6-24V-35Q-5-41 0-44Q5-41 6-35V-24Z", LINE],
];
/** The great tower in the middle, with the gate: its parts in the same order. */
const BROAD = "M-35 0Q0 9 35 0L28-14V-62L37-74V-103H29L0-146L-29-103H-37V-74L-28-62V-14Z";
const KEEP: Part[] = [
  [BROAD, RIM, [RIM, 23]],
  ["M0-145V-178", "none", [LINE, 6]],
  ["M1-177L37-165L1-153Z", RIM, [LINE, 5]],
  [BROAD, LINE, [LINE, 11]],
  ["M-31-95L0-146L31-95Z", ROOF],
  ["M0-146L31-95H9Z", DARK],
  ["M-6-132L-21-103H-13Z", SHINE],
  ["M-28-65H28V-14L35 0Q0 9-35 0L-28-14Z", STONE],
  ["M-28-65H-14V-14L-17 5Q-27 3-35 0L-28-14Z", LIGHT],
  ["M28-65H13V-14L16 5Q27 3 35 0L28-14Z", SHADE],
  ["M-37-103Q-30-101-22-100V-91Q-16-90-9-89.500V-99Q0-98.500 9-99V-89.500Q16-90 22-91V-100Q30-101 37-103V-74L28-62Q0-56-28-62L-37-74Z", STONE],
  ["M-37-103Q-30-101-22-100V-91L-17-90.500V-59.500L-28-62L-37-74Z", LIGHT],
  ["M37-103Q30-101 22-100V-91L15-90.500L13-59L28-62L37-74Z", SHADE],
  ["M-28-61Q0-55 28-61", "none", [LINE, 4.5]],
  ["M-15 5V-24Q-13-39 0-46Q13-39 15-24V5Q0 7-15 5Z", LINE],
  ["M-9 2V-22Q-8-32 0-37Q8-32 9-22V2Z", "#3b2a78"],
];
/** What is left of a tower: the stump of its wall, and its stones before it. */
const FALLEN: Part[] = [
  ["M-34 1L-28-14V-33L-20-37L-12-29L-3-34L4-27L18-31L31-20L35-4L28 4L4 6L-16 5Z", RIM, [RIM, 23]],
  ["M-34 1L-28-14V-33L-20-37L-12-29L-3-34L4-27L18-31L31-20L35-4L28 4L4 6L-16 5Z", LINE, [LINE, 10]],
  ["M-33 0L-28-13V-32L-20-36L-12-28L-3-33L3-25V0Z", STONE],
  ["M-33 0L-28-13V-32L-20-36L-17-33V0Z", LIGHT],
  ["M1-8L6-24L18-30L30-19L33-6L20 0Z", SHADE, [LINE, 3.5]],
  ["M1-8L6-24L18-30L15-10Z", STONE],
  ["M-20 3L-17-9L-7-14L5-8L7 4Z", LIGHT, [LINE, 3.5]],
  ["M7 4L10-7L23-11L33-2L27 4Z", STONE, [LINE, 3.5]],
];
const drawn = (parts: Part[]) => parts.map(([d, fill, line], i) => <path key={i} d={d} fill={fill} {...(line && { stroke: line[0], "stroke-width": line[1], "stroke-linejoin": "round", "stroke-linecap": "round" })} />);

/** Where the three stand beside one another, and when each falls: the great one is the last. `last`: it stands while there are more towers than this. */
export const PLACES = [{ x: -52, last: 1, great: false }, { x: 52, last: 2, great: false }, { x: 0, last: 0, great: true }] as const;
export const WIDE = 184; // all three with their rim
export const FOOT = 64; // how far below the middle of a region they stand
const partsOf = (great: boolean, stands: boolean) => (stands ? (great ? KEEP : TOWER) : FALLEN);
/** The white rim, which lies under all three, and the tower on it. */
export const rimOf = (great: boolean, stands: boolean) => drawn(partsOf(great, stands).slice(0, 1));
export const towerOf = (great: boolean, stands: boolean) => drawn(partsOf(great, stands).slice(1));
/** What flies as one comes down: a cloud of dust, and stones. */
export const DUST = drawn([["M-46 6C-62 4-62-20-44-20C-46-42-18-48-10-34C-2-54 30-48 28-28C48-36 64-12 46-2C48 8 30 10 22 6C10 12-8 12-16 6C-26 12-40 12-46 6Z", "#fffaf0", [SHADE, 5]], ["M-30-8C-32-22-14-26-8-16M8-20C14-32 32-26 30-12", "none", ["#e0c08c", 5]]]);
export const CHIP = drawn([["M-8 2L-5-7L4-8L9-1L3 7L-5 7Z", STONE, [LINE, 4]]]);

/** One tower among words, without its flag: of a side's three, whether it still stands. */
export const TowerSign = ({ great, stands }: { great: boolean; stands: boolean }) => <svg class={`tower-sign ${stands ? "" : "gone"}`} viewBox="-46 -158 92 176" aria-hidden="true">{drawn(stands ? partsOf(great, true).filter((_, i) => i !== 1 && i !== 2) : FALLEN)}</svg>;
/** A side's three towers, as many as still stand. */
export const Towers = ({ left, label }: { left: number; label: string }) => <span class="towers" role="img" aria-label={label}>{[0, 2, 1].map((i) => { const { last, great } = PLACES[i]!, stands = left > last; return <TowerSign key={`${i} ${stands}`} great={great} stands={stands} />; })}</span>;
