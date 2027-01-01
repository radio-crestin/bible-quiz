# The app for iPhone and Android

One app, written once, in [React Native](https://reactnative.dev) with [Expo](https://expo.dev). It has no web page in it: the website's own screens, their components and style sheets, are drawn with the phone's own views, letters and movements. So a screen is written once, for the website, and the app has it too.

```
src/client/…tsx    the screens, as on the website          ─┐
src/client/styles  their style sheets ── app/css.ts ─────── ┤→ app/elements.tsx → the phone's own views
app/               what a browser does, done by the phone  ─┘
```

| In `app/` | |
|---|---|
| `css.ts`, `look.ts` | Read the website's style sheets as the app is built, and find out what each element looks like: the rules that hold for it, its variables, `:has()`, movements. What a phone has no word for is said in `phone.css` |
| `elements.tsx` | Each element of a page as a part of the phone: a box, words, a key to press, a field, a window over the page |
| `browser.ts` | What the screens ask of a browser: `localStorage`, `fetch`, `matchMedia`, vibration, sharing |
| `modules/moves` | Our own small part in Swift and Kotlin: the light that turns and the bar of the time. The phone carries such a movement on by itself, so the app does nothing for its frames |
| `sound.ts`, `song.ts`, `kept.ts` | The game's sounds, mixed by the phone. They are in the app; its music and the hymns come from the site when they are first played, and are kept |
| `safe.tsx` | What fails in one place leaves the rest standing, and a screen that fails is drawn anew |

A file `x.native.ts` in `src/client` takes the place of `x.ts` in the app, where the two must do a thing in different ways: the fireworks, letters that fit their box, signing in with Google.

Left to the website, and opened in the phone's browser over the app: the editor, Admin, the big screen, leaflets to print, files and songs of one's own.

## Try it

```sh
bun install
cd app
bunx expo run:android                                    # on a phone or an emulator; needs the Android SDK and Java 17
bunx expo run:ios                                        # on a Mac with Xcode
EXPO_PUBLIC_SITE=http://127.0.0.1:8787 bunx expo run:android   # with the site on this machine, after: adb reverse tcp:8787 tcp:8787
```

`app/android` and `app/ios` are made from `app/app.json` by these, and are not in the repository. After a change to a style sheet or a screen the app shows it at once.

## A new screen, or a new way to play

The website and the app are released together, so each change of a screen or a style sheet is a change in the app. Whoever makes it looks at it there too, before the pull request. It takes a few minutes:

1. `bun run check` and `bun test tests/app.test.ts tests/app-look.test.ts`. They fail for a page that the app doesn't have, for a word in a style sheet that it doesn't know, and for code that only a browser can run; each says what to do.
2. The site (`bun run dev`) and the app beside it, as above. The first build takes some minutes; after that the app shows a change at once.
3. `bun run beside /en/play /en/quiz/rc-people-adam-1`: a picture for each page, with the app on the left and the website on the right, in `.local/beside`. What comes only later in a game, play it in the app.

A new page goes in `src/client/app.tsx`, which both have. In `main.tsx` are only those that stay on the website. Where the app draws something wrongly, mend the app: `app/look.ts` for a word of a style sheet, `app/browser.ts` for something a browser has.

## A release of the website is one of the app

The site's image (`Dockerfile`) makes the app's screens too, and the site gives them out at `/api/app/updates`. Each time the app opens it asks there, fetches what is new beside whatever goes on, some two megabytes, and shows it from the next opening on. No store takes part, and the app's own version stays.

Only what is in the phone itself can't come that way: a package with a part in Swift or Kotlin, `app/modules`, `app/app.json`. Then `tests/updates.test.ts` fails, and `app/native.ts` says what to do: a new `runtimeVersion`, and a new version for the stores. Until somebody has that one, their app goes on with the screens it has. A version that can't even draw its first screen is given up by the phone, which goes back to the one before.

## Google and Apple

Neither lets anybody sign in inside a window of an app. So the app opens them in the phone's own browser, over itself, and is given a code that only it can use, once, within a minute: `src/worker/in-app.ts`. Whoever has an account with a password signs in with that in the app; joining Google to it is done on the website.

## Notifications

In the waiting room, "Tell me when it starts" asks the phone for the permission, and only then. The site keeps which phone it is with the game's players, tells it once as the game starts, and forgets it. It hands the words to Apple and Google itself (`src/worker/push.ts`), and through no other service. Anything else that the app should tell somebody goes the same way: `env.PUSH.tell`.

Without the two keys below, the site offers it to nobody.

## What the stores still need

Nothing is in a store yet. This needs the owner's own accounts.

### Both

- **Whose name it is under.** It shows in the store. An organization needs a D-U-N-S number, which is free and may take some days.
- **An account for the reviewers**, made on the site only for them, with a quiz or two in it.
- **Words:** the name (Concurs Biblic; Bible Quiz in English), a line, a description, `https://concurs.versete-biblice.ro/privacy` for privacy and `contact@radiocrestin.ro` for help.
- **What it collects:** an email, only from who makes an account; the quizzes they make; which phone to tell that a game starts, only from who asks for that, until it starts; which steps people take, without who they are. Nothing for advertising. An account is deleted from **Account**, in the app or at `https://concurs.versete-biblice.ro/account`.
- **For free, without ads.** The questions of Resurse Creștine may not be sold: [licences](licences.md). The makers of ebiblia.pro said yes to our site: ask them whether the app is all right too.

### Google Play

1. A [developer account](https://play.google.com/console/signup): $25, once.
2. Your own key, kept somewhere safe: `keytool -genkeypair -keystore quiz.jks -alias quiz -keyalg RSA -keysize 4096 -validity 10000`. Then `cd app && bunx expo prebuild -p android && cd android && ./gradlew bundleRelease -Pandroid.injected.signing.store.file=/path/to/quiz.jks -Pandroid.injected.signing.store.password=… -Pandroid.injected.signing.key.alias=quiz -Pandroid.injected.signing.key.password=…`, and upload `app/build/outputs/bundle/release/app-release.aab`.
3. Pictures: the icon (`public/icon-512.png`), a banner of 1024 × 500, and at least two of the app's screens.
4. A personal account made after November 2023 must first [test it with 12 people for 14 days](https://support.google.com/googleplay/android-developer/answer/14151465).
5. Once it is there, copy the SHA-256 from **App signing** in Play into `ANDROID_KEYS` in `src/settings.ts`. From the next version of the site on, links to a game open in the app.
6. For notifications, a free project at [Firebase](https://console.firebase.google.com), without Analytics: add an Android app named `ro.versetebiblice.concurs`, and put its `google-services.json` in `app/`. Under **Project settings**, **Service accounts**, a new private key is the site's secret `FIREBASE_KEY`.

### App Store

1. The [Apple Developer Program](https://developer.apple.com/programs/enroll/): $99 a year.
2. `cd app && bunx expo prebuild -p ios && open ios/*.xcworkspace`. In Xcode, choose your team under **Signing & Capabilities**, then **Product**, **Archive**, **Distribute App**. First to TestFlight, where you try it on your own iPhone.
3. Pictures: at least one screen of an iPhone (1206 × 2622) and one of an iPad (2064 × 2752).
4. Your team's ID, ten letters and digits, in `APPLE_TEAM` in `src/settings.ts`: the same as `ANDROID_KEYS`, for the iPhone.
5. One key does for signing in with Apple and for notifications: under **Keys**, tick both **Sign in with Apple** and **Apple Push Notifications service**. It is the same as on the website: [deploy](deploy.md).
