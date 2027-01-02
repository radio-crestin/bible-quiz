import { beforeAll, describe, expect, test, setDefaultTimeout } from "bun:test";
import { CLOSED, type Chosen, ownWay } from "../src/shared/protocol";
import { everyReady } from "../scripts/quizzes/load";
import { GONE } from "../src/worker/shelf";
import { OLD_SITE, Person, READY, SITE, Seat, stepsSince } from "./support";

// Accounts are slow to make on purpose, and slower on a busy machine.
setDefaultTimeout(20_000);

const t = (ro: string, en: string) => ({ ro, en });
// Time enough to answer, however busy the computer is: only `quick` is about the clock.
const quiz = {
  format: "bible-quiz/1",
  title: t("Probă", "Trial"),
  autoAdvance: false, // the host leads, except where a test says otherwise
  slides: [
    { type: "question", text: t("Cine a construit corabia?", "Who built the ark?"), options: [{ text: t("Lot", "Lot") }, { text: t("Noe", "Noah"), correct: true }, { text: t("Sem", "Shem") }], seconds: 240, reference: t("Geneza 6:14", "Genesis 6:14") },
    { type: "info", text: t("Pauză", "Break") },
    { type: "question", text: t("O întrebare citită cu glas tare", "A question read aloud"), showText: false, options: [{ text: t("Da", "Yes"), correct: true }, { text: t("Nu", "No") }], seconds: 240, points: "double" },
  ],
};
const quick = { ...quiz, slides: quiz.slides.map((s) => (s.type === "question" ? { ...s, seconds: 5 } : s)) };

let ana: Person;
let dan: Person;
beforeAll(async () => {
  [ana, dan] = await Promise.all([Person.signedUp("ana"), Person.signedUp("dan")]);
});

const game = async (person: Person, body: unknown = quiz) => {
  const made = await person.send("POST", "/api/quizzes", body);
  expect(made.status).toBe(201);
  const started = await person.send("POST", "/api/games", { quizId: made.body.id });
  expect(started.status).toBe(201);
  return started.body as { code: string; token: string };
};

/** Every one of them sees it. The host too, before a press of theirs: the site leaves out one that names a step already past. */
const together = (phase: Parameters<Seat["phase"]>[0], index: number, ...seats: Seat[]) => Promise.all(seats.map((s) => s.phase(phase, index)));

