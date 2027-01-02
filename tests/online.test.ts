import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { CLOSED } from "../src/shared/protocol";
import { Person, SITE, Seat, sql } from "./support";

/** Whole games with no big screen, over real sockets. Its quizzes go straight into the database of the site on this machine: the online ones must be public. */
setDefaultTimeout(60_000);
const local = SITE.includes("127.0.0.1");
const t = (ro: string, en = ro) => ({ ro, en });
const quiz = {
  format: "bible-quiz/1", title: t("Probă online", "Online trial"), description: t("Doar pentru teste", "For tests only"),
  slides: ["Unu", "Doi"].map((q) => ({ type: "question", text: t(q), showText: true, seconds: 5, points: 1000, reference: t("Geneza 6"), options: [{ text: t("Noe"), correct: true }, { text: t("Lot"), correct: false }] })),
};
const run = crypto.randomUUID().slice(0, 8);
const [MEET, EMPTY, PLAY, HIDE, EDIT, SOLO, LATE, READS] = ["meet", "empty", "play", "hide", "edit", "solo", "late", "reads"].map((n) => `test-${n}-${run}`) as [string, string, string, string, string, string, string, string];
beforeAll(async () => {
  if (local) await sql(`INSERT INTO quiz (id, public, questions, data, created_at, updated_at) VALUES ${[MEET, EMPTY, PLAY, HIDE, EDIT, SOLO, LATE, READS].map((id) => `('${id}', 1, 2, '${JSON.stringify(quiz)}', 0, 0)`).join(", ")}`);
});
afterAll(async () => {
  if (local) await sql(`DELETE FROM quiz WHERE id LIKE 'test-%-${run}'`);
});

const someone = () => new Person();
const enter = async (quizId: string): Promise<string> => {
  const { status, body } = await someone().send("POST", "/api/online", { quizId });
  if (!body.code) throw new Error(`no lobby for ${quizId}: ${status} ${JSON.stringify(body)}`);
  return body.code;
};
/** What the page of an account asks for before an online game, with the name typed there. */
const keyOf = async (who: Person, quizId: string, name = "Ana"): Promise<string> => (await who.send("POST", "/api/results/key", { quizId, name })).body.key;
const account = (name = "online") => Person.signedUp(name);
const waiting = async (quizId: string): Promise<number> => (await someone().send("GET", "/api/online")).body.find((l: any) => l.quizId === quizId)?.waiting ?? 0;
const sees = async (what: () => Promise<boolean>) => {
  for (let i = 0; i < 40; i++) if (await what()) return true; else await Bun.sleep(100);
  return false;
};
/** What the site has counted of a quiz: its games, how many went to the end, and the sum of their averages. It comes a moment after the answer. */
const counted = async (quizId: string, games: number, ended: number, score: number) => {
  let row: any;
  await sees(async () => ([row] = await sql(`SELECT games, ended, score FROM play WHERE quiz_id = '${quizId}'`), row?.games === games && row.ended === ended));
  expect(row).toEqual({ games, ended, score });
};
/** Answers as soon as the question opens, or `late` ms after that. */
const answers = async (seat: Seat, index: number, choice: number, late = 0) => {
  await seat.until((s) => s.view?.phase === "open" && s.view.index === index, 20_000);
  await Bun.sleep(Math.max(0, seat.view!.opensAt - Date.now()) + 60 + late);
  seat.answer(choice);
};

