import { useEffect, useState } from "preact/hooks";
import { type Site, siteFacts } from "../api";
import { TopBar } from "../ui";
import { lang, t } from "../words";

type Pair = [ro: string, en: string];
/** What is kept, why, and for how long. It must stay true: src/worker (people.ts, room.ts, results.ts, auth.ts) does what is written here. */
const KEPT: { what: Pair; why: Pair; long: Pair; at?: [href: string, name: Pair] }[] = [
  {
    what: ["Când joci", "When you play"],
    why: ["Numele dat la întâmplare, răspunsurile și punctele tale. Nu te întrebăm cum te cheamă și nu ai nevoie de cont.", "The random name you got, your answers and your points. We don't ask who you are, and you don't need an account."],
    long: ["Se șterg la o oră după podium sau, dacă jocul a rămas neterminat, după 6 ore.", "Deleted one hour after the podium or, if the game was left unfinished, after 6 hours."],
  },
  {
    what: ["Clasamentul online", "The online leaderboard"],
    why: ["Doar dacă răspunzi „Da” înainte de joc: numele dat la întâmplare, punctele și câte răspunsuri corecte ai dat, pe care le poate vedea oricine, și data. Nu scriem lângă ele contul, emailul sau adresa ta. Că sunt ale tale o arată doar un cookie din browserul tău, din care păstrăm o amprentă.", "Only if you say “Yes” before the game: the random name, your points and how many answers you got right, which anyone can see, and the date. We write no account, email or address next to them. Only a cookie in your browser shows that they are yours, and of it we keep a fingerprint."],
    long: ["Cel mult 30 de zile. Te poți răzgândi oricând: le vezi și le ștergi la", "30 days at most. You can change your mind at any time: see them and delete them under"],
    at: ["/results", ["Rezultatele mele", "My results"]],
  },
  {
    what: ["Dacă îți faci cont", "If you make an account"],
    why: ["Emailul și parola, ca să intri în cont. Din parolă păstrăm doar o amprentă, din care nu o poate citi nimeni. Cu Google păstrăm doar emailul și numărul contului tău de acolo, nu numele sau poza. Porecla este dată la întâmplare.", "Your email and password, so that you can sign in. Of the password we keep only a fingerprint, from which nobody can read it. With Google we keep only the email and your account's number there, not your name or picture. The nickname is random."],
    long: ["Până îți ștergi contul.", "Until you delete your account."],
  },
  {
    what: ["Concursurile pe care le faci", "The quizzes you make"],
    why: ["Ca să le poți juca și schimba. Sunt doar ale tale, în afara celor din lista publică.", "So that you can play and change them. Only you see them, except those in the public list."],
    long: ["Până le ștergi sau îți ștergi contul.", "Until you delete them, or your account."],
  },
  {
    what: ["Conectarea cu Claude sau alt asistent", "The connection to Claude or another assistant"],
    why: ["Doar dacă o permiți: ce asistent este și că are voie să lucreze la concursurile tale.", "Only if you allow it: which assistant it is, and that it may work on your quizzes."],
    long: ["Până îți ștergi contul. O poți opri oricând din asistent.", "Until you delete your account. You can stop it at any time in the assistant."],
  },
  {
    what: ["Adresa ta de internet (IP)", "Your internet address (IP)"],
    why: ["Ca să oprim pe cine încearcă multe parole la rând.", "To stop anyone who tries many passwords in a row."],
    long: ["Cel mult două ore.", "Two hours at most."],
  },
  {
    what: ["În browserul tău", "In your browser"],
    why: ["Limba, sunetul, locul tău din joc și faptul că ți-am propus aplicația. Dacă ai cont, și un cookie care te ține conectat, iar dacă ești în clasamentul online, unul care îți arată rezultatele. Toate sunt necesare, de aceea nu te întrebăm despre cookie-uri.", "The language, the sound, your place in the game, and that we offered you the app. With an account, also a cookie that keeps you signed in and, if you are on the online leaderboard, one that shows you your results. All are necessary, which is why we don't ask about cookies."],
    long: ["Cookie-ul contului: 7 zile de la ultima vizită. Cel al clasamentului: 31 de zile de la ultimul tău „Da”. Restul: până ștergi datele site-ului din browser.", "The account's cookie: 7 days from your last visit. The leaderboard's: 31 days from your last “Yes”. The rest: until you clear the site's data in your browser."],
  },
];
const MORE: Pair[] = [
  ["Nu avem reclame, nu urmărim ce faci și nu dăm datele nimănui altcuiva.", "There are no ads, we don't track you, and we give your data to nobody else."],
  ["Site-ul rulează pe serverele Cloudflare, care lucrează pentru noi, după regulile europene. Copiile lor de siguranță se șterg singure în cel mult 30 de zile.", "The site runs on the servers of Cloudflare, who work for us under the European rules. Their safety copies are deleted by themselves within 30 days."],
  ["Folosim aceste date ca să-ți oferim contul și jocul pe care le ceri, iar adresa IP pentru siguranța site-ului, un interes legitim. Conturile sunt pentru cei de cel puțin 16 ani; ca să joci, nu contează vârsta.", "We use this data to give you the account and the game you ask for, and the IP address for the site's safety, a legitimate interest. Accounts are for people of 16 or older; to play, age doesn't matter."],
];

export function Privacy() {
  const [site, setSite] = useState<Site | null>(null);
  useEffect(() => void siteFacts().then(setSite, () => {}), []);
  const say = ([ro, en]: Pair) => (lang.value === "ro" ? ro : en);
  const mail = site && <a href={`mailto:${site.contact}`}>{site.contact}</a>;
  return (
    <>
      <TopBar />
      <main class="privacy">
        <h1>{t.privacy}</h1>
        <p class="lead">{t.privacyLead}</p>
        <ul>
          {KEPT.map((k) => (
            <li key={k.what[1]} class="card"><h2>{say(k.what)}</h2><p>{say(k.why)}</p><p class="long"><b>{t.howLong}</b> {say(k.long)}{k.at && <> <a href={k.at[0]}>{say(k.at[1])}</a>.</>}</p></li>
          ))}
        </ul>
        <div class="card">
          {MORE.map((p) => <p key={p[1]}>{say(p)}</p>)}
          <h2>{t.yourRights}</h2>
          <p>{t.rightsSelf} <a href="/panel">{t.panel}</a>.</p>
          <p>{t.rightsAsk} {mail}. {t.rightsComplain} <a href="https://www.dataprotection.ro" target="_blank" rel="noopener noreferrer">ANSPDCP</a>.</p>
          <p>{t.controller} <b>{site?.controller}</b>, {mail}.</p>
        </div>
      </main>
    </>
  );
}