describe.concurrent("a live game", () => {
  test("stays in step on every screen, from the lobby to the podium", async () => {
    const { code, token } = await game(ana);
    const host = await Seat.open(code, { role: "host", token });
    const screen = await Seat.open(code, { role: "screen" });
    const [p1, p2, p3] = await Promise.all([1, 2, 3].map(() => Seat.player(code)));
    await screen.until((s) => s.view?.names?.length === 3);
    const everyone = [host, screen, p1!, p2!, p3!];
    // A screen opened from its link shows the game, and is not told of a step that it cannot take. The host's own can take it.
    const own = await Seat.open(code, { role: "screen", token });
    await own.until((s) => s.view !== null);
    expect([host, own, screen, p1!].map((s) => s.view!.next)).toEqual(["start", "start", null, null]);

    host.next();
    await Promise.all(everyone.map((s) => s.phase("open", 0)));
    // All were told the same moment to open and to close.
    expect(new Set(everyone.map((s) => `${s.view!.opensAt}-${s.view!.closesAt}`)).size).toBe(1);
    await Bun.sleep(Math.max(0, p1!.view!.opensAt - Date.now()) + 50);
    p1!.answer(1);
    p2!.answer(0);
    await screen.until((s) => s.heard.at(-1)!.includes('"answered":2'));
    for (const seat of [p1!, p2!, p3!, screen, own]) expect(seat.heard.join("")).not.toMatch(/"correct"|"counts"|"reference"|Geneza/);
    expect(host.heard.join("")).not.toMatch(/"correct":\[\d|"counts"|"reference"|Geneza/);

    // The third phone loses its connection, comes back as the same person, and can still answer.
    const { id, token: secret } = p3!.joined!;
    p3!.leave();
    const back = await Seat.open(code, { role: "player", id, token: secret });
    await back.phase("open", 0); // everyone else had answered: the question waited for it
    back.answer(1);
    await back.phase("reveal", 0); // and closed without waiting for the clock
    expect(Date.now()).toBeLessThan(back.view!.closesAt);
    expect(back.view!.me).toMatchObject({ name: p3!.name, result: { answered: true, right: true } });

    await Promise.all([host, screen, p1!, p2!].map((s) => s.phase("reveal", 0)));
    expect(p1!.view!.me!.result).toMatchObject({ right: true });
    expect(p1!.view!.me!.score).toBeGreaterThan(900);
    expect(p2!.view!.me).toMatchObject({ score: 0, result: { right: false } });
    for (const seat of [screen, p1!, p2!]) expect(seat.view!.slide).toMatchObject({ correct: [1], counts: [1, 2, 0] });
    // Who chose what is told only to a player who asks, and not before now.
    const asked = async (seat: Seat) => (seat.say({ t: "whoChose" }), await seat.until((s) => s.heard.some((m) => m.startsWith('{"t":"chosen"'))), JSON.parse(seat.heard.find((m) => m.startsWith('{"t":"chosen"'))!) as Chosen);
    const names = (await asked(p1!)).options.map((o) => o.names.map((p) => p.name).toSorted());
    expect(names).toEqual([[p2!.name], [p1!.name, back.name].toSorted(), []]);
    screen.say({ t: "whoChose" });
    expect([screen, p2!].flatMap((s) => s.heard).join()).not.toMatch(/"chosen"/);

    host.next();
    await together("board", 0, host, screen);
    expect(screen.view!.top!.map((r) => r.name)[2]).toBe(p2!.name); // the only one without a point
    host.next();
    await together("info", 1, host, back);
    host.next();
    await together("ready", 2, host, screen, back);
    expect(host.view!.slide!.text!.ro).toContain("glas tare");
    host.next();
    await Promise.all([back, p1!, p2!].map((s) => s.phase("open", 2)));
    await Bun.sleep(Math.max(0, back.view!.opensAt - Date.now()) + 20);
    for (const s of [back, p1!, p2!]) s.answer(0);
    await together("reveal", 2, host, screen); // all answered: it closes without waiting for the clock
    for (const s of [back, p1!, p2!, screen]) expect(s.heard.join("")).not.toContain("glas tare");
    host.next();
    await back.phase("podium");
    expect(back.view!.top).toHaveLength(3);
    host.say({ t: "end" });
    await back.until((s) => s.closed === CLOSED.gone);
    expect(await new Person().send("GET", `/api/games/${code}`)).toMatchObject({ status: 410, body: { error: "ended" } }); // and not that there never was one
  }, 30_000);

  test("whenever a phone, the projector or the host lets go, it comes back to the same moment of the same game", async () => {
    const { code, token } = await game(ana, { ...quiz, slides: [quiz.slides[0]] });
    let host = await Seat.open(code, { role: "host", token });
    let screen = await Seat.open(code, { role: "screen" });
    const stayed = await Seat.player(code);
    let phone = await Seat.player(code);
    const pass = { id: phone.joined!.id, token: phone.joined!.token };
    const reload = async (phase: Parameters<Seat["phase"]>[0]) => {
      const [left] = await Promise.all([stayed.phase(phase).then(() => stayed.view!), ...[host, screen, phone].map((s) => s.phase(phase))]);
      const { choice, score, name } = phone.view!.me!;
      for (const s of [host, screen, phone]) s.leave();
      [host, screen, phone] = await Promise.all([Seat.open(code, { role: "host", token }), Seat.open(code, { role: "screen" }), Seat.open(code, { role: "player", ...pass })]);
      await Promise.all([host, screen, phone].map((s) => s.until((s) => s.view !== null)));
      for (const view of [host, screen, phone].map((s) => s.view!)) {
        // By the game's own clock, the countdown may have ended before this one was back: then it is where whoever stayed is now.
        const wentOn = phase === "ready" && view.phase === "open" && view.now >= left.opensAt;
        if (wentOn) await stayed.phase("open");
        const { index, opensAt, closesAt, since } = wentOn ? stayed.view! : left;
        expect(view).toMatchObject({ phase: wentOn ? "open" : phase, index, opensAt, closesAt, since });
      }
      expect(phone.view!.me).toMatchObject({ id: pass.id, name, choice, score });
    };
    await reload("lobby");
    host.next();
    await reload("ready");
    await phone.phase("open");
    await Bun.sleep(Math.max(0, phone.view!.opensAt - Date.now()) + 50);
    phone.answer(1);
    await phone.until((s) => s.view!.me!.choice !== null);
    await reload("open");
    phone.answer(0); // one answer each, also after a reload
    stayed.answer(0);
    await reload("reveal");
    expect(phone.view!.me).toMatchObject({ choice: [1], result: { right: true } });
    host.next();
    await reload("podium");
    expect(phone.view!.me!.score).toBeGreaterThan(900);
    expect(screen.view!.players).toBe(2);
  }, 60_000);

  test("moves on by itself from Start to the podium, with the host's page closed and no step twice", async () => {
    const { autoAdvance: _, ...asSaved } = quick; // a file from before this setting
    const { code, token } = await game(ana, { ...asSaved, slides: [quick.slides[0], quick.slides[1], quick.slides[0]] });
    const host = await Seat.open(code, { role: "host", token });
    const [screen, phone] = [await Seat.open(code, { role: "screen" }), await Seat.player(code)];
    await host.until((s) => s.view?.names?.length === 1);
    host.next();
    await host.phase("ready", 0);
    expect(host.view!.auto).toBe(true);
    host.leave();
    await phone.phase("open", 0);
    await Bun.sleep(Math.max(0, phone.view!.opensAt - Date.now()) + 50);
    phone.answer(1);
    await phone.phase("reveal", 0);
    // The host comes back to the same moment, and sees when it goes on.
    const back = await Seat.open(code, { role: "host", token });
    await back.until((s) => s.view !== null);
    expect(back.view!.movesAt).toBeGreaterThan(back.view!.since);
    back.leave();
    await Promise.all([screen, phone].map((s) => s.until((s) => s.view!.phase === "podium", 55_000)));
    const steps = (s: Seat) => s.heard.map((m) => JSON.parse(m)).filter((m) => m.t === "view" && m.phase !== "lobby").map((v) => `${v.phase} ${v.index}`).filter((x, i, all) => x !== all[i - 1]);
    const whole = ["ready 0", "open 0", "reveal 0", "board 0", "info 1", "ready 2", "open 2", "reveal 2", "podium 2"];
    expect(steps(phone)).toEqual(whole);
    expect(steps(screen)).toEqual(whole);
  }, 70_000);

  test("whoever opens the big screen from its public link sees the game, and can neither lead it nor read an answer early", async () => {
    const { code, token } = await game(ana);
    const [host, phone] = [await Seat.open(code, { role: "host", token }), await Seat.player(code)];
    const screens = await Promise.all([undefined, "", "not-the-host", phone.joined!.token].map((key) => Seat.open(code, { role: "screen", token: key })));
    await host.until((s) => s.view!.screens === screens.length && s.view!.players === 1);
    const meddle = () => {
      for (const s of screens) {
        const { phase, index } = s.view!;
        s.say({ t: "next", phase, index });
        s.say({ t: "auto", on: true });
        s.say({ t: "kick", id: phone.joined!.id });
        s.say({ t: "end" });
        s.say({ t: "again" });
        s.say({ t: "hello", role: "host", token: "" });
        s.say({ t: "answer", index, choice: [1] });
      }
    };
    await Promise.all(screens.map((s) => s.phase("lobby")));
    meddle();
    await Bun.sleep(300);
    expect(host.view).toMatchObject({ phase: "lobby", auto: false, players: 1 });
    host.next();
    await Promise.all(screens.map((s) => s.phase("open", 0)));
    await Bun.sleep(Math.max(0, phone.view!.opensAt - Date.now()) + 50);
    meddle();
    await Bun.sleep(300);
    expect(host.view).toMatchObject({ phase: "open", index: 0, auto: false, players: 1, answered: 0 });
    for (const s of screens) expect(s.heard.join("")).not.toMatch(/"correct"|"counts"|"reference"|Geneza|"token"|"auto"/);
    phone.answer(1);
    await Promise.all(screens.map((s) => s.phase("reveal", 0)));
    expect(screens[0]!.view!.slide!.correct).toEqual([1]);
    host.say({ t: "end" });
    await Promise.all(screens.map((s) => s.phase("podium")));
    // The link holds for the next game of the same group, and says so when the game is gone.
    host.say({ t: "again" });
    await Promise.all(screens.map((s) => s.phase("lobby")));
    host.say({ t: "end" });
    await host.until((s) => s.closed === CLOSED.gone);
    const late = await Seat.open(code, { role: "screen" });
    await Promise.all([...screens, late].map((s) => s.until((s) => s.closed === CLOSED.gone)));
  });

  test("the music that the host chooses reaches the big screens anywhere, and nobody else chooses it or hears of it", async () => {
    const { code, token } = await game(ana);
    const [host, screen, phone] = [await Seat.open(code, { role: "host", token }), await Seat.open(code, { role: "screen" }), await Seat.player(code)];
    await screen.phase("lobby");
    expect(screen.view!.music).toBeUndefined();
    const chosen = { choice: "amazing-grace", loud: 40, effects: 0, off: false };
    host.say({ t: "music", ...chosen });
    await screen.until((s) => s.view?.music?.choice === "amazing-grace");
    expect(screen.view!.music).toEqual(chosen);
    for (const other of [screen, phone]) other.say({ t: "music", choice: "none", loud: 100, off: true });
    for (const wrong of [{ choice: "<b>" }, { choice: 7 }, { choice: "x".repeat(41) }, { loud: 101 }, { loud: -1 }, { loud: "a" }, { effects: 101 }, { effects: "a" }, { effects: null }, { off: "yes" }]) host.say({ t: "music", ...chosen, ...wrong } as never);
    const heard = screen.heard.length;
    host.say({ t: "music", ...chosen }); // the same again, as after a lost connection: the screen may have changed it meanwhile
    host.say({ t: "music", ...chosen, off: true });
    await screen.until((s) => s.view?.music?.off === true);
    expect(screen.heard.slice(heard).filter((m) => m.includes('"music"')).length).toBe(1);
    const late = await Seat.open(code, { role: "screen" });
    await late.until((s) => s.view?.music?.off === true); // opened later, or again
    expect(late.view!.music).toEqual({ ...chosen, off: true });
    expect(phone.heard.join("")).not.toContain("music");
    host.say({ t: "music", ...chosen, off: true, effects: 55 }); // only this one moved
    await screen.until((s) => s.view?.music?.effects === 55);
    host.say({ t: "music", choice: "none", loud: 10, off: true }); // from a page opened before there were two volumes
    await screen.until((s) => s.view?.music?.choice === "none");
    expect(screen.view!.music).toEqual({ choice: "none", loud: 10, off: true });
  }, 30_000);

  test("everyone types their name: it is cleaned, an empty one is none, and no two are alike", async () => {
    const { code, token } = await game(ana);
    const host = await Seat.open(code, { role: "host", token });
    const phone = await Seat.open(code, { role: "player" });
    for (const nothing of ["", "  \u200b ", undefined as never, 7 as never]) phone.say({ t: "join", name: nothing }); // no name: nothing happens
    phone.say({ t: "join", name: "Robot 7" }); // only the site's own are called that
    await phone.until((s) => s.heard.some((m) => m.includes('"taken"')));
    expect(phone.joined).toBeNull();
    phone.say({ t: "join", name: "  Ion \u202e  Popescu\n" });
    await phone.until((s) => s.view?.me !== undefined);
    expect(phone.name).toBe("Ion Popescu");
    const same = await Seat.open(code, { role: "player" });
    same.say({ t: "join", name: "ion popescu" }); // two that look alike in a list
    await same.until((s) => s.heard.some((m) => m.includes('"taken"')));
    same.say({ t: "join", name: "Ion Popescu 2" }); // and the same phone tries another
    await same.until((s) => s.view?.me !== undefined);
    same.say({ t: "leave" });
    const others = await Promise.all(Array.from({ length: 30 }, () => Seat.player(code)));
    await host.until((s) => s.view?.names?.length === 31);
    const names = host.view!.names!.map((p) => p.name);
    expect(new Set(names).size).toBe(31);
    expect(names).toContainAllValues([phone, ...others].map((s) => s.name));
    expect(host.heard.join("")).not.toContain("\u202e");
  }, 30_000);

  test("players type a number or a text: the closer number earns more, and until the question closes no screen hears the right one, nor ever what somebody typed", async () => {
    const t = (s: string) => ({ ro: s, en: s }), typed = (kind: "number" | "text", ...right: string[]) => ({ type: "question", text: t("Cât?"), typed: kind, seconds: 60, options: right.map((r) => ({ text: t(r) })) });
    const { code, token } = await game(await Person.signedUp("scris"), { format: "bible-quiz/1", title: t("Scris"), autoAdvance: false, leaderboardEvery: 0, slides: [typed("number", "73915"), typed("text", "Nabucodonosor")] });
    const host = await Seat.open(code, { role: "host", token }), screen = await Seat.open(code, { role: "screen" });
    const [p1, p2] = await Promise.all([1, 2].map(() => Seat.player(code))) as [Seat, Seat], all = [host, screen, p1, p2];
    await host.until((s) => s.view?.names?.length === 2);
    for (const [index, right, said] of [[0, "73915", ["70001", "60002"]], [1, "Nabucodonosor", ["nabucodonosor!", "Belșațar"]]] as const) {
      host.next();
      await together("open", index, ...all);
      await Bun.sleep(Math.max(0, p1.view!.opensAt - Date.now()) + 50);
      expect(p1.view!.slide).toMatchObject({ typed: index ? "text" : "number", options: [] });
      p1.answer(0); // no option is there to pick
      p1.write(said[0]);
      await p1.until((s) => s.view!.me!.said === said[0]);
      for (const seat of all) expect(seat.heard.join("")).not.toContain(right);
      p2.write(said[1]);
      await together("reveal", index, ...all);
      for (const seat of all) expect(seat.view!.slide!.options).toEqual([t(right)]);
      for (const [seat, other] of [[p1, said[1]], [p2, said[0]], [host, said[0]], [host, said[1]], [screen, said[0]], [screen, said[1]]] as const) expect(seat.heard.join("")).not.toContain(other);
    }
    const [one, two] = [p1, p2].map((s) => s.heard.map((m) => JSON.parse(m)).filter((m) => m.t === "view" && m.phase === "reveal").map((m) => m.me.result)) as [any[], any[]];
    expect(one[0]).toMatchObject({ right: false, close: true });
    expect(one[0].points).toBeGreaterThan(two[0].points);
    expect(two[0].points).toBeGreaterThan(0);
    expect([one.at(-1).right, two.at(-1).right, two.at(-1).points]).toEqual([true, false, 0]);
  }, 30_000);

  test("a battle for a map: whoever answered best takes the region they choose on their phone, everybody sees it, and who won the last ones only at the end", async () => {
    const asks = Array.from({ length: 10 }, (_, i) => ({ ...quiz.slides[0], text: t(`Întrebarea ${i}`, `Question ${i}`) })), person = await Person.signedUp("harta");
    const start = async (slides: unknown[], battle: string) => person.send("POST", "/api/games", { quizId: (await person.send("POST", "/api/quizzes", { ...quiz, slides })).body.id, battle });
    expect([(await start(asks.slice(1), "RO")).status, (await start(asks, "XX")).status]).toEqual([422, 422]); // too few questions, and a map that isn't there
    const { code, token } = (await start(asks, "RO")).body;
    const host = await Seat.open(code, { role: "host", token }), screen = await Seat.open(code, { role: "screen" });
    const [p1, p2] = (await Promise.all([1, 2].map(() => Seat.player(code)))) as [Seat, Seat], all = [host, screen, p1, p2], land = (s: Seat) => s.view!.battle!.land!;
    await host.until((s) => s.view?.names?.length === 2);
    p1.say({ t: "battle", country: "HU" }); // only the host changes the map
    host.say({ t: "battle", country: "MD" });
    await Promise.all(all.map((s) => s.until((x) => x.view?.battle?.country === "MD")));
    host.next();
    await together("map", -1, ...all);
    const [one, two] = [p1, p2].map((s) => s.view!.me!.team!) as [number, number];
    expect([one, two].sort()).toEqual([0, 1]);
    /** Both answer, only this one right; the host goes on, up to the map. */
    const round = async (index: number, best: Seat) => {
      host.next();
      await together("open", index, ...all);
      await Bun.sleep(Math.max(0, p1.view!.opensAt - Date.now()) + 50);
      for (const s of [p1, p2]) s.answer(s === best ? 1 : 0);
      await together("reveal", index, ...all);
      host.next();
      await together("map", index, ...all);
    };
    await round(0, p2);
    const { pick } = p2.view!.battle!, region = pick!.from!.at(-1)!;
    expect([pick!.side, p1.view!.battle!.pick!.side, p1.view!.battle!.pick!.from, screen.view!.battle!.pick!.from]).toEqual([two, two, undefined, undefined]);
    p1.say({ t: "take", region }); // it isn't theirs to choose
    p2.say({ t: "take", region: land(p2).owners.indexOf(two) }); // it is theirs already
    p2.say({ t: "take", region });
    await Promise.all(all.map((s) => s.until((x) => x.view?.battle?.took?.length === 1)));
    for (const s of all) expect([land(s).owners[region], s.view!.battle!.took]).toEqual([two, [{ region, side: two, from: -1 }]]);
    expect(screen.view!.teams!.map(({ n, score }) => [n, score])).toEqual([[two, 6], [one, 5]]); // five each to begin with
    // The next eight, which nobody answers: the map stays as it is.
    await host.until((s) => s.view!.next === "slide");
    for (let index = 1; index < 9; index++) for (const phase of ["ready", "open", "reveal", "map"] as const) {
      host.next();
      await host.phase(phase, index);
      await Bun.sleep(170); // a socket may say 30 things in 5 seconds
    }
    expect(land(host).owners.filter((side) => side === two)).toHaveLength(6);
    // The last one is for two regions. Nobody else hears whose they are before the end.
    const before = land(host).owners.filter((side) => side === two).length, heard = [host, screen, p1].map((s) => s.heard.length);
    await round(9, p2);
    for (let n = 0; n < 2; n++) {
      await p2.until((s) => Boolean(s.view!.battle!.pick?.from) && s.view!.battle!.pick!.left === 2 - n);
      p2.say({ t: "take", region: p2.view!.battle!.pick!.from![0]! });
    }
    await p2.until((s) => s.view!.battle!.took?.length === 2);
    await screen.until((s) => Boolean(s.view!.battle!.secret));
    [host, screen, p1].forEach((s, n) => s.heard.slice(heard[n]).map((m) => JSON.parse(m)).filter((m) => m.t === "view" && m.phase === "map").forEach((m) => {
      expect([m.battle.pick?.side, m.battle.took ?? [], m.battle.land.owners.filter((side: number) => side === two).length, m.battle.secret]).toEqual([undefined, [], before, true]);
    }));
    host.next();
    await Promise.all(all.map((s) => s.phase("podium")));
    for (const s of all) expect([s.view!.battle!.took!.map((x) => x.side), s.view!.teams![0]]).toMatchObject([[two, two], { n: two, rank: 1, score: before + 2 }]);
  }, 60_000);

  test("the country that Cloudflare names is told only to whoever asks, and nothing else is taken for one", async () => {
    const where = async (said?: string) => (await new Person().send("GET", "/api/where", undefined, said === undefined ? {} : { "cf-ipcountry": said })).body;
    expect(await Promise.all([where("DE"), where("XX"), where("T1"), where("<b>"), where()])).toEqual([{ country: "DE" }, { country: null }, { country: null }, { country: null }, { country: null }]);
  });

  test("the clock closes a question nobody answers", async () => {
    const { code, token } = await game(ana, quick);
    const host = await Seat.open(code, { role: "host", token });
    const phone = await Seat.player(code);
    await host.until((s) => s.view?.names?.length === 1);
    host.next();
    await phone.phase("open");
    await phone.until((s) => s.view?.phase === "reveal", 15_000);
    // Never early, and soon after; to the millisecond, on a clock that no other program slows down: lobby.test.ts.
    const late = phone.view!.since - phone.view!.closesAt;
    expect(late).toBeGreaterThanOrEqual(0);
    expect(late).toBeLessThan(5000);
    expect(phone.view!.me!.result).toMatchObject({ answered: false, right: false });
  }, 30_000);

  test("only the host leads: others cannot move it, end it, remove people or sit in someone's place", async () => {
    const { code, token } = await game(ana);
    const host = await Seat.open(code, { role: "host", token });
    const fake = await Seat.open(code, { role: "host", token: "guess" });
    await fake.until((s) => s.heard.some((m) => m.includes('"refused"')));
    const phone = await Seat.player(code);
    const other = await Seat.player(code);
    const thief = await Seat.open(code, { role: "player", id: phone.joined!.id, token: "guess" });
    await thief.until((s) => s.view !== null);
    expect(thief.view!.me).toBeUndefined();
    expect(thief.heard.join("")).not.toContain(phone.joined!.id);
    for (const s of [fake, other, thief]) {
      s.say({ t: "next", phase: "lobby", index: -1 });
      s.say({ t: "kick", id: phone.joined!.id });
      s.say({ t: "end" });
      s.say({ t: "auto", on: true });
    }
    const probe = await Seat.player(code); // after all of the above was handled
    expect(probe.view!.phase).toBe("lobby");
    await host.until((s) => s.view?.names?.length === 3);
    expect(host.view!.auto).toBe(false);
    host.say({ t: "kick", id: phone.joined!.id });
    await phone.until((s) => s.closed === CLOSED.removed);
  }, 20_000);

  test("a code nobody plays, and nonsense, are turned away", async () => {
    expect((await new Person().send("GET", "/api/games/000000")).status).toBe(404);
    const lost = await Seat.open("000000", { role: "player" });
    await lost.until((s) => s.closed === CLOSED.gone);
    const { code } = await game(ana);
    const noisy = await Seat.player(code);
    for (let i = 0; i < 60; i++) noisy.say({ t: "clock", c: i });
    await noisy.until((s) => s.closed === 1008);
  }, 20_000);

  test("the leaderboard comes as often as the quiz says, or as its host chooses in the lobby", async () => {
    const [one, , last] = quiz.slides;
    const { code, token } = await game(ana, { ...quiz, leaderboardEvery: 2, slides: [one, one, last] });
    const [host, screen, phone] = await Promise.all([Seat.open(code, { role: "host", token }), Seat.open(code, { role: "screen" }), Seat.player(code)]);
    /** The host presses through the whole game. */
    const played = async () => {
      const after: number[] = [];
      while (host.view!.phase !== "podium") {
        const { phase, index } = host.view!;
        if (phase === "board") after.push(index + 1), await screen.phase("board", index), expect(screen.view!.top).toHaveLength(1);
        host.next();
        await host.until((s) => s.view!.phase !== phase || s.view!.index !== index);
      }
      await screen.phase("podium");
      return after;
    };
    await host.until((s) => s.view?.players === 1);
    expect(host.view!.leaderboardEvery).toBe(2);
    expect(await played()).toEqual([2]);
    host.say({ t: "again" });
    await together("lobby", -1, host, phone);
    phone.say({ t: "leaderboard", every: 3 }); // not theirs to choose
    for (const every of [null, 1]) {
      host.say({ t: "leaderboard", every });
      await host.until((s) => s.view!.leaderboardEvery === (every ?? undefined));
    }
    expect(host.heard.map((m) => JSON.parse(m).leaderboardEvery)).not.toContain(3);
    expect(await played()).toEqual([1, 2]);
  }, 30_000);

  test("another quiz, once one is over, keeps everyone in the room", async () => {
    const { code, token } = await game(ana, { ...quiz, icons: true });
    const [host, screen, phone] = await Promise.all([Seat.open(code, { role: "host", token }), Seat.open(code, { role: "screen" }), Seat.player(code)]);
    const other = { ...quiz, title: t("Altul", "Another"), slides: [quiz.slides[1], { ...quiz.slides[0], text: t("Cine a fost Rut?", "Who was Ruth?") }] };
    const { id } = (await ana.send("POST", "/api/quizzes", other)).body;
    const change = async (person: Person, quizId: string, key = token) => (await person.send("PUT", `/api/games/${code}/quiz`, { quizId, token: key })).status;
    await together("lobby", -1, host, screen, phone); // with several copies of the site, a player's page may come before the host's
    host.next();
    await together("open", 0, host, screen, phone);
    const icons = () => [host, screen, phone].map((s) => Boolean(s.view!.icons));
    expect(icons()).toEqual([true, true, true]); // as this quiz asks
    expect(await change(ana, id)).toBe(409); // not in the middle of a game
    host.say({ t: "end" });
    await phone.phase("podium");
    expect(await change(ana, id, "not-the-host")).toBe(403);
    expect(await change(dan, id)).toBe(404); // ana's own, private quiz
    expect(phone.view!.phase).toBe("podium");
    expect(await change(ana, id)).toBe(204);
    await Promise.all([host, screen, phone].map((s) => s.phase("lobby")));
    expect(icons()).toEqual([false, false, false]); // no quiz has them by itself
    expect(phone.view).toMatchObject({ title: other.title, players: 1, total: 2, questions: 1, me: { name: phone.name, score: 0 } });
    host.next();
    await together("info", 0, host, phone);
    host.next();
    await screen.phase("ready", 1);
    expect(screen.view!.slide!.text!.en).toBe("Who was Ruth?");
  }, 30_000);

  test("in teams, every screen shows who is with whom and the same points, and only the host changes that", async () => {
    const { code, token } = await game(ana);
    const [host, screen] = await Promise.all([Seat.open(code, { role: "host", token }), Seat.open(code, { role: "screen" })]);
    const phones = [await Seat.player(code), await Seat.player(code), await Seat.player(code)];
    const [first, second, third] = phones.map((p) => p.joined!.id) as [string, string, string];
    await host.until((s) => s.view!.names?.length === 3);
    expect(phones.some((p) => /"teams?"/.test(p.heard.join("")))).toBe(false);
    host.say({ t: "teams", teams: 2 });
    await Promise.all([host, screen, ...phones].map((s) => s.until((s) => s.view!.teams?.length === 2)));
    expect(host.view!.teams!.map((x) => x.size).toSorted()).toEqual([1, 2]);

    // By hand: the first two against the third.
    for (const [id, team] of [[first, 0], [second, 0], [third, 1]] as const) host.say({ t: "move", id, team });
    const settled = (s: Seat) => [first, second].every((id) => s.view!.teams!.find((x) => x.n === 0)!.members?.some((m) => m.id === id)) && s.view!.teams!.find((x) => x.n === 1)!.members?.[0]?.id === third;
    await Promise.all([host, screen, ...phones].map((s) => s.until(settled)));
    for (const s of [screen, ...phones]) {
      s.say({ t: "teams", teams: 0 });
      s.say({ t: "teams", teams: 4 });
      s.say({ t: "move", id: third, team: 0 });
    }
    host.say({ t: "teamNames", names: ["Leii"] });
    await Promise.all([host, screen, ...phones].map((s) => s.until((s) => s.view!.teamNames?.[0] === "Leii")));
    for (const s of [screen, ...phones]) s.say({ t: "teamNames", names: ["Altii"] });
    host.say({ t: "teams", teams: 7 });
    host.say({ t: "move", id: third, team: 2 });
    // Whoever comes next sees everyone's teams as they are, and joins the smaller one.
    const last = await Seat.player(code);
    expect(last.view!.me!.team).toBe(1);
    await Promise.all([screen, ...phones].map((s) => s.until((s) => settled(s) && s.view!.teams!.every((x) => x.size === 2)))); // told as they gather

    host.next();
    const all = [...phones, last];
    await Promise.all(all.map((s) => s.phase("open", 0)));
    await Bun.sleep(Math.max(0, last.view!.opensAt - Date.now()) + 50);
    all.forEach((s, i) => s.answer(i === 1 ? 0 : 1)); // all but the second are right
    await together("reveal", 0, host, screen, ...all);
    const points = new Map(host.view!.names!.map((p) => [p.id, p.score]));
    const averages = [points.get(first)! + points.get(second)!, points.get(third)! + points.get(last.joined!.id)!].map((sum) => Math.round(sum / 2));
    expect(averages[1]).toBeGreaterThan(averages[0]!);
    host.next();
    await together("board", 0, host, screen, ...all);
    host.say({ t: "end" });
    await Promise.all([host, screen, ...all].map((s) => s.phase("podium")));
    for (const s of [host, screen, ...all]) expect(s.view!.teams!.map(({ n, rank, score }) => ({ n, rank, score }))).toEqual([{ n: 1, rank: 1, score: averages[1]! }, { n: 0, rank: 2, score: averages[0]! }]);

    expect([host, screen, ...all].map((s) => s.view!.teamNames)).toEqual(Array(6).fill({ 0: "Leii" }));

    // Again, with the same teams, from zero.
    host.say({ t: "again" });
    await Promise.all(all.map((s) => s.phase("lobby")));
    expect(all.map((s) => s.view!.me!.team)).toEqual([0, 0, 1, 1]);
    expect(last.view!.teams!.every((x) => x.score === 0)).toBe(true);
  }, 30_000);

  test("players make their own teams: by invitation, or asked for and let in, and never over the limit", async () => {
    const { code, token } = await game(ana);
    const [host, screen] = await Promise.all([Seat.open(code, { role: "host", token }), Seat.open(code, { role: "screen" })]);
    const [maker, invited, asker, other] = [await Seat.player(code), await Seat.player(code), await Seat.player(code), await Seat.player(code)];
    asker.say({ t: "create" }); // nobody asked for teams yet
    asker.say({ t: "limit", players: 5 }); // and this is the host's to say
    asker.say({ t: "enter", key: "guess" }); // its answer says that the two before it were heard: between two people's messages there is no order
    await asker.until((s) => s.heard.some((m) => m.includes('"why":"team"')));
    host.say({ t: "limit", players: 3 });
    await Promise.all([maker, invited, asker, other].map((s) => s.until((s) => s.view!.teamLimit === 3)));
    expect(asker.view!.teams).toEqual([]);

    maker.say({ t: "create" });
    await maker.until((s) => s.view!.me!.own !== undefined);
    const { team, own } = maker.view!.me!;
    invited.say({ t: "enter", key: own!.key });
    await invited.until((s) => s.view!.me!.team === team);
    asker.say({ t: "ask", team: team! });
    await maker.until((s) => s.view!.me!.own!.asking.length === 1);
    asker.say({ t: "answerTo", id: asker.joined!.id, yes: true }); // not theirs to say
    other.say({ t: "answerTo", id: asker.joined!.id, yes: true });
    other.say({ t: "enter", key: "guess" });
    await other.until((s) => s.heard.some((m) => m.includes('"why":"team"')));
    expect(asker.view!.me!.team).toBeUndefined();
    invited.say({ t: "answerTo", id: asker.joined!.id, yes: true });
    await asker.until((s) => s.view!.me!.team === team);
    other.say({ t: "enter", key: own!.key }); // full by now
    await other.until((s) => s.heard.filter((m) => m.includes('"why":"team"')).length === 2);
    for (const s of [host, screen, other]) expect(s.heard.join("")).not.toContain(own!.key);

    // Their phone comes back to the same team; and all have one once the game starts.
    maker.leave();
    const back = await Seat.open(code, { role: "player", id: maker.joined!.id, token: maker.joined!.token });
    await back.until((s) => s.view?.me?.own?.key === own!.key);
    host.next();
    await other.until((s) => s.view!.me!.team !== undefined);
    expect(other.view!.me!.team).not.toBe(team);
    await host.until((s) => s.view!.teams!.map((x) => x.size).toSorted().join() === "1,3");
    asker.say({ t: "quit" });
    asker.say({ t: "create" });
    await together("open", 0, host, asker);
    expect(asker.view!.me!.team).toBe(team);
  }, 30_000);

  for (const way of ["hall", "friends"] as const) test(`${way}: at the end everyone sees at once what the players would like next, and only the host's choice takes them there`, async () => {
    const maker = await Person.signedUp("propune"), [first, second] = ["rc-people-joseph-1", "rc-people-david-1"];
    const { id: own } = (await maker.send("POST", "/api/quizzes", quiz)).body;
    const { code, token } = (await maker.send("POST", "/api/games", { quizId: own, friends: way === "friends" })).body;
    const host = way === "friends" ? await Seat.player(code, { host: token }) : await Seat.open(code, { role: "host", token });
    const screen = await Seat.open(code, { role: "screen" }), phone = await Seat.open(code, { role: "player" });
    const [ion, eva] = [await Seat.player(code), await Seat.player(code)], everyone = [host, screen, ion, eva];
    const seen = (...what: [string, ...string[]][]) => Promise.all(everyone.map((s) => s.until((s) => JSON.stringify((s.view!.suggested ?? []).map((q) => [q.id, ...q.names])) === JSON.stringify(what))));
    ion.say({ t: "suggest", quizId: first }); // too early: the game is not over
    host.next();
    await host.until((s) => s.view!.phase !== "lobby");
    host.say({ t: "end" });
    await Promise.all(everyone.map((s) => s.phase("podium")));

    ion.say({ t: "suggest", quizId: first });
    await seen([first, ion.name]);
    expect(host.view!.suggested![0]).toMatchObject({ votes: 1, title: { ro: expect.any(String) } });
    eva.say({ t: "suggest", quizId: second });
    await seen([first, ion.name], [second, eva.name]);
    eva.say({ t: "suggest", quizId: first }); // another one, in place of theirs
    await seen([first, ion.name, eva.name]);
    expect([eva.view!.me!.wants, ion.view!.suggested![0]!.votes]).toEqual([first, 2]);
    // Whoever comes later sees them, too; whoever has only the code hears of none.
    const late = await Seat.open(code, { role: "screen" });
    await late.until((s) => s.view?.suggested?.[0]?.votes === 2);
    expect(phone.heard.join("")).not.toContain("suggested");
    // One that is not public, or is not there, is told to nobody, and leaves what they wanted before.
    for (const quizId of [own, "nu-exista"]) eva.say({ t: "suggest", quizId });
    ion.say({ t: "suggest", quizId: null });
    await seen([first, eva.name]);
    for (const s of everyone) expect(s.heard.join("")).not.toMatch(new RegExp(`"suggested":\\[[^\\]]*(${own}|nu-exista)`));

    // A player can't choose: not with their own place's key, and not by the host's messages.
    const choose = (key: string) => maker.send("PUT", `/api/games/${code}/quiz`, { quizId: first, token: key });
    expect((await choose(eva.joined!.token)).status).toBe(403);
    expect(ion.view!.phase).toBe("podium");
    expect((await choose(token)).status).toBe(204);
    await Promise.all(everyone.map((s) => s.phase("lobby")));
    await seen(); // and the next game begins with none
    expect(new Set(everyone.map((s) => s.view!.title.ro)).size).toBe(1);
    expect([ion.view!.title.ro === quiz.title.ro, eva.view!.me!.wants]).toEqual([false, undefined]);
  });

  test("with friends, whoever opened the game puts them in teams", async () => {
    const { id } = (await ana.send("POST", "/api/quizzes", quiz)).body;
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: id, friends: true })).body;
    const friend = await Seat.player(code);
    const starter = await Seat.player(code, { host: token });
    friend.say({ t: "teams", teams: 3 });
    starter.say({ t: "teams", teams: 2 });
    await Promise.all([friend, starter].map((s) => s.until((s) => s.view!.teams !== undefined)));
    expect(friend.view!.teams).toHaveLength(2);
    expect(friend.heard.join("")).not.toContain('"n":2');
    const team = 1 - friend.view!.me!.team!;
    friend.say({ t: "move", id: starter.joined!.id, team: friend.view!.me!.team! });
    starter.say({ t: "move", id: friend.joined!.id, team });
    await starter.until((s) => s.view!.teams!.some((x) => x.n === team && x.size === 2));
    expect(starter.view!.me!.team).toBe(team);
  }, 20_000);

  test("whoever looks away is shown to all the others as paused, for whom the game goes on, and plays on once back", async () => {
    const { code, token } = await game(await Person.signedUp("ioana")); // each may open only so many games a minute
    const host = await Seat.open(code, { role: "host", token }), [ion, eva] = [await Seat.player(code), await Seat.player(code)];
    const late = await Seat.open(code, { role: "player" });
    const screen = await Seat.open(code, { role: "screen" });
    const listed = (s: Seat, who: Seat) => s.view?.names?.find((p) => p.id === who.joined!.id)?.here;
    const told = (s: Seat, name: string | null) => s.until((s) => { const m = s.heard.map((m) => JSON.parse(m)).findLast((m) => m.t === "paused" || m.t === "view"); return ((m.t === "paused" ? m : m.paused)?.names?.[0]?.name ?? null) === name; });
    // In the lobby they keep their place.
    ion.say({ t: "away", on: true });
    await Promise.all([host, screen, eva].map((s) => s.until((s) => listed(s, ion) === false)));
    ion.say({ t: "away", on: false });
    await Promise.all([host, screen, eva].map((s) => s.until((s) => listed(s, ion) === true)));

    host.next();
    await host.phase("ready", 0);
    host.next();
    await Promise.all([host, ion, eva].map((s) => s.phase("open", 0)));
    const { closesAt } = eva.view!;
    ion.say({ t: "away", on: true });
    await Promise.all([told(eva, ion.name), told(screen, ion.name), host.until((s) => listed(s, ion) === false)]);
    expect([eva.view!.phase, host.view!.closesAt, ion.closed]).toEqual(["open", closesAt, null]);
    host.next();
    await eva.phase("reveal", 0);
    expect(eva.view!.paused?.names).toEqual([{ id: ion.joined!.id, name: ion.name }]);
    // The phone lets go meanwhile, finds the line again while nobody looks, and then they are back.
    ion.leave();
    const back = await Seat.open(code, { role: "player", id: ion.joined!.id, token: ion.joined!.token, away: true });
    await back.phase("reveal", 0);
    await told(eva, ion.name);
    back.say({ t: "away", on: false });
    await Promise.all([told(eva, null), told(screen, null), host.until((s) => listed(s, ion) === true)]);
    while (host.view!.index < 2) { const { phase, index } = host.view!; host.next(); await host.until((s) => s.view!.phase !== phase || s.view!.index !== index); }
    host.next();
    await back.phase("open", 2);
    await Bun.sleep(Math.max(0, back.view!.opensAt - Date.now()) + 50);
    back.answer(0);
    await back.until((s) => s.view!.me!.choice !== null);
    expect(late.heard.join("")).not.toContain(ion.name); // only the code, and no name yet
  }, 30_000);

  test("alone, looking away stops the clock, also when the line falls, and coming back goes on with the time that was left", async () => {
    const maker = await Person.signedUp("ioana");
    const { id } = (await maker.send("POST", "/api/quizzes", quick)).body;
    const { code, token } = (await maker.send("POST", "/api/games", { quizId: id, alone: true })).body;
    const me = await Seat.open(code, { role: "player", host: token });
    await me.phase("open", 0);
    await Bun.sleep(Math.max(0, me.view!.opensAt - Date.now()) + 1000);
    const { closesAt } = me.view!;
    me.say({ t: "away", on: true });
    await me.until((s) => s.view!.frozen !== undefined);
    const left = closesAt - me.view!.frozen!;
    me.leave();
    await Bun.sleep(5500); // its 5 seconds would be over
    const back = await Seat.open(code, { role: "player", id: me.joined!.id, token: me.joined!.token, host: token, away: true });
    await back.until((s) => s.view !== null);
    expect(back.view).toMatchObject({ phase: "open", index: 0, closesAt, frozen: me.view!.frozen! });
    back.say({ t: "away", on: false });
    await back.until((s) => s.view!.frozen === undefined);
    expect(back.view!.closesAt - back.view!.now).toBe(left);
    back.answer(1);
    await back.phase("reveal", 0);
    expect(back.view!.me!.result!.right).toBe(true);
  }, 30_000);

  test("alone, a game whose page is hidden already when it first connects waits too", async () => {
    const { code, token } = (await (await Person.signedUp("ioana")).send("POST", "/api/games", { quizId: READY, alone: true })).body;
    const me = await Seat.open(code, { role: "player", host: token, away: true }); // another app was opened while it loaded
    await me.until((s) => s.view !== null);
    expect(me.view!.frozen).toBeGreaterThan(0);
    me.say({ t: "away", on: false });
    await me.until((s) => s.view!.frozen === undefined);
    await me.phase("open", 0);
  });

  test("with friends, nobody else changes the teams while the phone of whoever opened the game is away", async () => {
    const { id } = (await ana.send("POST", "/api/quizzes", quiz)).body;
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: id, friends: true })).body;
    const starter = await Seat.player(code, { host: token });
    const friend = await Seat.player(code);
    starter.say({ t: "teams", teams: 2 });
    await friend.until((s) => s.view!.teams?.length === 2);
    const team = friend.view!.me!.team!;
    const { id: me, token: secret } = starter.joined!;
    starter.leave();
    await friend.until((s) => s.view!.names!.length === 1);
    friend.say({ t: "move", id: friend.joined!.id, team: 1 - team });
    friend.say({ t: "teams", teams: 4 });
    friend.say({ t: "clock", c: 7 }); // answered after those two were
    await friend.until((s) => s.heard.some((m) => m.includes('"clock"')));
    const back = await Seat.open(code, { role: "player", id: me, token: secret, host: token });
    await back.until((s) => s.view?.names?.length === 2);
    expect(back.view!.teams).toHaveLength(2);
    expect(back.view!.names!.find((p) => p.id === friend.joined!.id)!.team).toBe(team);
  }, 20_000);

  // By itself, so that its 650 connections don't slow the others down.
  test.serial("a crowd of silent connections keeps neither the host nor a player out, and one connection is one person", async () => {
    const { code, token } = await game(ana);
    const ioan = await Seat.player(code);
    ioan.leave();
    for (let i = 0; i < 13; i++) await Promise.all(Array.from({ length: 50 }, () => Seat.open(code, { role: "player" })));
    const host = await Seat.open(code, { role: "host", token });
    await host.phase("lobby");
    const back = await Seat.open(code, { role: "player", id: ioan.joined!.id, token: ioan.joined!.token });
    await back.until((s) => s.view?.me?.name === ioan.name);
    const many = await Seat.player(code);
    many.say({ t: "hello", role: "player" });
    many.say({ t: "join", name: "Again" });
    const last = await Seat.player(code);
    await host.until((s) => s.view!.names!.some((p) => p.name === last.name));
    expect(host.view!.names!.map((p) => p.name)).toEqual([ioan.name, many.name, last.name]);
  }, 40_000);
});

