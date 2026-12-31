import { expect, spyOn, test } from "bun:test";
import { tell } from "../src/client/steps";
import { PAPERS, wordsOf } from "../src/shared/papers";
import { PAGES, pageOf, stepOf } from "../src/shared/steps";
import site from "../src/worker/index";
import { PostHog } from "../src/worker/posthog";
import { settings } from "../src/settings";

/** What PostHog is told of the site's use, with no site running: only what is on the list, only from the live address, and without anyone waiting for it. */

const HOME = "https://quiz.test", visit = Bun.randomUUIDv7();
type Told = { event: string; distinct_id: string; timestamp: string; properties: Record<string, unknown> };
function posthog(answer: () => Promise<Response> = async () => new Response("{}"), to = {}) {
  const sent: { url: string; body: { api_key: string; batch: Told[] } }[] = [];
  const steps = new PostHog({ url: "https://posthog.test", token: "phc_test", site: HOME, ...to }, (url, init) => (sent.push({ url, body: JSON.parse(String(init.body)) }), answer()));
  return { steps, sent, events: () => sent.flatMap((s) => s.body.batch) };
}
const ask = async (steps: PostHog, body: unknown, { at = HOME, headers = {}, open = true }: { at?: string; headers?: Record<string, string>; open?: boolean } = {}) =>
  (await site.fetch(new Request(`${at}/-/steps`, { method: "POST", headers: { origin: at, "cf-connecting-ip": "203.0.113.9", "user-agent": "Mozilla/5.0 Firefox/140.0", cookie: "session=secret", ...headers }, body: JSON.stringify(body) }), { STEPS: steps, TOLD: { limit: async () => ({ success: open }) } } as unknown as Env)).status;

test("an address becomes the kind of page it is: no code, quiz, or key in it", () => {
  for (const [path, page] of [["/", "/"], ["/123456", "/game"], ["/host/123456", "/host"], ["/screen/123456", "/screen"], ["/top/easy-start", "/top"], ["/panel", "/panel"], ["/panel/0a1b-2c", "/panel/quiz"], ["/privacy", "/privacy"], ["/ana@example.com", "/other"], ["/constructor", "/other"], ["/1234567", "/other"], ["/login/ana", "/other"], ["/make", "/make"], ["/make/0a1b-2c", "/make"]] as const)
    expect([path, pageOf(path)]).toEqual([path, page]);
  for (const page of PAGES) expect(page).not.toMatch(/\d/);
});

test("a page tells its steps one after another, as each may reach another copy of the site: none passes the one before it, and one that fails holds up none", async () => {
  const answers: ((r: Response | Error) => void)[] = [], sent: string[] = [];
  const ask = spyOn(globalThis, "fetch").mockImplementation((async (_: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)).step);
    const answer = await new Promise<Response | Error>((ok) => answers.push(ok));
    if (answer instanceof Error) throw answer;
    return answer;
  }) as unknown as typeof fetch);
  try {
    tell({ step: "game joined", way: "alone" });
    tell({ step: "game started", way: "alone" });
    tell({ step: "game finished", way: "alone" });
    await Bun.sleep(5);
    expect(sent).toEqual(["game joined"]);
    answers[0]!(new Error("no network"));
    await Bun.sleep(5);
    expect(sent).toEqual(["game joined", "game started"]);
    answers[1]!(new Response(null, { status: 204 }));
    await Bun.sleep(5);
    expect(sent).toEqual(["game joined", "game started", "game finished"]);
    answers[2]!(new Response(null, { status: 204 }));
  } finally {
    ask.mockRestore();
  }
});

test("somebody's game starts and finishes once, also after a reload, for who comes late and for who plays again", () => {
  const view = (phase: string, role = "player", me = true) => ({ phase, role, me: me ? {} : undefined }) as Parameters<typeof stepOf>[1];
  const steps = (joinedAt: number | null, ...views: ReturnType<typeof view>[]) => views.map((v, i) => stepOf(views[i - 1] ?? null, v, i === joinedAt)).filter(Boolean);
  const whole = ["ready", "open", "reveal", "board", "ready", "open", "reveal", "podium"].map((p) => view(p));
  const both = ["game started", "game finished"] as ReturnType<typeof steps>;
  expect(steps(1, view("lobby", "player", false), view("lobby"), ...whole)).toEqual(both);
  expect(steps(1, view("lobby"), view("lobby"), ...whole, view("lobby"), ...whole)).toEqual([...both, ...both]); // again
  expect(steps(0, ...whole)).toEqual(both); // alone: the first question comes at once
  expect(steps(null, ...whole)).toEqual(["game finished"]); // loaded again in the middle
  expect(steps(1, view("open", "player", false), ...whole)).toEqual(both); // came late
  expect(steps(null, view("podium"))).toEqual([]);
  expect(steps(null, ...[view("lobby"), ...whole].map((v) => ({ ...v, role: "host" as const, me: undefined })))).toEqual(both);
  expect(steps(null, ...[view("lobby"), ...whole].map((v) => ({ ...v, role: "screen" as const, me: undefined })))).toEqual([]);
  expect(steps(null, ...["lobby", "open", "podium"].map((p) => view(p, "player", false)))).toEqual([]); // only looked in
});

