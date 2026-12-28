import type { Lang } from "../shared/text";
import { store } from "./store";

/** Every word on the site: [Romanian, English]. */
const WORDS = {
  tagline: ["Jocul biblic în direct, pentru toată sala", "The live Bible game for the whole room"],
  back: ["Înapoi", "Back"],
  close: ["Închide", "Close"],
  cancel: ["Renunță", "Cancel"],
  home: ["Pagina principală", "Home"],
  loading: ["Se încarcă…", "Loading…"],
  again: ["Încearcă din nou", "Try again"],
  sound: ["Sunet", "Sound"],
  soundOff: ["Oprește sunetul", "Mute"],
  soundOn: ["Pornește sunetul", "Unmute"],
  language: ["Limba", "Language"],

  // Home
  joinTitle: ["Intră în joc", "Join a game"],
  joinHint: ["Scrie codul de pe ecranul mare", "Type the code on the big screen"],
  code: ["Codul jocului", "Game code"],
  join: ["Intră", "Join"],
  noGame: ["Nu există niciun joc cu acest cod. Verifică cele 6 cifre.", "There is no game with this code. Check the 6 digits."],
  pickTitle: ["Alege un quiz și pornește-l", "Pick a quiz and start it"],
  pickHint: ["Nu ai nevoie de cont. Ceilalți intră de pe telefon.", "No account needed. Everyone else joins from their phone."],
  makeOwn: ["Fă propriul quiz", "Make your own quiz"],
  noPublic: ["Încă nu există quizuri publice.", "There are no public quizzes yet."],
  start: ["Pornește", "Start"],
  startThis: ["Pornește quizul", "Start this quiz"],
  source: ["Sursa întrebărilor:", "Questions from:"],
  copyToPanel: ["Copiază în quizurile mele", "Copy to my quizzes"],
  panel: ["Quizurile mele", "My quizzes"],

  // Player
  yourName: ["În joc ești", "In this game you are"],
  otherName: ["Alt nume", "Another name"],
  letsGo: ["Gata, intru!", "I'm in!"],
  youAreIn: ["Ai intrat în joc!", "You're in!"],
  seeYourName: ["Îți vezi numele pe ecranul mare? Jocul începe imediat.", "Can you see your name on the big screen? We start soon."],
  nextGame: ["Jocul acesta tocmai s-a terminat. Joci de la următorul.", "This game has just ended. You play from the next one on."],
  getReady: ["Pregătește-te…", "Get ready…"],
  listen: ["Ascultă întrebarea", "Listen to the question"],
  readAloud: ["Se citește cu voce tare", "It is read aloud"],
  pickAll: ["Alege toate răspunsurile corecte", "Pick all the right answers"],
  send: ["Trimite", "Send"],
  sent: ["Răspuns trimis!", "Answer sent!"],
  waitOthers: ["Așteptăm ceilalți jucători…", "Waiting for the others…"],
  right: ["Corect!", "Correct!"],
  wrong: ["Nu de data asta", "Not this time"],
  late: ["Timpul a expirat", "Time's up"],
  rightAnswer: ["Răspunsul corect", "The right answer"],
  leading: ["Ești pe primul loc!", "You're in the lead!"],
  lookUp: ["Uită-te la ecranul mare!", "Look at the big screen!"],
  finalPlace: ["Locul tău", "Your place"],
  wellPlayed: ["Bravo, ai jucat bine!", "Well played!"],
  lost: ["Reconectare…", "Reconnecting…"],
  goneTitle: ["Jocul s-a încheiat", "This game is over"],
  goneBody: ["Mulțumim că ai jucat!", "Thanks for playing!"],
  report: ["Raportează o greșeală", "Report a mistake"],
  reportAfter: ["Raportează o întrebare greșită", "Report a wrong question"],
  reportTitle: ["Ce este greșit?", "What is wrong?"],
  reportYours: ["Care crezi că este răspunsul corect?", "What do you think the right answer is?"],
  reportHint: ["Ajunge la cel care se ocupă de întrebări, fără numele tău. Punctele rămân cum sunt.", "It goes to whoever looks after the questions, without your name. The points stay as they are."],
  reportThanks: ["Mulțumim, am trimis!", "Thank you, it's sent!"],
  reportNext: ["Cel care se ocupă de întrebări va verifica și va corecta, dacă e cazul.", "Whoever looks after the questions will check it, and correct it if needed."],
  reportKept: ["Ce ai scris e păstrat. Răspunde, apoi termină raportul.", "What you wrote is kept. Answer, then finish your report."],
  reportResume: ["Termină raportul", "Finish your report"],
  reportWhich: ["Care întrebare este greșită?", "Which question is wrong?"],
  reportNone: ["Nu e nicio întrebare de raportat.", "There is no question to report."],
  reportedAlready: ["Ai raportat-o", "You reported it"],
  reportUnsent: ["Ai început să scrii", "You started writing"],
  reportEnough: ["Ai raportat deja 10 întrebări din acest joc. Mulțumim!", "You have reported 10 questions of this game already. Thank you!"],
  reportGone: ["Întrebarea nu mai poate fi raportată.", "This question can't be reported any more."],
  removedTitle: ["Ai fost scos din joc", "You were removed from the game"],
  removedBody: ["Poți intra din nou oricând.", "You can join again at any time."],
  elsewhereTitle: ["Joci în altă fereastră", "You're playing in another window"],
  elsewhereBody: ["Jocul tău este deschis în altă filă sau fereastră.", "Your game is open in another tab or window."],
  playHere: ["Joacă aici", "Play here"],
  refusedFull: ["Jocul este plin.", "This game is full."],

  // Host
  openScreen: ["Deschide ecranul mare", "Open the big screen"],
  openScreenHint: ["Se deschide o fereastră nouă. Mut-o pe proiector și apasă „Ecran complet”.", "A new window opens. Move it to the projector and press “Full screen”."],
  screenOpen: ["Ecranul mare este deschis", "The big screen is open"],
  openAnother: ["Deschide încă unul", "Open another"],
  popupBlocked: ["Browserul a blocat fereastra. Mai apasă o dată.", "The browser blocked the window. Press once more."],
  peopleJoin: ["Lumea intră de pe telefon", "People join from their phones"],
  peopleJoinHint: ["Scanează codul QR de pe ecran sau intră pe", "They scan the QR code on the screen or go to"],
  startWhenReady: ["Pornește când sunt toți", "Start when everyone is here"],
  players: ["Jucători", "Players"],
  noPlayers: ["Încă n-a intrat nimeni.", "Nobody has joined yet."],
  remove: ["Scoate din joc", "Remove from the game"],
  away: ["plecat", "away"],
  nextStart: ["Pornește jocul", "Start the game"],
  nextOptions: ["Arată variantele", "Show the options"],
  nextClose: ["Încheie întrebarea", "End the question"],
  nextBoard: ["Arată clasamentul", "Show the scores"],
  nextSlide: ["Mai departe", "Next"],
  nextPodium: ["Arată podiumul", "Show the podium"],
  auto: ["Jocul merge singur", "The game moves on by itself"],
  autoHint: ["De la întrebare la răspuns, la clasament și mai departe. Oprit: apeși tu la fiecare pas.", "From question to answer, to the scores and on. Off: you press for each step."],
  pause: ["Pauză", "Pause"],
  goOn: ["Merge singur", "Go by itself"],
  readThis: ["Citește întrebarea cu voce tare", "Read the question aloud"],
  readThisHint: ["Pe ecran nu apare textul. Când ai terminat, arată variantele.", "Its text is not on the screen. When you're done, show the options."],
  opensAlone: ["Variantele apar singure imediat.", "The options appear by themselves in a moment."],
  onTheScreen: ["Acum pe ecran", "On the screen now"],
  boardNow: ["Clasamentul", "The scores"],
  podiumNow: ["Podiumul", "The podium"],
  end: ["Încheie jocul", "End the game"],
  endAsk: ["Închei jocul acum și arăți podiumul?", "End the game now and show the podium?"],
  leave: ["Închide jocul", "Close the game"],
  playAgain: ["Joacă din nou", "Play again"],
  newRoom: ["Joc nou, cu alți jucători", "New game, with other players"],
  copyLink: ["Copiază linkul", "Copy the link"],
  pickAnother: ["Alt quiz", "Another quiz"],
  pickAnotherHint: ["Toți jucătorii rămân, iar ecranul mare și telefoanele trec singure la el.", "Every player stays; the big screen and the phones move to it by themselves."],
  notHost: ["Acest joc a fost pornit din alt browser.", "This game was started from another browser."],
  notHostHint: ["Doar browserul care l-a pornit îl poate conduce.", "Only the browser that started it can run it."],

  // Big screen
  fullScreen: ["Ecran complet", "Full screen"],
  fullScreenKey: ["Ecran complet (F)", "Full screen (F)"],
  leaveFull: ["Ieși din ecran complet (F)", "Leave full screen (F)"],
  fullScreenHint: ["Pornește și sunetul", "Turns the sound on too"],
  withoutFull: ["Continuă în fereastră", "Stay in the window"],
  scan: ["Scanează cu telefonul", "Scan with your phone"],
  orGoTo: ["sau intră pe", "or go to"],
  withCode: ["cu codul", "with the code"],
  waiting: ["Așteptăm jucătorii…", "Waiting for players…"],
  double: ["Puncte duble", "Double points"],
  noPoints: ["Fără puncte", "No points"],
  scores: ["Clasament", "Scores"],
  winners: ["Câștigătorii", "The winners"],
  thanks: ["Vă mulțumim!", "Thank you for playing!"],

  // Account
  signIn: ["Intră în cont", "Sign in"],
  signUp: ["Fă un cont", "Make an account"],
  signOut: ["Ieși din cont", "Sign out"],
  email: ["Email", "Email"],
  password: ["Parolă", "Password"],
  passwordHint: ["Cel puțin 8 caractere", "At least 8 characters"],
  haveAccount: ["Am deja cont", "I have an account"],
  noAccount: ["Nu am cont", "I have no account"],
  accountWhy: ["Cu un cont faci și păstrezi propriile quizuri. Ca să joci, nu ai nevoie de el.", "With an account you make and keep your own quizzes. You don't need one to play."],
  from16: ["Conturile sunt pentru cei de cel puțin 16 ani.", "Accounts are for people of 16 or older."],
  nickname: ["Aici te numești", "Here you are"],
  nicknameWhy: ["Nu-ți cerem numele adevărat. Îl vrei pe acesta sau altul?", "We don't ask for your real name. Keep this one, or take another?"],
  nicknameDone: ["Îmi place", "I like it"],
  myAccount: ["Contul meu", "My account"],
  nickname2: ["Poreclă", "Nickname"],
  myData: ["Descarcă datele mele", "Download my data"],
  deleteAccount: ["Șterge contul", "Delete my account"],
  deleteAccountAsk: ["Îți ștergi contul?", "Delete your account?"],
  deleteAccountWhat: ["Se șterg emailul, porecla și toate concursurile tale, și cele din lista publică. Nu se mai poate reveni. Dacă vrei să le păstrezi, descarcă-ți întâi datele.", "Your email, your nickname and all your quizzes are deleted, those in the public list too. This cannot be undone. To keep them, download your data first."],
  deleteForGood: ["Șterge definitiv", "Delete for good"],
  badPassword: ["Parola nu se potrivește.", "The password is wrong."],
  signInAgain: ["Ai intrat în cont acum mai mult de o zi. Ieși din cont, intră din nou și apoi șterge-l.", "You signed in more than a day ago. Sign out, sign in again, and then delete it."],
  privacy: ["Ce date păstrăm", "What we keep about you"],
  privacyLead: ["Cât mai puține. Iată toate, pe scurt.", "As little as we can. Here is all of it, in short."],
  howLong: ["Cât timp:", "How long:"],
  yourRights: ["Drepturile tale", "Your rights"],
  rightsSelf: ["Îți poți vedea, descărca și șterge singur datele, din „Contul meu”, în", "You can see, download and delete your data yourself, under “My account”, in"],
  rightsAsk: ["Pentru orice altceva, cum ar fi o corectare, scrie-ne la", "For anything else, such as a correction, write to us at"],
  rightsComplain: ["Dacă nu ești mulțumit de răspuns, te poți plânge la", "If our answer doesn't satisfy you, you can complain to"],
  controller: ["De date răspunde", "Responsible for the data:"],
  badSignIn: ["Emailul sau parola nu se potrivesc.", "The email or the password is wrong."],
  emailTaken: ["Există deja un cont cu acest email.", "There is already an account with this email."],
  install: ["Instalează aplicația", "Install the app"],
  installTitle: ["Ia jocul cu tine", "Take the game with you"],
  installWhy: ["Pune Bible Quiz printre aplicațiile tale. Data viitoare îl deschizi dintr-o atingere, pe tot ecranul.", "Put Bible Quiz among your apps. Next time it opens with one tap, on the whole screen."],
  installShare: ["Atinge „Partajați”. Dacă nu vezi semnul, deschide întâi meniul paginii, de lângă adresă.", "Tap “Share”. If you don't see its sign, first open the page menu, next to the address."],
  installAdd: ["Alege „Adăugați la ecranul principal”.", "Choose “Add to Home Screen”."],
  installDone: ["Atinge „Adăugați”. Gata!", "Tap “Add”. That's it!"],
  notNow: ["Nu acum", "Not now"],
  google: ["Continuă cu Google", "Continue with Google"],
  orEmail: ["sau cu email", "or with email"],
  googleJoin: ["Ai deja un cont cu acest email. Intră acum cu parola lui, iar de data viitoare merge și cu Google.", "You already have an account with this email. Sign in with its password now, and next time Google works too."],
  googleFailed: ["Nu am reușit cu Google. Încearcă din nou sau folosește emailul.", "It didn't work with Google. Try again, or use your email."],
  consentTitle: ["Permiți accesul?", "Allow access?"],
  consentBody: ["vrea să-ți vadă și să-ți schimbe quizurile de pe acest site.", "wants to see and change your quizzes on this site."],
  consentGoes: ["După răspuns ajungi la:", "Your answer takes you to:"],
  consentCare: ["Permite doar dacă tu ai pornit această conectare.", "Allow it only if you started this connection yourself."],
  allow: ["Permit", "Allow"],
  deny: ["Nu permit", "Don't allow"],

  // Panel
  newQuiz: ["Quiz nou", "New quiz"],
  import: ["Importă JSON", "Import JSON"],
  importHere: ["Importă", "Import"],
  importAsk: ["Fișierul înlocuiește tot ce este acum în acest quiz. Continui?", "The file replaces everything now in this quiz. Go on?"],
  replace: ["Înlocuiește", "Replace"],
  imported: ["Quizul a fost importat.", "The quiz was imported."],
  download: ["Descarcă JSON", "Download JSON"],
  edit: ["Modifică", "Edit"],
  copy: ["Fă o copie", "Make a copy"],
  remove2: ["Șterge", "Delete"],
  reports: ["Întrebări raportate", "Reported questions"],
  reportsHint: ["Jucătorii cred că răspunsul e altul. Verifică, apoi corectează întrebarea sau respinge raportul.", "Players think the answer is another one. Check, then correct the question or dismiss the report."],
  inQuizzes: ["În:", "In:"],
  answerNow: ["Răspunsul de acum", "The answer now"],
  playersWrote: ["Jucătorii au scris", "Players wrote"],
  dismiss: ["Respinge", "Dismiss"],
  dismissed: ["Raportul a fost respins. Întrebarea rămâne cum era.", "The report is dismissed. The question stays as it was."],
  correct: ["Corectează", "Correct it"],
  correctTitle: ["Corectează întrebarea", "Correct the question"],
  correctHint: ["Se schimbă în toate quizurile tale care o au. Punctele deja date rămân.", "It changes in all your quizzes that have it. Points already given stay."],
  correctHintOwner: ["Se schimbă în toate quizurile tale și în copiile altora, dacă nu au modificat întrebarea. Punctele deja date rămân.", "It changes in all your quizzes, and in other people's copies where they left the question as it was. Points already given stay."],
  correctSave: ["Salvează corectura", "Save the correction"],
  bothRight: ["Ambele sunt corecte", "Both are right"],
  staleReport: ["Întrebarea s-a schimbat între timp. Închide și uită-te din nou.", "The question has changed meanwhile. Close this and look again."],
  removeAsk: ["Ștergi definitiv quizul", "Delete this quiz for good:"],
  noQuizzes: ["Aici vor sta quizurile tale", "Your quizzes will be here"],
  noQuizzesHint: ["Începe unul nou, importă un fișier JSON sau copiază unul gata făcut.", "Start a new one, import a JSON file, or copy a ready one."],
  untitled: ["Quiz fără titlu", "Untitled quiz"],
  public: ["Public", "Public"],
  private: ["Doar al meu", "Only mine"],
  withClaude: ["Fă quizuri cu Claude", "Make quizzes with Claude"],
  claudeBody: ["Îi spui lui Claude tema, iar quizul apare aici. În Claude Code, scrie pe rând:", "Tell Claude the theme and the quiz appears here. In Claude Code, type one by one:"],
  claudeSite: ["Când îți cere adresa site-ului, scrie:", "When it asks for the site's address, write:"],
  claudeMcp: ["Sau conectează orice asistent care știe MCP la adresa:", "Or connect any assistant that speaks MCP to:"],
  copied: ["Copiat", "Copied"],
  copyText: ["Copiază", "Copy"],

  // Editor
  about: ["Despre quiz", "About the quiz"],
  title: ["Titlu", "Title"],
  description: ["Descriere", "Description"],
  descriptionHint: ["O propoziție, pentru lista de quizuri", "One sentence, for the list of quizzes"],
  sourceName: ["De unde sunt întrebările", "Where the questions come from"],
  sourceUrl: ["Adresa sursei", "Address of the source"],
  badUrl: ["Adresa nu pare corectă și nu a fost salvată.", "This address doesn't look right, and wasn't saved."],
  onPublic: ["În lista publică", "In the public list"],
  onPublicHint: ["Oricine îl vede și îl poate porni.", "Anyone sees it and can start it."],
  addQuestion: ["Întrebare", "Question"],
  addInfo: ["Text", "Text slide"],
  questionHere: ["Scrie întrebarea aici", "Write the question here"],
  infoHere: ["Titlul slide-ului", "The slide's title"],
  bodyHere: ["Textul de sub titlu", "The words under the title"],
  option: ["Varianta", "Option"],
  optionMay: ["(opțional)", "(optional)"],
  markRight: ["Răspuns corect", "Right answer"],
  tickHint: ["Bifează răspunsul corect.", "Tick the right answer."],
  manyRight: ["Mai multe răspunsuri corecte: jucătorii trebuie să le aleagă pe toate.", "More than one right answer: players must pick them all."],
  showText: ["Arată întrebarea pe ecran", "Show the question on the screen"],
  showTextOn: ["Pornit: toți o văd pe ecran și pe telefon.", "On: everyone sees it on the screen and on their phone."],
  showTextOff: ["Oprit: apar doar variantele, iar tu citești întrebarea cu voce tare.", "Off: only the options appear, and you read the question aloud."],
  seconds: ["Timp de răspuns", "Time to answer"],
  pointsFor: ["Puncte", "Points"],
  pointsNormal: ["Normale", "Normal"],
  pointsDouble: ["Duble", "Double"],
  pointsNone: ["Fără", "None"],
  reference: ["Verset", "Bible verse"],
  referenceHint: ["ex. Geneza 6:14", "e.g. Genesis 6:14"],
  up: ["Mută mai sus", "Move up"],
  down: ["Mută mai jos", "Move down"],
  double2: ["Dublează", "Duplicate"],
  removeSlide: ["Șterge slide-ul", "Delete the slide"],
  undo: ["Anulează", "Undo"],
  slideRemoved: ["Slide șters", "Slide deleted"],
  saving: ["Se salvează…", "Saving…"],
  saved: ["Salvat", "Saved"],
  notSaved: ["Nesalvat", "Not saved"],
  readOnlyTitle: ["Acest quiz nu e al tău", "This quiz isn't yours"],
  slides: ["Slide-uri", "Slides"],
  otherLanguage: ["Lipsește traducerea", "No translation yet"],
  fixFirst: ["Mai e puțin de completat:", "A little left to fill in:"],
  problemTitle: ["Quizul are nevoie de un titlu.", "The quiz needs a title."],
  problemEmpty: ["Adaugă cel puțin o întrebare.", "Add at least one question."],
  problemText: ["Lipsește textul.", "The text is missing."],
  problemOptions: ["Scrie cel puțin două variante.", "Write at least two options."],
  problemCorrect: ["Marchează răspunsul corect.", "Mark the right answer."],
  changedTitle: ["Quizul a fost schimbat în altă parte", "The quiz was changed elsewhere"],
  changedBody: ["Încarcă varianta nouă și refă ultima modificare.", "Load the new version, then make your last change again."],
  load: ["Încarcă", "Load it"],

  // What went wrong
  errSignin: ["Intră în cont ca să continui.", "Sign in to go on."],
  errOwner: ["Doar proprietarul site-ului poate face asta.", "Only the site's owner can do this."],
  errPlaying: ["Jocul este în desfășurare. Încheie-l mai întâi.", "A game is being played. End it first."],
  errMissing: ["Nu am găsit pagina sau quizul.", "This page or quiz was not found."],
  errInvalid: ["Fișierul nu poate fi folosit.", "This file can't be used."],
  errProblems: ["Quizul are slide-uri neterminate.", "The quiz has unfinished slides."],
  errFull: ["Ai ajuns la numărul maxim de quizuri.", "You reached the most quizzes one account can have."],
  errSlow: ["Prea multe încercări. Așteaptă un minut.", "Too many tries. Wait a minute."],
  errServer: ["Ceva nu a mers. Încearcă din nou.", "Something went wrong. Try again."],
  errOffline: ["Nu există conexiune la internet.", "There is no internet connection."],
} as const satisfies Record<string, readonly [string, string]>;

