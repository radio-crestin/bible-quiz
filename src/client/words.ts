import { isEnglish, languageOf, pageOf } from "../shared/address";
import type { Lang } from "../shared/text";
import { store } from "./store";
import { BATTLE } from "./words-battle";
import { LOOK } from "./words-look";
import { MAKE } from "./words-make";
import { MEDIA } from "./words-media";
import { ONLINE } from "./words-online";
import { WARM } from "./words-warm-up";
import { SHARE } from "./words-share";
import { TEAMS } from "./words-teams";
import { TYPING } from "./words-typed";

/** What the site is called in Romanian: each domain may have its own, which the server writes in the page. */
export const NAME = document.documentElement.dataset?.name ?? "Concurs Biblic";

/** Every word on the site: [Romanian, English]. */
const WORDS = {
  appName: [NAME, "Bible Quiz"],
  ...LOOK,
  ...MAKE,
  ...WARM,
  ...ONLINE,
  ...MEDIA,
  ...TEAMS,
  ...BATTLE,
  ...TYPING,
  ...SHARE,
  back: ["Înapoi", "Back"],
  close: ["Închide", "Close"],
  cancel: ["Renunță", "Cancel"],
  home: ["Pagina principală", "Home"],
  trialSite: ["Aici se încearcă versiunile noi. Ce faci aici rămâne doar aici. Concursul adevărat este la", "New versions are tried here. What you do here stays here. The real quiz is at"],
  loading: ["Se încarcă…", "Loading…"],
  again: ["Încearcă din nou", "Try again"],
  sound: ["Sunet", "Sound"],
  soundIsOff: ["sunet oprit", "sound off"],
  soundWaits: ["Apasă oriunde ca să pornească sunetul", "Press anywhere to turn the sound on"],
  music: ["Muzică", "Music"],
  stopMusic: ["Oprește muzica", "Stop the music"],
  startMusic: ["Pornește muzica", "Start the music"],
  musicStopped: ["oprită", "stopped"],
  musicTitle: ["Muzica pe ecranul mare", "Music on the big screen"],
  musicLead: ["Alege ce se aude cât intră jucătorii și, mai încet, între întrebări. În aceeași sală, jocul nu se aude pe telefoanele celorlalți.", "Choose what plays while people join and, more softly, between questions. When you are in the same room, the other phones stay silent."],
  musicLoud: ["Volumul muzicii", "Music volume"],
  gameMusic: ["Muzica jocului", "The game's own music"],
  gameMusicHint: ["Melodii diferite de la un joc la altul.", "Different tunes from game to game."],
  noMusic: ["Fără muzică", "No music"],
  listenTo: ["Ascultă", "Listen"],
  stopListening: ["Oprește", "Stop"],
  ownSong: ["Melodia ta", "Your own song"],
  addSong: ["Adaugă melodia ta", "Add your own song"],
  otherSong: ["Înlocuiește melodia ta", "Replace your song"],
  dropSong: ["Scoate melodia", "Remove the song"],
  ownSongHint: ["Melodia rămâne doar în acest browser: nu o trimitem nicăieri. Dacă ecranul mare e pe alt calculator, adaug-o acolo, de la butonul cu nota muzicală.", "Your song stays in this browser only: we don't send it anywhere. If the big screen is on another computer, add it there, with the music note button."],
  songKind: ["Fișierul acesta nu poate fi redat. Alege o melodie: MP3, M4A, WAV sau OGG.", "This file can't be played. Choose a song: MP3, M4A, WAV or OGG."],
  songBig: ["Fișierul are peste 40 MB. Alege unul mai mic.", "The file is over 40 MB. Choose a smaller one."],
  songRoom: ["Browserul nu mai are loc pentru melodia aceasta.", "This browser has no room left for this song."],
  hymnsFree: ["Cântările sunt din domeniul public, înregistrate pentru acest joc.", "The hymns are in the public domain, recorded for this game."],
  allSound: ["Sunetul pe ecranul mare", "Big screen sound"],
  allSoundHint: ["Dacă îl oprești, nu se mai aud muzica și efectele.", "The music and the effects. When it's off, nothing is heard."],
  language: ["Limba", "Language"],
  languageTitle: ["Alege limba", "Choose your language"],
  languageSearch: ["Caută o limbă", "Search for a language"],
  languageNone: ["Nu avem încă această limbă.", "We don't have this language yet."],

  // Home
  joinTitle: ["Intră în joc", "Join a game"],
  code: ["Codul jocului", "Game code"],
  join: ["Intră", "Join"],
  noGame: ["Nu există niciun joc cu acest cod. Verifică cele 6 cifre.", "There is no game with this code. Check the 6 digits."],
  search: ["Caută", "Search"],
  searchHint: ["Nașterea Domnului Isus, Ioan 3…", "Moses, Christmas, John 3…"],
  clear: ["Șterge ce ai scris", "Clear"],
  themes: ["Subiect", "About"],
  allThemes: ["Toate", "All"],
  general: ["Generale", "General"],
  made: ["De la jucători", "From players"],
  books: ["Cărți ale Bibliei", "Books of the Bible"],
  people: ["Oameni", "People"],
  events: ["Întâmplări", "Events"],
  topics: ["Teme", "Topics"],
  publicOnes: ["Pentru toți", "For everyone"],
  madeAll: ["Toate de la jucători", "All from players"],
  generalAll: ["Toate cele generale", "All the general ones"],
  booksAll: ["Toate cărțile", "All the books"],
  peopleAll: ["Toți oamenii", "All the people"],
  eventsAll: ["Toate întâmplările", "All the events"],
  topicsAll: ["Toate temele", "All the topics"],
  looking: ["Se caută…", "Looking…"],
  order: ["Ordinea", "Order"],
  mixed: ["Amestecate", "Shuffled"],
  closestFirst: ["Cele mai relevante", "Best matches"],
  mostPlayed: ["Cele mai jucate", "Most played"],
  hardest: ["Cele mai grele", "Hardest"],
  tooEarly: ["Încă nu știm", "Too early to tell"],
  closest: ["Vezi primele 100 de rezultate. Adaugă un cuvânt ca să restrângi căutarea.", "Showing the top 100 matches. Add a word to narrow your search."],
  noneFound: ["Nu am găsit nimic", "Nothing found"],
  noneFoundHint: ["Încearcă un singur cuvânt: o carte a Bibliei, un om sau o întâmplare, de exemplu Geneza, David sau Potopul.", "Try a single word: a book of the Bible, a person or an event, such as Genesis, David or the Flood."],
  searchAll: ["Caută în toate temele", "Search all the themes"],
  showAll: ["Arată-le pe toate", "Show them all"],
  more: ["Încarcă mai multe concursuri", "Load more quizzes"],
  credit: ["Întrebările concursurilor noastre sunt de la", "The questions of our own quizzes are from"],
  and: ["și", "and"],
  noPublic: ["Încă nu există concursuri publice.", "There are no public quizzes yet."],
  start: ["Pornește", "Start"],
  source: ["Sursa întrebărilor:", "Questions from:"],
  questionSource: ["Întrebarea este de la", "This question is from"],
  copyToPanel: ["Copiază în concursurile mele", "Copy to my quizzes"],
  panel: ["Concursurile mele", "My quizzes"],

  // Player
  yourName: ["Numele tău în joc", "Your name in the game"],
  nameHint: ["Scrie un nume", "Type a name"],
  robot: ["Robot", "Robot"],
  funnyName: ["Nume amuzant", "Funny name"],
  nameTaken: ["Cineva din joc are deja numele acesta. Alege altul.", "Someone in the game has this name already. Pick another."],
  letsGo: ["Gata, intru!", "I'm in!"],
  youAreIn: ["Ai intrat în joc!", "You're in!"],
  nextGame: ["Jocul tocmai s-a terminat. Poți intra în următorul.", "This game has just ended. You can play the next one."],
  getReady: ["Pregătește-te…", "Get ready…"],
  listen: ["Ascultă întrebarea", "Listen to the question"],
  readAloud: ["Se citește cu voce tare", "It is read aloud"],
  pickAll: ["Alege toate răspunsurile corecte", "Pick all the right answers"],
  send: ["Trimite", "Send"],
  sent: ["Răspuns trimis!", "Answer sent!"],
  right: ["Corect!", "Correct!"],
  wrong: ["Nu de data asta", "Not this time"],
  late: ["Timpul a expirat", "Time's up"],
  notRight: ["Greșit", "Wrong"],
  rightAnswer: ["Răspunsul corect", "The right answer"],
  rightAnswers: ["Răspunsurile corecte", "The right answers"],
  leading: ["Ești pe primul loc!", "You're in the lead!"],
  finalPlace: ["Locul tău", "Your place"],
  wellPlayed: ["Bravo, ai jucat bine!", "Well played!"],
  lost: ["Reconectare…", "Reconnecting…"],
  goneTitle: ["Jocul s-a încheiat", "This game is over"],
  goneBody: ["Mulțumim că ai jucat!", "Thanks for playing!"],
  report: ["Raportează o greșeală", "Report a mistake"],
  reportAfter: ["Raportează o întrebare greșită", "Report a wrong question"],
  reportTitle: ["Ce este greșit?", "What is wrong?"],
  reportYours: ["Care crezi că este răspunsul corect?", "What do you think the right answer is?"],
  reportHint: ["Mesajul ajunge fără numele tău la cine se ocupă de întrebări. Punctajul nu se schimbă.", "It goes to whoever looks after the questions, without your name. The points stay as they are."],
  reportThanks: ["Mulțumim, am trimis mesajul!", "Thank you, it's sent!"],
  reportNext: ["Persoana care se ocupă de întrebări o va verifica și o va corecta dacă e cazul.", "Whoever looks after the questions will check it, and correct it if needed."],
  reportKept: ["Am păstrat ce ai scris. Răspunde, apoi termină raportul.", "What you wrote is kept. Answer, then finish your report."],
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
  leaveAsk: ["Ieși din joc?", "Leave the game?"],
  leaveHostAuto: ["Jocul continuă automat.", "The game goes on by itself."],
  leaveHostHeld: ["Jocul te așteaptă. Dacă o întrebare e în curs, timpul ei se scurge în continuare.", "The game waits for you. Only a question that is already open ends by itself, on its own time."],
  leaveBackHere: ["Poți reveni de pe pagina principală, din același browser.", "Come back to it from the home page, in this browser."],
  leaveBackApp: ["Poți reveni de pe pagina principală a aplicației.", "Come back to it from the app's home page."],
  leaveBackAnywhere: ["Poți reveni de pe pagina principală, din contul tău, și de pe alt dispozitiv.", "Come back to it from the home page, on any device where you're signed in."],
  leaveYes: ["Ies", "Leave"],
  leaveNo: ["Rămân", "Stay"],
  yourGames: ["Jocuri neterminate", "Unfinished games"],
  hosting: ["Gazdă ·", "Host ·"],
  backToGame: ["Continuă", "Continue"],
  dropGame: ["Scoate din listă", "Remove from the list"],
  dropGameAsk: ["Scoți jocul din listă?", "Remove this game from the list?"],
  dropGameLed: ["Nu mai poți fi gazdă de aici. Ceilalți rămân în joc.", "You can't run it from here any more. The others stay in the game."],
  dropGamePlayed: ["Îți pierzi locul și punctele. Ceilalți joacă mai departe.", "You lose your place and your points. The others play on."],
  refusedFull: ["Nu mai sunt locuri.", "This game is full."],

  // Host
  openScreen: ["Deschide ecranul mare", "Open the big screen"],
  openScreenHint: ["Sau deschide ecranul de aici și mută fereastra nouă pe proiector.", "Or open it from here, and move the new window to the projector."],
  copyScreen: ["Copiază linkul ecranului", "Copy big screen link"],
  copiedScreen: ["Copiat! Oricine îl deschide vede ecranul", "Copied! Anyone who opens it sees the screen"],
  copyByHand: ["Nu am putut copia linkul. Copiază-l tu de aici:", "We couldn't copy the link. Copy it yourself from here:"],
  screenGone: ["Jocul s-a încheiat. Nu-l mai poți vedea aici.", "The game is over, so this link has nothing more to show."],
  screenOpen: ["Ecranul mare e deschis", "Big screen is open"],
  openAnother: ["Deschide încă unul", "Open another"],
  popupBlocked: ["Browserul a blocat fereastra. Mai apasă o dată.", "The browser blocked the window. Press once more."],
  peopleJoin: ["Jucătorii intră de pe telefon", "Players join from their phones"],
  peopleJoinHint: ["Scanează codul QR, deschid linkul sau intră pe", "They scan the QR code, open the link or go to"],
  startWhenReady: ["Începe când sunt toți aici", "Start when everyone is here"],
  players: ["Jucători", "Players"],
  noPlayers: ["Încă n-a intrat nimeni.", "Nobody has joined yet."],
  remove: ["Scoate din joc", "Remove from the game"],
  away: ["plecat", "away"],
  paused: ["în pauză", "paused"],
  onPause: ["În pauză:", "Paused:"],
  nextStart: ["Pornește jocul", "Start the game"],
  nextOptions: ["Arată variantele", "Show the options"],
  nextClose: ["Încheie întrebarea", "End the question"],
  nextBoard: ["Arată clasamentul", "Show the leaderboard"],
  nextSlide: ["Continuă", "Continue"],
  nextPodium: ["Arată podiumul", "Show the podium"],
  auto: ["Jocul merge singur", "The game moves on by itself"],
  autoHint: ["Dacă dezactivezi opțiunea, apeși tu după fiecare răspuns ca să mergeți mai departe. Fiecare întrebare își păstrează timpul, iar viteza contează.", "Off: after each answer, you press to go on. Each question keeps its own time, and speed still counts."],
  pause: ["Pauză", "Pause"],
  isPaused: ["Jocul e în pauză", "The game is paused"],
  goOn: ["Continuă automat", "Go on by itself"],
  readThis: ["Citește întrebarea cu voce tare", "Read the question aloud"],
  readThisHint: ["Pe ecran nu apare textul. Când ai terminat, arată variantele.", "Its text is not on the screen. When you're done, show the options."],
  opensAlone: ["Variantele apar în câteva clipe.", "The options appear by themselves in a moment."],
  boardNow: ["Clasamentul", "The leaderboard"],
  podiumNow: ["Podiumul", "The podium"],
  end: ["Încheie jocul", "End the game"],
  endAsk: ["Închei jocul acum și arăți podiumul?", "End the game now and show the podium?"],
  leave: ["Închide jocul", "Close the game"],
  playAgain: ["Joacă din nou", "Play again"],
  newRoom: ["Joc nou, cu alți jucători", "New game, with other players"],
  copyLink: ["Copiază linkul", "Copy the link"],
  nextTitle: ["Mai joci unul?", "Play another?"],
  nextNew: ["Pe acestea nu le-ai jucat încă.", "You haven't played these yet."],
  suggestTitle: ["Ce jucăm acum?", "What do we play next?"],
  suggestHint: ["Apasă pe un concurs ca să îl propui tuturor. Gazda alege.", "Tap a quiz to suggest it to everyone. The host chooses."],
  suggested: ["Propunerile jucătorilor", "The players suggest"],
  suggestedHint: ["Apasă pe cel care îți place și ție. Gazda alege.", "Tap the one you want too. The host chooses."],
  suggestedChoose: ["Apasă pe unul și toți trec la el.", "Tap one and everyone goes on to it."],
  suggestedMore: ["Încă {n} propuneri", "{n} more suggestions"],
  suggestedOneMore: ["Încă o propunere", "1 more suggestion"],
  suggestedWall: ["Gazda alege. Propune și tu, de pe telefon.", "The host chooses. Suggest one on your phone."],
  pickAnother: ["Alt concurs", "Another quiz"],
  pickAnotherHint: ["Toți rămân în joc. Noul concurs apare automat pe toate ecranele.", "Every player stays, and the game moves to it by itself on every screen."],
  notHost: ["Doar gazda poate conduce jocul.", "Only the host can run this game."],
  notHostHint: ["Ești gazda? Intră în contul cu care ai pornit jocul sau folosește browserul din care l-ai pornit.", "Are you the host? Sign in to the account you started it with, or use the browser you started it in."],

  // Big screen
  fullScreen: ["Ecran complet", "Full screen"],
  fullScreenKey: ["Ecran complet (F)", "Full screen (F)"],
  leaveFull: ["Ieși din ecran complet (F)", "Leave full screen (F)"],
  fullScreenHint: ["Pornește și sunetul: browserul îl ține oprit până la primul clic.", "Turns the sound on too: the browser holds it back until the first click."],
  withoutFull: ["Continuă în fereastră", "Stay in the window"],
  leaveScreen: ["Închide ecranul mare", "Close the big screen"],
  scan: ["Scanează cu telefonul", "Scan with your phone"],
  waiting: ["Așteptăm jucătorii…", "Waiting for players…"],
  noPoints: ["Fără puncte", "No points"],
  scores: ["Clasament", "Leaderboard"],
  winners: ["Câștigătorii", "The winners"],
  thanks: ["Vă mulțumim!", "Thank you for playing!"],

  // Account
  signIn: ["Intră în cont", "Sign in"],
  signUp: ["Creează un cont nou", "Create a new account"],
  signOut: ["Ieși din cont", "Sign out"],
  email: ["Email", "Email"],
  password: ["Parolă", "Password"],
  passwordHint: ["Cel puțin 8 caractere", "At least 8 characters"],
  haveAccount: ["Am deja cont", "I have an account"],
  accountWhy: ["Cu un cont poți crea și păstra concursuri. Ca să joci, nu ai nevoie de cont.", "With an account you make and keep your own quizzes. You don't need one to play."],
  from16: ["Îți poți face cont de la 16 ani. Dacă îl faci, ești de acord cu termenii.", "You must be at least 16 to make an account. By making one you agree to the terms."],
  nickname: ["Porecla ta", "Your nickname"],
  nicknameWhy: ["Așa îți spunem aici. Nu trebuie să fie numele tău adevărat.", "This is what we call you here. It doesn't have to be your real name."],
  nicknameDone: ["Salvează", "Save"],
  change: ["Schimbă", "Change"],
  see: ["Vezi", "See"],
  yourData: ["Datele tale", "Your data"],
  myDataHint: ["Tot ce păstrăm despre tine, într-un fișier", "All we keep about you, in one file"],
  deleteAccountHint: ["Cu toate concursurile tale", "With all your quizzes"],
  myAccount: ["Contul meu", "My account"],
  nickname2: ["Poreclă", "Nickname"],
  seeAll: ["Toate", "See all"],
  myGames: ["Jocurile mele", "My games"],
  myResultsHint: ["Locurile din clasament și jocurile individuale", "Your places in the ranking, and your solo games"],
  nicknameNone: ["Alege cum să îți spunem", "Choose what we call you"],
  reportsShort: ["Jucătorii cred că e o greșeală", "Players think there is a mistake"],
  myData: ["Descarcă datele mele", "Download my data"],
  myDataFile: ["datele-mele.json", "my-data.json"],
  deleteAccount: ["Șterge contul", "Delete my account"],
  deleteAccountAsk: ["Îți ștergi contul?", "Delete your account?"],
  deleteAccountWhat: ["Ștergem emailul, porecla și toate concursurile tale, inclusiv pe cele publice. Nu le mai putem aduce înapoi. Dacă vrei să păstrezi ceva, descarcă-ți întâi datele.", "We delete your email, your nickname and all your quizzes, the public ones too. We can't bring them back. To keep anything, download your data first."],
  deleteForGood: ["Șterge definitiv", "Delete for good"],
  badPassword: ["Parola e greșită.", "The password is wrong."],
  otherAccount: ["În altă fereastră ai intrat cu alt cont. Închide mesajul și vezi în ce cont ești acum.", "You signed in with another account in another window. Close this message and check which account you are in."],
  signInAgain: ["Ai intrat în cont acum mai mult de o zi. Ieși din cont, intră din nou și apoi șterge-l.", "You signed in more than a day ago. Sign out, sign in again, and then delete it."],
  privacy: ["Politica de confidențialitate", "Privacy policy"],
  terms: ["Termeni de folosire", "Terms of use"],
  openSource: ["Cod open source pe GitHub", "Open source on GitHub"],
  // The end of the first page: short names, for two rows on a phone.
  footQuizzes: ["Concursuri", "Quizzes"],
  footAssistants: ["ChatGPT și Claude", "ChatGPT and Claude"],
  footInstall: ["Instalează", "Install"],
  footPrivacy: ["Confidențialitate", "Privacy"],
  footTerms: ["Termeni", "Terms"],
  badSignIn: ["Adresa de email sau parola este greșită.", "The email or the password is wrong."],
  forgot: ["Ai uitat parola?", "Forgot your password?"],
  forgotTitle: ["Alege o parolă nouă", "Choose a new password"],
  forgotWhy: ["Scrie adresa de email a contului. Îți trimitem un link ca să alegi o parolă nouă.", "Type your account's email. We'll send you a link to choose another password."],
  forgotSend: ["Trimite linkul", "Send the link"],
  forgotSent: ["Verifică emailul", "Check your email"],
  forgotSentTo: ["Dacă ai cont la această adresă, vei primi linkul în câteva minute:", "If there is an account with this address, the link gets there in a few minutes:"],
  forgotSentHint: ["Linkul e valabil o oră și îl poți folosi o singură dată. Verifică și în Spam.", "It works once, for one hour. Can't find it? Look in Spam too."],
  forgotThenBack: ["După ce schimbi parola, întoarce-te aici și intră în cont, ca să termini conectarea asistentului.", "Once you have changed the password, come back here and sign in, to finish connecting your assistant."],
  forgotOther: ["Reîncearcă sau schimbă adresa", "Try again or change address"],
  badEmail: ["Adresa de email nu pare corectă.", "This email address doesn't look right."],
  mailOften: ["Ai cerut prea multe linkuri azi. Verifică emailurile primite, inclusiv în Spam, sau încearcă mâine.", "You have asked too many times today. Look for the emails you got, in Spam too, or try again tomorrow."],
  mailFull: ["Astăzi nu mai putem trimite emailuri. Încearcă din nou mâine.", "We can't send any more emails today. Try again tomorrow."],
  newPassword: ["Parola nouă", "New password"],
  newPasswordWhy: ["După ce o schimbi, ieși din cont pe toate dispozitivele. Asistenții conectați, ca ChatGPT, trebuie conectați din nou.", "Once you change it, you are signed out on every device. Connected assistants, such as ChatGPT, must be connected again."],
  newPasswordSave: ["Schimbă parola", "Change my password"],
  newPasswordDone: ["Ai schimbat parola", "Your password is changed"],
  newPasswordNow: ["Intră cu noua parolă.", "Now sign in with it."],
  linkOver: ["Linkul nu mai merge", "This link no longer works"],
  linkOverWhy: ["A fost folosit deja, a trecut o oră sau parola s-a schimbat între timp. Cere altul.", "It was used already, an hour has passed, or the password was changed since. Ask for another one."],
  inviteOverWhy: ["Ai deja acces? Intră în cont. Altfel, cere-i celui care te-a adăugat să îți trimită emailul din nou.", "Do you have access already? Sign in. If not, ask whoever added you to send you the email again."],
  linkAgain: ["Cere alt link", "Ask for another link"],
  emailTaken: ["Există deja un cont cu acest email.", "There is already an account with this email."],
  install: ["Instalează aplicația", "Install the app"],
  installTitle: ["Ia jocul cu tine", "Take the game with you"],
  installWhy: [`Pune ${NAME} printre aplicațiile tale. Data viitoare îl deschizi dintr-o atingere, pe tot ecranul.`, "Put Bible Quiz among your apps. Next time it opens with one tap, on the whole screen."],
  installShare: ["Atinge „Partajați”. Dacă nu vezi butonul, deschide întâi meniul paginii, de lângă adresă.", "Tap “Share”. If you don't see its icon, first open the page menu, next to the address."],
  installAdd: ["Alege „Adăugați la ecranul principal”.", "Choose “Add to Home Screen”."],
  installDone: ["Atinge „Adăugați”. Gata!", "Tap “Add”. That's it!"],
  notNow: ["Nu acum", "Not now"],
  continueWith: ["Continuă cu {way}", "Continue with {way}"],
  orEmail: ["sau cu email", "or with email"],
  wayTaken: ["Ai deja un cont cu această adresă. Intră cu parola lui.", "You already have an account with this email. Sign in with its password."],
  wayJoins: ["Ai deja un cont cu această adresă. Intră acum cu parola, apoi vei putea folosi și {way}.", "You already have an account with this email. Sign in with its password now, and next time {way} works too."],
  wayStuck: ["Nu știi parola sau nu ai făcut tu contul? Scrie-ne la", "Don't know the password, or didn't make that account? Write to us at"],
  wayFailed: ["Nu am reușit cu {way}. Încearcă din nou sau folosește emailul.", "It didn't work with {way}. Try again, or use your email."],
  consentTitle: ["Permiți accesul?", "Allow access?"],
  consentBody: ["vrea să-ți vadă concursurile de pe acest site, să le schimbe, să le șteargă și să facă altele noi.", "wants to see, change and delete your quizzes on this site, and to make new ones."],
  consentGoes: ["Apoi vei ajunge la:", "Your answer takes you to:"],
  consentCare: ["Dă-i acces doar dacă tu ai cerut conectarea.", "Allow it only if you started this connection yourself."],
  allow: ["Permit", "Allow"],
  deny: ["Nu permit", "Don't allow"],

  // Panel
  newQuiz: ["Creează un nou concurs", "Create a new quiz"],
  import: ["Importă", "Import"],
  importFirst: ["Ai deja întrebările într-un fișier?", "Already have your questions in a file?"],
  importTitle: ["Importă un concurs", "Import a quiz"],
  importReplaces: ["Fișierul va înlocui tot ce este acum în acest concurs.", "The file will replace everything now in this quiz."],
  replace: ["Înlocuiește", "Replace"],
  download: ["Descarcă", "Download"],
  downloadTitle: ["Descarcă concursul", "Download the quiz"],
  downloadHint: ["Poți modifica orice fișier de aici și îl poți importa din nou.", "Any of these files can be changed and imported back."],
  fileKind: ["Tipul fișierului", "Kind of file"],
  aboutXlsx: ["Câte o întrebare sau un text pe fiecare rând. Merge în Excel, Google Sheets și LibreOffice.", "One question or text slide on each row. Works in Excel, Google Sheets and LibreOffice."],
  aboutCsv: ["Același tabel, într-un fișier simplu. Îl citește orice program de tabele.", "The same table, in a plain file. Any spreadsheet program reads it."],
  aboutJson: ["Pentru cine lucrează cu JSON: un fișier text cu toate setările.", "For those who work with JSON: a text file with every setting."],
  sample: ["Descarcă un exemplu", "Download a sample"],
  sampleFile: ["exemplu-concurs", "sample-quiz"],
  columns: ["Ce scrii în fiecare coloană", "What goes in each column"],
  chooseFile: ["Alege fișierul", "Choose the file"],
  orDrop: ["sau trage-l aici", "or drop it here"],
  dropNow: ["Dă-i drumul aici", "Let it go here"],
  reading: ["Se citește fișierul…", "Reading the file…"],
  oneFile: ["Alege un singur fișier.", "One file at a time, please."],
  otherFile: ["Alt fișier", "Another file"],
  foundIt: ["Am găsit", "We found"],
  staysOut: ["Nu se importă", "Won't be imported"],
  toLookAt: ["Se importă, dar verifică", "Will be imported, but check"],
  lettersLost: ["Unele litere, ca ș și ț, s-au pierdut când a fost salvat fișierul și apar ca „?”. În Excel, salvează-l ca „CSV UTF-8” sau ca .xlsx.", "Some letters, such as ș and ț, were lost when the file was saved and show as “?”. In Excel, save it as “CSV UTF-8” or as .xlsx."],
  edit: ["Modifică", "Edit"],
  copy: ["Fă o copie", "Make a copy"],
  remove2: ["Șterge", "Delete"],
  forYou: ["Te așteaptă", "Waiting for you"],
  reports: ["Întrebări raportate", "Reported questions"],
  reportsHint: ["Jucătorii cred că răspunsul e altul. Verifică, apoi corectează întrebarea sau respinge raportul.", "Players think the answer is another one. Check, then correct the question or dismiss the report."],
  inQuizzes: ["În:", "In:"],
  answerNow: ["Răspunsul de acum", "The answer now"],
  playersWrote: ["Jucătorii au scris", "Players wrote"],
  dismiss: ["Respinge", "Dismiss"],
  dismissed: ["Raportul a fost respins. Întrebarea rămâne cum era.", "The report is dismissed. The question stays as it was."],
  correct: ["Corectează", "Correct it"],
  correctTitle: ["Corectează întrebarea", "Correct the question"],
  correctHint: ["Corectura se aplică oriunde apare întrebarea în concursurile tale. Punctele rămân.", "It changes in all your quizzes that have it. Points already given stay."],
  correctHintOwner: ["Corectura se aplică în toate concursurile tale și în copiile în care întrebarea a rămas neschimbată. Punctele acordate rămân.", "It changes in all your quizzes, and in other people's copies where they left the question as it was. Points already given stay."],
  correctSave: ["Salvează corectura", "Save the correction"],
  bothRight: ["Ambele sunt corecte", "Both are right"],
  staleReport: ["Întrebarea s-a schimbat. Închide fereastra și verifică din nou.", "The question has changed meanwhile. Close this and look again."],
  removeAsk: ["Ștergi definitiv concursul", "Permanently delete"],
  noQuizzes: ["Aici vor apărea concursurile create de tine", "The quizzes you create will appear here"],
  untitled: ["Concurs fără titlu", "Untitled quiz"],
  public: ["Public", "Public"],
  private: ["Doar al meu", "Only mine"],
  withAssistant: ["Creează un concurs folosind ChatGPT sau Claude", "Create a quiz with ChatGPT or Claude"],
  assistantBody: ["Îi spui tema, iar concursul apare aici.", "Say the theme, and the quiz appears here."],
  assistantHow: ["Vezi cum îl conectezi", "See how to connect it"],
  mcpAddress: ["Adresa pentru conectare", "The address to connect to"],
  copied: ["Link copiat", "Link copied"],
  copyText: ["Copiază", "Copy"],

  // Editor
  about: ["Despre concurs", "About the quiz"],
  title: ["Titlu", "Title"],
  description: ["Descriere", "Description"],
  descriptionHint: ["O propoziție, pentru lista de concursuri", "One sentence, for the list of quizzes"],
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
  leaderboard: ["Arată clasamentul", "Show the leaderboard"],
  leaderboardUsual: ["Automat: după 1, 2, 3, 6, 9…", "Automatic: after 1, 2, 3, 6, 9…"],
  leaderboardEach: ["După fiecare întrebare", "After every question"],
  leaderboardEnd: ["Doar la sfârșit", "Only at the end"],
  icons: ["Iconițe pe variantele de răspuns", "Icons on the answer options"],
  iconsHint: ["O flacără, un pește, o stea și o frunză, pentru cine nu deosebește bine culorile.", "A flame, a fish, a star and a leaf, for anyone who can't tell the colours apart."],
  showText: ["Arată întrebarea pe ecran", "Show the question on the screen"],
  showTextOn: ["Toți văd întrebarea pe ecran și pe telefon.", "Everyone sees the question on the screen and on their phone."],
  showTextOff: ["Apar doar variantele. Tu, ca gazdă, citești întrebarea cu voce tare.", "Only the options appear. As host, you read the question aloud."],
  seconds: ["Timp de răspuns", "Time to answer"],
  byWords: ["Automat", "Automatic"],
  pointsFor: ["Puncte", "Points"],
  pointsUsual: ["standard", "usual"],
  pointsOwn: ["Alt număr…", "Another number…"],
  pointsOwnHint: ["Un număr întreg, de la 0 la 5.000", "A whole number from 0 to 5,000"],
  reference: ["Verset", "Bible verse"],
  referenceHint: ["ex. Geneza 6:14", "e.g. Genesis 6:14"],
  explanation: ["Explicație", "Explanation"],
  readBible: ["Citește în Biblie", "Read in the Bible"],
  showContext: ["Arată contextul", "Show the context"],
  onlyVerse: ["Arată doar versetul", "Show only the verse"],
  onlyVerses: ["Arată doar versetele", "Show only the verses"],
  leftOut: ["Traducerea aceasta nu are versetul.", "This translation leaves this verse out."],
  bible: ["Biblia", "The Bible"],
  chapter: ["Capitolul", "Chapter"],
  allRead: ["Toți îl văd. Jocul așteaptă.", "All see it. The game waits."],
  goesOnIn: ["Jocul continuă în {n} s", "The game goes on in {n} s"],
  explanationHint: ["De ce este corect acest răspuns (opțional)", "Why this answer is right (optional)"],
  roomFull: ["Limita e de {max} de caractere. Ce depășește limita nu se salvează. Verifică finalul textului.", "This holds {max} characters at most. Anything past that isn't kept, so check how it ends."],
  explanationWhen: ["Apare după răspuns și rămâne pe ecran cât să o poți citi.", "Shown after the answer, and the game waits long enough to read it."],
  up: ["Mută mai sus", "Move up"],
  down: ["Mută mai jos", "Move down"],
  grip: ["Mută: trage sau apasă săgețile sus și jos", "Move: drag, or press the up and down arrows"],
  allSlides: ["Toate slide-urile", "All slides"],
  slideBefore: ["Slide-ul dinainte", "The slide before"],
  slideAfter: ["Slide-ul următor", "The next slide"],
  double2: ["Dublează", "Duplicate"],
  removeSlide: ["Șterge slide-ul", "Delete the slide"],
  undo: ["Anulează", "Undo"],
  slideRemoved: ["Slide șters", "Slide deleted"],
  saving: ["Se salvează…", "Saving…"],
  saved: ["Salvat", "Saved"],
  notSaved: ["Nesalvat", "Not saved"],
  readOnlyTitle: ["Acest concurs nu e al tău", "This quiz isn't yours"],
  slides: ["Slide-uri", "Slides"],
  otherLanguage: ["Lipsește traducerea", "No translation yet"],
  fixFirst: ["Mai e puțin de completat:", "A little left to fill in:"],
  problemTitle: ["Concursul are nevoie de un titlu.", "The quiz needs a title."],
  problemEmpty: ["Adaugă cel puțin o întrebare.", "Add at least one question."],
  problemText: ["Lipsește textul.", "The text is missing."],
  problemOptions: ["Scrie cel puțin două variante.", "Write at least two options."],
  problemCorrect: ["Marchează răspunsul corect.", "Mark the right answer."],
  changedTitle: ["Concursul a fost schimbat în altă parte", "The quiz was changed elsewhere"],
  changedBody: ["Încarcă varianta nouă și refă ultima modificare.", "Load the new version, then make your last change again."],
  load: ["Încarcă", "Load it"],

  // What went wrong
  errSignin: ["Intră în cont ca să continui.", "Sign in to go on."],
  errOwner: ["Doar proprietarul site-ului poate face asta.", "Only the site's owner can do this."],
  errPlaying: ["Jocul este în desfășurare. Încheie-l mai întâi.", "A game is being played. End it first."],
  errMissing: ["Nu am găsit pagina sau concursul.", "This page or quiz was not found."],
  errInvalid: ["Fișierul nu poate fi folosit.", "This file can't be used."],
  errProblems: ["Concursul are slide-uri neterminate.", "The quiz has unfinished slides."],
  errFull: ["Ai ajuns la numărul maxim de concursuri.", "You have reached the most quizzes that one account can have."],
  errSlow: ["Prea multe încercări. Așteaptă un minut.", "Too many tries. Wait a minute."],
  errServer: ["Ceva nu a mers. Încearcă din nou.", "Something went wrong. Try again."],
  errOffline: ["Nu există conexiune la internet.", "There is no internet connection."],
} as const satisfies Record<string, readonly [string, string]>;

