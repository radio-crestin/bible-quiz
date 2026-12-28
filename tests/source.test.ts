import { expect, test } from "bun:test";
import { KNOWN, UNSURE, sourceOf } from "../src/worker/source";

const REPO = "https://github.com/radio-crestin/bible-quiz";

/** GitHub and the cache in front of it, with a clock that the test moves, in seconds. */
function world() {
  const kept = new Map<string, { said: string; until: number }>();
  const here = { now: 0, status: 404, asked: [] as { url: string; init: RequestInit }[] };
  const cache = {
    match: async (key: any) => { const it = kept.get(key); return it && it.until > here.now ? new Response(it.said) : undefined; },
    put: async (key: any, answer: Response) => void kept.set(key, { said: await answer.text(), until: here.now + Number(/max-age=(\d+)/.exec(answer.headers.get("cache-control")!)![1]) }),
  };
  const ask = async (url: string, init: RequestInit) => {
    here.asked.push({ url, init });
    if (!here.status) throw new TypeError("no network");
    return new Response(null, { status: here.status });
  };
  return Object.assign(here, { source: () => sourceOf(REPO, cache as any, ask) });
}

test("the code's address is given only while everyone can open it, and by itself once they can", async () => {
  const w = world();
  expect(await w.source()).toBeNull();
  w.status = 200; // made public
  w.now += KNOWN;
  expect(await w.source()).toBe(REPO);
  w.status = 404; // and private again
  w.now += KNOWN;
  expect(await w.source()).toBeNull();
});

test("anything but a plain yes from GitHub is a no, asked again soon", async () => {
  for (const status of [0, 301, 302, 401, 403, 429, 500, 503]) {
    const w = world();
    w.status = status;
    expect({ status, source: await w.source() }).toEqual({ status, source: null });
    w.status = 200;
    w.now += UNSURE;
    expect({ status, source: await w.source() }).toEqual({ status, source: REPO });
  }
});

test("GitHub is asked once for many visits, and told nothing about them", async () => {
  for (const status of [200, 404]) {
    const w = world();
    w.status = status;
    for (let i = 0; i < 20; i++) expect(await w.source()).toBe(status === 200 ? REPO : null);
    expect(w.asked.map((a) => a.url)).toEqual([REPO]);
    expect(w.asked[0]!.init).toMatchObject({ method: "HEAD", redirect: "manual", headers: { "user-agent": "link-check" } });
  }
});

test("a site with no public code names none, and asks nobody", async () => {
  const asked: string[] = [];
  expect(await sourceOf("", { match: async () => undefined, put: async () => {} }, async (url) => (asked.push(url), new Response()))).toBeNull();
  expect(asked).toEqual([]);
});

test("what GitHub says shows on the site within ten minutes", () => {
  for (const seconds of [KNOWN, UNSURE]) expect(seconds).toBeWithin(1, 601);
});
