import { useEffect, useLayoutEffect, useState } from "preact/hooks";
import { homeTitle, inList } from "../../shared/listed";
import { isEbibliaSite } from "../../shared/limits";
import { type Text, pick } from "../../shared/text";
import { wakeAlone } from "../alone";
import { Failed, call, hosted, loadSource, me, source, wordsOf } from "../api";
import { Logo } from "../art";
import { useCountry } from "../country";
import { InstallButton, InstallOffer } from "../install";
import { dropGame, dropPass, leaveOut, leftGames, passes } from "../live";
import { share } from "../memory";
import { useAct, useLobbies } from "../online";
import { go } from "../route";
import { lastPlayed, playRandom, saysLast } from "../start";
import { useStore } from "../store";
import { Ask, Icon, TopBar, Words, spaced, useTitle } from "../ui";
import { NAME, lang, t } from "../words";

/** One thing to decide: to play, or to type a friend's code. A certain quiz is a page further. */
export function Home() {
  useTitle(homeTitle(lang.value, NAME));
  return (
    <>
      <TopBar />
      <main>
        <div class="band home-band">
          <section class="hero"><PlayNow /><JoinForm /></section>
          <MyGames />
          <section class="hero-says">
            <figure><blockquote>{lang.value === "ro" ? `„${t.heroTitle}”` : `“${t.heroTitle}”`}</blockquote><figcaption>{t.heroVerse}</figcaption></figure>
            <h1>{t.heroLead}</h1>
          </section>
          <a class="btn quiet see-list" href="/quizzes"><Icon name="search" />{t.allQuizzes}</a>
        </div>
      </main>
      {!isEbibliaSite(location.host) && <footer class="band home-foot">
        <div class="foot-top"><div><Logo /></div><InstallButton /></div>
        <p class="foot-links"><a class="link" href="/quizzes">{inList("all", "name", lang.value)}</a><a class="link" href="/assistants">{t.withAssistant}</a><a class="link" href="/privacy">{t.privacy}</a></p>
        <p class="foot-last"><a class="link" href="/terms">{t.terms}</a><OpenSource /></p>
      </footer>}
      <InstallOffer />
    </>
  );
}

/** The first time it leads to the choice of a game; after that, one press plays the same as last time, with other questions. */
function PlayNow() {
  const { act, busy, failed } = useAct(), [last] = useState(lastPlayed), country = useCountry(), waiting = useLobbies(last?.who === "online")[0]?.quizId;
  const who = useStore(me)?.id;
  useEffect(() => void share(), [who]); // what they got right and wrong on their other devices
  return (
    <div class="play-now">
      {last ? <>
        <button type="button" class="btn huge" aria-disabled={busy || undefined} onClick={() => busy || act(() => playRandom(last, country, last.about ? undefined : waiting))}><span>{t.playAgain}<small>{saysLast(last)}</small></span></button>
        <a class="btn quiet" href="/play">{t.chooseHow}</a>
      </> : <><a class="btn huge" href="/play">{t.tabPlay}</a><p>{t.othersEachTime}</p></>}
      {failed && <p class="error" role="alert">{failed}</p>}
    </div>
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
    <form class="card join with-code" noValidate onSubmit={(e) => (e.preventDefault(), void join(code))}>
      <label for="code">{t.haveCode}</label>
      <input
        id="code" class="code-input" value={code} inputMode="numeric" autoComplete="off" placeholder="000 000" aria-invalid={Boolean(failed)} aria-describedby="code-error"
        onInput={(e) => {
          const digits = e.currentTarget.value.replace(/\D/g, "").slice(0, 6);
          e.currentTarget.value = digits;
          setCode(digits);
          setFailed("");
          if (digits.length === 6) void join(digits);
        }}
      />
      <button type="submit" class="round" disabled={busy} aria-label={t.enterGame} title={t.enterGame}><Icon name="next" /></button>
      <p id="code-error" class="error" role="alert">{failed}</p>
    </form>
  );
}
