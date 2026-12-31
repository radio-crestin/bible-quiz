import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { EBIBLIA, LIMITS, MOST_CHOSEN, RESURSE_CRESTINE } from "../../shared/limits";
import { drawTitle } from "../../shared/random";
import { type Text, pick } from "../../shared/text";
import { type Chosen, type Picked, type QuizFull, type Step, call, choose, quizzes, useWho, wordsOf } from "../api";
import { Ideas, WishBox, WishFailed, WishGoes, useAI } from "../create";
import { type Draft, type Item, left } from "../draft";
import { Source } from "../find";
import { useAct } from "../online";
import { Ways } from "../start";
import { go } from "../route";
import { Icon, Loading, Page } from "../ui";
import { lang, counted, num, t } from "../words";
import { fill } from "../words-look";
import { Login } from "./account";

const PAGE = 10;
const unnamed = (): Text => ({ ro: "Concursul meu", en: "My quiz" });

/** A quiz of one's own from the questions that are here: they say what they want and see what was chosen; once it is made, the next page asks how to play it. */
export function Make() {
  const who = useWho(), ai = useAI();
  if (who === undefined || ai === null) return <Page title={t.create}><Loading /></Page>;
  if (!who && !ai) return <Login stay />; // the search by hand shows right answers
  return <Maker key={who?.id ?? ""} by={who?.id ?? ""} ai={ai} />;
}

function Maker({ by, ai }: { by: string; ai: boolean }) {
  const [draft, setDraft] = useState<Draft>(() => left.of(by));
  const [undo, setUndo] = useState<{ item: Item; at: number } | null>(null);
  const [came, setCame] = useState(0); // how many times questions were chosen
  const [signs, setSigns] = useState(false);
  const [steps, setSteps] = useState<Step[]>([]); // what was done for the wish so far, and last what is being done now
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
    result.current?.scrollIntoView({ block: "start" });
    result.current?.focus({ preventScroll: true });
  }, [came, wishes.busy]);

  const { wish, title, list, said } = draft;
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
  const takeOut = (item: Item, at: number) => (setUndo({ item, at }), put((now) => ({ list: now.list.filter((q) => q.id !== item.id), out: [...now.out, item.id], said: {} })));
  const putBack = ({ item, at }: { item: Item; at: number }) => (setUndo(null), put((now) => ({ list: now.list.toSpliced(at, 0, item), out: now.out.filter((id) => id !== item.id) })));
  const add = (q: Picked) => put((now) => ({ list: [...now.list, { ...q, own: true }], out: now.out.filter((id) => id !== q.id) }));

  /** It is kept in their account, and the next page asks how to play it. The site puts each question in itself, by its id: word for word as it is there. */
  const create = () => {
    if (!by) return put({ next: "create" }), setSigns(true), scrollTo(0, 0);
    return saves.act(async () => {
      const { id } = await quizzes.make(title.ro || title.en ? title : unnamed(), list.map((q) => q.id));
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
    else if (by && list.length) void create();
  }, []);

  if (signs) return <Login stay after={draft.next === "choose" ? undefined : <p class="fine">{t.signToKeep}</p>} />;
  const works = wishes.busy || draft.next === "choose"; // also in the moment before a wish from the first page is sent
  const rows = list.map((q, i) => <li key={q.id}><Asked q={q} /><button type="button" class="round" title={t.takeOut} aria-label={`${t.takeOut}: ${pick(q.text, lang.value)}`} onClick={() => takeOut(q, i)}><Icon name="close" /></button></li>);
  // Where the question was: under the eyes, and a second tap there takes out no other.
  if (undo) rows.splice(undo.at, 0, <li key={`out-${undo.item.id}`} class="took-out"><p>{t.tookOut} <button type="button" class="link" ref={focused} onClick={() => putBack(undo)}>{t.putBack}</button></p></li>);
  return (
    <Page title={t.create} lead={ai ? undefined : t.makeLeadByHand}>
      <div class="make">
        {ai && (
          <section class="create">
            <WishBox wish={wish} onWish={(wish) => put({ wish })} onSend={(wish) => void send(wish)} busy={works} works={works ? steps : null} />
            <div role="status">{!works && said.none && <p class="notice-box">{list.length ? t.wishKept : t.wishNone}</p>}</div>
            <WishFailed fault={wishes.fault} words={wishes.failed} onSign={() => (put({ next: "choose" }), setSigns(true), scrollTo(0, 0))} />
            {!works && !list.length && !undo && <Ideas onSend={(wish) => void send(wish)} />}
            {!works && <WishGoes />}
          </section>
        )}
        {/* While the questions are looked for, there is only the search. What they had, and what they typed below, is there again once it ends. */}
        <div class="make" hidden={works}>
          {(list.length > 0 || undo) && (
            <section class="card">
              <h2 ref={result} tabIndex={-1}>{t.picked} ({num(list.length)})</h2>
              {said.few && <p class="notice-box" role="status">{fill(said.few[0] === MOST_CHOSEN ? t.wishMost : t.wishFew, { n: num(said.few[0]), of: num(said.few[1]) })}</p>}
              <label>{t.quizName}<input value={pick(title, lang.value)} maxLength={LIMITS.title} placeholder={pick(unnamed(), lang.value)} onInput={(e) => put({ named: Boolean(e.currentTarget.value), title: { ro: e.currentTarget.value, en: e.currentTarget.value } })} /></label>
              <ol class="picked">
                {rows}
              </ol>
              <div class="make-end">
                {saves.failed && <p class="error" role="alert">{saves.failed}</p>}
                <button type="button" class="btn big" disabled={saves.busy || !list.length} onClick={() => void create()}>{t.createIt}</button>
              </div>
            </section>
          )}
          {by
            ? <ByHand has={new Set(list.map((q) => q.id))} open={!ai} onAdd={add} />
            : <details class="card by-hand-search"><summary><Icon name="search" />{t.byHand}</summary><p>{t.signToSearch}</p><button type="button" class="btn quiet" onClick={() => (setSigns(true), scrollTo(0, 0))}>{t.signIn}</button></details>}
        </div>
      </div>
    </Page>
  );
}

