import { beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { strokesOf } from "../app/strokes";
import type { News } from "../src/shared/battle";
import type { View } from "../src/shared/protocol";

const kept = new Map<string, string>();
const phone = { felt: [] as number[], touched: true, trembles: true };
Object.assign(globalThis, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } });
Object.defineProperties(navigator, {
  vibrate: { configurable: true, get: () => (phone.trembles ? (ms: number) => phone.felt.push(ms) : undefined) },
  userActivation: { configurable: true, get: () => ({ hasBeenActive: phone.touched }) },
});
const { feelAnswer, feelMoved, feelView, hitOf } = await import("../src/client/feel");

const CODE = "123456";
const see = (phase: View["phase"], index: number, type: "question" | "info" = "question", me = true) =>
  feelView(CODE, { phase, index, slide: index < 0 ? null : { type }, me: me ? {} : undefined } as unknown as View);
beforeEach(() => (kept.clear(), Object.assign(phone, { felt: [], touched: true, trembles: true })));

/** A game of `questions`, each view sent `again` times: a tally, a reload and a lost connection all show the same moment once more. */
const game = (questions: number, again: number, answers = true) => {
  const times = (what: () => void) => { for (let i = 0; i < again; i++) what(); };
  times(() => see("lobby", -1));
  for (let q = 0; q < questions; q++) {
    times(() => see("ready", q));
    times(() => see("open", q));
    if (answers) times(() => feelAnswer(CODE, q)); // sent again after the line fell
    for (const phase of ["open", "reveal", "board"] as const) times(() => see(phase, q));
  }
  times(() => see("podium", questions - 1));
};

test("a phone trembles once for each new question and once for each answer, however often a moment is seen again", () => {
  for (const again of [1, 2, 5]) {
    phone.felt = [];
    game(7, again);
    expect(phone.felt.length).toBe(14);
    for (const ms of phone.felt) expect(ms).toBeWithin(10, 60); // short
  }
  phone.felt = [];
  game(3, 2, false);
  expect(phone.felt.length).toBe(3);
});

test("the next game with the same code is felt from its first question, also when that was the last one's number", () => {
  game(1, 1);
  game(1, 1);
  expect(phone.felt.length).toBe(4);
});

test("an iPhone, which has strokes but none of a length, feels each thing of a battle too, for as long, and a region won otherwise than one lost", () => {
  const felt = (["attack", "base", "won", "took", "rebuilt", "held", "tower", "fell"] as const).flatMap((what) => [1, 2].map((mine) => hitOf([{ what, side: 1, of: 2 } as News], mine))).filter((ms) => ms !== undefined);
  expect(felt.length).toBe(11);
  for (const ms of felt) {
    const strokes = strokesOf(ms), starts = ms.flatMap((_, i) => (i % 2 ? [] : [ms.slice(0, i).reduce((a, b) => a + b, 0)])), whole = ms.reduce((a, b) => a + b, 0);
    expect(strokes.map(({ at }) => at)).toEqual(expect.arrayContaining(starts)); // each tremble begins when it should
    expect(strokes.at(-1)!.at).toBeWithin(Math.max(0, whole - 90), whole); // and the last one lasts
    for (const [i, { at }] of strokes.entries()) expect(at - (strokes[i - 1]?.at ?? -99)).toBeGreaterThanOrEqual(40); // near ones are still felt one by one
  }
  const took = { what: "took", side: 1, of: 2 } as News, how = (mine: number) => strokesOf(hitOf([took], mine)!).map((one) => one.how);
  expect(how(1)).toEqual(["medium", "heavy"]);
  expect(how(2)).toEqual(["heavy", "heavy", "heavy", "heavy"]);
});

test("being moved to another team is news once each time, however often the phone hears of it", () => {
  expect([feelMoved(CODE, 5), feelMoved(CODE, 5), feelMoved(CODE, 9), feelMoved(CODE, 9)]).toEqual([true, false, true, false]);
  expect(phone.felt.length).toBe(2);
});

test("nothing trembles for who only looks, on a slide without a question, or before a touch; and a phone that cannot raises no error", () => {
  see("ready", 0, "question", false);
  see("ready", 0, "info");
  expect(phone.felt).toEqual([]);
  phone.touched = false;
  see("ready", 0);
  phone.touched = true;
  see("open", 0); // after a reload: too late, the question is not new
  expect(phone.felt).toEqual([]);
  phone.trembles = false;
  game(2, 1);
  expect(phone.felt).toEqual([]);
});

