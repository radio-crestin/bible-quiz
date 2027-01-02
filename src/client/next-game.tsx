import { useEffect, useState } from "preact/hooks";
import type { View } from "../shared/protocol";
import { EVERY } from "../shared/parts";
import { drawName, drawOf, isNamed } from "../shared/random";
import { changeGame, useWho } from "./api";
import { Choices, Listed, Theme, forget, kept } from "./choosing";
import { useAct } from "./online";
import type { Live } from "./live";
import { Login } from "./pages/account";
import { useHold } from "./route";
import { ASKS, Parts, Pick, chosenParts, keepParts, useScreen } from "./start";
import { Suggestions, useMoved } from "./suggested";
import { Back, Dialog } from "./ui";
import { t } from "./words";

/**
 * Where whoever leads a game finds the next one for the same people, and whoever plays alone for themselves: as a game is started, one thing on each screen.
 * Nobody leaves the game for it. `signs`: in place of the page, while they sign in to have a quiz of a theme of theirs; then the window is open again, with what was chosen.
 */
export function useNextGame(view: View | null, say: Live["say"]) {
  const who = useWho(), code = view?.code ?? "", [open, setOpen] = useState(false), [signs, setSigns] = useState(false);
  const isOver = view?.phase === "podium", between = isOver || view?.phase === "lobby"; // before the start too, for whoever picked the wrong one
  useEffect(() => void (who && between && kept(code)?.signs && (setSigns(false), setOpen(true))), [who?.id, between]); // back from signing in, also with Google
  useEffect(() => void (between || (setOpen(false), setSigns(false))), [between]); // another device of theirs started it
  const back = () => (setSigns(false), setOpen(true)); // not now: to what they had chosen
  useHold(signs && who === null, back);
  return {
    open: () => setOpen(true),
    signs: signs && who === null ? <Login stay lead={t.signToKeep} onBack={back} /> : null,
    window: open && view && <NextGame view={view} say={say} onSign={() => (setOpen(false), setSigns(true))} onClose={() => setOpen(false)} />,
  };
}

type At = "asks" | "parts" | "theme" | "list";
function NextGame({ view, say, onSign, onClose }: { view: View; say: Live["say"]; onSign: () => void; onClose: () => void }) {
  const { code } = view, alone = view.way === "alone", map = Boolean(view.battle);
  const [at, setAt] = useState<At>(() => (kept(code)?.signs ? "theme" : "asks")), [parts, setParts] = useState(chosenParts), { act, busy, failed } = useAct();
  const { heading, taps } = useScreen(at, busy), moved = useMoved(view); // what the players suggest comes and goes above the ways
  const play = (quizId: string) => act(async () => (await changeGame(code, quizId), forget(), onClose()));
  const to = (next: At) => () => void (moved() || setAt(next));
  const leave = at === "asks" ? undefined : () => setAt("asks");
  const title = { asks: t.whatAsks, parts: t.whichParts, theme: t.asksTheme, list: t.allQuizzes }[at];
  return (
    <Dialog onClose={onClose} onBack={leave} label={title}>
      <section class="ways next-game">
        {leave && <Back onBack={leave} />}
        <div key={at} class="way-asks" aria-busy={busy}>
          <h2 ref={heading} class="asks-now" tabIndex={-1}>{title}</h2>
          {at === "asks" ? <>
            {!alone && <p class="asks-hint">{t.pickAnotherHint}</p>}
            <Suggestions view={view} say={say} onChosen={onClose} />
            <Choices parts={parts} busy={busy} taps={taps} onTheme={to("theme")} onList={to("list")} onSet={to("parts")}
              onMixed={() => void (moved() || play(drawName({ count: (map && drawOf(view.quizId ?? "")?.count) || ASKS, about: null, parts: parts ?? EVERY })))}>
              {view.me && !alone && view.phase === "podium" && isNamed(view.quizId) && <Pick icon="again" title={t.sameQuiz} hint={t.sameQuizHint} busy={busy} onClick={taps(() => void (moved() || (say({ t: "again" }), onClose())))} />}
            </Choices>
          </> : at === "parts" ? <Parts now={parts} taps={taps} onDone={(some) => (keepParts(some), setParts(some), setAt("asks"))} />
          : at === "theme" ? <Theme code={code} map={map} busy={busy} onPlay={play} onSign={onSign} />
          : <Listed map={map} taps={taps} busy={busy} onPlay={play} />}
          {failed && <p class="error" role="alert">{failed}</p>}
        </div>
      </section>
    </Dialog>
  );
}
