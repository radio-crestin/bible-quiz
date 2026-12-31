import java.net.URI

plugins { id("com.android.application") version "9.3.1" }

/** The site that the app shows. For one on this machine: -Psite=http://127.0.0.1:8787 */
val site = providers.gradleProperty("site").getOrElse("https://concurs.versete-biblice.ro")
/** The key for Google Play: docs/app.md. Without it the app is signed for trying it only, and Play refuses it. */
val key: String? = System.getenv("QUIZ_KEY")

android {
    namespace = "ro.versetebiblice.concurs"
    compileSdk = 36
    defaultConfig {
        applicationId = "ro.versetebiblice.concurs"
        minSdk = 29
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
        buildConfigField("String", "SITE", "\"$site\"")
        manifestPlaceholders += mapOf("host" to URI(site).host, "http" to site.startsWith("http:"))
    }
    buildFeatures { buildConfig = true }
    if (key != null) signingConfigs.create("play") {
        storeFile = file(key)
        storePassword = System.getenv("QUIZ_KEY_PASSWORD")
        keyAlias = "quiz"
        keyPassword = storePassword
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs[if (key != null) "play" else "debug"]
        }
    }
}
