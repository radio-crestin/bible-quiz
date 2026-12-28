import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { THEMES } from "../shared/limits";
import { pick } from "../shared/text";
import { type QuizCard, type Subject, quizzes, wordsOf } from "./api";
import { Icon, Loading } from "./ui";
import { counted, lang, num, t } from "./words";

type Theme = (typeof THEMES)[number];
const PAGE = 24;
/** The most a search answers with (PAGE in src/worker/quizzes.ts). */
const FOUND = 100;

/** The public quizzes: a search over them, the themes to choose from, and the rest as people ask for more. */
export function Find({ children }: { children: (some: QuizCard[]) => ComponentChildren }) {
  const [subjects, setSubjects] = useState<Subject[] | null>(null);
  const [typed, setTyped] = useState("");
  const [theme, setTheme] = useState<Theme | null>(null);
  const [about, setAbout] = useState("");
  const [some, setSome] = useState<QuizCard[] | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [failed, setFailed] = useState("");
  const [tries, setTries] = useState(0);
  const looking = Boolean(typed.trim());

  useEffect(() => void quizzes.subjects().then(setSubjects, (e) => setFailed(wordsOf(e))), [tries]);
  // Only the answer to the last thing asked counts, however late an earlier one comes.
  useEffect(() => {
    let last = true;
    const ask = () => (looking ? quizzes.search(typed, theme ?? undefined) : quizzes.list({ theme: theme ?? undefined, about: about || undefined, count: PAGE }))
      .then((found) => last && (setSome(found), setShown(PAGE), setFailed("")), (e) => last && setFailed(wordsOf(e)));
    const wait = setTimeout(ask, looking ? 180 : 0);
    return () => ((last = false), clearTimeout(wait));
  }, [typed, theme, about, tries]);

  const of = (subjects ?? []).filter((s) => (!theme || s.theme === theme) && (!about || s.about?.ro === about));
  const total = looking ? (some?.length ?? 0) : of.reduce((n, s) => n + s.count, 0);
  const visible = some?.slice(0, looking ? shown : undefined) ?? [];
  const more = async () => {
    if (looking) return setShown(shown + PAGE);
    const asked = some;
    const next = await quizzes.list({ theme: theme ?? undefined, about: about || undefined, from: visible.length, count: PAGE }).catch((e) => (setFailed(wordsOf(e)), []));
    setSome((now) => (now === asked ? [...(now ?? []), ...next] : now));
  };
  const choose = (x: Theme | null) => (setTheme(x), setAbout(""));
  const choices = theme && !looking ? of.length > 1 || about ? (subjects ?? []).filter((s) => s.theme === theme && s.about) : [] : [];

  if (failed) return <p class="error" role="alert">{failed} <button type="button" class="link" onClick={() => (setFailed(""), setTries(tries + 1))}>{t.again}</button></p>;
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
        <p class="fine" role="status">{looking && total === FOUND ? t.closest : counted(total, "quiz")}</p>
      </search>
      {visible.length ? children(visible) : (
        <div class="card nothing">
          <h3>{t.noneFound}</h3><p>{t.noneFoundHint}</p>
          {looking && theme
            ? <button type="button" class="btn quiet" onClick={() => choose(null)}>{t.searchAll}</button>
            : <button type="button" class="btn quiet" onClick={() => (setTyped(""), choose(null))}>{t.showAll}</button>}
        </div>
      )}
      {total > visible.length && <p class="more"><button type="button" class="btn quiet" onClick={() => void more()}><Icon name="down" />{t.more} ({num(total - visible.length)})</button></p>}
    </>
  );
}