describe.skipIf(!local).concurrent("online", () => {
  test("nobody leads: a verse that somebody opens is told to nobody, and the game goes on", async () => {
    const code = await enter(READS), [ana, dan] = [await Seat.player(code), await Seat.player(code)];
    for (const seat of [ana, dan]) seat.say({ t: "ready" });
    await Promise.all([answers(ana, 0, 0), answers(dan, 0, 1)]);
    await Promise.all([ana, dan].map((s) => s.phase("reveal", 0)));
    const { movesAt } = dan.view!;
    ana.say({ t: "read", place: { book: 42, chapter: 3, verses: [[[3, 16], [3, 16]]] } });
    await dan.until((s) => s.view!.phase !== "reveal", 20_000);
    expect(Date.now() - movesAt!).toBeWithin(-50, 1500);
    for (const seat of [ana, dan]) {
      expect(seat.heard.join("")).not.toContain('"verse"');
      seat.leave();
    }
  }, 60_000);

  test("people who come at the same moment meet in one lobby, which the site shows until it starts", async () => {
    const codes = await Promise.all(Array.from({ length: 8 }, () => enter(MEET)));
    expect(new Set(codes).size).toBe(1);
    expect(await waiting(MEET)).toBe(0); // nobody has joined yet
    const [ana, dan] = [await Seat.player(codes[0]!), await Seat.player(codes[0]!)];
    await ana.until((s) => s.view!.movesAt! > 0);
    expect(ana.view!.movesAt! - Date.now()).toBeWithin(55_000, 60_500);
    expect(await sees(async () => (await waiting(MEET)) === 2)).toBe(true);
    expect(await enter(MEET)).toBe(codes[0]!);

    const eva = await Seat.player(codes[0]!);
    await ana.until((s) => s.view!.unnamed === 3);
    eva.say({ t: "leave" });
    await ana.until((s) => s.view!.unnamed === 2);
    dan.leave();
    await ana.until((s) => s.view!.unnamed === 1);
    expect(await sees(async () => (await waiting(MEET)) === 1)).toBe(true);
    ana.say({ t: "ready" }); // alone, and does not want to wait
    await ana.phase("ready", 0);
    expect(await sees(async () => (await waiting(MEET)) === 0)).toBe(true);

    // Whoever comes now is told that it began, and gets another lobby.
    const late = await Seat.open(codes[0]!, { role: "player" });
    late.say({ t: "join", name: "Late" });
    await late.until((s) => s.heard.some((m) => m.includes('"started"')));
    expect(await enter(MEET)).not.toBe(codes[0]!);
    // Nobody can be the host here, nor look on as a projector does, nor move the game on.
    for (const role of ["host", "screen"] as const) {
      const other = await Seat.open(codes[0]!, { role, token: "" });
      await other.until((s) => s.closed === CLOSED.gone);
      expect(other.heard).toEqual([]);
    }
    ana.next();
    ana.say({ t: "end" });
    await Bun.sleep(300);
    expect([ana.view!.phase, ana.view!.index, ana.closed]).toEqual(["ready", 0, null]);
  });

  test("a game goes by itself to the podium; only who has an account is kept, only who may be seen is seen, and each removes their own", async () => {
    const code = await enter(PLAY);
    const [ana, dan, visitor] = [await account(), await account(), someone()];
    const keys = [await keyOf(ana, PLAY), await keyOf(dan, PLAY)];
    expect(await keyOf(ana, PLAY)).toBe(keys[0]!); // still the same person
    expect((await visitor.send("POST", "/api/results/key", { quizId: PLAY, name: "Ana" })).status).toBe(401);
    const [fast, slow, hidden] = [await Seat.player(code, { key: keys[0] }), await Seat.player(code, { key: keys[1] }), await Seat.player(code)];
    const forged = await Seat.player(code, { key: `${(await dan.send("GET", "/api/me")).body.id}.${"0".repeat(64)}` }), other = await Seat.player(code, { key: await keyOf(ana, HIDE) }); // made up, or for another quiz: no key at all
    for (const s of [forged, other]) {
      expect(s.view!.me!.shown).toBe(false);
      s.say({ t: "leave" });
    }
    const guest = await Seat.player(code, { shown: true });
    const all = [fast, slow, hidden, guest];
    const secret = hidden.view!.me!.name;
    for (const s of all) s.say({ t: "ready" });
    for (const index of [0, 1]) {
      await Promise.all([answers(fast, index, 0), answers(slow, index, 0, 1500), answers(hidden, index, 0, 700), answers(guest, index, 0, 2500)]);
      for (const s of all) expect(s.heard.filter((m) => m.includes(`"phase":"open","index":${index}`)).join("")).not.toMatch(/"correct"|"reference"/);
      await Promise.all(all.map((s) => s.phase("reveal", index)));
    }
    await Promise.all(all.map((s) => s.until((x) => x.view?.phase === "podium", 15_000)));
    const names = [fast, slow].map((s) => s.view!.me!.name);
    for (const s of all) expect(s.view!.top!.map((p) => p.name)).toEqual([...names, guest.view!.me!.name]); // in the game itself
    for (const s of [fast, slow]) expect(s.heard.join("")).not.toContain(secret);
    expect(hidden.view!.me).toMatchObject({ rank: 2, shown: false, hits: 2 });
    await counted(PLAY, 1, 1, 1000); // one game, however many play it, and those who are not shown too

    const board = async () => (await visitor.send("GET", `/api/quizzes/${PLAY}/top`)).body.top;
    const top = await board();
    expect(top.map((r: any) => [r.name, r.score])).toEqual([fast, slow].map((s) => [s.view!.me!.name, s.view!.me!.score])); // as in the game
    expect(JSON.stringify(top)).not.toContain(secret);

    expect(JSON.stringify(top)).not.toContain(guest.view!.me!.name); // nor on the board without an account

    // Each account sees and removes its own, all together or for one quiz; anyone else sees none and removes nothing.
    expect((await dan.send("GET", "/api/results")).body).toMatchObject([{ quizId: PLAY, name: names[1], place: 2, title: quiz.title }]);
    expect((await dan.send("GET", `/api/results?quiz=${HIDE}`)).body).toEqual([]);
    const { id: his } = (await dan.send("GET", "/api/me")).body, { id: hers } = (await ana.send("GET", "/api/me")).body;
    for (const other of [visitor, dan]) expect((await other.send("DELETE", `/api/results${other === dan ? `?of=${his}&quiz=${HIDE}` : ""}`)).status).toBe(204);
    // From a page that was drawn for somebody else, or whose sign-in is over, nothing goes, and that is said.
    expect((await dan.send("DELETE", `/api/results?of=${hers}`)).status).toBe(409);
    expect((await visitor.send("DELETE", `/api/results?of=${hers}`)).status).toBe(401);
    expect((await dan.send("DELETE", "/api/results")).status).toBe(204); // drawn before anybody was signed in: only what the old cookie says
    expect((await visitor.send("GET", "/api/results")).body).toEqual([]);
    expect(await board()).toHaveLength(2);
    expect((await dan.send("DELETE", `/api/results?of=${his}&quiz=${PLAY}`)).status).toBe(204);
    expect((await board()).map((r: any) => r.name)).toEqual([names[0]]);
    // What is in the database about the one left.
    const [row] = await sql(`SELECT * FROM result WHERE quiz_id = '${PLAY}'`);
    expect(JSON.stringify(row)).not.toContain(keys[0]!);
    await ana.send("DELETE", `/api/results?of=${hers}`);
    expect(await board()).toEqual([]);
  });

  test("a quiz changed while its lobby is open is played, and kept, as it is now", async () => {
    const code = await enter(EDIT);
    const [early, who] = [await Seat.player(code), await account()];
    await sql(`UPDATE quiz SET data = replace(replace(data, 'Unu', 'Trei'), 'Online trial', 'Changed') WHERE id = '${EDIT}'`);
    expect(await enter(EDIT)).toBe(code);
    const late = await Seat.player(code, { key: await keyOf(who, EDIT) });
    expect((await someone().send("GET", "/api/online")).body.find((l: any) => l.quizId === EDIT).title.en).toBe("Changed");
    for (const s of [early, late]) s.say({ t: "ready" });
    for (const index of [0, 1]) await Promise.all([early, late].map((s) => answers(s, index, 0)));
    for (const s of [early, late]) {
      await s.until((x) => x.view?.phase === "podium", 15_000);
      expect([s.view!.title.en, s.heard.some((m) => m.includes("Trei")), s.heard.some((m) => m.includes("Unu"))]).toEqual(["Changed", true, false]);
    }
    await sees(async () => (await who.send("GET", "/api/results")).body.length > 0);
    expect((await who.send("GET", "/api/results")).body).toMatchObject([{ quizId: EDIT, score: late.view!.me!.score }]);
  });

  test("without an account nobody is on the board; whoever signs in at the end is, with that very game, and it counts for one account alone", async () => {
    const code = await enter(LATE), late = new Person(), seat = await Seat.player(code, { shown: true }), hers = await account(), with_ = await Seat.player(code, { name: "Eva", key: await keyOf(hers, LATE, "Eva") });
    const put = (who: Person, of: Seat, body: object = { name: "Târziu" }) => who.send("POST", `/api/games/${code}/top`, { ...of.joined!, ...body }).then((r) => r.status);
    for (const s of [seat, with_]) s.say({ t: "ready" });
    for (const index of [0, 1]) await Promise.all([seat, with_].map((s) => answers(s, index, 0)));
    for (const s of [seat, with_]) await s.until((x) => x.view?.phase === "podium", 15_000);
    const board = async () => (await late.send("GET", `/api/quizzes/${LATE}/top`)).body.top.map((r: any) => [r.name, r.score, r.alone]);
    expect((await board()).map(([name]: [string]) => name)).toEqual(["Eva"]);
    expect(await put(late, seat)).toBe(401);
    await late.send("POST", "/api/auth/sign-up/email", { name: "", email: `late-${crypto.randomUUID()}@example.com`, password: "o parola buna" });
    expect(await put(late, seat, {})).toBe(422); // no name of theirs stood beside the words that it is shown
    expect(await put(late, with_)).toBe(404); // another account's game
    expect(await put(late, seat)).toBe(204);
    expect(await board()).toContainEqual(["Târziu", seat.view!.me!.score, false]); // all its points: it was no game alone
    for (const _ of [1, 2]) expect(await put(await account(), seat, { name: "Copie" })).toBe(404);
    expect(await board()).toHaveLength(2);
    expect((await late.send("GET", "/api/me")).body).toMatchObject({ name: "Târziu", topName: "Târziu" }); // the account had no name yet
    expect((await late.send("POST", `/api/games/${code}/keep`, seat.joined!)).status).toBe(404); // the list of games played alone is for those
    // Off: gone from the board at once, and no game puts them back.
    expect((await late.send("POST", "/api/me/top", { onTop: false })).status).toBe(204);
    expect((await board()).map(([name]: [string]) => name)).toEqual(["Eva"]);
    expect((await late.send("GET", "/api/me/rank")).body).toEqual({ rungs: [], of: 0 });
    expect([await put(late, seat), (await late.send("POST", "/api/results/key", { quizId: LATE, name: "Târziu" })).status]).toEqual([409, 409]);
    // Another name for the account, beside those words, is its name there too.
    expect((await hers.send("POST", "/api/me/name", { name: "Eva Nouă", top: true })).status).toBe(200);
    expect((await board()).map(([name]: [string]) => name)).toEqual(["Eva Nouă"]);
    expect((await hers.send("POST", "/api/me/name", { name: "Doar aici" })).status).toBe(200);
    expect((await board()).map(([name]: [string]) => name)).toEqual(["Eva Nouă"]); // where nothing was said beside it, it is not
    expect((await hers.send("POST", "/api/me/name", { name: "Robot 3", top: true })).status).toBe(409);
  });

  test("what a browser won before results belonged to accounts is still its own to see and remove, by its cookie", async () => {
    const secret = crypto.randomUUID(), hash = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex"), old = someone();
    await sql(`INSERT INTO result (quiz_id, player, name, score, hits, at) VALUES ('${HIDE}', '${hash(hash(`${secret} ${HIDE}`))}', 'Dinainte', 500, 1, ${Date.now()})`);
    const asked = (method: string, who: Person, cookie: string) => who.raw(method, "/api/results", undefined, { cookie });
    expect(await (await asked("GET", old, "__Host-results=altul")).json()).toEqual([]);
    expect(await (await asked("GET", old, `__Host-results=${secret}`)).json()).toMatchObject([{ quizId: HIDE, name: "Dinainte" }]);
    expect((await asked("DELETE", old, `__Host-results=${secret}`)).status).toBe(204);
    expect((await old.send("GET", `/api/quizzes/${HIDE}/top`)).body.top).toEqual([]);
  });

  test("only public quizzes are played online, and a private one's board is nobody's to see", async () => {
    const ana = await Person.signedUp("ana");
    const { body } = await ana.send("POST", "/api/quizzes", quiz);
    expect((await ana.send("POST", "/api/online", { quizId: body.id })).status).toBe(404);
    expect((await ana.send("GET", `/api/quizzes/${body.id}/top`)).status).toBe(404);
    expect((await ana.send("GET", `/api/quizzes/${EMPTY}/top`)).body).toEqual({ title: quiz.title, top: [] });
  });
});

