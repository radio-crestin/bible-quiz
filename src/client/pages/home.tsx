import { useEffect, useState } from "preact/hooks";
import { homeTitle, inList } from "../../shared/listed";
import { isEbibliaSite } from "../../shared/limits";
import { type Text, pick } from "../../shared/text";
import { call, loadSource, me, source } from "../api";
import { Logo, Picture } from "../art";
import { OwnGame } from "../create";
import { InstallButton, InstallOffer } from "../install";
import { share } from "../memory";
import { pictureOf } from "../pictures";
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
const Cards = () => (
  <ul class="fan" aria-label={t.pickOne}>
    {CARDS.map(([subject, name], i) => {
      const id = `rc-${subject}-1`, off = i - (CARDS.length - 1) / 2; // how far from the middle
      return <li key={id} style={{ "--k": off, "--far": Math.abs(off) }}><a href={`/quiz/${id}`} aria-label={pick(name, lang.value)}><Picture src={pictureOf(id)!} /><b>{pick(name, lang.value)}</b></a></li>;
    })}
  </ul>
);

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
          <div class="play-now"><a class="btn huge" href="/play">{t.startGame}</a></div>
          <OwnGame />
          <Crowd />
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
  return url && <a class="link code-link" href={url} target="_blank" rel="noopener noreferrer"><Icon name="github" />{t.openSource}</a>;
}
