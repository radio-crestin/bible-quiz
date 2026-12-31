import { useLayoutEffect, useState } from "preact/hooks";

/** A value every page shares; `useStore` draws the component again when it changes. */
export function store<T>(first: T) {
  const watchers = new Set<() => void>();
  let value = first;
  return {
    get value() {
      return value;
    },
    set(next: T) {
      if (Object.is(next, value)) return;
      value = next;
      for (const tell of [...watchers]) tell();
    },
    watch(tell: () => void) {
      watchers.add(tell);
      return () => void watchers.delete(tell);
    },
  };
}

export function useStore<T>(from: { readonly value: T; watch(tell: () => void): () => void }): T {
  const [, draw] = useState(0);
  const drawn = from.value;
  // At once, not after the first picture: in a tab behind another one, that comes later than the server's answer, which nobody would hear.
  useLayoutEffect(() => {
    const again = () => draw((n) => n + 1);
    if (!Object.is(from.value, drawn)) again();
    return from.watch(again);
  }, [from]);
  return drawn;
}

/** Whether the screen is now as this media query says. */
export function media(query: string) {
  const list = matchMedia(query);
  const is = store(list.matches);
  list.addEventListener("change", () => is.set(list.matches));
  return is;
}

/** A phone or a tablet. */
export const inHand = () => globalThis.matchMedia?.("(pointer: coarse)").matches === true;
