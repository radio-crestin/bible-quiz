import { z } from "zod";
import { CATEGORIES } from "../shared/limits";
import { LIMITS, info, question, quizSchema, video } from "../shared/quiz";
import { EVENTS, FEASTS, PEOPLE, TOPICS } from "./tags";
import type { Text } from "../shared/text";
import { type Fault, type QuizFull, Quizzes, Refused} from "./quizzes";

/** What ChatGPT, Claude and others can do with quizzes. One list for both ways in: the MCP server, and web MCP in the page. */
interface Tool<S extends z.ZodObject = z.ZodObject> {
  name: string;
  /** What a person reads when the assistant asks to use it. */
  title: string;
  description: string;
  input: S;
  readOnly?: boolean;
  destructive?: boolean;
  run(quizzes: Quizzes, input: z.output<S>, origin: string): Promise<unknown>;
}
const tool = <S extends z.ZodObject>(t: Tool<S>) => {
  // The MCP library asks for the input's description on every listing. Made once: it is most of the work of a request.
  const { jsonSchema } = t.input["~standard"];
  const describe = jsonSchema.input;
  let made: ReturnType<typeof describe> | undefined;
  Object.assign(jsonSchema, { input: (options: Parameters<typeof describe>[0]) => (made ??= describe(options)) });
  return t as unknown as Tool;
};

const id = z.string().min(1).max(64).describe("The quiz's id, from list_quizzes");
const taken = z.strictObject({
  type: z.literal("public"),
  id: z.string().min(1).max(64).describe("The question's id, from search_questions"),
  seconds: question.shape.seconds,
  points: z.number().int().min(0).max(LIMITS.points).optional(),
}).describe("A public question, taken as it is: the site puts it in whole, with its options, verse and source");
const slides = z.array(z.discriminatedUnion("type", [question, info, video, taken])).max(LIMITS.slides);
const quiz = quizSchema.extend({ slides }).describe(
  "The whole quiz. A question that is already there goes in by its id; your own you write whole. Write every text in Romanian (ro) and English (en). Give each question 2 to 4 options, at least one correct, and its Bible reference; or, with typed, only the right answer, which players then write themselves.",
);
const version = z.number().int().describe("The quiz's version, from get_quiz or from the answer to your last change. If the quiz changed since, read it again first");

const told = (q: QuizFull, origin: string) => ({
  id: q.id, version: q.version, url: `${origin}/panel/${q.id}`, slides: q.quiz.slides.length, public: q.public, ...(q.shared?.standing === "waiting" && { waitsForApproval: true }),
  // Slide numbers as people count them.
  problems: q.problems.map((p) => ({ slide: p.slide === null ? null : p.slide + 1, problem: p.problem })),
});

