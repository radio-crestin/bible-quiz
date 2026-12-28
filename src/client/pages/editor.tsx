import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { type Problem, quizProblems, slideProblems } from "../../shared/check";
import { LIMITS } from "../../shared/limits";
import type { Question, Quiz, Slide } from "../../shared/quiz";
import { type Lang, type Text, filled, pick } from "../../shared/text";
import { Failed, type QuizFull, me, quizzes, startGame, wordsOf } from "../api";
import { Shape, TILES } from "../art";
import { choose, download, newInfo, newQuestion } from "../files";
import { go } from "../route";
import { useStore } from "../store";
import { Ask, Dialog, Icon, LanguageButton, Loading, Notice, SoundButton, TopBar } from "../ui";
import { onToolChange } from "../webmcp";
import { counted, lang, t } from "../words";
import { Login } from "./account";

export const problemWords = (p: Problem) => ({ title: t.problemTitle, empty: t.problemEmpty, text: t.problemText, options: t.problemOptions, correct: t.problemCorrect })[p];
type State = "saved" | "saving" | "dirty" | "changed" | "failed";

export function Editor({ id }: { id: string }) {
  const who = useStore(me);
  const [loaded, setLoaded] = useState<QuizFull | null>(null);
  const [failed, setFailed] = useState("");
  const load = () => (setFailed(""), quizzes.get(id).then(setLoaded, (e) => setFailed(wordsOf(e))));
  useEffect(() => void (who && load()), [id, who?.id]);
  if (who === null) return <Login stay />;
  if (failed) return <Notice title={failed}><a class="btn sapphire big" href="/panel">{t.panel}</a></Notice>;
  if (!loaded) return <><TopBar account={false} /><Loading /></>;
  if (!loaded.mine)
    return (
      <Notice title={t.readOnlyTitle}>
        <button type="button" class="btn emerald big" onClick={() => quizzes.create(loaded.quiz).then((q) => go(`/panel/${q.id}`, { replace: true }), (e) => setFailed(wordsOf(e)))}><Icon name="copy" />{t.copyToPanel}</button>
        <a class="btn quiet" href="/panel">{t.panel}</a>
      </Notice>
    );
  return <Desk key={`${loaded.id}-${loaded.version}`} first={loaded} reload={load} />;
}

/** Everything typed is kept by itself, a moment later. */
function useSaved(first: QuizFull) {
  const [quiz, setQuiz] = useState(first.quiz);
  const [state, setState] = useState<State>("saved");
  const [why, setWhy] = useState("");
  const now = useRef({ quiz, version: first.version, kept: quiz, busy: null as Promise<void> | null }).current;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const save = async (): Promise<void> => {
    clearTimeout(timer.current);
    if (now.busy) {
      await now.busy.catch(() => {});
      return save();
    }
    const sent = now.quiz;
    if (sent === now.kept) return;
    setState("saving");
    now.busy = quizzes.save(first.id, now.version, sent).then(
      ({ version }) => {
        Object.assign(now, { version, kept: sent });
        setState(now.quiz === sent ? "saved" : "dirty");
      },
      (e) => {
        setWhy(wordsOf(e));
        setState(e instanceof Failed && e.fault === "changed" ? "changed" : "failed");
        throw e;
      },
    );
    try {
      await now.busy;
    } finally {
      now.busy = null;
    }
  };
  const change = (next: Quiz) => {
    now.quiz = next;
    setQuiz(next);
    setState("dirty");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => save().catch(() => {}), 900);
  };
  /** Into the public list or out of it: in its turn, as this too makes a new version. */
  const publish = async (on: boolean) => {
    await save();
    let is = !on;
    now.busy = quizzes.publish(first.id, on).then((q) => void ([now.version, is] = [q.version, q.public]));
    try {
      await now.busy;
    } finally {
      now.busy = null;
    }
    return is;
  };
  useEffect(() => {
    const stay = (e: BeforeUnloadEvent) => now.quiz !== now.kept && e.preventDefault();
    const kept = () => removeEventListener("beforeunload", stay);
    // Left without a connection: it goes on trying from any other page of the site, so nothing typed is lost.
    const keep = () => save().then(kept, (e) => (e instanceof Failed && ["offline", "server", "slow"].includes(e.fault) ? void setTimeout(keep, 3000) : kept()));
    addEventListener("beforeunload", stay);
    return () => void keep();
  }, []);
  return { quiz, change, save, publish, state, why, clean: () => now.quiz === now.kept, version: () => now.version };
}

