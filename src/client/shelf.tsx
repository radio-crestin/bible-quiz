import { useState } from "preact/hooks";
import { pick } from "../shared/text";
import type { QuizCard } from "./api";
import { Cover, Picture } from "./art";
import { Create } from "./create";
import { Find } from "./find";
import { WaitingNow } from "./online";
import { pictureOf } from "./pictures";
import { StartDialog } from "./start";
import { Words } from "./ui";
import { counted, lang, t } from "./words";

/** For whoever wants a certain quiz: say what it is about, go where people wait, or pick one from all that there are. */
export function Shelf() {
  const [open, setOpen] = useState<QuizCard | null>(null);
  return (
    <div class="home">
      <WaitingNow title={t.waitingNow} />
      <Create />
      <h2 id="pick">{t.pickOne}</h2>
      <Find keep>
        {(some, told) => (
          <ul class="covers" aria-labelledby="pick">
            {some.map((q, i) => ({ q, i, src: pictureOf(q.id) })).map(({ q, i, src }) => (
              <li key={q.id} style={{ "--n": i % 24 }}>
                <button type="button" class="cover" onClick={() => setOpen(q)}>
                  {src ? <Picture src={src} /> : <Cover seed={q.id}><Words of={q.title} /></Cover>}
                  <span class="cover-text">
                    {src && <strong><Words of={q.title} /></strong>}
                    {counted(q.questions, "question")}
                    {told(q.id) && <b>{told(q.id)}</b>}
                    {q.keywords?.length ? <small>{q.keywords.slice(0, 3).map((k) => pick(k, lang.value)).join(" · ")}</small> : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Find>
      {open && <StartDialog quiz={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
