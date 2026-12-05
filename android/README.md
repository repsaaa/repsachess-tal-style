# Android build

The Android host is a thin native WebView wrapper around the same local app bundle used by the desktop and PWA builds. The engine is loaded from the packaged assets; the app does not need network access.

The project uses Android Gradle Plugin 7.4.2 with Gradle 7.5.1, JDK 17, Android SDK Platform 33, and Build Tools 33.0.2. Run npm run package:android from the repository root. The command builds the web bundle, copies it into Android assets, assembles the debug APK, and copies it to dist/repsachess-android-v0.1.2.apk.

The debug APK is installable for local use. A signed release package needs the user's release signing key.

## Preparing the local toolchain

The packaging script expects JDK 17 under `tools/jdk17` (a child folder containing `bin/java.exe`) and the Android SDK under `tools/android-sdk`. Install SDK Platform 33 and Build Tools 33.0.2 there before running the command. The `tools/` directory is intentionally ignored by Git because it contains machine-specific SDK/JDK files; a fresh clone therefore needs this setup step. Gradle dependencies are resolved by the wrapper on first build.