test("only the big screen, the window for its music, the page of somebody who plays alone and a video can make a sound, and only a game's phone trembles", () => {
  const files = (readdirSync("src/client", { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));
  const that = (use: RegExp) => files.filter((f) => use.test(readFileSync(`src/client/${f}`, "utf8"))).sort();
  expect(that(/from "\.\.?\/sound"/)).toEqual(["alone.ts", "cues.ts", "film.tsx", "music.ts", "pages/music.tsx", "pages/screen.tsx", "tune.ts"]); // the last one only passes on what was chosen
  expect(that(/new Audio|AudioContext\(|<audio|\.play\(\)/)).toEqual(["film.tsx", "music.ts", "sound.ts"]);
  expect(that(/from "\.\/music"|from "\.\.\/music"/)).toEqual(["alone.ts", "pages/host.tsx", "pages/music.tsx", "pages/play.tsx", "pages/screen.tsx", "tune.ts"]);
  expect(that(/\bwakeAlone\b/)).toEqual(["alone.ts", "pages/home.tsx", "pages/together.tsx", "start.tsx"]); // each press that leads into a game alone: its first question is then heard
  expect(that(/vibrate/)).toEqual(["feel.ts"]);
  expect(that(/\/feel"/)).toEqual(["pages/play.tsx", "reveal.tsx"]); // the second: the drums at the end, on a player's phone
});

test("each hymn is there, short enough to come at once, with where it comes from", () => {
  const listed = [...readFileSync("src/client/music.ts", "utf8").matchAll(/^  "([a-z-]+)": \{ ro: "/gm)].map((m) => m[1]!);
  expect(listed.length).toBeWithin(5, 9);
  expect(readdirSync("src/client/hymns").sort()).toEqual(listed.map((h) => `${h}.mp3`).sort());
  const record = readFileSync("docs/hymns.md", "utf8");
  for (const hymn of listed) {
    expect(record).toContain(`| \`${hymn}.mp3\` |`);
    expect(Bun.file(`src/client/hymns/${hymn}.mp3`).size).toBeWithin(200_000, 1_500_000);
  }
  expect(existsSync("scripts/make/hymns.py")).toBe(true);
});

test("in a battle a phone trembles for a region won, for one lost and for a tower that falls, each in a way of its own, and for nothing that others do among themselves", () => {
  const at = (what: string, side: number, of?: number) => [{ what, side, of, region: 4 }] as Parameters<typeof hitOf>[0], ms = (hit?: number[]) => hit?.reduce((all, one) => all + one, 0) ?? 0;
  const mine = 0, all = { won: hitOf(at("took", 0, 1), mine), free: hitOf(at("won", 0), mine), lost: hitOf(at("took", 1, 0), mine), theirTower: hitOf(at("tower", 0, 1), mine), myTower: hitOf(at("tower", 1, 0), mine), conquered: hitOf(at("fell", 0, 1), mine), fell: hitOf(at("fell", 1, 0), mine) };
  for (const [what, hit] of Object.entries(all)) expect([what, ms(hit) >= 120 && ms(hit) <= 900]).toEqual([what, true]); // felt, and over before the next moment
  expect(all.free).toEqual(all.won);
  expect(new Set([all.won, all.lost, all.theirTower, all.myTower, all.conquered, all.fell].map(String)).size).toBe(6);
  expect([ms(all.lost) > ms(all.won), ms(all.myTower) > ms(all.theirTower), ms(all.fell) > ms(all.myTower)]).toEqual([true, true, true]);
  for (const what of ["attack", "won", "took", "held", "tower", "fell", "rebuilt", "base"]) expect([what, hitOf(at(what, 1, 2), mine)]).toEqual([what, undefined]);
  // Three win at once: each feels their own.
  expect(hitOf([...at("won", 2), ...at("won", 0)], mine)).toEqual(all.won);
  const seen = (since: number) => feelView(CODE, { phase: "map", index: 3, since, slide: null, me: { team: mine }, battle: { news: at("tower", 0, 1) } } as unknown as View);
  seen(1); seen(1); // told again, or after a reload
  expect(phone.felt as unknown[]).toEqual([all.theirTower]);
  seen(2);
  phone.touched = false; seen(3); // a page just opened again may not
  phone.trembles = false; phone.touched = true; seen(4); // and an iPhone's browser can't
  expect(phone.felt.length).toBe(2);
});
