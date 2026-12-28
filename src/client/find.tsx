import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { RESURSE_CRESTINE, THEMES } from "../shared/limits";
import { pick } from "../shared/text";
import { type QuizCard, type Subject, quizzes, wordsOf } from "./api";
import { Icon, Loading } from "./ui";
import { counted, lang, num, t } from "./words";

type Theme = (typeof THEMES)[number];
const PAGE = 24;
/** The most a search answers with (PAGE in src/worker/quizzes.ts). */
const FOUND = 100;

/** What someone was looking at in the list when they left the page: coming back, they find it as it was. */
interface Left { subjects: Subject[]; typed: string; theme: Theme | null; about: string; some: QuizCard[]; shown: number; scrolled: number }
let left: Left | null = null;

/** The public quizzes: a search over them, the themes to choose from, and the rest as people ask for more. */
export function Find({ keep = false, children }: { keep?: boolean; children: (some: QuizCard[]) => ComponentChildren }) {
  const [back] = useState(keep ? left : null);
  const [subjects, setSubjects] = useState<Subject[] | null>(back?.subjects ?? null);
  const [typed, setTyped] = useState(back?.typed ?? "");
  const [theme, setTheme] = useState<Theme | null>(back?.theme ?? null);
  const [about, setAbout] = useState(back?.about ?? "");
  const [some, setSome] = useState<QuizCard[] | null>(back?.some ?? null);
  const [shown, setShown] = useState(back?.shown ?? PAGE);
  const [failed, setFailed] = useState<{ say: string; again: () => void } | null>(null);
  const [busy, setBusy] = useState(!back);
  const settled = useRef(Boolean(back));
  const [tries, setTries] = useState(0);
  const looking = Boolean(typed.trim());

  const retry = () => (setFailed(null), setTries((n) => n + 1));
  useEffect(() => void (subjects || quizzes.subjects().then(setSubjects, (e) => setFailed({ say: wordsOf(e), again: retry }))), [tries]);
  // Only the answer to the last thing asked counts, however late an earlier one comes.
  useEffect(() => {
    if (settled.current) return void (settled.current = false);
    let last = true;
    setBusy(true);
    setFailed(null);
    const ask = () => (looking ? quizzes.search(typed, theme ?? undefined) : quizzes.list({ theme: theme ?? undefined, about: about || undefined, count: PAGE }))
      .then((found) => last && (setSome(found), setShown(PAGE), setBusy(false)), (e) => last && (setSome([]), setBusy(false), setFailed({ say: wordsOf(e), again: retry })));
    const wait = setTimeout(ask, looking ? 180 : 0);
    return () => ((last = false), clearTimeout(wait));
  }, [typed, theme, about, tries]);

  useLayoutEffect(() => {
    if (back) scrollTo(0, back.scrolled);
  }, []);
  // The page has scrolled to its top before this one is gone, so where it was is noted as it moves.
  useEffect(() => {
    if (!keep || !subjects || !some || busy || failed) return;
    const note = () => void (left = { subjects, typed, theme, about, some, shown, scrolled: scrollY });
    note();
    addEventListener("scroll", note, { passive: true });
    return () => removeEventListener("scroll", note);
  }, [subjects, typed, theme, about, some, shown, busy, failed]);

  const of = (subjects ?? []).filter((s) => (!theme || s.theme === theme) && (!about || s.about?.ro === about));
  const total = looking ? (some?.length ?? 0) : of.reduce((n, s) => n + s.count, 0);
  const visible = some?.slice(0, looking ? shown : undefined) ?? [];
  const more = async () => {
    if (looking) return setShown(shown + PAGE);
    const asked = some;
    setFailed(null);
    await quizzes.list({ theme: theme ?? undefined, about: about || undefined, from: visible.length, count: PAGE }).then(
      (next) => setSome((now) => (now === asked ? [...(now ?? []), ...next] : now)),
      (e) => setSome((now) => (now === asked && setFailed({ say: wordsOf(e), again: () => void more() }), now)),
    );
  };
  const choose = (x: Theme | null) => (setTheme(x), setAbout(""));
  const choices = theme && !looking ? of.length > 1 || about ? (subjects ?? []).filter((s) => s.theme === theme && s.about) : [] : [];

  const trouble = failed && <p class="error" role="alert">{failed.say} <button type="button" class="link" onClick={failed.again}>{t.again}</button></p>;
  if (failed && !subjects) return trouble;
  if (!some || !subjects) return <Loading />;
  if (!subjects.length) return <p>{t.noPublic}</p>;
  return (
    <>
      <search class="find">
        <label class="find-box">
          <Icon name="search" /><span class="unseen">{t.search}</span>
          <input type="search" value={typed} placeholder={t.searchHint} maxLength={100} autoComplete="off" enterKeyHint="search" onInput={(e) => (setTyped(e.currentTarget.value), setAbout(""))} />
          {typed && <button type="button" class="round tiny" aria-label={t.clear} onClick={(e) => (setTyped(""), e.currentTarget.parentElement?.querySelector("input")?.focus())}><Icon name="close" /></button>}
        </label>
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
        <p class="fine" role="status">{busy ? t.looking : failed && !visible.length ? "" : looking && total === FOUND ? t.closest : counted(total, "quiz")}</p>
      </search>
      {visible.length ? <div class="found-quizzes" aria-busy={busy}>{children(visible)}</div> : busy || failed ? null : (
        <div class="card nothing">
          <h3>{t.noneFound}</h3><p>{t.noneFoundHint}</p>
          {looking && theme
            ? <button type="button" class="btn quiet" onClick={() => choose(null)}>{t.searchAll}</button>
            : <button type="button" class="btn quiet" onClick={() => (setTyped(""), choose(null))}>{t.showAll}</button>}
        </div>
      )}
      {trouble}
      {!failed && !busy && total > visible.length && <p class="more"><button type="button" class="btn quiet" onClick={() => void more()}><Icon name="down" />{t.more} ({num(total - visible.length)})</button></p>}
      <p class="fine credit">{t.credit} <Source of={RESURSE_CRESTINE} /></p>
    </>
  );
}

/** Where the questions come from, with a link, and the licence they are shared under. */
export function Source({ of: { name, url, license } }: { of: NonNullable<QuizCard["source"]> }) {
  const linked = (words: string, to: string) => (to ? <a href={to} target="_blank" rel="noopener noreferrer">{words}</a> : words);
  return <>{linked(name, url)}{license && <> ({linked(license.name, license.url)})</>}</>;
}