test("alone, the first question comes at once, the game goes on by itself or as soon as they press, and nobody else gets in", async () => {
  const ana = await Person.signedUp("ana");
  const { body } = await ana.send("POST", "/api/quizzes", quiz); // her own, which is not public
  const { body: { code, token } } = await ana.send("POST", "/api/games", { quizId: body.id, alone: true });
  const other = await Seat.open(code, { role: "player" });
  await other.until((s) => s.closed === CLOSED.gone);
  expect(other.heard).toEqual([]);
  const seat = await Seat.open(code, { role: "player", host: token });
  for (const index of [0, 1]) {
    await answers(seat, index, index);
    await seat.phase("reveal", index);
    expect(seat.view!.movesAt! - seat.view!.since).toBeWithin(4000, 7000);
    if (index === 0) seat.next(), seat.next(); // twice, in a hurry
  }
  await seat.phase("podium");
  expect(seat.view!.me).toMatchObject({ name: "", hits: 1 });
  seat.say({ t: "again" });
  await seat.phase("ready", 0);
  if (!local) return;
  await counted(body.id, 1, 1, 500);
  await answers(seat, 0, 1);
  await counted(body.id, 2, 1, 500); // the second one is played as well, but not to its end
});

describe.skipIf(!local).concurrent("a finished game played alone", () => {
  /** Plays a quiz alone, up to the end or not, and gives what its page then sends to the site. */
  const alone = async (who: Person, quizId: string, choices = [0, 0], ends = true) => {
    const { code, token } = (await who.send("POST", "/api/games", { quizId, alone: true })).body;
    const seat = await Seat.open(code, { role: "player", host: token });
    const go = async () => {
      for (const [index, choice] of choices.entries()) {
        await answers(seat, index, choice);
        await seat.phase("reveal", index);
        if (index < choices.length - 1 || ends) seat.next();
      }
      if (ends) await seat.phase("podium");
      return { score: seat.view!.me!.score, hits: seat.view!.me!.hits };
    };
    return { code, seat, ...(await go()), pass: seat.joined!, go };
  };
  const mine = async (who: Person) => (await who.send("GET", "/api/me/alone")).body;

  test("is kept once, by the account of whoever played it, also when they signed in only after its end, and goes with the account", async () => {
    const visitor = new Person(), game = await alone(visitor, SOLO, [0, 1]);
    const keep = (who: Person, body: object = game.pass) => who.send("POST", `/api/games/${game.code}/keep`, body);
    expect((await keep(visitor)).status).toBe(401);
    // They sign in on that very page, in the same browser.
    const email = `solo-${crypto.randomUUID()}@example.com`, password = "o parola buna";
    expect((await visitor.send("POST", "/api/auth/sign-up/email", { name: "", email, password })).status).toBe(200);
    expect(await mine(visitor)).toEqual([]);
    for (const again of [1, 2]) expect((await keep(visitor)).status, String(again)).toBe(204);
    const [kept, ...more] = await mine(visitor);
    expect(more).toEqual([]);
    expect(kept).toEqual({ id: expect.any(String), quizId: SOLO, title: quiz.title, score: game.score, hits: 1, questions: 2, at: expect.any(Number) });
    expect((await visitor.send("GET", "/api/me/data")).body.gamesAlone).toMatchObject([{ points: game.score, right: 1, questions: 2 }]);
    // Whoever has the page next, on the same computer, has their own games only; and nobody gets in by the number of the game.
    const other = await Person.signedUp("solo");
    expect((await keep(other)).status).toBe(404);
    expect((await keep(other, { ...game.pass, token: "nu-e-al-lui" })).status).toBe(404);
    await other.send("DELETE", `/api/me/alone?game=${kept.id}`);
    expect(await mine(other)).toEqual([]);
    expect(await mine(visitor)).toHaveLength(1);
    // The next one in the same room is another game.
    game.seat.say({ t: "again" });
    await game.seat.phase("ready", 0);
    expect((await keep(visitor)).status).toBe(404); // it is not over
    await game.go();
    expect((await keep(visitor)).status).toBe(204);
    expect(await mine(visitor)).toHaveLength(2);
    expect((await visitor.send("DELETE", `/api/me/alone?game=${kept.id}`)).status).toBe(204);
    expect((await mine(visitor)).map((g: any) => g.id)).not.toContain(kept.id);
    const { id } = (await visitor.send("GET", "/api/me")).body;
    expect((await visitor.send("POST", `/api/auth/delete-user?of=${id}`, { password })).status).toBe(200);
    expect(await sql(`SELECT id FROM solo_game WHERE user_id = '${id}'`)).toEqual([]);
  });

  test("is kept after a battle for a map too, but that is on no leaderboard, as it is won by regions and not by points", async () => {
    const ana = await account("harta"), { id } = (await ana.send("POST", "/api/quizzes", { ...quiz, slides: Array.from({ length: 10 }, () => quiz.slides[0]) })).body;
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: id, alone: true, battle: "RO" })).body, seat = await Seat.open(code, { role: "player", host: token });
    // Alone a question ends once it is answered, and the map waits only for who chooses; all else goes on at a press. A socket may say 30 things in 5 seconds.
    for (const end = Date.now() + 55_000; seat.view?.phase !== "podium" && Date.now() < end; await Bun.sleep(170)) {
      const from = seat.view?.battle?.pick?.from;
      if (from) seat.say({ t: "take", region: from[0]! });
      else if (seat.view?.phase === "open") seat.answer(0);
      else if (seat.view) seat.next();
    }
    expect((await ana.send("POST", `/api/games/${code}/keep`, seat.joined!)).status).toBe(204);
    expect((await ana.send("POST", `/api/games/${code}/top`, { ...seat.joined!, name: "Ana" })).status).toBe(404);
    seat.leave();
  }, 60_000);

  test("counts for half on the leaderboard, by the points of the game itself, for one account, under a name that it chose for that", async () => {
    const ana = await account("solo4"), game = await alone(ana, SOLO);
    const put = (body: object) => ana.send("POST", `/api/games/${game.code}/top`, { ...game.pass, ...body });
    const board = async () => (await ana.send("GET", `/api/quizzes/${SOLO}/top`)).body.top;
    expect(game.score).toBeGreaterThan(1000);
    expect(await board()).toEqual([]);
    for (const [body, status] of [[{}, 422], [{ name: " " }, 422], [{ name: "Robot 2" }, 409], [{ name: "Ana", token: "altul" }, 404], [{ name: "Ana", id: "altul" }, 404]] as const) expect((await put(body)).status, JSON.stringify(body)).toBe(status);
    expect(await board()).toEqual([]);
    expect((await new Person().send("POST", `/api/games/${game.code}/top`, { ...game.pass, name: "Ana" })).status).toBe(401);
    expect((await put({ name: "  Ana ", score: 999_999, hits: 99, alone: false })).status).toBe(204); // what else the page says is not heard
    const half = { name: "Ana", score: Math.floor(game.score / 2), hits: 2, alone: true };
    expect(await board()).toEqual([half]);
    await put({});
    expect((await (await account("solo5")).send("POST", `/api/games/${game.code}/top`, { ...game.pass, name: "Copie" })).status).toBe(404); // the same game for somebody else, or under other names
    expect(await board()).toEqual([half]);
    expect((await ana.send("GET", "/api/me/rank")).body).toEqual({ rungs: [], of: 0 }); // and no game alone moves the place among all who play online
    expect((await ana.send("GET", `/api/results?quiz=${SOLO}`)).body).toMatchObject([{ ...half, place: 1 }]); // found again, and removed, like any other
    expect((await ana.send("DELETE", `/api/results?of=${(await ana.send("GET", "/api/me")).body.id}&quiz=${SOLO}`)).status).toBe(204);
    expect(await board()).toEqual([]);
  });

  test("goes nowhere before its end, nor when it was ended early, nor from a game with others", async () => {
    const ana = await Person.signedUp("solo2"), game = await alone(ana, SOLO, [0], false);
    const both = (code: string, pass: object) => Promise.all([ana.send("POST", `/api/games/${code}/keep`, pass), ana.send("POST", `/api/games/${code}/top`, { ...pass, name: "Ana" })]).then((all) => all.map((r) => r.status));
    expect(await both(game.code, game.pass)).toEqual([404, 404]);
    game.seat.say({ t: "end" });
    await game.seat.phase("podium");
    expect(await both(game.code, game.pass)).toEqual([404, 404]);
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: SOLO, friends: true })).body, seat = await Seat.player(code, { host: token });
    expect(await both(code, seat.joined!)).toEqual([404, 404]);
    expect(await mine(ana)).toEqual([]);
  });

  test("of a quiz of one's own is kept, and is on no leaderboard", async () => {
    const ana = await Person.signedUp("solo3"), { id } = (await ana.send("POST", "/api/quizzes", quiz)).body, game = await alone(ana, id);
    expect((await ana.send("POST", `/api/games/${game.code}/keep`, game.pass)).status).toBe(204);
    expect((await ana.send("POST", `/api/games/${game.code}/top`, { ...game.pass, name: "Ana" })).status).toBe(204);
    expect(await sql(`SELECT * FROM result WHERE quiz_id = '${id}'`)).toEqual([]);
    expect(await mine(ana)).toMatchObject([{ quizId: null, title: quiz.title, score: game.score }]); // there is no public page to go to
    await ana.send("DELETE", `/api/quizzes/${id}`);
    expect(await mine(ana)).toHaveLength(1); // what they played stays theirs
  });
});

