import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { TestDatabase } from "../src/host/testing";
import { MOST_BYTES, PIECE, type Standing } from "../src/shared/media";
import { Admin } from "../src/worker/admin";
import { FOR_ALL, Media, PER_PERSON } from "../src/worker/media";
import type { Stand } from "../src/files/desk";
import { LEAD_MS } from "../src/worker/game";
import { Quizzes } from "../src/worker/quizzes";
import { table, viewer } from "./database";
import { Person, SITE, Seat, sql } from "./support";

setDefaultTimeout(30_000);
const HOUR = 3_600_000, DAY = 24 * HOUR;
const t = (s: string) => ({ ro: s, en: s });
const question = (media?: object) => ({ type: "question", text: t("Cine?"), options: [{ text: t("Noe"), correct: true }, { text: t("Lot") }], media });
const quiz = (...slides: object[]) => ({ title: t("Cu poze"), slides });

describe("whose the files are", () => {
  let db: TestDatabase, media: Media, keeper: ReturnType<typeof Bun.serve>;
  const stands = new Map<string, Stand>(), dropped: string[] = [], pieces: string[] = [];
  let away = false;
  const dan = { ...viewer, id: "dan", owner: false }, eva = { ...viewer, id: "eva", owner: false };
  const by = (who: typeof dan) => new Quizzes(db, who, media);
  const ready = (bytes = 1000, kind: "picture" | "video" = "picture"): Stand => ({ state: "ready", facts: { kind, width: 10, height: 10, bytes, ...(kind === "video" && { seconds: 3, sound: true }) } });
  /** A file that somebody sent whole. */
  const sent = async (who: typeof dan, bytes = 1000, kind: "picture" | "video" = "picture") => {
    const id = await media.begin(who, bytes);
    stands.set(id, ready(bytes, kind));
    await media.stand(who, [id]);
    return { id, kind };
  };
  const count = async () => (await db.prepare("SELECT count(*) AS n FROM media").first<{ n: number }>())!.n;

  beforeAll(async () => {
    ({ d1: db } = await table(["dan", "eva"]));
    keeper = Bun.serve({ port: 0, async fetch(request) {
      if (away || request.headers.get("authorization") !== "Bearer known") return new Response(null, { status: 503 });
      const { pathname, searchParams } = new URL(request.url);
      if (pathname === "/link") return Response.json({ url: `https://bucket/${searchParams.get("id")}/${searchParams.get("name")}?${Math.random()}` });
      if (pathname === "/piece") return pieces.push(searchParams.get("id")!), Response.json({ at: Number(searchParams.get("at")) + (await request.arrayBuffer()).byteLength });
      const { ids } = (await request.json()) as { ids: string[] };
      if (pathname === "/drop") return dropped.push(...ids), new Response(null, { status: 204 });
      return Response.json(Object.fromEntries(ids.map((id) => [id, stands.get(id) ?? { state: "gone" }])));
    } });
    media = new Media(db, `http://127.0.0.1:${keeper.port}`, "known", { person: 5000, all: 20_000 });
  });
  afterAll(() => keeper.stop(true));

  test("no more than 100 MB, no more than a person's room, and no more than there is for all", async () => {
    await expect(media.begin(dan, MOST_BYTES + 1)).rejects.toMatchObject({ fault: "big" });
    await expect(media.begin(null, 10)).rejects.toMatchObject({ fault: "signin" });
    for (const size of [0, -1, 1.5, NaN]) await expect(media.begin(dan, size)).rejects.toMatchObject({ fault: "invalid" });
    // As many at once as anybody likes: the room is taken in the same statement that looks at it.
    const all = await Promise.allSettled(Array.from({ length: 12 }, () => media.begin(dan, 1000)));
    expect(all.filter((a) => a.status === "fulfilled")).toHaveLength(3); // each may grow to 1,500 of the 5,000
    expect(all.find((a) => a.status === "rejected")).toMatchObject({ reason: { fault: "room" } });
    await media.sweep(Date.now() + DAY);
    await media.sweep(Date.now() + 3 * DAY);
    expect(await count()).toBe(0);
    const few = new Media(db, `http://127.0.0.1:${keeper.port}`, "known", { person: 5000, all: 2000 });
    await few.begin(dan, 1000);
    await expect(few.begin(eva, 1000)).rejects.toMatchObject({ fault: "room" });
    await db.prepare("DELETE FROM media").bind().run();
    expect(MOST_BYTES * 5).toBeLessThan(PER_PERSON);
    expect(PER_PERSON).toBeLessThan(FOR_ALL / 10);
  });

  test("what somebody took out makes room for the next one, but not within the hour, as it may still come back", async () => {
    const old = await sent(dan, 3000), later = async (ms: number) => void (await db.prepare("UPDATE media SET made_at = made_at - ?").bind(ms).run());
    await expect(media.begin(dan, 2000)).rejects.toMatchObject({ fault: "room" });
    await later(2 * HOUR);
    const kept = await by(dan).create(quiz(question(old)));
    await expect(media.begin(dan, 2000)).rejects.toMatchObject({ fault: "room" }); // a quiz has it
    await by(dan).remove(kept.id);
    expect(await media.begin(dan, 2000)).toBeString();
    expect(dropped).toContain(old.id);
    await db.prepare("DELETE FROM media").bind().run();
  });

  test("a quiz takes only what its maker sent, what it had, or what everyone may see: never somebody's private file", async () => {
    const mine = await sent(dan), film = await sent(eva, 1000, "video"), filesIn = (q: { quiz: { slides: any[] } }) => q.quiz.slides.map((s) => s.media);
    const own = await by(dan).create(quiz(question(mine), question(film), question({ id: "f".repeat(32), kind: "video" })));
    expect(filesIn(own)).toEqual([mine, undefined, undefined]);
    // What it says of a file counts for nothing: a page for a video never gets a picture.
    expect(filesIn(await by(dan).create(quiz(question({ ...mine, kind: "video" }), { type: "video", media: { ...mine, kind: "video" } })))).toEqual([mine, undefined]);
    // In a public quiz everyone sees it, and it stays in their copies.
    const hers = await by(eva).create(quiz(question(film)));
    await db.prepare("UPDATE quiz SET public = 1 WHERE id = ?").bind(hers.id).run();
    const copy = await by(dan).create(hers.quiz);
    expect(filesIn(copy)).toEqual([film]);
    await db.prepare("UPDATE quiz SET public = 0 WHERE id = ?").bind(hers.id).run();
    expect(filesIn(await by(dan).update(copy.id, copy.version, { ...copy.quiz, title: t("Altul") }))).toEqual([film]);
    expect(filesIn(await by(dan).create(hers.quiz))).toEqual([undefined]);

    // The day after nobody has it, it goes; one that a quiz has stays, also in the copy alone, and after its sender left.
    await by(eva).remove(hers.id);
    await db.prepare(`DELETE FROM "user" WHERE id = 'eva'`).bind().run();
    const lone = await sent(dan), now = Date.now();
    await media.sweep(now);
    await media.sweep(now + DAY - 1);
    expect(dropped).not.toContain(lone.id);
    await media.sweep(now + DAY);
    expect(dropped).toContain(lone.id);
    for (const { id } of [mine, film]) expect(dropped).not.toContain(id);
    await by(dan).remove(copy.id);
    await media.sweep(now + DAY); // its sender has no account any more, so nothing waits
    expect(dropped).toContain(film.id);
    for (const q of await by(dan).mine()) await by(dan).remove(q.id);
    await db.prepare("DELETE FROM media").bind().run();
  });

  test("once a file is whole, no other piece of it is passed on, whatever is known of how it stands", async () => {
    const id = await media.begin(dan, 30), piece = (at: number) => media.piece(dan, id, at, new ArrayBuffer(10)), passed = () => pieces.filter((p) => p === id).length;
    expect([await piece(0), await piece(10)]).toEqual([{ at: 10 }, { at: 20 }]);
    stands.set(id, { state: "coming" }); // the word on how it stands is behind
    expect(await piece(20)).toEqual({ at: 30 });
    expect([await piece(0), await piece(20), passed()]).toEqual([{ at: 30 }, { at: 30 }, 3]); // as for one that came twice
    stands.set(id, ready(30));
    await media.stand(dan, [id]);
    expect([await piece(0), passed()]).toEqual([{ at: 30 }, 3]);
    // Its kind is still learnt while it is made ready: a quiz can be saved with it by then.
    const film = await media.begin(dan, 10);
    stands.set(film, { state: "coming" });
    await media.piece(dan, film, 0, new ArrayBuffer(10));
    stands.set(film, { state: "making", kind: "video", done: 0, waits: false });
    await media.stand(dan, [film]);
    expect(await db.prepare("SELECT state, kind FROM media WHERE id = ?").bind(film).first()).toEqual({ state: "making", kind: "video" });
    await db.prepare("DELETE FROM media").bind().run();
  });

  test("a file that failed before anybody saw it being made stays in its maker's quiz, who is told of it", async () => {
    const id = await media.begin(dan, 10);
    stands.set(id, { state: "failed", why: "kind", kind: "picture" });
    await media.piece(dan, id, 0, new ArrayBuffer(10));
    const { quiz: saved } = await by(dan).create(quiz(question({ id, kind: "picture" })));
    expect(saved.slides[0]).toMatchObject({ media: { id, kind: "picture" } });
    expect(await media.toPlay(saved.slides)).toEqual({ files: {}, waits: false, bad: true });
    await db.prepare("DELETE FROM media").bind().run();
  });

  test("whoever approves a quiz for everyone sees its files, and can't approve it while one is still on its way", async () => {
    const [picture, film] = [await sent(dan), await media.begin(dan, 1000)], admin = new Admin(db, media);
    stands.set(film, { state: "making", kind: "video", done: 0.5, waits: false });
    await media.stand(dan, [film]);
    const { id, version } = await by(dan).create(quiz(question(picture), { type: "video", media: { id: film, kind: "video" } }));
    await by(dan).share(id, true);
    expect(await admin.quiz(id)).toMatchObject({ standing: "waiting", waits: true, files: { [picture.id]: { kind: "picture" } } });
    await expect(admin.approve(id, version)).rejects.toMatchObject({ fault: "preparing" });
    stands.set(film, ready(1000, "video"));
    expect(Object.keys((await admin.quiz(id)).files).sort()).toEqual([picture.id, film].sort());
    expect(await admin.approve(id, version)).toMatchObject({ standing: "public", waits: false });
    // Another file is another quiz: it waits to be seen again.
    const other = await sent(dan);
    expect(await by(dan).update(id, version, quiz(question(other)))).toMatchObject({ public: false, shared: { standing: "waiting" } });
    await by(dan).remove(id);
    await db.prepare("DELETE FROM media").bind().run();
  });

  test("a file stays written down until it is really deleted, and nothing is lost while the program that keeps them is away", async () => {
    const lone = await sent(dan), id = await media.begin(dan, 10), now = Date.now();
    stands.set(id, { state: "making", kind: "video", done: 0.4, waits: false });
    expect((await media.stand(dan, [id]))[id]).toEqual({ state: "making", kind: "video", done: 0.4, waits: false } as Standing);
    away = true;
    expect((await media.stand(dan, [id]))[id]).toMatchObject({ state: "making", waits: true });
    expect(await media.toPlay([{ ...(question({ id, kind: "video" }) as any) }])).toEqual({ files: {}, waits: true, bad: false });
    await media.sweep(now);
    await expect(media.sweep(now + DAY)).rejects.toThrow();
    expect(await count()).toBe(2);
    await expect(media.link(lone.id, "large.webp")).rejects.toMatchObject({ fault: "away" });
    away = false;
    const link = await media.link(lone.id, "large.webp");
    expect(link).toContain(`https://bucket/${lone.id}/large.webp`);
    expect(await media.link(lone.id, "large.webp")).toBe(link!); // a hall asks for it at once
    expect(await media.link(lone.id, "facts.json")).toBeNull();
    await new Media(db, "", "").sweep(now + 9 * DAY); // with the files switched off it ends, and keeps them for later
    expect(await count()).toBe(2);
    stands.set(id, { state: "gone" });
    expect((await media.stand(dan, [id]))[id]).toMatchObject({ state: "failed", why: "lost" });
    await media.sweep(now + 2 * DAY);
    expect(await count()).toBe(0);
  });
});

