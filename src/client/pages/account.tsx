import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { pageOf } from "../../shared/address";
import { isEbibliaSite } from "../../shared/limits";
import { Failed, call, loadMe, me, signedOut, siteFacts, useWho, wordsOf, type Site } from "../api";
import { Logo } from "../art";
import { address, go, inStoreApp } from "../route";
import { useAct } from "../online";
import { Centre, Icon, Loading, Sheet } from "../ui";
import { useStore } from "../store";
import { t } from "../words";
import { MyAccount } from "./me";
import { typed } from "./password";

/** Sign-in and sign-up. Claude sends people here too: then `location.search` is its signed request, given back as it came. */
export function Login({ stay = false, lead = t.accountWhy, onBack, after }: { stay?: boolean; /** Why it is asked. */ lead?: ComponentChildren; /** To what they were doing, without signing in. */ onBack?: () => void; /** What stands below it. */ after?: ComponentChildren }) {
  const [{ asked, error }] = useState(() => {
    const query = new URLSearchParams(stay ? "" : location.search);
    const error = query.get("error"); // why Google sent them back
    for (const name of ["error", "error_description"]) query.delete(name);
    return { asked: query.has("sig") ? query.toString() : undefined, error };
  });
  // From the email about quizzes that wait: whoever is the site's owner goes on to them, and nobody else learns what the link was for.
  const [toWaiting] = useState(() => !stay && new URLSearchParams(location.search).has("waiting"));
  // From Google, which sent back somebody who was putting a quiz together, or had just played alone: it waits for them where they left it.
  const [toMake] = useState(() => !stay && new URLSearchParams(location.search).has("make"));
  const [toGame] = useState(() => (!stay && /^\d{6}$/.exec(new URLSearchParams(location.search).get("game") ?? "")?.[0]) || null);
  const left = toMake ? "/make" : toGame && `/${toGame}`;
  const owns = useStore(me)?.owner;
  useEffect(() => void (toWaiting && owns && go("/admin/quizzes?show=waiting", { replace: true })), [owns]);
  const joins = error === "account_not_linked";
  const [site, setSite] = useState<Partial<Site> | null>(null);
  const google = site?.google && !inStoreApp; // Google lets nobody sign in inside an app's own window: docs/app.md
  const [isNew, setNew] = useState(false);
  const [failed, setFailed] = useState(joins ? (asked ? t.emailTaken : t.googleJoin) : error && error !== "access_denied" ? t.googleFailed : "");
  const [busy, setBusy] = useState(false);
  useEffect(() => void siteFacts().then(setSite, () => setSite({})), []);

  /** To Google and back: to sign in, or (`link-social`) to add it to the account of who is signed in now. */
  const toGoogle = async (path: "sign-in/social" | "link-social") => {
    const back = address(stay ? location.pathname : toWaiting ? "/login?waiting" : left ?? "/panel"), page = left ?? (stay ? pageOf(location.pathname) : ""), game = /^\/(\d{6})$/.exec(page)?.[1];
    const { url } = await call<{ url: string }>("POST", `/api/auth/${path}`, {
      provider: "google", callbackURL: back, errorCallbackURL: path === "link-social" ? back : `${address("/login")}${asked ? `?${asked}` : page === "/make" ? "?make" : game ? `?game=${game}` : ""}`, ...(asked && { oauth_query: asked }),
    });
    location.assign(url);
    setBusy(false); // the browser's Back brings this page as it was left
  };
  const send = async (form: HTMLFormElement) => {
    const { email, password } = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setBusy(true);
    setFailed("");
    try {
      const body = { email, password, ...(isNew && { name: "" }), ...(asked && { oauth_query: asked }) };
      const answer = await call<{ url?: string }>("POST", isNew ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email", body);
      if (asked && answer.url) return void location.assign(answer.url);
      if (joins && google && !isNew) return await toGoogle("link-social");
      await loadMe();
      setBusy(false);
      if (!stay && !(toWaiting && me.value?.owner)) go(left ?? "/panel", { replace: true });
    } catch (e) {
      const fault = e instanceof Failed ? e.fault : "";
      setFailed(fault === "INVALID_EMAIL_OR_PASSWORD" ? t.badSignIn : fault.startsWith("USER_ALREADY_EXISTS") ? t.emailTaken : wordsOf(e));
      setBusy(false);
    }
  };
  if (!site) return <Centre><Loading /></Centre>;
  return (
    <Sheet key={String(isNew)} title={isNew ? t.signUp : t.signIn} lead={lead} onBack={onBack} onSend={(form) => void send(form)} after={after ?? (left && <a class="btn quiet" href={left}><Icon name="back" />{toMake ? t.backToQuiz : t.backToResult}</a>)}>
        {google && (
          <>
            <button type="button" class="btn quiet google" disabled={busy} onClick={() => (setBusy(true), setFailed(""), void toGoogle("sign-in/social").catch((e) => (setFailed(wordsOf(e)), setBusy(false))))}><GoogleMark />{t.google}</button>
            <p class="or"><span>{t.orEmail}</span></p>
          </>
        )}
        {inStoreApp && !isNew && site.google && site.mail && <p class="fine">{t.googleInApp} <a href="/forgot">{t.choosePassword}</a>.</p>}
        <label>{t.email}<input name="email" type="email" autoComplete="email" required autoFocus defaultValue={typed.value} onInput={(e) => typed.set(e.currentTarget.value)} /></label>
        <label>{t.password}<input name="password" type="password" autoComplete={isNew ? "new-password" : "current-password"} required minLength={8} maxLength={128} />{isNew && <small>{t.passwordHint}</small>}</label>
        <p class="error" role="alert">{failed}</p>
        {joins && !site.mail && site.contact && <p class="fine">{t.googleStuck} <a href={`mailto:${site.contact}`}>{site.contact}</a>.</p>}
        <button type="submit" class="btn big" disabled={busy}>{isNew ? t.signUp : t.signIn}</button>
        {!isNew && site.mail && <a class="link forgot" href={`/forgot${asked ? `?${asked}` : ""}`}>{t.forgot}</a>}
        <button type="button" class="btn quiet other-way" onClick={() => (setNew(!isNew), setFailed(""))}>{isNew ? t.haveAccount : t.signUp}</button>
        <p class="fine">{isNew && <>{t.from16} </>}{(isNew || isEbibliaSite(location.host)) && <><a href="/terms">{t.terms}</a> · </>}<a href="/privacy">{t.privacy}</a></p>
    </Sheet>
  );
}

/** What the person's account is, and the way out of it. */
export function Account() {
  const who = useWho();
  const { act, failed } = useAct();
  if (who === undefined) return <Centre><Loading /></Centre>;
  if (!who) return <Login stay />;
  return (
    <Centre>
      <MyAccount key={who.id} who={who} out={<>{failed && <p class="error" role="alert">{failed}</p>}<button type="button" class="btn quiet" onClick={() => act(() => call("POST", "/api/auth/sign-out", {}).then(() => (signedOut(), go("/"))))}><Icon name="out" />{t.signOut}</button></>} />
    </Centre>
  );
}

const GoogleMark = () => (
  <svg class="icon" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.500c3.540 0 6.710 1.220 9.210 3.600l6.850-6.850C35.900 2.380 30.470 0 24 0 14.620 0 6.510 5.380 2.560 13.220l7.980 6.190C12.430 13.720 17.740 9.500 24 9.500z" />
    <path fill="#4285F4" d="M46.980 24.550c0-1.570-.15-3.090-.38-4.550H24v9.020h12.940c-.58 2.960-2.260 5.480-4.780 7.180l7.730 6c4.510-4.180 7.090-10.360 7.090-17.650z" />
    <path fill="#FBBC05" d="M10.530 28.590c-.48-1.450-.76-2.990-.76-4.590s.27-3.140.76-4.590l-7.980-6.190C.92 16.460 0 20.120 0 24c0 3.880.92 7.540 2.560 10.780l7.970-6.190z" />
    <path fill="#34A853" d="M24 48c6.480 0 11.930-2.130 15.890-5.810l-7.730-6c-2.150 1.450-4.920 2.300-8.160 2.300-6.260 0-11.570-4.220-13.470-9.910l-7.980 6.190C6.510 42.620 14.620 48 24 48z" />
  </svg>
);

/** Claude, or another assistant, asks to work on this person's quizzes. */
export function Consent() {
  const query = new URLSearchParams(location.search);
  const id = query.get("client_id") ?? "";
  const [name, setName] = useState("");
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  let to = "";
  try {
    to = new URL(query.get("redirect_uri") ?? "").host;
  } catch {
    // Left empty: the server refuses such a request anyway.
  }
  useEffect(() => {
    call<{ client_name?: string }>("GET", `/api/auth/oauth2/public-client?client_id=${encodeURIComponent(id)}`).then((c) => setName(c.client_name || id), (e) => setFailed(wordsOf(e)));
  }, [id]);
  const answer = async (accept: boolean) => {
    setBusy(true);
    try {
      const { url } = await call<{ url: string }>("POST", "/api/auth/oauth2/consent", { accept, oauth_query: location.search.slice(1) });
      location.assign(url);
    } catch (e) {
      setFailed(wordsOf(e));
      setBusy(false);
    }
  };
  return (
    <main class="notice">
      <div class="card account pop">
        <Logo />
        <h1>{t.consentTitle}</h1>
        <p><strong>{name}</strong> {t.consentBody}</p>
        <p class="fine">{t.consentGoes} <strong>{to}</strong></p>
        <p class="fine">{t.consentCare}</p>
        <p class="error" role="alert">{failed}</p>
        <div class="row">
          <button type="button" class="btn quiet" disabled={busy || !name} onClick={() => answer(false)}>{t.deny}</button>
          <button type="button" class="btn" disabled={busy || !name} onClick={() => answer(true)}>{t.allow}</button>
        </div>
      </div>
    </main>
  );
}
