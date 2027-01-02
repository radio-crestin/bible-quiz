import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { LEAST_QUESTIONS } from "../shared/battle";
import { EVERY } from "../shared/parts";
import { LEVELS } from "../shared/ranks";
import { type Text, pick } from "../shared/text";
import { Asked } from "./add-question";
import { type Picked, type QuizCard, type Step, choose, loadMe, me, quizzes } from "./api";
import { Window } from "./art";
import { Ideas, WishBox, WishFailed, WishGoes, useAI } from "./create";
import { Find } from "./find";
import { useAct } from "./online";
import { type Mix, Pick } from "./start";
import { Icon, Loading } from "./ui";
import { counted, lang, num, t } from "./words";
import { fill } from "./words-look";

/** What is played, chosen in a window: before a first game with friends, and for the next one of the same people. One thing on each screen. */
type Taps = (then: () => void) => (e: MouseEvent) => void;

/** What can be played. Random questions go by the categories in the settings, which nobody is asked about. `children`: what stands between, as the same quiz once more. */
export function Choices({ mix: { parts, levels }, busy, taps, onMixed, onTheme, onList, onSet, children }: { mix: Mix; busy?: boolean; taps: Taps; onMixed: () => void; onTheme: () => void; onList: () => void; onSet: () => void; children?: ComponentChildren }) {
  const ai = useAI();
  return (
    <>
      <Pick icon="dice" title={t.asksMixed} hint={parts.length < EVERY.length || levels.length < LEVELS.length ? t.asksMixedParts : t.asksMixedHint} busy={busy} onClick={taps(onMixed)} />
      {ai !== false && <Pick icon="pencil" title={t.asksTheme} hint={t.asksThemeHint} busy={busy} onClick={taps(onTheme)} />}
      <Pick icon="list" title={t.asksList} hint={t.asksListHint} busy={busy} onClick={taps(onList)} />
      {children}
      <ToSet onClick={taps(onSet)} />
    </>
  );
}
/** To what a game has by itself, and few want otherwise: its categories, its map. */
export const ToSet = ({ onClick }: { onClick: (e: MouseEvent) => void }) => <button type="button" class="link to-set" onClick={onClick}><Icon name="gear" />{t.gameSets}</button>;

/** What was chosen for a theme, until it is played: whoever has to sign in first, also with Google, finds it again. `code`: for which game, or "new". `signs`: they went to sign in for it, from a game of which kind: then the window opens again, once. */
export interface Themed { code: string; wish: string; title: Text; list: Picked[]; out: string[]; wanted: number; none?: boolean; signs?: "map" | "points" }
const KEPT = "bq:next";
const none = (code: string): Themed => ({ code, wish: "", title: { ro: "", en: "" }, list: [], out: [], wanted: 0 });
export const kept = (code: string): Themed | null => {
  const last = JSON.parse(sessionStorage.getItem(KEPT) ?? "null") as Themed | null;
  return last?.code === code ? last : null;
};
export const keepFor = (what: Themed) => sessionStorage.setItem(KEPT, JSON.stringify(what));
/** They are back, or did something else meanwhile: what they had chosen stays, but nothing opens by itself for it. */
export const notSigning = (code: string) => { const theirs = kept(code); if (theirs?.signs) keepFor({ ...theirs, signs: undefined }); };
export const forget = () => sessionStorage.removeItem(KEPT);

/** They say what it should be about, see the questions that were found, and play them, as a quiz of their own. `map`: the game is for a map, which needs more of them than some themes have. */
export function Theme({ code, map, busy, onPlay, onSign }: { code: string; map?: boolean; busy: boolean; onPlay: (quizId: string, questions: number) => unknown; onSign: () => void }) {
  const [all, setAll] = useState<Themed>(() => ({ ...(kept(code) ?? none(code)), signs: undefined })), [steps, setSteps] = useState<Step[]>([]);
  const wishes = useAct(), saves = useAct(), { wish, title, list, wanted } = all;
  useEffect(() => keepFor(all), [all]);
  /** What is chosen waits while they sign in, also with Google. */
  const sign = () => (keepFor({ ...all, signs: map ? "map" : "points" }), onSign());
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
    await onPlay(id, list.length);
  }) : sign());
  return (
    <>
      <WishBox wish={wish} onWish={(wish) => setAll((now) => ({ ...now, wish }))} onSend={(wish) => void send(wish)} busy={wishes.busy} works={wishes.busy ? steps : null} />
      {!wishes.busy && all.none && <p class="notice-box" role="status">{list.length ? t.wishKept : t.wishNone}</p>}
      <WishFailed fault={wishes.fault} words={wishes.failed} onSign={sign} />
      {wishes.busy ? null : !list.length ? <><Ideas onSend={(wish) => void send(wish)} /><WishGoes /></> : (
        <div class="themed">
          <h3>{pick(title, lang.value)} <small>{counted(list.length, "question")}</small></h3>
          {list.length < wanted && <p class="notice-box" role="status">{fill(t.wishFew, { n: num(list.length), of: num(wanted) })}</p>}
          {map && list.length < LEAST_QUESTIONS && <p class="notice-box" role="status">{t.fewForMap}</p>}
          <button type="button" class="btn big" disabled={busy || saves.busy} onClick={() => void play()}>{t.playThese}</button>
          {saves.failed && <p class="error" role="alert">{saves.failed}</p>}
          {/* Closed: whoever leads may play too, and the right answers are there. */}
          <details key={list[0]!.id}><summary>{t.seeThem}</summary><ol class="picked">{list.map((q) => <li key={q.id}><Asked q={q} /></li>)}</ol></details>
        </div>
      )}
    </>
  );
}

/** Their own quizzes first, then all the public ones, with a search. `map`: one with too few questions for a map can't be pressed, and says so. */
export function Listed({ map, taps, busy, onPlay }: { map?: boolean; taps: Taps; busy: boolean; onPlay: (quizId: string, questions: number) => unknown }) {
  const [mine, setMine] = useState<QuizCard[] | null>(null), { act, failed } = useAct();
  useEffect(() => void act(async () => {
    if (me.value === undefined) await loadMe();
    setMine(me.value ? (await quizzes.mine()).filter((q) => !q.public) : []);
  }), []);
  const few = (q: QuizCard) => Boolean(map) && q.questions < LEAST_QUESTIONS;
  const rows = (some: QuizCard[], told?: (id: string) => string | null): ComponentChildren => (
    <ul class="pick-list">
      {some.map((q) => (
        <li key={q.id}><button type="button" disabled={busy || few(q)} onClick={taps(() => onPlay(q.id, q.questions))}><Window seed={q.id} /><span><strong>{pick(q.title, lang.value) || t.untitled}</strong><small>{few(q) ? t.battleFew : <>{counted(q.questions, "question")}{told?.(q.id) && ` · ${told(q.id)}`}</>}</small></span></button></li>
      ))}
    </ul>
  );
  return (
    <div class="from-list">
      {failed ? <p class="error" role="alert">{failed}</p> : !mine && <Loading />}
      {mine && mine.length > 0 && <><h3>{t.panel}</h3>{rows(mine)}<h3>{t.publicOnes}</h3></>}
      {(mine || failed) && <Find>{rows}</Find>}
    </div>
  );
}
