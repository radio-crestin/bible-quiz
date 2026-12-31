import { useEffect, useRef, useState } from "preact/hooks";
import type { Problem } from "../../shared/check";
import { LIMITS } from "../../shared/limits";
import type { Quiz } from "../../shared/quiz";
import { sample } from "../../shared/sample";
import { COLUMNS, type Note } from "../../shared/table";
import { pick } from "../../shared/text";
import { type QuizFull, quizzes, wordsOf } from "../api";
import { fileName, save } from "../files";
import { type Format, type Read, Unread, fileOf, readFile } from "../sheets";
import { Dialog, Icon } from "../ui";
import { counted, lang, notRight, t } from "../words";

const FORMATS = { xlsx: "Excel", csv: "CSV", json: "JSON" } as const;
const about = (format: Format) => ({ xlsx: t.aboutXlsx, csv: t.aboutCsv, json: t.aboutJson })[format];
const say = (ro: string, en: string) => (lang.value === "ro" ? ro : en);

export function Download({ quiz, onClose }: { quiz: Quiz; onClose: () => void }) {
  return (
    <Dialog label={t.downloadTitle} onClose={onClose}>
      <h2>{t.downloadTitle}</h2>
      <p>{t.downloadHint}</p>
      <div class="formats">
        {(Object.keys(FORMATS) as Format[]).map((format) => (
          <button key={format} type="button" onClick={() => (save(fileOf(quiz, format, lang.value), `${fileName(quiz)}.${format}`), onClose())}><Icon name="download" /><span><strong>{FORMATS[format]}</strong><small>{about(format)}</small></span></button>
        ))}
      </div>
      {quiz.slides.some((s) => s.type !== "info" && s.media) && <p class="fine">{t.tablesNoMedia}</p>}
    </Dialog>
  );
}

const whyNot = (e: unknown): string => {
  if (!(e instanceof Unread)) return wordsOf(e);
  switch (e.why) {
    case "large": return say("Fișierul are peste 2 MB. Scoate pozele și foile de care nu ai nevoie.", "This file is over 2 MB. Remove pictures and any extra sheets.");
    case "unpacks": return say("Fișierul conține prea multe date, așa că nu l-am deschis. Încearcă unul mai mic.", "This file holds too much data, so we didn't open it. Try a smaller one.");
    case "old": return say("Este un fișier Excel mai vechi (.xls) sau unul cu parolă. Salvează-l ca .xlsx, fără parolă.", "This is an older Excel file (.xls), or one with a password. Save it as .xlsx, without a password.");
    case "damaged": return say("Fișierul este deteriorat sau incomplet. Salvează-l din nou.", "This file is damaged or incomplete. Save it again.");
    case "browser": return say("Browserul acesta nu poate deschide fișiere Excel. Salvează tabelul ca CSV.", "This browser can't open Excel files. Save the table as CSV.");
    case "header": return say("Nu am găsit numele coloanelor. Scrie-le pe același rând: Întrebare, Varianta 1, Varianta 2, Răspuns corect. Le găsești și în fișierul de exemplu.", "We didn't find the columns. One row must have their names: Question, Option 1, Option 2, Right answer. Start from the sample, which has them already.");
    case "json": return notRight({ path: [], code: "json" });
    default: return say("Nu este un fișier Excel, CSV sau JSON.", "This isn't an Excel, CSV or JSON file.");
  }
};

