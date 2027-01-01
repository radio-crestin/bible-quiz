import { useState } from "preact/hooks";
import { call, wordsOf } from "./api";
import { go } from "./route";
import { Dialog, Icon } from "./ui";
import { t } from "./words";

/** First in the menu, for whoever has the code of a game. `short`: what it says where the bar has no room for more. */
export const HaveCode = ({ onOpen }: { onOpen: () => void }) => (
  <button type="button" class="have-code" aria-haspopup="dialog" aria-label={t.haveCode} onClick={onOpen}>
    <span><Icon name="ticket" /></span><b class="long">{t.haveCode}</b><b class="short">{t.haveCodeShort}</b>
  </button>
);

/** The window where a game's code is typed. The last digit leads in by itself. */
export function JoinWindow({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState("");
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const join = async (digits: string) => {
    if (busy) return;
    if (digits.length !== 6) return setFailed(t.noGame);
    setBusy(true);
    try {
      await call("GET", `/api/games/${digits}`);
      go(`/${digits}`);
    } catch (e) {
      setFailed((e as { fault?: string }).fault === "missing" ? t.noGame : wordsOf(e));
      setBusy(false);
    }
  };
  return (
    <Dialog label={t.gameCode} onClose={onClose}>
      <form class="join" noValidate onSubmit={(e) => (e.preventDefault(), void join(code))}>
        <h2><label for="code">{t.gameCode}</label></h2>
        <input
          id="code" class="code-input" autofocus value={code} inputMode="numeric" autoComplete="off" placeholder="000 000" aria-invalid={Boolean(failed)} aria-describedby="code-hint code-error"
          onInput={(e) => {
            const digits = e.currentTarget.value.replace(/\D/g, "").slice(0, 6);
            e.currentTarget.value = digits;
            setCode(digits);
            setFailed("");
            if (digits.length === 6) void join(digits);
          }}
        />
        <button type="submit" class="btn big" disabled={busy}>{t.enterGame}</button>
        {!failed && <p id="code-hint" class="fine">{t.joinHint}</p>}
        <p id="code-error" class="error" role="alert">{failed}</p>
      </form>
    </Dialog>
  );
}
