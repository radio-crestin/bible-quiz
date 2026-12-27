import { useEffect, useState } from "preact/hooks";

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
  useEffect(() => from.watch(() => draw((n) => n + 1)), [from]);
  return from.value;
}