describe.concurrent("with friends", () => {
  const open = async () => {
    const ana = await Person.signedUp("ana");
    const { body } = await ana.send("POST", "/api/quizzes", quiz);
    const game = (await ana.send("POST", "/api/games", { quizId: body.id, friends: "unless-aloud" })).body as { code: string; token: string; hosts: boolean };
    expect(game.hosts).toBe(false); // every question is on the screens: they play too
    return { ...game, quizId: body.id as string };
  };

  test("whoever opened it plays, starts it, and starts it again; the rest goes by itself", async () => {
    const { code, token, quizId } = await open();
    const friend = await Seat.player(code);
    const starter = await Seat.player(code, { host: token });
    await friend.until((s) => s.view!.names?.length === 2);
    expect([starter.view!.me!.leads, friend.view!.me!.leads]).toEqual([true, false]);
    friend.next();
    await Bun.sleep(200);
    expect(friend.view!.phase).toBe("lobby");
    starter.next();
    for (const index of [0, 1]) {
      await Promise.all([answers(starter, index, 0), answers(friend, index, 1)]);
      await Promise.all([starter, friend].map((s) => s.phase("reveal", index)));
      expect(friend.view!.top?.map((p) => p.id)).toEqual(index ? undefined : [starter, friend].map((s) => s.joined!.id)); // once, in the middle
    }
    await friend.until((s) => s.view?.phase === "podium", 15_000);
    if (local) await counted(quizId, 1, 1, 500);
    friend.say({ t: "again" });
    starter.say({ t: "again" });
    await friend.phase("lobby");
    expect(friend.view!.me).toMatchObject({ score: 0, hits: 0 });

    // Whoever opened it is gone for good: a friend can start it.
    starter.leave();
    await friend.until((s) => s.view!.me!.leads);
    friend.next();
    await friend.phase("ready", 0);
    expect(friend.closed).not.toBe(CLOSED.gone);
  });

  test("whoever is left alone hears at once that there is no place any more, and of it again when the friend is back with their points", async () => {
    const { code, token } = await open();
    const starter = await Seat.player(code, { host: token }), friend = await Seat.player(code), pass = { id: friend.joined!.id, token: friend.joined!.token };
    starter.next();
    await Promise.all([answers(starter, 0, 1), answers(friend, 0, 0)]);
    await starter.phase("reveal", 0);
    expect(starter.view!.me!.solo).toBeUndefined();
    const points = starter.view!.top!.find((p) => p.id === pass.id)!.score;
    friend.say({ t: "gone" });
    await starter.until((s) => s.view!.me!.solo === true);
    friend.leave(); // the page hangs up only a moment later
    const back = await Seat.open(code, { role: "player", ...pass });
    await back.until((s) => s.view?.me !== undefined);
    expect([back.view!.me!.solo, back.view!.me!.score]).toEqual([undefined, points]);
    await starter.until((s) => !s.view!.me!.solo, 2000); // at once, not only at the next step
    expect(starter.view!.phase).toBe("reveal");
    back.say({ t: "places" });
    await back.until((s) => s.heard.some((m) => m.startsWith('{"t":"places"')));
    await starter.phase("ready", 1);
    expect(starter.view!.me!.solo).toBeUndefined();
  });

  test("whoever leads it chooses in the lobby how often the leaderboard is shown, and nobody else", async () => {
    const { code, token } = await open();
    const friend = await Seat.player(code);
    const starter = await Seat.player(code, { host: token });
    await starter.until((s) => s.view!.names?.length === 2);
    friend.say({ t: "leaderboard", every: 1 });
    for (const every of [-1, 1.5, 101, "2", undefined] as any[]) starter.say({ t: "leaderboard", every });
    starter.say({ t: "leaderboard", every: 0 });
    await friend.until((s) => s.view!.leaderboardEvery !== undefined);
    expect(friend.heard.map((m) => JSON.parse(m).leaderboardEvery).filter((x) => x !== undefined)).toEqual([0]);
    starter.next();
    await Promise.all([answers(starter, 0, 0), answers(friend, 0, 1)]);
    await friend.phase("reveal", 0);
    expect(friend.view).not.toHaveProperty("top");
    starter.say({ t: "leaderboard", every: 1 }); // too late: the game began
    await friend.phase("ready", 1);
    await Promise.all([answers(starter, 1, 0), answers(friend, 1, 1)]);
    await friend.phase("podium");
    expect(friend.view!.top).toHaveLength(2);
  });

  test("a quiz whose questions are read aloud starts with its opener as the host, who alone sees the words", async () => {
    const ana = await Person.signedUp("ana");
    const { body: { id: quizId } } = await ana.send("POST", "/api/quizzes", { ...quiz, slides: [quiz.slides[0], { ...quiz.slides[1], showText: false }] });
    const { body: { code, token, hosts } } = await ana.send("POST", "/api/games", { quizId, friends: "unless-aloud" });
    expect(hosts).toBe(true);
    const [host, friend] = [await Seat.open(code, { role: "host", token }), await Seat.player(code)];
    await friend.until((s) => s.view!.way === "hall");
    host.next();
    await answers(friend, 0, 0);
    await friend.phase("reveal", 0);
    expect(friend.heard.join("")).toContain('"Unu"');
    host.next();
    await host.until((s) => s.view!.index === 1 || s.view!.phase === "board");
    if (host.view!.phase === "board") host.next();
    await friend.phase("ready", 1);
    await host.phase("ready", 1);
    expect([friend.view!.slide!.text, host.view!.slide!.text]).toEqual([null, t("Doi")]);
  });

  test("a big screen opened in the middle joins in and leads nothing, and the game goes on when it is closed", async () => {
    const { code, token } = await open();
    const [starter, friend] = [await Seat.player(code, { host: token }), await Seat.player(code)];
    starter.next();
    await friend.phase("open", 0);
    const screen = await Seat.open(code, { role: "screen" });
    await screen.phase("open", 0);
    screen.next();
    screen.say({ t: "lead", plays: false });
    await Promise.all([answers(starter, 0, 0), answers(friend, 0, 1)]);
    await Promise.all([screen, friend].map((s) => s.phase("reveal", 0)));
    expect(screen.heard.slice(0, -1).join("")).not.toMatch(/"correct"|"counts"|"reference"|Geneza/);
    expect(screen.heard.join("")).not.toMatch(/"token"|"leads":true/);
    // The leaderboard has a moment of its own now, on the big screen and on every phone.
    await Promise.all([screen, starter, friend].map((s) => s.phase("board", 0)));
    for (const s of [screen, starter, friend]) expect(s.view!.top!.map((p) => p.id)).toEqual([starter, friend].map((s) => s.joined!.id));
    screen.leave();
    await Promise.all([answers(starter, 1, 0), answers(friend, 1, 1)]);
    await Promise.all([starter, friend].map((s) => s.phase("podium")));
    expect(starter.view!.me!.leads).toBe(true);
  });

  test("whoever opened it can just host it, and play after all, until it starts; a friend decides neither", async () => {
    const { code, token } = await open();
    const [starter, friend] = [await Seat.player(code, { host: token }), await Seat.player(code)];
    friend.say({ t: "lead", plays: false });
    await friend.until((s) => s.view!.names?.length === 2);
    expect(friend.view!.way).toBe("friends");
    starter.say({ t: "lead", plays: false });
    await starter.until((s) => s.view!.way === "hall");
    starter.say({ t: "leave" }); // as the page does, on its way to the host's
    await friend.until((s) => s.view!.way === "hall" && s.view!.names?.length === 1);
    const host = await Seat.open(code, { role: "host", token });
    await host.phase("lobby");
    host.say({ t: "lead", plays: true });
    await friend.until((s) => s.view!.way === "friends");
    const again = await Seat.player(code, { host: token });
    await friend.until((s) => s.view!.names?.length === 2);
    again.next();
    await friend.phase("ready", 0);
    again.say({ t: "lead", plays: false }); // too late: the game began
    await answers(friend, 0, 0);
    expect([again, friend].map((s) => s.view!.way)).toEqual(["friends", "friends"]);
  });

  test("nobody waits for a player who left for good, in the lobby or in the middle of a question", async () => {
    const { code, token } = await open();
    const [starter, friend, third] = [await Seat.player(code, { host: token }), await Seat.player(code), await Seat.player(code)];
    third.say({ t: "leave" });
    await starter.until((s) => s.view!.names?.length === 2);
    starter.next();
    await answers(starter, 0, 0);
    friend.say({ t: "leave" });
    await starter.phase("reveal", 0);
    expect(starter.view!.now).toBeLessThan(starter.view!.closesAt); // at once, and not when the time was up
    expect(starter.view!.top!.map((p) => p.name)).toEqual([starter.name]);
  });
});
