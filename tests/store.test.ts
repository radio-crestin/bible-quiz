import { expect, test } from "bun:test";
import { h, render } from "preact";
import { store, useStore } from "../src/client/store";

/** As much of a page as one line of text needs. */
class Line {
  data = "";
  nodeType = 3;
  parentNode: Line | null = null;
  childNodes: Line[] = [];
  get firstChild(): Line | null {
    return this.childNodes[0] ?? null;
  }
  get nextSibling(): Line | null {
    const all = this.parentNode?.childNodes ?? [];
    return all[all.indexOf(this) + 1] ?? null;
  }
  insertBefore(line: Line) {
    line.parentNode = this;
    this.childNodes.push(line);
    return line;
  }
}

test("a value that changes right after a page was drawn, or much later, is on the page", async () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.assign(globalThis, { document: { createTextNode: (data: string) => Object.assign(new Line(), { data }) } });
  try {
    const who = store("nobody yet");
    const page = Object.assign(new Line(), { nodeType: 1 });
    render(h(() => useStore(who) as never, {}), page as never);
    expect(page.childNodes.map((x) => x.data)).toEqual(["nobody yet"]);
    for (const next of ["Ana", "Dan"]) {
      who.set(next); // the first one comes before the browser has shown anything
      await Bun.sleep(80);
      expect(page.childNodes.map((x) => x.data)).toEqual([next]);
    }
  } finally {
    if (had) Object.defineProperty(globalThis, "document", had);
    else Reflect.deleteProperty(globalThis, "document");
  }
});