function Desk({ first, reload }: { first: QuizFull; reload: () => void }) {
  const who = useStore(me)!;
  const { quiz, change, save, publish, state, why, clean, version } = useSaved(first);
  const [at, setAt] = useState<number | null>(first.quiz.slides.length ? 0 : null); // null: about the quiz
  const [lg, setLg] = useState<Lang>(lang.value);
  const [isPublic, setPublic] = useState(first.public);
  const [asking, setAsking] = useState<unknown>(null);
  const [showProblems, setShowProblems] = useState(location.search === "?check");
  const [failed, setFailed] = useState("");
  const [gone, setGone] = useState<{ slide: Slide; at: number } | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const strip = useRef<HTMLOListElement>(null);
  const problems = quizProblems(quiz);
  const slide = at === null ? null : quiz.slides[at];

  useEffect(() => {
    // Changed elsewhere meanwhile, by Claude for one: shown as soon as the person looks here again.
    const look = () => document.visibilityState === "visible" && clean() && quizzes.get(first.id).then((q) => clean() && q.version !== version() && reload(), () => {});
    document.addEventListener("visibilitychange", look);
    const stop = onToolChange(look);
    return () => (document.removeEventListener("visibilitychange", look), stop());
  }, []);
  useEffect(() => {
    if (!gone) return;
    const timer = setTimeout(() => setGone(null), 8000);
    return () => clearTimeout(timer);
  }, [gone]);
  useEffect(() => strip.current?.querySelector("[aria-current=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" }), [at]);

  const setSlides = (slides: Slide[], next: number | null) => (change({ ...quiz, slides }), setAt(next));
  const put = (part: Partial<Slide>) => at !== null && change({ ...quiz, slides: quiz.slides.map((s, i) => (i === at ? ({ ...s, ...part } as Slide) : s)) });
  const add = (s: Slide) => {
    const next = at === null ? quiz.slides.length : at + 1;
    setSlides(quiz.slides.toSpliced(next, 0, s), next);
  };
  const move = (from: number, to: number) => to >= 0 && to < quiz.slides.length && setSlides(quiz.slides.toSpliced(from, 1).toSpliced(to, 0, quiz.slides[from]!), to);
  const removeSlide = (i: number) => {
    setGone({ slide: quiz.slides[i]!, at: i });
    const slides = quiz.slides.toSpliced(i, 1);
    setSlides(slides, slides.length ? Math.min(i, slides.length - 1) : null);
  };
  const act = async (what: () => Promise<unknown>) => {
    setFailed("");
    try {
      await what();
    } catch (e) {
      setFailed(wordsOf(e));
    }
  };
  const start = () => act(async () => {
    if (problems.length) return setShowProblems(true);
    await save();
    await startGame(first.id);
  });
  const full = quiz.slides.length >= LIMITS.slides;
  const status = { saved: t.saved, saving: t.saving, dirty: t.saving, changed: t.notSaved, failed: t.notSaved }[state];

  return (
    <div class="editor">
      <header class="editor-top">
        <a href="/panel" class="btn small quiet" aria-label={t.panel}><Icon name="back" /><span>{t.panel}</span></a>
        <span class={`status ${state}`} role="status">{state === "saved" && <Icon name="check" />}{status}</span>
        <button type="button" class="btn small quiet" aria-label={t.download} onClick={() => download(quiz)}><Icon name="download" /><span>{t.download}</span></button>
        <button type="button" class="btn small quiet" aria-label={t.importHere} onClick={() => act(async () => { const file = await choose(); if (file !== null) setAsking(file); })}><Icon name="upload" /><span>{t.importHere}</span></button>
        <LanguageButton /><SoundButton />
        <button type="button" class="btn emerald editor-start" onClick={start}><Icon name="play" />{t.nextStart}</button>
      </header>

      <nav class="strip" aria-label={t.slides}>
        <button type="button" class="strip-item about" aria-current={at === null} onClick={() => setAt(null)}>
          <strong>{pick(quiz.title, lang.value) || t.untitled}</strong><small>{t.about}</small>{problems.some((p) => p.problem === "title") && <Mark />}
        </button>
        <ol ref={strip}>
          {quiz.slides.map((s, i) => (
            <li key={i} draggable class={dragged === i ? "dragged" : ""} onDragStart={(e) => (e.dataTransfer!.setData("text/plain", ""), setDragged(i))} onDragEnd={() => setDragged(null)}
              onDragOver={(e) => dragged !== null && e.preventDefault()} onDrop={(e) => (e.preventDefault(), dragged !== null && dragged !== i && move(dragged, i), setDragged(null))}>
              <button type="button" class="strip-item" aria-current={at === i} onClick={() => setAt(i)}>
                <b>{i + 1}</b><span>{pick(s.text, lang.value) || (s.type === "info" ? t.addInfo : t.addQuestion)}</span>
                {s.type === "question" && !s.showText && <i title={t.readAloud}><Icon name="ear" /></i>}{slideProblems(s).length > 0 && <Mark />}
              </button>
            </li>
          ))}
        </ol>
        <div class="strip-add">
          <button type="button" disabled={full} onClick={() => add(newQuestion())}><Icon name="plus" />{t.addQuestion}</button>
          <button type="button" disabled={full} onClick={() => add(newInfo())}><Icon name="plus" />{t.addInfo}</button>
        </div>
      </nav>

      <main class="desk">
        {state === "changed" && <p class="banner"><span><b>{t.changedTitle}.</b> {t.changedBody}</span><button type="button" class="btn small sapphire" onClick={reload}>{t.load}</button></p>}
        {state === "failed" && <p class="banner"><span>{why}</span><button type="button" class="btn small sapphire" onClick={() => save().catch(() => {})}>{t.again}</button></p>}
        {failed && <p class="error" role="alert">{failed}</p>}
        <div class="desk-top">
          <LanguageTabs lg={lg} of={slide ?? quiz} onPick={setLg} />
          {slide && at !== null && (
            <div class="row">
              <button type="button" class="round" title={t.up} aria-label={t.up} disabled={at === 0} onClick={() => move(at, at - 1)}><Icon name="up" /></button>
              <button type="button" class="round" title={t.down} aria-label={t.down} disabled={at === quiz.slides.length - 1} onClick={() => move(at, at + 1)}><Icon name="down" /></button>
              <button type="button" class="round" title={t.double2} aria-label={t.double2} disabled={full} onClick={() => add(slide.type === "question" ? { ...structuredClone(slide), id: crypto.randomUUID() } : structuredClone(slide))}><Icon name="copy" /></button>
              <button type="button" class="round" title={t.removeSlide} aria-label={t.removeSlide} onClick={() => removeSlide(at)}><Icon name="trash" /></button>
            </div>
          )}
        </div>
        {!slide ? (
          <About key={lg} quiz={quiz} lg={lg} change={change}>
            {who.owner && (
              <Switch on={isPublic} title={t.onPublic} hint={t.onPublicHint} onChange={(on) => act(async () => {
                if (on && problems.length) return setShowProblems(true);
                setPublic(await publish(on));
              })} />
            )}
          </About>
        ) : slide.type === "info" ? <InfoForm key={`${at}-${lg}`} slide={slide} lg={lg} put={put} /> : <QuestionForm key={`${at}-${lg}`} slide={slide} lg={lg} put={put} />}
        {slide && filled(slide.text) && slideProblems(slide).map((p) => <p key={p} class="hint"><Mark />{problemWords(p)}</p>)}
      </main>

      {gone && !full && <p class="toast" role="status">{t.slideRemoved}<button type="button" class="link" onClick={() => (setSlides(quiz.slides.toSpliced(gone.at, 0, gone.slide), gone.at), setGone(null))}>{t.undo}</button></p>}
      {asking !== null && <Ask question={t.importAsk} yes={t.replace} onClose={() => setAsking(null)} onYes={() => act(async () => {
        await save();
        await quizzes.save(first.id, version(), asking as Quiz);
        reload();
      })} />}
      {showProblems && (
        <Dialog label={t.fixFirst} onClose={() => setShowProblems(false)}>
          <h2>{t.fixFirst}</h2>
          <ul class="problems">
            {problems.map((p, i) => (
              <li key={i}><button type="button" class="btn quiet" onClick={() => (setAt(p.slide), setShowProblems(false))}>{p.slide !== null && <b>{p.slide + 1}.</b>}{problemWords(p.problem)}</button></li>
            ))}
          </ul>
          {!problems.length && <p>{t.saved}</p>}
        </Dialog>
      )}
    </div>
  );
}

