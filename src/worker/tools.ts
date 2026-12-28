import { z } from "zod";
import { quizSchema } from "../shared/quiz";
import { type Fault, type QuizFull, Quizzes, Refused, parseQuiz } from "./quizzes";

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
const tool = <S extends z.ZodObject>(t: Tool<S>) => t as unknown as Tool;

const id = z.string().min(1).max(64).describe("The quiz's id, from list_quizzes");
const quiz = quizSchema.describe(
  "The whole quiz. Write every text in Romanian (ro) and English (en). Give each question 2 to 4 options, at least one correct, and its Bible reference.",
);
const version = z.number().int().describe("The quiz's version, from get_quiz or from the answer to your last change. If the quiz changed since, read it again first");

const told = (q: QuizFull, origin: string) => ({
  id: q.id, version: q.version, url: `${origin}/panel/${q.id}`, slides: q.quiz.slides.length, public: q.public,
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
      (await (search?.trim() ? quizzes.search(search) : which === "mine" ? quizzes.mine() : quizzes.list({ from }))).map(({ updatedAt: _, ...card }) => card),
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
    name: "create_quiz",
    title: "Make a quiz",
    description: "Creates a new private quiz for the signed-in person. The answer has its link. What is unfinished, like a question with no right answer, is saved too, and listed under problems for you to fix.",
    input: z.object({ quiz }),
    run: async (quizzes, input, origin) => told(await quizzes.create(input.quiz), origin),
  }),
  tool({
    name: "add_slides",
    title: "Add slides to a quiz",
    description: "Adds new slides to the end of one of the person's quizzes. The slides already there stay as they are.",
    input: z.object({ id, version, slides: quizSchema.shape.slides }),
    run: async (quizzes, input, origin) => {
      const { quiz } = await quizzes.get(input.id);
      return told(await quizzes.update(input.id, input.version, parseQuiz({ ...quiz, slides: [...quiz.slides, ...input.slides] })), origin);
    },
  }),
  tool({
    name: "update_quiz",
    title: "Change a quiz",
    description: "Changes one of the person's quizzes by replacing all of it: read it with get_quiz first, and send back the whole quiz with the change made. What is left out is lost.",
    input: z.object({ id, version, quiz }),
    destructive: true,
    run: async (quizzes, input, origin) => told(await quizzes.update(input.id, input.version, input.quiz), origin),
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
Check every answer against its Bible verse and give the verse as the reference. Leave out what depends on one translation or one church's teaching.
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
