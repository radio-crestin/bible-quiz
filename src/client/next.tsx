import { useEffect, useState } from "preact/hooks";
import type { QuizCard } from "./api";
import { Window } from "./art";
import { notPlayed } from "./mine";
import { useAct } from "./online";
import { Icon, Words } from "./ui";
import { counted } from "./words";

/** What a player may suggest to play next: quizzes that this browser has not played. `picked`: the one they suggest now, or null. */
export function NextOnes({ title, hint, picked, onPick }: { title: string; hint: string; picked: string | null; onPick: (quiz: QuizCard) => unknown }) {
  const [some, setSome] = useState<QuizCard[]>([]);
  const { act, busy, failed } = useAct();
  useEffect(() => void notPlayed().then(setSome, () => {}), []); // an extra: the other ways are there without it
  if (!some.length) return null;
  return (
    <section class="card next-ones pop">
      <h2>{title}</h2>
      <p>{hint}</p>
      <ul class="pick-list">
        {some.map((q) => (
          <li key={q.id}><button type="button" disabled={busy} aria-pressed={picked === q.id} onClick={() => act(async () => onPick(q))}><Window seed={q.id} /><span><strong><Words of={q.title} /></strong><small>{counted(q.questions, "question")}</small></span><Icon name={picked === q.id ? "check" : "plus"} /></button></li>
        ))}
      </ul>
      {failed && <p class="error" role="alert">{failed}</p>}
    </section>
  );
}
