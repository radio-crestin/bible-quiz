import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { EBIBLIA, LIMITS, MOST_CHOSEN, RESURSE_CRESTINE } from "../../shared/limits";
import { drawTitle } from "../../shared/random";
import { type Text, pick } from "../../shared/text";
import { type Question } from "../../shared/quiz";
import { AddQuestion, Asked, ChangeQuestion } from "../add-question";
import { type QuizFull, type Step, choose, quizzes, useWho, wordsOf } from "../api";
import { Ideas, WishBox, WishFailed, WishGoes, useAI } from "../create";
import { type Draft, type Item, left } from "../draft";
import { newQuestion } from "../files";
import { Source, namesSources } from "../find";
import { useAct } from "../online";
import { Ways } from "../start";
import { go, onceSettled, useHold } from "../route";
import { Icon, Loading, Page } from "../ui";
import { lang, counted, num, t } from "../words";
import { fill, whole } from "../words-look";
import { Login } from "./account";

const unnamed = (): Text => ({ ro: "Concursul meu", en: "My quiz" });

/** A quiz of one's own: its name, then its questions, ours or their own; once it is made, the next page asks how to play it. Who would rather say what they want has a box for it above, and sees what was chosen: always so when they come with a wish, or to /make?describe. */
export function Make() {
  const who = useWho(), ai = useAI();
  if (who === undefined || ai === null) return <Page title={t.create}><Loading /></Page>;
  return <Maker key={who?.id ?? ""} by={who?.id ?? ""} ai={ai} />;
}

