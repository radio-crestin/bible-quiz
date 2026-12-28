import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { LIMITS } from "../shared/limits";
import type { Reportable, View } from "../shared/protocol";
import { pick } from "../shared/text";
import { Failed, call, wordsOf } from "./api";
import { dropPass, passOf } from "./live";
import { Dialog, Icon, Loading, TimeLeft, Words } from "./ui";
import { lang, t } from "./words";

/** The question on the phone right now: while it is open, then with its right answer. */
function onScreen(view: View | null): Reportable | null {
  const { slide, phase } = view ?? {};
  if ((phase !== "open" && phase !== "reveal" && phase !== "board") || slide?.type !== "question" || !slide.id) return null;
  return { id: slide.id, number: 0, text: slide.text, answer: (slide.correct ?? []).map((n) => slide.options![n]!), reference: slide.reference ?? { ro: "", en: "" }, sent: false };
}

/**
 * A player says that a question is wrong and what the answer should be: while it is open, under its right answer, and
 * after the game for any of its questions. The window never covers the next question, and what was typed waits for the end of the game.
 */
export function useReports(code: string, view: View | null, gone: boolean) {
  const [drafts, setDrafts] = useState<{ q: Reportable; words: string }[]>([]);
  const [sent, setSent] = useState<string[]>([]);
  const [about, setAbout] = useState<Reportable | null>(null);
  const [listing, setListing] = useState(false);
  const [list, setList] = useState<Reportable[] | null>(null);
  const [failed, setFailed] = useState("");
  const [kept, setKept] = useState(false);
  const pass = useRef(passOf(code, "player"));
  pass.current = passOf(code, "player") ?? pass.current;

  const load = async () => {
    setFailed("");
    try {
      setList(await call<Reportable[]>("POST", `/api/games/${code}/shown`, { id: pass.current?.id ?? "", token: pass.current?.token ?? "" }));
    } catch (e) {
      if (e instanceof Failed && e.fault === "missing") {
        if (gone) dropPass(code, "player");
        setList([]);
      } else setFailed(wordsOf(e));
    }
  };
  useEffect(() => void (gone && pass.current && load()), [gone]);

  // The next question comes: the window steps aside until the player has answered it.
  const now = onScreen(view);
  const over = gone || view?.phase === "podium" || view?.phase === "lobby";
  const busy = !over && (view?.phase === "ready" || (view?.phase === "open" && !view.me?.choice));
  const late = about !== null && busy && about.id !== now?.id;
  const wordsAbout = (q: Reportable) => drafts.find((d) => d.q.id === q.id)?.words ?? "";
  useEffect(() => {
    if (!late) return;
    if (wordsAbout(about!).trim() && !done(about!)) setKept(true);
    setAbout(null);
  }, [late]);
  useEffect(() => void (!over && setListing(false)), [over]);
  useEffect(() => {
    if (!kept) return;
    const timer = setTimeout(() => setKept(false), 5000);
    return () => clearTimeout(timer);
  }, [kept]);

  const close = () => (setAbout(null), setListing(false));
  const done = (q: Reportable) => sent.includes(q.id) || q.sent;
  const unsent = drafts.findLast((d) => d.words.trim() && !done(d.q) && d.q.id !== now?.id)?.q;
  const resume = unsent && <button type="button" class="btn small quiet" aria-label={t.reportResume} title={t.reportResume} onClick={() => setAbout(unsent)}><Icon name="pencil" /><span>{t.reportResume}</span></button>;
  // What was written in the game before this one, and not sent, is still there too.
  const all = list && [...list, ...drafts.filter((d) => d.words.trim() && !done(d.q) && !list.some((q) => q.id === d.q.id)).map((d) => d.q)];
  return {
    /** Whether there is anything to report once the game is closed. */
    some: Boolean(all?.length),
    /** Beside the time, while the player still has to answer: small, and away from the answers. */
    flag: now && (done(now)
      ? <span class="round" role="img" aria-label={t.reportedAlready} title={t.reportedAlready}><Icon name="check" /></span>
      : <button type="button" class="round" aria-label={t.report} title={t.report} onClick={() => setAbout(now)}><Icon name="flag" /></button>),
    /** Once they answered, and under the right answer. */
    button: <>{now && (done(now)
      ? <p class="reported" role="status" aria-label={t.reportThanks}><Icon name="check" /><span>{t.reportThanks}</span></p>
      : <button type="button" class="btn small quiet" aria-label={t.report} title={t.report} onClick={() => setAbout(now)}><Icon name="flag" /><span>{t.report}</span></button>)}{resume}</>,
    /** After the game. */
    buttonAfter: (
      <button type="button" class="btn small quiet" onClick={() => (setListing(true), void load())}><Icon name="flag" />{t.reportAfter}</button>
    ),
    window: (
      <>
        {kept && <p class="report-kept" role="status">{t.reportKept}</p>}
        {about && !late ? (
          <Dialog key="form" onClose={close} label={t.report}>
            <ReportForm code={code} pass={pass.current} about={now?.id === about.id ? now : about} clock={busy && <TimeLeft view={view!} />} sent={done(about)} words={wordsAbout(about)}
              onWords={(words) => setDrafts((was) => [...was.filter((d) => d.q.id !== about.id), { q: about, words }])} onSent={() => setSent((was) => [...was, about.id])}
              onBack={listing ? () => setAbout(null) : undefined} onClose={close} />
          </Dialog>
        ) : listing && over ? (
          <Dialog key="list" onClose={close} label={t.reportAfter}>
            <h2>{t.reportWhich}</h2>
            {failed ? <p class="error" role="alert">{failed}</p> : !all ? <Loading /> : !all.length ? <p>{t.reportNone}</p> : (
              <ol class="report-list">
                {all.map((q) => (
                  <li key={q.id}>
                    <button type="button" disabled={done(q)} onClick={() => setAbout(q)}>
                      <b>{q.number || "•"}</b>
                      <span>{q.text ? <Words of={q.text} /> : [t.readAloud, q.answer.map((a) => pick(a, lang.value)).join(", ")].filter(Boolean).join(": ")}
                        {done(q) ? <small>{t.reportedAlready}</small> : wordsAbout(q).trim() && <small>{t.reportUnsent}</small>}</span>
                      <Icon name={done(q) ? "check" : "next"} />
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </Dialog>
        ) : null}
      </>
    ),
  };
}

function ReportForm({ code, pass, about, clock, sent, words, onWords, onSent, onBack, onClose }: {
  code: string; pass: ReturnType<typeof passOf>; about: Reportable; clock: ComponentChildren; sent: boolean; words: string;
  onWords: (words: string) => void; onSent: () => void; onBack?: () => void; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  if (sent)
    return (
      <div class="report-done" role="status">
        <div class="sent-well"><Icon name="check" /></div>
        <h2>{t.reportThanks}</h2>
        <p>{t.reportNext}</p>
        {clock}
        <button type="button" class="btn" onClick={onBack ?? onClose} autoFocus>{onBack ? t.back : t.close}</button>
      </div>
    );
  const send = async () => {
    setBusy(true);
    setFailed("");
    try {
      await call("POST", `/api/games/${code}/reports`, { id: pass?.id ?? "", token: pass?.token ?? "", question: about.id, answer: words });
      onSent();
    } catch (e) {
      const why = e instanceof Failed ? e.fault : "";
      if (why === "sent") onSent();
      else setFailed(why === "enough" ? t.reportEnough : why === "missing" ? t.reportGone : wordsOf(e));
    }
    setBusy(false);
  };
  return (
    <form class="report" onSubmit={(e) => (e.preventDefault(), void send())}>
      <h2>{t.reportTitle}</h2>
      {clock}
      <div class="report-now">
        {about.text ? <p><Words of={about.text} /></p> : <p>{t.readAloud}</p>}
        {about.answer.length > 0 && <p><small>{t.rightAnswer}</small>{about.answer.map((a, n) => <strong key={n}><Words of={a} /></strong>)}</p>}
      </div>
      <label for="report-answer">{t.reportYours}</label>
      <textarea id="report-answer" rows={2} maxLength={LIMITS.report} required autoFocus value={words} aria-describedby="report-hint report-error"
        onInput={(e) => onWords(e.currentTarget.value)} />
      <p id="report-hint" class="fine">{t.reportHint}</p>
      <p id="report-error" class="error" role="alert">{failed}</p>
      <div class="row end">
        {onBack && <button type="button" class="btn quiet" onClick={onBack}>{t.back}</button>}
        <button type="submit" class="btn" disabled={busy || !words.trim()}>{t.send}</button>
      </div>
    </form>
  );
}