const noteWords = ({ why, what }: Note): string =>
  ({
    formula: () => say(`în „${what}” este o formulă. Scrie direct textul.`, `“${what}” holds a formula. Write the words themselves.`),
    options: () => say(`are mai mult de ${LIMITS.options} variante.`, `it has more than ${LIMITS.options} options.`),
    long: () => say(`textul din „${what}” este prea lung.`, `the text in “${what}” is too long.`),
    seconds: () => say(`timpul trebuie să fie un număr întreg de secunde, de la 5 la 240, nu „${what}”.`, `the seconds must be a whole number from 5 to 240, not “${what}”.`),
    points: () => say(`punctajul trebuie să fie un număr întreg, de la 0 la ${LIMITS.points}, nu „${what}”.`, `the points must be a whole number from 0 to ${LIMITS.points}, not “${what}”.`),
    show: () => say(`la „Arată întrebarea” înlocuiește „${what}” cu „da” sau „nu”.`, `“Show the question” takes yes or no, not “${what}”.`),
    correct: () => say(`„${what}” nu este una dintre variante. Alege răspunsul corect după import.`, `“${what}” doesn't match any of its options. Mark the right answer after the import.`),
    cut: () => say(`textul din „${what}” era prea lung, așa că l-am scurtat.`, `the text in “${what}” was too long, so we cut it short.`),
    auto: () => say(`la „Jocul merge singur” înlocuiește „${what}” cu „da” sau „nu”. Am ales „da”.`, `“The game moves on by itself” takes yes or no, not “${what}”. We left it at yes.`),
    leaderboard: () => say(`la „Clasament la câte întrebări” se scrie un număr întreg, de la 0 la ${LIMITS.slides}, nu „${what}”. Am păstrat setarea automată.`, `“Leaderboard after how many questions” takes a whole number from 0 to ${LIMITS.slides}, not “${what}”. We left it automatic.`),
    icons: () => say(`la „Iconițe pe variante” înlocuiește „${what}” cu „da” sau „nu”. Am ales „nu”.`, `“Icons on the options” takes yes or no, not “${what}”. We left it at no.`),
    link: () => say(`„${what}” nu este o adresă de internet completă, așa că nu am importat-o.`, `“${what}” isn't a full web address, so we left it out.`),
    which: () => say(`am interpretat „${what}” ca număr al variantei. Verifică răspunsul corect.`, `we took “${what}” as the option's place in the list. Check the right answer.`),
  })[why]();
const problemWords = (p: Problem) => ({ title: t.problemTitle, empty: t.problemEmpty, text: t.problemText, options: t.problemOptions, correct: t.problemCorrect, answer: t.problemAnswer, video: t.problemVideo, file: t.problemFile })[p];

interface Ready extends Read { quiz: Quiz; problems: QuizFull["problems"] }

