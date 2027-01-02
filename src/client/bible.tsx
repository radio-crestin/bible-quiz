import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { BOOKS, type Place, chaptersIn, isMeant, nameOf, placesInWhy, placesOf } from "../shared/bible";
import type { View } from "../shared/protocol";
import { type Text, pick } from "../shared/text";
import type { Chapter } from "../worker/chapters";
import { call, wordsOf } from "./api";
import { type Live, useHeld, useLeft } from "./live";
import { store, useStore } from "./store";
import { Dialog, Icon, Loading, Words } from "./ui";
import { lang, t } from "./words";
import { fill, whole } from "./words-look";

/** What is being read: the places of a verse that was pressed, or nothing. */
export const reading = store<Place[] | null>(null);

const said = (text?: Text) => (text ? pick(text, lang.value) : "");
/** The verse of a question, a button that opens it; the bare words where they name no verse. A question without one has the verse that its explanation is. */
export function Verse({ slide }: { slide: NonNullable<View["slide"]> }) {
  const lent = !said(slide.reference), places = lent ? placesInWhy(said(slide.explanation), "") : placesOf(said(slide.reference));
  const of: Text = lent ? { ro: places.map((p) => nameOf(p, "ro")).join("; "), en: places.map((p) => nameOf(p, "en")).join("; ") } : slide.reference!;
  if (!places.length) return lent ? null : <Words of={of} />;
  return <button type="button" class="verse-key" aria-haspopup="dialog" title={t.readBible} aria-label={`${said(of)}: ${t.readBible}`} onClick={() => reading.set(places)}><Icon name="book" /><Words of={of} /><Icon name="next" /></button>;
}
/** An explanation. One that is a verse opens it, by a press on its words or on the button after them; any other is only read. */
export function Why({ slide, class: look, children }: { slide: NonNullable<View["slide"]>; class?: string; children?: ComponentChildren }) {
  const places = placesInWhy(said(slide.explanation), said(slide.reference));
  const words = <Words of={slide.explanation!} />;
  if (!places.length) return <p class={look}>{children}{words}</p>;
  const open = () => getSelection()?.isCollapsed !== false && reading.set(places); // somebody may be copying it
  return (
    <>
      <p class={`${look ?? ""} opens`} onClick={open}>{children}{words}</p>
      <button type="button" class="verse-key" aria-haspopup="dialog" onClick={() => reading.set(places)}><Icon name="book" />{t.readBible}<Icon name="next" /></button>
    </>
  );
}

/** Chapters that were opened once open again at once. */
const kept = new Map<string, Promise<Chapter>>();
export const chapterOf = (at: string) => {
  const asked = kept.get(at) ?? call<Chapter>("GET", `/api/bible/${at}`);
  kept.set(at, asked);
  asked.catch(() => kept.delete(at));
  return asked;
};

/** Whether something new has come that a window over the game would hide: a question, a slide to read, or this player's turn on the map of a battle. */
export const comesAnew = ({ phase, battle }: Pick<View, "phase" | "battle">) => phase === "ready" || phase === "open" || phase === "info" || battle?.pick?.from !== undefined;
/**
 * The window with the verse, over the game: first alone, then in its chapter for whoever asks for the context. It steps aside when something new comes.
 * `say`: of whoever leads, whose verse everyone sees, each in their own language; it closes with theirs. Anybody else may close it before, on their own page alone. `busy`: another window is open here, and theirs waits for it.
 */
export function Reading({ view, say, live = true, busy }: { view: View; say?: Live["say"]; live?: boolean; busy?: boolean }) {
  const places = useStore(reading);
  const isNew = comesAnew(view);
  useEffect(() => void (isNew && reading.set(null)), [isNew, view.index]);
  useEffect(() => () => reading.set(null), []);
  // Opened as the one who leads. Whoever only comes to lead while they read has shown nobody anything.
  const opened = useRef<{ places: typeof places; leads: boolean }>({ places: null, leads: false });
  if (opened.current.places !== places) opened.current = { places, leads: Boolean(places && say) };
  const own = opened.current.leads;
  const held = useHeld(view), { verse } = view, nameIt = (place: Place) => `${view.index} ${JSON.stringify(place)}`;
  const said = useRef(""), [passed, setPassed] = useState(""); // what this page told the others, and what was closed here while they still have it open
  const theirs = verse && !isNew && !held && nameIt(verse) !== passed ? verse : undefined;
  // Closed for everyone, maybe on another device of whoever leads. After a lost line that is not known: then the page that has it open says it again.
  const had = useRef(false);
  useEffect(() => {
    if (live && !verse && had.current) {
      setPassed("");
      if (own) reading.set(null);
    }
    had.current = live && Boolean(verse);
  }, [live, !verse]);
  const shown = (own && places) || (theirs && !busy ? [theirs] : places);
  if (!shown || isNew) return null;
  const close = () => {
    setPassed(own ? said.current : verse ? nameIt(verse) : "");
    if (!own && theirs) say?.({ t: "read", place: null });
    reading.set(null);
  };
  const tell = own && say && live ? (place: Place | null) => (place && (said.current = nameIt(place)), say({ t: "read", place })) : undefined;
  return <Dialog onClose={close} label={t.bible}><Pages key={JSON.stringify(shown)} places={shown} view={view} onPlace={tell} /></Dialog>;
}

/** The chapters of a book from one to another, as they are asked for together. */
export const chaptersOf = (language: string, book: number, from: number, to: number) => Promise.all(Array.from({ length: to - from + 1 }, (_, i) => chapterOf(`${language}/${book + 1}/${from + i}`)));
/** The last chapter that has some of the verses that are meant: rarely another than the first, and never far. */
export const lastOf = (place: Place) => Math.min(place.chapter + 3, Math.max(place.chapter, ...place.verses.map(([, to]) => to[0])));

