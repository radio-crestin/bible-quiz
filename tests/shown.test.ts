import { afterAll, expect, test } from "bun:test";

/** Which domain the admin pages show: src/client/domain.ts, with only as much of a browser as it asks for. */
const nothing = () => {};
const kept = new Map([["bq:domain", "b.example"]]);
const had = ["location", "history", "document", "sessionStorage", "localStorage", "matchMedia", "addEventListener", "navigator"].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
for (const [name, value] of Object.entries({
  location: { pathname: "/admin", origin: "https://a.example", protocol: "https:", search: "" }, history: { state: null, replaceState: nothing, pushState: nothing }, document: { documentElement: {}, cookie: "", querySelector: () => ({}), addEventListener: nothing },
  sessionStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) }, localStorage: { getItem: () => null, setItem: nothing, removeItem: nothing },
  matchMedia: () => ({ matches: false, addEventListener: nothing }), addEventListener: nothing, navigator: { languages: ["en"], language: "en" },
})) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
afterAll(() => { for (const [name, was] of had) if (was) Object.defineProperty(globalThis, name, was); else Reflect.deleteProperty(globalThis, name); });

test("a domain chosen in this tab is only for the one who has them all, not for who signs in here after them", async () => {
  const [{ me }, { ofDomain, shown }] = await Promise.all([import("../src/client/api"), import("../src/client/domain")]);
  const owner = { id: "x", name: "", email: "", onTop: null, topName: null, password: true, owner: true, reports: 0 };
  me.set({ ...owner, all: true });
  expect([shown(), ofDomain("/api/admin/now"), ofDomain("/admin/quizzes?show=waiting")]).toEqual(["b.example", "/api/admin/now?site=b.example", "/admin/quizzes?show=waiting&site=b.example"]);
  for (const who of [owner, null]) {
    me.set(who);
    expect([shown(), ofDomain("/api/admin/now")]).toEqual([null, "/api/admin/now"]);
  }
});
