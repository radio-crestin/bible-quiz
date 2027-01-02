import { addressIn } from "./address";
import { RESURSE_CRESTINE, isEbibliaSite } from "./limits";
import { safe } from "./listed";
import type { Lang } from "./text";

/**
 * The pages that are only text. The browser draws them, and the server puts the same text in the page it sends:
 * whoever checks the site for a directory of assistants reads them without running any script.
 * The words may hold HTML; {name}, {site}, {mail} and {controller} are filled in.
 */
type Pair = [ro: string, en: string];
interface Card { /** Its address in the page: /privacy#ip. */ id?: string; title: Pair; text?: Pair[]; steps?: Pair[]; list?: Pair[]; soft?: Pair }
interface Part { title: Pair; cards: Card[] }
/** A long one is in parts, with a list of them first. */
export type Paper = { title: Pair; lead: Pair } & ({ cards: Card[] } | { parts: Part[] });
export interface Facts { /** In Romanian: only those words say {name}. */ name: string; site: string; controller: string; contact: string }

const long = (ro: string, en: string): Pair => [`<b>Cât timp:</b> ${ro}`, `<b>How long:</b> ${en}`];

/** What is kept, why, and for how long. It must stay true: src/worker (people.ts, room.ts, results.ts, auth.ts, posthog.ts) does what is written here. */
const privacy: Paper = {
  title: ["Politica de confidențialitate", "Privacy policy"],
  lead: ["Păstrăm cât mai puține date. Iată care sunt.", "We keep as little data as possible. Here's what we keep."],
  parts: [
    {
      title: ["Jocul", "The game"],
      cards: [
        {
          id: "play", title: ["Când joci", "When you play"],
          list: [
            ["Numele cu care joci, răspunsurile, cât de repede ai răspuns și punctele tale, pentru clasament.", "The name you play with, your answers, how fast you gave them and your points, for the scores."],
            ["Numele și punctele le văd ceilalți jucători și oricine deschide ecranul mare cu codul jocului. Când joci online, îți poți ascunde numele.", "The other players see the name and the points, and so does anyone who opens the big screen with the game's code. Online you can hide your name."],
            ["Când joci doar tu, nu îți cerem un nume și nimeni altcineva nu vede nimic, decât rezultatul din clasament, dacă ai cont.", "When you play alone, we ask for no name and nobody else sees anything but your result on the leaderboard, if you have an account."],
            ["Numele îl alegi tu și nu trebuie să fie cel real. Un buton îți dă și unul amuzant. Nu ai nevoie de cont.", "You choose the name, and it doesn't have to be your real one: a button gives you a funny one, too. You don't need an account."],
            ["Pentru fiecare joc scriem când a fost, la ce concurs, câți au jucat, până unde s-a ajuns și câte răspunsuri au fost corecte, toate la un loc. Acolo nu scriem cine a jucat.", "For each game we write when it was, on which quiz, how many played, how far it went and how many answers were right, all together. There we don't write who played."],
            ["În aplicație, dacă ceri să te anunțăm când începe jocul, păstrăm adresa prin care telefonul tău primește notificarea. O trimitem prin Apple sau Google, apoi ștergem adresa.", "In the app, if you ask us to tell you when the game starts, we keep the address by which your phone gets the notification. We send it through Apple or Google, and then delete the address."],
          ],
          soft: long("Datele se șterg când gazda închide jocul sau automat, la cel mult o oră după afișarea podiumului. Un joc ține cel mult o oră. Încă o săptămână știm doar că la adresa lui a fost un joc. Ce scriem despre fiecare joc, fără nume, păstrăm un an. Păstrăm numărul de jocuri ale unui concurs cât timp există concursul.", "Deleted when the host closes the game, or by themselves: at most one hour after the podium. A game lasts one hour at most. For a week more we only know that there was a game at its address. What we write about each game, without names: a year. How many games a quiz had: for as long as the quiz exists."),
        },
        {
          id: "leaderboard", title: ["Clasamentul online", "The online leaderboard"],
          list: [
            ["Dacă ai cont, apari în clasament cu jocurile online și cu cele individuale. Lângă nume scrie că va apărea acolo.", "With an account, you are on the leaderboard with your online games and those you play alone. A line beside the name says it will be displayed there."],
            ["Oricine vede numele, punctajul, câte răspunsuri corecte ai dat și dacă a fost un joc individual. Păstrăm și data jocului.", "Anyone can see the name, the score, how many answers were right and whether it was a game played alone. We also keep the game date."],
            ["Rezultatul este legat de contul tău, ca să îl poți vedea și șterge. Nimeni altcineva nu află al cui cont este.", "The result belongs to your account, so that you can see and delete it. Nobody else learns whose account it is."],
            ["Fără cont, ceilalți nu te văd în clasament. Doar tu îți vezi locul: păstrăm punctele din jocurile online 30 de zile de la ultimul joc, fără nume, legate de un cod întâmplător din browserul tău. Dacă îți faci cont, trec în el.", "Without an account, the others don't see you on the leaderboard. Only you see your place: we keep the points of your online games for 30 days after the last one, without a name, tied to a random code in your browser. If you make an account, they move into it."],
          ],
          soft: long("Cel mult 30 de zile. Te poți scoate oricând din clasament la <a href=\"/account\">Cont</a>, iar rezultatele le vezi și le ștergi la <a href=\"/results\">Rezultatele mele</a>.", "30 days at most. Take yourself off the leaderboard anytime under <a href=\"/account\">Account</a>, and see your results and delete them under <a href=\"/results\">My results</a>."),
        },
        {
          id: "opinion", title: ["Când ne spui cum ți s-a părut jocul", "When you tell us how you liked the game"],
          list: [
            ["Ce ai scris, la ce concurs, cum ai jucat și când, ca să facem jocul mai bun. Le citește doar cine se ocupă de site.", "What you wrote, on which quiz, how you played and when, to make the game better. Only whoever looks after the site reads it."],
            ["Nu păstrăm cine a scris. Nu scrie acolo date personale.", "We don't keep who wrote it. Don't write personal details there."],
          ],
          soft: long("Un an.", "A year."),
        },
        {
          id: "mistakes", title: ["Când raportezi o greșeală", "When you report a mistake"],
          list: [
            ["Răspunsul scris de tine, ca să-l vadă cine se ocupă de întrebare.", "The answer you wrote, for whoever looks after the question to see."],
            ["Nu înregistrăm cine l-a scris, în ce joc sau când.", "We don't keep who wrote it, in which game or when."],
          ],
          soft: long("Până când întrebarea este corectată, raportul este respins sau concursul este șters.", "Until the question is corrected, the report is dismissed or the quiz is deleted."),
        },
      ],
    },
    {
      title: ["Contul tău", "Your account"],
      cards: [
        {
          id: "account", title: ["Dacă îți faci cont", "If you make an account"],
          list: [
            ["Emailul și parola, ca să intri în cont, și data creării contului. Cât ești conectat, păstrăm și când ai intrat.", "Your email and password, so that you can sign in, and when you made the account. While you are signed in, also when you did so."],
            ["Contul este doar al domeniului pe care l-ai făcut: pe alt domeniu al site-ului îți faci altul.", "The account belongs only to the domain where you made it: on another domain of the site you make another one."],
            ["Parola o păstrăm doar într-o formă protejată, niciodată așa cum o scrii.", "We keep the password only in a protected form, never as you type it."],
            ["Dacă intri cu Google sau cu Apple, păstrăm doar emailul și numărul contului de acolo, fără nume sau poză. De la Apple păstrăm criptată și o cheie: cu ea le spunem că ți-ai șters contul de aici.", "With Google or Apple we keep only the email and your account's number there, not your name or picture. From Apple we also keep a key, encrypted: with it we tell them that you have deleted your account here."],
            ["Porecla o alegi tu și nu trebuie să fie numele tău adevărat. Ținem minte și punctele tale din clasamentul online, numele cu care apari acolo și dacă te-ai scos din el.", "You choose the nickname, and it doesn't have to be your real name. We also keep your points on the online leaderboard, the name you have there, and whether you took yourself off it."],
          ],
          soft: long("Până îți ștergi contul.", "Until you delete your account."),
        },
        {
          id: "alone", title: ["Jocurile individuale", "The games you play alone"],
          list: [
            ["Dacă intri în cont, păstrăm fiecare joc terminat pe care l-ai jucat doar tu: concursul, punctele, câte răspunsuri au fost corecte și data.", "If you are signed in, we keep each finished game you played alone: the quiz, your points, how many answers were right and the date."],
            ["Le vezi doar tu, la <a href=\"/results\">Rezultatele mele</a>.", "Only you see them, under <a href=\"/results\">My results</a>."],
          ],
          soft: long("Ultimele 200, până le ștergi sau îți ștergi contul.", "The last 200, until you delete them, or your account."),
        },
        {
          id: "quizzes", title: ["Concursurile pe care le faci", "The quizzes you make"],
          list: [
            ["Le păstrăm ca să le poți juca și modifica.", "So that you can play and change them."],
            ["Pe cele din lista publică le vede oricine. Le pot găsi și motoarele de căutare, și asistenții AI.", "Anyone sees those in the public list. Search engines and AI assistants can find them too."],
            ["Dacă distribui linkul unui concurs, cine are linkul îi vede numele și descrierea și îl poate juca, fără să aibă cont. Nu vede cine l-a făcut.", "If you share the link of a quiz, whoever has the link sees its name and description and can play it, with no account. They don't see who made it."],
            ["Pe celelalte le vezi doar tu, cei cu care joci, în timpul jocului, și cine <a href=\"#owner\">se ocupă de site</a>.", "The others are seen only by you, by the people you play with, during a game, and by whoever <a href=\"#owner\">looks after the site</a>."],
            ["Dacă vrei ca un concurs să fie public, îl citim înainte. Păstrăm răspunsul tău, de când așteaptă și, dacă nu îl aprobăm, motivul. În lista publică nu apar numele și emailul tău.", "If you want a quiz to be public, we read it first. We keep your answer, since when it waits and, if we don't approve it, the reason. The public list doesn't show your name or email."],
            ["Pozele și videourile pe care le adaugi. Scoatem din ele ce scrie despre locul, data și autorul lor, iar fișierul trimis de tine îl ștergem după ce îl pregătim pentru joc. Le păstrăm la Hetzner, în Germania.", "The pictures and videos you add. We take out of them what is written about where, when and by whom they were made, and delete the file you sent once it is ready for the game. We keep them at Hetzner, in Germany."],
          ],
          soft: long("Până le ștergi sau îți ștergi contul; ce au copiat alții dintr-un concurs public rămâne al lor. Copia dintr-un joc pornit se șterge odată cu jocul. O poză sau un video pe care nu îl mai are niciun concurs se șterge după o zi, iar copia de siguranță după încă 7 zile.", "Until you delete them, or your account; what others have copied from a public quiz stays theirs. The copy in a running game is deleted with the game. A picture or video that no quiz has any more is deleted after a day, and its safety copy 7 days later."),
        },
        {
          id: "assistant", title: ["Conectarea cu ChatGPT, Claude sau alt asistent", "The connection to ChatGPT, Claude or another assistant"],
          list: [
            ["Doar cu acordul tău păstrăm numele asistentului, data de când are acces la concursurile tale și cheile de acces.", "Only if you allow it: the assistant's name, since when it may work on your quizzes, and the keys it comes in with."],
            ["Asistentul vede concursurile tale, dar nu și emailul, porecla sau parola.", "The assistant sees your quizzes, but not your email, nickname or password."],
          ],
          soft: long("Până îți ștergi contul. Dacă deconectezi contul din asistent, cheile de acces expiră automat în cel mult 30 de zile.", "Until you delete your account. If you disconnect it in the assistant, its keys run out by themselves within 30 days."),
        },
        {
          id: "wish", title: ["Când descrii concursul pe care îl vrei", "When you describe the quiz you want"],
          list: [
            ["Textul scris de tine ajunge la un AI, care alege întrebări potrivite dintre ale noastre și dă un nume concursului. Trece prin OpenRouter la modelul Claude Haiku al firmei Anthropic, amândouă din Statele Unite.", "The text you write goes to an AI, which chooses fitting questions from ours and names the quiz. It goes through OpenRouter to the Claude Haiku model of Anthropic, both in the United States."],
            ["Nu trimitem contul, emailul sau adresa ta. Nu scrie nici tu date personale în text.", "We don't send your account, email or address. Don't write personal details in the text yourself, either."],
            ["Le cerem să nu învețe din text. Anthropic îl șterge în cel mult 30 de zile, sau mai târziu dacă le încalcă regulile. Noi nu îl păstrăm.", "We ask them not to learn from the text. Anthropic deletes it within 30 days, or later if it breaks their rules. We don't keep it ourselves."],
            ["Până la sfârșitul zilei numărăm câte căutări s-au făcut din contul tău și de la adresa ta de internet, ca să ajungă pentru toți. Fără cont, le numărăm după un cookie din browser. Pe toate le păstrăm doar într-o formă protejată.", "Until the day ends we count the searches from your account and from your internet address, so that there are enough for everyone. Without an account we count them by a cookie in your browser. We keep all of these only in a protected form."],
            ["Dacă ne ceri mai multe căutări pe zi, păstrăm noua limită la contul tău.", "If you ask us for more searches a day, we keep the new limit with your account."],
          ],
          soft: long("Numărătoarea se șterge a doua zi. Concursul creat rămâne în contul tău până îl ștergi. Îl citim și, dacă îl aprobăm, intră în lista publică, fără numele tău. Îl poți păstra și doar pentru tine.", "The count is deleted the next day. The quiz you create stays in your account until you delete it. We read it and, once we approve it, it goes in the public list, without your name. You can also keep it only for yourself."),
        },
        {
          id: "password", title: ["Când îți uiți parola", "When you forget your password"],
          list: [
            ["Îți trimitem un email cu un link.", "We send you an email with a link."],
            ["Ca să evităm trimiterea prea multor emailuri, numărăm până la sfârșitul zilei cererile pentru acea adresă de email și pe cele de la acea adresă IP. Păstrăm ambele adrese doar într-o formă protejată.", "Until the day ends we count how many times one was asked for, for that email address and from that internet address, so that nobody can send too many. We keep both only in a protected form."],
          ],
          soft: long("Numărul de cereri se șterge a doua zi, iar linkul expiră după o oră.", "The count is deleted the next day, and the link stops working after an hour."),
        },
      ],
    },
    {
      title: ["Dispozitivul tău", "Your device"],
      cards: [
        {
          id: "ip", title: ["Adresa ta de internet (IP)", "Your internet address (IP)"],
          text: [["Ca să îi oprim pe cei care încearcă multe parole la rând, pornesc prea multe jocuri sau trimit prea multe rapoarte.", "To stop anyone who tries many passwords in a row, starts too many games or sends too many reports."]],
          soft: long("Cel mult două ore de la ultima încercare.", "Two hours at most from the last try."),
        },
        {
          id: "browser", title: ["În browserul tău", "In your browser"],
          list: [
            ["Limba, jocul în care ești jucător sau gazdă și dacă ți-am propus să instalezi aplicația.", "The language, the game you are in or running, and whether we offered you the app."],
            ["Numele cu care ai jucat ultima dată și dacă l-ai ascuns de ceilalți jucători.", "The name you last played with, and whether you hid it from the other players."],
            ["La care dintre întrebările noastre ai răspuns corect și la care ai greșit, ca să primești întrebări pe măsura ta. Nu vede nimeni altcineva. Dacă ai cont, le păstrăm și acolo, ca să le ai pe toate dispozitivele tale, până îți ștergi contul.", "Which of our questions you got right and which wrong, so that you get questions that fit you. Nobody else sees it. With an account we keep it there too, so that you have it on all your devices, until you delete the account."],
            ["Ce concursuri ai jucat, ca să-ți propunem altele: lista rămâne în browser.", "Which quizzes you have played, so that we can offer you others: that list never leaves the browser."],
            ["Setările de sunet și muzică pentru ecranul mare. Dacă ai adăugat o melodie a ta, ea și numele ei rămân în browser.", "The sound and the music chosen for the big screen, and if you added a song of your own, that song and its name: it never leaves the browser."],
            ["Concursul pe care îl faci din întrebările noastre și textul scris pentru el, până îl creezi sau închizi fila.", "The quiz you are making from our questions and the text you wrote for it, until you create it or close the tab."],
            ["Dacă ai cont, și un cookie care te ține conectat, iar dacă erai în clasamentul online înainte ca rezultatele să țină de cont, unul care arată că rezultatele sunt ale tale. Dacă descrii un concurs fără cont, un cookie numără căutările din ziua aceea.", "With an account, also a cookie that keeps you signed in and, if you were on the online leaderboard before results belonged to accounts, one that shows those are yours. If you describe a quiz without an account, a cookie counts that day's searches."],
            ["Niciun cookie nu te urmărește. De aceea nu te întrebăm despre cookie-uri.", "No cookie follows you around, which is why we don't ask about them."],
          ],
          soft: long("Cookie-ul contului: cel mult 7 zile de la ultima vizită. Cel al clasamentului: 31 de zile de la ultimul joc de atunci. Cel al căutărilor: o zi. Restul: până ștergi datele site-ului din browser. Melodia o poți scoate și din fereastra cu muzica.", "The account's cookie: 7 days at most from your last visit. The leaderboard's: 31 days from your last game before then. The one for searches: a day. The rest: until you clear the site's data in your browser. You can also remove the song in the music window."),
        },
        {
          id: "use", title: ["Cum este folosit site-ul", "How the site is used"],
          text: [["Ca să știm ce merge și ce nu, numărăm ce fel de pagini se deschid, când cineva deschide, face, salvează sau trimite un concurs și când intră într-un joc, îl începe și îl termină. Le numără pentru noi PostHog, pe servere din Germania.", "To know what works and what doesn't, we count which kinds of pages are opened, when somebody opens, makes, saves or shares a quiz, and when they join, start and finish a game. PostHog counts them for us, on servers in Germany."]],
          list: [
            ["PostHog primește pasul, ora, felul jocului (de exemplu, singur sau cu prietenii) și un număr la întâmplare, care leagă pașii unei vizite.", "PostHog gets the step, the time, the kind of game (alone or with friends, for example) and a random number that ties the steps of one visit together."],
            ["Numărul nu se scrie pe dispozitivul tău și dispare când închizi pagina. Data viitoare primești altul.", "The number is not written on your device, and is gone when you close the page. Next time you get another."],
            ["Nu trimitem numele, emailul, contul, adresa IP, codul jocului, ce concurs este sau ce scrii și ce răspunzi. Ecranul nu este înregistrat.", "We don't send your name, email, account, IP address, the game's code, which quiz it is, or what you type and answer. The screen is not recorded."],
            ["Nu vrei să fii numărat? Pornește în browser „Nu urmări” (Do Not Track) sau Global Privacy Control, iar noi ținem cont.", "Don't want to be counted? Turn on Do Not Track or Global Privacy Control in your browser, and we respect it."],
          ],
          soft: long("PostHog păstrează pașii cel mult 7 ani. Nu arată ale cui sunt.", "PostHog keeps the steps for 7 years at most. They don't show whose they are."),
        },
      ],
    },
    {
      title: ["Datele și drepturile tale", "Your data and your rights"],
      cards: [
        {
          id: "where", title: ["Unde ajung datele", "Where the data goes"],
          list: [
            ["Nu avem reclame și nu vindem date. Când alegi tu, ele ajung și la Google sau la Apple, dacă te conectezi prin ei, la asistentul căruia îi dai acces și, când descrii un concurs, la <a href=\"#wish\">AI-ul care alege întrebările</a>.", "There are no ads and we sell no data. When you choose so, it also goes to Google or Apple, if you sign in with them, to the assistant that you allow and, when you describe a quiz, to <a href=\"#wish\">the AI that chooses the questions</a>."],
            ["Pașii făcuți pe site, fără nimic despre cine ești, ajung la PostHog, care lucrează pentru noi: vezi <a href=\"#use\">Cum este folosit site-ul</a>.", "The steps taken on the site, with nothing about who you are, go to PostHog, who work for us: see <a href=\"#use\">How the site is used</a>."],
            ["Site-ul rulează pe serverele noastre.", "The site runs on our own servers."],
            ["Paginile și răspunsurile trec prin rețeaua Cloudflare, care lucrează pentru noi și ferește site-ul de atacuri. Contractul cu ei cuprinde regulile europene pentru datele care ies din Uniunea Europeană. Pe domeniul unui partener, ele trec prin contul Cloudflare al proprietarului acelui domeniu, iar Cloudflare lucrează acolo pentru el.", "Pages and answers pass through the network of Cloudflare, who work for us and shield the site from attacks. The contract with them holds the European rules for data that leaves the European Union. On a partner's domain they pass through the Cloudflare account of that domain's owner, and there Cloudflare work for that owner."],
            ["Păstrăm copiile de siguranță la Hetzner, în Germania. Se șterg automat în cel mult 40 de zile.", "The safety copies are kept at Hetzner, in Germany, and are deleted by themselves within 40 days."],
            ["Emailul cu linkul pentru o parolă nouă trece prin serviciul nostru de trimitere, care nu îi păstrează nicio copie. Îl livrează Telnyx, din Statele Unite, care lucrează pentru noi: primește adresa ta de email și textul mesajului. La fel trece și emailul prin care proprietarul site-ului află titlurile concursurilor care așteaptă aprobarea.", "The email with the link for a new password goes through our own sending service, which keeps no copy of it. It is delivered by Telnyx, in the United States, who work for us: they get your email address and the text of the message. The email that tells the site's owner the titles of the quizzes waiting for approval goes the same way."],
          ],
        },
        {
          id: "owner", title: ["Ce vede cine se ocupă de site", "What whoever looks after the site can see"],
          text: [["Au o pagină de administrare doar persoanele care se ocupă de acest domeniu și proprietarul site-ului, care se ocupă de toate domeniile lui. Pentru domeniul de care se ocupă, văd:", "Only the people who look after this domain have an admin page, and the site's owner, who looks after all of its domains. For the domain they look after, they see:"]],
          list: [
            ["conturile: emailul, porecla, când a fost făcut contul, dacă intri cu parolă, cu Google sau cu Apple, câte concursuri ai și dacă ești conectat acum, de când și pe câte dispozitive;", "the accounts: the email, the nickname, when the account was made, whether you sign in with a password, Google or Apple, how many quizzes you have, and whether you are signed in now, since when and on how many devices;"],
            ["toate concursurile, și pe cele care nu sunt publice, cu întrebările lor și cine le-a făcut. Le poate și corecta;", "all the quizzes, also those that are not public, with their questions and who made them. They can correct them too;"],
            ["câți joacă acum, la ce concursuri, și istoricul jocurilor, fără numele jucătorilor.", "how many are playing now, on which quizzes, and the history of the games, without the players' names."],
          ],
          soft: ["Nu văd nicio parolă, niciun cod de intrare în cont, codul niciunui joc și nici cine joacă. Folosesc ce văd doar ca să aibă grijă de site și să hotărască ce intră în lista publică. Păstrăm emailul fiecăreia cât timp se ocupă de domeniu.", "They see no password, no sign-in code, no game's code, and not who is playing. They use what they see only to look after the site and to decide what goes in the public list. We keep the email of each of them for as long as they look after the domain."],
        },
        {
          id: "why", title: ["De ce putem folosi datele", "Why we can use your data"],
          list: [
            ["Îți oferim contul și jocul la cererea ta, pe baza unui contract cu tine.", "We give you the account and the game because you ask for them, which counts as a contract with you."],
            ["Ce văd cei care se ocupă de site și istoricul jocurilor ne ajută să avem grijă de site și de lista publică, un interes legitim.", "What those who look after the site see, and the history of games, help us look after the site and the public list, a legitimate interest."],
            ["Adresa IP o folosim pentru siguranța site-ului, un interes legitim.", "We use the IP address for the site's safety, a legitimate interest."],
            ["Numărăm pașii de pe site ca să-l facem mai bun, tot un interes legitim.", "We count the steps on the site to make it better, also a legitimate interest."],
            ["Îți poți face cont de la 16 ani. Poți juca la orice vârstă.", "You must be at least 16 to make an account; to play, age doesn't matter."],
          ],
        },
        {
          id: "rights", title: ["Drepturile tale", "Your rights"],
          list: [
            ["Îți poți vedea, descărca și șterge singur datele, din <a href=\"/account\">Contul meu</a>.", "You can see, download and delete your data yourself, in <a href=\"/account\">My account</a>."],
            ["Ne poți cere și să corectăm datele, să le mutăm în altă parte sau să nu le mai folosim o vreme. Te poți opune și folosirii adresei IP și a celor de la <a href=\"#owner\">Ce vede cine se ocupă de site</a>. Scrie-ne la {mail}.", "You can also ask us to correct your data, to move it elsewhere or to stop using it for a while, and you can object to our use of your IP address and of what is under <a href=\"#owner\">What whoever looks after the site can see</a>. Write to us at {mail}."],
            ["Poți depune oricând o plângere la autoritatea pentru protecția datelor, <a href=\"https://www.dataprotection.ro\" target=\"_blank\" rel=\"noopener noreferrer\">ANSPDCP</a>.", "At any time you can complain to Romania's data protection authority, <a href=\"https://www.dataprotection.ro\" target=\"_blank\" rel=\"noopener noreferrer\">ANSPDCP</a>."],
          ],
        },
        {
          id: "who", title: ["Cine răspunde de date", "Who is responsible for the data"],
          text: [["<b>{controller}</b>, {mail}.", "<b>{controller}</b>, {mail}."]],
        },
      ],
    },
  ],
};

