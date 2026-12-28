import { useEffect, useState } from "preact/hooks";
import { PAPERS, cardsOf } from "../../shared/papers";
import { type Site, siteFacts } from "../api";
import { TopBar } from "../ui";
import { lang, t } from "../words";
import { CopyLink } from "./host";

/** A page that is only text: what is kept about people, the terms, how to connect an assistant. */
export function PaperPage({ path }: { path: keyof typeof PAPERS }) {
  const [site, setSite] = useState<Site | null>(null);
  useEffect(() => void siteFacts().then(setSite, () => {}), []);
  const paper = PAPERS[path];
  const at = lang.value === "ro" ? 0 : 1;
  return (
    <>
      <TopBar />
      <main class="leaflet">
        <h1>{paper.title[at]}</h1>
        <p class="lead">{paper.lead[at]}</p>
        {path === "/assistants" && <McpAddress />}
        <div class="cards" dangerouslySetInnerHTML={{ __html: cardsOf(paper, lang.value, { site: location.origin, controller: site?.controller ?? "", contact: site?.contact ?? "" }) }} />
      </main>
    </>
  );
}

/** What an assistant is connected to. */
export const McpAddress = () => (
  <div class="card">
    <b>{t.mcpAddress}</b>
    <p class="command"><code>{`${location.origin}/mcp`}</code><CopyLink text={`${location.origin}/mcp`} label={t.copyText} /></p>
  </div>
);
