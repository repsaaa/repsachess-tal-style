# Android build

The Android host is a thin native WebView wrapper around the same local app bundle used by the desktop and PWA builds. The engine is loaded from packaged assets; analysis does not require network access.

Build toolchain: Android Gradle Plugin 8.10.1, Gradle 8.11.1, JDK 17, Android SDK Platform 36. AGP manages the matching Android Build Tools. The Android package script accepts release builds only and fails if signing is not configured; it never falls back to a debug APK. Run `npm run package:android` from the repository root. It copies the signed release APK to `dist/repsachess-android.apk` and a versioned APK filename.

Keep the private release key and its local config under the ignored `tools/signing/` directory; never commit or upload them. Preserve them for future app updates because Android only accepts in-place updates signed with the same key. A valid release signature does not guarantee that Chrome or Play Protect will omit warnings for sideloaded APKs.

## Preparing the local toolchain

The packaging script expects JDK 17 under `tools/jdk17` (a child folder containing `bin/java.exe`) and Android SDK under `tools/android-sdk`. Install SDK Platform 36 there before running the command. Set the release keystore path, alias, and passwords through the local signing configuration or environment variables documented by `scripts/package-android.cjs`. The `tools/` directory is intentionally ignored by Git because it contains machine-specific SDK/JDK files and signing material; a fresh clone needs this setup step. Gradle dependencies are resolved by the wrapper on first build. The current app version is shown in `android/app/build.gradle`.