const terms: Paper = {
  title: ["Termeni de folosire", "Terms of use"],
  lead: ["Ce îți oferim și ce îți cerem, pe scurt.", "In short: what we offer, and what we ask of you."],
  cards: [
    { title: ["Jocul", "The game"], text: [["{name} este un joc gratuit cu întrebări din Biblie, oferit de <b>{controller}</b>. Ne dăm silința să meargă bine și să aibă întrebări corecte, dar nu putem garanta că nu apar greșeli sau întreruperi.", "Bible Quiz is a free game with questions from the Bible, offered by <b>{controller}</b>. We do our best to keep it working and its questions right, but we can't promise that there are never mistakes or breaks."]] },
    { title: ["Contul tău", "Your account"], text: [["Ca să joci, nu ai nevoie de cont. Îți poți face unul de la 16 ani. Nu da parola nimănui. Răspunzi pentru tot ce se face din contul tău. Îl poți șterge oricând.", "You need no account to play. You can make one from the age of 16. Give your password to nobody: you answer for what is done from your account. You can delete it at any time."]] },
    { title: ["Concursurile tale", "Your quizzes"], text: [["Rămân ale tale. Noi doar le păstrăm și le arătăm celor cu care joci sau cărora le trimiți linkul. Scrie și adaugă numai ce ai voie să folosești, inclusiv poze și videouri: nimic jignitor sau ilegal și nimic despre viața altor oameni. Dacă ceri ca unul să fie public sau îl creezi din întrebările noastre, îl citim și hotărâm dacă intră în lista publică; de acolo oricine îl poate juca și copia. Îl poți scoate oricând, dar copiile făcute de alții rămân.", "They stay yours. We only keep them and show them to the people you play with or send the link to. Write and add only what you may use, pictures and videos too: nothing insulting or against the law, and nothing about other people's private lives. If you ask for one to be public, or create it from our questions, we read it and decide whether it goes in the public list; anyone can play it and copy it from there. You can take it out at any time, but copies made by others stay."]] },
    { title: ["ChatGPT, Claude și alți asistenți", "ChatGPT, Claude and other assistants"], text: [["Un asistent lucrează la concursurile tale doar dacă îi dai voie. Poate greși, așa că verifică întrebările și versetele înainte de joc. Se aplică și regulile firmei care a creat asistentul.", "An assistant works on your quizzes only if you allow it. It can make mistakes, so check the questions and the verses before you play. The rules of the company that makes it apply to it too."]] },
    { title: ["Ce nu este permis", "What is not allowed"], text: [["Nu strica jocul altora, nu încerca să intri în conturile lor și nu încărca site-ul cu programe automate. Putem șterge ce încalcă acești termeni și putem închide contul de pe care s-au încălcat termenii.", "Don't spoil other people's games, don't try to get into their accounts, and don't flood the site with automatic programs. We may delete what breaks these terms, and close the account that does it."]] },
    { title: ["Schimbări și întrebări", "Changes and questions"], text: [["Dacă schimbăm termenii, îi găsești aici. Se aplică legea română și îți păstrezi toate drepturile prevăzute de lege. Află cum îți folosim datele din <a href=\"/privacy\">Politica de confidențialitate</a>. Pentru orice altceva, scrie-ne la {mail}.", "If we change these terms, you find them here. Romanian law applies, and every right the law gives you stays whole. What we do with your data is in our <a href=\"/privacy\">Privacy policy</a>. For anything else, write to us at {mail}."]] },
  ],
};

