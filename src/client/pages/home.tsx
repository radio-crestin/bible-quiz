import { useEffect, useLayoutEffect, useState } from "preact/hooks";
import { homeTitle } from "../../shared/listed";
import { isEbibliaSite } from "../../shared/limits";
import { type Text, pick } from "../../shared/text";
import { wakeAlone } from "../alone";
import { Failed, call, hosted, loadSource, me, source } from "../api";
import { Picture } from "../art";
import { OwnGame } from "../create";
import { InstallButton, InstallOffer } from "../install";
import { dropGame, dropPass, leaveOut, leftGames, passes } from "../live";
import { share } from "../memory";
import { pictureOf } from "../pictures";
import { newGame } from "../start";
import { useStore } from "../store";
import { TrialNote } from "../trial";
import { Ask, Icon, TopBar, Words, spaced, useTitle } from "../ui";
import { NAME, lang, num, t } from "../words";
import { fill } from "../words-look";

/** The quizzes that the first page holds out like a hand of cards, from left to right: each has a picture that is known at once. A phone has room for the five in the middle. */
const CARDS: [subject: string, name: Text][] = [
  ["events-exodus", { ro: "Ieșirea din Egipt", en: "The exodus" }], ["people-esther", { ro: "Estera", en: "Esther" }], ["books-jonah", { ro: "Iona", en: "Jonah" }],
  ["topics-miracles-of-jesus", { ro: "Minunile Domnului Isus", en: "Miracles of Jesus" }],
  ["people-goliath", { ro: "David și Goliat", en: "David and Goliath" }], ["people-solomon", { ro: "Solomon", en: "Solomon" }], ["people-daniel", { ro: "Daniel", en: "Daniel" }],
];
const PICTURES_MS = 900;
/** They open as in a hand (home.css), once their pictures are there, or after a moment without them. */
function Cards() {
  const [held, setHeld] = useState(typeof Image !== "undefined");
  useEffect(() => {
    if (!held) return;
    const open = () => setHeld(false), late = setTimeout(open, PICTURES_MS);
    void Promise.all(CARDS.map(([subject]) => { const picture = new Image(); picture.src = pictureOf(`rc-${subject}-1`)!; return picture.decode?.().catch(() => {}); })).then(open);
    return () => clearTimeout(late);
  }, []);
  return <ul class={held ? "fan held" : "fan"} aria-label={t.pickOne}>
    {CARDS.map(([subject, name], i) => {
      const id = `rc-${subject}-1`, off = i - (CARDS.length - 1) / 2; // how far from the middle
      return <li key={id} style={{ "--k": off, "--far": Math.abs(off) }}><a href={`/quiz/${id}`} aria-label={pick(name, lang.value)}><Picture src={pictureOf(id)!} /><b>{pick(name, lang.value)}</b></a></li>;
    })}
  </ul>;
}

/** One thing to do: start a game. Under it, a game of one's own; a friend's code is typed behind a button in the bar at the top, and the list of quizzes is a page further. */
export function Home() {
  useTitle(homeTitle(lang.value, NAME));
  const who = useStore(me)?.id;
  useEffect(() => void share(), [who]); // what they got right and wrong on their other devices
  return (
    <>
      <TopBar />
      <main>
        <div class="band home-band">
          <TrialNote />
          <MyGames />
          <section class="hero-says">
            <h1>{t.heroLead}</h1>
          </section>
          <Cards />
          <div class="play-now"><button type="button" class="btn huge" aria-haspopup="dialog" onClick={newGame}>{t.startGame}</button></div>
          <OwnGame />
          <Crowd />
        </div>
      </main>
      {!isEbibliaSite(location.host) && <footer class="band home-foot">
        <div class="foot-links"><a class="link" href="/quizzes">{t.footQuizzes}</a><a class="link" href="/assistants" title={t.withAssistant}>{t.footAssistants}</a><InstallButton /></div>
        <div class="foot-links"><a class="link" href="/privacy" title={t.privacy}>{t.footPrivacy}</a><a class="link" href="/terms" title={t.terms}>{t.footTerms}</a><OpenSource /></div>
      </footer>}
      <InstallOffer />
    </>
  );
}

const CROWD_MS = 15_000;
/** How many people are in games now, and how many wait for somebody to play with. Nothing is said where there is nobody. */
function Crowd() {
  const [{ here, waiting }, setNow] = useState({ here: 0, waiting: 0 });
  useEffect(() => {
    const look = () => void (document.visibilityState === "visible" && call<{ here: number; waiting: number }>("GET", "/api/now").then(setNow, () => {}));
    look();
    const timer = setInterval(look, CROWD_MS);
    return () => clearInterval(timer);
  }, []);
  return <p class="crowd" role="status">{here > 0 && <span><i class="live-dot" />{fill(t.hereNow, { n: num(here) })}</span>}{waiting > 0 && <span>{fill(t.waitNow, { n: num(waiting) })}</span>}</p>;
}

/** That the code is open, once it is: the server says nothing while the repository is private. */
function OpenSource() {
  const url = useStore(source);
  useEffect(() => void loadSource(), []);
  return url && <a class="link" href={url} title={t.openSource} target="_blank" rel="noopener noreferrer"><Icon name="github" />GitHub</a>;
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
