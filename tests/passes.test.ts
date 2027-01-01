import { afterAll, beforeEach, expect, test } from "bun:test";
import { h, render } from "preact";

/** What a browser keeps of its games. The browser itself is played here, and taken away again for the other tests. */
const names = ["localStorage", "location", "history", "document", "addEventListener", "matchMedia", "navigator"] as const;
const had = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
class Kept { getItem(k: string) { return (this as any)[k] ?? null; } setItem(k: string, v: string) { (this as any)[k] = v; } removeItem(k: string) { delete (this as any)[k]; } }
const nothing = () => {};
beforeEach(() => void Object.defineProperty(globalThis, "localStorage", { value: new Kept(), configurable: true, writable: true }));
for (const [name, value] of Object.entries({ location: { pathname: "/", origin: "http://x", search: "" }, history: { state: null, replaceState: nothing, pushState: nothing }, document: { documentElement: {}, addEventListener: nothing, querySelector: () => ({}), title: "" }, addEventListener: nothing, matchMedia: () => ({ matches: false, addEventListener: nothing }), localStorage: new Kept(), navigator: { languages: ["en"], language: "en" } })) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
const { dropGame, keepPass, passes, serverNow, useLeft } = await import("../src/client/live");
const { signedOut } = await import("../src/client/api");
afterAll(() => {
  for (const [name, was] of had) if (was) Object.defineProperty(globalThis, name, was); else Reflect.deleteProperty(globalThis, name);
});

test("after signing out, the next person at this computer gets none of the account's games; a game joined by its code stays", () => {
  const [hall, friends, alone, joined, guest] = ["111111", "222222", "333333", "444444", "555555"] as const;
  keepPass(hall, "host", { token: "h", by: "ana" });
  for (const code of [friends, alone]) {
    keepPass(code, "host", { token: "h", plays: true, alone: code === alone, by: "ana" });
    keepPass(code, "player", { id: "p", token: "t" });
  }
  keepPass(joined, "player", { id: "p", token: "t" });
  keepPass(guest, "host", { token: "h", plays: true, alone: true }); // opened with no account
  keepPass(guest, "player", { id: "p", token: "t" });
  expect(passes().map((p) => [p.code, p.as]).sort()).toEqual([[hall, "host"], [friends, "host"], [alone, "host"], [joined, "player"], [guest, "host"]]);
  localStorage.setItem("bq:name", "Ana Popescu"); // the name last played with
  signedOut();
  expect(passes().map((p) => [p.code, p.as]).sort()).toEqual([[joined, "player"], [guest, "host"]]);
  expect(Object.keys(localStorage).sort()).toEqual([`bq:host:${guest}`, `bq:player:${joined}`, `bq:player:${guest}`].sort());
});

test("a game taken off the home page does not come back, also for whoever opened it and plays too; the others stay", () => {
  keepPass("111111", "host", { token: "h", plays: true });
  keepPass("111111", "player", { id: "p", token: "t" });
  keepPass("222222", "player", { id: "p", token: "t" });
  dropGame("111111");
  expect(passes().map((p) => [p.code, p.as])).toEqual([["222222", "player"]]);
  expect(Object.keys(localStorage)).toEqual(["bq:player:222222"]);
});

test("the time left is drawn once for each of its seconds and at its end, not many times in between", async () => {
  const seen: number[] = [], until = serverNow() + 2400;
  const page = { nodeType: 1, childNodes: [], firstChild: null, insertBefore: nothing };
  const Left = () => (seen.push(useLeft(until)), null);
  render(h(Left, {}), page as never);
  await Bun.sleep(2700);
  expect(seen.map((left) => Math.ceil(left / 1000))).toEqual([3, 2, 1, 0]);
  render(null, page as never);
});