/** One window for every kind of file: a sample of each, a place to drop yours, and what was found in it before anything is saved. */
export function Import({ replaces = false, onImport, onClose }: { replaces?: boolean; onImport: (quiz: Quiz) => Promise<unknown>; onClose: () => void }) {
  const [format, setFormat] = useState<Format>("xlsx");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const [ready, setReady] = useState<Ready | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const said = useRef<HTMLParagraphElement>(null);
  useEffect(() => void (failed && !busy && said.current?.scrollIntoView({ block: "end" })), [failed, busy]); // on a small phone it is below the rest

  const take = async (files: ArrayLike<File>) => {
    if (!files.length) return;
    setReady(null);
    setFailed("");
    if (files.length > 1) return setFailed(t.oneFile);
    setBusy(true);
    try {
      const read = await readFile(files[0]!).catch((e) => { throw e instanceof Unread ? e : new Unread("kind"); }); // a folder, for one, cannot be read
      setReady({ ...read, ...(await quizzes.check(read.quiz)) });
    } catch (e) {
      setFailed(whyNot(e));
    }
    setBusy(false);
  };
  const over = useDrop(take);

  if (ready) {
    const bring = async () => {
      setBusy(true);
      await onImport(ready.quiz).then(onClose, (e) => (setFailed(wordsOf(e)), setBusy(false)));
    };
    return (
      <Dialog label={t.importTitle} onClose={onClose}>
        <Found of={ready} />
        <div class="row end dialog-end">
          {replaces && <p><b>{t.importReplaces}</b></p>}
          <p class="error" role="alert">{failed}</p>
          <button type="button" class="btn quiet" disabled={busy} onClick={() => (setReady(null), setFailed(""))}>{t.otherFile}</button>
          <button type="button" class={`btn ${replaces ? "ruby" : ""}`} disabled={busy || !ready.quiz.slides.length} onClick={bring}><Icon name="upload" />{replaces ? t.replace : t.import}</button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog label={t.importTitle} onClose={onClose}>
      <h2>{t.importTitle}</h2>
      <div class="tabs" role="group" aria-label={t.fileKind}>
        {(Object.keys(FORMATS) as Format[]).map((f) => <button key={f} type="button" aria-pressed={format === f} onClick={() => setFormat(f)}>{FORMATS[f]}</button>)}
      </div>
      <p>{about(format)}</p>
      <button type="button" class="btn" onClick={() => save(fileOf(sample(lang.value), format, lang.value), `${t.sampleFile}.${format}`)}><Icon name="download" />{t.sample}</button>
      {format !== "json" && (
        <details class="columns">
          <summary>{t.columns}</summary>
          <dl>{COLUMNS.map((c) => <div key={c.field}><dt>{pick({ ro: c.name[0], en: c.name[1] }, lang.value)}{c.field === "option" && " 1–4"}</dt><dd>{pick({ ro: c.about[0], en: c.about[1] }, lang.value)}</dd></div>)}</dl>
        </details>
      )}
      <button type="button" class={`drop ${over ? "over" : ""}`} disabled={busy} onClick={() => input.current?.click()}>
        <Icon name="upload" /><strong>{busy ? t.reading : over ? t.dropNow : t.chooseFile}</strong><small>{t.orDrop}</small>
      </button>
      <input ref={input} type="file" hidden accept=".xlsx,.csv,.json,.ods,.tsv,.txt,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={({ currentTarget }) => (void take([...currentTarget.files!]), (currentTarget.value = ""))} />
      <p ref={said} class="error" role="alert">{failed}</p>
    </Dialog>
  );
}

/** While the window is open a file may fall anywhere: beside the area too it is taken, and the browser stays on the page. */
function useDrop(take: (files: ArrayLike<File>) => void): boolean {
  const [over, setOver] = useState(false);
  const now = useRef(take);
  now.current = take;
  useEffect(() => {
    let off: ReturnType<typeof setTimeout> | undefined;
    const drag = (e: DragEvent) => {
      e.preventDefault();
      if (!e.dataTransfer?.types.includes("Files")) return;
      setOver(true);
      clearTimeout(off);
      off = setTimeout(() => setOver(false), 200); // it comes again and again while the file is held here
    };
    const drop = (e: DragEvent) => {
      e.preventDefault();
      clearTimeout(off);
      setOver(false);
      now.current([...(e.dataTransfer?.files ?? [])]);
    };
    addEventListener("dragover", drag);
    addEventListener("drop", drop);
    return () => {
      clearTimeout(off);
      removeEventListener("dragover", drag);
      removeEventListener("drop", drop);
    };
  }, []);
  return over;
}

function Found({ of: { quiz, problems, found, lost } }: { of: Ready }) {
  const questions = quiz.slides.filter((s) => s.type === "question").length;
  const texts = quiz.slides.length - questions;
  const row = (n: number) => `${say("Rândul", "Row")} ${n}`;
  const out = found?.notes.filter((n) => n.out) ?? [];
  // What is still to finish, unless something more exact was said about that row already.
  const look = [
    ...(found?.notes.filter((n) => !n.out) ?? []).map((n) => ({ at: found!.rows.indexOf(n.row), where: row(n.row), what: noteWords(n) })),
    ...problems.flatMap(({ slide, problem }) => (slide === null || (problem === "correct" && found?.notes.some((n) => n.why === "correct" && n.row === found.rows[slide])) ? [] : [{ at: slide, where: found ? row(found.rows[slide]!) : `Slide ${slide + 1}`, what: problemWords(problem) }])),
  ].sort((a, b) => a.at - b.at);
  const list = (title: string, items: { where: string; what: string }[], look: string) => items.length > 0 && (
    <section class={`said ${look}`}><h3>{title}</h3><ul>{items.map((x, i) => <li key={i}><b>{x.where}:</b> {x.what}</li>)}</ul></section>
  );
  return (
    <>
      <h2>{pick(quiz.title, lang.value) || t.untitled}</h2>
      <p>{t.foundIt} <b>{counted(questions, "question")}</b>{texts > 0 && ` ${say("și", "and")} ${counted(texts, "textSlide")}`}.{found && found.empty > 0 && ` ${counted(found.empty, "emptyRow")}.`}</p>
      {found && found.more > 0 && <p><b>{say(`Un concurs are cel mult ${LIMITS.slides} de slide-uri: ${found.more === 1 ? "ultimul nu se importă" : `ultimele ${found.more} nu se importă`}.`, `A quiz has ${LIMITS.slides} slides at most: the last ${found.more === 1 ? "one" : found.more} won't be imported.`)}</b></p>}
      {lost && <p><b>{t.lettersLost}</b></p>}
      {list(t.staysOut, out.map((n) => ({ where: row(n.row), what: noteWords(n) })), "out")}
      {list(t.toLookAt, look, "look")}
      <ol class="found">
        {quiz.slides.map((s, i) => (
          <li key={i}>
            <strong>{pick(s.text, lang.value) || "…"}</strong>
            <span>{s.type === "video" ? t.textFilm : s.type === "info" ? pick(s.body, lang.value) : s.options.map((o, n) => <span key={n} class={o.correct ? "right" : ""}>{o.correct && <Icon name="check" />}{pick(o.text, lang.value)}</span>)}</span>
          </li>
        ))}
      </ol>
    </>
  );
}