const Mark = () => <span class="mark" aria-hidden="true">!</span>;

/** Something is written in the other language, but not in this one. */
function lacks(of: Slide | Quiz, l: Lang): boolean {
  const texts: Text[] = "slides" in of ? [of.title, of.description] : of.type === "info" ? [of.text, of.body] : [of.text, of.reference, ...of.options.map((o) => o.text)];
  return texts.some((x) => filled(x) && !x[l]);
}

function Field({ of, lg, max, hint, label, lines = false, onChange }: { of: Text; lg: Lang; max: number; hint: string; label: string; lines?: boolean; onChange: (text: Text) => void }) {
  const props = {
    value: of[lg], maxLength: max, lang: lg, "aria-label": label, placeholder: of[lg === "ro" ? "en" : "ro"] || hint,
    onInput: (e: { currentTarget: { value: string } }) => onChange({ ...of, [lg]: e.currentTarget.value.replace(/\s*\n\s*/g, lines ? "\n" : " ") }),
  };
  return lines ? <textarea rows={2} {...props} /> : <input {...props} />;
}

function About({ quiz, lg, change, children }: { quiz: Quiz; lg: Lang; change: (q: Quiz) => void; children?: ComponentChildren }) {
  const source = quiz.source ?? { name: "", url: "" };
  const [badUrl, setBadUrl] = useState(false);
  const setSource = (part: Partial<typeof source>) => {
    const { source: _, ...rest } = quiz;
    const next = { ...source, ...part };
    change(next.name || next.url ? { ...rest, source: next } : rest);
  };
  const setUrl = (typed: string) => {
    const url = !typed || /^https?:\/\//i.test(typed) ? typed : `https://${typed}`;
    const good = !url || (/^https?:\/\/[^\s/]+\.[^\s/]+(\/\S*)?$/i.test(url) && URL.canParse(url));
    setBadUrl(!good);
    if (good) setSource({ url });
  };
  return (
    <div class="fields">
      <label>{t.title}<Field of={quiz.title} lg={lg} max={LIMITS.title} hint={t.untitled} label={t.title} onChange={(title) => change({ ...quiz, title })} /></label>
      <label>{t.description}<Field of={quiz.description} lg={lg} max={LIMITS.question} hint={t.descriptionHint} label={t.description} lines onChange={(description) => change({ ...quiz, description })} /></label>
      <label>{t.sourceName}<input value={source.name} maxLength={120} onInput={(e) => setSource({ name: e.currentTarget.value })} /></label>
      <label>{t.sourceUrl}<input type="url" value={source.url} placeholder="https://" aria-invalid={badUrl} aria-describedby="bad-url" onChange={(e) => setUrl(e.currentTarget.value.trim())} /></label>
      <p id="bad-url" class="error" role="alert">{badUrl && t.badUrl}</p>
      <p class="fine">{counted(quiz.slides.filter((s) => s.type === "question").length, "question")}</p>
      {children}
    </div>
  );
}

