import { useEffect, useRef, useState } from "preact/hooks";
import { runToo } from "./api";
import type { Live } from "./live";

/** A device that has no key to the game asks for one, once each time: it gets it where the account that opened the game is signed in. True while it waits for the answer. */
export function useOtherDevice(code: string, game: Live): boolean {
  const asked = useRef(false), [asks, setAsks] = useState(true);
  useEffect(() => {
    if (game.view) asked.current = false; // it had a key, and asks again if that one is taken back
  }, [!game.view]);
  useEffect(() => {
    if (game.refused !== "host" || asked.current) return;
    asked.current = true;
    void runToo(code).then((may) => (may ? game.retry() : setAsks(false)));
  }, [game.refused]);
  return asks;
}
