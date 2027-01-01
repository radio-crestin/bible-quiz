import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { AdminDay, AdminGame, AdminPerson, AdminQuiz, AdminQuizFull, Some, Totals } from "../../worker/admin";
import type { playingNow } from "../../worker/playing";
import { slideProblems } from "../../shared/check";
import { LIMITS, MOST_SEARCHES } from "../../shared/limits";
import type { Shown as File } from "../../shared/media";
import type { Slide } from "../../shared/quiz";
import { type Text, filled, pick } from "../../shared/text";
import { Failed, call, loadMe, me, wordsOf } from "../api";
import { domain, domains, ofDomain, pageOn, sayWhich, shown } from "../domain";
import { Source } from "../find";
import { shareQuiz } from "../link";
import { useAct } from "../online";
import { address, go, toPlace } from "../route";
import "../styles/admin.css";
import { DomainChoice, Domains } from "./domains";
import { useStore } from "../store";
import { Dialog, Icon, Loading, Page } from "../ui";
import { counted, lang, num, rightOf, t } from "../words";
import { a } from "../words-admin";
import { fill } from "../words-look";
import { Questions } from "./doubts";
import { OwnNote, loadNotes, notes, placeOf } from "./notes";
import { WarmUp } from "./warm-up";

const locale = () => (lang.value === "ro" ? "ro-RO" : "en-GB");
const dated = (at: number, how: Intl.DateTimeFormatOptions) => new Date(at).toLocaleString(locale(), how);
const thisYear = (at: number) => new Date(at).getFullYear() === new Date().getFullYear();
export const dayOf = (at: number) => dated(at, { day: "numeric", month: "short", ...(!thisYear(at) && { year: "numeric" }) });
const momentOf = (at: number) => dated(at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", ...(!thisYear(at) && { year: "numeric" }) });
const nameOf = (title: Text | null) => (title ? pick(title, lang.value) || a.untitled : a.deleted);

/** Which of them is open: `part` is what follows /admin/ in the address. */
export function Admin({ part = "" }: { part?: string }) {
  useStore(lang);
  useStore(domain);
  const all = useStore(me)?.all, site = shown();
  useEffect(sayWhich);
  if (part.startsWith("quizzes/")) return <Read key={`${part} ${site}`} id={part.slice("quizzes/".length)} />;
  if (part === "domains" && all) return <Desk at={part}><Domains /></Desk>;
  return <Desk key={site} at={part}>{{ "": <Overview />, quizzes: <Quizzes />, questions: <Questions />, people: <People />, games: <Games />, "warm-up": <WarmUp /> }[part]}</Desk>;
}

function Desk({ at, children }: { at: string; children: ComponentChildren }) {
  const who = useStore(me), waiting = useWaiting(), all = who?.all;
  // Of another domain only the quizzes are counted here: its page of questions says how many wait.
  const news: Record<string, number> = { quizzes: waiting, questions: shown() ? 0 : (who?.doubts ?? 0) + (who?.reports ?? 0) };
  const tabs = [["", a.overview], ["quizzes", a.quizzes], ["questions", a.questions], ["people", a.people], ["games", a.games], ["warm-up", a.warmUp]] as const;
  return (
    <Page title={a.title} look="admin" more={<>
      {all && <DomainChoice here={at === "domains"} />}
      <nav class="admin-tabs" aria-label={a.title}>
        {tabs.map(([to, name]) => <a key={to} href={ofDomain(`/admin${to && `/${to}`}`)} aria-current={at === to ? "page" : undefined}>{name}{news[to]! > 0 && <b class="count" title={`${t.forYou}: ${news[to]}`}>{num(news[to]!)}</b>}</a>)}
      </nav>
    </>}>{children}</Page>
  );
}
/** How many quizzes wait at the domain that is shown. */
function useWaiting() {
  const mine = useStore(me)?.waiting ?? 0, all = useStore(domains), site = (useStore(domain), shown());
  return site ? (all?.find((s) => s.site === site)?.totals.waiting ?? 0) : mine;
}

// ---------------------------------------------------------------- at a glance

type Now = Awaited<ReturnType<typeof playingNow>> & { totals: Totals };
const EVERY_MS = 10_000;

function Overview() {
  const [now, setNow] = useState<Now | null>(null);
  const [failed, setFailed] = useState("");
  useEffect(() => {
    const ask = () => document.visibilityState === "visible" && void call<Now>("GET", ofDomain("/api/admin/now")).then((is) => (setNow(is), setFailed("")), (e) => setFailed(wordsOf(e)));
    ask();
    const timer = setInterval(ask, EVERY_MS);
    document.addEventListener("visibilitychange", ask);
    return () => (clearInterval(timer), document.removeEventListener("visibilitychange", ask));
  }, []);
  if (!now) return failed ? <p class="error" role="alert">{failed}</p> : <Loading />;
  const { playing, waiting, games, totals } = now;
  return (
    <>
      {failed && <p class="error" role="alert">{failed}</p>}
      {totals.waiting > 0 && <a class="card to-approve" href={ofDomain("/admin/quizzes?show=waiting")}><b class="count">{num(totals.waiting)}</b><span>{t.waitingForYou}</span><Icon name="next" /></a>}
      {!shown() && <QuestionsToRead />}
      <section class="card" aria-labelledby="now">
        <h2 id="now">{a.now}</h2>
        <dl class="figures">
          <div class="main-one"><dt>{a.playing} {a.inGames} {counted(playing.games, "game")}</dt><dd>{num(playing.people)}</dd></div>
          <div><dt>{a.lobby}</dt><dd>{num(waiting.people)}</dd></div>
          <div><dt>{a.signedIn}</dt><dd>{num(totals.signedIn)}</dd></div>
        </dl>
        {games.length ? (
          <ul class="ad-rows">
            {games.map((g, i) => <li key={i}><span><strong>{nameOf(g.title)}</strong><small>{a[g.way]} · {a.since} {dated(g.since, { hour: "2-digit", minute: "2-digit" })}</small></span><b>{counted(g.people, "player")}</b></li>)}
          </ul>
        ) : <p class="quiet-note">{a.nobody}</p>}
      </section>
      <OverTime />
      <section class="card" aria-labelledby="in-all">
        <h2 id="in-all">{a.inAll}</h2>
        <dl class="figures">
          <div><dt>{a.accounts}</dt><dd>{num(totals.people)}</dd></div>
          <div><dt>{a.publicOnes}</dt><dd>{num(totals.public)}</dd></div>
          <div><dt>{a.otherOnes}</dt><dd>{num(totals.quizzes - totals.public)}</dd></div>
          <div><dt>{a.gamesEver}</dt><dd>{num(totals.games)}</dd></div>
        </dl>
      </section>
    </>
  );
}

function QuestionsToRead() {
  const who = useStore(me), n = (who?.doubts ?? 0) + (who?.reports ?? 0);
  return n > 0 ? <a class="card to-approve" href="/admin/questions"><b class="count">{num(n)}</b><span>{a.withProblems}</span><Icon name="next" /></a> : null;
}

const DAYS = 14;
/** A day of the calendar, the same wherever the page is open. */
const calendar = (day: string, how: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00Z`).toLocaleDateString(locale(), { ...how, timeZone: "UTC" });
interface Span extends AdminDay { name: string; short: string }

function OverTime() {
  const [all, setAll] = useState<{ days: AdminDay[]; first: number | null } | null>(null);
  const [failed, setFailed] = useState("");
  const [weekly, setWeekly] = useState(false);
  useEffect(() => void call<{ days: AdminDay[]; first: number | null }>("GET", ofDomain("/api/admin/days")).then(setAll, (e) => setFailed(wordsOf(e))), []);
  let spans: Span[] = [];
  if (all && !weekly) spans = all.days.slice(-DAYS).map((d) => ({ ...d, name: calendar(d.day, { weekday: "long", day: "numeric", month: "long" }), short: calendar(d.day, { day: "numeric" }) }));
  if (all && weekly) {
    // From Monday to Sunday. The first one may have begun before what we have of it: it is left out.
    for (const d of all.days) {
      if (new Date(`${d.day}T12:00:00Z`).getUTCDay() === 1) spans.push({ ...d, games: 0, players: 0, name: `${a.weekOf} ${calendar(d.day, { day: "numeric", month: "long" })}`, short: calendar(d.day, { day: "numeric", month: "numeric" }) });
      const week = spans.at(-1);
      if (week) [week.games, week.players] = [week.games + d.games, week.players + d.players];
    }
  }
  return (
    <section class="card over-time" aria-labelledby="over-time">
      <header>
        <h2 id="over-time">{a.overTime}</h2>
        <div class="tabs" role="group" aria-label={a.period}>
          {[false, true].map((w) => <button key={String(w)} type="button" aria-pressed={weekly === w} onClick={() => setWeekly(w)}>{w ? a.byWeek : a.byDay}</button>)}
        </div>
      </header>
      {failed ? <p class="error" role="alert">{failed}</p> : !all ? <Loading /> : all.first === null ? <p class="quiet-note">{a.noneYet}</p> : (
        <>
          <Bars key={`p${weekly}`} title={a.playersIn} spans={spans} of="players" />
          <Bars key={`g${weekly}`} title={a.gamesIn} spans={spans} of="games" />
          <p class="fine">{a.startsOn} {dated(all.first, { day: "numeric", month: "long", year: "numeric" })}.</p>
          <details>
            <summary>{a.asTable}</summary>
            <table>
              <thead><tr><th scope="col">{a.period}</th><th scope="col">{a.playersIn}</th><th scope="col">{a.gamesIn}</th></tr></thead>
              <tbody>{spans.toReversed().map((s) => <tr key={s.day}><th scope="row">{s.name}</th><td>{num(s.players)}</td><td>{num(s.games)}</td></tr>)}</tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}

/** One bar for each day or week. The one under the mouse, or the last one tapped, or else the last of all, is said above them; the table has them all. */
function Bars({ title, spans, of }: { title: string; spans: Span[]; of: "games" | "players" }) {
  const [at, setAt] = useState<number | null>(null);
  const most = Math.max(1, ...spans.map((s) => s[of])), shown = at ?? spans.length - 1, one = spans[shown]!;
  return (
    <figure class="ad-bars">
      <figcaption><b>{title}</b><span><strong>{num(one[of])}</strong> {one.name}</span></figcaption>
      <div class="plot" aria-hidden="true" onPointerLeave={(e) => e.pointerType === "mouse" && setAt(null)}>
        <i class="most" /><small class="most">{num(most)}</small>
        {spans.map((s, i) => (
          <div key={s.day} class={i === shown ? "on" : ""} onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)}>
            <span><i style={{ height: `${(100 * s[of]) / most}%` }} /></span>
            <small>{(spans.length - 1 - i) % (s.short.length > 2 ? 3 : 2) ? "" : s.short}</small>
          </div>
        ))}
      </div>
    </figure>
  );
}

// ---------------------------------------------------------------- lists

interface List<T> { some: T[]; total: number }
/** What was looked for in each list, and what was found: whoever comes back from a quiz finds the list as they left it. */
const left = new Map<string, { asked: string; list: List<any> }>();

/** A list that comes a page at a time. `asked`: what is looked for in it, as the server takes it. */
export function useList<T>(what: string, asked: string) {
  const path = ofDomain(what); // each domain has lists of its own
  const before = left.get(path);
  const [list, setList] = useState<List<T> | null>(before?.asked === asked ? before.list : null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const [tries, setTries] = useState(0);
  const latest = useRef(0);
  const get = async (from: number, was: T[]) => {
    const turn = ++latest.current;
    setBusy(true);
    setFailed("");
    try {
      const { some, total } = await call<Some<T>>("GET", `${path}${path.includes("?") ? "&" : "?"}${asked}&from=${from}`);
      if (turn === latest.current) setList({ some: [...was, ...some], total });
    } catch (e) {
      if (turn === latest.current) setFailed(wordsOf(e));
    }
    if (turn === latest.current) setBusy(false);
  };
  useEffect(() => {
    // At once what was there before, and then what is there now: something may have been approved meanwhile. Not when more pages are open, which would close.
    if (list && before?.asked === asked && list.some.length > 40 && !tries) return;
    const wait = setTimeout(() => void get(0, []), list ? 200 : 0); // while somebody types
    return () => (clearTimeout(wait), void latest.current++);
  }, [asked, tries]);
  useEffect(() => void (list && !busy && !failed && left.set(path, { asked, list })), [list, busy, failed]);
  return { list, busy, failed, again: () => setTries((n) => n + 1), more: () => list && get(list.some.length, list.some) };
}

export function Listed<T>({ of: { list, busy, failed, again, more }, what, none, children }: { of: ReturnType<typeof useList<T>>; what?: "quiz" | "person" | "game"; none: string; children: (one: T) => ComponentChildren }) {
  const trouble = failed && <p class="error" role="alert">{failed} <button type="button" class="link" onClick={again}>{t.again}</button></p>;
  if (!list) return trouble || <Loading />;
  return (
    <>
      {what && <p class="fine" role="status">{counted(list.total, what)}</p>}
      {trouble}
      {list.some.length ? <ul class="card ad-rows" aria-busy={busy}>{list.some.map(children)}</ul> : <p class="card quiet-note">{none}</p>}
      {list.some.length < list.total && <p class="more"><button type="button" class="btn quiet" disabled={busy} onClick={() => void more()}><Icon name="down" />{a.more} ({num(list.total - list.some.length)})</button></p>}
    </>
  );
}

function Search({ value, hint, onChange }: { value: string; hint: string; onChange: (now: string) => void }) {
  return (
    <label class="find-box">
      <Icon name="search" />
      <input type="search" aria-label={t.search} value={value} placeholder={hint} maxLength={100} autoComplete="off" enterKeyHint="search" onInput={(e) => onChange(e.currentTarget.value)} />
      {value && <button type="button" class="round tiny" aria-label={t.clear} onClick={(e) => (onChange(""), e.currentTarget.parentElement?.querySelector("input")?.focus())}><Icon name="close" /></button>}
    </label>
  );
}
export function Choices<T extends string>({ of, value, onChange }: { of: readonly (readonly [T, string, number?])[]; value: T; onChange: (now: T) => void }) {
  return <div class="themes" role="group">{of.map(([key, name, n]) => <button key={key} type="button" class="theme" aria-pressed={value === key} onClick={() => onChange(key)}>{name}{Boolean(n) && <> <b class="count">{n}</b></>}</button>)}</div>;
}
function Order<T extends string>({ of, value, onChange }: { of: readonly (readonly [T, string])[]; value: T; onChange: (now: T) => void }) {
  return <select class="order" aria-label={a.order} value={value} onChange={(e) => onChange(e.currentTarget.value as T)}>{of.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>;
}
/** What a list is asked for stays in its address: a link to it, a page loaded again and the way back all show the same. */
export function useAsked<T extends Record<string, string>>(usual: T) {
  const [asked, setAsked] = useState<T>(() => ({ ...usual, ...Object.fromEntries([...new URLSearchParams(location.search)].filter(([k]) => k in usual)) }));
  const change = (part: Partial<T>) => {
    const next = { ...asked, ...part };
    setAsked(next);
    const said = new URLSearchParams(Object.entries(next).filter(([k, v]) => v !== usual[k])).toString();
    history.replaceState(history.state, "", ofDomain(location.pathname + (said && `?${said}`)));
  };
  return [asked, change] as const;
}

const STANDS = { waiting: "isWaiting", public: "isPublic", private: "isPrivate", refused: "isRefused" } as const;
const Standing = ({ of }: { of: AdminQuiz["standing"] }) => <span class={`state-tag ${of}`}>{a[STANDS[of]]}</span>;
const makerOf = ({ maker }: AdminQuiz) => (maker ? maker.name || maker.email : a.ofSite);

type Show = "all" | AdminQuiz["standing"];
type QuizSort = "newest" | "played" | "title";
function Quizzes() {
  const waiting = useWaiting();
  const [{ search, show, sort }, change] = useAsked<{ search: string; show: string; sort: string }>({ search: "", show: "all", sort: "newest" });
  const found = useList<AdminQuiz>("/api/admin/quizzes", new URLSearchParams({ search, show, sort, lang: lang.value }).toString());
  useEffect(() => void loadMe(), []); // how many wait
  return (
    <>
      <search class="find">
        <Search value={search} hint={a.findQuiz} onChange={(search) => change({ search })} />
        <Choices<Show> of={[["all", a.all], ["waiting", a.waiting, waiting], ["public", a.public], ["private", a.private], ["refused", a.refused]]} value={show as Show} onChange={(show) => change({ show })} />
        {show !== "waiting" && <Order<QuizSort> of={[["newest", a.newest], ["played", a.played], ["title", a.byTitle]]} value={sort as QuizSort} onChange={(sort) => change({ sort })} />}
      </search>
      <Listed of={found} what="quiz" none={show === "waiting" && !search ? a.noneWaiting : a.none}>
        {(q) => (
          <li key={q.id}>
            <a href={ofDomain(`/admin/quizzes/${q.id}`)}>
              <span>
                <strong>{nameOf(q.title)}</strong>
                <small>{[makerOf(q), q.sharedAt ? `${a.sent} ${momentOf(q.sharedAt)}` : q.createdAt ? dayOf(q.createdAt) : "", counted(q.questions, "question"), counted(q.games, "game")].filter(Boolean).join(" · ")}</small>
              </span>
              <Standing of={q.standing} />
            </a>
          </li>
        )}
      </Listed>
    </>
  );
}

type PersonSort = "newest" | "name" | "quizzes";
function People() {
  const [{ search, now, sort }, change] = useAsked<{ search: string; now: string; sort: string }>({ search: "", now: "", sort: "newest" });
  const [of, setOf] = useState<AdminPerson | null>(null); // whose searches are being changed
  const [changed, setChanged] = useState<Record<string, number>>({});
  const { act, busy, failed } = useAct();
  const found = useList<AdminPerson>("/api/admin/people", new URLSearchParams({ search, sort, ...(now && { now }) }).toString());
  return (
    <>
      <search class="find">
        <Search value={search} hint={a.findPerson} onChange={(search) => change({ search })} />
        <Choices<"" | "1"> of={[["", a.everyone], ["1", a.signedInNow]]} value={now as "" | "1"} onChange={(now) => change({ now })} />
        <Order<PersonSort> of={[["newest", a.newest], ["name", a.byName], ["quizzes", a.byQuizzes]]} value={sort as PersonSort} onChange={(sort) => change({ sort })} />
      </search>
      <Listed of={found} what="person" none={a.none}>
        {(p) => (
          <li key={p.email} class="person">
            <span>
              <strong>{p.name || a.noName}</strong>
              <small class="email">{p.email}</small>
              <small>{a.made} {dayOf(p.createdAt)} · {[p.google && "Google", p.password && a.password].filter(Boolean).join(", ")}{p.quizzes > 0 && <> · <a href={ofDomain(`/admin/quizzes?${new URLSearchParams({ search: p.email })}`)}>{counted(p.quizzes, "quiz")}</a></>}</small>
              {p.signedIn > 0 && <small class="here"><i />{a.isHere} {a.onDevices} {counted(p.signedIn, "device")}, {a.since2} {momentOf(p.since!)}</small>}
              <small>{a.searchesOf}: {num(changed[p.email] ?? p.searches)} · <button type="button" class="link" aria-label={`${a.searchesChange}: ${a.searchesOf}, ${p.email}`} onClick={() => setOf({ ...p, searches: changed[p.email] ?? p.searches })}>{a.searchesChange}</button></small>
            </span>
          </li>
        )}
      </Listed>
      {of && (
        <Dialog label={a.searchesOf} onClose={() => setOf(null)}>
          <form class="share" onSubmit={(e) => {
            e.preventDefault();
            const searches = Number(new FormData(e.currentTarget).get("searches"));
            void act(async () => {
              await call("PUT", ofDomain("/api/admin/people/searches"), { email: of.email, searches });
              setChanged((now) => ({ ...now, [of.email]: searches }));
              setOf(null);
            });
          }}>
            <h2>{a.searchesOf}</h2>
            <p>{of.name || a.noName}<br /><small class="email">{of.email}</small></p>
            <label>{fill(a.searchesHint, { n: num(MOST_SEARCHES) })}<input name="searches" type="number" inputMode="numeric" min={1} max={MOST_SEARCHES} step={1} required defaultValue={String(of.searches)} /></label>
            {failed && <p class="error" role="alert">{failed}</p>}
            <button type="submit" class="btn" disabled={busy}>{a.save}</button>
          </form>
        </Dialog>
      )}
    </>
  );
}

function Games() {
  const found = useList<AdminGame>("/api/admin/games", "");
  const ended = (g: AdminGame) => (g.how === "finished" ? a.finished : g.how ? fill(a[g.how], { n: Math.min(g.seen + 1, g.questions), all: g.questions }) : a.goesOn);
  return (
    <>
      <p>{a.historyHint}</p>
      <Listed of={found} what="game" none={a.noGames}>
        {(g) => (
          <li key={g.id}>
            <span>
              <strong>{nameOf(g.title)}</strong>
              <small>{momentOf(g.began)} · {a[g.way]}</small>
              <small class={g.how ?? "goes-on"}>{ended(g)}{g.score !== null && g.how && ` · ${rightOf(Math.round(g.score / 10))}`}</small>
            </span>
            <b>{counted(g.players, "player")}</b>
          </li>
        )}
      </Listed>
    </>
  );
}

// ---------------------------------------------------------------- one quiz, whole

/** Words in each language that has them: whoever approves a quiz reads both. */
const Both = ({ of }: { of: Text }) => <>{(["ro", "en"] as const).filter((l) => of[l].trim()).map((l) => <span key={l} class="in-lang" lang={l}>{of[l]}</span>)}</>;

/** Its picture or video: nobody can approve what they did not see. */
const Seen = ({ file, waits }: { file?: File; waits: boolean }) =>
  !file ? <p class="error">{waits ? a.fileWaits : a.fileBad}</p>
    : file.kind === "picture" ? <img class="media-shown" src={file.small} alt={t.picture} width={file.width} height={file.height} loading="lazy" />
      : <video class="media-shown" src={file.small} poster={file.poster} controls playsInline preload="none" width={file.width} height={file.height} />;

function Shown({ slide, n, quiz, files, waits }: { slide: Slide; n: number; /** Where a note on it is kept; none for a warm-up question. */ quiz?: string } & Pick<AdminQuizFull, "files" | "waits">) {
  if (slide.type === "info") return <li class="card"><b class="nth">{n}</b><h3><Both of={slide.text} /></h3>{filled(slide.body) && <p><Both of={slide.body} /></p>}</li>;
  const seen = slide.media && <Seen file={files[slide.media.id]} waits={waits} />;
  const unfinished = slideProblems(slide).length > 0 && <p class="error">{a.unfinished}</p>;
  if (slide.type === "video") return <li class="card"><b class="nth">{n}</b><h3>{filled(slide.text) ? <Both of={slide.text} /> : t.videoPage}</h3>{seen}{unfinished}</li>;
  return (
    <li class="card" id={quiz && slide.id && placeOf(slide.id)} tabIndex={-1}>
      <b class="nth">{n}</b>
      <h3><Both of={slide.text} /></h3>
      {seen}
      <ul>
        {slide.options.filter((o) => filled(o.text)).map((o, i) => <li key={i} class={o.correct ? "right" : ""}><Icon name={o.correct ? "check" : "close"} /><span><Both of={o.text} />{o.correct && <span class="spoken">({a.right})</span>}</span></li>)}
      </ul>
      {filled(slide.reference) && <p class="fine"><Icon name="book" /><span><Both of={slide.reference} /></span></p>}
      {slide.explanation && <p class="explains"><Both of={slide.explanation} /></p>}
      {!slide.showText && <p class="fine"><Icon name="ear" />{a.readAloud}</p>}
      {slide.source && <p class="fine"><span>{a.source} <Source of={slide.source} /></span></p>}
      {slide.tags && slide.tags.length > 0 && <p class="fine"><span>{a.about} {slide.tags.map((x) => [x.ro, x.en].filter(Boolean).join(" / ")).join(", ")}</span></p>}
      {unfinished}
      {quiz && slide.id && <OwnNote key={slide.id} id={slide.id} quiz={quiz} />}
    </li>
  );
}

/** Which of these have a note, each a way to it: a quiz is long. */
function Noted({ slides }: { slides: Slide[] }) {
  const all = useStore(notes)?.all ?? {}, noted = slides.flatMap((s, i) => (s.type === "question" && s.id && all[s.id] ? [{ id: s.id, n: i + 1 }] : []));
  return noted.length ? <p class="noted-ones"><Icon name="pencil" /><span>{a.notedOnes} {noted.map(({ id, n }) => <a key={id} href={`${location.pathname}${location.search}#${placeOf(id)}`} aria-label={fill(a.notedOne, { n })}>{n}</a>)}</span></p> : null;
}

function Read({ id }: { id: string }) {
  const [quiz, setQuiz] = useState<AdminQuizFull | null>(null);
  const [failed, setFailed] = useState("");
  const [said, setSaid] = useState("");
  const [refusing, setRefusing] = useState(false);
  const [closing, setClosing] = useState(false);
  const [next, setNext] = useState<string | null>(null);
  const { act, busy, failed: refused } = useAct();
  const [site] = useState(shown); // the domain this quiz is on, for as long as it is open
  const at = `/api/admin/quizzes/${id}`;
  const load = () => Promise.all([call<AdminQuizFull>("GET", ofDomain(at, site)), loadNotes(site)]).then(([quiz]) => setQuiz(quiz), (e) => setFailed(wordsOf(e)));
  useEffect(() => void load(), []);
  useEffect(() => void (quiz && toPlace(location.hash)), [quiz !== null]); // from the list of notes

  const decide = (how: "approve" | "refuse", body: object, words: string) => act(async () => {
    try {
      setQuiz(await call<AdminQuizFull>("POST", ofDomain(`${at}/${how}`, site), { version: quiz!.version, ...body }));
      setSaid(words);
    } catch (e) {
      if (!(e instanceof Failed && (e.fault === "changed" || e.fault === "preparing"))) throw e;
      await load();
      if (e.fault === "preparing") return;
      setSaid(a.changedNow);
      return scrollTo(0, 0);
    }
    void loadMe();
    const { some } = await call<Some<AdminQuiz>>("GET", ofDomain("/api/admin/quizzes?show=waiting", site));
    setNext(some[0]?.id ?? null);
    scrollTo(0, 0);
  });
  const setLink = (on: boolean) => act(async () => {
    try {
      setQuiz(await call<AdminQuizFull>("PUT", ofDomain(`${at}/link`, site), { on }));
      setSaid(on ? a.linkOpenNow : a.linkClosedNow);
    } catch (e) {
      if (!(e instanceof Failed && e.fault === "changed")) throw e;
      await load();
      setSaid(a.changedNow);
    }
    scrollTo(0, 0);
  });
  if (!quiz) return <Page title={a.quizzes}>{failed ? <p class="error" role="alert">{failed}</p> : <Loading />}</Page>;
  const { standing, maker, problems, why, link } = quiz, { slides, description, keywords, about, source } = quiz.quiz;
  const waits = standing === "waiting";
  return (
    <Page title={<Both of={quiz.quiz.title} />} look="admin read" lead={[site, maker ? [maker.name, maker.email].filter(Boolean).join(", ") : a.ofSite, quiz.createdAt && dayOf(quiz.createdAt), counted(quiz.questions, "question"), counted(quiz.games, "game")].filter(Boolean).join(" · ")}>
      <div class="stand-row"><div class="row"><Standing of={standing} />{link && <span class="state-tag private">{link === "open" ? a.linkOpen : a.linkClosed}</span>}</div><div class="row">{standing === "public" && <button type="button" class="btn small quiet" onClick={() => shareQuiz({ id, title: quiz.quiz.title }, { site: site ?? undefined })}><Icon name="share" />{t.share}</button>}<a class="btn small quiet" {...(site ? { href: pageOn(site, address(`/panel/${id}`)), target: "_blank" } : { href: `/panel/${id}` })}><Icon name="pencil" />{a.editIt}</a>{maker && standing === "public" && <button type="button" class="btn small quiet" disabled={busy} onClick={() => setRefusing(true)}>{a.takeOut}</button>}{link && <button type="button" class="btn small quiet" disabled={busy} onClick={() => (link === "open" ? setClosing(true) : void setLink(true))}>{link === "open" ? a.closeLink : a.openLink}</button>}</div></div>
      {!waits && refused && <p class="error" role="alert">{refused}</p>}
      {said && (
        <div class="card decided" role="status">
          <p>{said}</p>
          {!waits && <div class="row">{next && <a class="btn small" href={ofDomain(`/admin/quizzes/${next}`, site)} onClick={(e) => (e.preventDefault(), go(ofDomain(`/admin/quizzes/${next}`, site), { replace: true }))}>{a.nextOne}</a>}<a class="btn small quiet" href={ofDomain("/admin/quizzes?show=waiting")} onClick={(e) => (e.preventDefault(), history.length > 1 ? history.back() : go(ofDomain("/admin/quizzes", site)))}>{a.toList}</a></div>}
        </div>
      )}
      {standing === "refused" && why && <p class="card">{a.saidWhy} <b>{why}</b></p>}
      {(filled(description) || keywords?.length || about || source) && (
        <div class="card about-it">
          {filled(description) && <p><Both of={description} /></p>}
          {about && filled(about) && <p class="fine">{a.about} {[about.ro, about.en].filter(Boolean).join(" / ")}</p>}
          {Boolean(keywords?.length) && <p class="fine">{a.keywords} {keywords!.map((x) => [x.ro, x.en].filter(Boolean).join(" / ")).join(", ")}</p>}
          {source && <p class="fine">{a.source} <Source of={source} /></p>}
        </div>
      )}
      <Noted slides={slides} />
      <ol class="slides">{slides.map((s, i) => <Shown key={i} slide={s} n={i + 1} quiz={id} files={quiz.files} waits={quiz.waits} />)}</ol>
      {quiz.quiz.warmUp?.on && quiz.quiz.warmUp.questions.length > 0 && <><h2>{t.warmUp}</h2><ol class="slides">{quiz.quiz.warmUp.questions.map((q, i) => <Shown key={i} slide={q} n={i + 1} files={{}} waits={false} />)}</ol></>}
      {waits && (
        <div class="decide">
          {problems.length > 0 && <p class="error">{a.unfinished}</p>}
          {quiz.waits && <p class="error" role="status">{a.fileWaits} <button type="button" class="link" onClick={() => void load()}>{t.again}</button></p>}
          {refused && <p class="error" role="alert">{refused}</p>}
          <div>
            <button type="button" class="btn quiet" disabled={busy} onClick={() => setRefusing(true)}>{a.refuse}</button>
            <button type="button" class="btn" disabled={busy || quiz.waits || problems.length > 0} onClick={() => decide("approve", {}, a.approved)}><Icon name="check" />{a.approve}</button>
          </div>
        </div>
      )}
      {closing && (
        <Dialog label={a.closeLinkAsk} onClose={() => setClosing(false)}>
          <div class="share">
            <h2>{a.closeLinkAsk}</h2>
            <p>{a.closeLinkHint}</p>
            <button type="button" class="btn" onClick={() => (setClosing(false), void setLink(false))}>{a.closeLink}</button>
          </div>
        </Dialog>
      )}
      {refusing && (
        <Dialog label={waits ? a.refuseAsk : a.takeOutAsk} onClose={() => setRefusing(false)}>
          <form class="share" onSubmit={(e) => {
            e.preventDefault();
            const why = String(new FormData(e.currentTarget).get("why") ?? "");
            setRefusing(false);
            void decide("refuse", { why }, a.refusedNow);
          }}>
            <h2>{waits ? a.refuseAsk : a.takeOutAsk}</h2>
            <p>{a.refuseHint}</p>
            <label>{a.refuseWhy}<textarea name="why" rows={3} maxLength={LIMITS.why} /></label>
            <button type="submit" class="btn">{waits ? a.refuse : a.takeOut}</button>
          </form>
        </Dialog>
      )}
    </Page>
  );
}