function InfoForm({ slide, lg, put }: { slide: Extract<Slide, { type: "info" }>; lg: Lang; put: (part: Partial<Slide>) => void }) {
  return (
    <div class="card paper">
      <Field of={slide.text} lg={lg} max={LIMITS.question} hint={t.infoHere} label={t.infoHere} onChange={(text) => put({ text })} />
      <Field of={slide.body} lg={lg} max={LIMITS.body} hint={t.bodyHere} label={t.bodyHere} lines onChange={(body) => put({ body })} />
    </div>
  );
}

const TIMES = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240];

export function LanguageTabs({ lg, of, onPick }: { lg: Lang; of: Quiz | Slide; onPick: (lg: Lang) => void }) {
  return (
    <div class="tabs" role="group" aria-label={t.language}>
      {(["ro", "en"] as const).map((l) => (
        <button key={l} type="button" aria-pressed={lg === l} onClick={() => onPick(l)}>{l === "ro" ? "Română" : "English"}{lacks(of, l) && <i title={t.otherLanguage} aria-label={t.otherLanguage} />}</button>
      ))}
    </div>
  );
}

/** `wordsOnly`: what a question is wherever it is asked, without how one quiz asks it. */
export function QuestionForm({ slide, lg, put, wordsOnly = false }: { slide: Question; lg: Lang; put: (part: Partial<Question>) => void; wordsOnly?: boolean }) {
  const set = (n: number, part: Partial<Question["options"][number]>) => {
    const options = [0, 1, 2, 3].map((i) => slide.options[i] ?? { text: { ro: "", en: "" }, correct: false });
    put({ options: options.map((o, i) => (i === n ? { ...o, ...part } : o)) });
  };
  const right = slide.options.filter((o) => o.correct).length;
  return (
    <>
      <div class={`card paper ${slide.showText || wordsOnly ? "" : "unseen"}`}>
        <Field of={slide.text} lg={lg} max={LIMITS.question} hint={t.questionHere} label={t.questionHere} lines onChange={(text) => put({ text: { ro: text.ro.replace(/\n/g, " "), en: text.en.replace(/\n/g, " ") } })} />
      </div>
      {!wordsOnly && <Switch on={slide.showText} title={t.showText} hint={slide.showText ? t.showTextOn : t.showTextOff} onChange={(showText) => put({ showText })} />}
      <div class="options">
        {TILES.map(({ name, symbol }, n) => {
          const o = slide.options[n] ?? { text: { ro: "", en: "" }, correct: false };
          const label = `${t.option} ${n + 1}`;
          return (
            <div key={n} class={`tile ${name} ${filled(o.text) || n < 2 ? "" : "spare"}`}>
              <Shape name={symbol} />
              <Field of={o.text} lg={lg} max={LIMITS.option} hint={n < 2 ? label : `${label} ${t.optionMay}`} label={label} onChange={(text) => set(n, { text })} />
              <button type="button" class="tick" role="checkbox" aria-checked={o.correct} aria-label={`${t.markRight}: ${label}`} title={t.markRight} onClick={() => set(n, { correct: !o.correct })}><Icon name="check" /></button>
            </div>
          );
        })}
      </div>
      <p class="fine">{right > 1 ? t.manyRight : t.tickHint}</p>
      <div class="settings">
        {!wordsOnly && <><label>{t.seconds}<select value={slide.seconds} onChange={(e) => put({ seconds: Number(e.currentTarget.value) })}>{[...new Set([...TIMES, slide.seconds])].sort((a, b) => a - b).map((s) => <option key={s} value={s}>{counted(s, "second")}</option>)}</select></label>
        <label>{t.pointsFor}<select value={slide.points} onChange={(e) => put({ points: e.currentTarget.value as Question["points"] })}><option value="normal">{t.pointsNormal}</option><option value="double">{t.pointsDouble}</option><option value="none">{t.pointsNone}</option></select></label></>}
        <label>{t.reference}<Field of={slide.reference} lg={lg} max={LIMITS.title} hint={t.referenceHint} label={t.reference} onChange={(reference) => put({ reference })} /></label>
      </div>
    </>
  );
}

function Switch({ on, title, hint, onChange }: { on: boolean; title: string; hint: string; onChange: (on: boolean) => void }) {
  return (
    <button type="button" class="switch" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <i /><span><strong>{title}</strong><small>{hint}</small></span>
    </button>
  );
}
