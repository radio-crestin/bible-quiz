import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { View } from "../shared/protocol";
import { drawName, drawOf } from "../shared/random";
import { type Text, pick } from "../shared/text";
import { Asked } from "./add-question";
import { type Picked, type QuizCard, type Step, changeGame, choose, loadMe, me, quizzes, useWho } from "./api";
import { Window } from "./art";
import { Ideas, WishBox, WishFailed, WishGoes, useAI } from "./create";
import { Find } from "./find";
import { useAct } from "./online";
import type { Live } from "./live";
import { NextOnes } from "./next";
import { Login } from "./pages/account";
import { useHold } from "./route";
import { ASKS, Parts, Pick, chosenParts, keepParts, useScreen } from "./start";
import { Suggestions, useMoved } from "./suggested";
import { Back, Dialog, Loading } from "./ui";
import { counted, lang, num, t } from "./words";
import { fill } from "./words-look";

/** What was chosen for a theme, until it is played: whoever has to sign in first, also with Google, finds it again. */
interface Themed { code: string; wish: string; title: Text; list: Picked[]; out: string[]; wanted: number; none?: boolean }
const KEPT = "bq:next";
const none = (code: string): Themed => ({ code, wish: "", title: { ro: "", en: "" }, list: [], out: [], wanted: 0 });
const kept = (code: string): Themed | null => {
  const last = JSON.parse(sessionStorage.getItem(KEPT) ?? "null") as Themed | null;
  return last?.code === code ? last : null;
};

/**
 * Where whoever leads a game finds the next one for the same people, and whoever plays alone for themselves: as a game is started, one thing on each screen.
 * Nobody leaves the game for it. `signs`: in place of the page, while they sign in to have a quiz of a theme of theirs; then the window is open again, with what was chosen.
 */
export function useNextGame(view: View | null, say: Live["say"]) {
  const who = useWho(), code = view?.code ?? "", [open, setOpen] = useState(false), [signs, setSigns] = useState(false);
  const isOver = view?.phase === "podium", between = isOver || view?.phase === "lobby"; // before the start too, for whoever picked the wrong one
  useEffect(() => void (who && isOver && kept(code)?.list.length && (setSigns(false), setOpen(true))), [who?.id, isOver]);
  useEffect(() => void (between || (setOpen(false), setSigns(false))), [between]); // another device of theirs started it
  useHold(signs && who === null, () => setSigns(false));
  return {
    open: () => setOpen(true),
    signs: signs && who === null ? <Login stay lead={t.signToKeep} onBack={() => setSigns(false)} /> : null,
    window: open && view && <NextGame view={view} say={say} onSign={() => (setOpen(false), setSigns(true))} onClose={() => setOpen(false)} />,
  };
}

type At = "asks" | "parts" | "theme" | "list";
function NextGame({ view, say, onSign, onClose }: { view: View; say: Live["say"]; onSign: () => void; onClose: () => void }) {
  const { code } = view, alone = view.way === "alone", ai = useAI();
  const [at, setAt] = useState<At>(() => (kept(code)?.list.length ? "theme" : "asks")), { act, busy, failed } = useAct();
  const { heading, taps } = useScreen(at, busy), moved = useMoved(view); // what the players suggest comes and goes above the ways
  const play = (quizId: string) => act(async () => (await changeGame(code, quizId), sessionStorage.removeItem(KEPT), onClose()));
  const leave = at === "asks" ? undefined : () => setAt("asks");
  const title = { asks: alone ? t.nextAlone : t.suggestTitle, parts: t.whichParts, theme: t.asksTheme, list: t.asksList }[at];
  return (
    <Dialog onClose={onClose} onBack={leave} label={title}>
      <section class="ways next-game">
        {leave && <Back onBack={leave} />}
        <div key={at} class="way-asks" aria-busy={busy}>
          <h2 ref={heading} class="asks-now" tabIndex={-1}>{title}</h2>
          {at === "asks" ? <>
            {!alone && <p class="asks-hint">{t.pickAnotherHint}</p>}
            <Suggestions view={view} chooses say={say} />
            <Pick icon="dice" title={t.nextParts} hint={t.nextPartsHint} onClick={taps(() => moved() || setAt("parts"))} />
            {ai !== false && <Pick icon="pencil" title={t.asksTheme} hint={t.asksThemeHint} onClick={taps(() => moved() || setAt("theme"))} />}
            <Pick icon="list" title={t.asksList} hint={t.asksListHint} onClick={taps(() => moved() || setAt("list"))} />
          </> : at === "parts" ? <Parts now={chosenParts()} taps={taps} onDone={(parts) => (keepParts(parts), void play(drawName({ count: (view.battle && drawOf(view.quizId ?? "")?.count) || ASKS, about: null, parts })))} />
          : at === "theme" ? <Theme code={code} busy={busy} onPlay={play} onSign={onSign} />
          : <Listed taps={taps} busy={busy} onPlay={play} />}
          {failed && <p class="error" role="alert">{failed}</p>}
        </div>
      </section>
    </Dialog>
  );
}

