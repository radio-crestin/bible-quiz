import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { type Place, isMeant, nameOf } from "../shared/bible";
import { readingMs } from "../shared/reading";
import { chapterOf } from "./bible";
import { largest, partsOf } from "./fit";
import { Icon } from "./ui";
import { lang, t } from "./words";
import { whole } from "./words-look";

const [LARGE, SMALL, LEAST] = [5.4, 3, 2.2]; // in hundredths of the screen's width. Below the second one nobody at the back reads it: then it goes in parts, and only a single verse too long for the screen is smaller
const ALOUD = 1.5; // read aloud, words take longer
type Verse = [n: number, words: string];

/** The verses that are meant, in all the chapters they are in; without any, the whole chapter. */
async function versesOf(place: Place, language: string): Promise<{ verses: Verse[]; source: string }> {
  const last = Math.min(place.chapter + 3, Math.max(place.chapter, ...place.verses.map(([, to]) => to[0])));
  const chapters = await Promise.all(Array.from({ length: last - place.chapter + 1 }, (_, i) => chapterOf(`${language}/${place.book + 1}/${place.chapter + i}`)));
  return { source: chapters[0]!.source, verses: chapters.flatMap(({ verses }, i) => verses.filter(([n]) => !place.verses.length || isMeant(place, place.chapter + i, n)).map(([n, words]) => [n, words || t.leftOut] as Verse)) };
}

/** The big screen: the verse that the host has open, alone and as large as it can be. A long passage is shown in parts, which turn at the pace of somebody who reads aloud. */
export function WallVerse({ place }: { place: Place }) {
  const language = lang.value;
  const [text, setText] = useState<Awaited<ReturnType<typeof versesOf>> | null>(null);
  const [tries, setTries] = useState(0);
  const [plan, setPlan] = useState<{ size: number; starts: number[] } | null>(null);
  const [part, setPart] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let left = false, again: ReturnType<typeof setTimeout> | undefined;
    versesOf(place, language).then((all) => left || (setText(all), setPlan(null), setPart(0)), () => left || (again = setTimeout(() => setTries((n) => n + 1), 3000)));
    return () => ((left = true), clearTimeout(again));
  }, [language, tries]);
  useEffect(() => {
    const anew = () => (setPlan(null), setPart(0));
    addEventListener("resize", anew);
    void document.fonts?.ready.then(anew); // measured with another font, it would not fit
    return () => removeEventListener("resize", anew);
  }, []);
  useLayoutEffect(() => {
    const all = box.current;
    if (!all || !text) return;
    const set = (size: number) => all.style.setProperty("--size", String(size)), fits = () => all.scrollHeight <= all.clientHeight;
    if (plan) return void largest((k) => set(plan.size * k), fits, plan.size > SMALL ? 1 : LEAST / SMALL); // one verse may be longer than the screen
    const size = LARGE * largest((k) => set(LARGE * k), fits, SMALL / LARGE);
    const each = [...all.children] as HTMLElement[], gap = each[1] ? each[1].offsetTop - each[0]!.offsetTop - each[0]!.offsetHeight : 0;
    setPlan({ size, starts: fits() ? [0] : partsOf(each.map((p) => p.offsetHeight), all.clientHeight, gap) });
  }, [text, plan, part]);
  const { starts } = plan ?? { starts: [0] }, shown = !text ? [] : plan ? text.verses.slice(starts[part], starts[part + 1]) : text.verses;
  useEffect(() => {
    if (starts.length < 2) return;
    const words = shown.map(([, words]) => words).join(" ");
    const turn = setTimeout(() => setPart((part + 1) % starts.length), Math.max(6000, ALOUD * readingMs([{ ro: words, en: words }])));
    return () => clearTimeout(turn);
  }, [plan, part]);
  if (!text) return null; // the answer stays until it is here
  return (
    <section class={`wall-verse land ${text.verses.length === 1 ? "alone" : ""}`} aria-label={t.bible} lang={language}>
      <h1><Icon name="book" />{whole(nameOf(place, language))}{starts.length > 1 && <span>{part + 1}/{starts.length}</span>}</h1>
      <div ref={box} class="verse-words" style={{ visibility: plan ? undefined : "hidden" }}>{shown.map(([n, words], i) => <p key={`${starts[part]}-${i}`}>{text.verses.length > 1 && <b>{n}</b>}{words}</p>)}</div>
      <p class="verse-source">{text.source}</p>
    </section>
  );
}