/** Only on eBiblia's site, whose other pages don't say it: the licence asks that they be named somewhere. */
const from = RESURSE_CRESTINE, FROM: Card = { title: ["De unde sunt întrebările", "Where the questions come from"], text: [[`Multe dintre întrebările concursurilor noastre sunt de la <a href="${from.url}">${from.name}</a> (<a href="${from.license.url}">${from.license.name}</a>).`, `Many of the questions in our own quizzes are from <a href="${from.url}">${from.name}</a> (<a href="${from.license.url}">${from.license.name}</a>).`]] };

const out = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
const assistants: Paper = {
  title: ["Creează un concurs folosind ChatGPT sau Claude", "Create a quiz with ChatGPT or Claude"],
  lead: ["Spune-i asistentului tema, iar concursul apare la „Concursurile mele”. El caută întâi printre miile de întrebări de aici și le scrie pe cele care lipsesc.", "Tell the assistant the theme, and the quiz appears under “My quizzes”. It looks first through the thousands of questions here, and writes what is missing."],
  cards: [
    {
      title: ["În ChatGPT", "In ChatGPT"],
      steps: [
        [`Pe calculator, deschide în ChatGPT pagina ${out("https://chatgpt.com/plugins", "Plugins")}. Apasă <b>+</b>, apoi <b>Add custom MCP server</b>.`, `On a computer, open the ${out("https://chatgpt.com/plugins", "Plugins")} page in ChatGPT. Press <b>+</b>, then <b>Add custom MCP server</b>.`],
        ["Scrie numele <b>{name}</b>, lipește adresa de mai sus la <b>Server URL</b> și alege <b>OAuth</b>.", "Write the name <b>Bible Quiz</b>, paste the address above under <b>Server URL</b> and choose <b>OAuth</b>."],
        ["Citește avertismentul pe care îl afișează ChatGPT când adaugi un server. Alege <b>I understand and want to continue</b>, apoi apasă <b>Create as a plugin</b>.", "ChatGPT warns you, as for any server that you add yourself: read it, choose <b>I understand and want to continue</b>, then press <b>Create as a plugin</b>."],
        ["Instalează pluginul nou din lista ta de pluginuri. Când se deschide acest site, intră în cont sau fă-ți unul și apasă <b>Permit</b>.", "Install the new plugin from your list of plugins. When this site opens, sign in or make an account and press <b>Allow</b>."],
        ["Într-o discuție nouă scrie <b>@</b>, alege <b>{name}</b> și spune ce concurs vrei.", "In a new chat type <b>@</b>, choose <b>Bible Quiz</b> and say which quiz you want."],
      ],
      soft: ["Butonul apare mai ales pentru administratorii conturilor ChatGPT Business, Enterprise și Edu. Nu îl vezi? În <a href=\"/panel\">Concursurile mele</a>, creează un concurs sau deschide unul existent. Apasă <b>Importă</b> și descarcă exemplul Excel. Cere-i lui ChatGPT să completeze fișierul cu întrebări, apoi importă-l.", "This button is mainly available to ChatGPT Business, Enterprise and Edu administrators. Don't see it? In <a href=\"/panel\">My quizzes</a>, create a quiz or open an existing one. Select <b>Import</b> and download the Excel sample. Ask ChatGPT to fill it with questions, then import the file."],
    },
    {
      title: ["În Claude", "In Claude"],
      steps: [
        [`Deschide în Claude pagina ${out("https://claude.ai/customize/connectors", "Connectors")}. Apasă <b>Add</b>, apoi <b>Add custom connector</b>.`, `Open the ${out("https://claude.ai/customize/connectors", "Connectors")} page in Claude. Press <b>Add</b>, then <b>Add custom connector</b>.`],
        ["Lipește adresa de mai sus, apasă <b>Continue</b>, apoi <b>Add</b> și <b>Connect</b>.", "Paste the address above, press <b>Continue</b>, then <b>Add</b> and <b>Connect</b>."],
        ["Se deschide acest site: intră în cont sau fă-ți unul, apoi apasă <b>Permit</b>.", "This site opens: sign in or make an account, then press <b>Allow</b>."],
        ["Într-o discuție nouă, spune ce concurs vrei.", "In a new chat, say which quiz you want."],
      ],
    },
    {
      title: ["Ce poți cere", "What you can ask for"],
      list: [
        ["„Fă un concurs pentru copii cu 10 întrebări despre Moise.”", "“Make a quiz of 10 questions about Moses, for children.”"],
        ["„Adaugă două întrebări grele la concursul despre David și dă-le 3000 de puncte.”", "“Add two hard questions to the quiz about David, and make them worth 3000 points.”"],
        ["„Arată-mi concursurile și spune-mi ce versete lipsesc.”", "“Show me my quizzes, and tell me which verses are missing.”"],
      ],
      soft: ["Asistentul poate greși: citește întrebările înainte de joc.", "The assistant can make mistakes: read the questions before you play."],
    },
    {
      title: ["Ce poate face", "What it may do"],
      text: [["Poate citi concursurile publice. Pe ale tale le poate vedea, crea, modifica și șterge. Nu vede emailul, porecla sau parola ta și nici jocurile pornite. Îl deconectezi oricând din setările lui.", "It reads the public quizzes, and sees, makes, changes and deletes your own. It doesn't see your email, nickname or password, nor any running game. You can disconnect it at any time in its own settings."]],
    },
    {
      title: ["Alți asistenți", "Other assistants"],
      text: [["Poți conecta orice asistent compatibil cu MCP la aceeași adresă. În Claude Code scrii:", "Any assistant that speaks MCP connects to the same address. In Claude Code you type:"], ["<code>claude mcp add --transport http bible-quiz {site}/mcp</code>", "<code>claude mcp add --transport http bible-quiz {site}/mcp</code>"]],
    },
    {
      title: ["Ai nevoie de ajutor?", "Need help?"],
      text: [["Scrie-ne la {mail}. Vezi și <a href=\"/privacy\">Politica de confidențialitate</a> și <a href=\"/terms\">Termeni de folosire</a>.", "Write to us at {mail}. See also the <a href=\"/privacy\">Privacy policy</a> and the <a href=\"/terms\">Terms of use</a>."]],
    },
  ],
};

