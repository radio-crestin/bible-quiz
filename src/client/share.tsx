import { useState } from "preact/hooks";
import { pick } from "../shared/text";
import { Failed, type QuizCard, type QuizFull, me, quizzes } from "./api";
import { useAct } from "./online";
import { store, useStore } from "./store";
import { Dialog, Icon } from "./ui";
import { lang, t } from "./words";

/** A finished quiz that somebody has just left the editor of: My quizzes then asks whether to share it, once for each. */
export const justSaved = store<string | null>(null);

type Shareable = Pick<QuizCard, "id" | "title"> & { shared: NonNullable<QuizCard["shared"]> };

/** Where a quiz stands, in a few words. */
export const standing = ({ standing }: Shareable["shared"]) => ({ private: t.private, waiting: t.standsWaiting, public: t.public, refused: t.standsRefused })[standing];
export const Stands = ({ shared }: { shared: Shareable["shared"] }) => <span class={`state-tag ${shared.standing}`}>{standing(shared)}</span>;

/** What a maker reads of a refusal, with the reason if there is one. */
export const WhyNot = ({ why }: { why: string | null | undefined }) => (why ? <p class="why-not"><b>{t.refusedWhy}</b> {why}</p> : null);

/** Whether a quiz is for everyone: what that means, and a yes or a no; later, where it stands, and the way back. */
export function Share({ quiz, onClose, onChange, onProblems }: { quiz: Shareable; onClose: () => void; onChange: (now: QuizFull) => void; onProblems: () => void }) {
  const owner = Boolean(useStore(me)?.owner);
  const { act, busy, failed } = useAct();
  const [sent, setSent] = useState(false);
  const { standing: stands, asked, why } = quiz.shared;
  const say = (on: boolean) => act(async () => {
    try {
      onChange(await quizzes.share(quiz.id, on));
      if (on) setSent(true);
      else onClose(); // it was answered: `close` has nothing to add
    } catch (e) {
      if (e instanceof Failed && e.fault === "problems") return onProblems();
      throw e;
    }
  });
  // Closed without a word is a "not now": it is not asked again by itself, but the button stays.
  const close = () => {
    if (stands === "private" && !asked && !sent) void quizzes.share(quiz.id, false).then(onChange, () => {});
    onClose();
  };
  const name = pick(quiz.title, lang.value) || t.untitled;
  const yes = (words: string) => <button type="button" class="btn big" disabled={busy} onClick={() => say(true)}>{words}</button>;
  const no = (words: string, then: () => unknown = () => say(false)) => <button type="button" class="btn quiet" disabled={busy} onClick={then}>{words}</button>;
  const trouble = failed && <p class="error" role="alert">{failed}</p>;
  let title: string = t.shareAsk, inside = (
    <>
      <ul class="means">
        <li><Icon name="people" />{t.shareMeans1}</li>
        <li><Icon name="person" />{t.shareMeans2}</li>
        <li><Icon name={owner ? "check" : "eye"} />{owner ? t.shareMeansOwner : t.shareMeans3}</li>
      </ul>
      {trouble}
      {yes(t.shareYes)}
      {no(t.shareNo, asked ? onClose : undefined)}
      {!asked && <p class="fine">{t.shareLater}</p>}
    </>
  );
  if (sent) [title, inside] = [owner ? t.shareIsOn : t.shareSent, <>{!owner && <p>{t.shareSentHint}</p>}<button type="button" class="btn big" onClick={onClose}>{t.shareOk}</button></>];
  else if (stands === "waiting") [title, inside] = [t.standsWaiting, <><p>{t.waitingHint}</p>{trouble}{no(t.takeBack)}</>];
  else if (stands === "public") [title, inside] = [t.shareIsOn, <>{!owner && <p>{t.publicHint}</p>}{trouble}{no(t.makePrivate)}</>];
  else if (stands === "refused") [title, inside] = [t.standsRefused, <><WhyNot why={why} /><p>{t.refusedHint}</p>{trouble}{yes(t.shareAgain)}</>];
  return (
    <Dialog label={title} onClose={close}>
      <div class="share"><small>{name}</small><h2>{title}</h2>{inside}</div>
    </Dialog>
  );
}