describe.concurrent("quizzes", () => {
  test("a site that has just started offers the ready ones from both sources, Resurse Creștine and ebiblia.pro", async () => {
    const [ready, ana] = await Promise.all([everyReady(), Person.signedUp("ana")]);
    for (const [from, name] of [["rc-", "Resurse Creștine"], ["eb-", "ebiblia.pro"]] as const) {
      if (from === "eb-" && !process.env.EBIBLIA_QUIZZES) continue; // not in the public code: only a run with that setting has them
      const theirs = ready.filter((r) => r.id.startsWith(from)).slice(0, 5);
      expect([name, theirs.length]).toEqual([name, 5]);
      for (const { id } of theirs) expect([id, (await ana.send("GET", `/api/quizzes/${id}`)).body.quiz?.source?.name]).toEqual([id, name]);
      expect([name, theirs.every((r) => r.quiz.source?.name === name)]).toEqual([name, true]);
    }
  });

  test("a link to a quiz that is gone, such as one of the first twelve, leads to a ready quiz that is there", async () => {
    const names = ["easy-start", "beginnings", "patriarchs", "exodus", "judges-ruth", "david-solomon", "prophets", "christmas", "miracles-parables", "easter", "acts-paul", "books"];
    expect(Object.keys(GONE).filter((id) => !id.startsWith("rc-")).sort()).toEqual(names.sort());
    for (const [was, now] of Object.entries(GONE)) {
      const { status, headers } = await fetch(`${SITE}/top/${was}`, { redirect: "manual" });
      expect([was, status, headers.get("location")]).toEqual([was, 302, `/top/${now}`]);
      expect((await fetch(`${SITE}/en/top/${was}`, { redirect: "manual" })).headers.get("location")).toBe(`/en/top/${now}`);
      expect([now, (await fetch(`${SITE}/api/quizzes/${now}/top`)).status]).toEqual([now, 200]);
      expect([was, (await fetch(`${SITE}/api/quizzes/${was}/top`)).status]).toEqual([was, 404]);
    }
    expect((await fetch(`${SITE}/top/toString`, { redirect: "manual" })).status).toBe(200);
  });

  test("anyone sees and starts the public ones; only their owner sees or changes a private one", async () => {
    const guest = new Person();
    const list = (await guest.send("GET", "/api/quizzes")).body;
    expect(list.length).toBeGreaterThanOrEqual(12);
    expect(list.every((q: any) => q.public && q.title.ro && q.title.en)).toBe(true);
    expect((await guest.send("POST", "/api/games", { quizId: list[0].id })).status).toBe(201);
    // Its right answers are for those who sign in to copy it, not for whoever plays it.
    expect(list[0].sources[0].name).toBe("Resurse Creștine");
    expect(JSON.stringify([list, await guest.send("GET", `/api/quizzes/${list[0].id}`)])).not.toMatch(/correct|options/);
    expect((await dan.send("GET", `/api/quizzes/${list[0].id}`)).body.quiz.slides.length).toBeGreaterThan(0);

    const { id } = (await ana.send("POST", "/api/quizzes", quiz)).body;
    for (const person of [guest, dan]) {
      const seen = await person.send("GET", `/api/quizzes/${id}`);
      expect(seen).toEqual(await person.send("GET", "/api/quizzes/no-such-quiz")); // it does not even exist for them
      expect((await person.send("POST", "/api/games", { quizId: id })).status).toBe(404);
      for (const [method, path, body] of [["PUT", "", { version: 1, quiz }], ["PUT", "/public", true], ["DELETE", "", undefined]] as const)
        expect((await person.send(method, `/api/quizzes/${id}${path}`, body)).status).toBe(person === guest ? 401 : 404);
      expect((await person.send("PUT", `/api/quizzes/${list[0].id}`, { version: 1, quiz })).status).toBe(person === guest ? 401 : 404);
    }
    expect((await dan.send("GET", "/api/quizzes?mine")).body.some((q: any) => q.id === id)).toBe(false);
    expect((await ana.send("GET", `/api/quizzes/${id}`)).status).toBe(200);
  });

  test("the home page gets the whole list mixed, then its quizzes by their ids, each once", async () => {
    const guest = new Person();
    const order = async (of: string) => (await guest.send("GET", `/api/order?${of}`)).body as { ids: string[]; some: { id: string }[] };
    const [one, other] = [await order("sort=mixed&count=24"), await order("sort=mixed&count=24")];
    const total = (await guest.send("GET", "/api/subjects")).body.reduce((n: number, s: { count: number }) => n + s.count, 0);
    expect(one.ids).toHaveLength(total);
    expect(new Set(one.ids).size).toBe(total);
    expect(one.ids).not.toEqual(other.ids);
    expect(one.some.map((q) => q.id)).toEqual(one.ids.slice(0, 24));
    const next = one.ids.slice(24, 48);
    expect((await guest.send("GET", `/api/quizzes?ids=${next}`)).body.map((q: { id: string }) => q.id)).toEqual(next);
    expect((await order("sort=played&count=24")).ids.toSorted()).toEqual(one.ids.toSorted());
    expect((await guest.send("GET", "/api/order?sort=newest")).status).toBe(422);
  });

  test("when very many open the home page at once, each still gets every public quiz once, in one of many orders", async () => {
    const guest = new Person();
    const all: { ids: string[]; some: { id: string; mine: boolean }[] }[] = await Promise.all(Array.from({ length: 100 }, async () => (await guest.send("GET", "/api/order?sort=mixed&count=24")).body));
    const every = all[0]!.ids.toSorted();
    for (const { ids, some } of all) {
      expect(ids.toSorted()).toEqual(every);
      expect(some.map((q) => q.id)).toEqual(ids.slice(0, 24));
    }
    expect(new Set(all.map(({ ids }) => ids.join())).size).toBeGreaterThanOrEqual(40);
    expect((await ana.send("GET", "/api/order?sort=mixed&count=24")).body.ids.toSorted()).toEqual(every); // signed in, too
  });

  test("a page names its picture at the site's own address, and itself in its own language, also once it is known, and a browser that has it is told so", async () => {
    const at = [`${SITE}/`, `${OLD_SITE}/login?client_id=a`, `${SITE}/123456`, `${SITE}/en/123456`, `${SITE}/en/`]; // the old address keeps this one page: tests/moved.test.ts
    for (const url of [...at, ...at]) {
      const page = await fetch(url, { redirect: "manual" });
      const text = await page.text(), one = (pattern: RegExp) => pattern.exec(text)?.[1], here = new URL(url).pathname.replace(/^\/en/, "");
      expect([url, page.status, one(/property="og:image" content="([^"]*)"/), one(/<html lang="(\w+)"/), one(/hreflang="ro" href="([^"]*)"/)])
        .toEqual([url, 200, `${SITE}/share.png`, url.includes("/en/") ? "en" : "ro", SITE + here]);
      const tag = page.headers.get("etag")!, again = await fetch(url, { headers: { "if-none-match": tag }, redirect: "manual" }), head = await fetch(url, { method: "HEAD", redirect: "manual" });
      const known = new URL(url).pathname === "/"; // the others are no files of their own: they always come whole
      expect([again.status, Boolean(await again.text()), head.status, head.headers.get("etag")]).toEqual([known ? 304 : 200, !known, 200, tag]);
    }
  });

  test("signing up makes nobody the site's owner, who alone fills the public list", async () => {
    // Seen to fail on an empty database, where the first account used to become the owner.
    for (const person of [ana, dan]) expect((await person.send("GET", "/api/me")).body.owner).toBe(false);
    const { id } = (await ana.send("POST", "/api/quizzes", quiz)).body;
    expect(await ana.send("PUT", `/api/quizzes/${id}/public`, true)).toMatchObject({ status: 403, body: { error: "owner" } });
  });

  test("downloaded and imported back, a quiz is the same", async () => {
    const first = (await ana.send("POST", "/api/quizzes", quiz)).body;
    const again = (await dan.send("POST", "/api/quizzes", first.quiz)).body;
    expect(again.quiz).toEqual(first.quiz);
    expect(again.id).not.toBe(first.id);
  });

  test("a change made on an old copy is refused, not written over the new one", async () => {
    const { id, version } = (await ana.send("POST", "/api/quizzes", quiz)).body;
    const one = await ana.send("PUT", `/api/quizzes/${id}`, { version, quiz: { ...quiz, title: t("Unu", "One") } });
    const two = await ana.send("PUT", `/api/quizzes/${id}`, { version, quiz: { ...quiz, title: t("Doi", "Two") } });
    expect([one.status, two.status]).toEqual([200, 409]);
    expect((await ana.send("GET", `/api/quizzes/${id}`)).body.quiz.title.en).toBe("One");
  });

  test("an address that is a page opens the site, a file that is not there is not found", async () => {
    const [page, file] = await Promise.all(["/host/123456", "/assets/index-of-yesterday.js"].map((path) => fetch(SITE + path)));
    expect([page!.status, page!.headers.get("content-type")?.split(";")[0]]).toEqual([200, "text/html"]);
    expect(file!.status).toBe(404);
    expect(file!.headers.get("cache-control") ?? "").not.toContain("immutable");
  });

  test("over plain http, nothing is answered but the same address over https", async () => {
    for (const [method, path] of [["GET", "/123456?a=1"], ["GET", "/api/me"], ["POST", "/api/auth/sign-up/email"], ["GET", "/mcp"]] as const) {
      const online = SITE.startsWith("https");
      const { status, headers } = await fetch(online ? SITE.replace("https", "http") + path : SITE + path, { method, redirect: "manual", headers: { cookie: "a=1", ...(!online && { host: "quiz.example.org" }) } });
      expect([301, 308]).toContain(status);
      expect(headers.get("location")).toBe(online ? SITE + path : `https://quiz.example.org${path}`);
    }
  });

  test("a broken file says where, and another site's page is refused", async () => {
    const bad = await ana.send("POST", "/api/quizzes", { ...quiz, slides: [{ type: "question", text: "x", options: [] }] });
    expect(bad.status).toBe(422);
    expect(bad.body.detail).toContain("slides.0.options");
    for (const [method, path] of [["POST", "/api/quizzes"], ["POST", "/-/quizzes/check"]] as const) // the page says of this one: It is too large
      expect(await ana.send(method, path, { ...quiz, notes: "x".repeat(900_000) })).toMatchObject({ status: 413, body: { error: "invalid", at: { path: [], code: "too_big" } } });
    const foreign = await fetch(`${SITE}/api/quizzes`, { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: "{}" });
    expect(foreign.status).toBe(403);
  });
});