test("PostHog gets the step, the time, the visit, and nothing about the visitor", async () => {
  const { steps, sent, events } = posthog();
  expect(await ask(steps, { step: "page visited", page: "/game", visit })).toBe(204);
  expect(await ask(steps, { step: "game joined", way: "alone", visit })).toBe(204);
  expect(await ask(steps, { step: "quiz saved", visit })).toBe(204);
  expect(sent).toEqual([]); // nobody waited for it
  await steps.flush();
  expect(sent.map(({ url, body }) => [url, body.api_key])).toEqual([["https://posthog.test/batch/", "phc_test"]]);
  const always = { $session_id: visit, $process_person_profile: false, $geoip_disable: true };
  expect(events()).toEqual([
    { event: "$pageview", distinct_id: visit, timestamp: expect.any(String), properties: { ...always, $current_url: `${HOME}/game`, $host: "quiz.test", $pathname: "/game" } },
    { event: "game joined", distinct_id: visit, timestamp: expect.any(String), properties: { ...always, way: "alone" } },
    { event: "quiz saved", distinct_id: visit, timestamp: expect.any(String), properties: always },
  ]);
  expect(JSON.stringify(sent)).not.toMatch(/203\.0|Firefox|secret/);
});

test("what is not on the list is refused, whole", async () => {
  const { steps, events } = posthog();
  for (const body of [
    { step: "page visited", page: "/123456", visit }, { step: "page visited", visit }, { step: "game joined", way: "alone", visit, name: "Ana" }, { step: "game joined", visit },
    { step: "quiz made", visit, title: "David" }, { step: "ana@example.com", visit }, { step: "quiz made", visit: "Ana" }, { step: "quiz made" }, "text", null,
  ]) expect([body, await ask(steps, body)]).toEqual([body, 422]);
  await steps.flush();
  expect(events()).toEqual([]);
});

test("a copy of the site, another site, a program, whoever asks not to be followed and who tells too much are not counted, nor told so", async () => {
  const { steps, events } = posthog();
  const step = { step: "quiz made", visit };
  const others: Parameters<typeof ask>[2][] = [
    { at: "http://127.0.0.1:8787" }, { at: "https://concurs-test.test" }, { headers: { origin: "https://elsewhere.test" } }, { headers: { "sec-gpc": "1" } }, { headers: { dnt: "1" } },
    { headers: { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" } }, { headers: { "user-agent": "Mozilla/5.0 HeadlessChrome/140.0" } }, { open: false },
  ];
  for (const but of others) expect([but, await ask(steps, step, but)]).toEqual([but, 204]);
  for (const to of [{ url: "" }, { token: "" }]) {
    const off = posthog(undefined, to);
    expect(await ask(off.steps, step)).toBe(204);
    await off.steps.flush();
    expect(off.events()).toEqual([]);
  }
  await steps.flush();
  expect(events()).toEqual([]);
  await ask(steps, step);
  await steps.flush();
  expect(events().length).toBe(1); // and everyone else is
});

test("PostHog down, refusing or silent: the page is answered at once, one line says so, and it goes on when PostHog is back", async () => {
  const said = spyOn(console, "error").mockImplementation(() => {});
  try {
    let answer = (): Promise<Response> => Promise.reject(new Error("no way there"));
    const { steps, sent } = posthog(() => answer());
    const once = async () => (expect(await ask(steps, { step: "quiz made", visit })).toBe(204), steps.flush());
    await once();
    answer = async () => new Response("no", { status: 503 });
    await once();
    expect(said).toHaveBeenCalledTimes(1);
    let end = (_: Response) => {};
    answer = () => new Promise((ok) => (end = ok));
    const silent = once();
    while (sent.length < 3) await Bun.sleep(1);
    expect(await ask(steps, { step: "quiz made", visit })).toBe(204); // while PostHog says nothing
    end(new Response("{}"));
    await silent;
    answer = async () => new Response("{}");
    await steps.flush();
    expect(sent.map((s) => s.body.batch.length)).toEqual([1, 1, 1, 1]); // what was not taken is not sent again
  } finally {
    said.mockRestore();
  }
});

test("the live site's own settings: PostHog in the European Union, and only its own address", () => {
  const live = new PostHog({ url: settings.POSTHOG_URL, token: settings.POSTHOG_TOKEN, site: settings.MOVED_TO }, async () => new Response("{}"));
  expect(new URL(settings.POSTHOG_URL).host).toBe("eu.i.posthog.com");
  expect([settings.MOVED_TO, "http://127.0.0.1:8787", "http://concurs.versete-biblice.ro", "https://concurs-test.versete-biblice.ro"].map((at) => live.takes(at))).toEqual([true, false, false, false]);
});

test("the privacy page says in both languages what is sent, to whom, why, and how not to be counted", () => {
  const facts = { name: "Concurs Biblic", site: HOME, controller: "Somebody", contact: "a@quiz.test" };
  for (const [lang, ...said] of [["en", "PostHog counts them for us, on servers in Germany", "To know what works", "random number", "Do Not Track", "to make it better, also a legitimate interest"], ["ro", "PostHog, pe servere din Germania", "Ca să știm ce merge", "număr la întâmplare", "Do Not Track", "să-l facem mai bun, tot un interes legitim"]] as const)
    for (const words of said) expect(wordsOf(PAPERS["/privacy"], lang, facts)).toContain(words);
});
