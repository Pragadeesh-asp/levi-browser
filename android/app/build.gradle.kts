import java.util.Properties

plugins {
    id("com.android.application")
}

// The signing key stays outside the repository; see README.md.
val signing = Properties().apply {
    val file = rootProject.file("signing.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}

android {
    namespace = "com.levi.browser"
    compileSdk { version = release(37) { minorApiLevel = 2 } }

    defaultConfig {
        applicationId = "com.levi.browser"
        minSdk = 26
        targetSdk = 35
        versionCode = 304
        versionName = "0.3.4"
        buildConfigField("String", "CLAUDE", "\"https://claude.ai\"")
    }
    signingConfigs {
        if (signing.containsKey("storeFile")) create("release") {
            storeFile = file(signing.getProperty("storeFile"))
            storePassword = signing.getProperty("storePassword")
            keyAlias = signing.getProperty("keyAlias")
            keyPassword = signing.getProperty("keyPassword")
        }
    }
    buildFeatures { buildConfig = true }
    buildTypes {
        debug { applicationIdSuffix = ".debug" }
        // The same app pointed at a stand-in for claude.ai on this computer; see selftest/run.py.
        create("selftest") {
            initWith(getByName("debug"))
            applicationIdSuffix = ".selftest"
            matchingFallbacks += "debug"
            buildConfigField("String", "CLAUDE", "\"http://127.0.0.1:8765\"")
        }
        release {
            // Not shrunk: nearly all of the size is the page engine, and this way the tested code is the published code.
            isMinifyEnabled = false
            // GitHub has no key and only checks that this build starts.
            signingConfig = signingConfigs.findByName("release") ?: if (System.getenv("CI") != null) signingConfigs.getByName("debug") else null
        }
    }
    // The page engine is large, so every kind of phone gets its own file.
    splits { abi { isEnable = true; reset(); include("arm64-v8a", "armeabi-v7a", "x86_64"); isUniversalApk = false } }
    packaging { jniLibs { useLegacyPackaging = true } }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
}

/** Claude's limits are read by the same code as on the desktop; a page needs it without "export". */
abstract class SharedScript : DefaultTask() {
    @get:InputFiles abstract val sources: ConfigurableFileCollection
    @get:OutputDirectory abstract val folder: DirectoryProperty
    @TaskAction fun write() {
        val file = folder.get().file("levi/claude.js").asFile
        file.parentFile.mkdirs()
        file.writeText(sources.files.joinToString("\n") { it.readText().replace(Regex("(?m)^export "), "") })
    }
}
val sharedScript = tasks.register<SharedScript>("sharedScript") {
    sources.from(rootProject.file("../electron/limits.mjs"), rootProject.file("../electron/page/claude.mjs"))
}
androidComponents.onVariants { it.sources.assets?.addGeneratedSourceDirectory(sharedScript, SharedScript::folder) }

dependencies {
    implementation("com.google.zxing:core:3.5.3")
    implementation("org.mozilla.geckoview:geckoview:162.0.20261204170453")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
