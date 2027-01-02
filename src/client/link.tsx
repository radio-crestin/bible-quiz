import { useEffect, useState } from "preact/hooks";
import { isGeneral, isRandom } from "../shared/random";
import { pick } from "../shared/text";
import { Failed, type QuizCard, type QuizFull, quizzes } from "./api";
import { Invite, useAct } from "./online";
import { address } from "./route";
import { tell } from "./steps";
import { store, useStore } from "./store";
import { Dialog, Icon, QR, joinAddress, spaced } from "./ui";
import { lang, t } from "./words";

/** What is shared. `open`: what makes the link work, where it does not yet. `asks`: nobody pressed Share; they are asked whether they want to. */
interface Sent { url: string; name: string; title?: string; hint: string; /** A game's, which can be typed too. */ code?: string; open?: () => Promise<unknown>; asks?: boolean; onClose?: () => void }
/** The one window for it, over whatever is open: in a form or in another window it would be a part of those. */
const sent = store<Sent | null>(null);

/** Shares the link of a game that goes on: whoever opens it comes in, also in the middle. */
export const shareGame = (code: string, name: string, { title = t.inviteMore, hint = t.scanOr }: { title?: string; hint?: string } = {}) => sent.set({ url: joinAddress(code), name, title, hint, code });

type Quiz = Pick<QuizCard, "id" | "title"> & Partial<Pick<QuizCard, "mine" | "shared">>;
/** A quiz's own page. Random questions are no quiz with a page: their link leads to where such a game starts. */
export const quizLink = (id: string, site?: string) => (site ? `${location.protocol}//${site}` : location.origin) + address(isRandom(id) && !isGeneral(id) ? "/play" : `/quiz/${id}`);
/** Shares the link of a quiz. Its maker opens it to whoever has the link by this; anybody else has the address of a page that is open already. `onProblems`: there is still something to finish in it. */
export function shareQuiz(quiz: Quiz, { site, title, asks, onShared, onProblems, onClose }: { site?: string; title?: string; asks?: boolean; onShared?: (now: QuizFull) => void; onProblems?: () => void; onClose?: () => void } = {}) {
  const open = quiz.mine && (!quiz.shared?.link || quiz.shared.hidden) ? () => quizzes.link(quiz.id).then((now) => onShared?.(now), (e) => {
    if (!onProblems || !(e instanceof Failed) || e.fault !== "problems") throw e;
    sent.set(null);
    onProblems();
  }) : undefined;
  sent.set({ url: quizLink(quiz.id, site), name: pick(quiz.title, lang.value) || t.untitled, title, hint: t.shareHint, open, asks, onClose });
}

export function Sharing() {
  const what = useStore(sent);
  return what && <LinkWindow key={what.url} what={what} onClose={() => (sent.set(null), what.onClose?.())} />;
}

function LinkWindow({ what: { url, name, title: its, hint, code, open, asks }, onClose }: { what: Sent; onClose: () => void }) {
  const { act, busy, failed } = useAct();
  const [on, setOn] = useState(!open);
  const start = () => act(async () => { await open!(); setOn(true); });
  useEffect(() => void (open && !asks && start()), []);
  const title = asks ? t.shareReady : its ?? t.shareLink, gone = () => tell({ step: "quiz shared" });
  // The phone's own window, with all that it can send by. Closed there without a word is no mistake.
  const more = () => void navigator.share({ title: name, text: t.shareWords, url }).then(gone, () => {});
  return (
    <Dialog label={title} onClose={onClose}>
      <div class="share">{!code && <small>{name}</small>}<h2>{title}</h2>{!failed && <p>{hint}</p>}
        {failed && <p class="error" role="alert">{failed}</p>}
        {!on ? (asks || failed) && <button type="button" class="btn big" disabled={busy} onClick={start}>{failed ? t.again : <><Icon name="share" />{t.share}</>}</button> : (
          <>
            {url.startsWith(location.origin) && <QR text={url} label={url} />}
            {code && <strong class="the-code"><span class="spoken">{t.code} </span>{spaced(code)}</strong>}
            <Invite url={url} />
            {"share" in navigator && <button type="button" class="btn quiet share-more" onClick={more}><Icon name="share" />{t.shareMore}</button>}
          </>
        )}
      </div>
    </Dialog>
  );
}