const SURPRISE = { id: "random-15", count: 15 };
/** The page after it: the quiz is there, and how do they want to play it? `id`: a quiz of theirs, or "random", questions drawn anew for each game, which nothing keeps. */
export function Made({ id }: { id: string }) {
  if (id !== "random") return <Kept id={id} />;
  return (
    <Page title={pick(drawTitle(SURPRISE.count, null), lang.value)} lead={`${t.othersEachTime}.`}>
      <div class="make"><section class="card"><Ways quiz={{ id: SURPRISE.id, public: true }} /><p class="fine">{t.source} <Source of={RESURSE_CRESTINE} /> {t.and} <Source of={EBIBLIA} /></p></section></div>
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
        <section class="card"><Ways quiz={{ id, public: quiz.public }} /></section>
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

/** A question with its verse and, for whoever has an account, its right answer. */
const Asked = ({ q }: { q: Picked }) => (
  <span class="asked">
    <strong>{pick(q.text, lang.value)}</strong>
    <small>{q.options.length > 0 && <b><Icon name="check" /><span>{q.options.filter((o) => o.correct).map((o) => pick(o.text, lang.value)).join(", ")}</span></b>}{q.reference && <span>{pick(q.reference, lang.value)}</span>}</small>
  </span>
);

interface Found { total: number | string; next?: number; questions: Picked[]; sources: Chosen["sources"] }
/** The questions with these words, to add one by one. */
function ByHand({ has, open, onAdd }: { has: Set<string>; /** From the start: there is no other way here. */ open: boolean; onAdd: (q: Picked) => void }) {
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const words = typed.trim(), last = useRef("");
  const look = (from = 0) => call<Found>("POST", "/api/tools/search_questions", { words, from, count: PAGE });
  useEffect(() => {
    last.current = words;
    setFailed("");
    if (!words) return void (setFound(null), setBusy(false));
    setBusy(true);
    // Only the answer to the last thing typed counts, however late an earlier one comes.
    const mine = (then: () => void) => last.current === words && (then(), setBusy(false));
    const wait = setTimeout(() => look().then((f) => mine(() => setFound(f)), (e) => mine(() => (setFound(null), setFailed(wordsOf(e))))), 220);
    return () => clearTimeout(wait);
  }, [words]);
  const more = async () => {
    setBusy(true);
    await look(found!.next).then((f) => last.current === words && setFound((now) => now && { ...f, questions: [...now.questions, ...f.questions] }), (e) => setFailed(wordsOf(e)));
    setBusy(false);
  };
  const full = has.size >= LIMITS.slides;
  return (
    <details class="card by-hand-search" open={open}>
      <summary><Icon name="search" />{t.byHand}</summary>
      <label class="find-box">
        <Icon name="search" />
        <input type="search" aria-label={t.byHandLabel} value={typed} placeholder={t.byHandHint} maxLength={100} autoComplete="off" enterKeyHint="search" onInput={(e) => setTyped(e.currentTarget.value)} />
      </label>
      <p class="fine" role="status">{busy ? t.looking : full ? t.isFull : !words || !found ? "" : !found.questions.length ? t.noQuestion : typeof found.total === "number" ? counted(found.total, "question") : ""}</p>
      {failed && <p class="error" role="alert">{failed}</p>}
      {found && words && found.questions.length > 0 && (
        <>
          <ul class="to-pick">
            {found.questions.map((q) => (
              <li key={q.id}><Asked q={q} />{has.has(q.id)
                ? <button type="button" class="round" disabled title={t.isAdded} aria-label={`${t.isAdded}: ${pick(q.text, lang.value)}`}><Icon name="check" /></button>
                : <button type="button" class="round" disabled={full} title={t.add} aria-label={`${t.add}: ${pick(q.text, lang.value)}`} onClick={() => onAdd(q)}><Icon name="plus" /></button>}</li>
            ))}
          </ul>
          {found.next !== undefined && <button type="button" class="btn quiet" disabled={busy} onClick={() => void more()}><Icon name="down" />{t.more}</button>}
          <p class="fine">{t.source} {found.sources.map((source, i) => <>{i > 0 && ", "}<Source of={source} /></>)}</p>
        </>
      )}
    </details>
  );
}
