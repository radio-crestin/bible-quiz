import { useEffect, useState } from "preact/hooks";
import type { QuizCard } from "./api";
import { Window } from "./art";
import { keepPlayed, notPlayed } from "./mine";
import { useAct } from "./online";
import { Icon, Words } from "./ui";
import { counted, t } from "./words";

/** At the end of a game: what to play next. `quizId`: the one that has just ended, which is played from now on. */
export function NextOnes({ quizId, hint = t.nextNew, onPick }: { quizId?: string; hint?: string; onPick: (quiz: QuizCard) => unknown }) {
  const [some, setSome] = useState<QuizCard[]>([]);
  const { act, busy, failed } = useAct();
  useEffect(() => {
    if (quizId) keepPlayed(quizId);
    void notPlayed().then(setSome, () => {}); // an extra: the game's own end is there without it
  }, []);
  if (!some.length) return null;
  return (
    <section class="card next-ones pop">
      <h2>{t.nextTitle}</h2>
      <p>{hint}</p>
      <ul class="pick-list">
        {some.map((q) => (
          <li key={q.id}><button type="button" disabled={busy} onClick={() => act(async () => onPick(q))}><Window seed={q.id} /><span><strong><Words of={q.title} /></strong><small>{counted(q.questions, "question")}</small></span><Icon name="next" /></button></li>
        ))}
      </ul>
      {failed && <p class="error" role="alert">{failed}</p>}
    </section>
  );
}