export const PAPERS = { "/privacy": privacy, "/terms": terms, "/assistants": assistants };
export const isPaper = (path: string): path is keyof typeof PAPERS => Object.hasOwn(PAPERS, path);

/** What a paper says, as HTML, in one language. */
export function wordsOf(paper: Paper, lang: Lang, { name, site, controller, contact }: Facts): string {
  const say = (pair: Pair) =>
    pair[lang === "ro" ? 0 : 1]
      .replace(/href="(\/[^"]*)"/g, (_, page: string) => `href="${addressIn(lang, page)}"`)
      .replaceAll("{name}", safe(name))
      .replaceAll("{site}", safe(site))
      .replaceAll("{controller}", safe(controller))
      .replaceAll("{mail}", contact && `<a href="mailto:${safe(contact)}">${safe(contact)}</a>`);
  const items = (of: Pair[] = [], tag: string) => (of.length ? `<${tag}>${of.map((p) => `<li>${say(p)}</li>`).join("")}</${tag}>` : "");
  const cards = (some: Card[], h: "h2" | "h3") => some
    .map((c) => `<section class="card"${c.id ? ` id="${c.id}" tabindex="-1"` : ""}><${h}>${say(c.title)}</${h}>${(c.text ?? []).map((p) => `<p>${say(p)}</p>`).join("")}${items(c.steps, "ol")}${items(c.list, "ul")}${c.soft ? `<p class="note-soft">${say(c.soft)}</p>` : ""}</section>`)
    .join("");
  if ("cards" in paper) return `<div class="cards">${cards(paper === terms && isEbibliaSite(new URL(site).host) ? [...paper.cards, FROM] : paper.cards, "h2")}</div>`;
  const link = ({ id, title }: Card) => `<li><a href="#${id}">${say(title)}</a></li>`;
  const contents = paper.parts.map((p, i) => `<li><a href="#part-${i + 1}">${say(p.title)}</a><ul>${p.cards.map(link).join("")}</ul></li>`).join("");
  const parts = paper.parts.map((p, i) => `<section class="part" id="part-${i + 1}" tabindex="-1"><h2>${say(p.title)}</h2><div class="cards">${cards(p.cards, "h3")}</div></section>`).join("");
  return `<div class="parts"><nav class="contents card" aria-labelledby="contents"><b id="contents">${lang === "ro" ? "Pe această pagină" : "On this page"}</b><ul>${contents}</ul></nav>${parts}</div>`;
}

/** The same words as Markdown, for an assistant. `at`: the page's own address, which its links are read from. The list of what is on the page stays out. */
export const paperAsMarkdown = (html: string, at: string) => html
  .replace(/<nav[^]*?<\/nav>/g, "")
  .replace(/<ol>([^]*?)<\/ol>/g, (_, items: string) => { let n = 0; return `${items.replace(/<li>/g, () => `\n${++n}. `)}\n\n`; })
  .replace(/<li>/g, "\n- ").replace(/<h([23])[^>]*>/g, (_, n: string) => `\n\n${"#".repeat(Number(n))} `).replace(/<\/?p[^>]*>|<\/?ul>|<\/h[23]>/g, "\n\n")
  .replace(/<a [^>]*?href="([^"]*)"[^>]*>([^]*?)<\/a>/g, (_, to: string, words: string) => `[${words}](${new URL(to, at).href})`)
  .replace(/<\/?b>/g, "**").replace(/<\/?code>/g, "`").replace(/<[^>]+>/g, "")
  .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n))).replace(/&amp;/g, "&").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
