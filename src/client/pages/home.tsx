import { useEffect, useState } from "preact/hooks";
import { type QuizCard, call, me, quizzes, startGame, wordsOf } from "../api";
import { Logo, Window } from "../art";
import { InstallButton, InstallOffer } from "../install";
import { go } from "../route";
import { useStore } from "../store";
import { Dialog, Icon, Loading, TopBar, Words } from "../ui";
import { THEMES } from "../../shared/limits";
import { pick } from "../../shared/text";
import { counted, lang, num, t } from "../words";

type Theme = (typeof THEMES)[number];
const PAGE = 24;

export function Home() {
  const [list, setList] = useState<QuizCard[] | null>(null);
  const [failed, setFailed] = useState("");
  const [open, setOpen] = useState<QuizCard | null>(null);
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState<QuizCard[] | null>(null);
  const [theme, setTheme] = useState<Theme | null>(null);
  const [shown, setShown] = useState(PAGE);
  const load = () => (setFailed(""), quizzes.list("public").then(setList, (e) => setFailed(wordsOf(e))));
  useEffect(() => void load(), []);
  // Only the answer to the last thing typed counts, however late an earlier one comes.
  useEffect(() => {
    setShown(PAGE);
    if (!typed.trim()) return setFound(null);
    let last = true;
    const wait = setTimeout(() => quizzes.search(typed).then((some) => last && (setFound(some), setFailed("")), (e) => last && setFailed(wordsOf(e))), 180);
    return () => ((last = false), clearTimeout(wait));
  }, [typed]);
  const all = found ?? list ?? [];
  const some = theme ? all.filter((q) => q.theme === theme) : all;
  const credits = [...new Map((list ?? []).flatMap((q) => (q.source?.license ? [[q.source.url, q.source] as const] : []))).values()];

  return (
    <>
      <TopBar />
      <main class="home">
        <section class="hero">
          <div class="hero-logo"><Logo /><p>{t.tagline}</p></div>
          <JoinForm />
        </section>
        <section aria-labelledby="pick">
          <div class="home-head">
            <div><h2 id="pick">{t.pickTitle}</h2><p>{t.pickHint}</p></div>
            <a href="/panel" class="btn quiet"><Icon name="plus" />{t.makeOwn}</a>
          </div>
          {failed ? <p class="error" role="alert">{failed} <button type="button" class="link" onClick={load}>{t.again}</button></p>
            : !list ? <Loading />
            : !list.length ? <p>{t.noPublic}</p>
            : (
              <>
                <search class="find">
                  <label class="find-box">
                    <Icon name="search" /><span class="unseen">{t.search}</span>
                    <input type="search" value={typed} placeholder={t.searchHint} maxLength={100} autoComplete="off" enterKeyHint="search" onInput={(e) => setTyped(e.currentTarget.value)} />
                    {typed && <button type="button" class="round tiny" aria-label={t.clear} onClick={(e) => (setTyped(""), e.currentTarget.parentElement?.querySelector("input")?.focus())}><Icon name="close" /></button>}
                  </label>
                  <div class="themes" role="group" aria-label={t.themes}>
                    {([null, ...THEMES] as const).filter((x) => !x || list.some((q) => q.theme === x)).map((x) => (
                      <button key={x} type="button" class="theme" aria-pressed={theme === x} onClick={() => (setTheme(x), setShown(PAGE))}>{x ? t[x] : t.allThemes}</button>
                    ))}
                  </div>
                  <p class="fine" role="status">{found || theme ? counted(some.length, "quiz") : ""}</p>
                </search>
                {!some.length ? (
                  <div class="card nothing">
                    <h3>{t.noneFound}</h3><p>{t.noneFoundHint}</p>
                    <button type="button" class="btn quiet" onClick={() => (setTyped(""), setTheme(null))}>{t.showAll}</button>
                  </div>
                ) : (
                  <ul class="covers">
                    {some.slice(0, shown).map((q, i) => (
                      <li key={q.id} style={{ "--n": i % PAGE }}>
                        <button type="button" class="cover" onClick={() => setOpen(q)}>
                          <Window seed={q.id} wide />
                          <span class="cover-text">
                            <strong><Words of={q.title} /></strong><span>{counted(q.questions, "question")}</span>
                            {q.keywords?.length ? <small>{q.keywords.slice(0, 3).map((k) => pick(k, lang.value)).join(" · ")}</small> : null}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {some.length > shown && <p class="more"><button type="button" class="btn quiet" onClick={() => setShown(shown + PAGE)}><Icon name="down" />{t.more} ({num(some.length - shown)})</button></p>}
                {credits.map((c) => <p key={c.url} class="fine credit">{t.credit} <Source of={c} /></p>)}
              </>
            )}
        </section>
        <footer class="home-foot"><InstallButton /></footer>
      </main>
      <InstallOffer />
      {open && <QuizDialog quiz={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Where the questions come from, with a link, and the licence they are shared under. */
function Source({ of: { name, url, license } }: { of: NonNullable<QuizCard["source"]> }) {
  const linked = (words: string, to: string) => (to ? <a href={to} target="_blank" rel="noopener noreferrer">{words}</a> : words);
  return <>{linked(name, url)}{license && <> ({linked(license.name, license.url)})</>}</>;
}

function JoinForm() {
  const [code, setCode] = useState("");
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const join = async (digits: string) => {
    if (busy) return;
    if (digits.length !== 6) return setFailed(t.noGame);
    setBusy(true);
    try {
      await call("GET", `/api/games/${digits}`);
      go(`/${digits}`);
    } catch (e) {
      setFailed((e as { fault?: string }).fault === "missing" ? t.noGame : wordsOf(e));
      setBusy(false);
    }
  };
  return (
    <form class="card join" noValidate onSubmit={(e) => (e.preventDefault(), void join(code))}>
      <h1>{t.joinTitle}</h1>
      <label for="code">{t.joinHint}</label>
      <input
        id="code" class="code-input" value={code} inputMode="numeric" autoComplete="off" placeholder="000 000" aria-label={t.code} aria-invalid={Boolean(failed)} aria-describedby="code-error"
        onInput={(e) => {
          const digits = e.currentTarget.value.replace(/\D/g, "").slice(0, 6);
          e.currentTarget.value = digits;
          setCode(digits);
          setFailed("");
          if (digits.length === 6) void join(digits);
        }}
      />
      <button type="submit" class="btn emerald big" disabled={busy}>{t.join}</button>
      <p id="code-error" class="error" role="alert">{failed}</p>
    </form>
  );
}

function QuizDialog({ quiz, onClose }: { quiz: QuizCard; onClose: () => void }) {
  const who = useStore(me);
  const { source } = quiz;
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const act = async (what: () => Promise<unknown>) => {
    setBusy(true);
    setFailed("");
    await what().catch((e) => (setFailed(wordsOf(e)), setBusy(false)));
  };
  const copy = async () => {
    const { quiz: whole } = await quizzes.get(quiz.id);
    const { id } = await quizzes.create(whole);
    go(`/panel/${id}`);
  };
  return (
    <Dialog onClose={onClose} label={t.startThis}>
      <div class="quiz-dialog">
        <Window seed={quiz.id} wide />
        <div>
          <h2><Words of={quiz.title} /></h2>
          <p class="tag">{counted(quiz.questions, "question")}</p>
          <p><Words of={quiz.description} /></p>
          {quiz.keywords?.length ? <p class="fine">{quiz.keywords.map((k) => pick(k, lang.value)).join(" · ")}</p> : null}
          {source?.name && <p class="fine">{t.source} <Source of={source} /></p>}
          {failed && <p class="error" role="alert">{failed}</p>}
          <button type="button" class="btn emerald big" disabled={busy} onClick={() => act(() => startGame(quiz.id))}><Icon name="play" />{t.startThis}</button>
          {who && <button type="button" class="btn quiet" disabled={busy} onClick={() => act(copy)}><Icon name="copy" />{t.copyToPanel}</button>}
        </div>
      </div>
    </Dialog>
  );
}
