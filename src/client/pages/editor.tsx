import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { type Problem, isBlank, isEmpty, quizProblems, slideProblems } from "../../shared/check";
import { secondsFor } from "../../shared/reading";
import { LIMITS, USUAL_POINTS, whole } from "../../shared/limits";
import type { Question, Quiz, Slide } from "../../shared/quiz";
import { type Lang, type Text, filled, pick } from "../../shared/text";
import { Failed, type QuizFull, me, quizzes, siteFacts, wordsOf } from "../api";
import { OptionIcon, TILES, icons } from "../art";
import { Source, namesSources } from "../find";
import { type FileWindows, fileWindows, newInfo, newQuestion, newVideo } from "../files";
import { MediaBox } from "../media";
import { COMING, type Upload, askStandings, notes, replaced as before, standings, uploadOf, whyFailed } from "../uploads";
import { StartDialog } from "../start";
import { HowToAnswer, RightAnswers } from "../typed";
import { shareQuiz } from "../link";
import { MakePublic, Stands, WhyNot, justSaved } from "../share";
import { back, go, useHold } from "../route";
import { media, useStore } from "../store";
import { WarmList } from "../warm-list";
import { Ask, Back, Dialog, Icon, LanguageButton, LeaderboardEvery, Loading, Notice, Switch, TopBar } from "../ui";
import { onToolChange } from "../webmcp";
import { counted, lang, num, pointsStay, t } from "../words";
import { fill } from "../words-look";
import { Login } from "./account";

export const problemWords = (p: Problem) => ({ title: t.problemTitle, empty: t.problemEmpty, text: t.problemText, options: t.problemOptions, correct: t.problemCorrect, answer: t.problemAnswer, video: t.problemVideo, file: t.problemFile })[p];
/** On a phone, upright or on its side, there is room for one thing at a time: the list of slides, or one of them. The same as in panel.css. */
const phone = media("(max-width: 760px), (max-height: 480px)");
/** A finger can't drag the slides themselves, as that moves the page: they get a handle. */
const byFinger = media("(max-width: 760px), (max-height: 480px), (hover: none)");
type State = "saved" | "saving" | "dirty" | "changed" | "failed";

export function Editor({ id }: { id: string }) {
  const who = useStore(me);
  const [loaded, setLoaded] = useState<QuizFull | null>(null);
  const [failed, setFailed] = useState("");
  const visit = useRef<Visit>({ touched: false, ready: false, over: false }).current;
  useEffect(() => () => void (visit.over = true), []);
  const load = () => (setFailed(""), quizzes.toEdit(id).then(setLoaded, (e) => setFailed(wordsOf(e))));
  useEffect(() => void (who && load()), [id, who?.id]);
  if (who === null) return <Login stay />;
  if (failed) return <Notice title={failed}><a class="btn big" href="/panel">{t.panel}</a></Notice>;
  if (!loaded) return <><TopBar /><Loading /></>;
  if (!loaded.mine && !who?.owner)
    return (
      <Notice title={t.readOnlyTitle}>
        <button type="button" class="btn big" onClick={() => quizzes.create(loaded.quiz).then((q) => go(`/panel/${q.id}`, { replace: true }), (e) => setFailed(wordsOf(e)))}><Icon name="copy" />{t.copyToPanel}</button>
        <a class="btn quiet" href="/panel">{t.panel}</a>
      </Notice>
    );
  return <Desk key={`${loaded.id}-${loaded.version}`} first={loaded} visit={visit} reload={load} replaced={(now) => ((visit.touched = true), setLoaded(now))} />;
}

/** While the editor is open: whether something was changed, and whether the quiz is finished. `over`: the person has left, and not only for the quiz as it is now. */
interface Visit { touched: boolean; ready: boolean; over: boolean }

/** What another try may put right by itself. */
const passing = (e: unknown) => e instanceof Failed && ["offline", "server", "slow"].includes(e.fault);

