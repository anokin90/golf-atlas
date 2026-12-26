plugins {
    id("com.android.application") version "9.5.3"
    id("org.jetbrains.kotlin.plugin.compose") version "2.5.0"
}
buildscript { dependencies { classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.5.0") } }

android {
    namespace = "io.github.anokin90.golfatlas"
    compileSdk = 37
    defaultConfig { applicationId = "io.github.anokin90.golfatlas"; minSdk = 30; targetSdk = 36; versionCode = 1; versionName = "1.0" }
    buildFeatures { compose = true }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    // Signed with this computer's own debug key, which is enough to put it on your own watch
    buildTypes { release { isMinifyEnabled = true; proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt")); signingConfig = signingConfigs.getByName("debug") } }
    lint { disable += "InvalidFragmentVersionForActivityResult" } // no fragments here
    testOptions { unitTests.all { it.environment("LIVE_DIR", System.getenv("LIVE_DIR") ?: ""); it.outputs.upToDateWhen { false } } }
}

dependencies {
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.wear.compose:compose-material3:1.7.2")
    implementation("androidx.wear.compose:compose-foundation:1.7.2")
    implementation("androidx.wear:wear:1.3.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20260814")
}
