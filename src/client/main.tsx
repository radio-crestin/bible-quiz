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
import { AdminPages } from "./admin";
import { loadMe } from "./api";
import { App, PAGES, type Pages } from "./app";
import { Consent } from "./pages/account";
import { Editor } from "./pages/editor";
import { PaperPage } from "./pages/paper";
import { NewPassword } from "./pages/password";
import { BigScreen } from "./pages/screen";
import { path } from "./route";
import { offerTools } from "./webmcp";

/** The pages that only the website has. */
const DESK: Pages = [
  [/^\/screen\/(\d{6})$/, (code) => <BigScreen key={code} code={code} />, "stage"],
  [/^\/new-password$/, () => <NewPassword />, "page"],
  [/^\/(privacy|terms|assistants)$/, (part) => <PaperPage key={part} path={`/${part}` as "/privacy"} />, "page"],
  [/^\/consent$/, () => <Consent />, "stage"],
  [/^\/admin(?:\/(quizzes|questions|people|games|opinions|warm-up|domains|quizzes\/[\w-]+))?$/, (part) => <AdminPages part={part} />, "page"],
  [/^\/panel\/([\w-]+)$/, (id) => <Editor key={id} id={id} />, "desk"],
];

render(<App pages={[...PAGES, ...DESK]} />, document.getElementById("app")!);
void loadMe();
// A part of the site that a newer version has replaced: the page loads again, as the new one.
addEventListener("vite:preloadError", () => navigator.onLine && location.reload());
// Players and the projector have no use for the panel's tools.
if (!/^\/(\d|screen)/.test(path.value)) offerTools().catch(console.error);