function Pages({ places, view, onPlace }: { places: Place[]; view: View; onPlace?: (place: Place | null) => void }) {
  const [place, setPlace] = useState(places[0]!);
  const tell = useRef(onPlace);
  tell.current = onPlace;
  useEffect(() => tell.current?.(place), [place, Boolean(onPlace)]); // again once a lost line is back
  useEffect(() => () => tell.current?.(null), []);
  const [chapter, setChapter] = useState(place.chapter);
  const [around, setAround] = useState(false); // the chapter around the verse, once somebody asks for it
  const [got, setGot] = useState<{ at: string; chapters: Chapter[] } | null>(null);
  const [failed, setFailed] = useState("");
  const [tries, setTries] = useState(0);
  const { book } = place, language = lang.value, name = BOOKS[book]![language === "ro" ? 0 : 1];
  const box = useRef<HTMLDivElement>(null);
  const names = place.verses.length > 0, to = names && !around ? lastOf(place) : chapter;
  const at = `${language} ${book} ${chapter}-${to}`, text = got?.at === at ? got.chapters : null;
  useEffect(() => {
    let left = false;
    setFailed("");
    chaptersOf(language, book, chapter, to).then((chapters) => left || setGot({ at, chapters }), (e) => left || setFailed(wordsOf(e)));
    return () => void (left = true);
  }, [at, tries]);
  const lines = text?.flatMap(({ verses }, i) => verses.map(([n, words]) => ({ n, words, chapter: chapter + i, meant: isMeant(place, chapter + i, n) }))) ?? [];
  const meant = lines.filter((line) => line.meant);
  const alone = names && !around && (!text || meant.length > 0); // a verse that its chapter doesn't have: then the chapter is there, and never an empty window
  // The verse comes a little below the top, with what is before it above; without one the chapter begins at its beginning.
  useLayoutEffect(() => {
    const all = box.current!, verse = alone ? null : all.querySelector<HTMLElement>(".meant");
    all.scrollTop = verse ? verse.offsetTop - Math.max(0, Math.min(all.clientHeight * 0.3, (all.clientHeight - verse.offsetHeight) / 2)) : 0;
  }, [text, place, alone]);
  const go = (next: number) => (setAround(true), setChapter(next), box.current!.focus({ preventScroll: true }));
  const turn = (next: number, icon: "back" | "next") => next > 0 && next <= chaptersIn(book) && (
    <button type="button" class={`btn small quiet turn-page ${icon}`} aria-label={`${t.chapter} ${next}`} onClick={() => go(next)}>{icon === "back" && <Icon name="back" />}{name} {next}{icon === "next" && <Icon name="next" />}</button>
  );
  const title = alone ? whole(nameOf(place, language)) : `${name} ${chapter}`, several = place.verses.length > 1 || place.verses.some(([from, to]) => String(from) !== String(to));
  return (
    <div class={`bible ${alone ? "alone" : ""}`}>
      <header>
        <h2>{title}</h2>
        <NextIn view={view} />
        {(places.length > 1 || chapter !== place.chapter) && (
          <div class="places" role="group" aria-label={t.reference}>
            {places.map((p) => <button key={nameOf(p, "en")} type="button" aria-pressed={p === place && chapter === p.chapter} onClick={() => (setPlace(p), setChapter(p.chapter))}>{whole(nameOf(p, language))}</button>)}
          </div>
        )}
      </header>
      <div ref={box} class="bible-text" tabIndex={0} role="region" aria-label={title} lang={language}>
        {failed ? <div class="nothing"><p class="error" role="alert">{failed}</p><button type="button" class="btn small" onClick={() => setTries(tries + 1)}>{t.again}</button></div> : !text ? <Loading /> : (
          <>
            {!alone && turn(chapter - 1, "back")}
            {alone ? meant.map((line) => <p key={`${line.chapter} ${line.n}`} class="meant">{several && <><b>{line.chapter === place.chapter ? "" : `${line.chapter}:`}{line.n}</b> </>}{line.words || <i>{t.leftOut}</i>}</p>)
              : lines.map(({ n, words, meant }) => { const line = <><b>{n}</b> {words || <i>{t.leftOut}</i>}</>; return (words || meant) && <p key={n} class={meant ? "meant" : undefined}>{meant ? <mark>{line}</mark> : line}</p>; })}
            {!alone && turn(chapter + 1, "next")}
            <p class="fine">{text[0]!.source}</p>
          </>
        )}
      </div>
      {names && (alone || meant.length > 0 || around) && <footer><button type="button" class="btn small quiet" onClick={() => (setAround(alone), setChapter(place.chapter))}><Icon name="book" />{alone ? t.showContext : several ? t.onlyVerses : t.onlyVerse}</button></footer>}
    </div>
  );
}

/** With others the game goes on meanwhile: how long there is to read; or it waits, as whoever leads has it open for everyone. Alone it waits, and at the end nothing comes any more. */
function NextIn({ view }: { view: View }) {
  const { movesAt = 0 } = view, left = useLeft(movesAt);
  if (view.verse && view.players + (view.screens ?? 0) > (view.me ? 1 : 0)) return <p class="next-in">{t.allRead}</p>;
  if (view.way === "alone" || (view.phase !== "reveal" && view.phase !== "board") || (!movesAt && !view.held)) return null;
  return <p class="next-in">{view.held ? t.isPaused : fill(t.goesOnIn, { n: Math.ceil(left / 1000) })}</p>;
}