test.concurrent("the page's tools for assistants do the same as the panel", async () => {
  const tools = (await ana.send("GET", "/api/tools")).body;
  expect(tools.map((x: any) => x.name)).toEqual(["list_quizzes", "get_quiz", "search_questions", "list_question_tags", "create_quiz", "add_slides", "update_quiz", "delete_quiz"]);
  const began = new Date().toISOString();
  const made = await ana.send("POST", "/api/tools/create_quiz", { quiz: { ...quiz, slides: [] } });
  expect(made.body).toMatchObject({ version: 1, problems: [{ slide: null, problem: "empty" }] });
  const more = await ana.send("POST", "/api/tools/add_slides", { id: made.body.id, version: 1, slides: quiz.slides });
  expect(more.body).toMatchObject({ version: 2, slides: 3, problems: [] });
  expect((await dan.send("POST", "/api/tools/get_quiz", { id: made.body.id })).status).toBe(404);
  for (const [name, input] of [["create_quiz", { quiz }], ["search_questions", { words: "David" }]] as const) expect((await new Person().send("POST", `/api/tools/${name}`, input)).status).toBe(401);
  expect((await ana.send("POST", "/api/tools/delete_quiz", { id: made.body.id })).status).toBe(200);
  expect((await stepsSince(began, (s) => s.event === "quiz made")).filter((s) => s.event === "quiz made").length).toBe(1); // no page tells of it, so the site does
});

