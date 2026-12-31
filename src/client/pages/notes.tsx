import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { LIMITS } from "../../shared/limits";
import type { Noted, NotedQuestion, Notes } from "../../worker/notes";
import { pick } from "../../shared/text";
import { Failed, call, wordsOf } from "../api";
import { ofDomain, shown } from "../domain";
import { store, useStore } from "../store";
import { Icon, Words } from "../ui";
import { lang, t } from "../words";
import { a } from "../words-admin";
import { fill } from "../words-look";
import { Listed, dayOf, useList } from "./admin";

/** The owner's own notes on the questions of one domain. A page that has questions asks for them before it shows any, so that none seems to be without. */
export const notes = store<{ site: string | null; all: Notes } | null>(null);
let turn = 0;
export async function loadNotes(site = shown()) {
  const mine = ++turn, all = await call<Notes>("GET", ofDomain("/api/admin/notes", site));
  if (mine === turn) notes.set({ site, all }); // else another domain was asked for since, or a note was written
}
async function write(site: string | null, note: { id: string; quiz?: string; said: string; was: string }) {
  const now = await call<Noted | null>("PUT", ofDomain("/api/admin/notes", site), note);
  turn++;
  if (notes.value?.site !== site) return;
  const { [note.id]: _, ...others } = notes.value.all;
  notes.set({ site, all: now ? { ...others, [note.id]: now } : others });
}

/** What the owner noted about this question, and where they write it. `quiz`: the one it is read in. */
export function OwnNote({ id, quiz }: { id: string; quiz?: string }) {
  const now = useStore(notes), kept = now?.all[id], was = kept?.said ?? "";
  const [site] = useState(now?.site ?? null);
  const [text, setText] = useState<string | null>(null); // while it is written
  const [gone, setGone] = useState(""); // what the note said that was just deleted
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const field = useRef<HTMLTextAreaElement>(null), first = useRef<HTMLButtonElement>(null);

  const save = async (said: string) => {
    if (busy) return false;
    setBusy(true);
    setFailed("");
    try {
      await write(site, { id, quiz, said, was });
      setText(null);
      return true;
    } catch (e) {
      const changed = e instanceof Failed && e.fault === "changed";
      if (changed) await loadNotes(site).catch(() => {});
      const there = notes.value?.all[id]?.said;
      setFailed(!changed ? wordsOf(e) : there ? fill(a.noteMoved, { said: there }) : a.noteMovedGone);
      return false;
    } finally {
      setBusy(false);
    }
  };
  // Another button may take the question away while its note is written, as "Use the proposal" does: what is there by then is kept.
  const left = useRef<() => void>(() => {});
  left.current = () => text?.trim() && text.trim() !== was && !busy && void write(site, { id, quiz, said: text.trim(), was }).catch(() => {});
  useEffect(() => () => left.current(), []);
  const open = () => {
    setGone("");
    setFailed("");
    setText(was);
  };
  const writing = text !== null;
  // At once, before the next picture: what is typed right after the press goes in, too.
  useLayoutEffect(() => void (writing && (field.current?.focus(), field.current?.setSelectionRange(was.length, was.length))), [writing]);
  const closed = () => requestAnimationFrame(() => first.current?.focus());

  const trouble = failed && <p class="error" role="alert">{failed}</p>;
  if (text !== null) return (
    <form class="own-note" onSubmit={(e) => (e.preventDefault(), void save(text.trim()).then((done) => done && closed()))}>
      <label><span><Icon name="pencil" />{a.note}</span><textarea ref={field} rows={3} maxLength={LIMITS.note} value={text} aria-describedby={`seen-${id}`} onInput={(e) => setText(e.currentTarget.value)} /></label>
      <small id={`seen-${id}`}>{a.noteSeen}</small>
      {trouble}
      <div class="row end">
        <button type="button" class="btn small quiet" disabled={busy} onClick={() => (setText(null), setFailed(""), closed())}>{t.cancel}</button>
        <button type="submit" class="btn small" disabled={busy || (!text.trim() && !was)}>{a.save}</button>
      </div>
    </form>
  );
  if (!kept) return (
    <div class="no-note">
      {gone && <p role="status">{a.noteGone} <button type="button" class="link" disabled={busy} onClick={() => void save(gone).then((done) => done && (setGone(""), closed()))}>{a.undo}</button></p>}
      {trouble}
      <button ref={first} type="button" class="link" onClick={open}><Icon name="plus" />{a.addNote}</button>
    </div>
  );
  return (
    <section class="own-note" aria-label={a.note}>
      <header><span><Icon name="pencil" />{a.note}</span><small>{dayOf(kept.at)}</small></header>
      <p>{was}</p>
      {trouble}
      <div>
        <button ref={first} type="button" class="link" disabled={busy} onClick={open}>{a.changeNote}</button>
        <button type="button" class="link" disabled={busy} onClick={() => void save("").then((done) => done && (setGone(was), closed()))}>{a.deleteNote}</button>
      </div>
    </section>
  );
}

/** Where a question stands in the page of its quiz. */
export const placeOf = (question: string) => `q-${question}`;
/** Every question with a note, the last written first. */
export function WithNotes() {
  const found = useList<NotedQuestion>("/api/admin/notes/list", "");
  return (
    <Listed of={found} none={a.noNotes}>
      {({ id, question, quiz }) => (
        <li key={id} class="noted">
          <span>
            <strong>{question ? <Words of={question.text} /> : a.questionGone}</strong>
            <small>{quiz ? <>{a.inQuiz} <a href={`${ofDomain(`/admin/quizzes/${quiz.id}`)}#${placeOf(id)}`}>{pick(quiz.title, lang.value) || a.untitled}</a></> : question && a.questionGone}</small>
          </span>
          <OwnNote id={id} quiz={quiz?.id} />
        </li>
      )}
    </Listed>
  );
}
