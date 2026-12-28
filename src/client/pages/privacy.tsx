import { useEffect, useState } from "preact/hooks";
import { type Site, siteFacts } from "../api";
import { TopBar } from "../ui";
import { lang, t } from "../words";

type Pair = [ro: string, en: string];
/** What is kept, why, and for how long. It must stay true: src/worker (people.ts, room.ts, auth.ts) does what is written here. */
const KEPT: { what: Pair; why: Pair; long: Pair }[] = [
  {
    what: ["Când joci", "When you play"],
    why: ["Numele dat la întâmplare, răspunsurile, cât de repede ai răspuns și punctele tale, pentru clasament. Numele și punctele apar pe ecranul mare, pe care îl poate deschide oricine are codul jocului. Nu te întrebăm cum te cheamă și nu ai nevoie de cont.", "The random name you got, your answers, how fast you gave them and your points, for the scores. The name and the points show on the big screen, which anyone with the game's code can open. We don't ask who you are, and you don't need an account."],
    long: ["Se șterg când cel care conduce închide jocul, sau singure: la o oră după podium ori după 6 ore în care jocul nu s-a mai mișcat.", "Deleted when the host closes the game, or by themselves: one hour after the podium, or after 6 hours in which the game has not moved."],
  },
  {
    what: ["Dacă îți faci cont", "If you make an account"],
    why: ["Emailul și parola, ca să intri în cont, și când ți l-ai făcut. Cât ești conectat, și când ai intrat. Parola o păstrăm doar într-o formă protejată, niciodată așa cum o scrii. Cu Google păstrăm doar emailul și numărul contului tău de acolo, nu numele sau poza. Porecla este dată la întâmplare.", "Your email and password, so that you can sign in, and when you made the account. While you are signed in, also when you did so. We keep the password only in a protected form, never as you type it. With Google we keep only the email and your account's number there, not your name or picture. The nickname is random."],
    long: ["Până îți ștergi contul.", "Until you delete your account."],
  },
  {
    what: ["Concursurile pe care le faci", "The quizzes you make"],
    why: ["Ca să le poți juca și schimba. Pe cele din lista publică le vede oricine. Pe celelalte le vezi doar tu și, în timpul jocului, cei cu care joci.", "So that you can play and change them. Anyone sees those in the public list. Only you see the others and, during a game, the people you play with."],
    long: ["Până le ștergi sau îți ștergi contul. Copia dintr-un joc pornit se șterge odată cu jocul.", "Until you delete them, or your account. The copy in a running game is deleted with the game."],
  },
  {
    what: ["Conectarea cu Claude sau alt asistent", "The connection to Claude or another assistant"],
    why: ["Doar dacă o permiți: numele asistentului, de când are voie să lucreze la concursurile tale și cheile cu care intră. Asistentul vede concursurile tale.", "Only if you allow it: the assistant's name, since when it may work on your quizzes, and the keys it comes in with. The assistant sees your quizzes."],
    long: ["Până îți ștergi contul. Dacă îl deconectezi din asistent, cheile lui expiră singure în cel mult 30 de zile.", "Until you delete your account. If you disconnect it in the assistant, its keys run out by themselves within 30 days."],
  },
  {
    what: ["Adresa ta de internet (IP)", "Your internet address (IP)"],
    why: ["Ca să oprim pe cine încearcă multe parole la rând sau pornește prea multe jocuri.", "To stop anyone who tries many passwords in a row, or starts too many games."],
    long: ["Cel mult două ore de la ultima încercare.", "Two hours at most from the last try."],
  },
  {
    what: ["În browserul tău", "In your browser"],
    why: ["Limba, sunetul, jocul în care ești sau pe care îl conduci și dacă ți-am propus aplicația. Dacă ai cont, și un cookie care te ține conectat. Nimic nu te urmărește, de aceea nu te întrebăm despre cookie-uri.", "The language, the sound, the game you are in or running, and whether we offered you the app. With an account, also a cookie that keeps you signed in. Nothing follows you around, which is why we don't ask about cookies."],
    long: ["Cookie-ul: cel mult 7 zile de la ultima vizită. Restul: până ștergi datele site-ului din browser.", "The cookie: 7 days at most from your last visit. The rest: until you clear the site's data in your browser."],
  },
];
const MORE: Pair[] = [
  ["Nu avem reclame, nu urmărim ce faci și nu vindem date. Ele ajung în altă parte doar dacă alegi tu: la Google, dacă intri cu el în cont, și la asistentul căruia îi dai voie.", "There are no ads, we don't track you and we sell no data. It goes elsewhere only if you choose so: to Google, if you sign in with it, and to the assistant that you allow."],
  ["Site-ul rulează pe serverele Cloudflare, care lucrează pentru noi. Contractul cu ei cuprinde regulile europene pentru datele care ies din Uniunea Europeană. Copiile lor de siguranță se șterg singure în cel mult 30 de zile.", "The site runs on the servers of Cloudflare, who work for us. The contract with them holds the European rules for data that leaves the European Union. Their safety copies are deleted by themselves within 30 days."],
  ["De ce avem voie: contul și jocul ți le dăm la cererea ta, adică pe baza unui contract cu tine. Adresa IP o folosim pentru siguranța site-ului, un interes legitim. Îți poți face cont de la 16 ani; ca să joci, nu contează vârsta.", "Why we may: we give you the account and the game because you ask for them, which counts as a contract with you. We use the IP address for the site's safety, a legitimate interest. You must be at least 16 to make an account; to play, age doesn't matter."],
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
            <li key={k.what[1]} class="card"><h2>{say(k.what)}</h2><p>{say(k.why)}</p><p class="long"><b>{t.howLong}</b> {say(k.long)}</p></li>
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