function Maker({ by, ai }: { by: string; ai: boolean }) {
  const [draft, setDraft] = useState<Draft>(() => left.of(by));
  const [undo, setUndo] = useState<{ item: Item; at: number } | null>(null);
  const [came, setCame] = useState(0); // how many times questions were chosen
  const [signs, setSigns] = useState(false);
  const [adds, setAdds] = useState<"ours" | "new" | null>(null); // the window where a question is added is open, and at what
  const [changes, setChanges] = useState<Item | null>(null); // the question of theirs that is being changed
  const [justCame, setJustCame] = useState(""); // the last question they added
  const [steps, setSteps] = useState<Step[]>([]); // what was done for the wish so far, and last what is being done now
  const [describes, setDescribes] = useState(() => ai && (Boolean(draft.wish) || new URLSearchParams(location.search).has("describe")));
  const unfolded = useRef(false);
  useLayoutEffect(() => void (unfolded.current && document.querySelector<HTMLElement>("#wish")?.focus()), [describes]);
  const wishes = useAct(), saves = useAct();
  const result = useRef<HTMLHeadingElement>(null);
  const put = (part: Partial<Draft> | ((now: Draft) => Partial<Draft>)) => setDraft((now) => ({ ...now, ...(typeof part === "function" ? part(now) : part) }));
  useLayoutEffect(() => left.keep(by, draft), [draft]); // at once: whoever leaves right after a tap finds it done, too

  // Once the page is as tall as it stays: what is above the questions grows shorter when the wait is over.
  // Only to questions that just came: when none did, what is said about it stands above them.
  const seen = useRef(0);
  useEffect(() => {
    if (came === seen.current || wishes.busy) return;
    seen.current = came;
    result.current?.closest(".card")?.scrollIntoView({ block: "start" });
    result.current?.focus({ preventScroll: true });
  }, [came, wishes.busy]);

  const { wish, title, list, said } = draft;
  // With a keyboard at hand they type the name at once. On a phone its keyboard would cover what comes after it.
  const name = useRef<HTMLInputElement>(null);
  useEffect(() => void (!describes && !list.length && !title.ro && !title.en && matchMedia("(hover: hover) and (pointer: fine)").matches && name.current?.focus()), []);
  const send = (wish: string) => wishes.act(async () => {
    setUndo(null);
    setSteps([]);
    put({ wish, said: {} }); // what was said is about the wish before
    const { title, wanted, questions } = await choose(wish.trim(), draft.out.slice(-300), (step) => setSteps((now) => [...now, step]));
    put((now) => {
      if (!questions.length) return { asked: true, said: { none: true } }; // what they had stays
      const own = now.list.filter((q) => q.own), mine = new Set(own.map((q) => q.id));
      return {
        title: now.named ? now.title : title, asked: true, list: [...own, ...questions.filter((q) => !mine.has(q.id))].slice(0, LIMITS.slides),
        said: questions.length < wanted ? { few: [questions.length, wanted] } : {},
      };
    });
    if (questions.length) setCame((n) => n + 1);
  });
  const takeOut = (item: Item, at: number) => (setUndo({ item, at }), put((now) => ({ list: now.list.filter((q) => q.id !== item.id), out: item.wrote ? now.out : [...now.out, item.id], said: {} })));
  const putBack = ({ item, at }: { item: Item; at: number }) => (setUndo(null), put((now) => ({ list: now.list.toSpliced(at, 0, item), out: now.out.filter((id) => id !== item.id) })));
  const add = (q: Item) => (setUndo(null), setJustCame(q.id), put((now) => ({ list: [...now.list, { ...q, own: true }], out: now.out.filter((id) => id !== q.id) })));
  const written = (q: Question): Item => ({ id: q.id!, text: q.text, options: q.options, reference: q.reference, own: true, wrote: q });
  /** To sign in, and back to the quiz as it is: with what they wanted to do, or by going back without it. */
  const sign = (next: Draft["next"]) => (put({ next }), setAdds(null), setSigns(true));
  const notNow = () => (put({ next: undefined }), setSigns(false));
  useHold(signs, notNow);
  useEffect(() => void (signs && onceSettled(() => scrollTo(0, 0))), [signs]);
  // Once the window is closed, the last question they added is in view.
  const adder = useRef<HTMLButtonElement>(null), wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !adds && justCame) {
      adder.current?.focus({ preventScroll: true });
      onceSettled(() => document.querySelector(".picked .just-added")?.scrollIntoView({ block: "center" }));
    }
    wasOpen.current = Boolean(adds);
    if (adds) setJustCame("");
  }, [adds]);

  /** It is kept in their account, and the next page asks how to play it. The site puts each question in itself, by its id: word for word as it is there. */
  const create = () => {
    if (!by) return sign("create");
    return saves.act(async () => {
      const { id } = await quizzes.make(title.ro || title.en ? title : unnamed(), list.map((q) => (q.wrote ? { text: q.wrote.text, options: q.wrote.options, typed: q.wrote.typed, reference: q.wrote.reference, explanation: q.wrote.explanation } : q.id)));
      left.drop();
      go(`/make/${id}`, { replace: true });
    });
  };
  // What was pressed on the page before, or before they signed in.
  useEffect(() => {
    const { next } = draft;
    if (!next) return;
    put({ next: undefined }); // also when they came back without signing in: whatever they sign in for later, it isn't this
    if (next === "choose") void send(wish);
    else if (next === "write") by && setAdds("new");
    else if (by && list.length) void create();
  }, []);

  if (signs) return <Login stay lead={draft.next === "write" ? `${t.signToWrite} ${t.signStays}` : draft.next === "create" ? t.signToKeep : undefined} onBack={notNow} after={<button type="button" class="btn quiet" onClick={notNow}><Icon name="back" />{t.backToQuiz}</button>} />;
  const works = wishes.busy || draft.next === "choose"; // also in the moment before a wish from the first page is sent
  const rows = list.map((q, i) => <li key={q.id} class={!adds && q.id === justCame ? "just-added" : undefined}><Asked q={q} />{q.wrote && <button type="button" class="round" title={t.edit} aria-label={`${t.edit}: ${pick(q.text, lang.value)}`} onClick={() => setChanges(q)}><Icon name="pencil" /></button>}<button type="button" class="round" title={t.takeOut} aria-label={`${t.takeOut}: ${pick(q.text, lang.value)}`} onClick={() => takeOut(q, i)}><Icon name="close" /></button></li>);
  // Where the question was: under the eyes, and a second tap there takes out no other.
  if (undo) rows.splice(undo.at, 0, <li key={`out-${undo.item.id}`} class="took-out"><p>{t.tookOut} <button type="button" class="link" ref={focused} onClick={() => putBack(undo)}>{t.putBack}</button></p></li>);
  const isFull = list.length >= LIMITS.slides;
  const addRow = <button type="button" class="add-row" ref={adder} disabled={isFull} onClick={() => setAdds("ours")}><Icon name="plus" /><span><b>{t.addOne}</b><small>{isFull ? t.isFull : t.addOneHint}</small></span></button>;
  return (
    <Page title={whole(t.create)} lead={describes ? undefined : t.makeLeadByHand}>
      <div class="make">
        {describes && (
          <section class="create">
            <WishBox wish={wish} onWish={(wish) => put({ wish })} onSend={(wish) => void send(wish)} busy={works} works={works ? steps : null} />
            <div role="status">{!works && said.none && <p class="notice-box">{list.length ? t.wishKept : t.wishNone}</p>}</div>
            <WishFailed fault={wishes.fault} words={wishes.failed} onSign={() => sign("choose")} />
            {!works && !list.length && !undo && <Ideas onSend={(wish) => void send(wish)} />}
            {!works && <WishGoes />}
          </section>
        )}
        {/* While the questions are looked for, there is only the search. What they had, and what they typed below, is there again once it ends. */}
        <div class="make" hidden={works}>
          <section class="card">
            <label class="quiz-name">{t.quizName}
              <input
                value={pick(title, lang.value)} maxLength={LIMITS.title} placeholder={pick(unnamed(), lang.value)} autoComplete="off" enterKeyHint="next" ref={name}
                onInput={(e) => put({ named: Boolean(e.currentTarget.value), title: { ro: e.currentTarget.value, en: e.currentTarget.value } })}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.isComposing) (e.preventDefault(), !isFull && setAdds("ours")); }}
              />
            </label>
            <h2 ref={result} tabIndex={-1}>{t.picked}{list.length > 0 && ` (${num(list.length)})`}</h2>
            {said.few && <p class="notice-box" role="status">{fill(said.few[0] === MOST_CHOSEN ? t.wishMost : t.wishFew, { n: num(said.few[0]), of: num(said.few[1]) })}</p>}
            {rows.length > 0 && <ol class="picked">{rows}</ol>}
            {addRow}
            {ai && !describes && <button type="button" class="link describe" onClick={() => ((unfolded.current = true), setDescribes(true))}><Icon name="spark" />{t.makeDescribed}</button>}
            <div class="make-end">
              {saves.failed && <p class="error" role="alert">{saves.failed}</p>}
              <button type="button" class="btn big" disabled={saves.busy || !list.length} onClick={() => void create()}>{t.createIt}</button>
            </div>
          </section>
        </div>
      </div>
      {adds && (
        <AddQuestion
          has={new Set(list.map((q) => q.id))} write={adds === "new"} start={draft.writing ?? (newQuestion() as Question)} onPick={add} onLeft={(writing) => put({ writing })}
          onWrite={(q) => (add(written(q)), put({ writing: undefined }), setAdds(null))} onClose={() => setAdds(null)}
          sign={by ? undefined : <><Icon name="pencil" /><p><b>{t.signToWrite}</b> {t.signStays}</p><button type="button" class="btn" onClick={() => sign("write")}>{t.signIn}</button></>}
        />
      )}
      {changes && <ChangeQuestion start={changes.wrote!} onClose={() => setChanges(null)} onSave={(q) => (put((now) => ({ list: now.list.map((one) => (one.id === q.id ? written(q) : one)) })), setChanges(null))} />}
    </Page>
  );
}

