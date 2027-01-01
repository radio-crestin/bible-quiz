import { useEffect, useLayoutEffect, useState } from "preact/hooks";
import { homeTitle, inList } from "../../shared/listed";
import { isEbibliaSite } from "../../shared/limits";
import { type Text, pick } from "../../shared/text";
import { wakeAlone } from "../alone";
import { Failed, type QuizCard, call, hosted, loadSource, me, source, wordsOf } from "../api";
import { Cover, Logo, Picture } from "../art";
import { Find } from "../find";
import { InstallButton, InstallOffer } from "../install";
import { dropGame, dropPass, leaveOut, leftGames, passes } from "../live";
import { pictureOf } from "../pictures";
import { WaitingNow } from "../online";
import { go } from "../route";
import { StartDialog } from "../start";
import { Create } from "../create";
import { useStore } from "../store";
import { TrialNote } from "../trial";
import { Ask, Dialog, Icon, TopBar, Words, spaced, useTitle } from "../ui";
import { NAME, counted, lang, t } from "../words";

export function Home() {
  const [open, setOpen] = useState<QuizCard | null>(null);
  const [joining, setJoining] = useState(false);
  useTitle(homeTitle(lang.value, NAME));
  return (
    <>
      <TopBar />
      <main>
        <div class="band home-band">
          <TrialNote />
          <section class="hero">
            <h1>{t.heroLead}</h1>
            <button type="button" class="btn have-code" aria-haspopup="dialog" onClick={() => setJoining(true)}><Icon name="ticket" />{t.haveCode}</button>
          </section>
          <MyGames />
        </div>
        <div class="home">
          <WaitingNow title={t.waitingNow} />
          <Create />
          <h2 id="pick">{t.pickOne}</h2>
          <Find keep>
            {(some, told) => (
              <ul class="covers" aria-labelledby="pick">
                {some.map((q, i) => ({ q, i, src: pictureOf(q.id) })).map(({ q, i, src }) => (
                  <li key={q.id} style={{ "--n": i % 24 }}>
                    <button type="button" class="cover" onClick={() => setOpen(q)}>
                      {src ? <Picture src={src} /> : <Cover seed={q.id}><Words of={q.title} /></Cover>}
                      <span class="cover-text">
                        {src && <strong><Words of={q.title} /></strong>}
                        {counted(q.questions, "question")}
                        {told(q.id) && <b>{told(q.id)}</b>}
                        {q.keywords?.length ? <small>{q.keywords.slice(0, 3).map((k) => pick(k, lang.value)).join(" · ")}</small> : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Find>
        </div>
      </main>
      {!isEbibliaSite(location.host) && <footer class="band home-foot">
        <div class="foot-top"><div><Logo /><p>{t.heroLead}</p></div><InstallButton /></div>
        <p class="foot-links"><a class="link" href="/quizzes">{inList("all", "name", lang.value)}</a><a class="link" href="/assistants">{t.withAssistant}</a><a class="link" href="/privacy">{t.privacy}</a></p>
        <p class="foot-last"><a class="link" href="/terms">{t.terms}</a><OpenSource /></p>
      </footer>}
      <InstallOffer />
      {joining && <Dialog label={t.gameCode} onClose={() => setJoining(false)}><JoinForm /></Dialog>}
      {open && <StartDialog quiz={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/** That the code is open, once it is: the server says nothing while the repository is private. */
function OpenSource() {
  const url = useStore(source);
  useEffect(() => void loadSource(), []);
  return url && <a class="link code-link" href={url} target="_blank" rel="noopener noreferrer"><Icon name="github" />{t.openSource}</a>;
}

/** Of the account's games, those opened on another device that this one doesn't know yet, and was not told to leave out. */
const elsewhere = async (): Promise<MyGame[]> => {
  const known = new Set([...passes().filter((p) => p.as === "host").map((p) => p.code), ...leftGames()]);
  return (await hosted().catch(() => [])).filter((g) => !known.has(g.code)).map(({ code, title }) => ({ as: "host", code, plays: false, alone: false, title }));
};
const LOOK_MS = 10_000;
interface MyGame { as: "host" | "player"; code: string; plays: boolean; alone: boolean; title: Text }
/** The way back into a game that this browser left while it was on, and an X for one they don't want to go back to: asked first where others are in it, as there is no way back. */
function MyGames() {
  const [games, setGames] = useState<MyGame[]>([]);
  const [dropping, setDropping] = useState<MyGame | null>(null);
  const drop = ({ code }: MyGame) => (dropGame(code), leaveOut(code), setGames((all) => all.filter((g) => g.code !== code)));
  const who = useStore(me)?.id;
  useEffect(() => {
    let over = false;
    const look = () => void Promise.all([elsewhere(), ...passes().map(async (pass) => {
      try {
        const { title, over } = await call<{ title: Text; over: boolean }>("GET", `/api/games/${pass.code}`);
        return over && (pass.as === "player" || pass.alone) ? [] : [{ ...pass, title }];
      } catch (e) {
        if (e instanceof Failed && e.fault === "missing") dropPass(pass.code, pass.as);
        return [];
      }
    })]).then(([others, ...found]) => over || setGames([...found.flat(), ...others!]));
    look();
    const seen = () => document.visibilityState === "visible" && look(); // a game was started on another device meanwhile
    document.addEventListener("visibilitychange", seen);
    const again = who ? setInterval(seen, LOOK_MS) : undefined; // also while the page stays in view
    return () => ((over = true), clearInterval(again), document.removeEventListener("visibilitychange", seen));
  }, [who]);
  useLayoutEffect(() => void (games.length && scrollTo(0, 0)), [games.length > 0]); // back from a game, the browser returns to where the list was
  if (!games.length) return null;
  return (
    <>
      <section class="card my-games pop" aria-label={t.yourGames}><h2>{t.yourGames}</h2><ul>
        {games.map((game) => {
          const { as, code, plays, alone, title } = game, hosts = as === "host" && !plays;
          return (
            <li key={as + code}>
              <a href={hosts ? `/host/${code}` : `/${code}`} onClick={alone ? wakeAlone : undefined}>
                <span><strong><Words of={title} /></strong><small>{alone ? t.wayAlone : `${hosts ? `${t.hosting} ` : ""}${spaced(code)}`}</small></span>
                <span class="btn small">{t.backToGame}</span>
              </a>
              <button type="button" class="round tiny" aria-label={`${t.dropGame}: ${pick(title, lang.value)}`} title={t.dropGame} onClick={() => (alone ? drop(game) : setDropping(game))}><Icon name="close" /></button>
            </li>
          );
        })}
      </ul></section>
      {dropping && <Ask question={t.dropGameAsk} yes={t.dropGame} onYes={() => drop(dropping)} onClose={() => setDropping(null)}><p>{dropping.as === "host" ? t.dropGameLed : t.dropGamePlayed}</p></Ask>}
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
    <form class="join" noValidate onSubmit={(e) => (e.preventDefault(), void join(code))}>
      <h2><label for="code">{t.gameCode}</label></h2>
      <input
        id="code" class="code-input" autofocus value={code} inputMode="numeric" autoComplete="off" placeholder="000 000" aria-invalid={Boolean(failed)} aria-describedby="code-hint code-error"
        onInput={(e) => {
          const digits = e.currentTarget.value.replace(/\D/g, "").slice(0, 6);
          e.currentTarget.value = digits;
          setCode(digits);
          setFailed("");
          if (digits.length === 6) void join(digits);
        }}
      />
      <button type="submit" class="btn big" disabled={busy}>{t.enterGame}</button>
      {!failed && <p id="code-hint" class="fine">{t.joinHint}</p>}
      <p id="code-error" class="error" role="alert">{failed}</p>
    </form>
  );
}
