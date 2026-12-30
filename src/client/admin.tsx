import { useEffect, useState } from "preact/hooks";
import { useWho, wordsOf } from "./api";
import { Loading, Nowhere, Page } from "./ui";
import { t } from "./words";

type Pages = typeof import("./pages/admin");
let pages: Pages | null = null;

/** The site owner's pages. Nobody else ever loads them: to everyone else there is nothing at these addresses. */
export function AdminPages({ part }: { part: string }) {
  const who = useWho(), owner = Boolean(who?.owner);
  const [, setReady] = useState(Boolean(pages));
  const [failed, setFailed] = useState("");
  useEffect(() => void (owner && !pages && import("./pages/admin").then((now) => ((pages = now), setReady(true)), (e) => setFailed(wordsOf(e)))), [owner]);
  if (who === undefined) return <Loading />;
  if (!owner) return <Nowhere />;
  if (!pages) return <Page title={t.tabAdmin}>{failed ? <p class="error" role="alert">{failed}</p> : <Loading />}</Page>;
  return <pages.Admin part={part} />;
}
