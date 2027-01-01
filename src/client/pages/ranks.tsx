import { EVERY, type Part, partName } from "../../shared/parts";
import { type QuestionFacts, type QuestionOrder, EASE, hardness, levelOf } from "../../shared/ranks";
import { pick } from "../../shared/text";
import { ofDomain } from "../domain";
import { Words } from "../ui";
import { lang, num } from "../words";
import { a } from "../words-admin";
import { Choices, Listed, Order, Search, useAsked, useList } from "./admin";
import { placeOf } from "./notes";

/** Every question of the site, with how many people were right and wrong, how hard we think it is, and how hard it is by both. */
export function HowAnswered() {
  const [{ search, order, part }, change] = useAsked<{ search: string; order: string; part: string }>({ search: "", order: "asked", part: "" });
  const found = useList<QuestionFacts>("/api/admin/questions", new URLSearchParams({ search, order, ...(part && { part }) }).toString());
  return (
    <>
      <p class="fine">{a.hardnessHow}</p>
      <search class="find">
        <Search value={search} hint={a.findQuestion} onChange={(search) => change({ search })} />
        <Choices<Part | ""> of={[["", a.all], ...EVERY.map((one) => [one, pick(partName(one), lang.value)] as const)]} value={part as Part | ""} onChange={(part) => change({ part })} />
        <Order<QuestionOrder> of={[["asked", a.mostAsked], ["hard", a.hardest], ["easy", a.easiest], ["off", a.mostOff]]} value={order as QuestionOrder} onChange={(order) => change({ order })} />
      </search>
      <Listed of={found} what="question" none={a.none}>{(q) => <Fact key={q.id} q={q} />}</Listed>
    </>
  );
}

function Fact({ q: { id, text, quiz, part, level, asked, hits, ease } }: { q: QuestionFacts }) {
  const now = hardness(ease), words = { 1: a.levelEasy, 2: a.levelMedium, 3: a.levelHard };
  return (
    <li class="fact">
      <a href={`${ofDomain(`/admin/quizzes/${quiz.id}`)}#${placeOf(id)}`}>
        <span>
          <strong><Words of={text} /></strong>
          <small>{[part && pick(partName(part), lang.value), pick(quiz.title, lang.value)].filter(Boolean).join(" · ")}</small>
          {asked > 0 ? <small class="rights"><b class="good">{num(hits)} {a.rightOnes}</b><b class="bad">{num(asked - hits)} {a.wrongOnes}</b><span>{Math.round((100 * hits) / asked)}%</span></small> : <small>{a.notAsked}</small>}
        </span>
        <span class={`hardness h${levelOf(ease)}`}><b>{now}</b><small>{words[levelOf(ease)]}</small><small>{a.weThink} {words[level]} ({hardness(EASE[level])})</small></span>
      </a>
    </li>
  );
}