/** Everything typed is kept by itself, a moment later. */
/** Somebody else's is saved from the admin, and stands where it stood. */
const write = async ({ id, mine, shared }: QuizFull, version: number, quiz: Quiz): Promise<QuizFull> => (mine ? quizzes.save(id, version, quiz) : { ...(await quizzes.correct(id, version, quiz)), shared });
function useSaved(first: QuizFull, visit: Visit) {
  const [quiz, setQuiz] = useState(first.quiz);
  useLayoutEffect(() => icons.set(quiz.icons ?? false), [quiz.icons]);
  const [state, setState] = useState<State>("saved");
  const [shared, setShared] = useState(first.shared!);
  const [why, setWhy] = useState("");
  const now = useRef({ quiz, version: first.version, kept: quiz, busy: null as Promise<void> | null }).current;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** `again`: by itself, after a try that failed; the message stays until it works. */
  const save = async (again = false): Promise<void> => {
    clearTimeout(timer.current);
    if (now.busy) {
      await now.busy.catch(() => {});
      return save(again);
    }
    const sent = now.quiz;
    if (sent === now.kept) return;
    if (!again) setState("saving");
    now.busy = write(first, now.version, sent).then(
      ({ version, shared }) => {
        Object.assign(now, { version, kept: sent });
        if (first.mine) setShared(shared!); // a change to somebody else's says nothing of where it stands
        setState(now.quiz === sent ? "saved" : "dirty");
      },
      (e) => {
        setWhy(wordsOf(e));
        setState(e instanceof Failed && e.fault === "changed" ? "changed" : "failed");
        if (passing(e)) timer.current = setTimeout(() => save(true).catch(() => {}), 4000);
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
    visit.touched = true;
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
    now.busy = quizzes.publish(first.id, on).then((q) => void (([now.version, is] = [q.version, q.public]), setShared(q.shared!)));
    try {
      await now.busy;
    } finally {
      now.busy = null;
    }
    return is;
  };
  useEffect(() => {
    const stay = (e: BeforeUnloadEvent) => now.quiz !== now.kept && e.preventDefault();
    const kept = () => {
      removeEventListener("beforeunload", stay);
      if (first.mine && visit.over && visit.ready && (visit.touched || first.version === 1)) justSaved.set(first.id);
    };
    // Left without a connection: it goes on trying from any other page of the site, so nothing typed is lost.
    const keep = () => save().then(kept, (e) => (passing(e) ? void setTimeout(keep, 3000) : kept()));
    addEventListener("beforeunload", stay);
    return () => void keep();
  }, []);
  return { quiz, change, save, publish, shared, setShared, state, why, clean: () => now.quiz === now.kept, version: () => now.version };
}

function Desk({ first, visit, reload, replaced }: { first: QuizFull; visit: Visit; reload: () => void; replaced: (now: QuizFull) => void }) {
  const who = useStore(me)!;
  const { quiz, change, save, publish, shared, setShared, state, why, clean, version } = useSaved(first, visit);
  const nameless = !filled(first.quiz.title);
  const [at, setAt] = useState<number | null>(first.mine && first.quiz.slides.length && !nameless ? 0 : null); // null: about the quiz, where the owner also hides somebody else's
  const [open, setOpen] = useState(nameless); // on a phone: one slide, instead of the list
  const [fresh, setFresh] = useState(nameless); // just added: the writing starts at once
  const [wasEmpty] = useState(isEmpty(first.quiz)); // what is offered above the first field stays there, or the field would jump at its first letter
  const small = useStore(phone);
  const finger = useStore(byFinger);
  const [lg, setLg] = useState<Lang>(lang.value);
  const isPublic = shared.standing === "public";
  const [publishing, setPublishing] = useState(false);
  const [files, setFiles] = useState<{ windows: FileWindows; bring: boolean } | null>(null);
  const [showProblems, setShowProblems] = useState(false);
  const [failed, setFailed] = useState("");
  const [gone, setGone] = useState<{ slide: Slide; at: number } | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const nav = useRef<HTMLElement>(null);
  const main = useRef<HTMLElement>(null);
  const strip = useRef<HTMLOListElement>(null);
  const missing = quizProblems(quiz);
  const slide = at === null ? null : quiz.slides[at];

  useEffect(() => {
    // Changed elsewhere meanwhile, by Claude for one: shown as soon as the person looks here again.
    const look = () => document.visibilityState === "visible" && clean() && quizzes.toEdit(first.id).then((q) => clean() && q.version !== version() && reload(), () => {});
    document.addEventListener("visibilitychange", look);
    const stop = onToolChange(look);
    return () => (document.removeEventListener("visibilitychange", look), stop());
  }, []);
  useEffect(() => {
    if (!gone) return;
    const timer = setTimeout(() => setGone(null), 8000);
    return () => clearTimeout(timer);
  }, [gone]);
  useHold(small && open, () => setOpen(false)); // the phone's own way back goes from a slide to the list
  useEffect(() => {
    // Sent here by Start, as something is missing. Said once the page itself stands, so that going back closes this first.
    if (location.search !== "?check") return;
    history.replaceState(history.state, "", location.pathname);
    setShowProblems(true);
  }, []);
  const seen = useRef(false);
  useEffect(() => {
    if (small && open) {
      scrollTo(0, 0);
      if (!fresh) main.current?.focus({ preventScroll: true });
    } else if (dragged === null) {
      const now = nav.current?.querySelector<HTMLElement>("[aria-current=true]");
      const top = small && !seen.current && (shared.standing === "refused" || !first.mine); // it opens at the top, where the reason is, or what hides it
      if (!top) now?.scrollIntoView({ block: small ? "center" : "nearest" });
      if (small && seen.current && !nav.current!.contains(document.activeElement)) now?.focus({ preventScroll: true });
    }
    seen.current = true;
  }, [at, open, small]);

  const show = (next: number | null, isNew = false) => (setAt(next), setFresh(isNew), setOpen(true));
  const [turn, setTurn] = useState(0); // another slide may now stand at the same number: its form is a new one
  const setSlides = (slides: Slide[], next: number | null) => (change({ ...quiz, slides }), setAt(next), setTurn(turn + 1));
  const put = (part: Partial<Slide>) => at !== null && change({ ...quiz, slides: quiz.slides.map((s, i) => (i === at ? ({ ...s, ...part } as Slide) : s)) });
  const add = (s: Slide) => {
    const last = at === null || (small && !open);
    const next = last ? quiz.slides.length : at + 1;
    // One that is still empty waits there already: it is the one to write.
    const there = last ? next - 1 : next;
    const waits = isBlank(s) && quiz.slides[there] !== undefined && isBlank(quiz.slides[there]) && !uploadOf(quiz.slides[there]);
    if (!waits) setSlides(quiz.slides.toSpliced(next, 0, s), next);
    show(waits ? there : next, !filled(s.text));
  };
  const move = (from: number, to: number) => to >= 0 && to < quiz.slides.length && setSlides(quiz.slides.toSpliced(from, 1).toSpliced(to, 0, quiz.slides[from]!), to);
  const latest = useRef(move);
  latest.current = move;
  /** Takes a slide by its handle: it follows the finger along the list, which rolls on by itself at its ends. */
  const grab = (e: PointerEvent & { currentTarget: HTMLElement }, i: number) => {
    const grip = e.currentTarget;
    const list = strip.current!;
    let [from, y, frame] = [i, e.clientY, 0];
    const follow = (e: PointerEvent) => void (y = e.clientY);
    const step = () => {
      const roll = y < 110 ? -9 : y > innerHeight - 180 ? 9 : 0;
      if (roll) (small ? document.scrollingElement! : nav.current!).scrollBy(0, roll);
      const over = [...list.children].findIndex((li) => y < li.getBoundingClientRect().bottom);
      const to = over < 0 ? list.children.length - 1 : over;
      if (to !== from) {
        latest.current(from, to);
        setDragged((from = to));
      }
      frame = requestAnimationFrame(step);
    };
    grip.setPointerCapture(e.pointerId);
    grip.addEventListener("pointermove", follow);
    grip.addEventListener("lostpointercapture", () => (cancelAnimationFrame(frame), grip.removeEventListener("pointermove", follow), setDragged(null)), { once: true });
    setDragged(i);
    step();
  };
  const nudge = (e: KeyboardEvent, i: number) => {
    const to = i + ({ ArrowUp: -1, ArrowDown: 1 }[e.key] ?? 0);
    if (to === i || !quiz.slides[to]) return;
    e.preventDefault();
    move(i, to);
    strip.current!.children[to]!.querySelector<HTMLElement>(".grip")!.focus();
  };
  const removeSlide = (i: number) => {
    setGone({ slide: quiz.slides[i]!, at: i });
    const slides = quiz.slides.toSpliced(i, 1);
    setSlides(slides, slides.length ? Math.min(i, slides.length - 1) : null);
    setFresh(false);
    setOpen(false);
  };
  // Pictures and videos: an upload goes with its slide, and what was made of it takes its place there.
  const [takes, setTakes] = useState(false);
  useEffect(() => void siteFacts().then((site) => setTakes(site.files), () => {}), []);
  const now = useRef({ quiz, change });
  now.current = { quiz, change };
  const mediaDone: MediaDone = (upload, media) => {
    const { quiz, change } = now.current;
    change({ ...quiz, slides: quiz.slides.map((s) => {
      if (uploadOf(s) !== upload) return s;
      if (s.type !== "info" && s.media) before.set(media.id, s.media);
      return { ...s, media, [COMING]: undefined } as unknown as Slide;
    }) });
  };
  // How far they are, for the whole quiz: a file that cannot be read is told in the list of slides too, and what it was to replace comes back.
  const known = useStore(standings), fileIds = quiz.slides.flatMap((s) => (s.type !== "info" && s.media ? [s.media.id] : [])).join();
  useEffect(() => {
    if (!fileIds) return;
    const ask = () => void askStandings(fileIds.split(","));
    ask();
    const again = setInterval(ask, 1500);
    return () => clearInterval(again);
  }, [fileIds]);
  const isBad = (s: Slide) => s.type !== "info" && Boolean(s.media) && known[s.media!.id]?.state === "failed";
  useEffect(() => {
    const back = quiz.slides.filter((s) => isBad(s) && s.type !== "info" && before.has(s.media!.id));
    if (!back.length) return;
    change({ ...quiz, slides: quiz.slides.map((s) => {
      if (!back.includes(s) || s.type === "info") return s;
      const media = before.get(s.media!.id)!;
      notes.set({ ...notes.value, [media.id]: `${whyFailed(known[s.media!.id])} ${t.keptBefore}` });
      return { ...s, media } as Slide;
    }) });
  }, [known]);
  const problems = [...missing, ...quiz.slides.flatMap((s, slide) => (isBad(s) ? [{ slide, problem: "file" as const }] : []))];
  visit.ready = !problems.length;
  const uploading = quiz.slides.some((s) => uploadOf(s)?.going);
  useEffect(() => () => now.current.quiz.slides.forEach((s) => uploadOf(s)?.stop()), []);
  const [leaving, setLeaving] = useState(false);
  useHold(uploading && !leaving, () => setLeaving(true));
  const act = async (what: () => Promise<unknown>) => {
    setFailed("");
    try {
      await what();
    } catch (e) {
      setFailed(wordsOf(e));
    }
  };
  const [starting, setStarting] = useState(false);
  const start = () => act(async () => {
    if (uploading) return setFailed(t.uploadGoing);
    if (problems.length) return setShowProblems(true);
    await save();
    setStarting(true);
  });
  const done = () => act(async () => {
    await save();
    go(first.mine ? "/panel" : `/admin/quizzes/${first.id}`);
  });
  const share = () => act(async () => {
    if (problems.length) return setShowProblems(true);
    await save();
    shareQuiz({ id: first.id, title: quiz.title, mine: first.mine, shared }, { onShared: (q) => setShared(q.shared!), onProblems: () => setShowProblems(true) });
  });
  const askPublic = () => act(async () => {
    if (problems.length && shared.standing !== "waiting" && shared.standing !== "public") return setShowProblems(true);
    await save();
    setPublishing(true);
  });
  const full = quiz.slides.length >= LIMITS.slides;
  const status = { saved: t.saved, saving: t.saving, dirty: t.saving, changed: t.notSaved, failed: t.notSaved }[state];

  const tabs = <LanguageTabs lg={lg} of={slide ?? quiz} onPick={setLg} short={small} />;
  const bringFile = () => act(async () => setFiles({ windows: await fileWindows(), bring: true }));
  const fileButtons = (
    <>
      <button type="button" class="btn small quiet" onClick={() => act(async () => setFiles({ windows: await fileWindows(), bring: false }))}><Icon name="download" />{t.download}</button>
      <button type="button" class="btn small quiet" onClick={bringFile}><Icon name="upload" />{t.import}</button>
    </>
  );
  // On a phone it scrolls away with the list: over an open slide, a long reason would hide what has to be changed.
  /** The site's owner, in somebody else's quiz: the first thing there, on a phone above the list. */
  const hiding = !first.mine && (
    <div class="fields hide-it">
      <Switch on={Boolean(shared.hidden)} title={t.hideQuiz} hint={t.hideHint} onChange={(on) => act(async () => {
        await save();
        const { standing, hidden } = await quizzes.hide(first.id, on, version());
        setShared({ ...shared, standing, hidden: hidden || undefined });
      })} />
    </div>
  );
  const refusal = first.mine && shared.standing === "refused" && <div class="refusal"><p class="heeds"><Icon name="eye" />{t.refusedEdit}</p><WhyNot why={shared.why} /></div>;
  const problemsHere = slide && filled(slide.text) && slideProblems(slide).map((p) => <p key={p} class="hint"><Mark />{problemWords(p)}</p>);

  return (
    <div class={`editor ${open ? "open" : ""}`}>
      <header class="editor-top">
        <Back onBack={small && open ? () => setOpen(false) : uploading ? () => setLeaving(true) : undefined} />
        <span class={`status ${state}`} role="status">{state === "saved" && <Icon name="check" />}{status}</span>
        {!small && fileButtons}
        {small && open ? tabs : <LanguageButton />}
        {!(small && open) && <button type="button" class="btn small quiet" onClick={done}>{t.done}</button>}
        {(first.mine || isPublic) && !(small && open) && (small ? <button type="button" class="round" aria-label={t.share} title={t.share} onClick={share}><Icon name="share" /></button> : <button type="button" class="btn small quiet" onClick={share}><Icon name="share" />{t.share}</button>)}
        {(first.mine || isPublic) && <button type="button" class="btn editor-start" onClick={start}><Icon name="play" />{t.nextStart}</button>}
      </header>

      <div class="editor-says">
        {state === "changed" && <p class="banner"><span><b>{t.changedTitle}.</b> {t.changedBody}</span><button type="button" class="btn small" onClick={reload}>{t.load}</button></p>}
        {state === "failed" && <p class="banner"><span>{why}</span><button type="button" class="btn small" onClick={() => save().catch(() => {})}>{t.again}</button></p>}
        {failed && <p class="error" role="alert">{failed}</p>}
        {isPublic && !who.owner && <p class="heeds"><Icon name="globe" />{t.publicChange}</p>}
        {!first.mine && <p class="heeds"><Icon name="person" />{t.notYours}</p>}
        {!small && refusal}
      </div>

      <nav ref={nav} class="strip" aria-label={t.slides}>
        {small && hiding}
        {small && refusal}
        <button type="button" class="strip-item about" aria-current={at === null} onClick={() => show(null)}>
          <span><strong>{pick(quiz.title, lang.value) || t.untitled}</strong><small>{t.about}</small></span>{problems.some((p) => p.problem === "title") && <Mark />}<Icon name="pencil" />
        </button>
        <ol ref={strip}>
          {quiz.slides.map((s, i) => (
            <li key={i} draggable={!finger} class={dragged === i ? "dragged" : ""} onDragStart={(e) => (e.dataTransfer!.setData("text/plain", ""), setDragged(i))} onDragEnd={() => setDragged(null)}
              onDragOver={(e) => dragged !== null && e.preventDefault()} onDrop={(e) => (e.preventDefault(), dragged !== null && dragged !== i && move(dragged, i), setDragged(null))}>
              <button type="button" class="strip-item" aria-current={at === i} onClick={() => show(i)}>
                <b>{i + 1}</b><span>{pick(s.text, lang.value) || ({ info: t.addInfo, question: t.addQuestion, video: t.videoPage }[s.type])}</span>
                {s.type === "question" && s.typed && <span class="minis typed">{s.typed === "number" ? t.isNumber : t.isText}</span>}
                {s.type === "question" && !s.typed && <span class="minis" aria-hidden="true">{TILES.map(({ name }, n) => <i key={n} class={`${name} ${s.options[n]?.correct ? "on" : ""}`} />)}</span>}
                {s.type !== "info" && (s.media || s.type === "video") && <i><Icon name={s.type === "video" || s.media?.kind === "video" ? "film" : "image"} /></i>}
                {s.type === "question" && !s.showText && <i title={t.readAloud}><Icon name="ear" /></i>}{(slideProblems(s).length > 0 || isBad(s)) && <Mark />}
              </button>
              {finger && <button type="button" class="grip" aria-label={`${i + 1}. ${t.grip}`} onPointerDown={(e) => grab(e, i)} onKeyDown={(e) => nudge(e, i)}><Icon name="grip" /></button>}
            </li>
          ))}
        </ol>
        <div class="strip-add">
          <button type="button" disabled={full} onClick={() => add(newQuestion())}><Icon name="plus" />{t.addQuestion}</button>
          <button type="button" disabled={full} onClick={() => add(newInfo())}><Icon name="plus" />{t.addInfo}</button>
          {takes && <button type="button" class="wide" disabled={full} onClick={() => add(newVideo())}><Icon name="plus" />{t.addVideoPage}</button>}
        </div>
        {small && <div class="strip-files">{fileButtons}</div>}
      </nav>

      <main ref={main} class="desk" tabIndex={-1} onFocusIn={() => setOpen(true)}>
        {!small && <div class="desk-top">
          {tabs}
          {slide && at !== null && (
            <div class="row">
              <button type="button" class="round" title={t.up} aria-label={t.up} disabled={at === 0} onClick={() => move(at, at - 1)}><Icon name="up" /></button>
              <button type="button" class="round" title={t.down} aria-label={t.down} disabled={at === quiz.slides.length - 1} onClick={() => move(at, at + 1)}><Icon name="down" /></button>
              <button type="button" class="round" title={t.double2} aria-label={t.double2} disabled={full} onClick={() => add(copyOf(slide))}><Icon name="copy" /></button>
              <button type="button" class="round" title={t.removeSlide} aria-label={t.removeSlide} onClick={() => removeSlide(at)}><Icon name="trash" /></button>
            </div>
          )}
        </div>}
        {!slide ? (
          <>
          {small && wasEmpty && <p class="card file-first"><span>{t.importFirst}</span><button type="button" class="btn small quiet" onClick={bringFile}><Icon name="upload" />{t.import}</button></p>}
          {!small && hiding}
          <About key={lg} quiz={quiz} lg={lg} change={change} fresh={fresh}>
            {first.mine ? (who.owner ? (
              <Switch on={isPublic} title={t.onPublic} hint={t.onPublicHint} onChange={(on) => act(async () => {
                if (on && problems.length) return setShowProblems(true);
                await publish(on);
              })} />
            ) : (
              <div class="sharing"><Stands shared={shared} /><button type="button" class="btn small quiet" onClick={askPublic}><Icon name="globe" />{shared.standing === "private" ? t.shareQuiz : t.see}</button></div>
            )) : <div class="sharing"><Stands shared={shared} /></div>}
          </About>
          </>
        ) : slide.type === "info"
          ? <InfoForm key={`${turn}-${at}-${lg}`} slide={slide} lg={lg} put={put} fresh={fresh}>{problemsHere}</InfoForm>
          : slide.type === "video" ? <VideoForm key={`${turn}-${at}-${lg}`} slide={slide} lg={lg} put={put} done={mediaDone} />
          : <QuestionForm key={`${turn}-${at}-${lg}`} slide={slide} lg={lg} put={put} fresh={fresh} media={takes || slide.media ? mediaDone : undefined}>{problemsHere}</QuestionForm>}
        {small && slide && at !== null && (
          <div class="slide-acts">
            {takes && <button type="button" class="btn small quiet wide" disabled={full} onClick={() => add(newVideo())}><Icon name="film" />{t.videoAfter}</button>}
            <button type="button" class="btn small quiet" disabled={full} onClick={() => add(copyOf(slide))}><Icon name="copy" />{t.double2}</button>
            <button type="button" class="btn small quiet" onClick={() => removeSlide(at)}><Icon name="trash" />{t.removeSlide}</button>
          </div>
        )}
      </main>

      {small && open && (
        <nav class="slide-nav" aria-label={t.slides}>
          <button type="button" class="round" aria-label={t.slideBefore} disabled={at === null} onClick={() => show(at ? at - 1 : null)}><Icon name="back" /></button>
          <button type="button" class="to-list" aria-label={t.allSlides} onClick={() => setOpen(false)}><Icon name="list" />{at !== null && `${at + 1}/`}{quiz.slides.length}</button>
          <button type="button" class="round" aria-label={t.slideAfter} disabled={(at ?? -1) + 1 >= quiz.slides.length} onClick={() => show((at ?? -1) + 1)}><Icon name="next" /></button>
          <button type="button" class="btn small" disabled={full} onClick={() => add(newQuestion())}><Icon name="plus" />{t.addQuestion}</button>
        </nav>
      )}

      {gone && !full && <p class="toast" role="status">{t.slideRemoved}<button type="button" class="link" onClick={() => (setSlides(quiz.slides.toSpliced(gone.at, 0, gone.slide), gone.at), setGone(null))}>{t.undo}</button></p>}
      {files && (files.bring
        ? <files.windows.Import replaces={!isEmpty(quiz)} onClose={() => setFiles(null)} onImport={async (file) => { await save(); replaced(await write({ ...first, shared }, version(), { ...file, warmUp: file.warmUp ?? quiz.warmUp })); }} />
        : <files.windows.Download quiz={quiz} onClose={() => setFiles(null)} />)}
      {starting && <StartDialog onShared={(q) => setShared(q.shared!)} quiz={{ ...first, shared, title: quiz.title, description: quiz.description, questions: quiz.slides.filter((s) => s.type === "question").length }} onClose={() => setStarting(false)} onProblems={() => (setStarting(false), setShowProblems(true))} />}
      {leaving && <Ask question={t.leaveUpload} yes={t.leaveUploadYes} onYes={back} onClose={() => setLeaving(false)} />}
      {publishing && <MakePublic quiz={{ id: first.id, title: quiz.title, shared }} onClose={() => setPublishing(false)} onChange={(q) => setShared(q.shared!)} onProblems={() => (setPublishing(false), setShowProblems(true))} />}
      {showProblems && (
        <Dialog label={t.fixFirst} onClose={() => setShowProblems(false)}>
          <h2>{t.fixFirst}</h2>
          <ul class="problems">
            {problems.map((p, i) => (
              <li key={i}><button type="button" class="btn quiet" onClick={() => (show(p.slide), setShowProblems(false))}>{p.slide !== null && <b>{p.slide + 1}.</b>}{problemWords(p.problem)}</button></li>
            ))}
          </ul>
          {!problems.length && <p>{t.saved}</p>}
        </Dialog>
      )}
    </div>
  );
}

/** Nothing was written in it yet. */
/** Another question, so with an id of its own. */
const copyOf = (s: Slide): Slide => (s.type === "question" ? { ...structuredClone(s), id: crypto.randomUUID() } : structuredClone(s));

const Mark = () => <span class="mark" aria-hidden="true">!</span>;

/** Something is written in the other language, but not in this one. */
function lacks(of: Slide | Quiz, l: Lang): boolean {
  const texts: Text[] = "slides" in of ? [of.title, of.description] : of.type === "video" ? [of.text] : of.type === "info" ? [of.text, of.body] : [of.text, of.reference, ...(of.explanation ? [of.explanation] : []), ...of.options.map((o) => o.text)];
  return texts.some((x) => filled(x) && !x[l]);
}

const GROWS = CSS.supports("field-sizing", "content");
/** From one field to the next by the keyboard's own key, so that a whole question is written without reaching for the page. */
const onwards = (from: HTMLElement) => {
  const all = [...from.closest("main")!.querySelectorAll<HTMLElement>("input, textarea, select")];
  const next = all[all.indexOf(from) + 1];
  next?.matches("select") === false ? next.focus() : from.blur();
};

/** `lines`: "many" for words with new lines in them; "one" for a single line that is seen whole, however long it is. */
function Field({ of, lg, max, hint, label, lines, fresh, onChange }: { of: Text; lg: Lang; max: number; hint: string; label: string; lines?: "one" | "many"; fresh?: boolean; onChange: (text: Text) => void }) {
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const many = lines === "many";
  useLayoutEffect(() => void (fresh && field.current?.focus()), []);
  const grow = () => {
    const { style, offsetWidth } = field.current!;
    if (!offsetWidth) return; // not on the screen yet
    style.height = "auto";
    style.height = `${field.current!.offsetHeight - field.current!.clientHeight + field.current!.scrollHeight}px`;
  };
  useEffect(() => void (!GROWS && lines && grow()), [of[lg]]);
  useEffect(() => {
    if (GROWS || !lines) return;
    let wide = 0;
    const seen = new ResizeObserver(() => wide !== field.current!.offsetWidth && ((wide = field.current!.offsetWidth), grow()));
    seen.observe(field.current!);
    return () => seen.disconnect();
  }, []);
  const props = {
    ref: field, value: of[lg], maxLength: max, lang: lg, "aria-label": label, placeholder: of[lg === "ro" ? "en" : "ro"] || hint, enterKeyHint: many ? "enter" as const : "next" as const,
    onInput: (e: { currentTarget: { value: string } }) => onChange({ ...of, [lg]: e.currentTarget.value.replace(/\s*\n\s*/g, many ? "\n" : " ") }),
    onKeyDown: (e: KeyboardEvent) => !many && e.key === "Enter" && !e.isComposing && (e.preventDefault(), onwards(field.current!)),
    // Some phones' keyboards don't say which key it was, only that it would start a new line.
    onBeforeInput: (e: Event) => !many && (e as InputEvent).inputType === "insertLineBreak" && (e.preventDefault(), onwards(field.current!)),
  };
  return lines ? <textarea rows={many ? 2 : 1} {...props} /> : <input {...props} />;
}

function About({ quiz, lg, change, fresh, children }: { quiz: Quiz; lg: Lang; change: (q: Quiz) => void; fresh: boolean; children?: ComponentChildren }) {
  const source = quiz.source ?? { name: "", url: "" };
  const questions = quiz.slides.filter((s) => s.type === "question").length;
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
      <label>{t.title}<Field of={quiz.title} lg={lg} max={LIMITS.title} hint={t.untitled} label={t.title} fresh={fresh} onChange={(title) => change({ ...quiz, title })} /></label>
      <label>{t.description}<Field of={quiz.description} lg={lg} max={LIMITS.question} hint={t.descriptionHint} label={t.description} lines="many" onChange={(description) => change({ ...quiz, description })} /></label>
      <label>{t.sourceName}<input value={source.name} maxLength={120} onInput={(e) => setSource({ name: e.currentTarget.value })} /></label>
      <label>{t.sourceUrl}<input type="url" value={source.url} placeholder="https://" aria-invalid={badUrl} aria-describedby="bad-url" onChange={(e) => setUrl(e.currentTarget.value.trim())} /></label>
      <p id="bad-url" class="error" role="alert">{badUrl && t.badUrl}</p>
      <Switch on={quiz.autoAdvance} title={t.auto} hint={t.autoHint} onChange={(autoAdvance) => change({ ...quiz, autoAdvance })} />
      <LeaderboardEvery every={quiz.leaderboardEvery} questions={questions} onChange={(leaderboardEvery) => change({ ...quiz, leaderboardEvery })} />
      <Switch on={quiz.icons ?? false} title={t.icons} hint={t.iconsHint} onChange={(on) => change({ ...quiz, icons: on || undefined })} />
      <OwnWarmUp quiz={quiz} change={change} />
      <p class="fine">{counted(questions, "question")}</p>
      {children}
    </div>
  );
}

/** Whether people may warm up in its lobby, and with which questions: its own, or the site's. */
function OwnWarmUp({ quiz, change }: { quiz: Quiz; change: (q: Quiz) => void }) {
  const { on, questions } = quiz.warmUp ?? { on: true, questions: [] };
  const put = (warmUp: NonNullable<Quiz["warmUp"]>) => change({ ...quiz, warmUp: warmUp.on && !warmUp.questions.length ? undefined : warmUp });
  return (
    <section class="own-warm-up">
      <Switch on={on} title={t.warmUpOfQuiz} hint={on ? t.warmUpOfQuizOn : t.warmUpOfQuizOff} onChange={(on) => put({ on, questions })} />
      {on && <><h2>{t.warmUpOwn}</h2><p class="fine">{questions.length ? t.warmUpInstead : t.warmUpTheirs}</p><WarmList questions={questions} most={LIMITS.warmUp} keep={async (questions) => (put({ on, questions }), "")} /></>}
    </section>
  );
}

function InfoForm({ slide, lg, put, fresh, children }: { slide: Extract<Slide, { type: "info" }>; lg: Lang; put: (part: Partial<Slide>) => void; fresh: boolean; children?: ComponentChildren }) {
  return (
    <>
      <div class="ed-stage"><div class="card paper">
        <Field of={slide.text} lg={lg} max={LIMITS.question} hint={t.infoHere} label={t.infoHere} lines="one" fresh={fresh} onChange={(text) => put({ text })} />
        <Field of={slide.body} lg={lg} max={LIMITS.body} hint={t.bodyHere} label={t.bodyHere} lines="many" onChange={(body) => put({ body })} />
      </div></div>
      {children}
    </>
  );
}

/** A page of its own with only a video on it. */
function VideoForm({ slide, lg, put, done }: { slide: Extract<Slide, { type: "video" }>; lg: Lang; put: (part: Partial<Slide>) => void; done: MediaDone }) {
  return (
    <>
      <div class="ed-stage"><div class="card paper">
        <Field of={slide.text} lg={lg} max={LIMITS.question} hint={t.overVideo} label={t.overVideo} lines="one" onChange={(text) => put({ text })} />
        <MediaBox slide={slide} only="video" put={put} done={done} />
      </div></div>
      <p class="fine">{t.videoPageHint}</p>
    </>
  );
}

const TIMES = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240];

