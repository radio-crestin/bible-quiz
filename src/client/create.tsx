import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import { siteFacts } from "./api";
import { asked } from "./draft";
import { go } from "./route";
import { store, useStore } from "./store";
import { Icon } from "./ui";
import { t } from "./words";

/** The longest wish, in letters. */
const LONGEST = 500;

const hasAI = store<boolean | null>(null);
/** Whether an AI chooses questions here; null until it is known. */
export function useAI() {
  const ai = useStore(hasAI);
  useEffect(() => void (ai === null && siteFacts().then((site) => hasAI.set(site.ai), () => {})), []);
  return ai;
}

/** Where people say in their own words what quiz they want: one line that grows with what is typed, and the button in it. */
export function WishBox({ wish, onWish, onSend, busy = false }: { wish: string; onWish: (wish: string) => void; onSend: (wish: string) => void; busy?: boolean }) {
  const box = useRef<HTMLTextAreaElement>(null), ready = wish.trim().length > 2 && !busy;
  useLayoutEffect(() => {
    const { style, scrollHeight } = box.current!;
    style.height = "0";
    style.height = `${box.current!.scrollHeight || scrollHeight}px`;
  }, [wish]);
  return (
    <form class="wish-box" onSubmit={(e) => (e.preventDefault(), ready && onSend(wish))}>
      <Icon name="spark" />
      <textarea
        id="wish" ref={box} rows={1} value={wish} maxLength={LONGEST} placeholder={t.wishHint} aria-label={t.wish} aria-describedby="wish-goes" enterkeyhint="go"
        onInput={(e) => onWish(e.currentTarget.value.replace(/\n/g, " "))}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.isComposing) (e.preventDefault(), ready && onSend(wish)); }}
      />
      <button type="submit" class="round" disabled={!ready} aria-label={t.wishSend} title={t.wishSend}><Icon name="next" /></button>
    </form>
  );
}

/** What else people could want: each a tap, and the quiz is on its way. */
export const Ideas = ({ onSend, busy }: { onSend: (wish: string) => void; busy?: boolean }) => (
  <div class="ideas" role="group" aria-label={t.ideas}>
    <a href="/make/random"><Icon name="dice" />{t.surprise}</a>
    {[t.wishOne, t.wishTwo, t.wishThree].map((idea) => <button key={idea} type="button" disabled={busy} onClick={() => onSend(idea)}>{idea}</button>)}
  </div>
);
/** Who gets what they write. */
export const WishGoes = () => <p id="wish-goes" class="fine">{t.wishGoes} <a href="/privacy#wish">{t.privacy}</a></p>;

/** On the first page: a quiz of one's own begins with saying what it is about. Without an AI there are random questions, and the search by hand. */
export function Create() {
  const ai = useAI(), wish = useStore(typed);
  const send = (wish: string) => (asked(wish), typed.set(""), go("/make"));
  return (
    <section class="create" aria-labelledby="create">
      <h2 id="create">{t.create}</h2>
      {ai === false
        ? <div class="ideas"><a href="/make/random"><Icon name="dice" />{t.surprise}</a><a href="/make"><Icon name="search" />{t.make}</a></div>
        : <><WishBox wish={wish} onWish={typed.set} onSend={send} busy={ai === null} /><Ideas onSend={send} busy={ai === null} /><WishGoes /></>}
    </section>
  );
}
/** What is typed on the first page and not sent yet: it is still there for whoever looks at a quiz in between. */
const typed = store("");
