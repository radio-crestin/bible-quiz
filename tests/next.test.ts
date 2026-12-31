import { afterAll, beforeEach, expect, test } from "bun:test";

/** The browser is played here, and taken away again for the other tests. */
const nothing = () => {};
class Kept { getItem(k: string) { return (this as any)[k] ?? null; } setItem(k: string, v: string) { (this as any)[k] = v; } removeItem(k: string) { delete (this as any)[k]; } }
const played = { localStorage: new Kept(), location: { pathname: "/", origin: "http://x", search: "" }, history: { state: null, replaceState: nothing, pushState: nothing }, document: { documentElement: {}, addEventListener: nothing, querySelector: () => ({}), title: "" }, addEventListener: nothing, matchMedia: () => ({ matches: false, addEventListener: nothing }), navigator: { languages: ["en"], language: "en", userAgent: "" } };
const had = Object.keys(played).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
const put = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
for (const [name, value] of Object.entries(played)) put(name, value);
const { FEW, keepPlayed, notPlayed, onTopNow, setOnTop } = await import("../src/client/mine");
const { me } = await import("../src/client/api");
const asIs = globalThis.fetch;
beforeEach(() => put("localStorage", new Kept()));
afterAll(() => {
  globalThis.fetch = asIs;
  for (const [name, was] of had) if (was) Object.defineProperty(globalThis, name, was); else Reflect.deleteProperty(globalThis, name);
});

/** So many public quizzes, in another order each time, the first 24 with their cards: as the server gives them. */
function site(count: number) {
  const all = Array.from({ length: count }, (_, i) => `q${i}`), asked: unknown[] = [];
  const card = (id: string) => ({ id }) as any;
  return { all, asked, from: { order: async (of: unknown) => (asked.push(of), ((ids) => ({ ids, some: ids.slice(0, 24).map(card), told: {} }))(all.toSorted(() => Math.random() - 0.5))), some: async (ids: string[]) => (asked.push(ids), ids.map(card)) } };
}
const ids = async (from: any) => (await notPlayed(from)).map((q) => q.id);

test("five different ones, others each time, and never one that was played", async () => {
  const { all, from } = site(200), seen = new Set<string>();
  for (const id of all.slice(0, 150)) keepPlayed(id);
  for (let i = 0; i < 60; i++) {
    const some = await ids(from);
    expect([some.length, new Set(some).size]).toEqual([FEW, FEW]);
    for (const id of some) expect(all.indexOf(id)).toBeGreaterThanOrEqual(150);
    some.forEach((id) => seen.add(id));
  }
  expect(seen.size).toBeGreaterThan(40);
});

test("with fewer than five left only those come, and with none left none", async () => {
  const { all, from } = site(100);
  for (const id of all.slice(3)) keepPlayed(id);
  expect((await ids(from)).sort()).toEqual(["q0", "q1", "q2"]);
  for (const id of ["q0", "q1", "q2", "q2"]) keepPlayed(id);
  expect(await ids(from)).toEqual([]);
  expect(JSON.parse(localStorage.getItem("bq:quizzes")!)).toHaveLength(100); // each once
});

test("the server is never told what was played", async () => {
  const { from, asked } = site(30);
  keepPlayed("q7");
  await ids(from);
  expect(JSON.stringify(asked)).not.toContain("q7");
});

test("an account is on the leaderboard unless it said no; a no from before accounts were there by themselves stays, with the first account that comes, and with no other", async () => {
  type Who = { id: string; onTop: boolean | null; topName: string | null };
  let who: Who | null = null; // as the server has it now
  const accounts = new Map<string, Who>();
  globalThis.fetch = (async (_: string, { method, body }: { method: string; body?: string }) => {
    if (method === "POST") who!.onTop = JSON.parse(body!).onTop;
    return method === "POST" ? new Response(null, { status: 204 }) : Response.json(who);
  }) as unknown as typeof fetch;
  const comes = async (id: string | null, topName: string | null = null) => {
    who = id === null ? null : accounts.get(id) ?? { id, onTop: null, topName };
    if (who) accounts.set(who.id, who);
    me.set(who && ({ ...who } as any));
    await Bun.sleep(1); // what this browser has to tell the site
    return onTopNow();
  };
  expect(await comes(null)).toBe(true); // the others in a game see a guest's name, as the page says beside it
  expect(await comes("ana")).toBe(true);
  await setOnTop(false);
  expect(await comes("dan")).toBe(true); // nobody by somebody else's answer
  expect(await comes("ana")).toBe(false);
  who!.onTop = true; // on another device
  expect([await onTopNow(), me.value!.onTop]).toEqual([true, true]);
  localStorage.setItem("bq:top", "no"); // said in this browser, before
  expect(await comes(null)).toBe(false);
  expect(await comes("eva", "Eva")).toBe(true); // has been there already: the no was not hers
  expect([await comes("ion"), who!.onTop]).toEqual([false, false]);
  expect(await comes("olga")).toBe(true);
  expect(who!.onTop).toBeNull(); // nothing was said for her
});