type Word = keyof typeof WORDS;

const known = (what?: string | null) => (what === "ro" || what === "en" ? what : null);
/** The installed app opens at "?app=en": the language it was installed in. That is a choice too, kept until another is made. */
const installed = known(/^\?app=(\w+)$/.exec(location.search)?.[1]);
if (installed && !known(localStorage.getItem("bq:lang"))) localStorage.setItem("bq:lang", installed);
/** The page's language, which its address says too: route.ts. Who came by an address without one gets their own. */
export const lang = store<Lang>(isEnglish(location.pathname) && !installed ? "en" : (known(localStorage.getItem("bq:lang")) ?? languageOf(navigator.languages, navigator.userAgent)));
/** What somebody chose is theirs from then on. A link in another language changes nothing about that. */
export const chooseLang = (to: Lang) => {
  if (!onWall()) localStorage.setItem("bq:lang", to); // a projector is nobody's own, and often in the host's browser: a choice there is for that screen, until the host makes another
  lang.set(to);
};
const onWall = () => pageOf(location.pathname).startsWith("/screen/");

/** What the page spoke before it was in somebody's game. */
let own: Lang | null = null;
/** A game is in its host's language, on the big screen and for each player who has chosen none: what they chose, before or in the game, stays theirs, also where the link says another. */
export function speakAs(host: Lang) {
  const chosen = onWall() ? null : known(localStorage.getItem("bq:lang"));
  own ??= languageOf(navigator.languages, navigator.userAgent);
  lang.set(chosen ?? host);
}
/** Out of that game, the rest of the site is in the person's own language again. */
export function speakOwn() {
  if (own) lang.set(known(localStorage.getItem("bq:lang")) ?? own);
  own = null;
}

