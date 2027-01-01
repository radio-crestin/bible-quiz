import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import { type Site, type Step, me, siteFacts } from "./api";
import { asked } from "./draft";
import { go } from "./route";
import { store, useStore } from "./store";
import { Icon } from "./ui";
import { t } from "./words";

/** The longest wish, in letters. */
const LONGEST = 500;

const facts = store<Site | null>(null);
function useSite() {
  const site = useStore(facts);
  useEffect(() => void (!site && siteFacts().then(facts.set, () => {})), []);
  return site;
}
/** Whether people can describe a quiz here; null until it is known. */
export const useAI = () => useSite()?.ai ?? null;

const STEPS: Step[] = ["verses", "questions", "choosing"];
/**
 * Where people say in their own words what quiz they want: one line that grows with what is typed, and the button in it.
 * `works`: while it is looked for, the steps that the server told of so far; the last one is being done now. Then the box itself shows them.
 */
export function WishBox({ wish, onWish, onSend, busy = false, works }: { wish: string; onWish: (wish: string) => void; onSend: (wish: string) => void; busy?: boolean; works?: Step[] | null }) {
  const box = useRef<HTMLTextAreaElement>(null), ready = wish.trim().length > 2 && !busy;
  const grow = () => {
    const { style, scrollHeight } = box.current!;
    style.height = "0";
    style.height = `${box.current!.scrollHeight || scrollHeight}px`;
  };
  useLayoutEffect(grow, [wish]);
  useEffect(() => {
    let width = 0; // its lines break elsewhere once it is wider or narrower, or the site's letters have come
    const seen = new ResizeObserver(([at]) => at!.contentRect.width !== width && ((width = at!.contentRect.width), grow()));
    seen.observe(box.current!);
    void document.fonts?.ready.then(() => box.current && grow());
    return () => seen.disconnect();
  }, []);
  const now = works?.at(-1), names = { verses: t.stepVerses, questions: t.stepQuestions, choosing: t.stepChoosing };
  const isDone = (step: Step) => step !== now && Boolean(works?.includes(step)); // a quick search passes over some: those are never ticked
  return (
    <form class={`wish-box ${works ? "works" : ""}`} aria-busy={Boolean(works)} onSubmit={(e) => (e.preventDefault(), ready && onSend(wish))}>
      {works ? <i class="turns" /> : <Icon name="search" />}
      <textarea
        id="wish" ref={box} readOnly={Boolean(works)} rows={1} value={wish} maxLength={LONGEST} placeholder={t.wishHint} aria-label={t.wish} aria-describedby="wish-goes" enterkeyhint="go"
        onInput={(e) => onWish(e.currentTarget.value.replace(/\n/g, " "))}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.isComposing) (e.preventDefault(), ready && onSend(wish)); }}
      />
      <button type="submit" class="round" disabled={!ready} aria-label={t.wishSend} title={t.wishSend}><Icon name="next" /></button>
      {works && (
        <ol class="steps-now">
          {STEPS.map((step) => <li key={step} class={isDone(step) ? "done" : step === now ? "now" : ""} aria-current={step === now ? "step" : undefined}><i>{isDone(step) && <Icon name="check" />}</i>{names[step]}{isDone(step) && <span class="spoken">({t.stepDone})</span>}</li>)}
        </ol>
      )}
      <div role="status"><span class="spoken">{now ? names[now] : ""}</span></div>
    </form>
  );
}

/** The way to the page where people put a quiz together themselves. */
const MakeOwn = () => <a class="make-own" href="/make" aria-label={t.create} title={t.create}><Icon name="plus" />{t.createShort}</a>;

/** What else people could want: each a tap, and the quiz is on its way. */
export const Ideas = ({ onSend, busy, own }: { onSend: (wish: string) => void; busy?: boolean; /** Ends with the way to a quiz of their own. */ own?: boolean }) => (
  <div class="ideas" role="group" aria-label={t.ideas}>
    <a href="/make/random"><Icon name="dice" />{t.surprise}</a>
    {[t.wishOne, t.wishTwo, t.wishThree].map((idea) => <button key={idea} type="button" disabled={busy} onClick={() => onSend(idea)}>{idea}</button>)}
    {own && <MakeOwn />}
  </div>
);
/** Why there are no questions, and the way on: signing in, or an email to us for more a day. */
export function WishFailed({ fault, words, onSign }: { fault: string; words: string; onSign: () => void }) {
  const site = useSite(), who = useStore(me);
  if (!words) return null;
  return (
    <div class="error wish-failed" role="alert">
      <p>{words}</p>
      {fault === "ai-nobody" && <button type="button" class="btn small" onClick={onSign}>{t.signIn}</button>}
      {fault === "ai-often" && who && site && <p>{t.writeToUs} <a class="link" href={`mailto:${site.contact}?subject=${encodeURIComponent(t.moreSubject)}&body=${encodeURIComponent(`${t.moreBody} ${who.email}`)}`}>{site.contact}</a></p>}
    </div>
  );
}
/** Who gets what they write. */
export const WishGoes = () => <p id="wish-goes" class="fine">{t.wishGoes} <a href="/privacy#wish">{t.privacy}</a></p>;

/** On the first page: a quiz of one's own begins with saying what it is about. Where that can't be, there are random questions, and the search by hand. */
export function Create() {
  const ai = useAI(), wish = useStore(typed);
  const send = (wish: string) => (asked(wish), typed.set(""), go("/make"));
  return (
    <section class="create" aria-labelledby="create">
      <h1 id="create">{t.heroLead}</h1>
      {ai === false
        ? <div class="ideas"><a href="/make/random"><Icon name="dice" />{t.surprise}</a><MakeOwn /></div>
        : <><WishBox wish={wish} onWish={typed.set} onSend={send} busy={ai === null} /><Ideas own onSend={send} busy={ai === null} /></>}
    </section>
  );
}
/** What is typed on the first page and not sent yet: it is still there for whoever looks at a quiz in between. */
const typed = store("");
