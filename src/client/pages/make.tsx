import { useEffect, useRef, useState } from "preact/hooks";
import { LIMITS, MOST_CHOSEN } from "../../shared/limits";
import { type Text, pick } from "../../shared/text";
import { type Chosen, type Picked, type Site, call, siteFacts, useWho, wordsOf } from "../api";
import { Source } from "../find";
import { Ways, useAct } from "../online";
import { go } from "../route";
import { Icon, Loading, Page } from "../ui";
import { counted, lang, num, t } from "../words";
import { fill } from "../words-look";
import { Login } from "./account";

/** `own`: found by the person themselves, so it stays when the rest is chosen again. */
type Item = Picked & { own?: boolean };
interface Draft { wish: string; title: Text; list: Item[]; out: string[]; said: { few?: [number, number]; none?: boolean }; /** They gave it a name themselves. */ named?: boolean; asked: boolean }
const EMPTY: Draft = { wish: "", title: { ro: "", en: "" }, list: [], out: [], said: {}, asked: false };
/**
 * What was chosen, until it is saved: whoever looks at another page in between, or loads this one again, finds it again.
 * It is the account's own, and is gone with the browser's tab.
 */
const LEFT = "bq:make";
const left = {
  of(by: string): Draft {
    try {
      const kept = JSON.parse(sessionStorage.getItem(LEFT) ?? "null") as { by: string; draft: Draft } | null;
      return kept?.by === by ? { ...EMPTY, ...kept.draft } : EMPTY;
    } catch {
      return EMPTY;
    }
  },
  keep(by: string, draft: Draft) { try { sessionStorage.setItem(LEFT, JSON.stringify({ by, draft })); } catch { /* it lasts as long as the page, then */ } },
  drop() { try { sessionStorage.removeItem(LEFT); } catch { /* nothing was kept */ } },
};

const PAGE = 10;
const LONGEST = 500;
const unnamed = (): Text => ({ ro: "Concursul meu", en: "My quiz" });

/** A quiz from the questions that are here: described in the person's own words, or searched for one by one. */
export function Make() {
  const who = useWho();
  const [site, setSite] = useState<Site | null>(null);
  const [failed, setFailed] = useState("");
  useEffect(() => void siteFacts().then(setSite, (e) => setFailed(wordsOf(e))), []);
  if (who === null) return <Login stay />;
  if (!who || !site) return <Page title={t.makeTitle}>{failed ? <p class="error" role="alert">{failed}</p> : <Loading />}</Page>;
  return <Maker key={who.id} by={who.id} ai={site.ai} />;
}