export const t = new Proxy({} as Record<Word, string>, { get: (_, word: Word) => WORDS[word][lang.value === "ro" ? 0 : 1] });

/** What the open page calls itself in the browser, if it has more to say than the site's name: useTitle() in ui.tsx. */
export const pageTitle = store<string | null>(null);
/** The page itself speaks the language too: its title, and the name that the app is installed with. */
const dress = () => {
  document.documentElement.lang = lang.value;
  document.title = pageTitle.value ?? t.appName;
  const named = document.querySelector<HTMLMetaElement>("meta[name=apple-mobile-web-app-title]"), installs = document.querySelector<HTMLLinkElement>("link[rel=manifest]");
  if (!named || !installs) return; // the app from a store has neither
  named.content = t.appName;
  installs.href = lang.value === "ro" ? "/site.webmanifest" : "/site.en.webmanifest";
};
lang.watch(dress);
pageTitle.watch(dress);
dress();

/** One, a few, and from twenty on with "de" in Romanian; one and more in English. */
const COUNTED = {
  account: [["cont", "conturi"], ["account", "accounts"]],
  quiz: [["concurs", "concursuri"], ["quiz", "quizzes"]],
  player: [["jucător", "jucători"], ["player", "players"]],
  person: [["persoană", "persoane"], ["person", "people"]],
  device: [["dispozitiv", "dispozitive"], ["device", "devices"]],
  answer: [["răspuns", "răspunsuri"], ["answer", "answers"]],
  question: [["întrebare", "întrebări"], ["question", "questions"]],
  second: [["secundă", "secunde"], ["second", "seconds"]],
  point: [["punct", "puncte"], ["point", "points"]],
  waiting: [["persoană așteaptă", "persoane așteaptă"], ["person waiting", "people waiting"]],
  here: [["persoană aici", "persoane aici"], ["person here", "people here"]],
  team: [["echipă", "echipe"], ["team", "teams"]],
  chose: [["jucător a ales asta", "jucători au ales asta"], ["player chose this", "players chose this"]],
  unnamed: [["fără nume", "fără nume"], ["without a name", "without a name"]],
  game: [["joc", "jocuri"], ["game", "games"]],
  region: [["regiune", "regiuni"], ["region", "regions"]],
  textSlide: [["slide cu text", "slide-uri cu text"], ["text slide", "text slides"]],
  rightAnswer: [["răspuns corect", "răspunsuri corecte"], ["right answer", "right answers"]],
  emptyRow: [["rând gol sărit", "rânduri goale sărite"], ["empty row skipped", "empty rows skipped"]],
} as const;
export function unit(n: number, what: keyof typeof COUNTED): string {
  const [one, many] = COUNTED[what][lang.value === "ro" ? 0 : 1];
  if (n === 1) return one;
  return lang.value === "ro" && n >= 20 && (n % 100 === 0 || n % 100 >= 20) ? `de ${many}` : many;
}
export const counted = (n: number, what: keyof typeof COUNTED) => `${num(n)} ${unit(n, what)}`;
export const day = (at: number) => new Date(at).toLocaleDateString(lang.value === "ro" ? "ro-RO" : "en-GB", { day: "numeric", month: "long" });
export const num = (n: number) => n.toLocaleString(lang.value === "ro" ? "ro-RO" : "en-GB");
export const place = (n: number) => (lang.value === "ro" ? `Locul ${n}` : `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10 < 4 ? n % 10 : 0]} place`);
export const behind = (name: string, gap: number) => (lang.value === "ro" ? `La ${counted(gap, "point")} de ${name}` : `${counted(gap, "point")} behind ${name}`);
export const rightOf = (percent: number) => (lang.value === "ro" ? `${percent}% răspunsuri corecte` : `${percent}% right answers`);
export const tooEarlyHint = (n: number) => (lang.value === "ro" ? `Un concurs apare aici după ce a fost jucat până la capăt de ${n} ori.` : `A quiz shows up here once it has been played to the end ${n} times.`);
export const timesWritten = (n: number) => (lang.value === "ro" ? `scris de ${n} ori` : `written ${n} times`);
export const corrected = (n: number) => (lang.value === "ro" ? `Întrebarea este corectată ${n === 1 ? "într-un concurs" : `în ${counted(n, "quiz")}`}.` : `The question is corrected in ${counted(n, "quiz")}.`);
/** Beyond what is kept for a question: src/worker/reports.ts. */
export const andMore = (n: number) => (lang.value === "ro" ? `și încă ${num(n)}, prea multe ca să fie păstrate` : `and ${num(n)} more, too many to keep`);
const LANGUAGES = { ro: ["română", "Romanian"], en: ["engleză", "English"] } as const;
export const languageName = (of: Lang) => LANGUAGES[of][lang.value === "ro" ? 0 : 1];
export const stillThere = (of: Lang, right: string) => (lang.value === "ro" ? `În ${languageName(of)} nu ai schimbat nimic: răspunsul corect este tot „${right}”.` : `You changed nothing in ${languageName(of)}: the right answer there is still “${right}”.`);
export const noLonger = (answer: string) => (lang.value === "ro" ? `„${answer}” nu mai este răspuns corect.` : `“${answer}” is no longer a right answer.`);
export const correctToo = (of: Lang) => (lang.value === "ro" ? `Corectează și în ${languageName(of)}` : `Correct the ${languageName(of)} too`);
export const saveOnly = (of: Lang) => (lang.value === "ro" ? `Salvează doar în ${languageName(of)}` : `Save in ${languageName(of)} only`);
export const worth = (points: number) => (points ? `${lang.value === "ro" ? "Valorează" : "Worth"} ${counted(points, "point")}` : t.noPoints);
export const pointsStay = (n: number) => (lang.value === "ro" ? `Rămâne cum era: ${n ? num(n) : t.noPoints.toLowerCase()}.` : `It stays as it was: ${n ? num(n) : t.noPoints.toLowerCase()}.`);
export const everyFew = (n: number) => `${lang.value === "ro" ? "La fiecare" : "Every"} ${counted(n, "question")}`;
/** After which questions of this quiz the leaderboard comes, said so that a choice shows at once what it does. */
export const leaderboardIn = (after: number[]) => {
  const ro = lang.value === "ro", last = after.at(-1);
  if (!last) return ro ? "În acest concurs: doar la sfârșit, cu podiumul." : "In this quiz: only at the end, with the podium.";
  if (after.length === 1) return ro ? `În acest concurs: după întrebarea ${last}, apoi la sfârșit.` : `In this quiz: after question ${last}, then at the end.`;
  const list = after.length > 5 ? `${after.slice(0, 4).join(", ")} … ${last}` : `${after.slice(0, -1).join(", ")} ${ro ? "și" : "and"} ${last}`;
  return ro ? `În acest concurs: după întrebările ${list}, apoi la sfârșit.` : `In this quiz: after questions ${list}, then at the end.`;
};
export const streak = (n: number) => (lang.value === "ro" ? `${counted(n, "rightAnswer")} la rând` : `${n} right in a row`);