const SURPRISE = { id: "random-15", count: 15 };
/** The page after it: the quiz is there, and how do they want to play it? `id`: a quiz of theirs, or "random", questions drawn anew for each game, which nothing keeps. */
export function Made({ id }: { id: string }) {
  if (id !== "random") return <Kept id={id} />;
  return (
    <Page title={pick(drawTitle(SURPRISE.count, null), lang.value)} lead={`${t.othersEachTime}.`}>
      <div class="make"><section class="card"><Ways quiz={{ id: SURPRISE.id, public: true, title: drawTitle(SURPRISE.count, null) }} />{namesSources && <p class="fine">{t.source} <Source of={RESURSE_CRESTINE} /> {t.and} <Source of={EBIBLIA} /></p>}</section></div>
    </Page>
  );
}

function Kept({ id }: { id: string }) {
  const who = useWho(), { act, busy, failed } = useAct();
  const [quiz, setQuiz] = useState<QuizFull | null>(null);
  const [missing, setMissing] = useState("");
  useEffect(() => void (who && quizzes.get(id).then(setQuiz, (e) => setMissing(wordsOf(e)))), [who?.id]);
  if (who === null) return <Login stay />;
  if (!quiz) return <Page title={t.create}>{missing ? <p class="error" role="alert">{missing}</p> : <Loading />}</Page>;
  const waits = quiz.shared?.standing === "waiting";
  return (
    <Page title={t.isKept} lead={`${pick(quiz.quiz.title, lang.value)} · ${counted(quiz.quiz.slides.length, "question")}`}>
      <div class="make">
        <section class="card"><Ways quiz={{ ...quiz, title: quiz.quiz.title }} onShared={setQuiz} /></section>
        <section class="card made">
          <p><Icon name="check" /><span>{t.isSaved} <a class="link" href="/panel">{t.panel}</a></span></p>
          <p role="status"><Icon name={waits ? "eye" : "person"} /><span>{waits ? t.madeWaits : quiz.public ? t.publicHint : t.madeMine}</span></p>
          {failed && <p class="error" role="alert">{failed}</p>}
          {waits && <button type="button" class="link" disabled={busy} onClick={() => act(async () => setQuiz(await quizzes.share(id, false)))}>{t.shareNo}</button>}
        </section>
      </div>
    </Page>
  );
}

/** The button pressed is gone with its question: whoever uses the keyboard goes on from here, and a screen reader says it. */
const focused = (button: HTMLButtonElement | null) => button?.focus({ preventScroll: true });
