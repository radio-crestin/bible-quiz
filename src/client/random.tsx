import { useEffect, useState } from "preact/hooks";
import { RESURSE_CRESTINE, THEMES } from "../shared/limits";
import { COUNTS, drawName } from "../shared/random";
import { pick } from "../shared/text";
import { type Subject, quizzes, siteFacts, wordsOf } from "./api";
import { Source } from "./find";
import { Ways } from "./online";
import { store, useStore } from "./store";
import { Dialog, Icon } from "./ui";
import { counted, lang, num, t } from "./words";

type Theme = Exclude<(typeof THEMES)[number], "general">;
/** What was chosen last, for the next time the window opens. */
let last = { count: 15, theme: null as Theme | null, key: "" };
const hasAI = store<boolean | null>(null);
/** Whether an AI chooses questions here; null until it is known. */
export function useAI() {
  const ai = useStore(hasAI);
  useEffect(() => void (ai === null && siteFacts().then((site) => hasAI.set(site.ai), () => {})), []);
  return ai;
}

/** The two ways to a quiz of one's own, above the ready ones. */
export function Starters() {
  const [open, setOpen] = useState(false);
  const ai = useAI();
  return (
    <div class="starters">
      <button type="button" class="btn way" onClick={() => setOpen(true)}><Icon name="dice" /><span><b>{t.random}</b><small>{t.randomHint}</small></span></button>
      <a class="btn way" href="/make"><Icon name={ai ? "spark" : "pencil"} /><span><b>{t.makeTitle}</b><small>{ai ? t.makeHint : t.makeHintByHand}</small></span></a>
      {open && <RandomSet onClose={() => setOpen(false)} />}
    </div>
  );
}

/** How many questions, and about what; the rest is how to play them, as for any quiz. */
function RandomSet({ onClose }: { onClose: () => void }) {
  const [{ count, theme, key }, setChosen] = useState(last);
  const [subjects, setSubjects] = useState<Subject[] | null>(null);
  const [failed, setFailed] = useState("");
  const load = () => (setFailed(""), void quizzes.subjects().then(setSubjects, (e) => setFailed(wordsOf(e))));
  useEffect(load, []);
  const put = (part: Partial<typeof last>) => setChosen((now) => (last = { ...now, ...part }));

  const known = (subjects ?? []).filter((s) => s.key), of = known.filter((s) => (!theme || s.theme === theme) && (!key || s.key === key));
  // A subject may have fewer questions than the numbers to choose from: then all it has is the most.
  const has = subjects ? of.reduce((n, s) => n + s.questions, 0) : Infinity;
  const most = COUNTS.at(-1)!, counts = [...COUNTS.filter((n) => n < has), ...(has <= most ? [has] : [])];
  const many = counts.includes(count) ? count : counts.findLast((n) => n < count) ?? counts[0]!;
  const id = drawName({ count: many, about: key || theme });
  return (
    <Dialog onClose={onClose} label={t.random}>
      <div class="random-set">
        <h2>{t.random}</h2>
        <h3 id="how-many">{t.howMany}</h3>
        <div class="themes" role="group" aria-labelledby="how-many">{counts.map((n) => <button key={n} type="button" class="theme" aria-pressed={n === many} onClick={() => put({ count: n })}>{num(n)}</button>)}</div>
        <h3 id="about-what">{t.aboutWhat}</h3>
        <div class="themes" role="group" aria-labelledby="about-what">
          {([null, ...THEMES.filter((x) => x !== "general")] as (Theme | null)[]).map((x) => <button key={x} type="button" class="theme" aria-pressed={theme === x} onClick={() => put({ theme: x, key: "" })}>{x ? t[x] : t.wholeBible}</button>)}
        </div>
        {theme && known.length > 0 && (
          <select class="about" aria-label={t[theme]} value={key} onChange={(e) => put({ key: e.currentTarget.value })}>
            <option value="">{t[`${theme}All`]}</option>
            {known.filter((s) => s.theme === theme).map((s) => <option key={s.key} value={s.key}>{pick(s.about!, lang.value)} ({counted(s.questions, "question")})</option>)}
          </select>
        )}
        {failed && theme && <p class="error" role="alert">{failed} <button type="button" class="link" onClick={load}>{t.again}</button></p>}
        <Ways key={id} quiz={{ id, public: true }} />
        <p class="fine">{t.othersEachTime}. {t.source} <Source of={RESURSE_CRESTINE} /></p>
      </div>
    </Dialog>
  );
}
