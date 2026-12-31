/** Several copies of the site at one address, as online: each new connection goes to the next copy that is there. For `COPIES=3 bun run dev`, and for the tests. */
type End = { data: { other: End | null; waits: Uint8Array[]; over: boolean }; write(data: Uint8Array): number; end(): unknown; pause(): void; resume(): void };

export function inTurns(port: number, copies: () => number[]) {
  let turn = 0;
  const pass = (to: End, data: Uint8Array, from: End) => {
    const sent = to.data.waits.length ? 0 : to.write(data);
    if (sent < data.length) to.data.waits.push(data.slice(Math.max(0, sent))), from.pause(); // the other side reads more slowly
  };
  const drain = (end: End) => {
    for (let next; (next = end.data.waits[0]); end.data.waits.shift()) {
      const sent = end.write(next);
      if (sent < next.length) return void (end.data.waits[0] = next.slice(Math.max(0, sent)));
    }
    end.data.other?.resume();
    if (end.data.over) end.end();
  };
  const over = (end: End) => {
    const { other } = end.data;
    if (!other) return;
    end.data.other = other.data.other = null;
    if (other.data.waits.length) other.data.over = true; // its last words go first
    else other.end();
  };
  return Bun.listen<End["data"]>({
    hostname: "127.0.0.1", port,
    socket: {
      open(browser) {
        const own = (browser.data = { other: null, waits: [], over: false } as End["data"]), all = copies(), first = turn++;
        const early: Uint8Array[] = [];
        own.other = { data: { other: null, waits: early, over: false }, write: () => 0, end() {}, pause() {}, resume() {} }; // until it is connected
        const connect = async (tries: number): Promise<void> => {
          if (tries >= all.length) return void browser.end();
          await Bun.connect<End["data"]>({
            hostname: "127.0.0.1", port: all[(first + tries) % all.length]!, data: { other: browser as unknown as End, waits: early, over: false },
            socket: { open(copy) { own.other = copy as unknown as End; drain(copy as unknown as End); }, data: (copy, data) => pass(browser as unknown as End, data, copy as unknown as End), drain: (copy) => drain(copy as unknown as End), close: (copy) => over(copy as unknown as End), error() {} },
          }).catch(() => connect(tries + 1)); // that copy is not there: the next one
        };
        void connect(0);
      },
      data: (browser, data) => void (browser.data.other && pass(browser.data.other, data, browser as unknown as End)),
      drain: (browser) => drain(browser as unknown as End),
      close: (browser) => over(browser as unknown as End),
      error() {},
    },
  });
}

/** Ports that nobody has now. */
export const freePorts = (count: number) => {
  const all = Array.from({ length: count }, () => Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } }));
  return all.map((one) => (one.stop(true), one.port));
};
