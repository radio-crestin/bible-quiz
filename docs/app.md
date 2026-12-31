# The app for iPhone and Android

One window that shows the site at its own address. Every screen in it is the site's, so a change that goes online is in the app at once, with no new version in the stores. The app itself holds only what a page can't do in one:

| | |
|---|---|
| Way back | Android's button and gesture, the iPhone's swipe: as in a browser, and out of the app from the first page |
| Links to elsewhere | Open in the app they belong to, or in the browser. So does the big screen |
| Files | A picture or a video for a quiz is chosen as in any app. What is downloaded goes in Downloads on Android; on an iPhone the person chooses where |
| During a game | The screen stays lit, and an iPhone trembles too, which a page there can't do by itself |
| No internet | The site's own page about it, `public/offline.html`, which is packed in the app |
| Links to a game or a quiz | Open in the app, once it is in a store: `src/shared/app.ts` says which |

The site knows the app by `BibleQuizApp/` at the end of the browser's name (`inStoreApp` in `src/client/route.ts`). There, Google's button is not shown: Google refuses to sign anybody in inside an app's own window, and Apple wants its own sign-in beside Google's. Whoever uses Google on the site chooses a password by email and is in the same account.

There is no framework and no library in it, on purpose: that is what keeps it small and quick to open.

## Build it

For Android, on any computer with the Android SDK (`ANDROID_HOME`) and Java 17:

```sh
cd app/android
./gradlew assembleRelease                                   # build/outputs/apk/release/quiz-release.apk, to try on a phone
./gradlew assembleRelease -Psite=http://127.0.0.1:8787      # showing the site on this machine, after: adb reverse tcp:8787 tcp:8787
```

For an iPhone, on a Mac with Xcode: open `app/ios/Quiz.xcodeproj` and press Run, for a simulator. On a real iPhone it needs a team of the Apple Developer Program, as below. For the site on that Mac, set `SITE` to `http://127.0.0.1:8787` in the build settings.

A new version for the stores has a higher number in two places: `versionCode` and `versionName` in `app/android/build.gradle.kts`, `CURRENT_PROJECT_VERSION` and `MARKETING_VERSION` in the Xcode project. A test keeps them alike.

## What the stores still need

Nothing is in a store yet. This needs the owner's own accounts.

### Both

- **Whose name it is under.** It shows in the store. An organization needs a D-U-N-S number, which is free and may take some days.
- **An account for the reviewers**, made on the site only for them, with a quiz or two in it.
- **Words:** the name (Concurs Biblic; Bible Quiz in English), a line, a description, `https://concurs.versete-biblice.ro/privacy` for privacy and `contact@radiocrestin.ro` for help.
- **What it collects:** an email, only from who makes an account; the quizzes, pictures and videos they add; which steps people take on the site, without who they are. Nothing for advertising. An account is deleted from **Account**, in the app or at `https://concurs.versete-biblice.ro/account`.
- **For free, without ads.** The questions of Resurse Creștine may not be sold: [licences](licences.md). The makers of ebiblia.pro said yes to our site: ask them whether the app is all right too.

### Google Play

1. A [developer account](https://play.google.com/console/signup): $25, once.
2. Your own key, kept somewhere safe: `keytool -genkeypair -keystore quiz.jks -alias quiz -keyalg RSA -keysize 4096 -validity 10000`. Then, in `app/android`: `QUIZ_KEY=/path/to/quiz.jks QUIZ_KEY_PASSWORD=… ./gradlew bundleRelease`, and upload `build/outputs/bundle/release/quiz-release.aab`.
3. Pictures: the icon (`public/icon-512.png`), a banner of 1024 × 500, and at least two of the app's screens.
4. A personal account made after November 2023 must first [test it with 12 people for 14 days](https://support.google.com/googleplay/android-developer/answer/14151465).
5. Once it is there, copy the SHA-256 from **App signing** in Play into `ANDROID_KEYS` in `src/settings.ts`. From the next version of the site on, links to a game open in the app.

### App Store

1. The [Apple Developer Program](https://developer.apple.com/programs/enroll/): $99 a year.
2. In Xcode, choose your team under **Signing & Capabilities**, then **Product**, **Archive**, **Distribute App**. First to TestFlight, where you try it on your own iPhone.
3. Pictures: at least one screen of an iPhone (1206 × 2622) and one of an iPad (2064 × 2752).
4. Your team's ID, ten letters and digits, in `APPLE_TEAM` in `src/settings.ts`: the same as `ANDROID_KEYS`, for the iPhone.

**Apple may say no.** [Its rule 4.2](https://developer.apple.com/app-store/review/guidelines/#minimum-functionality) refuses an app that is only a website in a window. In the note to the reviewer, say what it is: a live game for a room or for friends, with sound, vibration and its own links. If they still refuse, notifications ("your game begins") are the most useful thing to add next. [Google's rule](https://support.google.com/googleplay/android-developer/answer/9899034) only wants the site's owner to have allowed it.
