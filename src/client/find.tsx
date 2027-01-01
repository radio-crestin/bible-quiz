import type { Quiz } from "../shared/quiz";
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { EBIBLIA, RESURSE_CRESTINE, TELLING, THEMES, isEbibliaSite } from "../shared/limits";
import { type Order, SORTS, type Sort } from "../shared/protocol";
import { pick } from "../shared/text";
import { type QuizCard, type Subject, quizzes, siteFacts, wordsOf } from "./api";
import { Icon, Loading } from "./ui";
import { counted, lang, num, rightOf, t, tooEarlyHint } from "./words";

type Theme = (typeof THEMES)[number];
const PAGE = 24;
/** The most a search answers with (PAGE in src/worker/quizzes.ts). */
const FOUND = 100;

/** A list in its order, which is settled when it is asked for: what is new in it comes with the next one. `asked`: for how many of its quizzes the page has asked. `by`: what it was sorted by, which stays true while the next one is on its way. */
interface List extends Order { asked: number; by: Sort }
/** What someone was looking at in the list when they left the page: coming back, they find it as it was. */
interface Left { subjects: Subject[]; typed: string; theme: Theme | null; about: string; sort: Sort; list: List }
let left: Left | null = null;

/** The public quizzes: a search over them, the themes and the order to choose from, and the rest as people ask for more. `keep`: on the first page, where the search is a button until it is pressed, and the list is as they left it. `told`: what the order goes by, for a quiz that has it. */
export function Find({ keep = false, children }: { keep?: boolean; children: (some: QuizCard[], told: (id: string) => string | null) => ComponentChildren }) {
  const [back] = useState(keep ? left : null);
  const [subjects, setSubjects] = useState<Subject[] | null>(back?.subjects ?? null);
  const [typed, setTyped] = useState(back?.typed ?? "");
  const [theme, setTheme] = useState<Theme | null>(back?.theme ?? null);
  const [about, setAbout] = useState(back?.about ?? "");
  const [sort, setSort] = useState<Sort>(back?.sort ?? "mixed");
  const [list, setList] = useState<List | null>(back?.list ?? null);
  const [failed, setFailed] = useState<{ say: string; again: () => void } | null>(null);
  const [busy, setBusy] = useState(!back);
  const settled = useRef(Boolean(back));
  const [tries, setTries] = useState(0);
  const [open, setOpen] = useState(!keep || Boolean(back?.typed));
  const field = useRef<HTMLInputElement>(null), opener = useRef<HTMLButtonElement>(null), pressed = useRef(false);
  const unfold = (on: boolean) => ((pressed.current = true), setOpen(on), on || setTyped(""));
  useLayoutEffect(() => void (pressed.current && (open ? field : opener).current?.focus()), [open]);
  const looking = Boolean(typed.trim());

  const retry = () => (setFailed(null), setTries((n) => n + 1));
  useEffect(() => void (subjects || quizzes.subjects().then(setSubjects, (e) => setFailed({ say: wordsOf(e), again: retry }))), [tries]);
  // Only the answer to the last thing asked counts, however late an earlier one comes.
  useEffect(() => {
    if (settled.current) return void (settled.current = false);
    let last = true;
    setBusy(true);
    setFailed(null);
    const ask = () => quizzes.order({ sort, search: looking ? typed : undefined, theme: theme ?? undefined, about: about || undefined, count: PAGE })
      .then((found) => last && (setList({ ...found, asked: PAGE, by: sort }), setBusy(false)), (e) => last && (setList({ ids: [], some: [], told: {}, asked: 0, by: sort }), setBusy(false), setFailed({ say: wordsOf(e), again: retry })));
    const wait = setTimeout(ask, looking ? 180 : 0);
    return () => ((last = false), clearTimeout(wait));
  }, [typed, theme, about, sort, tries]);

  useEffect(() => {
    if (keep && subjects && list && !busy && !failed) left = { subjects, typed, theme, about, sort, list };
  }, [subjects, typed, theme, about, sort, list, busy, failed]);

  const of = (subjects ?? []).filter((s) => (!theme || s.theme === theme) && (!about || s.about?.ro === about));
  const more = async () => {
    const before = list!, asked = before.asked + PAGE;
    setFailed(null);
    await quizzes.some(before.ids.slice(before.asked, asked)).then(
      (next) => setList((now) => (now === before ? { ...before, some: [...before.some, ...next], asked } : now)),
      (e) => setList((now) => (now === before && setFailed({ say: wordsOf(e), again: () => void more() }), now)),
    );
  };
  const choose = (x: Theme | null) => (setTheme(x), setAbout(""));
  const choices = theme && !looking ? of.length > 1 || about ? (subjects ?? []).filter((s) => s.theme === theme && s.about) : [] : [];

  const trouble = failed && <p class="error" role="alert">{failed.say} <button type="button" class="link" onClick={failed.again}>{t.again}</button></p>;
  if (failed && !subjects) return trouble;
  if (!list || !subjects) return <Loading />;
  if (!subjects.length) return <p>{t.noPublic}</p>;
  const { ids, some, told } = list, total = ids.length, rest = total - list.asked;
  const says = (id: string) => told[id] === undefined ? null : list.by === "hardest" ? rightOf(told[id]) : counted(told[id], "game");
  const orders: Record<Sort, string> = { mixed: looking ? t.closestFirst : t.mixed, played: t.mostPlayed, hardest: t.hardest };
  return (
    <>
      <search class="find">
        {open && <label class="find-box">
          <Icon name="search" />
          <input type="search" ref={field} aria-label={t.search} value={typed} placeholder={t.searchHint} maxLength={100} autoComplete="off" enterKeyHint="search" onInput={(e) => (setTyped(e.currentTarget.value), setAbout(""))} />
          {keep
            ? <button type="button" class="round tiny" aria-label={t.close} onClick={() => unfold(false)}><Icon name="close" /></button>
            : typed && <button type="button" class="round tiny" aria-label={t.clear} onClick={(e) => (setTyped(""), e.currentTarget.parentElement?.querySelector("input")?.focus())}><Icon name="close" /></button>}
        </label>}
        <div class="themes" role="group" aria-label={t.themes}>
          {([null, ...THEMES] as const).filter((x) => !x || subjects.some((s) => s.theme === x)).map((x) => (
            <button key={x} type="button" class="theme" aria-pressed={theme === x} onClick={() => choose(x)}>{x ? t[x] : t.allThemes}</button>
          ))}
        </div>
        {choices.length > 1 && (
          <select class="about" aria-label={t[theme!]} value={about} onChange={(e) => setAbout(e.currentTarget.value)}>
            <option value="">{t[`${theme!}All`]}</option>
            {choices.map((s) => <option key={s.about!.ro} value={s.about!.ro}>{pick(s.about!, lang.value)} ({num(s.count)})</option>)}
          </select>
        )}
        <div class="find-order">
          <p class="fine" role="status">{busy ? t.looking : failed && !some.length ? "" : looking && sort === "mixed" && total === FOUND ? t.closest : counted(total, "quiz")}</p>
          {!open && <button type="button" ref={opener} class="find-open" onClick={() => unfold(true)}><Icon name="search" /><span>{t.search}</span></button>}
          <select aria-label={t.order} value={sort} onChange={(e) => setSort(e.currentTarget.value as Sort)}>
            {SORTS.map((x) => <option key={x} value={x}>{orders[x]}</option>)}
          </select>
        </div>
      </search>
      {some.length ? <div class="found-quizzes" aria-busy={busy}>{children(some, says)}</div> : busy || failed ? null : list.early ? (
        <div class="card nothing">
          <h3>{t.tooEarly}</h3><p>{tooEarlyHint(TELLING)}</p>
          <button type="button" class="btn quiet" onClick={() => setSort("mixed")}>{t.showAll}</button>
        </div>
      ) : (
        <div class="card nothing">
          <h3>{t.noneFound}</h3><p>{t.noneFoundHint}</p>
          {looking && theme
            ? <button type="button" class="btn quiet" onClick={() => choose(null)}>{t.searchAll}</button>
            : <button type="button" class="btn quiet" onClick={() => (setTyped(""), choose(null))}>{t.showAll}</button>}
        </div>
      )}
      {trouble}
      {!failed && !busy && rest > 0 && <p class="more"><button type="button" class="btn quiet" onClick={() => void more()}><Icon name="down" />{t.more} ({num(rest)})</button></p>}
      {namesSources && <Credit />}
    </>
  );
}

/** Whether the pages say where questions are from. */
export const namesSources = !isEbibliaSite(location.host);

/** Who our own quizzes are from. A site started from the public code alone has none from ebiblia.pro; any doubt names them too. */
export function Credit() {
  const [both, setBoth] = useState(true);
  useEffect(() => void siteFacts().then(({ ebiblia }) => setBoth(ebiblia !== false), () => {}), []);
  return <p class="fine credit">{t.credit} <Source of={RESURSE_CRESTINE} />{both && <> {t.and} <Source of={EBIBLIA} /></>}</p>;
}

/** Where the questions come from, with a link, and the licence they are shared under. */
export function Source({ of: { name, url, license } }: { of: NonNullable<Quiz["source"]> }) {
  const linked = (words: string, to: string) => (to ? <a href={to} target="_blank" rel="noopener noreferrer">{words}</a> : words);
  return <>{linked(name, url)}{license && <> ({linked(license.name, license.url)})</>}</>;
}
