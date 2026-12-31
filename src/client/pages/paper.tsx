import { useEffect, useState } from "preact/hooks";
import { PAPERS, wordsOf } from "../../shared/papers";
import { type Site, siteFacts } from "../api";
import { toPlace } from "../route";
import { titled } from "../../shared/listed";
import { Page, useTitle } from "../ui";
import { NAME, lang, t } from "../words";
import { CopyLink } from "../online";

/** A page that is only text: what is kept about people, the terms, how to connect an assistant. */
export function PaperPage({ path }: { path: keyof typeof PAPERS }) {
  const [site, setSite] = useState<Site | null>(null);
  useEffect(() => void siteFacts().then(setSite, () => {}), []);
  useEffect(() => toPlace(location.hash), []); // a link to one of its places
  const paper = PAPERS[path];
  const at = lang.value === "ro" ? 0 : 1;
  useTitle(titled(paper.title[at], lang.value, NAME));
  return (
    <Page look="leaflet" title={paper.title[at]} lead={paper.lead[at]}>
      {path === "/assistants" && <McpAddress />}
      <div dangerouslySetInnerHTML={{ __html: wordsOf(paper, lang.value, { name: NAME, site: location.origin, controller: site?.controller ?? "", contact: site?.contact ?? "" }) }} />
    </Page>
  );
}

/** What an assistant is connected to. */
export const McpAddress = () => (
  <div class="card">
    <b>{t.mcpAddress}</b>
    <p class="command"><code>{`${location.origin}/mcp`}</code><CopyLink text={`${location.origin}/mcp`} label={t.copyText} /></p>
  </div>
);