export function LanguageTabs({ lg, of, onPick, short = false }: { lg: Lang; of: Quiz | Slide; onPick: (lg: Lang) => void; short?: boolean }) {
  return (
    <div class="tabs" role="group" aria-label={t.language}>
      {(["ro", "en"] as const).map((l) => {
        const name = l === "ro" ? "Română" : "English";
        return <button key={l} type="button" aria-label={name} aria-pressed={lg === l} onClick={() => onPick(l)}>{short ? l.toUpperCase() : name}{lacks(of, l) && <i title={t.otherLanguage} role="img" aria-label={t.otherLanguage} />}</button>;
      })}
    </div>
  );
}

const POINTS = [0, 500, USUAL_POINTS, 2000, 3000];

/** The most a right answer earns: one of a few, or a number of their own. */
function Points({ value, onChange }: { value: number; onChange: (points: number) => void }) {
  const [own, setOwn] = useState(!POINTS.includes(value));
  const [bad, setBad] = useState(false);
  const before = useRef(value);
  const field = useRef<HTMLInputElement>(null);
  const asked = useRef(false); // just now: the field is empty, and ready to be written in
  useLayoutEffect(() => {
    if (!own || !asked.current) return;
    field.current!.focus();
    field.current!.scrollIntoView({ block: "center" });
  }, [own]);
  useEffect(() => void (bad && field.current?.parentElement!.scrollIntoView({ block: "nearest" })), [bad]); // with its message
  const write = (text: string) => {
    const points = whole(text.trim());
    const right = points !== null && points <= LIMITS.points;
    setBad(!right && text.trim() !== "");
    onChange(right ? points : before.current); // on the way to 5001 there was a 500 that nobody meant
  };
  const leave = (text: string) => {
    if (text.trim()) return; // a number that was refused stays there, with its message
    if (POINTS.includes(value)) setOwn(false);
    else field.current!.value = String(value);
  };
  const choose = (picked: string) => {
    asked.current = picked === "own";
    setOwn(asked.current);
    setBad(false);
    if (!asked.current) onChange(Number(picked));
  };
  return (
    <div class="points">
      <label>{t.pointsFor}<select value={own ? "own" : value} onChange={(e) => choose(e.currentTarget.value)}>
        {POINTS.map((p) => <option key={p} value={p}>{p ? `${num(p)}${p === USUAL_POINTS ? ` (${t.pointsUsual})` : ""}` : t.noPoints}</option>)}
        <option value="own">{t.pointsOwn}</option>
      </select></label>
      {own && <input ref={field} inputMode="numeric" autoComplete="off" maxLength={9} placeholder={num(2500)} defaultValue={asked.current ? "" : String(value)} aria-label={t.pointsOwnHint} aria-invalid={bad} onFocus={() => void (before.current = value)} onInput={(e) => write(e.currentTarget.value)} onBlur={(e) => leave(e.currentTarget.value)} />}
      {own && <small class={bad ? "error" : ""} role={bad ? "alert" : undefined}>{t.pointsOwnHint}{bad && `. ${pointsStay(before.current)}`}</small>}
    </div>
  );
}