export const TOOLS: Tool[] = [
  tool({
    name: "list_quizzes",
    title: "List quizzes",
    description: "Lists Bible quizzes with their ids: the public ones that anyone can play, or the signed-in person's own (mine). It gives titles and how many questions each has, not the questions. The public ones come 100 at a time; with search, the 100 closest matches.",
    input: z.object({
      which: z.enum(["public", "mine"]).default("mine"),
      search: z.string().max(100).optional().describe("Words to look for in the titles, keywords and questions of the public quizzes, in Romanian or English"),
      from: z.number().int().min(0).default(0).describe("How many public quizzes to skip, for the next 100"),
    }),
    readOnly: true,
    run: async (quizzes, { which, search, from }) =>
      (await (search?.trim() ? quizzes.search(search) : which === "mine" ? quizzes.mine() : quizzes.list({ from }))).map(({ updatedAt: _, shared, ...card }) => ({ ...card, ...(shared?.standing === "waiting" && { waitsForApproval: true }) })),
  }),
  tool({
    name: "get_quiz",
    title: "Read a quiz",
    description: "Reads one quiz whole, with its right answers: a public one, or one of the person's own. Its version is needed to change it.",
    input: z.object({ id }),
    readOnly: true,
    run: (quizzes, input) => quizzes.get(input.id),
  }),
  tool({
    name: "search_questions",
    title: "Search the public questions",
    description: "Searches the questions of all the public quizzes, each only once, with their right answers, verses and tags. Look here before you write questions of your own. For a subject, closest is the quickest: one call gives the questions that come nearest to it, short, with their ids for create_quiz. The other filters are for looking something up: every filter can be used alone or with the others, and a question has to fit them all; with none, it gives all the questions. These come a page at a time: ask again with from set to next. Put one in a quiz as {\"type\": \"public\", \"id\": ...}.",
    input: z.object({
      words: z.string().max(100).optional().describe("Words from the question, in Romanian or English, with or without ă â î ș ț: one or two are best. The options are not searched"),
      tags: z.array(z.string().min(1).max(LIMITS.keyword)).max(5).optional().describe("People, events or topics it is about, by their whole name in Romanian or English, from list_question_tags: David, Vindecările"),
      bible: z.string().max(60).optional().describe("Where its verse is: a book, a chapter, several, or verses: John, Ioan 3, 1 Samuel 16-18, John 3:16-18. The surest way to see whether a question is there already"),
      category: z.enum(CATEGORIES).optional().describe("What it asks for"),
      language: z.enum(["ro", "en"]).optional().describe("Only questions written in this language, searched and given in it alone. Left out: both"),
      closest: z.strictObject({
        passages: z.array(z.string().max(60)).max(12).default([]).describe("Where the Bible tells of it, from what you know: Exodus 14:21-31, Psalms 90:12. The surest way for a subject that no question names, as the end of the year"),
        tags: z.array(z.string().max(LIMITS.keyword)).max(5).default([]).describe("As tags, for a subject that has one"),
        words: z.array(z.string().max(60)).max(12).default([]).describe("Words, or two or three together, that a question on it or its verse would have, in Romanian or English"),
      }).optional().describe("Any of these is enough, and what has more of them comes first. Then choose for yourself which fit. Only category, language (else English) and count go with it"),
      from: z.number().int().min(0).max(20_000).default(0).describe("How many to skip: next, from the answer before"),
      count: z.number().int().min(1).max(50).default(20),
    }),
    readOnly: true,
    run: (quizzes, { closest, ...input }) => (closest ? quizzes.nearest(closest, input) : quizzes.questions(input)),
  }),
  tool({
    name: "list_question_tags",
    title: "List the questions' tags",
    description: "Lists the people, events and topics to search the public questions by, in Romanian and English, and their categories. The tags and categories are the site's own.",
    input: z.object({}),
    readOnly: true,
    run: async (quizzes) => {
      // The ready questions' own, also those with too few for a quiz, and whatever else a public quiz is about.
      const all = await quizzes.subjects();
      const of = (theme: string, ...known: Iterable<Text>[]) =>
        [...new Map([...known.flatMap((k) => [...k]), ...all.flatMap((s) => (s.theme === theme && s.about ? [s.about] : []))].map((tag) => [tag.ro, tag])).values()];
      return { people: of("people", PEOPLE.values()), events: of("events", Object.values(FEASTS), EVENTS.values()), topics: of("topics", TOPICS.values()), categories: CATEGORIES };
    },
  }),
  tool({
    name: "create_quiz",
    title: "Make a quiz",
    description: "Creates a new private quiz for the signed-in person. The answer has its link. What is unfinished, like a question with no right answer, is saved too, and listed under problems for you to fix. Of public questions alone, title and questions are enough; else give the quiz.",
    input: z.object({
      quiz: quiz.optional(),
      title: quizSchema.shape.title.optional().describe("With questions: the quiz's name in both languages"),
      questions: z.array(z.string().min(1).max(64)).min(1).max(LIMITS.slides).optional().describe("Ids from search_questions, in the order they are asked"),
    }),
    run: async (quizzes, { quiz, title, questions }, origin) => {
      if (!quiz && !(title && questions)) throw new Refused("invalid", "Give either quiz, or title and questions");
      const whole = quiz ?? { title: title!, slides: questions!.map((id) => ({ type: "public" as const, id })) };
      return told(await quizzes.create(await quizzes.whole(whole)), origin);
    },
  }),
  tool({
    name: "add_slides",
    title: "Add slides to a quiz",
    description: "Adds new slides to the end of one of the person's quizzes. The slides already there stay as they are. A public quiz that is changed leaves the public list until the site's owner approves it again.",
    input: z.object({ id, version, slides }),
    run: async (quizzes, input, origin) => {
      const { quiz } = await quizzes.get(input.id);
      return told(await quizzes.update(input.id, input.version, await quizzes.whole({ ...quiz, slides: [...quiz.slides, ...input.slides] })), origin);
    },
  }),
  tool({
    name: "update_quiz",
    title: "Change a quiz",
    description: "Changes one of the person's quizzes by replacing all of it: read it with get_quiz first, and send back the whole quiz with the change made. What is left out is lost. A public quiz that is changed leaves the public list until the site's owner approves it again.",
    input: z.object({ id, version, quiz }),
    destructive: true,
    run: async (quizzes, input, origin) => told(await quizzes.update(input.id, input.version, await quizzes.whole(input.quiz)), origin),
  }),
  tool({
    name: "delete_quiz",
    title: "Delete a quiz",
    description: "Deletes one of the person's quizzes for good; it can't be brought back. Only for a quiz that the person asked to delete.",
    input: z.object({ id }),
    destructive: true,
    run: async (quizzes, input) => {
      await quizzes.remove(input.id);
      return { deleted: input.id };
    },
  }),
];

/** How to make a good quiz, for an assistant that has only the tools. The plugin's skill says it at length. */
export const GUIDE = `Bible Quiz is a live game: people see each question on a big screen and answer on their phones.
A quiz is a list of slides. Write every text in Romanian (ro) and in English (en), each as a native speaker says it.
Keep questions under 95 characters and options under 28: they are read from far away. Longer ones are accepted, but hard to read. Give 2 to 4 options of the same kind, with the right one in a different place each time.
Where the person wants players to write the answer, use typed: "number" for how many or in what year (the closer, the more points), "text" for one name or word with a single spelling, with its other accepted forms as options. Their options are only right answers.
Check every answer against its Bible verse and give the verse as the reference. Leave out what depends on one translation or one church's teaching.
A question may have an explanation: why the right answer is right, in a sentence or two, read by everyone after the answer. Write one where the answer surprises or teaches something, or when the person asks for it.
Thousands of checked questions are here already: look with search_questions first (closest finds them for any subject), and put the fitting ones in by their id. Write your own for what is missing, or when the person asks for them.
Easy questions first. 1000 points is usual; a hard question can have 2000 or 3000.
After a quiz is saved, fix the problems in the answer, if there are any, and give the person its link: they start the game there.`;

const WHY: Partial<Record<Fault, string>> = {
  signin: "The person is not signed in. They can connect Bible Quiz again.",
  missing: "This person has no quiz with that id. list_quizzes gives the ids.",
  changed: "The quiz has changed since that version. Read it again with get_quiz, then make the change on what it is now.",
  problems: "A public quiz can't be saved with unfinished slides. get_quiz says what each slide needs.",
  full: "This account has as many quizzes as it can hold. The person can delete one first.",
};
/** What went wrong, in words that an assistant can act on or pass on. */
export function whyNot(error: unknown): string {
  if (error instanceof Refused) return error.detail ?? WHY[error.fault] ?? error.message;
  console.error(error);
  return "The site had a problem. Try again in a moment.";
}
