import { useEffect } from "preact/hooks";
import { pageOf } from "../shared/steps";
import { me } from "./api";
import { Sharing } from "./link";
import { Account, Login } from "./pages/account";
import { Home } from "./pages/home";
import { Host } from "./pages/host";
import { Made, Make } from "./pages/make";
import { Panel } from "./pages/panel";
import { Forgot } from "./pages/password";
import { Play } from "./pages/play";
import { AllQuizzes, QuizPage } from "./pages/quiz";
import { Ranking } from "./pages/ranking";
import { MyResults, Top } from "./pages/results";
import { path } from "./route";
import { WayIn, useStarting } from "./start";
import { tell } from "./steps";
import { useStore } from "./store";
import { Nowhere, onStage } from "./ui";
import { lang } from "./words";

/** Each page, and what it stands on: the game's stage, a light page, or the desk where quizzes are made. */
export type Pages = [RegExp, (part: string) => preact.JSX.Element, "stage" | "page" | "desk"][];
/** Those of who plays and who hosts from a phone: the app has them too (app/). The rest is in main.tsx. */
export const PAGES: Pages = [
  [/^\/$/, () => <Home />, "page"],
  [/^\/play$/, () => <WayIn />, "stage"],
  [/^\/(\d{6})$/, (code) => <Play key={code} code={code} />, "stage"],
  [/^\/host\/(\d{6})$/, (code) => <Host key={code} code={code} />, "stage"],
  [/^\/top$/, () => <Ranking />, "page"],
  [/^\/top\/([\w-]+)$/, (id) => <Top key={id} quizId={id} />, "page"],
  [/^\/quiz\/([\w-]+)$/, (id) => <QuizPage key={id} id={id} />, "page"],
  [/^\/quizzes(?:\/([\w-]+))?$/, (theme) => <AllQuizzes theme={theme} />, "page"],
  [/^\/results$/, () => <MyResults />, "page"],
  [/^\/login$/, () => <Login />, "page"],
  [/^\/forgot$/, () => <Forgot />, "page"],
  [/^\/account$/, () => <Account />, "page"],
  [/^\/make$/, () => <Make />, "page"],
  [/^\/make\/([\w-]+)$/, (id) => <Made key={id} id={id!} />, "page"],
  [/^\/panel$/, () => <Panel />, "page"],
];

export function App({ pages = PAGES }: { pages?: Pages }) {
  const here = useStore(path);
  useStore(lang);
  const page = pages.find(([pattern]) => pattern.test(here));
  const owns = useStore(me)?.owner;
  const look = useStore(onStage) || (here.startsWith("/admin") && !owns) ? "stage" : (page?.[2] ?? "stage");
  useEffect(() => void (document.body.className = look), [look]);
  useEffect(() => tell({ step: "page visited", page: pageOf(here) }), [here]);
  const start = useStarting(here);
  if (!page) return <Nowhere />;
  return start.signs ?? <>{page[1](here.match(page[0])![1] ?? "")}<Sharing />{start.window}</>;
}
