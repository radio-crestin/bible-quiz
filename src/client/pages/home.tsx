import { useEffect, useLayoutEffect, useState } from "preact/hooks";
import { type Text, pick } from "../../shared/text";
import { Failed, type QuizCard, call, me, quizzes, wordsOf } from "../api";
import { Logo, Window } from "../art";
import { Find, Source } from "../find";
import { InstallButton, InstallOffer } from "../install";
import { dropPass, passes } from "../live";
import { WaitingNow, Ways } from "../online";
import { go } from "../route";
import { useStore } from "../store";
import { Dialog, Icon, TopBar, Words, spaced } from "../ui";
import { counted, lang, t } from "../words";

export function Home() {
  const [open, setOpen] = useState<QuizCard | null>(null);
  return (
    <>
      <TopBar />
      <main class="home">
        <MyGames />
        <section class="hero">
          <div class="hero-logo"><Logo /><p>{t.tagline}</p></div>
          <JoinForm />
        </section>
        <WaitingNow title={t.waitingNow} />
        <section aria-labelledby="pick">
          <div class="home-head">
            <div><h2 id="pick">{t.pickTitle}</h2><p>{t.pickHint}</p></div>
            <div class="row"><a href="/panel" class="btn quiet"><Icon name="plus" />{t.makeOwn}</a><a href="/results" class="btn quiet"><Icon name="cup" />{t.myResults}</a></div>
          </div>
          <Find keep>
            {(some) => (
              <ul class="covers">
                {some.map((q, i) => (
                  <li key={q.id} style={{ "--n": i % 24 }}>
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
          </Find>
        </section>
        <footer class="home-foot"><InstallButton /><a class="link" href="/assistants">{t.withAssistant}</a><a class="link" href="/privacy">{t.privacy}</a><a class="link" href="/terms">{t.terms}</a></footer>
      </main>
      <InstallOffer />
      {open && <QuizDialog quiz={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/** The way back into a game that this browser left while it was on. */
function MyGames() {
  const [games, setGames] = useState<{ as: "host" | "player"; code: string; plays: boolean; alone: boolean; title: Text }[]>([]);
  useEffect(() => {
    void Promise.all(passes().map(async (pass) => {
      try {
        const { title, over } = await call<{ title: Text; over: boolean }>("GET", `/api/games/${pass.code}`);
        return over && (pass.as === "player" || pass.alone) ? [] : [{ ...pass, title }];
      } catch (e) {
        if (e instanceof Failed && e.fault === "missing") dropPass(pass.code, pass.as);
        return [];
      }
    })).then((found) => setGames(found.flat()));
  }, []);
  useLayoutEffect(() => void (games.length && scrollTo(0, 0)), [games]); // back from a game, the browser returns to where the list was
  return (
    <>
      {games.map(({ as, code, plays, alone, title }) => (
        <a key={as + code} class="card my-game pop" href={as === "host" && !plays ? `/host/${code}` : `/${code}`}>
          <span><small>{as === "host" && !plays ? t.hostGame : t.yourGame}{!alone && ` · ${spaced(code)}`}</small><strong><Words of={title} /></strong></span>
          <span class="btn small gold">{t.backToGame}<Icon name="next" /></span>
        </a>
      ))}
    </>
  );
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
    <Dialog onClose={onClose} label={t.howToPlay}>
      <div class="quiz-dialog">
        <Window seed={quiz.id} wide />
        <div>
          <h2><Words of={quiz.title} /></h2>
          <p class="tag">{counted(quiz.questions, "question")}</p>
          <p><Words of={quiz.description} /></p>
          {failed && <p class="error" role="alert">{failed}</p>}
          <Ways quiz={quiz} />
          {who && <button type="button" class="btn quiet" disabled={busy} onClick={() => act(copy)}><Icon name="copy" />{t.copyToPanel}</button>}
          {quiz.keywords?.length ? <p class="fine">{quiz.keywords.map((k) => pick(k, lang.value)).join(" · ")}</p> : null}
          {quiz.sources && <p class="fine">{t.source} {quiz.sources.map((source, i) => <>{i > 0 && ", "}<Source of={source} /></>)}</p>}
        </div>
      </div>
    </Dialog>
  );
}