/** Through the whole site, with real files. */
describe("a file on its way through the site", () => {
  let ana: Person, dan: Person;
  const files: Record<"picture" | "film", Uint8Array> = {} as never;
  beforeAll(async () => {
    [ana, dan] = await Promise.all([Person.signedUp("ana"), Person.signedUp("dan")]);
    const make = (...args: string[]) => new Uint8Array(Bun.spawnSync(["ffmpeg", "-v", "error", ...args, "pipe:1"]).stdout);
    files.picture = make("-f", "lavfi", "-i", "testsrc2=s=1200x800:d=0.04", "-frames:v", "1", "-f", "image2pipe", "-c:v", "mjpeg");
    files.film = make("-f", "lavfi", "-i", "testsrc2=s=640x360:d=1", "-f", "lavfi", "-i", "sine=d=1", "-shortest", "-f", "matroska", "-c:v", "libx264", "-c:a", "aac");
  });
  const send = async (who: Person, bytes: Uint8Array) => {
    const { status, body } = await who.send("POST", "/-/media", { size: bytes.length });
    expect(status).toBe(201);
    for (let at = 0; at < bytes.length; ) {
      const answer = await who.send("PUT", `/-/media/${body.id}?at=${at}`, bytes.slice(at, at + 50_000));
      expect(answer.status).toBe(200);
      at = answer.body.at;
    }
    return body.id as string;
  };
  const ready = async (who: Person, id: string) => {
    for (const end = Date.now() + 20_000; Date.now() < end; await Bun.sleep(100)) {
      const here = (await who.send("GET", `/-/media?ids=${id}`)).body[id] as Standing;
      if (here.state === "ready" || here.state === "failed") return here;
    }
    throw new Error("not made ready");
  };

  test("is sent, made ready, played, and found only by whoever was shown it", async () => {
    const [picture, film] = await Promise.all([send(ana, files.picture), send(ana, files.film)]);
    const [seen, played] = await Promise.all([ready(ana, picture), ready(ana, film)]);
    expect(seen).toMatchObject({ state: "ready", shown: { kind: "picture", width: 1200, height: 800 } });
    expect(played).toMatchObject({ state: "ready", shown: { kind: "video", width: 640, height: 360, sound: true } });

    const made = await ana.send("POST", "/api/quizzes", quiz(question({ id: picture, kind: "picture" }), { type: "video", media: { id: film, kind: "video" } }, question({ id: film, kind: "video" })));
    expect(made.body.quiz.slides.map((s: any) => s.media)).toEqual([{ id: picture, kind: "picture" }, { id: film, kind: "video" }, { id: film, kind: "video" }]);
    expect((await dan.send("GET", `/api/quizzes/${made.body.id}`)).status).toBe(404);
    expect((await dan.send("DELETE", `/api/media/${picture}`)).status).toBe(204); // and nothing happens
    expect((await dan.send("PUT", `/api/media/${picture}?at=0`, files.picture)).status).toBe(404);

    // The site sends browsers on to the bucket, with a link that ends; the bucket itself is closed.
    const link = await fetch(`${SITE}${seen.shown!.small}`, { redirect: "manual" });
    expect([link.status, link.headers.get("cache-control")]).toEqual([302, "private, max-age=1800"]);
    const at = new URL(link.headers.get("location")!);
    expect((await fetch(at)).headers.get("content-type")).toBe("image/webp");
    expect((await fetch(`${at.origin}${at.pathname}`)).status).toBe(403);
    const part = await fetch(`${SITE}${played.shown!.small}`, { headers: { range: "bytes=0-99" } }); // as Safari asks for a video
    expect([part.status, (await part.arrayBuffer()).byteLength]).toEqual([206, 100]);
    for (const wrong of [`/media/${"0".repeat(32)}`, `/media/${picture}/facts.json`, `/media/${picture}/..%2f..`, "/media/x/large.webp"]) expect((await fetch(SITE + wrong, { redirect: "manual" })).status).not.toBe(302);

    // Played by two in different places: the video waits for both, and the answers begin after it.
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: made.body.id, friends: true, apart: true })).body;
    const [one, two] = [await Seat.player(code, { host: token }), await Seat.player(code)];
    one.next();
    await two.phase("ready", 0);
    expect(two.view!.slide!.media).toEqual(seen.shown!);
    await Promise.all([one, two].map((p) => p.phase("open", 0)));
    await Bun.sleep(LEAD_MS + 50); // the word that it opens comes a little before it does
    one.answer(0), two.answer(1);
    await Promise.all([one, two].map((p) => p.until((s) => s.view?.phase === "watch", 12_000)));
    expect(two.view!.slide).toMatchObject({ type: "video", media: played.shown! });
    one.say({ t: "watched", index: 1 });
    one.say({ t: "watched", index: 1 });
    await Bun.sleep(300);
    expect(two.view!.phase).toBe("watch");
    two.say({ t: "watched", index: 1 });
    await Promise.all([one, two].map((p) => p.phase("watch", 2)));
    one.say({ t: "watched", index: 1 }); // late word of the one before
    two.say({ t: "watched", index: 2 });
    await Bun.sleep(300);
    expect(two.view!.phase).toBe("watch");
    one.leave(); // the other one waited for them alone
    await two.phase("ready", 2);
    two.leave();
  }, 60_000);

  test("in one room only the big screen's word counts, and whoever leads can pass over the video", async () => {
    const film = await send(ana, files.film);
    await ready(ana, film);
    const page = { type: "video", media: { id: film, kind: "video" } };
    const { body: made } = await ana.send("POST", "/api/quizzes", quiz(page, page, page, question()));
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: made.id })).body;
    const host = await Seat.open(code, { role: "host", token }), wall = await Seat.open(code, { role: "screen" }), phone = await Seat.player(code);
    await host.until((s) => s.view?.screens === 1 && s.view.players === 1);
    host.next();
    await phone.phase("watch", 0);
    expect([phone.view!.sounds, phone.view!.spread]).toEqual([undefined, undefined]);
    phone.say({ t: "watched", index: 0 });
    await Bun.sleep(300);
    expect(wall.view!.phase).toBe("watch");
    wall.say({ t: "watched", index: 0 });
    await phone.phase("watch", 1);
    // Each in their own place it waits for the phone too; and no more, once they say that they are together.
    host.say({ t: "room", apart: true });
    await phone.until((s) => s.view?.spread === true);
    wall.say({ t: "watched", index: 1 });
    await Bun.sleep(300);
    expect(phone.view!.index).toBe(1);
    host.say({ t: "room", apart: false });
    await phone.until((s) => s.view?.phase === "watch" && s.view.index === 2, 3000);
    await host.phase("watch", 2); // who leads presses once their own page shows it: that page may be at another copy of the site
    host.next();
    await phone.phase("ready", 3);
    for (const s of [host, wall, phone]) s.leave();
  });

  test("in the next game with the same people the video waits for all of them again", async () => {
    const film = await send(ana, files.film);
    await ready(ana, film);
    const { body: made } = await ana.send("POST", "/api/quizzes", quiz({ type: "video", media: { id: film, kind: "video" } }, question()));
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: made.id, friends: true, apart: true })).body;
    const [one, two] = [await Seat.player(code, { host: token }), await Seat.player(code)], both = [one, two];
    for (const game of [1, 2]) {
      one.next();
      await Promise.all(both.map((p) => p.phase("watch", 0)));
      one.say({ t: "watched", index: 0 });
      await Bun.sleep(300);
      expect([game, two.view!.phase]).toEqual([game, "watch"]);
      two.say(game === 1 ? { t: "watched", index: 0 } : { t: "away", on: true }); // nor does it wait for a page that nobody looks at
      await Promise.all(both.map((p) => p.phase("ready", 1)));
      if (game === 2) break;
      one.say({ t: "end" });
      await Promise.all(both.map((p) => p.phase("podium")));
      one.say({ t: "again" });
      await Promise.all(both.map((p) => p.phase("lobby")));
    }
    for (const p of both) p.leave();
  });

  test("whoever made the quiz is told of a file that could not be read, and for everybody else it never stops the game", async () => {
    const broken = new Uint8Array(3000).fill(7);
    broken.set(files.picture.slice(0, 30));
    const id = await send(ana, broken);
    expect(await ready(ana, id)).toMatchObject({ state: "failed", why: "kind" });
    const { body: made } = await ana.send("POST", "/api/quizzes", quiz(question({ id, kind: "picture" })));
    expect(await ana.send("POST", "/api/games", { quizId: made.id, alone: true })).toMatchObject({ status: 422, body: { error: "problems" } });
    await sql(`UPDATE quiz SET public = 1 WHERE id = '${made.id}'`);
    const { status, body } = await dan.send("POST", "/api/games", { quizId: made.id, alone: true });
    await sql(`UPDATE quiz SET public = 0 WHERE id = '${made.id}'`);
    expect(status).toBe(201);
    const me = await Seat.open(body.code, { role: "player", host: body.token });
    await me.phase("open", 0);
    expect(me.view!.slide!.media).toBeUndefined();
    me.leave();
  });

  test("is refused without an account, from another site, too large, or as something else", async () => {
    const nobody = new Person();
    expect((await nobody.send("POST", "/api/media", { size: 10 })).status).toBe(401);
    expect((await ana.send("POST", "/api/media", { size: 10 }, { origin: "https://example.com" })).status).toBe(403);
    expect(await ana.send("POST", "/api/media", { size: MOST_BYTES + 1 })).toMatchObject({ status: 413, body: { error: "big" } });
    const { id } = (await ana.send("POST", "/api/media", { size: 5000 })).body;
    expect(await ana.send("PUT", `/-/media/${id}?at=0`, Buffer.from("<!doctype html><script>alert(1)</script>"))).toMatchObject({ status: 415, body: { error: "kind" } });
    expect((await ana.send("PUT", `/-/media/${id}?at=0`, files.picture)).status).toBe(404); // it is gone at once
    const { id: other } = (await ana.send("POST", "/api/media", { size: 5e6 })).body;
    expect((await ana.send("PUT", `/-/media/${other}?at=0`, new Uint8Array(PIECE + 1))).status).toBe(413);
    expect((await ana.send("PUT", `/api/quizzes/${other}`, new Uint8Array(PIECE))).status).toBe(413); // only a file may be so large
    expect((await ana.send("DELETE", `/api/media/${other}`)).status).toBe(204);
    expect((await sql(`SELECT id FROM media WHERE id IN ('${id}', '${other}')`)).length).toBe(0);
    expect(JSON.stringify((await ana.send("GET", "/api/me/data")).body.files)).toContain('"kind":"picture"');
  });
});
