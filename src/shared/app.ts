/** What the app for iPhone and Android is called in both stores. It can never change once it is in one. */
export const APP = "ro.versetebiblice.concurs";
/** Addresses that begin so open the app: only the way back from signing in with Google or Apple does. */
export const APP_SCHEME = "concurs";
/** The app says so after the browser's own name: app/. */
export const FROM_APP = /\bBibleQuizApp\//;
/** The links to the site that open in the app where it is installed: games, by their six digits, and quizzes. All else stays in the browser, as signing in does. A "?" is any one character. app/app.json has the same list. */
export const APP_LINKS = ["/??????", "/en/??????", "/quiz/*", "/en/quiz/*"];