describe("a whole hall behind one address", () => {
  test("its pages ask for everything by the site's own way, which Cloudflare's limit on /api/ does not count", async () => {
    // Only `call` and `useLive` ask, and both by that way. The file of someone's own data is a link that one person presses. An address counts under any attribute's name: a component may take its link as `to`.
    const asks: string[] = [];
    for (const file of new Bun.Glob("src/client/**/*.{ts,tsx}").scanSync())
      for (const [line] of (await Bun.file(file).text()).matchAll(/^.*(\bfetch\(|new WebSocket\(|sendBeacon\(|new EventSource\(|[\w-]+=[{"`]+\/(api|-)\/).*$/gm)) asks.push(`${file.replace("src/client/", "")}: ${line.trim()}`);
    expect(asks.filter((line) => !/ownWay\(|fetch\((SOUNDS\[|"\/")/.test(line))).toEqual([expect.stringMatching(/^pages\/me\.tsx: .*\/api\/me\/data/)]);
    expect(["/api/site", "/api/games/123456/ws", "/x/api/site"].map(ownWay)).toEqual(["/-/site", "/-/games/123456/ws", "/x/api/site"]);
  });

  test("a hundred phones come into the same game at once, and nobody is refused", async () => {
    const { code, token } = await game(ana);
    const host = await Seat.open(code, { role: "host", token });
    const from = { "cf-connecting-ip": "198.51.100.7" };
    const asked: number[] = [];
    // What the page does: home page, code, the game's page, its socket, a name.
    const phones = await Promise.all(Array.from({ length: 100 }, async () => {
      const phone = new Person();
      for (const path of ["/-/me", "/-/source", "/-/subjects", `/-/games/${code}`, `/-/games/${code}`]) asked.push((await phone.send("GET", path, undefined, from)).status);
      return Seat.player(code, { way: "/-/", from });
    }));
    expect(asked.filter((status) => status !== 200)).toEqual([]);
    expect(new Set(phones.map((p) => p.name)).size).toBe(100);
    await host.until((s) => s.view?.players === 100);
    for (const seat of [host, ...phones]) seat.leave();
  }, 60_000);

  test("the site's own way opens nothing that /api/ keeps shut", async () => {
    const both = (ask: (way: string) => Promise<unknown>) => Promise.all(["/-/", "/api/"].map(ask));
    const [own, api] = await both((way) => fetch(`${SITE}${way}site`).then((r) => r.json()));
    expect(own).toEqual(api);
    expect(await both((way) => fetch(`${SITE}${way}quizzes`, { method: "POST", headers: { origin: "https://example.com" } }).then((r) => r.status))).toEqual([403, 403]);
    expect(await both((way) => fetch(`${SITE}${way}quizzes`, { method: "POST" }).then((r) => r.status))).toEqual([403, 403]);
    expect(await both((way) => fetch(`${SITE}${way}auth/request-password-reset`, { method: "POST", headers: { origin: SITE } }).then((r) => r.status))).toEqual([404, 404]);
    expect(await both((way) => ana.send("POST", `${way}auth/verify-password`, { password: "o-parola-buna" }).then((r) => r.status))).toEqual([404, 404]); // it would tell a guess at any speed
    for (const path of ["me", "games/123456/ws"]) // another site's page may not read either, nor follow a game
      expect(await both((way) => fetch(`${SITE}${way}${path}`, { headers: { origin: "https://example.com" } }).then((r) => r.status))).toEqual([403, 403]);
    expect(await both((way) => fetch(`${SITE}${way}`).then((r) => r.status))).toEqual([404, 404]);
    expect(await both((way) => new Promise((ok) => (new WebSocket(`${SITE.replace("http", "ws")}${way}games/000000/ws`).onclose = ({ code }) => ok(code))))).toEqual([CLOSED.gone, CLOSED.gone]);
  });

  test("guessing passwords, asking for reset emails and making games stop at the same count, whichever way each try takes", async () => {
    const statuses = async (tries: number, path: string, body: unknown) => {
      const guesser = new Person();
      const all: number[] = [];
      for (let i = 0; i < tries; i++) all.push((await guesser.send("POST", `${i % 2 ? "/api/" : "/-/"}${path}`, body)).status);
      return all;
    };
    expect(await statuses(5, "auth/sign-in/email", { email: "nobody@example.com", password: "nu-e-parola" })).toEqual([401, 401, 401, 429, 429]);
    expect(await statuses(5, "forgot", { email: `nobody-${crypto.randomUUID()}@example.com`, lang: "ro" })).toEqual([204, 204, 204, 429, 429]);
    expect((await statuses(45, "games", { quizId: "none" })).filter((status) => status === 429).length).toBeGreaterThanOrEqual(5); // a minute may end between them, and the count with it
  });
});

describe("the language of a game", () => {
  test("is its host's, for the projector and every player, also for those who come later; and follows when the host changes theirs", async () => {
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId: READY })).body;
    const early = await Seat.open(code, { role: "screen", lang: "en" });
    expect(early.view?.lang).toBeUndefined(); // nobody has said
    const host = await Seat.open(code, { role: "host", token, lang: "ro" });
    const player = await Seat.player(code), screen = await Seat.open(code, { role: "screen", token, lang: "en" }); // from the host's own browser
    for (const seat of [early, player, screen]) await seat.until((s) => s.view?.lang === "ro");
    player.say({ t: "lang", lang: "en" }); // for themselves alone
    screen.say({ t: "lang", lang: "en" });
    host.say({ t: "leaderboard", every: 3 });
    await host.until((s) => s.view?.leaderboardEvery === 3);
    for (const seat of [player, screen]) expect(seat.heard.join("")).not.toContain('"lang":"en"');
    host.say({ t: "lang", lang: "en" });
    for (const seat of [early, player, screen]) await seat.until((s) => s.view?.lang === "en");
    expect(host.heard.join("")).not.toContain('"lang":'); // theirs is their own
    const second = await Seat.open(code, { role: "host", token, lang: "ro" }); // another device of theirs does not turn the hall around by coming
    await second.until((s) => s.view !== null);
    expect((await Seat.player(code)).view?.lang).toBe("en");
    host.next();
    await player.phase("ready");
    expect([player.view?.me?.name, player.view?.lang]).toEqual([player.name, "en"]);
    for (const seat of [early, host, second, player, screen]) seat.leave();
  });

  test("among friends it is that of whoever opened the game", async () => {
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId: READY, friends: true })).body;
    const opener = await Seat.open(code, { role: "player", host: token, lang: "en" }), friend = await Seat.open(code, { role: "player", lang: "ro" });
    await friend.until((s) => s.view?.lang === "en");
    expect(opener.view?.lang).toBeUndefined();
    for (const seat of [opener, friend]) seat.leave();
  });
});

describe("the Bible verse that whoever leads opens", () => {
  const place = { book: 42, chapter: 3, verses: [[[3, 16], [3, 16]]] } as never, shows = (seats: Seat[], on: boolean) => Promise.all(seats.map((seat) => seat.until((s) => Boolean(s.view?.verse) === on)));
  const answered = async (players: Seat[]) => {
    await Promise.all(players.map((s) => s.phase("open", 0)));
    await Bun.sleep(Math.max(0, players[0]!.view!.opensAt - Date.now() + 20));
    for (const player of players) player.answer(0);
  };

  test("is with everyone who plays and on the big screen, from the answer on, until they close it, leave the page or go on; the game waits for it", async () => {
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId: READY })).body;
    const host = await Seat.open(code, { role: "host", token }), screen = await Seat.open(code, { role: "screen" }), player = await Seat.player(code), nameless = await Seat.open(code, { role: "player" });
    host.say({ t: "auto", on: true });
    host.next();
    await host.phase("ready", 0);
    host.say({ t: "read", place }); // too early: it may tell the answer
    host.next();
    await answered([player]);
    await screen.phase("reveal", 0);
    for (const seat of [screen, player]) expect(seat.heard.join("")).not.toContain('"verse"');
    player.say({ t: "read", place }); // not theirs to show
    screen.say({ t: "read", place });
    host.say({ t: "read", place: { book: 99 } } as never);
    host.say({ t: "read", place });
    await shows([screen, player, host], true);
    for (const seat of [screen, player]) expect(seat.view!.verse).toEqual(place);
    await host.until((s) => s.view?.auto === false); // it waits
    player.say({ t: "read", place: null }); // nor to close
    host.say({ t: "read", place: null });
    await shows([screen, player], false);
    await host.until((s) => s.view?.auto === true);
    host.say({ t: "read", place });
    await shows([screen, player], true);
    const late = await Seat.player(code); // came while it is open
    expect(late.view!.verse).toEqual(place);
    host.leave(); // their page is gone, and nobody could close it
    await player.until((s) => s.view!.phase !== "reveal", 12_000);
    await shows([screen, player], false);
    expect(nameless.heard.join("")).not.toContain('"verse"');
    for (const seat of [screen, player, late, nameless]) seat.leave();
  });

  test("among friends, with no big screen, is on each phone and holds the game until it is closed, on any device of theirs; a friend opens nothing for the others", async () => {
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId: READY, friends: true })).body;
    const opener = await Seat.player(code, { host: token }), friend = await Seat.player(code), other = await Seat.open(code, { role: "host", token });
    await opener.until((s) => s.view?.players === 2);
    other.say({ t: "auto", on: true });
    await other.until((s) => s.view?.auto === true);
    opener.next();
    await answered([opener, friend]);
    await Promise.all([opener, friend].map((s) => s.phase("reveal", 0)));
    friend.say({ t: "read", place });
    const [since, goesOn] = [friend.view!.since, friend.view!.movesAt!];
    opener.say({ t: "read", place });
    await shows([opener, friend, other], true);
    expect(friend.heard.filter((m) => m.includes('"verse"') && !JSON.parse(m).held)).toEqual([]); // told in the same word as the wait
    await Bun.sleep(Math.max(0, goesOn - Date.now()) + 1500);
    expect([friend.view!.phase, friend.view!.since, friend.view!.held]).toEqual(["reveal", since, true]);
    friend.say({ t: "read", place: null });
    other.say({ t: "read", place: null });
    await shows([opener, friend, other], false);
    expect([friend.view!.held, friend.view!.movesAt! > Date.now()]).toEqual([false, true]);
    await friend.until((s) => s.view!.index === 1 || s.view!.phase !== "reveal", 10_000);
    for (const seat of [opener, friend, other]) seat.leave();
  }, 60_000);

  test("once whoever opened the game is gone, is that of the friend who leads in their place; and nobody waits for one who went away with it open", async () => {
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId: READY, friends: true })).body;
    const opener = await Seat.player(code, { host: token }), leader = await Seat.player(code), friend = await Seat.player(code);
    opener.say({ t: "auto", on: true });
    await leader.until((s) => s.view?.players === 3);
    opener.next();
    await answered([opener, leader, friend]);
    await Promise.all([leader, friend].map((s) => s.phase("reveal", 0)));
    opener.leave();
    await leader.until((s) => s.view!.me!.leads && s.view!.phase === "reveal"); // told at once, and not only with the next step
    leader.say({ t: "read", place });
    await shows([leader, friend], true);
    expect(friend.view!.held).toBe(true);
    leader.leave();
    await friend.until((s) => s.view!.held === false && s.view!.movesAt! > 0);
    await friend.until((s) => s.view!.phase !== "reveal", 12_000);
    friend.leave();
  }, 60_000);
});
