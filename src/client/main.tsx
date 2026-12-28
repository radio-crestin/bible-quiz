import "@fontsource-variable/baloo-2";
import "./styles/base.css";
import "./styles/game.css";
import "./styles/panel.css";
import "./styles/online.css";
import "./styles/teams.css";
import { render } from "preact";
import { useEffect } from "preact/hooks";
import { loadMe } from "./api";
import { Consent, Login } from "./pages/account";
import { Editor } from "./pages/editor";
import { Home } from "./pages/home";
import { Host } from "./pages/host";
import { Panel } from "./pages/panel";
import { PaperPage } from "./pages/paper";
import { Play } from "./pages/play";
import { MyResults, Top } from "./pages/results";
import { BigScreen } from "./pages/screen";
import { Forgot, NewPassword } from "./pages/password";
import { path } from "./route";
import { useStore } from "./store";
import { Notice } from "./ui";
import { offerTools } from "./webmcp";
import { lang, t } from "./words";

/** Each page, and whether it stands on the game's stage or on the panel's light desk. */
const PAGES: [RegExp, (part: string) => preact.JSX.Element, "stage" | "desk"][] = [
  [/^\/$/, () => <Home />, "stage"],
  [/^\/(\d{6})$/, (code) => <Play key={code} code={code} />, "stage"],
  [/^\/host\/(\d{6})$/, (code) => <Host key={code} code={code} />, "stage"],
  [/^\/screen\/(\d{6})$/, (code) => <BigScreen key={code} code={code} />, "stage"],
  [/^\/top\/([\w-]+)$/, (id) => <Top key={id} quizId={id} />, "stage"],
  [/^\/results$/, () => <MyResults />, "stage"],
  [/^\/login$/, () => <Login />, "stage"],
  [/^\/forgot$/, () => <Forgot />, "stage"],
  [/^\/new-password$/, () => <NewPassword />, "stage"],
  [/^\/(privacy|terms|assistants)$/, (part) => <PaperPage key={part} path={`/${part}` as "/privacy"} />, "stage"],
  [/^\/consent$/, () => <Consent />, "stage"],
  [/^\/panel$/, () => <Panel />, "desk"],
  [/^\/panel\/([\w-]+)$/, (id) => <Editor key={id} id={id} />, "desk"],
];

function App() {
  const here = useStore(path);
  useStore(lang);
  const page = PAGES.find(([pattern]) => pattern.test(here));
  const look = page?.[2] ?? "stage";
  useEffect(() => void (document.body.className = look), [look]);
  if (!page) return <Notice title={t.errMissing}><a class="btn sapphire big" href="/">{t.home}</a></Notice>;
  return page[1](here.match(page[0])![1] ?? "");
}

render(<App />, document.getElementById("app")!);
void loadMe();
// A part of the site that a newer version has replaced: the page loads again, as the new one.
addEventListener("vite:preloadError", () => navigator.onLine && location.reload());
// Players and the projector have no use for the panel's tools.
if (!/^\/(\d|screen)/.test(path.value)) offerTools().catch(console.error);