/** They say what it should be about, see the questions that were found, and play them, as a quiz of their own. */
function Theme({ code, busy, onPlay, onSign }: { code: string; busy: boolean; onPlay: (quizId: string) => unknown; onSign: () => void }) {
  const [all, setAll] = useState<Themed>(() => kept(code) ?? none(code)), [steps, setSteps] = useState<Step[]>([]);
  const wishes = useAct(), saves = useAct(), { wish, title, list, wanted } = all;
  useEffect(() => sessionStorage.setItem(KEPT, JSON.stringify(all)), [all]);
  const send = (wish: string) => wishes.act(async () => {
    setSteps([]);
    setAll((now) => ({ ...now, wish, none: false }));
    const found = await choose(wish.trim(), all.out.slice(-300), (step) => setSteps((now) => [...now, step]));
    // The same words sent again bring others.
    setAll((now) => (found.questions.length ? { ...now, title: found.title, wanted: found.wanted, list: found.questions, out: [...now.out, ...found.questions.map((q) => q.id)] } : { ...now, none: true }));
  });
  const play = () => (me.value ? saves.act(async () => {
    const { id } = await quizzes.make(title, list.map((q) => q.id));
    await quizzes.share(id, false); // here nobody asks whether it is for everyone: it stays theirs, until they share it
    await onPlay(id);
  }) : onSign());
  return (
    <>
      <WishBox wish={wish} onWish={(wish) => setAll((now) => ({ ...now, wish }))} onSend={(wish) => void send(wish)} busy={wishes.busy} works={wishes.busy ? steps : null} />
      {!wishes.busy && all.none && <p class="notice-box" role="status">{list.length ? t.wishKept : t.wishNone}</p>}
      <WishFailed fault={wishes.fault} words={wishes.failed} onSign={onSign} />
      {wishes.busy ? null : !list.length ? <><Ideas onSend={(wish) => void send(wish)} /><WishGoes /></> : (
        <div class="themed">
          <h3>{pick(title, lang.value)} <small>{counted(list.length, "question")}</small></h3>
          {list.length < wanted && <p class="notice-box" role="status">{fill(t.wishFew, { n: num(list.length), of: num(wanted) })}</p>}
          <button type="button" class="btn big" disabled={busy || saves.busy} onClick={() => void play()}>{t.playThese}</button>
          {saves.failed && <p class="error" role="alert">{saves.failed}</p>}
          {/* Closed: whoever leads may play too, and the right answers are there. */}
          <details key={list[0]!.id}><summary>{t.seeThem}</summary><ol class="picked">{list.map((q) => <li key={q.id}><Asked q={q} /></li>)}</ol></details>
        </div>
      )}
    </>
  );
}

/** Their own quizzes first, then all the public ones, with a search. */
function Listed({ taps, busy, onPlay }: { taps: ReturnType<typeof useScreen>["taps"]; busy: boolean; onPlay: (quizId: string) => unknown }) {
  const [mine, setMine] = useState<QuizCard[] | null>(null), { act, failed } = useAct();
  useEffect(() => void act(async () => {
    if (me.value === undefined) await loadMe();
    setMine(me.value ? (await quizzes.mine()).filter((q) => !q.public) : []);
  }), []);
  const rows = (some: QuizCard[], told?: (id: string) => string | null): ComponentChildren => (
    <ul class="pick-list">
      {some.map((q) => (
        <li key={q.id}><button type="button" disabled={busy} onClick={taps(() => onPlay(q.id))}><Window seed={q.id} /><span><strong>{pick(q.title, lang.value) || t.untitled}</strong><small>{counted(q.questions, "question")}{told?.(q.id) && ` · ${told(q.id)}`}</small></span></button></li>
      ))}
    </ul>
  );
  return (
    <div class="from-list">
      {failed ? <p class="error" role="alert">{failed}</p> : !mine && <Loading />}
      {mine && mine.length > 0 && <><h3>{t.panel}</h3>{rows(mine)}</>}
      {(mine || failed) && <NextOnes title={t.nextNew} hint="" onPick={({ id }) => onPlay(id)} />}
      {(mine || failed) && <h3>{t.publicOnes}</h3>}
      {(mine || failed) && <Find>{rows}</Find>}
    </div>
  );
}
