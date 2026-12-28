import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { path } from "./route";
import { store, useStore } from "./store";
import { Dialog, Icon } from "./ui";
import { t } from "./words";

/** The browser's own install window, held back until someone wants it. Safari has none: there, people are shown the way. */
interface InstallEvent extends Event { prompt(): Promise<{ outcome: "accepted" | "dismissed" }> }
const ready = store<InstallEvent | null>(null);
addEventListener("beforeinstallprompt", (e) => (e.preventDefault(), ready.set(e as InstallEvent)));
addEventListener("appinstalled", () => (ready.set(null), localStorage.setItem(OFFERED, "yes")));

const PLAYED = "bq:played";
const OFFERED = "bq:offered";
const inApp = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
const byHand = !inApp && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

/** A game was played to its end in this browser: from now on it may be offered the app. */
export const played = () => localStorage.setItem(PLAYED, "yes");

/** Offers the app `after` ms: once, to someone who has played a whole game, and not over something they are doing. */
export function InstallOffer({ after = 1200 }: { after?: number }) {
  const event = useStore(ready);
  const [due, setDue] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setDue(true), after);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!due || !(event || byHand) || !localStorage.getItem(PLAYED) || localStorage.getItem(OFFERED)) return;
    if (!document.querySelector("dialog[open]") && !document.activeElement?.matches("input, textarea")) setOpen(true);
  }, [due, event]);
  return open ? <InstallDialog onClose={() => (localStorage.setItem(OFFERED, "yes"), setOpen(false))} /> : null;
}

/** The same window, for whoever looks for it. */
export function InstallButton() {
  const event = useStore(ready);
  const [open, setOpen] = useState(false);
  if (!event && !byHand && !open) return null;
  return (
    <>
      <button type="button" class="btn small quiet" onClick={() => setOpen(true)}><Icon name="download" />{t.install}</button>
      {open && <InstallDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function InstallDialog({ onClose }: { onClose: () => void }) {
  const event = useStore(ready);
  const install = async () => {
    ready.set(null); // the browser opens it once
    await event!.prompt();
    onClose();
  };
  return (
    <Dialog onClose={onClose} label={t.installTitle}>
      <div class="install">
        <img class="bob" src="/icon.svg" alt="" width="112" height="112" />
        <h2>{t.installTitle}</h2>
        <p>{t.installWhy}</p>
        {byHand ? (
          <ol>
            <Step icon="share">{t.installShare}</Step>
            <Step icon="addBox">{t.installAdd}</Step>
            <Step icon="check">{t.installDone}</Step>
          </ol>
        ) : <button type="button" class="btn gold big" disabled={!event} onClick={install}><Icon name="download" />{t.install}</button>}
        <button type="button" class="link" onClick={onClose}>{byHand ? t.close : t.notNow}</button>
      </div>
    </Dialog>
  );
}
const Step = ({ icon, children }: { icon: "share" | "addBox" | "check"; children: ComponentChildren }) => <li><span><Icon name={icon} /></span><p>{children}</p></li>;

// An installed app is seldom closed. Back on the screen, on a page where nothing is under way, it takes the site's newest version.
const idle = () => document.visibilityState === "visible" && ["/", "/panel"].includes(path.value) && !document.querySelector("dialog[open]") && !document.activeElement?.matches("input");
document.addEventListener("visibilitychange", async () => {
  if (!idle()) return;
  const newest = await fetch("/", { cache: "no-store" }).then((r) => r.text(), () => "");
  const script = newest.match(/\/assets\/index-[\w-]+\.js/)?.[0];
  if (script && !document.querySelector(`script[src="${script}"]`) && idle()) location.reload();
});

// Only says that there is no internet, where the browser would show its own error: see public/sw.js.
if (import.meta.env.PROD) navigator.serviceWorker?.register("/sw.js").catch(() => {});