function Maker({ by, ai }: { by: string; ai: boolean }) {
  const [draft, setDraft] = useState<Draft>(() => left.of(by));
  const [saved, setSaved] = useState<{ id: string; title: Text } | null>(null);
  const [undo, setUndo] = useState<{ item: Item; at: number } | null>(null);
  const [came, setCame] = useState(0); // how many times questions were chosen
  const wishes = useAct(), saves = useAct();
  const result = useRef<HTMLHeadingElement>(null);
  const put = (part: Partial<Draft> | ((now: Draft) => Partial<Draft>)) => setDraft((now) => ({ ...now, ...(typeof part === "function" ? part(now) : part) }));
  useEffect(() => left.keep(by, draft), [draft]);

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
  const send = () => wishes.act(async () => {
    setUndo(null);
    put({ said: {} }); // what was said is about the wish before
    const { title, wanted, questions } = await call<Chosen>("POST", "/api/wish", { wish: wish.trim(), not: draft.out.slice(-300) });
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

  /** The site puts each question in itself, by its id: word for word as it is there, with its source. */
  const save = async () => {
    const named = title.ro || title.en ? title : unnamed();
    const { id } = await call<{ id: string }>("POST", "/api/tools/create_quiz", { quiz: { title: named, slides: list.map((q) => ({ type: "public", id: q.id })) } });
    left.drop();
    return { id, title: named };
  };
  if (saved) return (
    <Page title={t.isKept} lead={pick(saved.title, lang.value)}>
      <div class="make"><section class="card"><Ways quiz={{ id: saved.id, public: false }} /><p class="fine">{t.playKeeps} <a class="link" href="/panel">{t.panel}</a></p></section></div>
    </Page>
  );
  const works = wishes.busy;
  const rows = list.map((q, i) => <li key={q.id}><Asked q={q} /><button type="button" class="round" title={t.takeOut} aria-label={`${t.takeOut}: ${pick(q.text, lang.value)}`} onClick={() => takeOut(q, i)}><Icon name="close" /></button></li>);
  // Where the question was: under the eyes, and a second tap there takes out no other.
  if (undo) rows.splice(undo.at, 0, <li key={`out-${undo.item.id}`} class="took-out"><p>{t.tookOut} <button type="button" class="link" ref={focused} onClick={() => putBack(undo)}>{t.putBack}</button></p></li>);
  return (
    <Page title={t.makeTitle} lead={ai ? t.makeLead : t.makeLeadByHand}>
      <div class="make">
        {ai && (
          <form class="card wish" onSubmit={(e) => (e.preventDefault(), void send())}>
            <label for="wish">{t.wish}</label>
            <textarea id="wish" value={wish} maxLength={LONGEST} rows={3} placeholder={t.wishHint} aria-describedby="wish-goes" onInput={(e) => put({ wish: e.currentTarget.value })} />
            {!wish && <div class="wish-ideas">{[t.wishOne, t.wishTwo, t.wishThree].map((idea) => <button key={idea} type="button" onClick={() => put({ wish: idea })}>{idea}</button>)}</div>}
            <button type="submit" class="btn big" disabled={works || wish.trim().length < 3}><Icon name="spark" />{draft.asked ? t.wishAgain : t.wishSend}</button>
            <p id="wish-goes" class="fine">{t.wishGoes} <a href="/privacy#wish">{t.privacy}</a></p>
            <div role="status">{works ? <p class="wish-works"><i />{t.wishWorks}</p> : said.none && <p class="notice-box">{list.length ? t.wishKept : t.wishNone}</p>}</div>
            {wishes.failed && <p class="error" role="alert">{wishes.failed}</p>}
          </form>
        )}
        {(list.length > 0 || undo) && (
          <section class="card" aria-busy={works}>
            <h2 ref={result} tabIndex={-1}>{t.picked} ({num(list.length)})</h2>
            {said.few && <p class="notice-box" role="status">{fill(said.few[0] === MOST_CHOSEN ? t.wishMost : t.wishFew, { n: num(said.few[0]), of: num(said.few[1]) })}</p>}
            <label>{t.quizName}<input value={pick(title, lang.value)} maxLength={LIMITS.title} placeholder={pick(unnamed(), lang.value)} onInput={(e) => put({ named: Boolean(e.currentTarget.value), title: { ro: e.currentTarget.value, en: e.currentTarget.value } })} /></label>
            <ol class="picked">
              {rows}
            </ol>
            {saves.failed && <p class="error" role="alert">{saves.failed}</p>}
            <div class="make-end">
              <button type="button" class="btn big" disabled={works || saves.busy || !list.length} onClick={() => saves.act(async () => (setSaved(await save()), scrollTo(0, 0)))}><Icon name="play" />{t.playIt}</button>
              <button type="button" class="btn big quiet" disabled={works || saves.busy || !list.length} onClick={() => saves.act(async () => (await save(), go("/panel")))}><Icon name="check" />{t.keepIt}</button>
            </div>
            <p class="fine">{t.playKeeps}</p>
          </section>
        )}
        <ByHand has={new Set(list.map((q) => q.id))} onAdd={add} />
      </div>
    </Page>
  );
}

/** The button pressed is gone with its question: whoever uses the keyboard goes on from here, and a screen reader says it. */
const focused = (button: HTMLButtonElement | null) => button?.focus({ preventScroll: true });

/** A question with its right answer and its verse, for whoever makes a quiz. */
const Asked = ({ q }: { q: Picked }) => (
  <span class="asked">
    <strong>{pick(q.text, lang.value)}</strong>
    <small><b><Icon name="check" /><span>{q.options.filter((o) => o.correct).map((o) => pick(o.text, lang.value)).join(", ")}</span></b>{q.reference && <span>{pick(q.reference, lang.value)}</span>}</small>
  </span>
);

interface Found { total: number | string; next?: number; questions: Picked[]; sources: Chosen["sources"] }
/** The questions with these words, to add one by one. */
function ByHand({ has, onAdd }: { has: Set<string>; onAdd: (q: Picked) => void }) {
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
    <section class="card">
      <h2>{t.byHand}</h2>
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
    </section>
  );
}
