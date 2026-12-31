import { useEffect, useState } from "preact/hooks";
import type { Question } from "../shared/quiz";
import type { View } from "../shared/protocol";
import { sameChoice } from "../shared/score";
import { filled } from "../shared/text";
import { type Live, useLeft } from "./live";
import { goodness } from "../shared/typed";
import { inRows } from "./phone";
import { Told, Write } from "./typed";
import { Icon, Switch, Tile, Words } from "./ui";
import { t } from "./words";

/**
 * The warm-up on this phone, while people wait in the lobby: whether it is open, and how far it is. When whoever leads sends everybody there it opens by itself, and closes when they end it;
 * their own page stays where the game is started. Once the game begins there is no lobby, and so no warm-up.
 */
export function useWarmUp({ view, link, say, warmUps }: Live) {
  const [open, setOpen] = useState(false), [at, setAt] = useState(0);
  const there = view?.phase === "lobby" && Boolean(view.me) && view.warmUp !== undefined, sent = there && view.warmUp === true && !view.me!.leads;
  useEffect(() => setOpen(sent), [sent, there]);
  const on = there && open;
  useEffect(() => void (on && link === "live" && say({ t: "warmUp" })), [on, link, view?.since]); // again after a lost line, and when another quiz was picked
  return { on, questions: on && warmUps?.length ? warmUps : null, at, setAt, open: there ? () => setOpen(true) : undefined, close: () => setOpen(false) };
}

/** One question after another, each at the player's own pace. Their page tells right from wrong by itself: nobody else hears of it. */
export function WarmUp({ view, warm: { questions, at, setAt, close } }: { view: View; warm: ReturnType<typeof useWarmUp> }) {
  const left = Math.ceil(useLeft(view.movesAt ?? 0, 200) / 1000);
  const question = questions?.[at % questions.length];
  return (
    <main class="play-mid warming">
      <p class="pill warm-up">{t.warmUpFree}</p>
      {view.way === "online" && view.movesAt! > 0 && <p class="soon" role="timer">{t.startsIn} {left}</p>}
      {question && <One key={at} question={question} last={(at + 1) % questions!.length === 0} onNext={() => (setAt(at + 1), scrollTo(0, 0))} />}
      <p class="fine">{t.warmUpSoon}</p>
      <button type="button" class="btn small quiet" onClick={close}><Icon name="close" />{t.warmUpBack}</button>
    </main>
  );
}

function One({ question, last, onNext }: { question: Question; last: boolean; onNext: () => void }) {
  const [chosen, setChosen] = useState<number[]>([]), [told, setTold] = useState(false);
  const right = question.options.flatMap((o, n) => (o.correct ? [n] : [])), many = right.length > 1;
  const pick = (n: number) => (many ? setChosen(chosen.includes(n) ? chosen.filter((c) => c !== n) : [...chosen, n]) : (setChosen([n]), setTold(true)));
  const [wrote, setWrote] = useState<string | null>(null), typed = question.typed, how = wrote === null ? 0 : goodness(question, wrote);
  const good = typed ? how === 1 : sameChoice(chosen, right), close = !good && how > 0;
  return (
    <>
      <div class="card paper pop"><h1><Words of={question.text} /></h1></div>
      {typed ? <div class="tiles writes">{told ? <Told typed={typed} right={question.options.map((o) => o.text)} said={wrote ?? undefined} result={{ right: good, close }} /> : <Write typed={typed} free onSend={(said) => (setWrote(said), setTold(true))} />}</div> : <div class={`tiles ${inRows(question.options.map((o) => o.text)) ? "stacked" : ""}`}>
        {question.options.map((o, n) => <Tile key={n} n={n} text={o.text} onPick={() => pick(n)} idle={told} pressed={chosen.includes(n)} own={told && !o.correct && chosen.includes(n)} state={!told ? (chosen.includes(n) ? "mine" : undefined) : o.correct ? "right" : "dim"} />)}
      </div>}
      <div class="warm-told" role="status">
        {told && <><h2>{good ? t.right : close ? t.isClose : t.wrong}</h2>{filled(question.reference) && <p><Words of={question.reference} /></p>}{question.explanation && <p><Words of={question.explanation} /></p>}{last && <p class="fine">{t.warmUpAll}</p>}</>}
      </div>
      {told ? <button type="button" class="btn big" onClick={onNext}>{last ? t.warmUpAgain : t.warmUpNext}<Icon name={last ? "again" : "next"} /></button>
        : many && !typed && <button type="button" class="btn big" disabled={!chosen.length} onClick={() => setTold(true)}>{t.warmUpSend}</button>}
    </>
  );
}

/** For whoever leads the game, in the lobby: everybody to the warm-up, and back. Nothing where there is none. */
export const WarmAll = ({ view, say }: { view: View; say: Live["say"] }) =>
  view.phase === "lobby" && view.warmUp !== undefined && view.way !== "online" ? <div class="card warm-all"><Switch on={view.warmUp} title={t.warmAll} hint={view.warmUp ? t.warmAllIsOn : t.warmAllIsOff} onChange={(on) => say({ t: "warmAll", on })} /></div> : null;
