import { z } from "zod";
import { quizSchema } from "../shared/quiz";
import { type QuizFull, Quizzes, parseQuiz } from "./quizzes";

/** What Claude can do with quizzes. One list for both ways in: the MCP server, and web MCP in the page. */
interface Tool<S extends z.ZodObject = z.ZodObject> {
  name: string;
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
const version = z.number().int().describe("The version get_quiz gave you. If the quiz changed since, read it again first");

const told = (q: QuizFull, origin: string) => ({
  id: q.id, version: q.version, url: `${origin}/panel/${q.id}`, slides: q.quiz.slides.length, public: q.public,
  // Slide numbers as people count them.
  problems: q.problems.map((p) => ({ slide: p.slide === null ? null : p.slide + 1, problem: p.problem })),
});

export const TOOLS: Tool[] = [
  tool({
    name: "list_quizzes",
    description: "Lists Bible quizzes: the public ones anyone can play, or the signed-in person's own (mine). The public ones come 100 at a time; with search, the 100 closest matches.",
    input: z.object({
      which: z.enum(["public", "mine"]).default("mine"),
      search: z.string().max(100).optional().describe("Words to look for in the titles, keywords and questions of the public quizzes, in Romanian or English"),
      from: z.number().int().min(0).default(0).describe("How many public quizzes to skip, for the next 100"),
    }),
    readOnly: true,
    run: (quizzes, { which, search, from }) => (search?.trim() ? quizzes.search(search) : which === "mine" ? quizzes.mine() : quizzes.list({ from })),
  }),
  tool({
    name: "get_quiz",
    description: "Reads one quiz whole, as JSON: its title and all its slides.",
    input: z.object({ id }),
    readOnly: true,
    run: (quizzes, input) => quizzes.get(input.id),
  }),
  tool({
    name: "create_quiz",
    description: "Creates a new private quiz for the signed-in person. The answer has its link, and any problems left to fix.",
    input: z.object({ quiz }),
    run: async (quizzes, input, origin) => told(await quizzes.create(input.quiz), origin),
  }),
  tool({
    name: "add_slides",
    description: "Adds slides to the end of one of the person's quizzes, leaving the others as they are.",
    input: z.object({ id, version, slides: quizSchema.shape.slides }),
    run: async (quizzes, input, origin) => {
      const { quiz } = await quizzes.get(input.id);
      return told(await quizzes.update(input.id, input.version, parseQuiz({ ...quiz, slides: [...quiz.slides, ...input.slides] })), origin);
    },
  }),
  tool({
    name: "update_quiz",
    description: "Replaces one of the person's quizzes with the quiz given: read it with get_quiz first, change it, and send it all back.",
    input: z.object({ id, version, quiz }),
    destructive: true,
    run: async (quizzes, input, origin) => told(await quizzes.update(input.id, input.version, input.quiz), origin),
  }),
  tool({
    name: "delete_quiz",
    description: "Deletes one of the person's quizzes for good. Only when they asked for it.",
    input: z.object({ id }),
    destructive: true,
    run: async (quizzes, input) => {
      await quizzes.remove(input.id);
      return { deleted: input.id };
    },
  }),
];
