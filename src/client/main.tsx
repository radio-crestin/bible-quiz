import "@fontsource-variable/atkinson-hyperlegible-next";
import "@fontsource-variable/rubik";
import "./styles/base.css";
import "./styles/game.css";
import "./styles/panel.css";
import "./styles/online.css";
import "./styles/start.css";
import "./styles/teams.css";
import "./styles/why.css";
import "./styles/graph.css";
import "./styles/make.css";
import "./styles/suggested.css";
import "./styles/opinion.css";
import "./styles/listed.css";
import "./styles/warm-up.css";
import "./styles/battle.css";
import "./styles/typed.css";
import "./styles/home.css";
import { render } from "preact";
import { useEffect } from "preact/hooks";
import { pageOf } from "../shared/steps";
import { loadMe, me } from "./api";
import { AdminPages } from "./admin";
import { Account, Consent, Login } from "./pages/account";
import { Editor } from "./pages/editor";
import { Home } from "./pages/home";
import { Host } from "./pages/host";
import { Made, Make } from "./pages/make";
import { Panel } from "./pages/panel";
import { PaperPage } from "./pages/paper";
import { Play } from "./pages/play";
import { AllQuizzes, QuizPage } from "./pages/quiz";
import { Ranking } from "./pages/ranking";
import { MyResults, Top } from "./pages/results";
import { BigScreen } from "./pages/screen";
import { Forgot, NewPassword } from "./pages/password";
import { Sharing } from "./link";
import { path } from "./route";
import { WayIn } from "./start";
import { tell } from "./steps";
import { useStore } from "./store";
import { Nowhere, onStage } from "./ui";
import { offerTools } from "./webmcp";
import { lang } from "./words";

/** Each page, and what it stands on: the game's stage, a light page, or the desk where quizzes are made. */
const PAGES: [RegExp, (part: string) => preact.JSX.Element, "stage" | "page" | "desk"][] = [
  [/^\/$/, () => <Home />, "page"],
  [/^\/play$/, () => <WayIn />, "stage"],
  [/^\/(\d{6})$/, (code) => <Play key={code} code={code} />, "stage"],
  [/^\/host\/(\d{6})$/, (code) => <Host key={code} code={code} />, "stage"],
  [/^\/screen\/(\d{6})$/, (code) => <BigScreen key={code} code={code} />, "stage"],
  [/^\/top$/, () => <Ranking />, "page"],
  [/^\/top\/([\w-]+)$/, (id) => <Top key={id} quizId={id} />, "page"],
  [/^\/quiz\/([\w-]+)$/, (id) => <QuizPage key={id} id={id} />, "page"],
  [/^\/quizzes(?:\/([\w-]+))?$/, (theme) => <AllQuizzes theme={theme} />, "page"],
  [/^\/results$/, () => <MyResults />, "page"],
  [/^\/login$/, () => <Login />, "page"],
  [/^\/forgot$/, () => <Forgot />, "page"],
  [/^\/new-password$/, () => <NewPassword />, "page"],
  [/^\/account$/, () => <Account />, "page"],
  [/^\/(privacy|terms|assistants)$/, (part) => <PaperPage key={part} path={`/${part}` as "/privacy"} />, "page"],
  [/^\/consent$/, () => <Consent />, "stage"],
  [/^\/make$/, () => <Make />, "page"],
  [/^\/make\/([\w-]+)$/, (id) => <Made key={id} id={id!} />, "page"],
  [/^\/admin(?:\/(quizzes|questions|people|games|opinions|warm-up|domains|quizzes\/[\w-]+))?$/, (part) => <AdminPages part={part} />, "page"],
  [/^\/panel$/, () => <Panel />, "page"],
  [/^\/panel\/([\w-]+)$/, (id) => <Editor key={id} id={id} />, "desk"],
];

function App() {
  const here = useStore(path);
  useStore(lang);
  const page = PAGES.find(([pattern]) => pattern.test(here));
  const owns = useStore(me)?.owner;
  const look = useStore(onStage) || (here.startsWith("/admin") && !owns) ? "stage" : (page?.[2] ?? "stage");
  useEffect(() => void (document.body.className = look), [look]);
  useEffect(() => tell({ step: "page visited", page: pageOf(here) }), [here]);
  if (!page) return <Nowhere />;
  return <>{page[1](here.match(page[0])![1] ?? "")}<Sharing /></>;
}

render(<App />, document.getElementById("app")!);
void loadMe();
// A part of the site that a newer version has replaced: the page loads again, as the new one.
addEventListener("vite:preloadError", () => navigator.onLine && location.reload());
// Players and the projector have no use for the panel's tools.
if (!/^\/(\d|screen)/.test(path.value)) offerTools().catch(console.error);