type Word = keyof typeof WORDS;

const stored = localStorage.getItem("bq:lang");
export const lang = store<Lang>(stored === "ro" || stored === "en" ? stored : navigator.languages.some((l) => l.startsWith("ro")) ? "ro" : "en");
lang.watch(() => {
  localStorage.setItem("bq:lang", lang.value);
  document.documentElement.lang = lang.value;
});
document.documentElement.lang = lang.value;

export const t = new Proxy({} as Record<Word, string>, { get: (_, word: Word) => WORDS[word][lang.value === "ro" ? 0 : 1] });

/** One, a few, and from twenty on with "de" in Romanian; one and more in English. */
const COUNTED = {
  player: [["jucător", "jucători"], ["player", "players"]],
  answer: [["răspuns", "răspunsuri"], ["answer", "answers"]],
  question: [["întrebare", "întrebări"], ["question", "questions"]],
  second: [["secundă", "secunde"], ["second", "seconds"]],
  quiz: [["quiz", "quizuri"], ["quiz", "quizzes"]],
  point: [["punct", "puncte"], ["point", "points"]],
} as const;
export function unit(n: number, what: keyof typeof COUNTED): string {
  const [one, many] = COUNTED[what][lang.value === "ro" ? 0 : 1];
  if (n === 1) return one;
  return lang.value === "ro" && n >= 20 && (n % 100 === 0 || n % 100 >= 20) ? `de ${many}` : many;
}
export const counted = (n: number, what: keyof typeof COUNTED) => `${num(n)} ${unit(n, what)}`;
export const num = (n: number) => n.toLocaleString(lang.value === "ro" ? "ro-RO" : "en-GB");
export const place = (n: number) => (lang.value === "ro" ? `Locul ${n}` : `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10 < 4 ? n % 10 : 0]} place`);
export const behind = (name: string, gap: number) => (lang.value === "ro" ? `La ${counted(gap, "point")} de ${name}` : `${counted(gap, "point")} behind ${name}`);
export const timesWritten = (n: number) => (lang.value === "ro" ? `scris de ${n} ori` : `written ${n} times`);
export const corrected = (n: number) => (lang.value === "ro" ? `Întrebarea este corectată în ${n === 1 ? "un quiz" : counted(n, "quiz")}.` : `The question is corrected in ${counted(n, "quiz")}.`);
/** Beyond what is kept for a question: src/worker/reports.ts. */
export const andMore = (n: number) => (lang.value === "ro" ? `și încă ${num(n)}, prea multe ca să fie păstrate` : `and ${num(n)} more, too many to keep`);
const LANGUAGES = { ro: ["română", "Romanian"], en: ["engleză", "English"] } as const;
export const languageName = (of: Lang) => LANGUAGES[of][lang.value === "ro" ? 0 : 1];
export const stillThere = (of: Lang, right: string) => (lang.value === "ro" ? `În ${languageName(of)} nu ai schimbat nimic: răspunsul corect este tot „${right}”.` : `You changed nothing in ${languageName(of)}: the right answer there is still “${right}”.`);
export const noLonger = (answer: string) => (lang.value === "ro" ? `„${answer}” nu mai este răspuns corect.` : `“${answer}” is no longer a right answer.`);
export const correctToo = (of: Lang) => (lang.value === "ro" ? `Corectează și în ${languageName(of)}` : `Correct the ${languageName(of)} too`);
export const saveOnly = (of: Lang) => (lang.value === "ro" ? `Salvează doar în ${languageName(of)}` : `Save in ${languageName(of)} only`);
export const streak = (n: number) => (lang.value === "ro" ? `${n} corecte la rând` : `${n} right in a row`);

