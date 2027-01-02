import { render } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { call, wordsOf } from "./api";
import { passOf } from "./live";
import { go, hold } from "./route";
import { Icon } from "./ui";
import { t } from "./words";

const DIGITS = 6;

/** "I have a code", in the bar at the top: it opens a window with the code's box and nothing else. */
export const CodeKey = () => <button type="button" class="btn small code-key" aria-haspopup="dialog" onClick={open}>{t.haveCode}</button>;

/** Drawn and given the cursor within the press itself: only then does an iPhone show its keys for a box that was not there before. */
function open() {
  const place = document.body.appendChild(document.createElement("div"));
  render(<CodeWindow onClose={() => (render(null, place), place.remove())} />, place);
}

function CodeWindow({ onClose }: { onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState(""), [failed, setFailed] = useState(""), [busy, setBusy] = useState(false);
  useLayoutEffect(() => (box.current!.showModal(), input.current?.focus()), []); // in the app the box is there a moment later, and takes the cursor by itself
  useEffect(() => hold(() => (box.current?.open ? box.current.close() : false)), []);
  const join = async (digits: string) => {
    if (busy) return;
    if (digits.length !== DIGITS) return setFailed(t.noGame);
    setBusy(true);
    try {
      await call("GET", `/api/games/${digits}`);
      box.current?.close();
      const host = passOf(digits, "host");
      return go(host && !host.plays ? `/host/${digits}` : `/${digits}`); // whoever runs the game from here goes back to its controls
    } catch (e) {
      setFailed((e as { fault?: string }).fault === "missing" ? t.noGame : wordsOf(e));
      input.current?.select();
    }
    setBusy(false);
  };
  return (
    <dialog ref={box} class="code-window" aria-label={t.typeCode} onClose={onClose} onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
      <div class="dialog-in">
        <button type="button" class="round dialog-close" aria-label={t.close} onClick={() => box.current?.close()}><Icon name="close" /></button>
        <form class="join with-code" noValidate onSubmit={(e) => (e.preventDefault(), void join(code))}>
          <h2><label for="code">{t.typeCode}</label></h2>
          <p id="code-hint">{t.typeCodeHint}</p>
          <input
            ref={input} id="code" class="code-input" value={code} inputMode="numeric" autoComplete="off" autoFocus placeholder="000 000" aria-invalid={Boolean(failed)} aria-describedby="code-hint code-error"
            onInput={(e) => {
              const digits = e.currentTarget.value.replace(/\D/g, "").slice(0, DIGITS);
              e.currentTarget.value = digits;
              setCode(digits);
              setFailed("");
              if (digits.length === DIGITS) void join(digits);
            }}
          />
          <p id="code-error" class="error" role="alert">{failed}</p>
          <button type="submit" class="btn big" disabled={busy || code.length < DIGITS}>{t.enterGame}</button>
        </form>
      </div>
    </dialog>
  );
}