/** How much of a longer text's room is used. What is pasted past its end is cut off by the browser without a word, so that is said here. */
const Room = ({ used, max }: { used: number; max: number }) => (
  <small role="status" class={used >= max ? "error" : ""}>{used >= max ? fill(t.roomFull, { max }) : used > max / 2 && fill(t.placeOf, { n: used, all: max })}</small>
);

type MediaDone = (upload: Upload, media: { id: string; kind: "picture" | "video" }) => void;
/** `media`: files can be added, and what to do once one is there. `wordsOnly`: what a question is wherever it is asked, without how one quiz asks it. */
export function QuestionForm({ slide, lg, put, fresh = false, wordsOnly = false, media, children }: { media?: MediaDone; slide: Question; lg: Lang; put: (part: Partial<Question>) => void; fresh?: boolean; wordsOnly?: boolean; children?: ComponentChildren }) {
  const set = (n: number, part: Partial<Question["options"][number]>) => {
    const options = [0, 1, 2, 3].map((i) => slide.options[i] ?? { text: { ro: "", en: "" }, correct: false });
    put({ options: options.map((o, i) => (i === n ? { ...o, ...part } : o)) });
  };
  const right = slide.options.filter((o) => o.correct).length;
  return (
    <>
      <div class="ed-stage">
      <div class={`card paper ${slide.showText || wordsOnly ? "" : "unseen"}`}>
        <Field of={slide.text} lg={lg} max={LIMITS.question} hint={t.questionHere} label={t.questionHere} lines="one" fresh={fresh} onChange={(text) => put({ text })} />
        {media && <MediaBox slide={slide} put={put as (part: Partial<Slide>) => void} done={media} />}
      </div>
      <HowToAnswer slide={slide} put={put} />
      {slide.typed ? <RightAnswers slide={slide} put={put} field={(of, label, onChange) => <Field of={of} lg={lg} max={LIMITS.option} hint="" label={label} lines="one" onChange={onChange} />} /> : <div class="options">
        {TILES.map(({ name }, n) => {
          const o = slide.options[n] ?? { text: { ro: "", en: "" }, correct: false };
          const label = `${t.option} ${n + 1}`;
          return (
            <div key={n} class={`tile ${name} ${filled(o.text) || n < 2 ? "" : "spare"}`}>
              <OptionIcon n={n} />
              <Field of={o.text} lg={lg} max={LIMITS.option} hint={n < 2 ? label : `${label} ${t.optionMay}`} label={label} lines="one" onChange={(text) => set(n, { text })} />
              <button type="button" class="tick" role="checkbox" aria-checked={o.correct} aria-label={`${t.markRight}: ${label}`} title={t.markRight} onClick={() => set(n, { correct: !o.correct })}><Icon name="check" /></button>
            </div>
          );
        })}
      </div>}
      </div>
      {children}
      {slide.media?.kind === "video" && !wordsOnly && <p class="fine">{t.videoFirst}</p>}
      {!slide.typed && right !== 1 && !(children as unknown[])?.length && <p class="fine">{right ? t.manyRight : t.tickHint}</p>}
      <div class="settings">
        {!wordsOnly && <><label>{t.seconds}<select value={slide.seconds ?? ""} onChange={(e) => put({ seconds: Number(e.currentTarget.value) || undefined })}><option value="">{t.byWords}: {secondsFor({ ...slide, seconds: undefined })}{"\u00a0"}s</option>{[...new Set([...TIMES, slide.seconds ?? 5])].sort((a, b) => a - b).map((s) => <option key={s} value={s}>{counted(s, "second")}</option>)}</select></label>
          <Points value={slide.points} onChange={(points) => put({ points })} /></>}
        <label>{t.reference}<Field of={slide.reference} lg={lg} max={LIMITS.title} hint={t.referenceHint} label={t.reference} onChange={(reference) => put({ reference })} /></label>
        <label class="why">{t.explanation}<Field of={slide.explanation ?? { ro: "", en: "" }} lg={lg} max={LIMITS.explanation} hint={t.explanationHint} label={t.explanation} lines="one" onChange={(text) => put({ explanation: filled(text) ? text : undefined })} /><small>{t.explanationWhen}</small><Room used={slide.explanation?.[lg].length ?? 0} max={LIMITS.explanation} /></label>
        {!wordsOnly && <Switch on={slide.showText} title={t.showText} hint={slide.showText ? t.showTextOn : t.showTextOff} onChange={(showText) => put({ showText })} />}
      </div>
      {namesSources && slide.source?.name && <p class="fine">{t.questionSource} <Source of={slide.source} /></p>}
    </>
  );
}