/** What an imported file has wrong, and where: `at` is the place and the kind of the first mistake the server found. */
const MISTAKES: Record<string, readonly [string, string]> = {
  json: ["Nu este un fișier JSON întreg.", "It isn't a whole JSON file."],
  large: ["Este prea mare.", "It is too large."],
  options: ["trebuie să aibă 2, 3 sau 4 variante de răspuns.", "it needs 2, 3 or 4 answer options."],
  seconds: ["timpul (seconds) trebuie să fie un număr întreg, de la 5 la 240.", "its time (seconds) must be a whole number from 5 to 240."],
  points: ["punctele (points) pot fi doar normal, double sau none.", "its points can only be normal, double or none."],
  type: ["felul lui (type) poate fi doar question sau info.", "its type can only be question or info."],
  slides: ["Lista de slide-uri (slides) lipsește sau are peste 100.", "The list of slides is missing, or has over 100."],
  title: ["Lipsește titlul (title).", "The title is missing."],
  url: ["Adresa sursei (source, url) trebuie să înceapă cu https://", "The source's address (source, url) must start with https://"],
  format: ["Nu este un quiz făcut aici (format).", "It isn't a quiz made here (format)."],
  long: ["un text este prea lung", "a text is too long"],
  extra: ["are un câmp pe care nu îl cunoaștem", "it has a field we don't know"],
  other: ["ceva lipsește sau nu e scris cum trebuie", "something is missing or not written as it should be"],
};
export function notRight(at?: { path: (string | number)[]; code: string }): string {
  const { path, code } = at ?? { path: [], code: "other" };
  const said = (what: string) => MISTAKES[what]![lang.value === "ro" ? 0 : 1];
  if (code === "json") return said("json");
  if (!path.length && code === "too_big") return said("large");
  const inSlide = path[0] === "slides" && typeof path[1] === "number";
  const field = path.findLast((p) => typeof p === "string" && p !== "ro" && p !== "en" && (!inSlide || p !== "slides"));
  const place = inSlide ? `Slide ${Number(path[1]) + 1}: ` : "";
  const known = field !== undefined && Object.hasOwn(MISTAKES, field) && typeof path.at(-1) === "string";
  if (code === "unrecognized_keys" || (code === "too_big" && field !== "options" && field !== "seconds" && field !== "slides") || !known) {
    const what = said(code === "unrecognized_keys" ? "extra" : code === "too_big" ? "long" : "other");
    const words = field === undefined ? what : `${what} (${field})`;
    return `${place || words[0]!.toUpperCase()}${place ? words : words.slice(1)}.`;
  }
  return place + said(String(field));
}
