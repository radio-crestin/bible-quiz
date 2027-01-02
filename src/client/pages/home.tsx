import { useEffect, useRef, useState } from "preact/hooks";
import { homeTitle } from "../../shared/listed";
import { isEbibliaSite } from "../../shared/limits";
import { type Text, pick } from "../../shared/text";
import { call, loadSource, me, source } from "../api";
import { Picture } from "../art";
import { OwnGame } from "../create";
import { type Chosen, choose } from "../hand";
import { InstallButton, InstallOffer } from "../install";
import { share } from "../memory";
import { pictureOf } from "../pictures";
import { newGame } from "../start";
import { useStore } from "../store";
import { TrialNote } from "../trial";
import { Icon, TopBar, useTitle } from "../ui";
import { NAME, lang, num, t } from "../words";
import { fill } from "../words-look";

/** The quizzes that the first page holds out like a hand of cards, from left to right: each has a picture that is known at once. A phone has room for the five in the middle. */
const CARDS: [subject: string, name: Text][] = [
  ["events-exodus", { ro: "Ieșirea din Egipt", en: "The exodus" }], ["people-esther", { ro: "Estera", en: "Esther" }], ["books-jonah", { ro: "Iona", en: "Jonah" }],
  ["topics-miracles-of-jesus", { ro: "Minunile Domnului Isus", en: "Miracles of Jesus" }],
  ["people-goliath", { ro: "David și Goliat", en: "David and Goliath" }], ["people-solomon", { ro: "Solomon", en: "Solomon" }], ["people-daniel", { ro: "Daniel", en: "Daniel" }],
];
const PICTURES_MS = 900;
/** How long a chosen card takes to its place (home.css). */
const MOVES_MS = 450;
/** A mouse that has moved by less, in pixels, since it chose a card only trembles. */
const TREMBLES = 8;
/** They open as in a hand (home.css), once their pictures are there, or after a moment without them. */
function Cards() {
  const [held, setHeld] = useState(typeof Image !== "undefined");
  useEffect(() => {
    if (!held) return;
    const open = () => setHeld(false), late = setTimeout(open, PICTURES_MS);
    void Promise.all(CARDS.map(([subject]) => { const picture = new Image(); picture.src = pictureOf(`rc-${subject}-1`)!; return picture.decode?.().catch(() => {}); })).then(open);
    return () => clearTimeout(late);
  }, []);
  const [up, setUp] = useState<number>(), chosen = useRef<Chosen & { at: number; x: number; y: number }>({ at: 0, x: 0, y: 0 });
  const take = (next: Chosen, x = 0, y = 0) => { const last = chosen.current; chosen.current = next.card === last.card ? { ...next, at: last.at, x: last.x, y: last.y } : { ...next, at: Date.now(), x, y }; setUp(next.card); };
  const look = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    if (e.pointerType !== "mouse") return;
    const cards = [...e.currentTarget.children], under = document.elementsFromPoint(e.clientX, e.clientY), seen = under.find((one) => one.matches(".fan a"))?.parentElement;
    const { at, x, y } = chosen.current;
    take(choose(chosen.current, { places: under.map((one) => cards.indexOf(one)).filter((i) => i >= 0), seen: seen ? cards.indexOf(seen) : undefined }, Date.now() - at > MOVES_MS, Math.hypot(e.clientX - x, e.clientY - y) > TREMBLES), e.clientX, e.clientY);
  };
  /** A click is for the chosen card, also where another one shows. */
  const press = (e: MouseEvent & { currentTarget: HTMLElement }) => {
    const link = up === undefined ? undefined : e.currentTarget.children[up]?.querySelector("a");
    if (!link || link.contains(e.target as Node)) return;
    e.preventDefault(); e.stopPropagation();
    link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey }));
  };
  return <ul class={held ? "fan held" : "fan"} aria-label={t.pickOne} onPointerMove={look} onPointerLeave={() => take({})} onClickCapture={press}>
    {CARDS.map(([subject, name], i) => {
      const id = `rc-${subject}-1`, off = i - (CARDS.length - 1) / 2; // how far from the middle
      return <li key={id} class={i === up ? "up" : undefined} style={{ "--k": off, "--far": Math.abs(off) }}><a href={`/quiz/${id}`} aria-label={pick(name, lang.value)}><Picture src={pictureOf(id)!} /><b>{pick(name, lang.value)}</b></a></li>;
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