/** What an imported file has wrong, and where: `at` is the place and the kind of the first mistake the server found. */
const MISTAKES: Record<string, readonly [string, string]> = {
  json: ["Fișierul JSON e incomplet sau conține o greșeală de scriere.", "The JSON file isn't whole, or has a writing mistake."],
  large: ["Este prea mare.", "It is too large."],
  options: ["trebuie să aibă 2, 3 sau 4 variante de răspuns.", "it needs 2, 3 or 4 answer options."],
  seconds: ["timpul (seconds) trebuie să fie un număr întreg, de la 5 la 240.", "its time (seconds) must be a whole number from 5 to 240."],
  points: ["punctele (points) trebuie să fie un număr întreg, de la 0 la 5.000.", "its points must be a whole number from 0 to 5,000."],
  type: ["tipul slide-ului (type) poate fi doar question, info sau video.", "its type can only be question, info or video."],
  slides: ["Lista de slide-uri (slides) lipsește sau are peste 100 de slide-uri.", "The list of slides is missing, or has over 100 slides."],
  title: ["Lipsește titlul (title).", "The title is missing."],
  url: ["Adresa sursei (source, url) trebuie să înceapă cu https:// sau http://", "The source's address (source, url) must start with https:// or http://"],
  format: ["Nu este un concurs făcut aici (format).", "It isn't a quiz made here (format)."],
  long: ["un text este prea lung", "a text is too long"],
  extra: ["conține un câmp necunoscut", "it has a field we don't know"],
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
  if (code === "unrecognized_keys" || (code === "too_big" && field !== "options" && field !== "seconds" && field !== "points" && field !== "slides") || !known) {
    const what = said(code === "unrecognized_keys" ? "extra" : code === "too_big" ? "long" : "other");
    const words = field === undefined ? what : `${what} (${field})`;
    return `${place || words[0]!.toUpperCase()}${place ? words : words.slice(1)}.`;
  }
  return place + said(String(field));
}
