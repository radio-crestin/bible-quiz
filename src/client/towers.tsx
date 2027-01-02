/**
 * The towers of a base in a battle for a map: on the map, on each side's card and over a question. One drawing for all, in strong light and shade with a white rim, so that it is seen at once on any land where it is as small as a fingernail.
 * Each part has its colour written on it, as the app takes from the style sheets only what a whole tower does; the roofs have the colour of the side, as letters would have it.
 */
type Part = [d: string, fill: string, line?: [colour: string, wide: number]];
const LINE = "#0d1b5e", LIGHT = "#fff8e6", STONE = "#f2dcae", SHADE = "#c4975a", RIM = "#fff";
const ROOF = "currentColor", DARK = "#0000004d", SHINE = "#ffffff80";

/** How wide the white line is drawn around each. */
export const RIM_WIDE = 23;
/** A slim tower that stands on 0,0 and is 112 high: its rim, then the tower. */
export const SLIM = "M-22 0Q0 7 22 0L17-13V-39L25-49V-76H19L0-112L-19-76H-25V-49L-17-39V-13Z";
const TOWER: Part[] = [
  [SLIM, RIM, [RIM, RIM_WIDE]],
  [SLIM, LINE, [LINE, 11]],
  ["M-21-69L0-112L21-69Z", ROOF],
  ["M0-112L21-69H6Z", DARK],
  ["M-4-101L-14-76H-8Z", SHINE],
  ["M-17-42H17V-13L22 0Q0 7-22 0L-17-13Z", STONE],
  ["M-17-42H-7V-13L-9 4Q-16 3-22 0L-17-13Z", LIGHT],
  ["M17-42H7V-13L9 4Q16 3 22 0L17-13Z", SHADE],
  ["M-25-76Q-20-74-14-73V-65Q-10-64-5-64V-72Q0-71.5 5-72V-64Q10-64 14-65V-73Q20-74 25-76V-49L17-39Q0-36-17-39L-25-49Z", STONE],
  ["M-25-76Q-20-74-14-73V-65L-11-64.5V-37.5L-17-39L-25-49Z", LIGHT],
  ["M25-76Q20-74 14-73V-65L9-64.5L8-37L17-39L25-49Z", SHADE],
  ["M-17-38Q0-35 17-38M-17-12Q0-8 17-12", "none", [LINE, 4]],
  ["M-6-18V-26Q-5-31 0-33Q5-31 6-26V-18Z", LINE],
];
/** The great tower in the middle, with the gate: its parts in the same order. */
export const BROAD = "M-35 0Q0 9 35 0L28-14V-48L37-60V-89H29L0-132L-29-89H-37V-60L-28-48V-14Z";
const KEEP: Part[] = [
  [BROAD, RIM, [RIM, RIM_WIDE]],
  [BROAD, LINE, [LINE, 11]],
  ["M-31-81L0-132L31-81Z", ROOF],
  ["M0-132L31-81H9Z", DARK],
  ["M-6-118L-21-89H-13Z", SHINE],
  ["M-28-51H28V-14L35 0Q0 9-35 0L-28-14Z", STONE],
  ["M-28-51H-14V-14L-17 5Q-27 3-35 0L-28-14Z", LIGHT],
  ["M28-51H13V-14L16 5Q27 3 35 0L28-14Z", SHADE],
  ["M-37-89Q-30-87-22-86V-77Q-16-76-9-75.5V-85Q0-84.5 9-85V-75.5Q16-76 22-77V-86Q30-87 37-89V-60L28-48Q0-43-28-48L-37-60Z", STONE],
  ["M-37-89Q-30-87-22-86V-77L-17-76.5V-45.5L-28-48L-37-60Z", LIGHT],
  ["M37-89Q30-87 22-86V-77L15-76.5L13-45L28-48L37-60Z", SHADE],
  ["M-28-47Q0-42 28-47", "none", [LINE, 4.5]],
  ["M-15 5V-22Q-13-34 0-39Q13-34 15-22V5Q0 7-15 5Z", LINE],
  ["M-9 2V-20Q-8-28 0-32Q8-28 9-20V2Z", "#3b2a78"],
];
/** What is left of a tower: the stump of its wall, and its stones before it. */
const FALLEN: Part[] = [
  ["M-34 1L-28-14V-33L-20-37L-12-29L-3-34L4-27L18-31L31-20L35-4L28 4L4 6L-16 5Z", RIM, [RIM, RIM_WIDE]],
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
export const PLACES = [{ x: -47, last: 1, great: false }, { x: 47, last: 2, great: false }, { x: 0, last: 0, great: true }] as const;
export const GREAT_DOWN = 5; // the great one stands a little before the others
const partsOf = (great: boolean, stands: boolean) => (stands ? (great ? KEEP : TOWER) : FALLEN);
/** The white rim, which lies under all three, and the tower on it. */
export const rimOf = (great: boolean, stands: boolean) => drawn(partsOf(great, stands).slice(0, 1));
export const towerOf = (great: boolean, stands: boolean) => drawn(partsOf(great, stands).slice(1));
/** What flies as one comes down: a cloud of dust, and stones. */
export const DUST = drawn([["M-46 6C-62 4-62-20-44-20C-46-42-18-48-10-34C-2-54 30-48 28-28C48-36 64-12 46-2C48 8 30 10 22 6C10 12-8 12-16 6C-26 12-40 12-46 6Z", "#fffaf0", [SHADE, 5]], ["M-30-8C-32-22-14-26-8-16M8-20C14-32 32-26 30-12", "none", ["#e0c08c", 5]]]);
export const CHIP = drawn([["M-8 2L-5-7L4-8L9-1L3 7L-5 7Z", STONE, [LINE, 4]]]);

/** One tower among words: of a side's three, whether it still stands. */
export const TowerSign = ({ great, stands }: { great: boolean; stands: boolean }) => <svg class={`tower-sign ${stands ? "" : "gone"}`} viewBox="-46 -146 92 164" aria-hidden="true">{drawn(stands ? partsOf(great, true) : FALLEN)}</svg>;
/** A side's three towers, as many as still stand. */
export const Towers = ({ left, label }: { left: number; label: string }) => <span class="towers" role="img" aria-label={label}>{[0, 2, 1].map((i) => { const { last, great } = PLACES[i]!, stands = left > last; return <TowerSign key={`${i} ${stands}`} great={great} stands={stands} />; })}</span>;
