# repsachess — исходники для проверки

Файлов: 54. Снимок создан из текущего Git checkout.
Все бинарные файлы исключены, включая PNG-иконки и WASM-бинарники; node_modules также исключён. Full Stockfish worker JavaScript включён. Для полного комплекта используйте исходный репозиторий.

## .gitattributes

~~~~~text
* text=auto
android/gradlew text eol=lf
android/gradlew.bat text eol=crlf
dist/** export-ignore
review/** export-ignore
~~~~~

## .github/workflows/pages.yml

~~~~~text
name: Deploy iPhone web app

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: github-pages
  cancel-in-progress: true

jobs:
  deploy:
    environment:
      name: github-pages
    runs-on: ubuntu-latest
    steps:
      - name: Check out source
        uses: actions/checkout@v4
      - name: Set up Node
        uses: actions/setup-node@v4
        with:
          node-version: 22.12.0
          cache: npm
      - name: Install dependencies
        run: npm ci
      - name: Build GitHub Pages app
        run: npm run build:pages
      - name: Configure GitHub Pages
        uses: actions/configure-pages@v5
      - name: Upload the static app
        uses: actions/upload-pages-artifact@v3
        with:
          path: dist/app
      - name: Publish the static app
        uses: actions/deploy-pages@v4
~~~~~

## .github/workflows/release-linux.yml

~~~~~text
name: Build and attach Linux AppImage

on:
  workflow_dispatch:
    inputs:
      release_tag:
        description: Existing GitHub release tag to receive the Linux AppImage
        required: true
        type: string
  release:
    types: [published]

permissions:
  contents: write

jobs:
  linux-appimage:
    runs-on: ubuntu-latest
    steps:
      - name: Check out release source
        uses: actions/checkout@v4
        with:
          ref: ${{ github.event.release.tag_name || inputs.release_tag }}
      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: 22.12.0
          cache: npm
      - name: Install dependencies
        run: npm ci
      - name: Build AppImage
        run: npm run package:linux
      - name: Verify AppImage contents
        run: |
          test -s dist/repsachess-linux.AppImage
          chmod +x dist/repsachess-linux.AppImage
          file dist/repsachess-linux.AppImage
          sha256sum dist/repsachess-linux.AppImage
          ./dist/repsachess-linux.AppImage --appimage-extract >/dev/null
          test -x squashfs-root/AppRun
          test -f squashfs-root/repsachess
      - name: Upload to GitHub release
        env:
          GH_TOKEN: ${{ github.token }}
          RELEASE_TAG: ${{ github.event.release.tag_name || inputs.release_tag }}
        run: gh release upload "$RELEASE_TAG" dist/repsachess-linux.AppImage --clobber
~~~~~

## .gitignore

~~~~~text
node_modules/
public/engine/full/
.cache/
.gradle-local/
android/.gradle/
android/build/
tools/
release/
dist/*
review/
android/app/build/
android/app/src/main/assets/
~~~~~

## android/app/build.gradle

~~~~~text
plugins {
    id "com.android.application"
}

def signingEnvironment = [
    keystoreFile: System.getenv("REPSACHESS_KEYSTORE_FILE"),
    keystorePassword: System.getenv("REPSACHESS_KEYSTORE_PASSWORD"),
    keyAlias: System.getenv("REPSACHESS_KEY_ALIAS"),
    keyPassword: System.getenv("REPSACHESS_KEY_PASSWORD")
]
def hasAnySigningValue = signingEnvironment.values().any { it }
def hasAllSigningValues = signingEnvironment.values().every { it }
if (hasAnySigningValue && !hasAllSigningValues) {
    throw new GradleException("Android release signing needs all REPSACHESS_KEYSTORE_FILE, REPSACHESS_KEYSTORE_PASSWORD, REPSACHESS_KEY_ALIAS, and REPSACHESS_KEY_PASSWORD values.")
}
if (hasAllSigningValues && !file(signingEnvironment.keystoreFile).isFile()) {
    throw new GradleException("Android release keystore was not found at REPSACHESS_KEYSTORE_FILE.")
}

android {
    namespace "com.repsachess.app"
    compileSdk 36

    defaultConfig {
        applicationId "com.repsachess.app"
        minSdk 24
        targetSdk 36
        versionCode 12
        versionName "0.2.5"
    }

    signingConfigs {
        release {
            if (hasAllSigningValues) {
                storeFile file(signingEnvironment.keystoreFile)
                storePassword signingEnvironment.keystorePassword
                keyAlias signingEnvironment.keyAlias
                keyPassword signingEnvironment.keyPassword
            }
        }
    }

    buildTypes {
        release {
            minifyEnabled false
            debuggable false
            if (hasAllSigningValues) {
                signingConfig signingConfigs.release
            }
        }
    }
}

dependencies {
    implementation "androidx.webkit:webkit:1.18.0"
}

tasks.configureEach {
    if (name == "assembleRelease") {
        doFirst {
            if (!hasAllSigningValues) {
                throw new GradleException("A signed release APK is required. Set the REPSACHESS_KEYSTORE_FILE, REPSACHESS_KEYSTORE_PASSWORD, REPSACHESS_KEY_ALIAS, and REPSACHESS_KEY_PASSWORD secrets.")
            }
        }
    }
}

tasks.register("copyWebApp", Copy) {
    from("$rootDir/../dist/app")
    into("$projectDir/src/main/assets")
    doFirst {
        delete("$projectDir/src/main/assets")
    }
}

tasks.named("preBuild").configure {
    dependsOn("copyWebApp")
}
~~~~~

## android/app/src/main/AndroidManifest.xml

~~~~~text
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application
        android:allowBackup="false"
        android:icon="@drawable/repsachess_icon"
        android:label="repsachess"
        android:roundIcon="@drawable/repsachess_icon"
        android:supportsRtl="true"
        android:theme="@style/AppTheme"
        android:usesCleartextTraffic="false">
        <activity
            android:name=".MainActivity"
            android:configChanges="orientation|screenSize|keyboardHidden"
            android:exported="true"
            android:screenOrientation="unspecified">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
~~~~~

## android/app/src/main/java/com/repsachess/app/MainActivity.java

~~~~~text
package com.repsachess.app;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

public final class MainActivity extends Activity {
    private static final String APP_HOST = "appassets.androidplatform.net";
    private static final String APP_URL = "https://" + APP_HOST + "/index.html";
    private WebView webView;
    private WebViewAssetLoader assetLoader;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false);
        }
        window.setStatusBarColor(Color.rgb(16, 19, 17));
        window.setNavigationBarColor(Color.rgb(16, 19, 17));
        window.getDecorView().setSystemUiVisibility(0);

        assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        createWebView();
    }

    private void createWebView() {
        WebView view = new WebView(this);
        webView = view;
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
            view.setOnApplyWindowInsetsListener((target, insets) -> {
                android.graphics.Insets systemBars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                target.setPadding(systemBars.left, systemBars.top, systemBars.right, systemBars.bottom);
                return insets;
            });
        }
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setLoadsImagesAutomatically(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        view.setBackgroundColor(Color.rgb(16, 19, 17));
        view.setHorizontalScrollBarEnabled(false);
        view.setVerticalScrollBarEnabled(false);
        view.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView current, WebResourceRequest request) {
                return !isAppOrigin(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView current, String url) {
                return !isAppOrigin(Uri.parse(url));
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView current, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!isAppOrigin(uri)) return forbiddenResponse();
                String path = uri.getPath();
                if ("/".equals(path) || "/index.html".equals(path)) {
                    try {
                        Map<String, String> headers = new HashMap<>();
                        headers.put("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-src 'none'; frame-ancestors 'none'");
                        headers.put("X-Frame-Options", "DENY");
                        headers.put("X-Content-Type-Options", "nosniff");
                        headers.put("Cache-Control", "no-store");
                        InputStream html = getAssets().open("index.html");
                        return new WebResourceResponse("text/html", "UTF-8", 200, "OK", headers, html);
                    } catch (IOException ignored) {
                        return notFoundResponse();
                    }
                }
                if ("/engine/full/stockfish-19-single.wasm".equals(path)) {
                    try {
                        InputStream wasm = getAssets().open(path.substring(1));
                        return new WebResourceResponse("application/wasm", null, wasm);
                    } catch (IOException ignored) {
                        return notFoundResponse();
                    }
                }
                return assetLoader.shouldInterceptRequest(uri);
            }

            @Override
            public boolean onRenderProcessGone(WebView current, RenderProcessGoneDetail detail) {
                if (current == webView) {
                    current.stopLoading();
                    current.destroy();
                    webView = null;
                    createWebView();
                }
                return true;
            }
        });

        setContentView(view);
        view.loadUrl(APP_URL);
    }

    private static boolean isAppOrigin(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && APP_HOST.equals(uri.getHost()) && uri.getPort() == -1;
    }

    private static WebResourceResponse forbiddenResponse() {
        return errorResponse(403, "Forbidden");
    }

    private static WebResourceResponse notFoundResponse() {
        return errorResponse(404, "Not found");
    }

    private static WebResourceResponse errorResponse(int status, String reason) {
        byte[] body = reason.getBytes(StandardCharsets.UTF_8);
        return new WebResourceResponse("text/plain", "UTF-8", status, reason, null,
                new ByteArrayInputStream(body));
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
~~~~~

## android/app/src/main/res/drawable/repsachess_icon.xml

~~~~~text
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="48dp"
    android:height="48dp"
    android:viewportWidth="512"
    android:viewportHeight="512">
    <path android:fillColor="#141a16" android:pathData="M0,0h512v512h-512z" />
    <path android:fillColor="#202a23" android:pathData="M120,76h272a44,44 0,0 1,44 44v272a44,44 0,0 1,-44 44h-272a44,44 0,0 1,-44 -44v-272a44,44 0,0 1,44 -44z" />
    <path android:fillColor="#8fb59a" android:pathData="M76,120h90v90h-90zM256,120h90v90h-90zM166,210h90v90h-90zM346,210h90v90h-90zM76,300h90v90h-90zM256,300h90v90h-90z" />
    <path android:fillColor="#e1eee3" android:pathData="M278,135c-27,0 -48,21 -48,48 0,15 7,28 18,37l-18,83h96l-18,-83c11,-9 18,-22 18,-37 0,-26 -21,-48 -48,-48zM228,318l-18,20v16h136v-16l-18,-20z" />
    <path android:strokeColor="#1b241e" android:strokeLineCap="round" android:strokeWidth="8" android:pathData="M274,146v34M258,163h32" />
</vector>
~~~~~

## android/app/src/main/res/values/styles.xml

~~~~~text
<resources>
    <style name="AppTheme" parent="android:style/Theme.Material.Light.NoActionBar">
        <item name="android:fontFamily">sans</item>
        <item name="android:colorAccent">#A7D2AF</item>
        <item name="android:statusBarColor">#101311</item>
        <item name="android:navigationBarColor">#101311</item>
        <item name="android:windowLightStatusBar">false</item>
        <item name="android:windowActionModeOverlay">true</item>
        <item name="android:windowBackground">#101311</item>
        <item name="android:windowLightNavigationBar">false</item>
    </style>
</resources>
~~~~~

## android/build.gradle

~~~~~text
plugins {
    id "com.android.application" version "8.10.1" apply false
}
~~~~~

## android/gradle.properties

~~~~~text
org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
android.nonTransitiveRClass=true
~~~~~

## android/gradle/wrapper/gradle-wrapper.properties

~~~~~text
distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionSha256Sum=f397b287023acdba1e9f6fc5ea72d22dd63669d59ed4a289a29b1a76eee151c6
distributionUrl=https\://services.gradle.org/distributions/gradle-8.11.1-bin.zip
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
~~~~~

## android/gradlew

~~~~~text
#!/bin/sh

#
# Copyright © 2015-2021 the original authors.
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#      https://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.
#

##############################################################################
#
#   Gradle start up script for POSIX generated by Gradle.
#
#   Important for running:
#
#   (1) You need a POSIX-compliant shell to run this script. If your /bin/sh is
#       noncompliant, but you have some other compliant shell such as ksh or
#       bash, then to run this script, type that shell name before the whole
#       command line, like:
#
#           ksh Gradle
#
#       Busybox and similar reduced shells will NOT work, because this script
#       requires all of these POSIX shell features:
#         * functions;
#         * expansions «$var», «${var}», «${var:-default}», «${var+SET}»,
#           «${var#prefix}», «${var%suffix}», and «$( cmd )»;
#         * compound commands having a testable exit status, especially «case»;
#         * various built-in commands including «command», «set», and «ulimit».
#
#   Important for patching:
#
#   (2) This script targets any POSIX shell, so it avoids extensions provided
#       by Bash, Ksh, etc; in particular arrays are avoided.
#
#       The "traditional" practice of packing multiple parameters into a
#       space-separated string is a well documented source of bugs and security
#       problems, so this is (mostly) avoided, by progressively accumulating
#       options in "$@", and eventually passing that to Java.
#
#       Where the inherited environment variables (DEFAULT_JVM_OPTS, JAVA_OPTS,
#       and GRADLE_OPTS) rely on word-splitting, this is performed explicitly;
#       see the in-line comments for details.
#
#       There are tweaks for specific operating systems such as AIX, CygWin,
#       Darwin, MinGW, and NonStop.
#
#   (3) This script is generated from the Groovy template
#       https://github.com/gradle/gradle/blob/master/subprojects/plugins/src/main/resources/org/gradle/api/internal/plugins/unixStartScript.txt
#       within the Gradle project.
#
#       You can find Gradle at https://github.com/gradle/gradle/.
#
##############################################################################

# Attempt to set APP_HOME

# Resolve links: $0 may be a link
app_path=$0

# Need this for daisy-chained symlinks.
while
    APP_HOME=${app_path%"${app_path##*/}"}  # leaves a trailing /; empty if no leading path
    [ -h "$app_path" ]
do
    ls=$( ls -ld "$app_path" )
    link=${ls#*' -> '}
    case $link in             #(
      /*)   app_path=$link ;; #(
      *)    app_path=$APP_HOME$link ;;
    esac
done

APP_HOME=$( cd "${APP_HOME:-./}" && pwd -P ) || exit

APP_NAME="Gradle"
APP_BASE_NAME=${0##*/}

# Add default JVM options here. You can also use JAVA_OPTS and GRADLE_OPTS to pass JVM options to this script.
DEFAULT_JVM_OPTS='"-Xmx64m" "-Xms64m"'

# Use the maximum available, or set MAX_FD != -1 to use that value.
MAX_FD=maximum

warn () {
    echo "$*"
} >&2

die () {
    echo
    echo "$*"
    echo
    exit 1
} >&2

# OS specific support (must be 'true' or 'false').
cygwin=false
msys=false
darwin=false
nonstop=false
case "$( uname )" in                #(
  CYGWIN* )         cygwin=true  ;; #(
  Darwin* )         darwin=true  ;; #(
  MSYS* | MINGW* )  msys=true    ;; #(
  NONSTOP* )        nonstop=true ;;
esac

CLASSPATH=$APP_HOME/gradle/wrapper/gradle-wrapper.jar


# Determine the Java command to use to start the JVM.
if [ -n "$JAVA_HOME" ] ; then
    if [ -x "$JAVA_HOME/jre/sh/java" ] ; then
        # IBM's JDK on AIX uses strange locations for the executables
        JAVACMD=$JAVA_HOME/jre/sh/java
    else
        JAVACMD=$JAVA_HOME/bin/java
    fi
    if [ ! -x "$JAVACMD" ] ; then
        die "ERROR: JAVA_HOME is set to an invalid directory: $JAVA_HOME

Please set the JAVA_HOME variable in your environment to match the
location of your Java installation."
    fi
else
    JAVACMD=java
    which java >/dev/null 2>&1 || die "ERROR: JAVA_HOME is not set and no 'java' command could be found in your PATH.

Please set the JAVA_HOME variable in your environment to match the
location of your Java installation."
fi

# Increase the maximum file descriptors if we can.
if ! "$cygwin" && ! "$darwin" && ! "$nonstop" ; then
    case $MAX_FD in #(
      max*)
        MAX_FD=$( ulimit -H -n ) ||
            warn "Could not query maximum file descriptor limit"
    esac
    case $MAX_FD in  #(
      '' | soft) :;; #(
      *)
        ulimit -n "$MAX_FD" ||
            warn "Could not set maximum file descriptor limit to $MAX_FD"
    esac
fi

# Collect all arguments for the java command, stacking in reverse order:
#   * args from the command line
#   * the main class name
#   * -classpath
#   * -D...appname settings
#   * --module-path (only if needed)
#   * DEFAULT_JVM_OPTS, JAVA_OPTS, and GRADLE_OPTS environment variables.

# For Cygwin or MSYS, switch paths to Windows format before running java
if "$cygwin" || "$msys" ; then
    APP_HOME=$( cygpath --path --mixed "$APP_HOME" )
    CLASSPATH=$( cygpath --path --mixed "$CLASSPATH" )

    JAVACMD=$( cygpath --unix "$JAVACMD" )

    # Now convert the arguments - kludge to limit ourselves to /bin/sh
    for arg do
        if
            case $arg in                                #(
              -*)   false ;;                            # don't mess with options #(
              /?*)  t=${arg#/} t=/${t%%/*}              # looks like a POSIX filepath
                    [ -e "$t" ] ;;                      #(
              *)    false ;;
            esac
        then
            arg=$( cygpath --path --ignore --mixed "$arg" )
        fi
        # Roll the args list around exactly as many times as the number of
        # args, so each arg winds up back in the position where it started, but
        # possibly modified.
        #
        # NB: a `for` loop captures its iteration list before it begins, so
        # changing the positional parameters here affects neither the number of
        # iterations, nor the values presented in `arg`.
        shift                   # remove old arg
        set -- "$@" "$arg"      # push replacement arg
    done
fi

# Collect all arguments for the java command;
#   * $DEFAULT_JVM_OPTS, $JAVA_OPTS, and $GRADLE_OPTS can contain fragments of
#     shell script including quotes and variable substitutions, so put them in
#     double quotes to make sure that they get re-expanded; and
#   * put everything else in single quotes, so that it's not re-expanded.

set -- \
        "-Dorg.gradle.appname=$APP_BASE_NAME" \
        -classpath "$CLASSPATH" \
        org.gradle.wrapper.GradleWrapperMain \
        "$@"

# Stop when "xargs" is not available.
if ! command -v xargs >/dev/null 2>&1
then
    die "xargs is not available"
fi

# Use "xargs" to parse quoted args.
#
# With -n1 it outputs one arg per line, with the quotes and backslashes removed.
#
# In Bash we could simply go:
#
#   readarray ARGS < <( xargs -n1 <<<"$var" ) &&
#   set -- "${ARGS[@]}" "$@"
#
# but POSIX shell has neither arrays nor command substitution, so instead we
# post-process each arg (as a line of input to sed) to backslash-escape any
# character that might be a shell metacharacter, then use eval to reverse
# that process (while maintaining the separation between arguments), and wrap
# the whole thing up as a single "set" statement.
#
# This will of course break if any of these variables contains a newline or
# an unmatched quote.
#

eval "set -- $(
        printf '%s\n' "$DEFAULT_JVM_OPTS $JAVA_OPTS $GRADLE_OPTS" |
        xargs -n1 |
        sed ' s~[^-[:alnum:]+,./:=@_]~\\&~g; ' |
        tr '\n' ' '
    )" '"$@"'

exec "$JAVACMD" "$@"
~~~~~

## android/gradlew.bat

~~~~~text
@rem
@rem Copyright 2015 the original author or authors.
@rem
@rem Licensed under the Apache License, Version 2.0 (the "License");
@rem you may not use this file except in compliance with the License.
@rem You may obtain a copy of the License at
@rem
@rem      https://www.apache.org/licenses/LICENSE-2.0
@rem
@rem Unless required by applicable law or agreed to in writing, software
@rem distributed under the License is distributed on an "AS IS" BASIS,
@rem WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
@rem See the License for the specific language governing permissions and
@rem limitations under the License.
@rem

@if "%DEBUG%"=="" @echo off
@rem ##########################################################################
@rem
@rem  Gradle startup script for Windows
@rem
@rem ##########################################################################

@rem Set local scope for the variables with windows NT shell
if "%OS%"=="Windows_NT" setlocal

set DIRNAME=%~dp0
if "%DIRNAME%"=="" set DIRNAME=.
set APP_BASE_NAME=%~n0
set APP_HOME=%DIRNAME%

@rem Resolve any "." and ".." in APP_HOME to make it shorter.
for %%i in ("%APP_HOME%") do set APP_HOME=%%~fi

@rem Add default JVM options here. You can also use JAVA_OPTS and GRADLE_OPTS to pass JVM options to this script.
set DEFAULT_JVM_OPTS="-Xmx64m" "-Xms64m"

@rem Find java.exe
if defined JAVA_HOME goto findJavaFromJavaHome

set JAVA_EXE=java.exe
%JAVA_EXE% -version >NUL 2>&1
if %ERRORLEVEL% equ 0 goto execute

echo.
echo ERROR: JAVA_HOME is not set and no 'java' command could be found in your PATH.
echo.
echo Please set the JAVA_HOME variable in your environment to match the
echo location of your Java installation.

goto fail

:findJavaFromJavaHome
set JAVA_HOME=%JAVA_HOME:"=%
set JAVA_EXE=%JAVA_HOME%/bin/java.exe

if exist "%JAVA_EXE%" goto execute

echo.
echo ERROR: JAVA_HOME is set to an invalid directory: %JAVA_HOME%
echo.
echo Please set the JAVA_HOME variable in your environment to match the
echo location of your Java installation.

goto fail

:execute
@rem Setup the command line

set CLASSPATH=%APP_HOME%\gradle\wrapper\gradle-wrapper.jar


@rem Execute Gradle
"%JAVA_EXE%" %DEFAULT_JVM_OPTS% %JAVA_OPTS% %GRADLE_OPTS% "-Dorg.gradle.appname=%APP_BASE_NAME%" -classpath "%CLASSPATH%" org.gradle.wrapper.GradleWrapperMain %*

:end
@rem End local scope for the variables with windows NT shell
if %ERRORLEVEL% equ 0 goto mainEnd

:fail
rem Set variable GRADLE_EXIT_CONSOLE if you need the _script_ return code instead of
rem the _cmd.exe /c_ return code!
set EXIT_CODE=%ERRORLEVEL%
if %EXIT_CODE% equ 0 set EXIT_CODE=1
if not ""=="%GRADLE_EXIT_CONSOLE%" exit %EXIT_CODE%
exit /b %EXIT_CODE%

:mainEnd
if "%OS%"=="Windows_NT" endlocal

:omega
~~~~~

## android/README.md

~~~~~text
# Android build

The Android host is a thin native WebView wrapper around the same local app bundle used by the desktop and PWA builds. The engine is loaded from packaged assets; analysis does not require network access.

Build toolchain: Android Gradle Plugin 8.10.1, Gradle 8.11.1, JDK 17, Android SDK Platform 36. AGP manages the matching Android Build Tools. The Android package script accepts release builds only and fails if signing is not configured; it never falls back to a debug APK. Run `npm run package:android` from the repository root. It copies the signed release APK to `dist/repsachess-android.apk` and a versioned APK filename.

Keep the private release key and its local config under the ignored `tools/signing/` directory; never commit or upload them. Preserve them for future app updates because Android only accepts in-place updates signed with the same key. A valid release signature does not guarantee that Chrome or Play Protect will omit warnings for sideloaded APKs.

## Preparing the local toolchain

The packaging script expects JDK 17 under `tools/jdk17` (a child folder containing `bin/java.exe`) and Android SDK under `tools/android-sdk`. Install SDK Platform 36 there before running the command. Set the release keystore path, alias, and passwords through the local signing configuration or environment variables documented by `scripts/package-android.cjs`. The `tools/` directory is intentionally ignored by Git because it contains machine-specific SDK/JDK files and signing material; a fresh clone needs this setup step. Gradle dependencies are resolved by the wrapper on first build. The current app version is shown in `android/app/build.gradle`.
~~~~~

## android/settings.gradle

~~~~~text
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "repsachess"
include(":app")
~~~~~

## electron/main.cjs

~~~~~text
const { app, BrowserWindow, Menu } = require("electron");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");

let server;

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json"
};

async function serveApp() {
  const root = path.join(app.getAppPath(), "dist", "app");
  server = http.createServer(async (request, response) => {
    try {
      if (request.method !== "GET" && request.method !== "HEAD") {
        response.writeHead(405, { "Content-Type": "text/plain; charset=utf-8", "Allow": "GET, HEAD" });
        response.end("Method not allowed.");
        return;
      }
      const requestUrl = new URL(request.url || "/", "http://127.0.0.1");
      const relativePath = decodeURIComponent(requestUrl.pathname).replace(/^\/+/, "");
      let filename = path.resolve(root, relativePath || "index.html");
      if (!filename.startsWith(root + path.sep) && filename !== path.join(root, "index.html")) {
        response.writeHead(403);
        response.end("Forbidden");
        return;
      }

      let contents;
      try {
        const stat = await fs.stat(filename);
        if (!stat.isFile()) throw new Error("Not a file.");
        contents = await fs.readFile(filename);
      } catch {
        if (requestUrl.pathname !== "/" && requestUrl.pathname !== "/index.html" && request.headers.accept?.includes("text/html") !== true) {
          response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" });
          response.end("Not found.");
          return;
        }
        filename = path.join(root, "index.html");
        contents = await fs.readFile(filename);
      }

      response.writeHead(200, {
        "Content-Type": mimeTypes[path.extname(filename)] || "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Permissions-Policy": "camera=(), microphone=(), geolocation=(), display-capture=()",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy": "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-src 'none'; frame-ancestors 'none'",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp"
      });
      response.end(request.method === "HEAD" ? undefined : contents);
    } catch (error) {
      response.writeHead(500);
      response.end("Unable to load repsachess.");
      console.error(error);
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return "http://127.0.0.1:" + address.port + "/";
}

async function createWindow() {
  const window = new BrowserWindow({
    width: 1320,
    height: 900,
    minWidth: 360,
    minHeight: 640,
    backgroundColor: "#101311",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const contents = window.webContents;
  const developmentUrl = process.env.VITE_DEV_SERVER_URL;
  const allowedOrigin = developmentUrl ? new URL(developmentUrl).origin : null;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event, url) => {
    let targetOrigin;
    try { targetOrigin = new URL(url).origin; } catch { targetOrigin = ""; }
    const appOrigin = server ? "http://127.0.0.1:" + server.address().port : null;
    if (targetOrigin !== appOrigin && targetOrigin !== allowedOrigin) event.preventDefault();
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());

  await window.loadURL(developmentUrl || await serveApp());
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  const session = require("electron").session.defaultSession;
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  await createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (server) server.close();
  if (process.platform !== "darwin") app.quit();
});
~~~~~

## index.html

~~~~~text
<!doctype html>
<html lang="ru">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#101311" />
    <meta name="description" content="Локальный шахматный анализ с Stockfish и творческим выбором ходов." />
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-src 'none'" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="repsachess" />
    <link rel="icon" type="image/svg+xml" href="%BASE_URL%icons/repsachess.svg" />
    <link rel="apple-touch-icon" href="%BASE_URL%icons/repsachess.png" />
    <link rel="manifest" href="%BASE_URL%manifest.webmanifest" />
    <title>repsachess — шахматный анализ</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.js"></script>
  </body>
</html>
~~~~~

## LICENSE

~~~~~text
                    GNU GENERAL PUBLIC LICENSE
                       Version 3, 29 June 2007

 Copyright (C) 2007 Free Software Foundation, Inc. <http://fsf.org/>
 Everyone is permitted to copy and distribute verbatim copies
 of this license document, but changing it is not allowed.

                            Preamble

  The GNU General Public License is a free, copyleft license for
software and other kinds of works.

  The licenses for most software and other practical works are designed
to take away your freedom to share and change the works.  By contrast,
the GNU General Public License is intended to guarantee your freedom to
share and change all versions of a program--to make sure it remains free
software for all its users.  We, the Free Software Foundation, use the
GNU General Public License for most of our software; it applies also to
any other work released this way by its authors.  You can apply it to
your programs, too.

  When we speak of free software, we are referring to freedom, not
price.  Our General Public Licenses are designed to make sure that you
have the freedom to distribute copies of free software (and charge for
them if you wish), that you receive source code or can get it if you
want it, that you can change the software or use pieces of it in new
free programs, and that you know you can do these things.

  To protect your rights, we need to prevent others from denying you
these rights or asking you to surrender the rights.  Therefore, you have
certain responsibilities if you distribute copies of the software, or if
you modify it: responsibilities to respect the freedom of others.

  For example, if you distribute copies of such a program, whether
gratis or for a fee, you must pass on to the recipients the same
freedoms that you received.  You must make sure that they, too, receive
or can get the source code.  And you must show them these terms so they
know their rights.

  Developers that use the GNU GPL protect your rights with two steps:
(1) assert copyright on the software, and (2) offer you this License
giving you legal permission to copy, distribute and/or modify it.

  For the developers' and authors' protection, the GPL clearly explains
that there is no warranty for this free software.  For both users' and
authors' sake, the GPL requires that modified versions be marked as
changed, so that their problems will not be attributed erroneously to
authors of previous versions.

  Some devices are designed to deny users access to install or run
modified versions of the software inside them, although the manufacturer
can do so.  This is fundamentally incompatible with the aim of
protecting users' freedom to change the software.  The systematic
pattern of such abuse occurs in the area of products for individuals to
use, which is precisely where it is most unacceptable.  Therefore, we
have designed this version of the GPL to prohibit the practice for those
products.  If such problems arise substantially in other domains, we
stand ready to extend this provision to those domains in future versions
of the GPL, as needed to protect the freedom of users.

  Finally, every program is threatened constantly by software patents.
States should not allow patents to restrict development and use of
software on general-purpose computers, but in those that do, we wish to
avoid the special danger that patents applied to a free program could
make it effectively proprietary.  To prevent this, the GPL assures that
patents cannot be used to render the program non-free.

  The precise terms and conditions for copying, distribution and
modification follow.

                       TERMS AND CONDITIONS

  0. Definitions.

  "This License" refers to version 3 of the GNU General Public License.

  "Copyright" also means copyright-like laws that apply to other kinds of
works, such as semiconductor masks.

  "The Program" refers to any copyrightable work licensed under this
License.  Each licensee is addressed as "you".  "Licensees" and
"recipients" may be individuals or organizations.

  To "modify" a work means to copy from or adapt all or part of the work
in a fashion requiring copyright permission, other than the making of an
exact copy.  The resulting work is called a "modified version" of the
earlier work or a work "based on" the earlier work.

  A "covered work" means either the unmodified Program or a work based
on the Program.

  To "propagate" a work means to do anything with it that, without
permission, would make you directly or secondarily liable for
infringement under applicable copyright law, except executing it on a
computer or modifying a private copy.  Propagation includes copying,
distribution (with or without modification), making available to the
public, and in some countries other activities as well.

  To "convey" a work means any kind of propagation that enables other
parties to make or receive copies.  Mere interaction with a user through
a computer network, with no transfer of a copy, is not conveying.

  An interactive user interface displays "Appropriate Legal Notices"
to the extent that it includes a convenient and prominently visible
feature that (1) displays an appropriate copyright notice, and (2)
tells the user that there is no warranty for the work (except to the
extent that warranties are provided), that licensees may convey the
work under this License, and how to view a copy of this License.  If
the interface presents a list of user commands or options, such as a
menu, a prominent item in the list meets this criterion.

  1. Source Code.

  The "source code" for a work means the preferred form of the work
for making modifications to it.  "Object code" means any non-source
form of a work.

  A "Standard Interface" means an interface that either is an official
standard defined by a recognized standards body, or, in the case of
interfaces specified for a particular programming language, one that
is widely used among developers working in that language.

  The "System Libraries" of an executable work include anything, other
than the work as a whole, that (a) is included in the normal form of
packaging a Major Component, but which is not part of that Major
Component, and (b) serves only to enable use of the work with that
Major Component, or to implement a Standard Interface for which an
implementation is available to the public in source code form.  A
"Major Component", in this context, means a major essential component
(kernel, window system, and so on) of the specific operating system
(if any) on which the executable work runs, or a compiler used to
produce the work, or an object code interpreter used to run it.

  The "Corresponding Source" for a work in object code form means all
the source code needed to generate, install, and (for an executable
work) run the object code and to modify the work, including scripts to
control those activities.  However, it does not include the work's
System Libraries, or general-purpose tools or generally available free
programs which are used unmodified in performing those activities but
which are not part of the work.  For example, Corresponding Source
includes interface definition files associated with source files for
the work, and the source code for shared libraries and dynamically
linked subprograms that the work is specifically designed to require,
such as by intimate data communication or control flow between those
subprograms and other parts of the work.

  The Corresponding Source need not include anything that users
can regenerate automatically from other parts of the Corresponding
Source.

  The Corresponding Source for a work in source code form is that
same work.

  2. Basic Permissions.

  All rights granted under this License are granted for the term of
copyright on the Program, and are irrevocable provided the stated
conditions are met.  This License explicitly affirms your unlimited
permission to run the unmodified Program.  The output from running a
covered work is covered by this License only if the output, given its
content, constitutes a covered work.  This License acknowledges your
rights of fair use or other equivalent, as provided by copyright law.

  You may make, run and propagate covered works that you do not
convey, without conditions so long as your license otherwise remains
in force.  You may convey covered works to others for the sole purpose
of having them make modifications exclusively for you, or provide you
with facilities for running those works, provided that you comply with
the terms of this License in conveying all material for which you do
not control copyright.  Those thus making or running the covered works
for you must do so exclusively on your behalf, under your direction
and control, on terms that prohibit them from making any copies of
your copyrighted material outside their relationship with you.

  Conveying under any other circumstances is permitted solely under
the conditions stated below.  Sublicensing is not allowed; section 10
makes it unnecessary.

  3. Protecting Users' Legal Rights From Anti-Circumvention Law.

  No covered work shall be deemed part of an effective technological
measure under any applicable law fulfilling obligations under article
11 of the WIPO copyright treaty adopted on 20 December 1996, or
similar laws prohibiting or restricting circumvention of such
measures.

  When you convey a covered work, you waive any legal power to forbid
circumvention of technological measures to the extent such circumvention
is effected by exercising rights under this License with respect to
the covered work, and you disclaim any intention to limit operation or
modification of the work as a means of enforcing, against the work's
users, your or third parties' legal rights to forbid circumvention of
technological measures.

  4. Conveying Verbatim Copies.

  You may convey verbatim copies of the Program's source code as you
receive it, in any medium, provided that you conspicuously and
appropriately publish on each copy an appropriate copyright notice;
keep intact all notices stating that this License and any
non-permissive terms added in accord with section 7 apply to the code;
keep intact all notices of the absence of any warranty; and give all
recipients a copy of this License along with the Program.

  You may charge any price or no price for each copy that you convey,
and you may offer support or warranty protection for a fee.

  5. Conveying Modified Source Versions.

  You may convey a work based on the Program, or the modifications to
produce it from the Program, in the form of source code under the
terms of section 4, provided that you also meet all of these conditions:

    a) The work must carry prominent notices stating that you modified
    it, and giving a relevant date.

    b) The work must carry prominent notices stating that it is
    released under this License and any conditions added under section
    7.  This requirement modifies the requirement in section 4 to
    "keep intact all notices".

    c) You must license the entire work, as a whole, under this
    License to anyone who comes into possession of a copy.  This
    License will therefore apply, along with any applicable section 7
    additional terms, to the whole of the work, and all its parts,
    regardless of how they are packaged.  This License gives no
    permission to license the work in any other way, but it does not
    invalidate such permission if you have separately received it.

    d) If the work has interactive user interfaces, each must display
    Appropriate Legal Notices; however, if the Program has interactive
    interfaces that do not display Appropriate Legal Notices, your
    work need not make them do so.

  A compilation of a covered work with other separate and independent
works, which are not by their nature extensions of the covered work,
and which are not combined with it such as to form a larger program,
in or on a volume of a storage or distribution medium, is called an
"aggregate" if the compilation and its resulting copyright are not
used to limit the access or legal rights of the compilation's users
beyond what the individual works permit.  Inclusion of a covered work
in an aggregate does not cause this License to apply to the other
parts of the aggregate.

  6. Conveying Non-Source Forms.

  You may convey a covered work in object code form under the terms
of sections 4 and 5, provided that you also convey the
machine-readable Corresponding Source under the terms of this License,
in one of these ways:

    a) Convey the object code in, or embodied in, a physical product
    (including a physical distribution medium), accompanied by the
    Corresponding Source fixed on a durable physical medium
    customarily used for software interchange.

    b) Convey the object code in, or embodied in, a physical product
    (including a physical distribution medium), accompanied by a
    written offer, valid for at least three years and valid for as
    long as you offer spare parts or customer support for that product
    model, to give anyone who possesses the object code either (1) a
    copy of the Corresponding Source for all the software in the
    product that is covered by this License, on a durable physical
    medium customarily used for software interchange, for a price no
    more than your reasonable cost of physically performing this
    conveying of source, or (2) access to copy the
    Corresponding Source from a network server at no charge.

    c) Convey individual copies of the object code with a copy of the
    written offer to provide the Corresponding Source.  This
    alternative is allowed only occasionally and noncommercially, and
    only if you received the object code with such an offer, in accord
    with subsection 6b.

    d) Convey the object code by offering access from a designated
    place (gratis or for a charge), and offer equivalent access to the
    Corresponding Source in the same way through the same place at no
    further charge.  You need not require recipients to copy the
    Corresponding Source along with the object code.  If the place to
    copy the object code is a network server, the Corresponding Source
    may be on a different server (operated by you or a third party)
    that supports equivalent copying facilities, provided you maintain
    clear directions next to the object code saying where to find the
    Corresponding Source.  Regardless of what server hosts the
    Corresponding Source, you remain obligated to ensure that it is
    available for as long as needed to satisfy these requirements.

    e) Convey the object code using peer-to-peer transmission, provided
    you inform other peers where the object code and Corresponding
    Source of the work are being offered to the general public at no
    charge under subsection 6d.

  A separable portion of the object code, whose source code is excluded
from the Corresponding Source as a System Library, need not be
included in conveying the object code work.

  A "User Product" is either (1) a "consumer product", which means any
tangible personal property which is normally used for personal, family,
or household purposes, or (2) anything designed or sold for incorporation
into a dwelling.  In determining whether a product is a consumer product,
doubtful cases shall be resolved in favor of coverage.  For a particular
product received by a particular user, "normally used" refers to a
typical or common use of that class of product, regardless of the status
of the particular user or of the way in which the particular user
actually uses, or expects or is expected to use, the product.  A product
is a consumer product regardless of whether the product has substantial
commercial, industrial or non-consumer uses, unless such uses represent
the only significant mode of use of the product.

  "Installation Information" for a User Product means any methods,
procedures, authorization keys, or other information required to install
and execute modified versions of a covered work in that User Product from
a modified version of its Corresponding Source.  The information must
suffice to ensure that the continued functioning of the modified object
code is in no case prevented or interfered with solely because
modification has been made.

  If you convey an object code work under this section in, or with, or
specifically for use in, a User Product, and the conveying occurs as
part of a transaction in which the right of possession and use of the
User Product is transferred to the recipient in perpetuity or for a
fixed term (regardless of how the transaction is characterized), the
Corresponding Source conveyed under this section must be accompanied
by the Installation Information.  But this requirement does not apply
if neither you nor any third party retains the ability to install
modified object code on the User Product (for example, the work has
been installed in ROM).

  The requirement to provide Installation Information does not include a
requirement to continue to provide support service, warranty, or updates
for a work that has been modified or installed by the recipient, or for
the User Product in which it has been modified or installed.  Access to a
network may be denied when the modification itself materially and
adversely affects the operation of the network or violates the rules and
protocols for communication across the network.

  Corresponding Source conveyed, and Installation Information provided,
in accord with this section must be in a format that is publicly
documented (and with an implementation available to the public in
source code form), and must require no special password or key for
unpacking, reading or copying.

  7. Additional Terms.

  "Additional permissions" are terms that supplement the terms of this
License by making exceptions from one or more of its conditions.
Additional permissions that are applicable to the entire Program shall
be treated as though they were included in this License, to the extent
that they are valid under applicable law.  If additional permissions
apply only to part of the Program, that part may be used separately
under those permissions, but the entire Program remains governed by
this License without regard to the additional permissions.

  When you convey a copy of a covered work, you may at your option
remove any additional permissions from that copy, or from any part of
it.  (Additional permissions may be written to require their own
removal in certain cases when you modify the work.)  You may place
additional permissions on material, added by you to a covered work,
for which you have or can give appropriate copyright permission.

  Notwithstanding any other provision of this License, for material you
add to a covered work, you may (if authorized by the copyright holders of
that material) supplement the terms of this License with terms:

    a) Disclaiming warranty or limiting liability differently from the
    terms of sections 15 and 16 of this License; or

    b) Requiring preservation of specified reasonable legal notices or
    author attributions in that material or in the Appropriate Legal
    Notices displayed by works containing it; or

    c) Prohibiting misrepresentation of the origin of that material, or
    requiring that modified versions of such material be marked in
    reasonable ways as different from the original version; or

    d) Limiting the use for publicity purposes of names of licensors or
    authors of the material; or

    e) Declining to grant rights under trademark law for use of some
    trade names, trademarks, or service marks; or

    f) Requiring indemnification of licensors and authors of that
    material by anyone who conveys the material (or modified versions of
    it) with contractual assumptions of liability to the recipient, for
    any liability that these contractual assumptions directly impose on
    those licensors and authors.

  All other non-permissive additional terms are considered "further
restrictions" within the meaning of section 10.  If the Program as you
received it, or any part of it, contains a notice stating that it is
governed by this License along with a term that is a further
restriction, you may remove that term.  If a license document contains
a further restriction but permits relicensing or conveying under this
License, you may add to a covered work material governed by the terms
of that license document, provided that the further restriction does
not survive such relicensing or conveying.

  If you add terms to a covered work in accord with this section, you
must place, in the relevant source files, a statement of the
additional terms that apply to those files, or a notice indicating
where to find the applicable terms.

  Additional terms, permissive or non-permissive, may be stated in the
form of a separately written license, or stated as exceptions;
the above requirements apply either way.

  8. Termination.

  You may not propagate or modify a covered work except as expressly
provided under this License.  Any attempt otherwise to propagate or
modify it is void, and will automatically terminate your rights under
this License (including any patent licenses granted under the third
paragraph of section 11).

  However, if you cease all violation of this License, then your
license from a particular copyright holder is reinstated (a)
provisionally, unless and until the copyright holder explicitly and
finally terminates your license, and (b) permanently, if the copyright
holder fails to notify you of the violation by some reasonable means
prior to 60 days after the cessation.

  Moreover, your license from a particular copyright holder is
reinstated permanently if the copyright holder notifies you of the
violation by some reasonable means, this is the first time you have
received notice of violation of this License (for any work) from that
copyright holder, and you cure the violation prior to 30 days after
your receipt of the notice.

  Termination of your rights under this section does not terminate the
licenses of parties who have received copies or rights from you under
this License.  If your rights have been terminated and not permanently
reinstated, you do not qualify to receive new licenses for the same
material under section 10.

  9. Acceptance Not Required for Having Copies.

  You are not required to accept this License in order to receive or
run a copy of the Program.  Ancillary propagation of a covered work
occurring solely as a consequence of using peer-to-peer transmission
to receive a copy likewise does not require acceptance.  However,
nothing other than this License grants you permission to propagate or
modify any covered work.  These actions infringe copyright if you do
not accept this License.  Therefore, by modifying or propagating a
covered work, you indicate your acceptance of this License to do so.

  10. Automatic Licensing of Downstream Recipients.

  Each time you convey a covered work, the recipient automatically
receives a license from the original licensors, to run, modify and
propagate that work, subject to this License.  You are not responsible
for enforcing compliance by third parties with this License.

  An "entity transaction" is a transaction transferring control of an
organization, or substantially all assets of one, or subdividing an
organization, or merging organizations.  If propagation of a covered
work results from an entity transaction, each party to that
transaction who receives a copy of the work also receives whatever
licenses to the work the party's predecessor in interest had or could
give under the previous paragraph, plus a right to possession of the
Corresponding Source of the work from the predecessor in interest, if
the predecessor has it or can get it with reasonable efforts.

  You may not impose any further restrictions on the exercise of the
rights granted or affirmed under this License.  For example, you may
not impose a license fee, royalty, or other charge for exercise of
rights granted under this License, and you may not initiate litigation
(including a cross-claim or counterclaim in a lawsuit) alleging that
any patent claim is infringed by making, using, selling, offering for
sale, or importing the Program or any portion of it.

  11. Patents.

  A "contributor" is a copyright holder who authorizes use under this
License of the Program or a work on which the Program is based.  The
work thus licensed is called the contributor's "contributor version".

  A contributor's "essential patent claims" are all patent claims
owned or controlled by the contributor, whether already acquired or
hereafter acquired, that would be infringed by some manner, permitted
by this License, of making, using, or selling its contributor version,
but do not include claims that would be infringed only as a
consequence of further modification of the contributor version.  For
purposes of this definition, "control" includes the right to grant
patent sublicenses in a manner consistent with the requirements of
this License.

  Each contributor grants you a non-exclusive, worldwide, royalty-free
patent license under the contributor's essential patent claims, to
make, use, sell, offer for sale, import and otherwise run, modify and
propagate the contents of its contributor version.

  In the following three paragraphs, a "patent license" is any express
agreement or commitment, however denominated, not to enforce a patent
(such as an express permission to practice a patent or covenant not to
sue for patent infringement).  To "grant" such a patent license to a
party means to make such an agreement or commitment not to enforce a
patent against the party.

  If you convey a covered work, knowingly relying on a patent license,
and the Corresponding Source of the work is not available for anyone
to copy, free of charge and under the terms of this License, through a
publicly available network server or other readily accessible means,
then you must either (1) cause the Corresponding Source to be so
available, or (2) arrange to deprive yourself of the benefit of the
patent license for this particular work, or (3) arrange, in a manner
consistent with the requirements of this License, to extend the patent
license to downstream recipients.  "Knowingly relying" means you have
actual knowledge that, but for the patent license, your conveying the
covered work in a country, or your recipient's use of the covered work
in a country, would infringe one or more identifiable patents in that
country that you have reason to believe are valid.

  If, pursuant to or in connection with a single transaction or
arrangement, you convey, or propagate by procuring conveyance of, a
covered work, and grant a patent license to some of the parties
receiving the covered work authorizing them to use, propagate, modify
or convey a specific copy of the covered work, then the patent license
you grant is automatically extended to all recipients of the covered
work and works based on it.

  A patent license is "discriminatory" if it does not include within
the scope of its coverage, prohibits the exercise of, or is
conditioned on the non-exercise of one or more of the rights that are
specifically granted under this License.  You may not convey a covered
work if you are a party to an arrangement with a third party that is
in the business of distributing software, under which you make payment
to the third party based on the extent of your activity of conveying
the work, and under which the third party grants, to any of the
parties who would receive the covered work from you, a discriminatory
patent license (a) in connection with copies of the covered work
conveyed by you (or copies made from those copies), or (b) primarily
for and in connection with specific products or compilations that
contain the covered work, unless you entered into that arrangement,
or that patent license was granted, prior to 28 March 2007.

  Nothing in this License shall be construed as excluding or limiting
any implied license or other defenses to infringement that may
otherwise be available to you under applicable patent law.

  12. No Surrender of Others' Freedom.

  If conditions are imposed on you (whether by court order, agreement or
otherwise) that contradict the conditions of this License, they do not
excuse you from the conditions of this License.  If you cannot convey a
covered work so as to satisfy simultaneously your obligations under this
License and any other pertinent obligations, then as a consequence you may
not convey it at all.  For example, if you agree to terms that obligate you
to collect a royalty for further conveying from those to whom you convey
the Program, the only way you could satisfy both those terms and this
License would be to refrain entirely from conveying the Program.

  13. Use with the GNU Affero General Public License.

  Notwithstanding any other provision of this License, you have
permission to link or combine any covered work with a work licensed
under version 3 of the GNU Affero General Public License into a single
combined work, and to convey the resulting work.  The terms of this
License will continue to apply to the part which is the covered work,
but the special requirements of the GNU Affero General Public License,
section 13, concerning interaction through a network will apply to the
combination as such.

  14. Revised Versions of this License.

  The Free Software Foundation may publish revised and/or new versions of
the GNU General Public License from time to time.  Such new versions will
be similar in spirit to the present version, but may differ in detail to
address new problems or concerns.

  Each version is given a distinguishing version number.  If the
Program specifies that a certain numbered version of the GNU General
Public License "or any later version" applies to it, you have the
option of following the terms and conditions either of that numbered
version or of any later version published by the Free Software
Foundation.  If the Program does not specify a version number of the
GNU General Public License, you may choose any version ever published
by the Free Software Foundation.

  If the Program specifies that a proxy can decide which future
versions of the GNU General Public License can be used, that proxy's
public statement of acceptance of a version permanently authorizes you
to choose that version for the Program.

  Later license versions may give you additional or different
permissions.  However, no additional obligations are imposed on any
author or copyright holder as a result of your choosing to follow a
later version.

  15. Disclaimer of Warranty.

  THERE IS NO WARRANTY FOR THE PROGRAM, TO THE EXTENT PERMITTED BY
APPLICABLE LAW.  EXCEPT WHEN OTHERWISE STATED IN WRITING THE COPYRIGHT
HOLDERS AND/OR OTHER PARTIES PROVIDE THE PROGRAM "AS IS" WITHOUT WARRANTY
OF ANY KIND, EITHER EXPRESSED OR IMPLIED, INCLUDING, BUT NOT LIMITED TO,
THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
PURPOSE.  THE ENTIRE RISK AS TO THE QUALITY AND PERFORMANCE OF THE PROGRAM
IS WITH YOU.  SHOULD THE PROGRAM PROVE DEFECTIVE, YOU ASSUME THE COST OF
ALL NECESSARY SERVICING, REPAIR OR CORRECTION.

  16. Limitation of Liability.

  IN NO EVENT UNLESS REQUIRED BY APPLICABLE LAW OR AGREED TO IN WRITING
WILL ANY COPYRIGHT HOLDER, OR ANY OTHER PARTY WHO MODIFIES AND/OR CONVEYS
THE PROGRAM AS PERMITTED ABOVE, BE LIABLE TO YOU FOR DAMAGES, INCLUDING ANY
GENERAL, SPECIAL, INCIDENTAL OR CONSEQUENTIAL DAMAGES ARISING OUT OF THE
USE OR INABILITY TO USE THE PROGRAM (INCLUDING BUT NOT LIMITED TO LOSS OF
DATA OR DATA BEING RENDERED INACCURATE OR LOSSES SUSTAINED BY YOU OR THIRD
PARTIES OR A FAILURE OF THE PROGRAM TO OPERATE WITH ANY OTHER PROGRAMS),
EVEN IF SUCH HOLDER OR OTHER PARTY HAS BEEN ADVISED OF THE POSSIBILITY OF
SUCH DAMAGES.

  17. Interpretation of Sections 15 and 16.

  If the disclaimer of warranty and limitation of liability provided
above cannot be given local legal effect according to their terms,
reviewing courts shall apply local law that most closely approximates
an absolute waiver of all civil liability in connection with the
Program, unless a warranty or assumption of liability accompanies a
copy of the Program in return for a fee.

                     END OF TERMS AND CONDITIONS

            How to Apply These Terms to Your New Programs

  If you develop a new program, and you want it to be of the greatest
possible use to the public, the best way to achieve this is to make it
free software which everyone can redistribute and change under these terms.

  To do so, attach the following notices to the program.  It is safest
to attach them to the start of each source file to most effectively
state the exclusion of warranty; and each file should have at least
the "copyright" line and a pointer to where the full notice is found.

    <one line to give the program's name and a brief idea of what it does.>
    Copyright (C) <year>  <name of author>

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, see <http://www.gnu.org/licenses/>.

Also add information on how to contact you by electronic and paper mail.

  If the program does terminal interaction, make it output a short
notice like this when it starts in an interactive mode:

    <program>  Copyright (C) <year>  <name of author>
    This program comes with ABSOLUTELY NO WARRANTY; for details type `show w'.
    This is free software, and you are welcome to redistribute it
    under certain conditions; type `show c' for details.

The hypothetical commands `show w' and `show c' should show the appropriate
parts of the General Public License.  Of course, your program's commands
might be different; for a GUI interface, you would use an "about box".

  You should also get your employer (if you work as a programmer) or school,
if any, to sign a "copyright disclaimer" for the program, if necessary.
For more information on this, and how to apply and follow the GNU GPL, see
<http://www.gnu.org/licenses/>.

  The GNU General Public License does not permit incorporating your program
into proprietary programs.  If your program is a subroutine library, you
may consider it more useful to permit linking proprietary applications with
the library.  If this is what you want to do, use the GNU Lesser General
Public License instead of this License.  But first, please read
<http://www.gnu.org/philosophy/why-not-lgpl.html>.
~~~~~

## package-lock.json

~~~~~text
{
  "name": "repsachess",
  "version": "0.2.5",
  "lockfileVersion": 3,
  "requires": true,
  "packages": {
    "": {
      "name": "repsachess",
      "version": "0.2.5",
      "hasInstallScript": true,
      "license": "GPL-3.0",
      "devDependencies": {
        "chess.js": "^1.4.0",
        "electron": "^45.6.1",
        "electron-builder": "^26.18.0",
        "playwright": "^1.65.2",
        "stockfish": "^19.0.1",
        "vite": "^8.4.1"
      },
      "engines": {
        "node": ">=22.12.0"
      }
    },
    "node_modules/@electron-internal/extract-zip": {
      "version": "1.0.11",
      "resolved": "https://registry.npmjs.org/@electron-internal/extract-zip/-/extract-zip-1.0.11.tgz",
      "integrity": "sha512-CJnEAEpghOV29cBCQCLUptZOwW4ttzFuSvGsRHwSbbSb03C/mo5crmt8Q3dpS1AC2L/KtYS3I1R+DSAHaUzZjA==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=22.12.0"
      }
    },
    "node_modules/@electron/asar": {
      "version": "3.4.1",
      "resolved": "https://registry.npmjs.org/@electron/asar/-/asar-3.4.1.tgz",
      "integrity": "sha512-i4/rNPRS84t0vSRa2HorerGRXWyF4vThfHesw0dmcWHp+cspK743UanA0suA5Q5y8kzY2y6YKrvbIUn69BCAiA==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "commander": "^5.0.0",
        "glob": "^7.1.6",
        "minimatch": "^3.0.4"
      },
      "bin": {
        "asar": "bin/asar.js"
      },
      "engines": {
        "node": ">=10.12.0"
      }
    },
    "node_modules/@electron/asar/node_modules/balanced-match": {
      "version": "1.0.2",
      "resolved": "https://registry.npmjs.org/balanced-match/-/balanced-match-1.0.2.tgz",
      "integrity": "sha512-3oSeUO0TMV67hN1AmbXsK4yaqU7tjiHlbxRDZOpH0KW9+CeX4bRAaX0Anxt0tx2MrpRpWwQaPwIlISEJhYU5Pw==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/@electron/asar/node_modules/brace-expansion": {
      "version": "1.1.22",
      "resolved": "https://registry.npmjs.org/brace-expansion/-/brace-expansion-1.1.22.tgz",
      "integrity": "sha512-CKLDTuSsN0+r1ThM0WkzzBI7dnPI6xEGfa/JnVYIK9JNBA1N1NyPwXVHor//NKD/y3sDxp764sZdLhFK7pH8XQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "balanced-match": "^1.0.0",
        "concat-map": "0.0.1"
      }
    },
    "node_modules/@electron/asar/node_modules/minimatch": {
      "version": "3.1.5",
      "resolved": "https://registry.npmjs.org/minimatch/-/minimatch-3.1.5.tgz",
      "integrity": "sha512-VgjWUsnnT6n+NUk6eZq77zeFdpW2LWDzP6zFGrCbHXiYNul5Dzqk2HHQ5uFH2DNW5Xbp8+jVzaeNt94ssEEl4w==",
      "dev": true,
      "license": "ISC",
      "dependencies": {
        "brace-expansion": "^1.1.7"
      },
      "engines": {
        "node": "*"
      }
    },
    "node_modules/@electron/fuses": {
      "version": "1.8.0",
      "resolved": "https://registry.npmjs.org/@electron/fuses/-/fuses-1.8.0.tgz",
      "integrity": "sha512-zx0EIq78WlY/lBb1uXlziZmDZI4ubcCXIMJ4uGjXzZW0nS19TjSPeXPAjzzTmKQlJUZm0SbmZhPKP7tuQ1SsEw==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "chalk": "^4.1.1",
        "fs-extra": "^9.0.1",
        "minimist": "^1.2.5"
      },
      "bin": {
        "electron-fuses": "dist/bin.js"
      }
    },
    "node_modules/@electron/fuses/node_modules/fs-extra": {
      "version": "9.1.0",
      "resolved": "https://registry.npmjs.org/fs-extra/-/fs-extra-9.1.0.tgz",
      "integrity": "sha512-hcg3ZmepS30/7BSFqRvoo3DOMQu7IjqxO5nCDt+zM9XWjb33Wg7ziNT+Qvqbuc3+gWpzO02JubVyk2G4Zvo1OQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "at-least-node": "^1.0.0",
        "graceful-fs": "^4.2.0",
        "jsonfile": "^6.0.1",
        "universalify": "^2.0.0"
      },
      "engines": {
        "node": ">=10"
      }
    },
    "node_modules/@electron/get": {
      "version": "5.1.0",
      "resolved": "https://registry.npmjs.org/@electron/get/-/get-5.1.0.tgz",
      "integrity": "sha512-3kSBtG8ObcTVfXanm5vVJ6UnBLEVmVsRk1M+vGqCuMBV+XLCbJYuWQful+yIy0GQDsSlK0kHEriEHn7SPk4EnA==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "debug": "^4.1.1",
        "env-paths": "^3.0.0",
        "graceful-fs": "^4.2.11",
        "progress": "^2.0.3",
        "semver": "^7.6.3",
        "sumchecker": "^3.0.1"
      },
      "engines": {
        "node": ">=22.12.0"
      },
      "optionalDependencies": {
        "undici": "^7.24.4"
      }
    },
    "node_modules/@electron/notarize": {
      "version": "2.5.0",
      "resolved": "https://registry.npmjs.org/@electron/notarize/-/notarize-2.5.0.tgz",
      "integrity": "sha512-jNT8nwH1f9X5GEITXaQ8IF/KdskvIkOFfB2CvwumsveVidzpSc+mvhhTMdAGSYF3O+Nq49lJ7y+ssODRXu06+A==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "debug": "^4.1.1",
        "fs-extra": "^9.0.1",
        "promise-retry": "^2.0.1"
      },
      "engines": {
        "node": ">= 10.0.0"
      }
    },
    "node_modules/@electron/notarize/node_modules/fs-extra": {
      "version": "9.1.0",
      "resolved": "https://registry.npmjs.org/fs-extra/-/fs-extra-9.1.0.tgz",
      "integrity": "sha512-hcg3ZmepS30/7BSFqRvoo3DOMQu7IjqxO5nCDt+zM9XWjb33Wg7ziNT+Qvqbuc3+gWpzO02JubVyk2G4Zvo1OQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "at-least-node": "^1.0.0",
        "graceful-fs": "^4.2.0",
        "jsonfile": "^6.0.1",
        "universalify": "^2.0.0"
      },
      "engines": {
        "node": ">=10"
      }
    },
    "node_modules/@electron/osx-sign": {
      "version": "1.3.3",
      "resolved": "https://registry.npmjs.org/@electron/osx-sign/-/osx-sign-1.3.3.tgz",
      "integrity": "sha512-KZ8mhXvWv2rIEgMbWZ4y33bDHyUKMXnx4M0sTyPNK/vcB81ImdeY9Ggdqy0SWbMDgmbqyQ+phgejh6V3R2QuSg==",
      "dev": true,
      "license": "BSD-2-Clause",
      "dependencies": {
        "compare-version": "^0.1.2",
        "debug": "^4.3.4",
        "fs-extra": "^10.0.0",
        "isbinaryfile": "^4.0.8",
        "minimist": "^1.2.6",
        "plist": "^3.0.5"
      },
      "bin": {
        "electron-osx-flat": "bin/electron-osx-flat.js",
        "electron-osx-sign": "bin/electron-osx-sign.js"
      },
      "engines": {
        "node": ">=12.0.0"
      }
    },
    "node_modules/@electron/osx-sign/node_modules/isbinaryfile": {
      "version": "4.0.10",
      "resolved": "https://registry.npmjs.org/isbinaryfile/-/isbinaryfile-4.0.10.tgz",
      "integrity": "sha512-iHrqe5shvBUcFbmZq9zOQHBoeOhZJu6RQGrDpBgenUm/Am+F3JM2MgQj+rK3Z601fzrL5gLZWtAPH2OBaSVcyw==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">= 8.0.0"
      },
      "funding": {
        "url": "https://github.com/sponsors/gjtorikian/"
      }
    },
    "node_modules/@electron/rebuild": {
      "version": "4.2.1",
      "resolved": "https://registry.npmjs.org/@electron/rebuild/-/rebuild-4.2.1.tgz",
      "integrity": "sha512-IS4pG3BysRrCLJ8xTAfvg+IQDbiUoAzdJy2SfjcYKnLDy5DpCdjnPdhS5Zf5UMfrkB24xu0KC+TqcOxg+eG+6w==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "@malept/cross-spawn-promise": "^2.0.0",
        "debug": "^4.1.1",
        "node-abi": "^4.2.0",
        "node-api-version": "^0.2.1",
        "node-gyp": "^12.2.0",
        "read-binary-file-arch": "^1.0.6"
      },
      "bin": {
        "electron-rebuild": "lib/cli.js"
      },
      "engines": {
        "node": ">=22.12.0"
      }
    },
    "node_modules/@electron/universal": {
      "version": "2.0.3",
      "resolved": "https://registry.npmjs.org/@electron/universal/-/universal-2.0.3.tgz",
      "integrity": "sha512-Wn9sPYIVFRFl5HmwMJkARCCf7rqK/EurkfQ/rJZ14mHP3iYTjZSIOSVonEAnhWeAXwtw7zOekGRlc6yTtZ0t+g==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "@electron/asar": "^3.3.1",
        "@malept/cross-spawn-promise": "^2.0.0",
        "debug": "^4.3.1",
        "dir-compare": "^4.2.0",
        "fs-extra": "^11.1.1",
        "minimatch": "^9.0.3",
        "plist": "^3.1.0"
      },
      "engines": {
        "node": ">=16.4"
      }
    },
    "node_modules/@electron/universal/node_modules/balanced-match": {
      "version": "1.0.2",
      "resolved": "https://registry.npmjs.org/balanced-match/-/balanced-match-1.0.2.tgz",
      "integrity": "sha512-3oSeUO0TMV67hN1AmbXsK4yaqU7tjiHlbxRDZOpH0KW9+CeX4bRAaX0Anxt0tx2MrpRpWwQaPwIlISEJhYU5Pw==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/@electron/universal/node_modules/brace-expansion": {
      "version": "2.1.8",
      "resolved": "https://registry.npmjs.org/brace-expansion/-/brace-expansion-2.1.8.tgz",
      "integrity": "sha512-BnlDzDYQoplTsZSvPi86CNzmbcb07X8ufR8fk1zivaiEJlXJkiq1MQyDCVmlWcsWbj6aWXqHnrwwevbrm/Saig==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "balanced-match": "^1.0.0"
      }
    },
    "node_modules/@electron/universal/node_modules/fs-extra": {
      "version": "11.4.1",
      "resolved": "https://registry.npmjs.org/fs-extra/-/fs-extra-11.4.1.tgz",
      "integrity": "sha512-KYAb4c9BJQI6QqGKthV68OHe0badztdXJWKo0WtBA9IuCFPTKvE5ZdUBglP833aMjhaSPNO4A5j/EkzZtGlKjA==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "graceful-fs": "^4.2.0",
        "jsonfile": "^6.0.1",
        "universalify": "^2.0.0"
      },
      "engines": {
        "node": ">=14.14"
      }
    },
    "node_modules/@electron/universal/node_modules/minimatch": {
      "version": "9.0.9",
      "resolved": "https://registry.npmjs.org/minimatch/-/minimatch-9.0.9.tgz",
      "integrity": "sha512-OBwBN9AL4dqmETlpS2zasx+vTeWclWzkblfZk7KTA5j3jeOONz/tRCnZomUyvNg83wL5Zv9Ss6HMJXAgL8R2Yg==",
      "dev": true,
      "license": "ISC",
      "dependencies": {
        "brace-expansion": "^2.0.2"
      },
      "engines": {
        "node": ">=16 || 14 >=14.17"
      },
      "funding": {
        "url": "https://github.com/sponsors/isaacs"
      }
    },
    "node_modules/@electron/windows-sign": {
      "version": "1.2.2",
      "resolved": "https://registry.npmjs.org/@electron/windows-sign/-/windows-sign-1.2.2.tgz",
      "integrity": "sha512-dfZeox66AvdPtb2lD8OsIIQh12Tp0GNCRUDfBHIKGpbmopZto2/A8nSpYYLoedPIHpqkeblZ/k8OV0Gy7PYuyQ==",
      "dev": true,
      "license": "BSD-2-Clause",
      "optional": true,
      "peer": true,
      "dependencies": {
        "cross-dirname": "^0.1.0",
        "debug": "^4.3.4",
        "fs-extra": "^11.1.1",
        "minimist": "^1.2.8",
        "postject": "^1.0.0-alpha.6"
      },
      "bin": {
        "electron-windows-sign": "bin/electron-windows-sign.js"
      },
      "engines": {
        "node": ">=14.14"
      }
    },
    "node_modules/@electron/windows-sign/node_modules/fs-extra": {
      "version": "11.4.1",
      "resolved": "https://registry.npmjs.org/fs-extra/-/fs-extra-11.4.1.tgz",
      "integrity": "sha512-KYAb4c9BJQI6QqGKthV68OHe0badztdXJWKo0WtBA9IuCFPTKvE5ZdUBglP833aMjhaSPNO4A5j/EkzZtGlKjA==",
      "dev": true,
      "license": "MIT",
      "optional": true,
      "peer": true,
      "dependencies": {
        "graceful-fs": "^4.2.0",
        "jsonfile": "^6.0.1",
        "universalify": "^2.0.0"
      },
      "engines": {
        "node": ">=14.14"
      }
    },
    "node_modules/@malept/cross-spawn-promise": {
      "version": "2.0.0",
      "resolved": "https://registry.npmjs.org/@malept/cross-spawn-promise/-/cross-spawn-promise-2.0.0.tgz",
      "integrity": "sha512-1DpKU0Z5ThltBwjNySMC14g0CkbyhCaz9FkhxqNsZI6uAPJXFS8cMXlBKo26FJ8ZuW6S9GCMcR9IO5k2X5/9Fg==",
      "dev": true,
      "funding": [
        {
          "type": "individual",
          "url": "https://github.com/sponsors/malept"
        },
        {
          "type": "tidelift",
          "url": "https://tidelift.com/subscription/pkg/npm-.malept-cross-spawn-promise?utm_medium=referral&utm_source=npm_fund"
        }
      ],
      "license": "Apache-2.0",
      "dependencies": {
        "cross-spawn": "^7.0.1"
      },
      "engines": {
        "node": ">= 12.13.0"
      }
    },
    "node_modules/@malept/flatpak-bundler": {
      "version": "0.4.0",
      "resolved": "https://registry.npmjs.org/@malept/flatpak-bundler/-/flatpak-bundler-0.4.0.tgz",
      "integrity": "sha512-9QOtNffcOF/c1seMCDnjckb3R9WHcG34tky+FHpNKKCW0wc/scYLwMtO+ptyGUfMW0/b/n4qRiALlaFHc9Oj7Q==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "debug": "^4.1.1",
        "fs-extra": "^9.0.0",
        "lodash": "^4.17.15",
        "tmp-promise": "^3.0.2"
      },
      "engines": {
        "node": ">= 10.0.0"
      }
    },
    "node_modules/@malept/flatpak-bundler/node_modules/fs-extra": {
      "version": "9.1.0",
      "resolved": "https://registry.npmjs.org/fs-extra/-/fs-extra-9.1.0.tgz",
      "integrity": "sha512-hcg3ZmepS30/7BSFqRvoo3DOMQu7IjqxO5nCDt+zM9XWjb33Wg7ziNT+Qvqbuc3+gWpzO02JubVyk2G4Zvo1OQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "at-least-node": "^1.0.0",
        "graceful-fs": "^4.2.0",
        "jsonfile": "^6.0.1",
        "universalify": "^2.0.0"
      },
      "engines": {
        "node": ">=10"
      }
    },
    "node_modules/@noble/hashes": {
      "version": "1.8.0",
      "resolved": "https://registry.npmjs.org/@noble/hashes/-/hashes-1.8.0.tgz",
      "integrity": "sha512-jCs9ldd7NwzpgXDIf6P3+NrHh9/sD6CQdxHyjQI+h/6rDNo88ypBxxz45UDuZHz9r3tNz7N/VInSVoVdtXEI4A==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": "^14.21.3 || >=16"
      },
      "funding": {
        "url": "https://paulmillr.com/funding/"
      }
    },
    "node_modules/@oxc-project/types": {
      "version": "0.160.0",
      "resolved": "https://registry.npmjs.org/@oxc-project/types/-/types-0.160.0.tgz",
      "integrity": "sha512-gw4k9syEmnckbOgw2A2FU1TBDdX9hfwV9jEn/uio65pguPzwWiXQS3OIJDMEhv9m06tj9XiEe6RoD0YA+LgreA==",
      "dev": true,
      "license": "MIT",
      "funding": {
        "url": "https://github.com/sponsors/oxc-project"
      }
    },
    "node_modules/@peculiar/asn1-schema": {
      "version": "2.11.1",
      "resolved": "https://registry.npmjs.org/@peculiar/asn1-schema/-/asn1-schema-2.11.1.tgz",
      "integrity": "sha512-jaU9OaCcbZUdyXx9hMETZB9xoNmxTGjOGFqd3cOwKFkpKnyKd9WxF3uqj4PvX4cyOMP9bSdHg5YyML2qtx/d/g==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "@peculiar/utils": "^2.0.2",
        "asn1js": "^3.0.10",
        "tslib": "^2.8.1"
      },
      "engines": {
        "node": ">=14"
      }
    },
    "node_modules/@peculiar/json-schema": {
      "version": "1.1.12",
      "resolved": "https://registry.npmjs.org/@peculiar/json-schema/-/json-schema-1.1.12.tgz",
      "integrity": "sha512-coUfuoMeIB7B8/NMekxaDzLhaYmp0HZNPEjYRm9goRou8UZIC3z21s0sL9AWoCw4EG876QyO3kYrc61WNF9B/w==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "tslib": "^2.0.0"
      },
      "engines": {
        "node": ">=8.0.0"
      }
    },
    "node_modules/@peculiar/utils": {
      "version": "2.0.3",
      "resolved": "https://registry.npmjs.org/@peculiar/utils/-/utils-2.0.3.tgz",
      "integrity": "sha512-+oL3HPFRIZ1St2K50lWCXiioIgSoxzz7R1J3uF6neO2yl1sgmpgY6XXJH4BdpoDkMWznQTeYF6oWNDZLCdQ4eQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "tslib": "^2.8.1"
      }
    },
    "node_modules/@peculiar/webcrypto": {
      "version": "1.7.2",
      "resolved": "https://registry.npmjs.org/@peculiar/webcrypto/-/webcrypto-1.7.2.tgz",
      "integrity": "sha512-ktTSACRJ5WdpfjHjFT2EWJQQPacGv1cPCDfEbdmpAHOxdFiYqPe4lfnXGA3D8Dg9/0kHPYSvyRlgujIOVlTdvQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "@peculiar/asn1-schema": "^2.7.0",
        "@peculiar/json-schema": "^1.1.12",
        "@peculiar/utils": "^2.0.2",
        "tslib": "^2.8.1",
        "webcrypto-core": "^1.9.2"
      },
      "engines": {
        "node": ">=14.18.0"
      }
    },
    "node_modules/@rolldown/binding-android-arm-eabi": {
      "version": "1.3.4",
      "resolved": "https://registry.npmjs.org/@rolldown/binding-android-arm-eabi/-/binding-android-arm-eabi-1.3.4.tgz",
      "integrity": "sha512-xCW8CkL/ualx/SbYqeG9iK87lJCZGDQ0soE+kaORJ0Bd+pHALyE4qK7BStmEAyYWLEzZ3/biSIpA6/7GDFvzIg==",
      "cpu": [
        "arm"
      ],
      "dev": true,
      "license": "MIT",
      "optional": true,
      "os": [
        "android"
      ],
      "engines": {
        "node": "^20.19.0 || >=22.12.0"
      }
    },
    "node_modules/@rolldown/binding-android-arm64": {
      "version": "1.3.4",
      "resolved": "https://registry.npmjs.org/@rolldown/binding-android-arm64/-/binding-android-arm64-1.3.4.tgz",
      "integrity": "sha512-5lifIO+b/prcM9sx/bkPN4w6UEToEfQ3gjhx0+0neuL+dkYskI792CfAq03T51jc8JFcaYXs2hi3l8RjiH/VWQ==",
      "cpu": [
        "arm64"
      ],
      "dev": true,
      "license": "MIT",
      "optional": true,
      "os": [
        "android"
      ],
      "engines": {
        "node": "^20.19.0 || >=22.12.0"
      }
    },
    "node_modules/@rolldown/binding-darwin-arm64": {
      "version": "1.3.4",
      "resolved": "https://registry.npmjs.org/@rolldown/binding-darwin-arm64/-/binding-darwin-arm64-1.3.4.tgz",
      "integrity": "sha512-RCgxTI4AJQxhVF//BI3ImQOsXTHrF4Eg+f99jBy8WoETA2kSEGFxpnrVmW0leQq/2aBR4R5AC6csmy3rc66e3Q==",
      "cpu": [
        "arm64"
      ],
      "dev": true,
      "license": "MIT",
      "optional": true,
      "os": [
        "darwin"
      ],
      "engines": {
        "node": "^20.19.0 || >=22.12.0"
      }
    },
    "node_modules/@rolldown/binding-darwin-x64": {
      "version": "1.3.4",
      "resolved": "https://registry.npmjs.org/@rolldown/binding-darwin-x64/-/binding-darwin-x64-1.3.4.tgz",
      "integrity": "sha512-zNPJVVPUaDEj+L0lImoK3rFv2b+Z5gNijI6DWu/fcD3/1TfmRXKb9ZyxbSN+2AhlctqjbNzUvCsMa+EBhnEM4Q==",
      "cpu": [
        "x64"
      ],
      "dev": true,
      "license": "MIT",
      "optional": true,
      "os": [
        "darwin"
      ],
      "engines": {
        "node": "^20.19.0 || >=22.12.0"
      }
    },
    "node_modules/@rolldown/binding-freebsd-x64": {
      "version": "1.3.4",
      "resolved": "https://registry.npmjs.org/@rolldown/binding-freebsd-x64/-/binding-freebsd-x64-1.3.4.tgz",
      "integrity": "sha512-upP6g7ZIRy5by1RDQ/EphHIdJ5xK0eUD7sUgfZFWJ49s4XdbYsIvIlAPtrFpayR70Hhf9J22lb4Pm8/9FhrZmg==",
      "cpu": [
        "x64"
      ],
      "dev": true,
      "license": "MIT",
      "optional": true,
      "os": [
        "freebsd"
      ],
      "engines": {
        "node": "^20.19.0 || >=22.12.0"
      }
    },
    "node_modules/@rolldown/binding-linux-arm-gnueabihf": {
      "version": "1.3.4",
      "resolved": "https://registry.npmjs.org/@rolldown/binding-linux-arm-gnueabihf/-/binding-linux-arm-gnueabihf-1.3.4.tgz",
      "integrity": "sha512-SAX5C5+poMLCxu8dkPF6h5yst40rkzs+9Y3cbPn2OFSydmHjAEprrGi64zGgnYyPIVZfdGUFqJ2fJbfbnHI+mA==",
      "cpu": [
        "arm"
      ],
      "dev": true,
      "license": "MIT",
      "optional": true,
      "os": [
        "linux"
      ],
      "engines": {
        "node": "^20.19.0 || >=22.12.0"
      }
    },
    "node_modules/@rolldown/binding-linux-arm64-gnu": {
      "version": "1.3.4",
      "resolved": "https://registry.npmjs.org/@rolldown/binding-linux-arm64-gnu/-/binding-linux-arm64-gnu-1.3.4.tgz",
      "integrity": "sha512-nwHqdlRZS6GWBef3dG5/pMY6RNTBBUjj7s0Da+m6xsFpe7jx6IC46SLZcCu8f46JOfCovZmwnrz51EzGE+7Fyw==",
      "cpu": [
        "arm64"
      ],
      "dev": true,
      "license": "MIT",
      "optional": true,
      "os": [
        "linux"
      ],
      "engines": {
        "node": "^20.19.0 || >=22.12.0"
      }
    },
    "node_modules/@rolldown/binding-linux-arm64-musl": {
      "version": "1.3.4",
      "resolved": "https://registry.npmjs.org/@rolldown/binding-linux-arm64-musl/-/binding-linux-arm64-musl-1.3.4.tgz",
      "integrity": "sha512-Gr78X2ur/AgLCkmZgHffk/FerIX8S5zb/eII4bCcvJo0ANzeXhTShahdNbpnY6bpiszIAgIfiuKS9ziziWsamw==",
      "cpu": [
        "arm64"
      ],
      "dev": true,
      "license": "MIT",
      "optional": true,
      "os": [
        "linux"
      ],
      "engines": {
        "node": "^20.19.0 || >=22.12.0"
      }
    },
    "node_modules/@rolldown/binding-linux-ppc64-gnu": {
      "version": "1.3.4",
      "resolved": "https://registry.npmjs.org/@rolldown/binding-linux-ppc64-gnu/-/binding-linux-ppc64-gnu-1.3.4.tgz",
      "integrity": "sha512-o9Wcn8nWrsQasaBRYM4d//FwhlBsTJYWkPVlhlt6FwzpwEoovY4IopRZjk5Fq3+ntRuSDORJjF/nA8sFeF2q6w==",
      "cpu": [
        "ppc64"
      ],
      "dev": true,
      "license": "MIT",
      "optional": true,
      "os": [
        "linux"
      ],
      "engines": {
        "node": "^20.19.0 || >=22.12.0"
      }
    },
    "node_modules/@rolldown/binding-linux-s390x-gnu": {
      "version": "1.3.4",
      "resolved": "https://registry.npmjs.org/@rolldown/binding-linux-s390x-gnu/-/binding-linux-s390x-gnu-1.3.4.tgz",
      "integrity": "sha512-UDWu4jkVcx2kiBKm3Ec//4lVCbeTWj8gmJ9SyLWCdLWtTlyq7fQVeVV/14nXvRtSLErvJ2+yA/Ux5taS31Y17Q==",
      "cpu": [
        "s390x"
      ],
      "dev": true,
      "license": "MIT",
      "optional": true,
      "os": [
        "linux"
      ],
      "engines": {
        "node": "^20.19.0 || >=22.12.0"
      }
    },
    "node_modules/@rolldown/binding-linux-x64-gnu": {
      "version": "1.3.4",
      "resolved": "https://registry.npmjs.org/@rolldown/binding-linux-x64-gnu/-/binding-linux-x64-gnu-1.3.4.tgz",
      "integrity": "sha512-W9mGtTa0w4fWh8RLMNPyaEhhcuqUfO07Q4I1bBc4PDMNg7gQSw0yPQNQ3D0qwbkXwxbyL4YrIzc8n6k1vuFExQ==",
      "cpu": [
        "x64"
      ],
      "dev": true,
      "license": "MIT",
      "optional": true,
      "os": [
        "linux"
      ],
      "engines": {
        "node": "^20.19.0 || >=22.12.0"
      }
    },
    "node_modules/@rolldown/binding-linux-x64-musl": {
      "version": "1.3.4",
      "resolved": "https://registry.npmjs.org/@rolldown/binding-linux-x64-musl/-/binding-linux-x64-musl-1.3.4.tgz",
      "integrity": "sha512-8B+ofyQZ7/aCmkqnyMonPr5zKLqMVNczhRGFNtdIuItiwNn8iQWJawMq2E58r7bxD1XEbtRRsULY/eCWwZQ01Q==",
      "cpu": [
        "x64"
      ],
      "dev": true,
      "license": "MIT",
      "optional": true,
      "os": [
        "linux"
      ],
      "engines": {
        "node": "^20.19.0 || >=22.12.0"
      }
    },
    "node_modules/@rolldown/binding-openharmony-arm64": {
      "version": "1.3.4",
      "resolved": "https://registry.npmjs.org/@rolldown/binding-openharmony-arm64/-/binding-openharmony-arm64-1.3.4.tgz",
      "integrity": "sha512-TlD0FSZaC7o2B4NCe9V5N11ugTnhzTM9ksj4sgRLvrKosDzjEkvlsTX3ehkw4ZlPv8AADimZZTvJGEa16pfXug==",
      "cpu": [
        "arm64"
      ],
      "dev": true,
      "license": "MIT",
      "optional": true,
      "os": [
        "openharmony"
      ],
      "engines": {
        "node": "^20.19.0 || >=22.12.0"
      }
    },
    "node_modules/@rolldown/binding-wasm32-wasi": {
      "version": "1.3.4",
      "resolved": "https://registry.npmjs.org/@rolldown/binding-wasm32-wasi/-/binding-wasm32-wasi-1.3.4.tgz",
      "integrity": "sha512-jwO8P3o53ygo7b5061B7BeaJ1BGv3BKZ6jroFdw/01qWry7Z+qNBlDvulzbTle5s/A0Fc1FRgsTxrke9DvsSbA==",
      "cpu": [
        "wasm32"
      ],
      "dev": true,
      "license": "MIT",
      "optional": true,
      "dependencies": {
        "@oxc-project/types": "0.160.0"
      },
      "engines": {
        "node": "^20.19.0 || ^22.13.0 || >=23.5.0"
      }
    },
    "node_modules/@rolldown/binding-win32-arm64-msvc": {
      "version": "1.3.4",
      "resolved": "https://registry.npmjs.org/@rolldown/binding-win32-arm64-msvc/-/binding-win32-arm64-msvc-1.3.4.tgz",
      "integrity": "sha512-8adGMrNtrdzi2WD1ozhYapER59gD8Q/DV6SCKJlyG2HqULPdeQUBvMa33lTsiEYwIqTZUaIU2MmvPp5f1wbtXA==",
      "cpu": [
        "arm64"
      ],
      "dev": true,
      "license": "MIT",
      "optional": true,
      "os": [
        "win32"
      ],
      "engines": {
        "node": "^20.19.0 || >=22.12.0"
      }
    },
    "node_modules/@rolldown/binding-win32-x64-msvc": {
      "version": "1.3.4",
      "resolved": "https://registry.npmjs.org/@rolldown/binding-win32-x64-msvc/-/binding-win32-x64-msvc-1.3.4.tgz",
      "integrity": "sha512-rIMjtESdXJCIoOiUTroQ1Y1rjVDZkuUVRUxs3APX2vNv175D7TDWvzdELiIhzGq9cUNUFat+co+PTmPHPqSREg==",
      "cpu": [
        "x64"
      ],
      "dev": true,
      "license": "MIT",
      "optional": true,
      "os": [
        "win32"
      ],
      "engines": {
        "node": "^20.19.0 || >=22.12.0"
      }
    },
    "node_modules/@rolldown/pluginutils": {
      "version": "1.1.1",
      "resolved": "https://registry.npmjs.org/@rolldown/pluginutils/-/pluginutils-1.1.1.tgz",
      "integrity": "sha512-glFIJDvLNDtJhT9qrMFWLPbvS+skxgt4L0K8Ei2YtnhPysAJnsI7nyxSJxKj4ADeKX0OLjC4ntRkwpLOoS3rwA==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/@sindresorhus/is": {
      "version": "4.6.0",
      "resolved": "https://registry.npmjs.org/@sindresorhus/is/-/is-4.6.0.tgz",
      "integrity": "sha512-t09vSN3MdfsyCHoFcTRCH/iUtG7OJ0CsjzB8cjAmKc/va/kIgeDI/TxsigdncE/4be734m0cvIYwNaV4i2XqAw==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=10"
      },
      "funding": {
        "url": "https://github.com/sindresorhus/is?sponsor=1"
      }
    },
    "node_modules/@szmarczak/http-timer": {
      "version": "4.0.6",
      "resolved": "https://registry.npmjs.org/@szmarczak/http-timer/-/http-timer-4.0.6.tgz",
      "integrity": "sha512-4BAffykYOgO+5nzBWYwE3W90sBgLJoUPRWWcL8wlyiM8IB8ipJz3UMJ9KXQd1RKQXpKp8Tutn80HZtWsu2u76w==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "defer-to-connect": "^2.0.0"
      },
      "engines": {
        "node": ">=10"
      }
    },
    "node_modules/@types/cacheable-request": {
      "version": "6.0.3",
      "resolved": "https://registry.npmjs.org/@types/cacheable-request/-/cacheable-request-6.0.3.tgz",
      "integrity": "sha512-IQ3EbTzGxIigb1I3qPZc1rWJnH0BmSKv5QYTalEwweFvyBDLSAe24zP0le/hyi7ecGfZVlIVAg4BZqb8WBwKqw==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "@types/http-cache-semantics": "*",
        "@types/keyv": "^3.1.4",
        "@types/node": "*",
        "@types/responselike": "^1.0.0"
      }
    },
    "node_modules/@types/debug": {
      "version": "4.1.13",
      "resolved": "https://registry.npmjs.org/@types/debug/-/debug-4.1.13.tgz",
      "integrity": "sha512-KSVgmQmzMwPlmtljOomayoR89W4FynCAi3E8PPs7vmDVPe84hT+vGPKkJfThkmXs0x0jAaa9U8uW8bbfyS2fWw==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "@types/ms": "*"
      }
    },
    "node_modules/@types/fs-extra": {
      "version": "9.0.13",
      "resolved": "https://registry.npmjs.org/@types/fs-extra/-/fs-extra-9.0.13.tgz",
      "integrity": "sha512-nEnwB++1u5lVDM2UI4c1+5R+FYaKfaAzS4OococimjVm3nQw3TuzH5UNsocrcTBbhnerblyHj4A49qXbIiZdpA==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "@types/node": "*"
      }
    },
    "node_modules/@types/http-cache-semantics": {
      "version": "4.2.0",
      "resolved": "https://registry.npmjs.org/@types/http-cache-semantics/-/http-cache-semantics-4.2.0.tgz",
      "integrity": "sha512-L3LgimLHXtGkWikKnsPg0/VFx9OGZaC+eN1u4r+OB1XRqH3meBIAVC2zr1WdMH+RHmnRkqliQAOHNJ/E0j/e0Q==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/@types/keyv": {
      "version": "3.1.4",
      "resolved": "https://registry.npmjs.org/@types/keyv/-/keyv-3.1.4.tgz",
      "integrity": "sha512-BQ5aZNSCpj7D6K2ksrRCTmKRLEpnPvWDiLPfoGyhZ++8YtiK9d/3DBKPJgry359X/P1PfruyYwvnvwFjuEiEIg==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "@types/node": "*"
      }
    },
    "node_modules/@types/ms": {
      "version": "2.1.0",
      "resolved": "https://registry.npmjs.org/@types/ms/-/ms-2.1.0.tgz",
      "integrity": "sha512-GsCCIZDE/p3i96vtEqx+7dBUGXrc7zeSK3wwPHIaRThS+9OhWIXRqzs4d6k1SVU8g91DrNRWxWUGhp5KXQb2VA==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/@types/node": {
      "version": "24.19.4",
      "resolved": "https://registry.npmjs.org/@types/node/-/node-24.19.4.tgz",
      "integrity": "sha512-s04odlR3ksJrLu7QLi+pddkWLD0RmSbcP9KuWn2/ozQKAp/YgwBC/6x9kJj8yAzZnGPfxePm7zm7nysVPCRagw==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "undici-types": ">=7.24.0 <7.24.7"
      }
    },
    "node_modules/@types/responselike": {
      "version": "1.0.3",
      "resolved": "https://registry.npmjs.org/@types/responselike/-/responselike-1.0.3.tgz",
      "integrity": "sha512-H/+L+UkTV33uf49PH5pCAUBVPNj2nDBXTN+qS1dOwyyg24l3CcicicCA7ca+HMvJBZcFgl5r8e+RR6elsb4Lyw==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "@types/node": "*"
      }
    },
    "node_modules/@xmldom/xmldom": {
      "version": "0.8.15",
      "resolved": "https://registry.npmjs.org/@xmldom/xmldom/-/xmldom-0.8.15.tgz",
      "integrity": "sha512-/5NV/vDALVFDXgLmfsy9TRCBlKwO2LNBFzpzvb9iIj+jR+eSc6DLYYvVOdivT/jm7MtU6TebYuRmzEOI7w40UA==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=10.0.0"
      }
    },
    "node_modules/abbrev": {
      "version": "4.0.0",
      "resolved": "https://registry.npmjs.org/abbrev/-/abbrev-4.0.0.tgz",
      "integrity": "sha512-a1wflyaL0tHtJSmLSOVybYhy22vRih4eduhhrkcjgrWGnRfrZtovJ2FRjxuTtkkj47O/baf0R86QU5OuYpz8fA==",
      "dev": true,
      "license": "ISC",
      "engines": {
        "node": "^20.17.0 || >=22.9.0"
      }
    },
    "node_modules/agent-base": {
      "version": "7.1.4",
      "resolved": "https://registry.npmjs.org/agent-base/-/agent-base-7.1.4.tgz",
      "integrity": "sha512-MnA+YT8fwfJPgBx3m60MNqakm30XOkyIoH1y6huTQvC0PwZG7ki8NacLBcrPbNoo8vEZy7Jpuk7+jMO+CUovTQ==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">= 14"
      }
    },
    "node_modules/ajv": {
      "version": "8.20.0",
      "resolved": "https://registry.npmjs.org/ajv/-/ajv-8.20.0.tgz",
      "integrity": "sha512-Thbli+OlOj+iMPYFBVBfJ3OmCAnaSyNn4M1vz9T6Gka5Jt9ba/HIR56joy65tY6kx/FCF5VXNB819Y7/GUrBGA==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "fast-deep-equal": "^3.1.3",
        "fast-uri": "^3.0.1",
        "json-schema-traverse": "^1.0.0",
        "require-from-string": "^2.0.2"
      },
      "funding": {
        "type": "github",
        "url": "https://github.com/sponsors/epoberezkin"
      }
    },
    "node_modules/ansi-regex": {
      "version": "5.0.1",
      "resolved": "https://registry.npmjs.org/ansi-regex/-/ansi-regex-5.0.1.tgz",
      "integrity": "sha512-quJQXlTSUGL2LH9SUXo8VwsY4soanhgo6LNSm84E1LBcE8s3O0wpdiRzyR9z/ZZJMlMWv37qOOb9pdJlMUEKFQ==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=8"
      }
    },
    "node_modules/ansi-styles": {
      "version": "4.3.0",
      "resolved": "https://registry.npmjs.org/ansi-styles/-/ansi-styles-4.3.0.tgz",
      "integrity": "sha512-zbB9rCJAT1rbjiVDb2hqKFHNYLxgtk8NURxZ3IZwD3F6NtxbXZQCnnSi1Lkx+IDohdPlFp222wVALIheZJQSEg==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "color-convert": "^2.0.1"
      },
      "engines": {
        "node": ">=8"
      },
      "funding": {
        "url": "https://github.com/chalk/ansi-styles?sponsor=1"
      }
    },
    "node_modules/app-builder-lib": {
      "version": "26.18.0",
      "resolved": "https://registry.npmjs.org/app-builder-lib/-/app-builder-lib-26.18.0.tgz",
      "integrity": "sha512-lx+KkuCSZHcbECf4R3IAcC9VOFk0+cMUwljO63s5y8yqS1Lw0sRGmjPaWsPwP3zv3ohZYbMhUvjXeiQXXZhJXA==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "@electron/asar": "3.4.1",
        "@electron/fuses": "^1.8.0",
        "@electron/get": "^3.0.0",
        "@electron/notarize": "2.5.0",
        "@electron/osx-sign": "1.3.3",
        "@electron/rebuild": "^4.2.1",
        "@electron/universal": "2.0.3",
        "@malept/flatpak-bundler": "^0.4.0",
        "@noble/hashes": "^1.8.0",
        "@peculiar/webcrypto": "^1.7.1",
        "@types/fs-extra": "9.0.13",
        "ajv": "^8.18.0",
        "asn1js": "^3.0.10",
        "async-exit-hook": "^2.0.1",
        "builder-util": "26.16.0",
        "builder-util-runtime": "9.7.0",
        "chromium-pickle-js": "^0.2.0",
        "ci-info": "4.3.1",
        "debug": "^4.3.4",
        "dotenv": "^16.4.5",
        "dotenv-expand": "^11.0.6",
        "ejs": "^3.1.8",
        "electron-publish": "26.18.0",
        "fs-extra": "^10.1.0",
        "hosted-git-info": "^4.1.0",
        "isbinaryfile": "^5.0.0",
        "jiti": "^2.4.2",
        "js-yaml": "^4.1.0",
        "json5": "^2.2.3",
        "lazy-val": "^1.0.5",
        "minimatch": "^10.2.5",
        "pkijs": "^3.4.0",
        "plist": "3.1.0",
        "proper-lockfile": "^4.1.2",
        "resedit": "^1.7.0",
        "semver": "~7.7.3",
        "tar": "^7.5.7",
        "temp-file": "^3.4.0",
        "tiny-async-pool": "1.3.0",
        "unzipper": "^0.12.3",
        "which": "^5.0.0"
      },
      "engines": {
        "node": ">=14.0.0"
      },
      "peerDependencies": {
        "dmg-builder": "26.18.0",
        "electron-builder-squirrel-windows": "26.18.0"
      }
    },
    "node_modules/app-builder-lib/node_modules/@electron/get": {
      "version": "3.1.0",
      "resolved": "https://registry.npmjs.org/@electron/get/-/get-3.1.0.tgz",
      "integrity": "sha512-F+nKc0xW+kVbBRhFzaMgPy3KwmuNTYX1fx6+FxxoSnNgwYX6LD7AKBTWkU0MQ6IBoe7dz069CNkR673sPAgkCQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "debug": "^4.1.1",
        "env-paths": "^2.2.0",
        "fs-extra": "^8.1.0",
        "got": "^11.8.5",
        "progress": "^2.0.3",
        "semver": "^6.2.0",
        "sumchecker": "^3.0.1"
      },
      "engines": {
        "node": ">=14"
      },
      "optionalDependencies": {
        "global-agent": "^3.0.0"
      }
    },
    "node_modules/app-builder-lib/node_modules/@electron/get/node_modules/fs-extra": {
      "version": "8.1.0",
      "resolved": "https://registry.npmjs.org/fs-extra/-/fs-extra-8.1.0.tgz",
      "integrity": "sha512-yhlQgA6mnOJUKOsRUFsgJdQCvkKhcz8tlZG5HBQfReYZy46OwLcY+Zia0mtdHsOo9y/hP+CxMN0TU9QxoOtG4g==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "graceful-fs": "^4.2.0",
        "jsonfile": "^4.0.0",
        "universalify": "^0.1.0"
      },
      "engines": {
        "node": ">=6 <7 || >=8"
      }
    },
    "node_modules/app-builder-lib/node_modules/@electron/get/node_modules/semver": {
      "version": "6.3.2",
      "resolved": "https://registry.npmjs.org/semver/-/semver-6.3.2.tgz",
      "integrity": "sha512-GYrCADwpu6yV5OAvchkQ27Z5wwMxWAEMg5NNWjyHh/5DboFFqbdbvYNIvZouQpxXyeMPoTOh0vdPYKlf0ZswdQ==",
      "dev": true,
      "license": "ISC",
      "bin": {
        "semver": "bin/semver.js"
      }
    },
    "node_modules/app-builder-lib/node_modules/ci-info": {
      "version": "4.3.1",
      "resolved": "https://registry.npmjs.org/ci-info/-/ci-info-4.3.1.tgz",
      "integrity": "sha512-Wdy2Igu8OcBpI2pZePZ5oWjPC38tmDVx5WKUXKwlLYkA0ozo85sLsLvkBbBn/sZaSCMFOGZJ14fvW9t5/d7kdA==",
      "dev": true,
      "funding": [
        {
          "type": "github",
          "url": "https://github.com/sponsors/sibiraj-s"
        }
      ],
      "license": "MIT",
      "engines": {
        "node": ">=8"
      }
    },
    "node_modules/app-builder-lib/node_modules/env-paths": {
      "version": "2.2.1",
      "resolved": "https://registry.npmjs.org/env-paths/-/env-paths-2.2.1.tgz",
      "integrity": "sha512-+h1lkLKhZMTYjog1VEpJNG7NZJWcuc2DDk/qsqSTRRCOXiLjeQ1d1/udrUGhqMxUgAlwKNZ0cf2uqan5GLuS2A==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=6"
      }
    },
    "node_modules/app-builder-lib/node_modules/jsonfile": {
      "version": "4.0.0",
      "resolved": "https://registry.npmjs.org/jsonfile/-/jsonfile-4.0.0.tgz",
      "integrity": "sha512-m6F1R3z8jjlf2imQHS2Qez5sjKWQzbuuhuJ/FKYFRZvPE3PuHcSMVZzfsLhGVOkfd20obL5SWEBew5ShlquNxg==",
      "dev": true,
      "license": "MIT",
      "optionalDependencies": {
        "graceful-fs": "^4.1.6"
      }
    },
    "node_modules/app-builder-lib/node_modules/semver": {
      "version": "7.7.4",
      "resolved": "https://registry.npmjs.org/semver/-/semver-7.7.4.tgz",
      "integrity": "sha512-vFKC2IEtQnVhpT78h1Yp8wzwrf8CM+MzKMHGJZfBtzhZNycRFnXsHk6E5TxIkkMsgNS7mdX3AGB7x2QM2di4lA==",
      "dev": true,
      "license": "ISC",
      "bin": {
        "semver": "bin/semver.js"
      },
      "engines": {
        "node": ">=10"
      }
    },
    "node_modules/app-builder-lib/node_modules/universalify": {
      "version": "0.1.2",
      "resolved": "https://registry.npmjs.org/universalify/-/universalify-0.1.2.tgz",
      "integrity": "sha512-rBJeI5CXAlmy1pV+617WB9J63U6XcazHHF2f2dbJix4XzpUF0RS3Zbj0FGIOCAva5P/d/GBOYaACQ1w+0azUkg==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">= 4.0.0"
      }
    },
    "node_modules/argparse": {
      "version": "2.0.1",
      "resolved": "https://registry.npmjs.org/argparse/-/argparse-2.0.1.tgz",
      "integrity": "sha512-8+9WqebbFzpX9OR+Wa6O29asIogeRMzcGtAINdpMHHyAg10f05aSFVBbcEqGf/PXw1EjAZ+q2/bEBg3DvurK3Q==",
      "dev": true,
      "license": "Python-2.0"
    },
    "node_modules/asn1js": {
      "version": "3.1.0",
      "resolved": "https://registry.npmjs.org/asn1js/-/asn1js-3.1.0.tgz",
      "integrity": "sha512-HWYi1THkOqguCiO+vwj09ZkQFD2kKEsejYHAYCtX0D80WVdoDnvRc9IukXX/jeb0T9NRWJnRtqwdbHltnFjwXA==",
      "dev": true,
      "license": "BSD-3-Clause",
      "dependencies": {
        "pvtsutils": "^1.3.6",
        "pvutils": "^1.2.0",
        "tslib": "^2.8.1"
      },
      "engines": {
        "node": ">=12.0.0"
      }
    },
    "node_modules/async": {
      "version": "3.2.6",
      "resolved": "https://registry.npmjs.org/async/-/async-3.2.6.tgz",
      "integrity": "sha512-htCUDlxyyCLMgaM3xXg0C0LW2xqfuQ6p05pCEIsXuyQ+a1koYKTuBMzRNwmybfLgvJDMd0r1LTn4+E0Ti6C2AA==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/async-exit-hook": {
      "version": "2.0.1",
      "resolved": "https://registry.npmjs.org/async-exit-hook/-/async-exit-hook-2.0.1.tgz",
      "integrity": "sha512-NW2cX8m1Q7KPA7a5M2ULQeZ2wR5qI5PAbw5L0UOMxdioVk9PMZ0h1TmyZEkPYrCvYjDlFICusOu1dlEKAAeXBw==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=0.12.0"
      }
    },
    "node_modules/asynckit": {
      "version": "0.4.0",
      "resolved": "https://registry.npmjs.org/asynckit/-/asynckit-0.4.0.tgz",
      "integrity": "sha512-Oei9OH4tRh0YqU3GxhX79dM/mwVgvbZJaSNaRk+bshkj0S5cfHcgYakreBjrHwatXKbz+IoIdYLxrKim2MjW0Q==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/at-least-node": {
      "version": "1.0.0",
      "resolved": "https://registry.npmjs.org/at-least-node/-/at-least-node-1.0.0.tgz",
      "integrity": "sha512-+q/t7Ekv1EDY2l6Gda6LLiX14rU9TV20Wa3ofeQmwPFZbOMo9DXrLbOjFaaclkXKWidIaopwAObQDqwWtGUjqg==",
      "dev": true,
      "license": "ISC",
      "engines": {
        "node": ">= 4.0.0"
      }
    },
    "node_modules/aws4": {
      "version": "1.13.2",
      "resolved": "https://registry.npmjs.org/aws4/-/aws4-1.13.2.tgz",
      "integrity": "sha512-lHe62zvbTB5eEABUVi/AwVh0ZKY9rMMDhmm+eeyuuUQbQ3+J+fONVQOZyj+DdrvD4BY33uYniyRJ4UJIaSKAfw==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/balanced-match": {
      "version": "4.0.4",
      "resolved": "https://registry.npmjs.org/balanced-match/-/balanced-match-4.0.4.tgz",
      "integrity": "sha512-BLrgEcRTwX2o6gGxGOCNyMvGSp35YofuYzw9h1IMTRmKqttAZZVU67bdb9Pr2vUHA8+j3i2tJfjO6C6+4myGTA==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": "18 || 20 || >=22"
      }
    },
    "node_modules/base64-js": {
      "version": "1.5.1",
      "resolved": "https://registry.npmjs.org/base64-js/-/base64-js-1.5.1.tgz",
      "integrity": "sha512-AKpaYlHn8t4SVbOHCy+b5+KKgvR4vrsD8vbvrbiQJps7fKDTkjkDry6ji0rUJjC0kzbNePLwzxq8iypo41qeWA==",
      "dev": true,
      "funding": [
        {
          "type": "github",
          "url": "https://github.com/sponsors/feross"
        },
        {
          "type": "patreon",
          "url": "https://www.patreon.com/feross"
        },
        {
          "type": "consulting",
          "url": "https://feross.org/support"
        }
      ],
      "license": "MIT"
    },
    "node_modules/bluebird": {
      "version": "3.7.2",
      "resolved": "https://registry.npmjs.org/bluebird/-/bluebird-3.7.2.tgz",
      "integrity": "sha512-XpNj6GDQzdfW+r2Wnn7xiSAd7TM3jzkxGXBGTtWKuSXv1xUV+azxAm8jdWZN06QTQk+2N2XB9jRDkvbmQmcRtg==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/boolean": {
      "version": "3.2.0",
      "resolved": "https://registry.npmjs.org/boolean/-/boolean-3.2.0.tgz",
      "integrity": "sha512-d0II/GO9uf9lfUHH2BQsjxzRJZBdsjgsBiW4BvhWk/3qoKwQFjIDVN19PfX8F2D/r9PCMTtLWjYVCFrpeYUzsw==",
      "deprecated": "Package no longer supported. Contact Support at https://www.npmjs.com/support for more info.",
      "dev": true,
      "license": "MIT",
      "optional": true
    },
    "node_modules/brace-expansion": {
      "version": "5.1.2",
      "resolved": "https://registry.npmjs.org/brace-expansion/-/brace-expansion-5.1.2.tgz",
      "integrity": "sha512-ELhY3JEerIBbhgW+rh0/8glkZAaMqn1x3BAvp3yTULSEGozMK/5PT6WTdBgsdvJqwwmv7MAQNOydfYbvK1Vgfw==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "balanced-match": "^4.0.2"
      },
      "engines": {
        "node": "20 || >=22"
      }
    },
    "node_modules/buffer-from": {
      "version": "1.1.2",
      "resolved": "https://registry.npmjs.org/buffer-from/-/buffer-from-1.1.2.tgz",
      "integrity": "sha512-E+XQCRwSbaaiChtv6k6Dwgc+bx+Bs6vuKJHHl5kox/BaKbhiXzqQOwK4cO22yElGp2OCmjwVhT3HmxgyPGnJfQ==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/builder-util": {
      "version": "26.16.0",
      "resolved": "https://registry.npmjs.org/builder-util/-/builder-util-26.16.0.tgz",
      "integrity": "sha512-RLyJhB7Si3YkzKR9ubQslWuXW3Vhs3CGe1i+SeixBZ0qTd1mk3XBmssvY22TlB6CS5blyko8Gu1JzpYk8UkYAg==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "@types/debug": "^4.1.6",
        "builder-util-runtime": "9.7.0",
        "chalk": "^4.1.2",
        "cross-spawn": "^7.0.6",
        "debug": "^4.3.4",
        "fs-extra": "^10.1.0",
        "http-proxy-agent": "^7.0.0",
        "https-proxy-agent": "^7.0.0",
        "js-yaml": "^4.1.0",
        "sanitize-filename": "^1.6.3",
        "source-map-support": "^0.5.19",
        "stat-mode": "^1.0.0",
        "temp-file": "^3.4.0",
        "tiny-async-pool": "1.3.0"
      },
      "engines": {
        "node": ">=14.0.0"
      }
    },
    "node_modules/builder-util-runtime": {
      "version": "9.7.0",
      "resolved": "https://registry.npmjs.org/builder-util-runtime/-/builder-util-runtime-9.7.0.tgz",
      "integrity": "sha512-g/kR520giAFYkSXTzcmF3kqQq7wi8F6N6SzeDgZrqTBN+VHdmgWOyTdD1yD7AATDId/yXLvuP34CxW46/BwCdw==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "debug": "^4.3.4",
        "sax": "^1.2.4"
      },
      "engines": {
        "node": ">=12.0.0"
      }
    },
    "node_modules/bytestreamjs": {
      "version": "2.0.1",
      "resolved": "https://registry.npmjs.org/bytestreamjs/-/bytestreamjs-2.0.1.tgz",
      "integrity": "sha512-U1Z/ob71V/bXfVABvNr/Kumf5VyeQRBEm6Txb0PQ6S7V5GpBM3w4Cbqz/xPDicR5tN0uvDifng8C+5qECeGwyQ==",
      "dev": true,
      "license": "BSD-3-Clause",
      "engines": {
        "node": ">=6.0.0"
      }
    },
    "node_modules/cacheable-lookup": {
      "version": "5.0.4",
      "resolved": "https://registry.npmjs.org/cacheable-lookup/-/cacheable-lookup-5.0.4.tgz",
      "integrity": "sha512-2/kNscPhpcxrOigMZzbiWF7dz8ilhb/nIHU3EyZiXWXpeq/au8qJ8VhdftMkty3n7Gj6HIGalQG8oiBNB3AJgA==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=10.6.0"
      }
    },
    "node_modules/cacheable-request": {
      "version": "7.0.4",
      "resolved": "https://registry.npmjs.org/cacheable-request/-/cacheable-request-7.0.4.tgz",
      "integrity": "sha512-v+p6ongsrp0yTGbJXjgxPow2+DL93DASP4kXCDKb8/bwRtt9OEF3whggkkDkGNzgcWy2XaF4a8nZglC7uElscg==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "clone-response": "^1.0.2",
        "get-stream": "^5.1.0",
        "http-cache-semantics": "^4.0.0",
        "keyv": "^4.0.0",
        "lowercase-keys": "^2.0.0",
        "normalize-url": "^6.0.1",
        "responselike": "^2.0.0"
      },
      "engines": {
        "node": ">=8"
      }
    },
    "node_modules/call-bind-apply-helpers": {
      "version": "1.0.2",
      "resolved": "https://registry.npmjs.org/call-bind-apply-helpers/-/call-bind-apply-helpers-1.0.2.tgz",
      "integrity": "sha512-Sp1ablJ0ivDkSzjcaJdxEunN5/XvksFJ2sMBFfq6x0ryhQV/2b/KwFe21cMpmHtPOSij8K99/wSfoEuTObmuMQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "es-errors": "^1.3.0",
        "function-bind": "^1.1.2"
      },
      "engines": {
        "node": ">= 0.4"
      }
    },
    "node_modules/chalk": {
      "version": "4.1.2",
      "resolved": "https://registry.npmjs.org/chalk/-/chalk-4.1.2.tgz",
      "integrity": "sha512-oKnbhFyRIXpUuez8iBMmyEa4nbj4IOQyuhc/wy9kY7/WVPcwIO9VA668Pu8RkO7+0G76SLROeyw9CpQ061i4mA==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "ansi-styles": "^4.1.0",
        "supports-color": "^7.1.0"
      },
      "engines": {
        "node": ">=10"
      },
      "funding": {
        "url": "https://github.com/chalk/chalk?sponsor=1"
      }
    },
    "node_modules/chess.js": {
      "version": "1.4.0",
      "resolved": "https://registry.npmjs.org/chess.js/-/chess.js-1.4.0.tgz",
      "integrity": "sha512-BBJgrrtKQOzFLonR0l+k64A98NLemPwNsCskwb+29bRwobUa4iTm51E1kwGPbWXAcfdDa18nad6vpPPKPWarqw==",
      "dev": true,
      "license": "BSD-2-Clause"
    },
    "node_modules/chromium-pickle-js": {
      "version": "0.2.0",
      "resolved": "https://registry.npmjs.org/chromium-pickle-js/-/chromium-pickle-js-0.2.0.tgz",
      "integrity": "sha512-1R5Fho+jBq0DDydt+/vHWj5KJNJCKdARKOCwZUen84I5BreWoLqRLANH1U87eJy1tiASPtMnGqJJq0ZsLoRPOw==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/ci-info": {
      "version": "4.5.0",
      "resolved": "https://registry.npmjs.org/ci-info/-/ci-info-4.5.0.tgz",
      "integrity": "sha512-d1uM8k5UZEyPza1n/MG3ko8nKupKN0KJpFsipgPcgaCCvV+IqIfJ+NzTjetlLM+UcXZx3+cLrNr76+eAO7G1Mw==",
      "dev": true,
      "funding": [
        {
          "type": "github",
          "url": "https://github.com/sponsors/sibiraj-s"
        }
      ],
      "license": "MIT",
      "engines": {
        "node": ">=8"
      }
    },
    "node_modules/cliui": {
      "version": "8.0.1",
      "resolved": "https://registry.npmjs.org/cliui/-/cliui-8.0.1.tgz",
      "integrity": "sha512-BSeNnyus75C4//NQ9gQt1/csTXyo/8Sb+afLAkzAptFuMsod9HFokGNudZpi/oQV73hnVK+sR+5PVRMd+Dr7YQ==",
      "dev": true,
      "license": "ISC",
      "dependencies": {
        "string-width": "^4.2.0",
        "strip-ansi": "^6.0.1",
        "wrap-ansi": "^7.0.0"
      },
      "engines": {
        "node": ">=12"
      }
    },
    "node_modules/clone-response": {
      "version": "1.0.3",
      "resolved": "https://registry.npmjs.org/clone-response/-/clone-response-1.0.3.tgz",
      "integrity": "sha512-ROoL94jJH2dUVML2Y/5PEDNaSHgeOdSDicUyS7izcF63G6sTc/FTjLub4b8Il9S8S0beOfYt0TaA5qvFK+w0wA==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "mimic-response": "^1.0.0"
      },
      "funding": {
        "url": "https://github.com/sponsors/sindresorhus"
      }
    },
    "node_modules/color-convert": {
      "version": "2.0.1",
      "resolved": "https://registry.npmjs.org/color-convert/-/color-convert-2.0.1.tgz",
      "integrity": "sha512-RRECPsj7iu/xb5oKYcsFHSppFNnsj/52OVTRKb4zP5onXwVF3zVmmToNcOfGC+CRDpfK/U584fMg38ZHCaElKQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "color-name": "~1.1.4"
      },
      "engines": {
        "node": ">=7.0.0"
      }
    },
    "node_modules/color-name": {
      "version": "1.1.4",
      "resolved": "https://registry.npmjs.org/color-name/-/color-name-1.1.4.tgz",
      "integrity": "sha512-dOy+3AuW3a2wNbZHIuMZpTcgjGuLU/uBL/ubcZF9OXbDo8ff4O8yVp5Bf0efS8uEoYo5q4Fx7dY9OgQGXgAsQA==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/combined-stream": {
      "version": "1.0.8",
      "resolved": "https://registry.npmjs.org/combined-stream/-/combined-stream-1.0.8.tgz",
      "integrity": "sha512-FQN4MRfuJeHf7cBbBMJFXhKSDq+2kAArBlmRBvcvFE5BB1HZKXtSFASDhdlz9zOYwxh8lDdnvmMOe/+5cdoEdg==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "delayed-stream": "~1.0.0"
      },
      "engines": {
        "node": ">= 0.8"
      }
    },
    "node_modules/commander": {
      "version": "5.1.0",
      "resolved": "https://registry.npmjs.org/commander/-/commander-5.1.0.tgz",
      "integrity": "sha512-P0CysNDQ7rtVw4QIQtm+MRxV66vKFSvlsQvGYXZWR3qFU0jlMKHZZZgw8e+8DSah4UDKMqnknRDQz+xuQXQ/Zg==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">= 6"
      }
    },
    "node_modules/compare-version": {
      "version": "0.1.2",
      "resolved": "https://registry.npmjs.org/compare-version/-/compare-version-0.1.2.tgz",
      "integrity": "sha512-pJDh5/4wrEnXX/VWRZvruAGHkzKdr46z11OlTPN+VrATlWWhSKewNCJ1futCO5C7eJB3nPMFZA1LeYtcFboZ2A==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=0.10.0"
      }
    },
    "node_modules/concat-map": {
      "version": "0.0.1",
      "resolved": "https://registry.npmjs.org/concat-map/-/concat-map-0.0.1.tgz",
      "integrity": "sha512-/Srv4dswyQNBfohGpz9o6Yb3Gz3SrUDqBH5rTuhGR7ahtlbYKnVxw2bCFMRljaA7EXHaXZ8wsHdodFvbkhKmqg==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/core-util-is": {
      "version": "1.0.3",
      "resolved": "https://registry.npmjs.org/core-util-is/-/core-util-is-1.0.3.tgz",
      "integrity": "sha512-ZQBvi1DcpJ4GDqanjucZ2Hj3wEO5pZDS89BWbkcrvdxksJorwUDDZamX9ldFkp9aw2lmBDLgkObEA4DWNJ9FYQ==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/cross-dirname": {
      "version": "0.1.0",
      "resolved": "https://registry.npmjs.org/cross-dirname/-/cross-dirname-0.1.0.tgz",
      "integrity": "sha512-+R08/oI0nl3vfPcqftZRpytksBXDzOUveBq/NBVx0sUp1axwzPQrKinNx5yd5sxPu8j1wIy8AfnVQ+5eFdha6Q==",
      "dev": true,
      "license": "MIT",
      "optional": true,
      "peer": true
    },
    "node_modules/cross-spawn": {
      "version": "7.1.2",
      "resolved": "https://registry.npmjs.org/cross-spawn/-/cross-spawn-7.1.2.tgz",
      "integrity": "sha512-8BPK2r+sKWC8sDinRwLwrFMq2lXTBBwzYYEB9LiCznfMurOi4FOvQflq3XOLGG+HPdMSVpe+k/s96+AtDEOgPg==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "path-key": "^3.1.0",
        "shebang-command": "^2.0.0",
        "which": "^2.0.1"
      },
      "engines": {
        "node": ">= 8"
      }
    },
    "node_modules/cross-spawn/node_modules/isexe": {
      "version": "2.0.0",
      "resolved": "https://registry.npmjs.org/isexe/-/isexe-2.0.0.tgz",
      "integrity": "sha512-RHxMLp9lnKHGHRng9QFhRCMbYAcVpn69smSGcq3f36xjgVVWThj4qqLbTLlq7Ssj8B+fIQ1EuCEGI2lKsyQeIw==",
      "dev": true,
      "license": "ISC"
    },
    "node_modules/cross-spawn/node_modules/which": {
      "version": "2.0.2",
      "resolved": "https://registry.npmjs.org/which/-/which-2.0.2.tgz",
      "integrity": "sha512-BLI3Tl1TW3Pvl70l3yq3Y64i+awpwXqsGBYWkkqMtnbXgrMD+yj7rhW0kuEDxzJaYXGjEW5ogapKNMEKNMjibA==",
      "dev": true,
      "license": "ISC",
      "dependencies": {
        "isexe": "^2.0.0"
      },
      "bin": {
        "node-which": "bin/node-which"
      },
      "engines": {
        "node": ">= 8"
      }
    },
    "node_modules/debug": {
      "version": "4.4.3",
      "resolved": "https://registry.npmjs.org/debug/-/debug-4.4.3.tgz",
      "integrity": "sha512-RGwwWnwQvkVfavKVt22FGLw+xYSdzARwm0ru6DhTVA3umU5hZc28V3kO4stgYryrTlLpuvgI9GiijltAjNbcqA==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "ms": "^2.1.3"
      },
      "engines": {
        "node": ">=6.0"
      },
      "peerDependenciesMeta": {
        "supports-color": {
          "optional": true
        }
      }
    },
    "node_modules/decompress-response": {
      "version": "6.0.0",
      "resolved": "https://registry.npmjs.org/decompress-response/-/decompress-response-6.0.0.tgz",
      "integrity": "sha512-aW35yZM6Bb/4oJlZncMH2LCoZtJXTRxES17vE3hoRiowU2kWHaJKFkSBDnDR+cm9J+9QhXmREyIfv0pji9ejCQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "mimic-response": "^3.1.0"
      },
      "engines": {
        "node": ">=10"
      },
      "funding": {
        "url": "https://github.com/sponsors/sindresorhus"
      }
    },
    "node_modules/decompress-response/node_modules/mimic-response": {
      "version": "3.1.0",
      "resolved": "https://registry.npmjs.org/mimic-response/-/mimic-response-3.1.0.tgz",
      "integrity": "sha512-z0yWI+4FDrrweS8Zmt4Ej5HdJmky15+L2e6Wgn3+iK5fWzb6T3fhNFq2+MeTRb064c6Wr4N/wv0DzQTjNzHNGQ==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=10"
      },
      "funding": {
        "url": "https://github.com/sponsors/sindresorhus"
      }
    },
    "node_modules/defer-to-connect": {
      "version": "2.0.1",
      "resolved": "https://registry.npmjs.org/defer-to-connect/-/defer-to-connect-2.0.1.tgz",
      "integrity": "sha512-4tvttepXG1VaYGrRibk5EwJd1t4udunSOVMdLSAL6mId1ix438oPwPZMALY41FCijukO1L0twNcGsdzS7dHgDg==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=10"
      }
    },
    "node_modules/define-data-property": {
      "version": "1.1.4",
      "resolved": "https://registry.npmjs.org/define-data-property/-/define-data-property-1.1.4.tgz",
      "integrity": "sha512-rBMvIzlpA8v6E+SJZoo++HAYqsLrkg7MSfIinMPFhmkorw7X+dOXVJQs+QT69zGkzMyfDnIMN2Wid1+NbL3T+A==",
      "dev": true,
      "license": "MIT",
      "optional": true,
      "dependencies": {
        "es-define-property": "^1.0.0",
        "es-errors": "^1.3.0",
        "gopd": "^1.0.1"
      },
      "engines": {
        "node": ">= 0.4"
      },
      "funding": {
        "url": "https://github.com/sponsors/ljharb"
      }
    },
    "node_modules/define-properties": {
      "version": "1.2.1",
      "resolved": "https://registry.npmjs.org/define-properties/-/define-properties-1.2.1.tgz",
      "integrity": "sha512-8QmQKqEASLd5nx0U1B1okLElbUuuttJ/AnYmRXbbbGDWh6uS208EjD4Xqq/I9wK7u0v6O08XhTWnt5XtEbR6Dg==",
      "dev": true,
      "license": "MIT",
      "optional": true,
      "dependencies": {
        "define-data-property": "^1.0.1",
        "has-property-descriptors": "^1.0.0",
        "object-keys": "^1.1.1"
      },
      "engines": {
        "node": ">= 0.4"
      },
      "funding": {
        "url": "https://github.com/sponsors/ljharb"
      }
    },
    "node_modules/delayed-stream": {
      "version": "1.0.0",
      "resolved": "https://registry.npmjs.org/delayed-stream/-/delayed-stream-1.0.0.tgz",
      "integrity": "sha512-ZySD7Nf91aLB0RxL4KGrKHBXl7Eds1DAmEdcoVawXnLD7SDhpNgtuII2aAkg7a7QS41jxPSZ17p4VdGnMHk3MQ==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=0.4.0"
      }
    },
    "node_modules/detect-libc": {
      "version": "2.1.2",
      "resolved": "https://registry.npmjs.org/detect-libc/-/detect-libc-2.1.2.tgz",
      "integrity": "sha512-Btj2BOOO83o3WyH59e8MgXsxEQVcarkUOpEYrubB0urwnN10yQ364rsiByU11nZlqWYZm05i/of7io4mzihBtQ==",
      "dev": true,
      "license": "Apache-2.0",
      "engines": {
        "node": ">=8"
      }
    },
    "node_modules/detect-node": {
      "version": "2.1.0",
      "resolved": "https://registry.npmjs.org/detect-node/-/detect-node-2.1.0.tgz",
      "integrity": "sha512-T0NIuQpnTvFDATNuHN5roPwSBG83rFsuO+MXXH9/3N1eFbn4wcPjttvjMLEPWJ0RGUYgQE7cGgS3tNxbqCGM7g==",
      "dev": true,
      "license": "MIT",
      "optional": true
    },
    "node_modules/dir-compare": {
      "version": "4.2.0",
      "resolved": "https://registry.npmjs.org/dir-compare/-/dir-compare-4.2.0.tgz",
      "integrity": "sha512-2xMCmOoMrdQIPHdsTawECdNPwlVFB9zGcz3kuhmBO6U3oU+UQjsue0i8ayLKpgBcm+hcXPMVSGUN9d+pvJ6+VQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "minimatch": "^3.0.5",
        "p-limit": "^3.1.0 "
      }
    },
    "node_modules/dir-compare/node_modules/balanced-match": {
      "version": "1.0.2",
      "resolved": "https://registry.npmjs.org/balanced-match/-/balanced-match-1.0.2.tgz",
      "integrity": "sha512-3oSeUO0TMV67hN1AmbXsK4yaqU7tjiHlbxRDZOpH0KW9+CeX4bRAaX0Anxt0tx2MrpRpWwQaPwIlISEJhYU5Pw==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/dir-compare/node_modules/brace-expansion": {
      "version": "1.1.22",
      "resolved": "https://registry.npmjs.org/brace-expansion/-/brace-expansion-1.1.22.tgz",
      "integrity": "sha512-CKLDTuSsN0+r1ThM0WkzzBI7dnPI6xEGfa/JnVYIK9JNBA1N1NyPwXVHor//NKD/y3sDxp764sZdLhFK7pH8XQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "balanced-match": "^1.0.0",
        "concat-map": "0.0.1"
      }
    },
    "node_modules/dir-compare/node_modules/minimatch": {
      "version": "3.1.5",
      "resolved": "https://registry.npmjs.org/minimatch/-/minimatch-3.1.5.tgz",
      "integrity": "sha512-VgjWUsnnT6n+NUk6eZq77zeFdpW2LWDzP6zFGrCbHXiYNul5Dzqk2HHQ5uFH2DNW5Xbp8+jVzaeNt94ssEEl4w==",
      "dev": true,
      "license": "ISC",
      "dependencies": {
        "brace-expansion": "^1.1.7"
      },
      "engines": {
        "node": "*"
      }
    },
    "node_modules/dmg-builder": {
      "version": "26.18.0",
      "resolved": "https://registry.npmjs.org/dmg-builder/-/dmg-builder-26.18.0.tgz",
      "integrity": "sha512-ozCGC54wi2C1RkS2v69y9lQxvoQ1Coh+iT8CmWiyY8y1ZuOKVvuNson2Hd+HEOs9+EZNNsOBbzKgQZ4SNqWd0w==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "app-builder-lib": "26.18.0",
        "builder-util": "26.16.0",
        "fs-extra": "^10.1.0",
        "js-yaml": "^4.1.0"
      }
    },
    "node_modules/dotenv": {
      "version": "16.6.1",
      "resolved": "https://registry.npmjs.org/dotenv/-/dotenv-16.6.1.tgz",
      "integrity": "sha512-uBq4egWHTcTt33a72vpSG0z3HnPuIl6NqYcTrKEg2azoEyl2hpW0zqlxysq2pK9HlDIHyHyakeYaYnSAwd8bow==",
      "dev": true,
      "license": "BSD-2-Clause",
      "engines": {
        "node": ">=12"
      },
      "funding": {
        "url": "https://dotenvx.com"
      }
    },
    "node_modules/dotenv-expand": {
      "version": "11.0.7",
      "resolved": "https://registry.npmjs.org/dotenv-expand/-/dotenv-expand-11.0.7.tgz",
      "integrity": "sha512-zIHwmZPRshsCdpMDyVsqGmgyP0yT8GAgXUnkdAoJisxvf33k7yO6OuoKmcTGuXPWSsm8Oh88nZicRLA9Y0rUeA==",
      "dev": true,
      "license": "BSD-2-Clause",
      "dependencies": {
        "dotenv": "^16.4.5"
      },
      "engines": {
        "node": ">=12"
      },
      "funding": {
        "url": "https://dotenvx.com"
      }
    },
    "node_modules/dunder-proto": {
      "version": "1.0.1",
      "resolved": "https://registry.npmjs.org/dunder-proto/-/dunder-proto-1.0.1.tgz",
      "integrity": "sha512-KIN/nDJBQRcXw0MLVhZE9iQHmG68qAVIBg9CqmUYjmQIhgij9U5MFvrqkUL5FbtyyzZuOeOt0zdeRe4UY7ct+A==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "call-bind-apply-helpers": "^1.0.1",
        "es-errors": "^1.3.0",
        "gopd": "^1.2.0"
      },
      "engines": {
        "node": ">= 0.4"
      }
    },
    "node_modules/duplexer2": {
      "version": "0.1.4",
      "resolved": "https://registry.npmjs.org/duplexer2/-/duplexer2-0.1.4.tgz",
      "integrity": "sha512-asLFVfWWtJ90ZyOUHMqk7/S2w2guQKxUI2itj3d92ADHhxUSbCMGi1f1cBcJ7xM1To+pE/Khbwo1yuNbMEPKeA==",
      "dev": true,
      "license": "BSD-3-Clause",
      "dependencies": {
        "readable-stream": "^2.0.2"
      }
    },
    "node_modules/ejs": {
      "version": "3.1.10",
      "resolved": "https://registry.npmjs.org/ejs/-/ejs-3.1.10.tgz",
      "integrity": "sha512-UeJmFfOrAQS8OJWPZ4qtgHyWExa088/MtK5UEyoJGFH67cDEXkZSviOiKRCZ4Xij0zxI3JECgYs3oKx+AizQBA==",
      "dev": true,
      "license": "Apache-2.0",
      "dependencies": {
        "jake": "^10.8.5"
      },
      "bin": {
        "ejs": "bin/cli.js"
      },
      "engines": {
        "node": ">=0.10.0"
      }
    },
    "node_modules/electron": {
      "version": "45.6.1",
      "resolved": "https://registry.npmjs.org/electron/-/electron-45.6.1.tgz",
      "integrity": "sha512-HgOQLBBGC7adDbgrU/d75XczdR/MFledQootE+nLeXieizOCKaY32LmSb5yzz8MD7R4ILv8FF4ygkl8YmXk8Lw==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "@electron-internal/extract-zip": "^1.0.1",
        "@electron/get": "^5.0.0",
        "@types/node": "^24.9.0"
      },
      "bin": {
        "electron": "cli.js",
        "install-electron": "install.js"
      },
      "engines": {
        "node": ">= 22.12.0"
      }
    },
    "node_modules/electron-builder": {
      "version": "26.18.0",
      "resolved": "https://registry.npmjs.org/electron-builder/-/electron-builder-26.18.0.tgz",
      "integrity": "sha512-ASgIuQnOq4RuD8jMhS9hI0LS3EMRT1I/M5R6utqifB/BHN80IcCjBdt+DED+NmNPvmBgEtrlExXZitNdA7kXOg==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "app-builder-lib": "26.18.0",
        "builder-util": "26.16.0",
        "builder-util-runtime": "9.7.0",
        "chalk": "^4.1.2",
        "ci-info": "^4.2.0",
        "dmg-builder": "26.18.0",
        "fs-extra": "^10.1.0",
        "lazy-val": "^1.0.5",
        "simple-update-notifier": "2.0.0",
        "yargs": "^17.6.2"
      },
      "bin": {
        "electron-builder": "cli.js",
        "install-app-deps": "install-app-deps.js"
      },
      "engines": {
        "node": ">=14.0.0"
      }
    },
    "node_modules/electron-builder-squirrel-windows": {
      "version": "26.18.0",
      "resolved": "https://registry.npmjs.org/electron-builder-squirrel-windows/-/electron-builder-squirrel-windows-26.18.0.tgz",
      "integrity": "sha512-a2elgTipboXNIsxqS1HOmHMGp4Pd3LJgIZOdIFTOskBSawvxKyZWYWQ1d7KKA4CtINSchYCYEKzhxRqiKZev9Q==",
      "dev": true,
      "license": "MIT",
      "peer": true,
      "dependencies": {
        "app-builder-lib": "26.18.0",
        "builder-util": "26.16.0",
        "electron-winstaller": "5.4.0"
      }
    },
    "node_modules/electron-publish": {
      "version": "26.18.0",
      "resolved": "https://registry.npmjs.org/electron-publish/-/electron-publish-26.18.0.tgz",
      "integrity": "sha512-MagnqaZSALSWjcdKu5HEVhYUZD/2BDL3q7XzrqWwub6gf/UfD3ItMgmthVDv9w5y9E0gH1C3JWqKaXwf6f4ROg==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "@types/fs-extra": "^9.0.11",
        "aws4": "^1.13.2",
        "builder-util": "26.16.0",
        "builder-util-runtime": "9.7.0",
        "chalk": "^4.1.2",
        "form-data": "^4.0.5",
        "fs-extra": "^10.1.0",
        "lazy-val": "^1.0.5",
        "mime": "^2.5.2"
      }
    },
    "node_modules/electron-winstaller": {
      "version": "5.4.0",
      "resolved": "https://registry.npmjs.org/electron-winstaller/-/electron-winstaller-5.4.0.tgz",
      "integrity": "sha512-bO3y10YikuUwUuDUQRM4KfwNkKhnpVO7IPdbsrejwN9/AABJzzTQ4GeHwyzNSrVO+tEH3/Np255a3sVZpZDjvg==",
      "dev": true,
      "hasInstallScript": true,
      "license": "MIT",
      "peer": true,
      "dependencies": {
        "@electron/asar": "^3.2.1",
        "debug": "^4.1.1",
        "fs-extra": "^7.0.1",
        "lodash": "^4.17.21",
        "temp": "^0.9.0"
      },
      "engines": {
        "node": ">=8.0.0"
      },
      "optionalDependencies": {
        "@electron/windows-sign": "^1.1.2"
      }
    },
    "node_modules/electron-winstaller/node_modules/fs-extra": {
      "version": "7.0.1",
      "resolved": "https://registry.npmjs.org/fs-extra/-/fs-extra-7.0.1.tgz",
      "integrity": "sha512-YJDaCJZEnBmcbw13fvdAM9AwNOJwOzrE4pqMqBq5nFiEqXUqHwlK4B+3pUw6JNvfSPtX05xFHtYy/1ni01eGCw==",
      "dev": true,
      "license": "MIT",
      "peer": true,
      "dependencies": {
        "graceful-fs": "^4.1.2",
        "jsonfile": "^4.0.0",
        "universalify": "^0.1.0"
      },
      "engines": {
        "node": ">=6 <7 || >=8"
      }
    },
    "node_modules/electron-winstaller/node_modules/jsonfile": {
      "version": "4.0.0",
      "resolved": "https://registry.npmjs.org/jsonfile/-/jsonfile-4.0.0.tgz",
      "integrity": "sha512-m6F1R3z8jjlf2imQHS2Qez5sjKWQzbuuhuJ/FKYFRZvPE3PuHcSMVZzfsLhGVOkfd20obL5SWEBew5ShlquNxg==",
      "dev": true,
      "license": "MIT",
      "peer": true,
      "optionalDependencies": {
        "graceful-fs": "^4.1.6"
      }
    },
    "node_modules/electron-winstaller/node_modules/universalify": {
      "version": "0.1.2",
      "resolved": "https://registry.npmjs.org/universalify/-/universalify-0.1.2.tgz",
      "integrity": "sha512-rBJeI5CXAlmy1pV+617WB9J63U6XcazHHF2f2dbJix4XzpUF0RS3Zbj0FGIOCAva5P/d/GBOYaACQ1w+0azUkg==",
      "dev": true,
      "license": "MIT",
      "peer": true,
      "engines": {
        "node": ">= 4.0.0"
      }
    },
    "node_modules/emoji-regex": {
      "version": "8.0.0",
      "resolved": "https://registry.npmjs.org/emoji-regex/-/emoji-regex-8.0.0.tgz",
      "integrity": "sha512-MSjYzcWNOA0ewAHpz0MxpYFvwg6yjy1NG3xteoqz644VCo/RPgnr1/GGt+ic3iJTzQ8Eu3TdM14SawnVUmGE6A==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/end-of-stream": {
      "version": "1.4.5",
      "resolved": "https://registry.npmjs.org/end-of-stream/-/end-of-stream-1.4.5.tgz",
      "integrity": "sha512-ooEGc6HP26xXq/N+GCGOT0JKCLDGrq2bQUZrQ7gyrJiZANJ/8YDTxTpQBXGMn+WbIQXNVpyWymm7KYVICQnyOg==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "once": "^1.4.0"
      }
    },
    "node_modules/env-paths": {
      "version": "3.0.0",
      "resolved": "https://registry.npmjs.org/env-paths/-/env-paths-3.0.0.tgz",
      "integrity": "sha512-dtJUTepzMW3Lm/NPxRf3wP4642UWhjL2sQxc+ym2YMj1m/H2zDNQOlezafzkHwn6sMstjHTwG6iQQsctDW/b1A==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": "^12.20.0 || ^14.13.1 || >=16.0.0"
      },
      "funding": {
        "url": "https://github.com/sponsors/sindresorhus"
      }
    },
    "node_modules/err-code": {
      "version": "2.0.3",
      "resolved": "https://registry.npmjs.org/err-code/-/err-code-2.0.3.tgz",
      "integrity": "sha512-2bmlRpNKBxT/CRmPOlyISQpNj+qSeYvcym/uT0Jx2bMOlKLtSy1ZmLuVxSEKKyor/N5yhvp/ZiG1oE3DEYMSFA==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/es-define-property": {
      "version": "1.0.1",
      "resolved": "https://registry.npmjs.org/es-define-property/-/es-define-property-1.0.1.tgz",
      "integrity": "sha512-e3nRfgfUZ4rNGL232gUgX06QNyyez04KdjFrF+LTRoOXmrOgFKDg4BCdsjW8EnT69eqdYGmRpJwiPVYNrCaW3g==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">= 0.4"
      }
    },
    "node_modules/es-errors": {
      "version": "1.3.0",
      "resolved": "https://registry.npmjs.org/es-errors/-/es-errors-1.3.0.tgz",
      "integrity": "sha512-Zf5H2Kxt2xjTvbJvP2ZWLEICxA6j+hAmMzIlypy4xcBg1vKVnx89Wy0GbS+kf5cwCVFFzdCFh2XSCFNULS6csw==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">= 0.4"
      }
    },
    "node_modules/es-object-atoms": {
      "version": "1.1.2",
      "resolved": "https://registry.npmjs.org/es-object-atoms/-/es-object-atoms-1.1.2.tgz",
      "integrity": "sha512-HWcBoN6NileqtSydK2FqHbS/LoDd2pqrnQHLyJzBj4kOp/ky2MWMN694xOfkK8/SnUsW2DH7EfyVlydKCsm1Zw==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "es-errors": "^1.3.0"
      },
      "engines": {
        "node": ">= 0.4"
      }
    },
    "node_modules/es-set-tostringtag": {
      "version": "2.1.0",
      "resolved": "https://registry.npmjs.org/es-set-tostringtag/-/es-set-tostringtag-2.1.0.tgz",
      "integrity": "sha512-j6vWzfrGVfyXxge+O0x5sh6cvxAog0a/4Rdd2K36zCMV5eJ+/+tOAngRO8cODMNWbVRdVlmGZQL2YS3yR8bIUA==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "es-errors": "^1.3.0",
        "get-intrinsic": "^1.2.6",
        "has-tostringtag": "^1.0.2",
        "hasown": "^2.0.2"
      },
      "engines": {
        "node": ">= 0.4"
      }
    },
    "node_modules/es6-error": {
      "version": "4.1.1",
      "resolved": "https://registry.npmjs.org/es6-error/-/es6-error-4.1.1.tgz",
      "integrity": "sha512-Um/+FxMr9CISWh0bi5Zv0iOD+4cFh5qLeks1qhAopKVAJw3drgKbKySikp7wGhDL0HPeaja0P5ULZrxLkniUVg==",
      "dev": true,
      "license": "MIT",
      "optional": true
    },
    "node_modules/escalade": {
      "version": "3.2.0",
      "resolved": "https://registry.npmjs.org/escalade/-/escalade-3.2.0.tgz",
      "integrity": "sha512-WUj2qlxaQtO4g6Pq5c29GTcWGDyd8itL8zTlipgECz3JesAiiOKotd8JU6otB3PACgG6xkJUyVhboMS+bje/jA==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=6"
      }
    },
    "node_modules/escape-string-regexp": {
      "version": "4.0.0",
      "resolved": "https://registry.npmjs.org/escape-string-regexp/-/escape-string-regexp-4.0.0.tgz",
      "integrity": "sha512-TtpcNJ3XAzx3Gq8sWRzJaVajRs0uVxA2YAkdb1jm2YkPz4G6egUFAyA3n5vtEIZefPk5Wa4UXbKuS5fKkJWdgA==",
      "dev": true,
      "license": "MIT",
      "optional": true,
      "engines": {
        "node": ">=10"
      },
      "funding": {
        "url": "https://github.com/sponsors/sindresorhus"
      }
    },
    "node_modules/exponential-backoff": {
      "version": "3.1.3",
      "resolved": "https://registry.npmjs.org/exponential-backoff/-/exponential-backoff-3.1.3.tgz",
      "integrity": "sha512-ZgEeZXj30q+I0EN+CbSSpIyPaJ5HVQD18Z1m+u1FXbAeT94mr1zw50q4q6jiiC447Nl/YTcIYSAftiGqetwXCA==",
      "dev": true,
      "license": "Apache-2.0"
    },
    "node_modules/fast-deep-equal": {
      "version": "3.1.3",
      "resolved": "https://registry.npmjs.org/fast-deep-equal/-/fast-deep-equal-3.1.3.tgz",
      "integrity": "sha512-f3qQ9oQy9j2AhBe/H9VC91wLmKBCCU/gDOnKNAYG5hswO7BLKj09Hc5HYNz9cGI++xlpDCIgDaitVs03ATR84Q==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/fast-uri": {
      "version": "3.1.9",
      "resolved": "https://registry.npmjs.org/fast-uri/-/fast-uri-3.1.9.tgz",
      "integrity": "sha512-hS/0Wt3Ya043oKXs0sIxrMpKQITXhMLIrVAKKXi4gozGC9v7YRWVnXIZzjNPTO02M9BdxLCWqK1yRXgNziVyJQ==",
      "dev": true,
      "funding": [
        {
          "type": "github",
          "url": "https://github.com/sponsors/fastify"
        },
        {
          "type": "opencollective",
          "url": "https://opencollective.com/fastify"
        }
      ],
      "license": "BSD-3-Clause"
    },
    "node_modules/fdir": {
      "version": "6.5.0",
      "resolved": "https://registry.npmjs.org/fdir/-/fdir-6.5.0.tgz",
      "integrity": "sha512-tIbYtZbucOs0BRGqPJkshJUYdL+SDH7dVM8gjy+ERp3WAUjLEFJE+02kanyHtwjWOnwrKYBiwAmM0p4kLJAnXg==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=12.0.0"
      },
      "peerDependencies": {
        "picomatch": "^3 || ^4"
      },
      "peerDependenciesMeta": {
        "picomatch": {
          "optional": true
        }
      }
    },
    "node_modules/filelist": {
      "version": "1.0.6",
      "resolved": "https://registry.npmjs.org/filelist/-/filelist-1.0.6.tgz",
      "integrity": "sha512-5giy2PkLYY1cP39p17Ech+2xlpTRL9HLspOfEgm0L6CwBXBTgsK5ou0JtzYuepxkaQ/tvhCFIJ5uXo0OrM2DxA==",
      "dev": true,
      "license": "Apache-2.0",
      "dependencies": {
        "minimatch": "^5.0.1"
      }
    },
    "node_modules/filelist/node_modules/balanced-match": {
      "version": "1.0.2",
      "resolved": "https://registry.npmjs.org/balanced-match/-/balanced-match-1.0.2.tgz",
      "integrity": "sha512-3oSeUO0TMV67hN1AmbXsK4yaqU7tjiHlbxRDZOpH0KW9+CeX4bRAaX0Anxt0tx2MrpRpWwQaPwIlISEJhYU5Pw==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/filelist/node_modules/brace-expansion": {
      "version": "2.1.8",
      "resolved": "https://registry.npmjs.org/brace-expansion/-/brace-expansion-2.1.8.tgz",
      "integrity": "sha512-BnlDzDYQoplTsZSvPi86CNzmbcb07X8ufR8fk1zivaiEJlXJkiq1MQyDCVmlWcsWbj6aWXqHnrwwevbrm/Saig==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "balanced-match": "^1.0.0"
      }
    },
    "node_modules/filelist/node_modules/minimatch": {
      "version": "5.1.9",
      "resolved": "https://registry.npmjs.org/minimatch/-/minimatch-5.1.9.tgz",
      "integrity": "sha512-7o1wEA2RyMP7Iu7GNba9vc0RWWGACJOCZBJX2GJWip0ikV+wcOsgVuY9uE8CPiyQhkGFSlhuSkZPavN7u1c2Fw==",
      "dev": true,
      "license": "ISC",
      "dependencies": {
        "brace-expansion": "^2.0.1"
      },
      "engines": {
        "node": ">=10"
      }
    },
    "node_modules/form-data": {
      "version": "4.0.6",
      "resolved": "https://registry.npmjs.org/form-data/-/form-data-4.0.6.tgz",
      "integrity": "sha512-vKatAh4SlVfgbv+YtmhiRjhEMJsYpsG1Y2rMQtR+SVSbytsSD1YGzDIcrAJmdFec88u/+VoGmxnl+80gL1tRCQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "asynckit": "^0.4.0",
        "combined-stream": "^1.0.8",
        "es-set-tostringtag": "^2.1.0",
        "hasown": "^2.0.4",
        "mime-types": "^2.1.35"
      },
      "engines": {
        "node": ">= 6"
      }
    },
    "node_modules/fs-extra": {
      "version": "10.1.0",
      "resolved": "https://registry.npmjs.org/fs-extra/-/fs-extra-10.1.0.tgz",
      "integrity": "sha512-oRXApq54ETRj4eMiFzGnHWGy+zo5raudjuxN0b8H7s/RU2oW0Wvsx9O0ACRN/kRq9E8Vu/ReskGB5o3ji+FzHQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "graceful-fs": "^4.2.0",
        "jsonfile": "^6.0.1",
        "universalify": "^2.0.0"
      },
      "engines": {
        "node": ">=12"
      }
    },
    "node_modules/fs.realpath": {
      "version": "1.0.0",
      "resolved": "https://registry.npmjs.org/fs.realpath/-/fs.realpath-1.0.0.tgz",
      "integrity": "sha512-OO0pH2lK6a0hZnAdau5ItzHPI6pUlvI7jMVnxUQRtw4owF2wk8lOSabtGDCTP4Ggrg2MbGnWO9X8K1t4+fGMDw==",
      "dev": true,
      "license": "ISC"
    },
    "node_modules/fsevents": {
      "version": "2.3.3",
      "resolved": "https://registry.npmjs.org/fsevents/-/fsevents-2.3.3.tgz",
      "integrity": "sha512-5xoDfX+fL7faATnagmWPpbFtwh/R77WmMMqqHGS65C3vvB0YHrgF+B1YmZ3441tMj5n63k0212XNoJwzlhffQw==",
      "dev": true,
      "hasInstallScript": true,
      "license": "MIT",
      "optional": true,
      "os": [
        "darwin"
      ],
      "engines": {
        "node": "^8.16.0 || ^10.6.0 || >=11.0.0"
      }
    },
    "node_modules/function-bind": {
      "version": "1.1.2",
      "resolved": "https://registry.npmjs.org/function-bind/-/function-bind-1.1.2.tgz",
      "integrity": "sha512-7XHNxH7qX9xG5mIwxkhumTox/MIRNcOgDrxWsMt2pAr23WHp6MrRlN7FBSFpCpr+oVO0F744iUgR82nJMfG2SA==",
      "dev": true,
      "license": "MIT",
      "funding": {
        "url": "https://github.com/sponsors/ljharb"
      }
    },
    "node_modules/get-caller-file": {
      "version": "2.0.5",
      "resolved": "https://registry.npmjs.org/get-caller-file/-/get-caller-file-2.0.5.tgz",
      "integrity": "sha512-DyFP3BM/3YHTQOCUL/w0OZHR0lpKeGrxotcHWcqNEdnltqFwXVfhEBQ94eIo34AfQpo0rGki4cyIiftY06h2Fg==",
      "dev": true,
      "license": "ISC",
      "engines": {
        "node": "6.* || 8.* || >= 10.*"
      }
    },
    "node_modules/get-intrinsic": {
      "version": "1.3.0",
      "resolved": "https://registry.npmjs.org/get-intrinsic/-/get-intrinsic-1.3.0.tgz",
      "integrity": "sha512-9fSjSaos/fRIVIp+xSJlE6lfwhES7LNtKaCBIamHsjr2na1BiABJPo0mOjjz8GJDURarmCPGqaiVg5mfjb98CQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "call-bind-apply-helpers": "^1.0.2",
        "es-define-property": "^1.0.1",
        "es-errors": "^1.3.0",
        "es-object-atoms": "^1.1.1",
        "function-bind": "^1.1.2",
        "get-proto": "^1.0.1",
        "gopd": "^1.2.0",
        "has-symbols": "^1.1.0",
        "hasown": "^2.0.2",
        "math-intrinsics": "^1.1.0"
      },
      "engines": {
        "node": ">= 0.4"
      },
      "funding": {
        "url": "https://github.com/sponsors/ljharb"
      }
    },
    "node_modules/get-proto": {
      "version": "1.0.1",
      "resolved": "https://registry.npmjs.org/get-proto/-/get-proto-1.0.1.tgz",
      "integrity": "sha512-sTSfBjoXBp89JvIKIefqw7U2CCebsc74kiY6awiGogKtoSGbgjYE/G/+l9sF3MWFPNc9IcoOC4ODfKHfxFmp0g==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "dunder-proto": "^1.0.1",
        "es-object-atoms": "^1.0.0"
      },
      "engines": {
        "node": ">= 0.4"
      }
    },
    "node_modules/get-stream": {
      "version": "5.2.0",
      "resolved": "https://registry.npmjs.org/get-stream/-/get-stream-5.2.0.tgz",
      "integrity": "sha512-nBF+F1rAZVCu/p7rjzgA+Yb4lfYXrpl7a6VmJrU8wF9I1CKvP/QwPNZHnOlwbTkY6dvtFIzFMSyQXbLoTQPRpA==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "pump": "^3.0.0"
      },
      "engines": {
        "node": ">=8"
      },
      "funding": {
        "url": "https://github.com/sponsors/sindresorhus"
      }
    },
    "node_modules/glob": {
      "version": "7.2.3",
      "resolved": "https://registry.npmjs.org/glob/-/glob-7.2.3.tgz",
      "integrity": "sha512-nFR0zLpU2YCaRxwoCJvL6UvCH2JFyFVIvwTLsIf21AuHlMskA1hhTdk+LlYJtOlYt9v6dvszD2BGRqBL+iQK9Q==",
      "deprecated": "Old versions of glob are not supported, and contain widely publicized security vulnerabilities, which have been fixed in the current version. Please update. Support for old versions may be purchased (at exorbitant rates) by contacting i@izs.me",
      "dev": true,
      "license": "ISC",
      "dependencies": {
        "fs.realpath": "^1.0.0",
        "inflight": "^1.0.4",
        "inherits": "2",
        "minimatch": "^3.1.1",
        "once": "^1.3.0",
        "path-is-absolute": "^1.0.0"
      },
      "engines": {
        "node": "*"
      },
      "funding": {
        "url": "https://github.com/sponsors/isaacs"
      }
    },
    "node_modules/glob/node_modules/balanced-match": {
      "version": "1.0.2",
      "resolved": "https://registry.npmjs.org/balanced-match/-/balanced-match-1.0.2.tgz",
      "integrity": "sha512-3oSeUO0TMV67hN1AmbXsK4yaqU7tjiHlbxRDZOpH0KW9+CeX4bRAaX0Anxt0tx2MrpRpWwQaPwIlISEJhYU5Pw==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/glob/node_modules/brace-expansion": {
      "version": "1.1.22",
      "resolved": "https://registry.npmjs.org/brace-expansion/-/brace-expansion-1.1.22.tgz",
      "integrity": "sha512-CKLDTuSsN0+r1ThM0WkzzBI7dnPI6xEGfa/JnVYIK9JNBA1N1NyPwXVHor//NKD/y3sDxp764sZdLhFK7pH8XQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "balanced-match": "^1.0.0",
        "concat-map": "0.0.1"
      }
    },
    "node_modules/glob/node_modules/minimatch": {
      "version": "3.1.5",
      "resolved": "https://registry.npmjs.org/minimatch/-/minimatch-3.1.5.tgz",
      "integrity": "sha512-VgjWUsnnT6n+NUk6eZq77zeFdpW2LWDzP6zFGrCbHXiYNul5Dzqk2HHQ5uFH2DNW5Xbp8+jVzaeNt94ssEEl4w==",
      "dev": true,
      "license": "ISC",
      "dependencies": {
        "brace-expansion": "^1.1.7"
      },
      "engines": {
        "node": "*"
      }
    },
    "node_modules/global-agent": {
      "version": "3.0.0",
      "resolved": "https://registry.npmjs.org/global-agent/-/global-agent-3.0.0.tgz",
      "integrity": "sha512-PT6XReJ+D07JvGoxQMkT6qji/jVNfX/h364XHZOWeRzy64sSFr+xJ5OX7LI3b4MPQzdL4H8Y8M0xzPpsVMwA8Q==",
      "dev": true,
      "license": "BSD-3-Clause",
      "optional": true,
      "dependencies": {
        "boolean": "^3.0.1",
        "es6-error": "^4.1.1",
        "matcher": "^3.0.0",
        "roarr": "^2.15.3",
        "semver": "^7.3.2",
        "serialize-error": "^7.0.1"
      },
      "engines": {
        "node": ">=10.0"
      }
    },
    "node_modules/globalthis": {
      "version": "1.0.4",
      "resolved": "https://registry.npmjs.org/globalthis/-/globalthis-1.0.4.tgz",
      "integrity": "sha512-DpLKbNU4WylpxJykQujfCcwYWiV/Jhm50Goo0wrVILAv5jOr9d+H+UR3PhSCD2rCCEIg0uc+G+muBTwD54JhDQ==",
      "dev": true,
      "license": "MIT",
      "optional": true,
      "dependencies": {
        "define-properties": "^1.2.1",
        "gopd": "^1.0.1"
      },
      "engines": {
        "node": ">= 0.4"
      },
      "funding": {
        "url": "https://github.com/sponsors/ljharb"
      }
    },
    "node_modules/gopd": {
      "version": "1.2.0",
      "resolved": "https://registry.npmjs.org/gopd/-/gopd-1.2.0.tgz",
      "integrity": "sha512-ZUKRh6/kUFoAiTAtTYPZJ3hw9wNxx+BIBOijnlG9PnrJsCcSjs1wyyD6vJpaYtgnzDrKYRSqf3OO6Rfa93xsRg==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">= 0.4"
      },
      "funding": {
        "url": "https://github.com/sponsors/ljharb"
      }
    },
    "node_modules/got": {
      "version": "11.8.6",
      "resolved": "https://registry.npmjs.org/got/-/got-11.8.6.tgz",
      "integrity": "sha512-6tfZ91bOr7bOXnK7PRDCGBLa1H4U080YHNaAQ2KsMGlLEzRbk44nsZF2E1IeRc3vtJHPVbKCYgdFbaGO2ljd8g==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "@sindresorhus/is": "^4.0.0",
        "@szmarczak/http-timer": "^4.0.5",
        "@types/cacheable-request": "^6.0.1",
        "@types/responselike": "^1.0.0",
        "cacheable-lookup": "^5.0.3",
        "cacheable-request": "^7.0.2",
        "decompress-response": "^6.0.0",
        "http2-wrapper": "^1.0.0-beta.5.2",
        "lowercase-keys": "^2.0.0",
        "p-cancelable": "^2.0.0",
        "responselike": "^2.0.0"
      },
      "engines": {
        "node": ">=10.19.0"
      },
      "funding": {
        "url": "https://github.com/sindresorhus/got?sponsor=1"
      }
    },
    "node_modules/graceful-fs": {
      "version": "4.2.12",
      "resolved": "https://registry.npmjs.org/graceful-fs/-/graceful-fs-4.2.12.tgz",
      "integrity": "sha512-iuyGF2E4oafQfPsRrG2wtY2ILupMhvtdrhzrxB+0VcjsPpSPttpfYdjnGFGsTi5MaJFjI1jOKHPQ6UTbTj9TAw==",
      "dev": true,
      "license": "BlueOak-1.0.0"
    },
    "node_modules/has-flag": {
      "version": "4.0.0",
      "resolved": "https://registry.npmjs.org/has-flag/-/has-flag-4.0.0.tgz",
      "integrity": "sha512-EykJT/Q1KjTWctppgIAgfSO0tKVuZUjhgMr17kqTumMl6Afv3EISleU7qZUzoXDFTAHTDC4NOoG/ZxU3EvlMPQ==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=8"
      }
    },
    "node_modules/has-property-descriptors": {
      "version": "1.0.2",
      "resolved": "https://registry.npmjs.org/has-property-descriptors/-/has-property-descriptors-1.0.2.tgz",
      "integrity": "sha512-55JNKuIW+vq4Ke1BjOTjM2YctQIvCT7GFzHwmfZPGo5wnrgkid0YQtnAleFSqumZm4az3n2BS+erby5ipJdgrg==",
      "dev": true,
      "license": "MIT",
      "optional": true,
      "dependencies": {
        "es-define-property": "^1.0.0"
      },
      "funding": {
        "url": "https://github.com/sponsors/ljharb"
      }
    },
    "node_modules/has-symbols": {
      "version": "1.1.0",
      "resolved": "https://registry.npmjs.org/has-symbols/-/has-symbols-1.1.0.tgz",
      "integrity": "sha512-1cDNdwJ2Jaohmb3sg4OmKaMBwuC48sYni5HUw2DvsC8LjGTLK9h+eb1X6RyuOHe4hT0ULCW68iomhjUoKUqlPQ==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">= 0.4"
      },
      "funding": {
        "url": "https://github.com/sponsors/ljharb"
      }
    },
    "node_modules/has-tostringtag": {
      "version": "1.0.2",
      "resolved": "https://registry.npmjs.org/has-tostringtag/-/has-tostringtag-1.0.2.tgz",
      "integrity": "sha512-NqADB8VjPFLM2V0VvHUewwwsw0ZWBaIdgo+ieHtK3hasLz4qeCRjYcqfB6AQrBggRKppKF8L52/VqdVsO47Dlw==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "has-symbols": "^1.0.3"
      },
      "engines": {
        "node": ">= 0.4"
      },
      "funding": {
        "url": "https://github.com/sponsors/ljharb"
      }
    },
    "node_modules/hasown": {
      "version": "2.0.4",
      "resolved": "https://registry.npmjs.org/hasown/-/hasown-2.0.4.tgz",
      "integrity": "sha512-T2UbfbBEF32wiepXIsMlTW9+dDYC6wMh/t/vYA4tuOMKqWz/n3vr1NFSxQiyP+zk2mXsoMA/i/7qV6LKut1t1A==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "function-bind": "^1.1.2"
      },
      "engines": {
        "node": ">= 0.4"
      }
    },
    "node_modules/hosted-git-info": {
      "version": "4.1.0",
      "resolved": "https://registry.npmjs.org/hosted-git-info/-/hosted-git-info-4.1.0.tgz",
      "integrity": "sha512-kyCuEOWjJqZuDbRHzL8V93NzQhwIB71oFWSyzVo+KPZI+pnQPPxucdkrOZvkLRnrf5URsQM+IJ09Dw29cRALIA==",
      "dev": true,
      "license": "ISC",
      "dependencies": {
        "lru-cache": "^6.0.0"
      },
      "engines": {
        "node": ">=10"
      }
    },
    "node_modules/http-cache-semantics": {
      "version": "4.3.0",
      "resolved": "https://registry.npmjs.org/http-cache-semantics/-/http-cache-semantics-4.3.0.tgz",
      "integrity": "sha512-M5t5LlJpS1UHMjvwRQVdFHvPISGeLAxNcrWuJkeGh0KxsqCHZ1O3NXZU/8x7cD0BDcGW8kapxMKTvwlqrNkHkA==",
      "dev": true,
      "license": "BSD-2-Clause"
    },
    "node_modules/http-proxy-agent": {
      "version": "7.0.2",
      "resolved": "https://registry.npmjs.org/http-proxy-agent/-/http-proxy-agent-7.0.2.tgz",
      "integrity": "sha512-T1gkAiYYDWYx3V5Bmyu7HcfcvL7mUrTWiM6yOfa3PIphViJ/gFPbvidQ+veqSOHci/PxBcDabeUNCzpOODJZig==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "agent-base": "^7.1.0",
        "debug": "^4.3.4"
      },
      "engines": {
        "node": ">= 14"
      }
    },
    "node_modules/http2-wrapper": {
      "version": "1.0.3",
      "resolved": "https://registry.npmjs.org/http2-wrapper/-/http2-wrapper-1.0.3.tgz",
      "integrity": "sha512-V+23sDMr12Wnz7iTcDeJr3O6AIxlnvT/bmaAAAP/Xda35C90p9599p0F1eHR/N1KILWSoWVAiOMFjBBXaXSMxg==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "quick-lru": "^5.1.1",
        "resolve-alpn": "^1.0.0"
      },
      "engines": {
        "node": ">=10.19.0"
      }
    },
    "node_modules/https-proxy-agent": {
      "version": "7.0.6",
      "resolved": "https://registry.npmjs.org/https-proxy-agent/-/https-proxy-agent-7.0.6.tgz",
      "integrity": "sha512-vK9P5/iUfdl95AI+JVyUuIcVtd4ofvtrOr3HNtM2yxC9bnMbEdp3x01OhQNnjb8IJYi38VlTE3mBXwcfvywuSw==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "agent-base": "^7.1.2",
        "debug": "4"
      },
      "engines": {
        "node": ">= 14"
      }
    },
    "node_modules/inflight": {
      "version": "1.0.6",
      "resolved": "https://registry.npmjs.org/inflight/-/inflight-1.0.6.tgz",
      "integrity": "sha512-k92I/b08q4wvFscXCLvqfsHCrjrF7yiXsQuIVvVE7N82W3+aqpzuUdBbfhWcy/FZR3/4IgflMgKLOsvPDrGCJA==",
      "deprecated": "This module is not supported, and leaks memory. Do not use it. Check out lru-cache if you want a good and tested way to coalesce async requests by a key value, which is much more comprehensive and powerful.",
      "dev": true,
      "license": "ISC",
      "dependencies": {
        "once": "^1.3.0",
        "wrappy": "1"
      }
    },
    "node_modules/inherits": {
      "version": "2.0.4",
      "resolved": "https://registry.npmjs.org/inherits/-/inherits-2.0.4.tgz",
      "integrity": "sha512-k/vGaX4/Yla3WzyMCvTQOXYeIHvqOKtnqBduzTHpzpQZzAskKMhZ2K+EnBiSM9zGSoIFeMpXKxa4dYeZIQqewQ==",
      "dev": true,
      "license": "ISC"
    },
    "node_modules/is-fullwidth-code-point": {
      "version": "3.0.0",
      "resolved": "https://registry.npmjs.org/is-fullwidth-code-point/-/is-fullwidth-code-point-3.0.0.tgz",
      "integrity": "sha512-zymm5+u+sCsSWyD9qNaejV3DFvhCKclKdizYaJUuHA83RLjb7nSuGnddCHGv0hk+KY7BMAlsWeK4Ueg6EV6XQg==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=8"
      }
    },
    "node_modules/isarray": {
      "version": "1.0.0",
      "resolved": "https://registry.npmjs.org/isarray/-/isarray-1.0.0.tgz",
      "integrity": "sha512-VLghIWNM6ELQzo7zwmcg0NmTVyWKYjvIeM83yjp0wRDTmUnrM678fQbcKBo6n2CJEF0szoG//ytg+TKla89ALQ==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/isbinaryfile": {
      "version": "5.0.7",
      "resolved": "https://registry.npmjs.org/isbinaryfile/-/isbinaryfile-5.0.7.tgz",
      "integrity": "sha512-gnWD14Jh3FzS3CPhF0AxNOJ8CxqeblPTADzI38r0wt8ZyQl5edpy75myt08EG2oKvpyiqSqsx+Wkz9vtkbTqYQ==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">= 18.0.0"
      },
      "funding": {
        "url": "https://github.com/sponsors/gjtorikian/"
      }
    },
    "node_modules/isexe": {
      "version": "3.1.5",
      "resolved": "https://registry.npmjs.org/isexe/-/isexe-3.1.5.tgz",
      "integrity": "sha512-6B3tLtFqtQS4ekarvLVMZ+X+VlvQekbe4taUkf/rhVO3d/h0M2rfARm/pXLcPEsjjMsFgrFgSrhQIxcSVrBz8w==",
      "dev": true,
      "license": "BlueOak-1.0.0",
      "engines": {
        "node": ">=18"
      }
    },
    "node_modules/jake": {
      "version": "10.9.4",
      "resolved": "https://registry.npmjs.org/jake/-/jake-10.9.4.tgz",
      "integrity": "sha512-wpHYzhxiVQL+IV05BLE2Xn34zW1S223hvjtqk0+gsPrwd/8JNLXJgZZM/iPFsYc1xyphF+6M6EvdE5E9MBGkDA==",
      "dev": true,
      "license": "Apache-2.0",
      "dependencies": {
        "async": "^3.2.6",
        "filelist": "^1.0.4",
        "picocolors": "^1.1.1"
      },
      "bin": {
        "jake": "bin/cli.js"
      },
      "engines": {
        "node": ">=10"
      }
    },
    "node_modules/jiti": {
      "version": "2.7.0",
      "resolved": "https://registry.npmjs.org/jiti/-/jiti-2.7.0.tgz",
      "integrity": "sha512-AC/7JofJvZGrrneWNaEnJeOLUx+JlGt7tNa0wZiRPT4MY1wmfKjt2+6O2p2uz2+skll8OZZmJMNqeke7kKbNgQ==",
      "dev": true,
      "license": "MIT",
      "bin": {
        "jiti": "lib/jiti-cli.mjs"
      }
    },
    "node_modules/js-yaml": {
      "version": "4.3.2",
      "resolved": "https://registry.npmjs.org/js-yaml/-/js-yaml-4.3.2.tgz",
      "integrity": "sha512-SFNOvSJ+Dgf/9An904Yx+CgSlIPCkIpao4qo51lpee25TIRejdH3rhR4EZMGoNx3/TP3O+wzWuiTFl4sqbltzA==",
      "dev": true,
      "funding": [
        {
          "type": "github",
          "url": "https://github.com/sponsors/puzrin"
        },
        {
          "type": "github",
          "url": "https://github.com/sponsors/nodeca"
        }
      ],
      "license": "MIT",
      "dependencies": {
        "argparse": "^2.0.1"
      },
      "bin": {
        "js-yaml": "bin/js-yaml.js"
      }
    },
    "node_modules/json-buffer": {
      "version": "3.0.1",
      "resolved": "https://registry.npmjs.org/json-buffer/-/json-buffer-3.0.1.tgz",
      "integrity": "sha512-4bV5BfR2mqfQTJm+V5tPPdf+ZpuhiIvTuAB5g8kcrXOZpTT/QwwVRWBywX1ozr6lEuPdbHxwaJlm9G6mI2sfSQ==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/json-schema-traverse": {
      "version": "1.0.0",
      "resolved": "https://registry.npmjs.org/json-schema-traverse/-/json-schema-traverse-1.0.0.tgz",
      "integrity": "sha512-NM8/P9n3XjXhIZn1lLhkFaACTOURQXjWhV4BA/RnOv8xvgqtqpAX9IO4mRQxSx1Rlo4tqzeqb0sOlruaOy3dug==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/json-stringify-safe": {
      "version": "5.0.1",
      "resolved": "https://registry.npmjs.org/json-stringify-safe/-/json-stringify-safe-5.0.1.tgz",
      "integrity": "sha512-ZClg6AaYvamvYEE82d3Iyd3vSSIjQ+odgjaTzRuO3s7toCdFKczob2i0zCh7JE8kWn17yvAWhUVxvqGwUalsRA==",
      "dev": true,
      "license": "ISC",
      "optional": true
    },
    "node_modules/json5": {
      "version": "2.2.3",
      "resolved": "https://registry.npmjs.org/json5/-/json5-2.2.3.tgz",
      "integrity": "sha512-XmOWe7eyHYH14cLdVPoyg+GOH3rYX++KpzrylJwSW98t3Nk+U8XOl8FWKOgwtzdb8lXGf6zYwDUzeHMWfxasyg==",
      "dev": true,
      "license": "MIT",
      "bin": {
        "json5": "lib/cli.js"
      },
      "engines": {
        "node": ">=6"
      }
    },
    "node_modules/jsonfile": {
      "version": "6.2.1",
      "resolved": "https://registry.npmjs.org/jsonfile/-/jsonfile-6.2.1.tgz",
      "integrity": "sha512-zwOTdL3rFQ/lRdBnntKVOX6k5cKJwEc1HdilT71BWEu7J41gXIB2MRp+vxduPSwZJPWBxEzv4yH1wYLJGUHX4Q==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "universalify": "^2.0.0"
      },
      "optionalDependencies": {
        "graceful-fs": "^4.1.6"
      }
    },
    "node_modules/keyv": {
      "version": "4.5.4",
      "resolved": "https://registry.npmjs.org/keyv/-/keyv-4.5.4.tgz",
      "integrity": "sha512-oxVHkHR/EJf2CNXnWxRLW6mg7JyCCUcG0DtEGmL2ctUo1PNTin1PUil+r/+4r5MpVgC/fn1kjsx7mjSujKqIpw==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "json-buffer": "3.0.1"
      }
    },
    "node_modules/lazy-val": {
      "version": "1.0.5",
      "resolved": "https://registry.npmjs.org/lazy-val/-/lazy-val-1.0.5.tgz",
      "integrity": "sha512-0/BnGCCfyUMkBpeDgWihanIAF9JmZhHBgUhEqzvf+adhNGLoP6TaiI5oF8oyb3I45P+PcnrqihSf01M0l0G5+Q==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/lightningcss": {
      "version": "1.33.0",
      "resolved": "https://registry.npmjs.org/lightningcss/-/lightningcss-1.33.0.tgz",
      "integrity": "sha512-WkUDrojuJs0xkgGf2udWxa3yGBRxPtxUkB79i6aCZLRgc7PM8fZe9TosfPDcvEpQZbuFASnHYmRLBLUbmLOIIA==",
      "dev": true,
      "license": "MPL-2.0",
      "dependencies": {
        "detect-libc": "^2.0.3"
      },
      "engines": {
        "node": ">= 12.0.0"
      },
      "funding": {
        "type": "opencollective",
        "url": "https://opencollective.com/parcel"
      },
      "optionalDependencies": {
        "lightningcss-android-arm64": "1.33.0",
        "lightningcss-darwin-arm64": "1.33.0",
        "lightningcss-darwin-x64": "1.33.0",
        "lightningcss-freebsd-x64": "1.33.0",
        "lightningcss-linux-arm-gnueabihf": "1.33.0",
        "lightningcss-linux-arm64-gnu": "1.33.0",
        "lightningcss-linux-arm64-musl": "1.33.0",
        "lightningcss-linux-x64-gnu": "1.33.0",
        "lightningcss-linux-x64-musl": "1.33.0",
        "lightningcss-win32-arm64-msvc": "1.33.0",
        "lightningcss-win32-x64-msvc": "1.33.0"
      }
    },
    "node_modules/lightningcss-android-arm64": {
      "version": "1.33.0",
      "resolved": "https://registry.npmjs.org/lightningcss-android-arm64/-/lightningcss-android-arm64-1.33.0.tgz",
      "integrity": "sha512-gEpRTalKdosp4Bb8qWtc2iOgE5SeIHlpS1up9bFq2wAyYhl1UdTObYiHe98zEM9SQvSoqQZ1IQD0JNpg3Ml5pg==",
      "cpu": [
        "arm64"
      ],
      "dev": true,
      "license": "MPL-2.0",
      "optional": true,
      "os": [
        "android"
      ],
      "engines": {
        "node": ">= 12.0.0"
      },
      "funding": {
        "type": "opencollective",
        "url": "https://opencollective.com/parcel"
      }
    },
    "node_modules/lightningcss-darwin-arm64": {
      "version": "1.33.0",
      "resolved": "https://registry.npmjs.org/lightningcss-darwin-arm64/-/lightningcss-darwin-arm64-1.33.0.tgz",
      "integrity": "sha512-Sciaz8eenNTKn9b3t7+xr0ipTp9YxKQY4npwQ3mrRuL0BAVHBLyZxofhaKBAVtzmtRZ/zTyo0/to4B1uWG/Djg==",
      "cpu": [
        "arm64"
      ],
      "dev": true,
      "license": "MPL-2.0",
      "optional": true,
      "os": [
        "darwin"
      ],
      "engines": {
        "node": ">= 12.0.0"
      },
      "funding": {
        "type": "opencollective",
        "url": "https://opencollective.com/parcel"
      }
    },
    "node_modules/lightningcss-darwin-x64": {
      "version": "1.33.0",
      "resolved": "https://registry.npmjs.org/lightningcss-darwin-x64/-/lightningcss-darwin-x64-1.33.0.tgz",
      "integrity": "sha512-Z5UPAxzrjlWNNyGy6i65cJzzvgJ5D3T6wMvs+gWpY9d7qRhANrxqAp6LhxIgZhWEw18RfJTGcRxjuLIBr+m8XQ==",
      "cpu": [
        "x64"
      ],
      "dev": true,
      "license": "MPL-2.0",
      "optional": true,
      "os": [
        "darwin"
      ],
      "engines": {
        "node": ">= 12.0.0"
      },
      "funding": {
        "type": "opencollective",
        "url": "https://opencollective.com/parcel"
      }
    },
    "node_modules/lightningcss-freebsd-x64": {
      "version": "1.33.0",
      "resolved": "https://registry.npmjs.org/lightningcss-freebsd-x64/-/lightningcss-freebsd-x64-1.33.0.tgz",
      "integrity": "sha512-QQM/Ti/hQajJwCY+RiWuCZ9sdtI/XQk7nDK5vC8kkdwixezOlDgvDx7+RT+QjK6FcFT4MpsuoBnHIo/O3StRRg==",
      "cpu": [
        "x64"
      ],
      "dev": true,
      "license": "MPL-2.0",
      "optional": true,
      "os": [
        "freebsd"
      ],
      "engines": {
        "node": ">= 12.0.0"
      },
      "funding": {
        "type": "opencollective",
        "url": "https://opencollective.com/parcel"
      }
    },
    "node_modules/lightningcss-linux-arm-gnueabihf": {
      "version": "1.33.0",
      "resolved": "https://registry.npmjs.org/lightningcss-linux-arm-gnueabihf/-/lightningcss-linux-arm-gnueabihf-1.33.0.tgz",
      "integrity": "sha512-N7FVBe6iS24MlM6R/4RBTxGhQheZGs7tiQ9U32UtF75NzP5Q7xWPRqLBCKxlRQRk3rY1jCIPLzx7WzOhuUIRLQ==",
      "cpu": [
        "arm"
      ],
      "dev": true,
      "license": "MPL-2.0",
      "optional": true,
      "os": [
        "linux"
      ],
      "engines": {
        "node": ">= 12.0.0"
      },
      "funding": {
        "type": "opencollective",
        "url": "https://opencollective.com/parcel"
      }
    },
    "node_modules/lightningcss-linux-arm64-gnu": {
      "version": "1.33.0",
      "resolved": "https://registry.npmjs.org/lightningcss-linux-arm64-gnu/-/lightningcss-linux-arm64-gnu-1.33.0.tgz",
      "integrity": "sha512-j2v/itmy4HlNxlc6voKXYgBqNi0Ng2LShg4z7GufpEgs05P+2suBVyi9I6YHq5uoVFx9ETin3eCEhLVyXGQnKg==",
      "cpu": [
        "arm64"
      ],
      "dev": true,
      "license": "MPL-2.0",
      "optional": true,
      "os": [
        "linux"
      ],
      "engines": {
        "node": ">= 12.0.0"
      },
      "funding": {
        "type": "opencollective",
        "url": "https://opencollective.com/parcel"
      }
    },
    "node_modules/lightningcss-linux-arm64-musl": {
      "version": "1.33.0",
      "resolved": "https://registry.npmjs.org/lightningcss-linux-arm64-musl/-/lightningcss-linux-arm64-musl-1.33.0.tgz",
      "integrity": "sha512-yiO5ROMuYQgXbC60yjZU5CYSFZGKXL0HFATXt9mHJn1+zW55oCtMI9NfcVhYLMFDL7gV7oBPon/EmMMGg2OvtQ==",
      "cpu": [
        "arm64"
      ],
      "dev": true,
      "license": "MPL-2.0",
      "optional": true,
      "os": [
        "linux"
      ],
      "engines": {
        "node": ">= 12.0.0"
      },
      "funding": {
        "type": "opencollective",
        "url": "https://opencollective.com/parcel"
      }
    },
    "node_modules/lightningcss-linux-x64-gnu": {
      "version": "1.33.0",
      "resolved": "https://registry.npmjs.org/lightningcss-linux-x64-gnu/-/lightningcss-linux-x64-gnu-1.33.0.tgz",
      "integrity": "sha512-ar+Ju7LmcN0Jo4FpL4hpFybwNG9/3A/Br5KW2n2jyODg3MEZXaDYADdemoNS+BDNfMgKvylJLj4S5tyRActuAg==",
      "cpu": [
        "x64"
      ],
      "dev": true,
      "license": "MPL-2.0",
      "optional": true,
      "os": [
        "linux"
      ],
      "engines": {
        "node": ">= 12.0.0"
      },
      "funding": {
        "type": "opencollective",
        "url": "https://opencollective.com/parcel"
      }
    },
    "node_modules/lightningcss-linux-x64-musl": {
      "version": "1.33.0",
      "resolved": "https://registry.npmjs.org/lightningcss-linux-x64-musl/-/lightningcss-linux-x64-musl-1.33.0.tgz",
      "integrity": "sha512-RYiYbkokw0trfKqqzfF55lginwEPrD3OJDfTuJzFs1MK6iFnDenaz1fqLLtX4ITG3OktJQXOeTaw1awrBAlZPw==",
      "cpu": [
        "x64"
      ],
      "dev": true,
      "license": "MPL-2.0",
      "optional": true,
      "os": [
        "linux"
      ],
      "engines": {
        "node": ">= 12.0.0"
      },
      "funding": {
        "type": "opencollective",
        "url": "https://opencollective.com/parcel"
      }
    },
    "node_modules/lightningcss-win32-arm64-msvc": {
      "version": "1.33.0",
      "resolved": "https://registry.npmjs.org/lightningcss-win32-arm64-msvc/-/lightningcss-win32-arm64-msvc-1.33.0.tgz",
      "integrity": "sha512-1K+MPfLSFVpphzpdbfkhlWk6wBrTObBzS2T6db10PNOZgR9GoVsAWzwNyuhUYYbTp23j+4RrncfujZ4uAzXvwA==",
      "cpu": [
        "arm64"
      ],
      "dev": true,
      "license": "MPL-2.0",
      "optional": true,
      "os": [
        "win32"
      ],
      "engines": {
        "node": ">= 12.0.0"
      },
      "funding": {
        "type": "opencollective",
        "url": "https://opencollective.com/parcel"
      }
    },
    "node_modules/lightningcss-win32-x64-msvc": {
      "version": "1.33.0",
      "resolved": "https://registry.npmjs.org/lightningcss-win32-x64-msvc/-/lightningcss-win32-x64-msvc-1.33.0.tgz",
      "integrity": "sha512-OlEICDx/Xl0FqSp4bry8zFnCvGpig3Gl4gCquvYwHuqJKEC1+n9NgDniFvqHGmMv1ZkqDJrDqKKSykTDX+ehuA==",
      "cpu": [
        "x64"
      ],
      "dev": true,
      "license": "MPL-2.0",
      "optional": true,
      "os": [
        "win32"
      ],
      "engines": {
        "node": ">= 12.0.0"
      },
      "funding": {
        "type": "opencollective",
        "url": "https://opencollective.com/parcel"
      }
    },
    "node_modules/lodash": {
      "version": "4.18.1",
      "resolved": "https://registry.npmjs.org/lodash/-/lodash-4.18.1.tgz",
      "integrity": "sha512-dMInicTPVE8d1e5otfwmmjlxkZoUpiVLwyeTdUsi/Caj/gfzzblBcCE5sRHV/AsjuCmxWrte2TNGSYuCeCq+0Q==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/lowercase-keys": {
      "version": "2.0.0",
      "resolved": "https://registry.npmjs.org/lowercase-keys/-/lowercase-keys-2.0.0.tgz",
      "integrity": "sha512-tqNXrS78oMOE73NMxK4EMLQsQowWf8jKooH9g7xPavRT706R6bkQJ6DY2Te7QukaZsulxa30wQ7bk0pm4XiHmA==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=8"
      }
    },
    "node_modules/lru-cache": {
      "version": "6.0.0",
      "resolved": "https://registry.npmjs.org/lru-cache/-/lru-cache-6.0.0.tgz",
      "integrity": "sha512-Jo6dJ04CmSjuznwJSS3pUeWmd/H0ffTlkXXgwZi+eq1UCmqQwCh+eLsYOYCwY991i2Fah4h1BEMCx4qThGbsiA==",
      "dev": true,
      "license": "ISC",
      "dependencies": {
        "yallist": "^4.0.0"
      },
      "engines": {
        "node": ">=10"
      }
    },
    "node_modules/matcher": {
      "version": "3.0.0",
      "resolved": "https://registry.npmjs.org/matcher/-/matcher-3.0.0.tgz",
      "integrity": "sha512-OkeDaAZ/bQCxeFAozM55PKcKU0yJMPGifLwV4Qgjitu+5MoAfSQN4lsLJeXZ1b8w0x+/Emda6MZgXS1jvsapng==",
      "dev": true,
      "license": "MIT",
      "optional": true,
      "dependencies": {
        "escape-string-regexp": "^4.0.0"
      },
      "engines": {
        "node": ">=10"
      }
    },
    "node_modules/math-intrinsics": {
      "version": "1.1.0",
      "resolved": "https://registry.npmjs.org/math-intrinsics/-/math-intrinsics-1.1.0.tgz",
      "integrity": "sha512-/IXtbwEk5HTPyEwyKX6hGkYXxM9nbj64B+ilVJnC/R6B0pH5G4V3b0pVbL7DBj4tkhBAppbQUlf6F6Xl9LHu1g==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">= 0.4"
      }
    },
    "node_modules/mime": {
      "version": "2.6.0",
      "resolved": "https://registry.npmjs.org/mime/-/mime-2.6.0.tgz",
      "integrity": "sha512-USPkMeET31rOMiarsBNIHZKLGgvKc/LrjofAnBlOttf5ajRvqiRA8QsenbcooctK6d6Ts6aqZXBA+XbkKthiQg==",
      "dev": true,
      "license": "MIT",
      "bin": {
        "mime": "cli.js"
      },
      "engines": {
        "node": ">=4.0.0"
      }
    },
    "node_modules/mime-db": {
      "version": "1.52.0",
      "resolved": "https://registry.npmjs.org/mime-db/-/mime-db-1.52.0.tgz",
      "integrity": "sha512-sPU4uV7dYlvtWJxwwxHD0PuihVNiE7TyAbQ5SWxDCB9mUYvOgroQOwYQQOKPJ8CIbE+1ETVlOoK1UC2nU3gYvg==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">= 0.6"
      }
    },
    "node_modules/mime-types": {
      "version": "2.1.35",
      "resolved": "https://registry.npmjs.org/mime-types/-/mime-types-2.1.35.tgz",
      "integrity": "sha512-ZDY+bPm5zTTF+YpCrAU9nK0UgICYPT0QtT1NZWFv4s++TNkcgVaT0g6+4R2uI4MjQjzysHB1zxuWL50hzaeXiw==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "mime-db": "1.52.0"
      },
      "engines": {
        "node": ">= 0.6"
      }
    },
    "node_modules/mimic-response": {
      "version": "1.0.1",
      "resolved": "https://registry.npmjs.org/mimic-response/-/mimic-response-1.0.1.tgz",
      "integrity": "sha512-j5EctnkH7amfV/q5Hgmoal1g2QHFJRraOtmx0JpIqkxhBhI/lJSl1nMpQ45hVarwNETOoWEimndZ4QK0RHxuxQ==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=4"
      }
    },
    "node_modules/minimatch": {
      "version": "10.2.6",
      "resolved": "https://registry.npmjs.org/minimatch/-/minimatch-10.2.6.tgz",
      "integrity": "sha512-vpLQEs+VLCr1nU0BXS07maYoFwlDAH0gngQuuttxIwutDFEMHq2blX+8vpgxDdK3J1PwjCJiep77OitTZ4Ll1A==",
      "dev": true,
      "license": "BlueOak-1.0.0",
      "dependencies": {
        "brace-expansion": "^5.0.8"
      },
      "engines": {
        "node": "18 || 20 || >=22"
      },
      "funding": {
        "url": "https://github.com/sponsors/isaacs"
      }
    },
    "node_modules/minimist": {
      "version": "1.2.8",
      "resolved": "https://registry.npmjs.org/minimist/-/minimist-1.2.8.tgz",
      "integrity": "sha512-2yyAR8qBkN3YuheJanUpWC5U3bb5osDywNB8RzDVlDwDHbocAJveqqj1u8+SVD7jkWT4yvsHCpWqqWqAxb0zCA==",
      "dev": true,
      "license": "MIT",
      "funding": {
        "url": "https://github.com/sponsors/ljharb"
      }
    },
    "node_modules/mkdirp": {
      "version": "0.5.6",
      "resolved": "https://registry.npmjs.org/mkdirp/-/mkdirp-0.5.6.tgz",
      "integrity": "sha512-FP+p8RB8OWpF3YZBCrP5gtADmtXApB5AMLn+vdyA+PyxCjrCs00mjyUozssO33cwDeT3wNGdLxJ5M//YqtHAJw==",
      "dev": true,
      "license": "MIT",
      "peer": true,
      "dependencies": {
        "minimist": "^1.2.6"
      },
      "bin": {
        "mkdirp": "bin/cmd.js"
      }
    },
    "node_modules/ms": {
      "version": "2.1.3",
      "resolved": "https://registry.npmjs.org/ms/-/ms-2.1.3.tgz",
      "integrity": "sha512-6FlzubTLZG3J2a/NVCAleEhjzq5oxgHyaCU9yYXvcLsvoVaHJq/s5xXI6/XXP6tz7R9xAOtHnSO/tXtF3WRTlA==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/nanoid": {
      "version": "3.3.20",
      "resolved": "https://registry.npmjs.org/nanoid/-/nanoid-3.3.20.tgz",
      "integrity": "sha512-uKdg2G3GNCKQn9byYOpxbGqrT2fGO5KRt5J/8b3pok8rT6qxGWF6hxMyJiEYtAf+FVyYuD9hRaDqX5uPFYJ4ZQ==",
      "dev": true,
      "funding": [
        {
          "type": "github",
          "url": "https://github.com/sponsors/ai"
        }
      ],
      "license": "MIT",
      "bin": {
        "nanoid": "bin/nanoid.cjs"
      },
      "engines": {
        "node": "^10 || ^12 || ^13.7 || ^14 || >=15.0.1"
      }
    },
    "node_modules/napi-windows-process-start-time": {
      "version": "0.1.0",
      "resolved": "https://registry.npmjs.org/napi-windows-process-start-time/-/napi-windows-process-start-time-0.1.0.tgz",
      "integrity": "sha512-zHxhzKsIFu3elch3eFw69WEUGc79DFhbc3nD/WEOzWL/pFFLZRW13EHnuO0c+0YjncE5uCaS9ICHxOBXkb6vPw==",
      "cpu": [
        "x64",
        "arm64"
      ],
      "dev": true,
      "license": "MIT",
      "optional": true,
      "os": [
        "win32"
      ],
      "engines": {
        "node": ">=20"
      }
    },
    "node_modules/node-abi": {
      "version": "4.43.0",
      "resolved": "https://registry.npmjs.org/node-abi/-/node-abi-4.43.0.tgz",
      "integrity": "sha512-sey5XPoGJ2VBCcwtHhvwSbMMkYvXyvZkn+FjHsoFij3bcWjJRN4+3Zt7GsZOkgZ8J0maJFCWsYtralZDJVQncg==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "semver": "^7.6.3"
      },
      "engines": {
        "node": ">=22.12.0"
      }
    },
    "node_modules/node-api-version": {
      "version": "0.2.1",
      "resolved": "https://registry.npmjs.org/node-api-version/-/node-api-version-0.2.1.tgz",
      "integrity": "sha512-2xP/IGGMmmSQpI1+O/k72jF/ykvZ89JeuKX3TLJAYPDVLUalrshrLHkeVcCCZqG/eEa635cr8IBYzgnDvM2O8Q==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "semver": "^7.3.5"
      }
    },
    "node_modules/node-gyp": {
      "version": "12.4.0",
      "resolved": "https://registry.npmjs.org/node-gyp/-/node-gyp-12.4.0.tgz",
      "integrity": "sha512-OMcPNvqTCFUnNaBlmdgq+lfNqY7gTiSmNRDjY3uAXRyudeKZEZxu3CLtjMQrx4zZxCX2b/mpNqTtwuCJgXhHkw==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "env-paths": "^2.2.0",
        "exponential-backoff": "^3.1.1",
        "graceful-fs": "^4.2.6",
        "nopt": "^9.0.0",
        "proc-log": "^6.0.0",
        "semver": "^7.3.5",
        "tar": "^7.5.4",
        "tinyglobby": "^0.2.12",
        "undici": "^6.25.0",
        "which": "^6.0.0"
      },
      "bin": {
        "node-gyp": "bin/node-gyp.js"
      },
      "engines": {
        "node": "^20.17.0 || >=22.9.0"
      }
    },
    "node_modules/node-gyp/node_modules/env-paths": {
      "version": "2.2.1",
      "resolved": "https://registry.npmjs.org/env-paths/-/env-paths-2.2.1.tgz",
      "integrity": "sha512-+h1lkLKhZMTYjog1VEpJNG7NZJWcuc2DDk/qsqSTRRCOXiLjeQ1d1/udrUGhqMxUgAlwKNZ0cf2uqan5GLuS2A==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=6"
      }
    },
    "node_modules/node-gyp/node_modules/isexe": {
      "version": "4.0.0",
      "resolved": "https://registry.npmjs.org/isexe/-/isexe-4.0.0.tgz",
      "integrity": "sha512-FFUtZMpoZ8RqHS3XeXEmHWLA4thH+ZxCv2lOiPIn1Xc7CxrqhWzNSDzD+/chS/zbYezmiwWLdQC09JdQKmthOw==",
      "dev": true,
      "license": "BlueOak-1.0.0",
      "engines": {
        "node": ">=20"
      }
    },
    "node_modules/node-gyp/node_modules/undici": {
      "version": "6.29.2",
      "resolved": "https://registry.npmjs.org/undici/-/undici-6.29.2.tgz",
      "integrity": "sha512-C+UmjyhIX6k9Mtr3VtxoPU6FmxV44MSEX/y/TSJG67OkAAYdrCUyBf9V9WGGejinKm/x3vj9CYCTmF5NV0cq2w==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=18.17"
      }
    },
    "node_modules/node-gyp/node_modules/which": {
      "version": "6.0.1",
      "resolved": "https://registry.npmjs.org/which/-/which-6.0.1.tgz",
      "integrity": "sha512-oGLe46MIrCRqX7ytPUf66EAYvdeMIZYn3WaocqqKZAxrBpkqHfL/qvTyJ/bTk5+AqHCjXmrv3CEWgy368zhRUg==",
      "dev": true,
      "license": "ISC",
      "dependencies": {
        "isexe": "^4.0.0"
      },
      "bin": {
        "node-which": "bin/which.js"
      },
      "engines": {
        "node": "^20.17.0 || >=22.9.0"
      }
    },
    "node_modules/node-int64": {
      "version": "0.4.0",
      "resolved": "https://registry.npmjs.org/node-int64/-/node-int64-0.4.0.tgz",
      "integrity": "sha512-O5lz91xSOeoXP6DulyHfllpq+Eg00MWitZIbtPfoSEvqIHdl5gfcY6hYzDWnj0qD5tz52PI08u9qUvSVeUBeHw==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/nopt": {
      "version": "9.0.0",
      "resolved": "https://registry.npmjs.org/nopt/-/nopt-9.0.0.tgz",
      "integrity": "sha512-Zhq3a+yFKrYwSBluL4H9XP3m3y5uvQkB/09CwDruCiRmR/UJYnn9W4R48ry0uGC70aeTPKLynBtscP9efFFcPw==",
      "dev": true,
      "license": "ISC",
      "dependencies": {
        "abbrev": "^4.0.0"
      },
      "bin": {
        "nopt": "bin/nopt.js"
      },
      "engines": {
        "node": "^20.17.0 || >=22.9.0"
      }
    },
    "node_modules/normalize-url": {
      "version": "6.1.0",
      "resolved": "https://registry.npmjs.org/normalize-url/-/normalize-url-6.1.0.tgz",
      "integrity": "sha512-DlL+XwOy3NxAQ8xuC0okPgK46iuVNAK01YN7RueYBqqFeGsBjV9XmCAzAdgt+667bCl5kPh9EqKKDwnaPG1I7A==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=10"
      },
      "funding": {
        "url": "https://github.com/sponsors/sindresorhus"
      }
    },
    "node_modules/object-keys": {
      "version": "1.1.1",
      "resolved": "https://registry.npmjs.org/object-keys/-/object-keys-1.1.1.tgz",
      "integrity": "sha512-NuAESUOUMrlIXOfHKzD6bpPu3tYt3xvjNdRIQ+FeT0lNb4K8WR70CaDxhuNguS2XG+GjkyMwOzsN5ZktImfhLA==",
      "dev": true,
      "license": "MIT",
      "optional": true,
      "engines": {
        "node": ">= 0.4"
      }
    },
    "node_modules/once": {
      "version": "1.4.0",
      "resolved": "https://registry.npmjs.org/once/-/once-1.4.0.tgz",
      "integrity": "sha512-lNaJgI+2Q5URQBkccEKHTQOPaXdUxnZZElQTZY0MFUAuaEqe1E+Nyvgdz/aIyNi6Z9MzO5dv1H8n58/GELp3+w==",
      "dev": true,
      "license": "ISC",
      "dependencies": {
        "wrappy": "1"
      }
    },
    "node_modules/p-cancelable": {
      "version": "2.1.1",
      "resolved": "https://registry.npmjs.org/p-cancelable/-/p-cancelable-2.1.1.tgz",
      "integrity": "sha512-BZOr3nRQHOntUjTrH8+Lh54smKHoHyur8We1V8DSMVrl5A2malOOwuJRnKRDjSnkoeBh4at6BwEnb5I7Jl31wg==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=8"
      }
    },
    "node_modules/p-limit": {
      "version": "3.1.0",
      "resolved": "https://registry.npmjs.org/p-limit/-/p-limit-3.1.0.tgz",
      "integrity": "sha512-TYOanM3wGwNGsZN2cVTYPArw454xnXj5qmWF1bEoAc4+cU/ol7GVh7odevjp1FNHduHc3KZMcFduxU5Xc6uJRQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "yocto-queue": "^0.1.0"
      },
      "engines": {
        "node": ">=10"
      },
      "funding": {
        "url": "https://github.com/sponsors/sindresorhus"
      }
    },
    "node_modules/path-is-absolute": {
      "version": "1.0.1",
      "resolved": "https://registry.npmjs.org/path-is-absolute/-/path-is-absolute-1.0.1.tgz",
      "integrity": "sha512-AVbw3UJ2e9bq64vSaS9Am0fje1Pa8pbGqTTsmXfaIiMpnr5DlDhfJOuLj9Sf95ZPVDAUerDfEk88MPmPe7UCQg==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=0.10.0"
      }
    },
    "node_modules/path-key": {
      "version": "3.1.1",
      "resolved": "https://registry.npmjs.org/path-key/-/path-key-3.1.1.tgz",
      "integrity": "sha512-ojmeN0qd+y0jszEtoY48r0Peq5dwMEkIlCOu6Q5f41lfkswXuKtYrhgoTpLnyIcHm24Uhqx+5Tqm2InSwLhE6Q==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=8"
      }
    },
    "node_modules/pe-library": {
      "version": "0.4.1",
      "resolved": "https://registry.npmjs.org/pe-library/-/pe-library-0.4.1.tgz",
      "integrity": "sha512-eRWB5LBz7PpDu4PUlwT0PhnQfTQJlDDdPa35urV4Osrm0t0AqQFGn+UIkU3klZvwJ8KPO3VbBFsXquA6p6kqZw==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=12",
        "npm": ">=6"
      },
      "funding": {
        "type": "github",
        "url": "https://github.com/sponsors/jet2jet"
      }
    },
    "node_modules/picocolors": {
      "version": "1.1.1",
      "resolved": "https://registry.npmjs.org/picocolors/-/picocolors-1.1.1.tgz",
      "integrity": "sha512-xceH2snhtb5M9liqDsmEw56le376mTZkEX/jEb/RxNFyegNul7eNslCXP9FDj/Lcu0X8KEyMceP2ntpaHrDEVA==",
      "dev": true,
      "license": "ISC"
    },
    "node_modules/picomatch": {
      "version": "4.0.7",
      "resolved": "https://registry.npmjs.org/picomatch/-/picomatch-4.0.7.tgz",
      "integrity": "sha512-qcJu88Q2IWqJsDD529JKMdwGm/dvInW4HvQnRwiH9JtihJvzGOscDtHE3x1pBKeUOTysQ8kVmLnJ2kJu7yhcGA==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=12"
      },
      "funding": {
        "url": "https://github.com/sponsors/jonschlinkert"
      }
    },
    "node_modules/pkijs": {
      "version": "3.4.3",
      "resolved": "https://registry.npmjs.org/pkijs/-/pkijs-3.4.3.tgz",
      "integrity": "sha512-V9kOzaItwDgqlryhXysQsAXUEKi5O7kqWUaP3dXI7MLvkPqWWMb4wVb1QAtmEDCKI+XIAINsZoNKMFF7sZb1eg==",
      "dev": true,
      "license": "BSD-3-Clause",
      "workspaces": [
        "website"
      ],
      "dependencies": {
        "@noble/hashes": "1.8.0",
        "asn1js": "^3.0.6",
        "bytestreamjs": "^2.0.1",
        "pvtsutils": "^1.3.6",
        "pvutils": "^1.1.3",
        "tslib": "^2.8.1"
      },
      "engines": {
        "node": ">=16.0.0"
      }
    },
    "node_modules/playwright": {
      "version": "1.65.2",
      "resolved": "https://registry.npmjs.org/playwright/-/playwright-1.65.2.tgz",
      "integrity": "sha512-Bfg9lfUnqknFzjWrvz2GMckl656TWYwDHiR+T8MQK1V+Sp1D+ODuxpcsnMQ31BYH+LBiKs6kXRMInesqO8F41w==",
      "dev": true,
      "license": "Apache-2.0",
      "dependencies": {
        "playwright-core": "1.65.2"
      },
      "bin": {
        "playwright": "cli.js"
      },
      "engines": {
        "node": ">=20"
      }
    },
    "node_modules/playwright-core": {
      "version": "1.65.2",
      "resolved": "https://registry.npmjs.org/playwright-core/-/playwright-core-1.65.2.tgz",
      "integrity": "sha512-aHu9F46Mx5ha9iiB+VLZMUUtex3PBw4am9MHptc0IXaJhz++6YXsH96eEyThwCwMkIUiB8TdZcwXqnb3xKDzmA==",
      "dev": true,
      "license": "Apache-2.0",
      "bin": {
        "playwright-core": "cli.js"
      },
      "engines": {
        "node": ">=20"
      }
    },
    "node_modules/plist": {
      "version": "3.1.0",
      "resolved": "https://registry.npmjs.org/plist/-/plist-3.1.0.tgz",
      "integrity": "sha512-uysumyrvkUX0rX/dEVqt8gC3sTBzd4zoWfLeS29nb53imdaXVvLINYXTI2GNqzaMuvacNx4uJQ8+b3zXR0pkgQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "@xmldom/xmldom": "^0.8.8",
        "base64-js": "^1.5.1",
        "xmlbuilder": "^15.1.1"
      },
      "engines": {
        "node": ">=10.4.0"
      }
    },
    "node_modules/postcss": {
      "version": "8.5.34",
      "resolved": "https://registry.npmjs.org/postcss/-/postcss-8.5.34.tgz",
      "integrity": "sha512-P1Qzj0XXZjMda74C7qiVnBG90UKNbyNUAOeQRBW8X63RsIMV57gevRqjnkELdwtZ/S2/uQFksJhmwuN8xShLPw==",
      "dev": true,
      "funding": [
        {
          "type": "opencollective",
          "url": "https://opencollective.com/postcss/"
        },
        {
          "type": "tidelift",
          "url": "https://tidelift.com/funding/github/npm/postcss"
        },
        {
          "type": "github",
          "url": "https://github.com/sponsors/ai"
        }
      ],
      "license": "MIT",
      "dependencies": {
        "nanoid": "^3.3.20",
        "picocolors": "^1.1.1",
        "source-map-js": "^1.2.4"
      },
      "engines": {
        "node": "^10 || ^12 || >=14"
      }
    },
    "node_modules/postject": {
      "version": "1.0.0-alpha.6",
      "resolved": "https://registry.npmjs.org/postject/-/postject-1.0.0-alpha.6.tgz",
      "integrity": "sha512-b9Eb8h2eVqNE8edvKdwqkrY6O7kAwmI8kcnBv1NScolYJbo59XUF0noFq+lxbC1yN20bmC0WBEbDC5H/7ASb0A==",
      "dev": true,
      "license": "MIT",
      "optional": true,
      "peer": true,
      "dependencies": {
        "commander": "^9.4.0"
      },
      "bin": {
        "postject": "dist/cli.js"
      },
      "engines": {
        "node": ">=14.0.0"
      }
    },
    "node_modules/postject/node_modules/commander": {
      "version": "9.5.0",
      "resolved": "https://registry.npmjs.org/commander/-/commander-9.5.0.tgz",
      "integrity": "sha512-KRs7WVDKg86PWiuAqhDrAQnTXZKraVcCc6vFdL14qrZ/DcWwuRo7VoiYXalXO7S5GKpqYiVEwCbgFDfxNHKJBQ==",
      "dev": true,
      "license": "MIT",
      "optional": true,
      "peer": true,
      "engines": {
        "node": "^12.20.0 || >=14"
      }
    },
    "node_modules/proc-log": {
      "version": "6.1.0",
      "resolved": "https://registry.npmjs.org/proc-log/-/proc-log-6.1.0.tgz",
      "integrity": "sha512-iG+GYldRf2BQ0UDUAd6JQ/RwzaQy6mXmsk/IzlYyal4A4SNFw54MeH4/tLkF4I5WoWG9SQwuqWzS99jaFQHBuQ==",
      "dev": true,
      "license": "ISC",
      "engines": {
        "node": "^20.17.0 || >=22.9.0"
      }
    },
    "node_modules/process-nextick-args": {
      "version": "2.0.1",
      "resolved": "https://registry.npmjs.org/process-nextick-args/-/process-nextick-args-2.0.1.tgz",
      "integrity": "sha512-3ouUOpQhtgrbOa17J7+uxOTpITYWaGP7/AhoR3+A+/1e9skrzelGi/dXzEYyvbxubEF6Wn2ypscTKiKJFFn1ag==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/progress": {
      "version": "2.0.3",
      "resolved": "https://registry.npmjs.org/progress/-/progress-2.0.3.tgz",
      "integrity": "sha512-7PiHtLll5LdnKIMw100I+8xJXR5gW2QwWYkT6iJva0bXitZKa/XMrSbdmg3r2Xnaidz9Qumd0VPaMrZlF9V9sA==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=0.4.0"
      }
    },
    "node_modules/promise-retry": {
      "version": "2.0.1",
      "resolved": "https://registry.npmjs.org/promise-retry/-/promise-retry-2.0.1.tgz",
      "integrity": "sha512-y+WKFlBR8BGXnsNlIHFGPZmyDf3DFMoLhaflAnyZgV6rG6xu+JwesTo2Q9R6XwYmtmwAFCkAk3e35jEdoeh/3g==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "err-code": "^2.0.2",
        "retry": "^0.12.0"
      },
      "engines": {
        "node": ">=10"
      }
    },
    "node_modules/proper-lockfile": {
      "version": "4.1.2",
      "resolved": "https://registry.npmjs.org/proper-lockfile/-/proper-lockfile-4.1.2.tgz",
      "integrity": "sha512-TjNPblN4BwAWMXU8s9AEz4JmQxnD1NNL7bNOY/AKUzyamc379FWASUhc/K1pL2noVb+XmZKLL68cjzLsiOAMaA==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "graceful-fs": "^4.2.4",
        "retry": "^0.12.0",
        "signal-exit": "^3.0.2"
      }
    },
    "node_modules/pump": {
      "version": "3.0.4",
      "resolved": "https://registry.npmjs.org/pump/-/pump-3.0.4.tgz",
      "integrity": "sha512-VS7sjc6KR7e1ukRFhQSY5LM2uBWAUPiOPa/A3mkKmiMwSmRFUITt0xuj+/lesgnCv+dPIEYlkzrcyXgquIHMcA==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "end-of-stream": "^1.1.0",
        "once": "^1.3.1"
      }
    },
    "node_modules/pvtsutils": {
      "version": "1.3.6",
      "resolved": "https://registry.npmjs.org/pvtsutils/-/pvtsutils-1.3.6.tgz",
      "integrity": "sha512-PLgQXQ6H2FWCaeRak8vvk1GW462lMxB5s3Jm673N82zI4vqtVUPuZdffdZbPDFRoU8kAhItWFtPCWiPpp4/EDg==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "tslib": "^2.8.1"
      }
    },
    "node_modules/pvutils": {
      "version": "1.2.0",
      "resolved": "https://registry.npmjs.org/pvutils/-/pvutils-1.2.0.tgz",
      "integrity": "sha512-BbubeCEyTuQjVMakvJQ/Sxbc93F2pwmbsxONT/ZRrwU7Ua38d8unYTwXpTVLAKJ4BDuH9IGztCjQcd/N/39Dvg==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=16.0.0"
      }
    },
    "node_modules/quick-lru": {
      "version": "5.1.1",
      "resolved": "https://registry.npmjs.org/quick-lru/-/quick-lru-5.1.1.tgz",
      "integrity": "sha512-WuyALRjWPDGtt/wzJiadO5AXY+8hZ80hVpe6MyivgraREW751X3SbhRvG3eLKOYN+8VEvqLcf3wdnt44Z4S4SA==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=10"
      },
      "funding": {
        "url": "https://github.com/sponsors/sindresorhus"
      }
    },
    "node_modules/read-binary-file-arch": {
      "version": "1.0.6",
      "resolved": "https://registry.npmjs.org/read-binary-file-arch/-/read-binary-file-arch-1.0.6.tgz",
      "integrity": "sha512-BNg9EN3DD3GsDXX7Aa8O4p92sryjkmzYYgmgTAc6CA4uGLEDzFfxOxugu21akOxpcXHiEgsYkC6nPsQvLLLmEg==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "debug": "^4.3.4"
      },
      "bin": {
        "read-binary-file-arch": "cli.js"
      }
    },
    "node_modules/readable-stream": {
      "version": "2.3.8",
      "resolved": "https://registry.npmjs.org/readable-stream/-/readable-stream-2.3.8.tgz",
      "integrity": "sha512-8p0AUk4XODgIewSi0l8Epjs+EVnWiK7NoDIEGU0HhE7+ZyY8D1IMY7odu5lRrFXGg71L15KG8QrPmum45RTtdA==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "core-util-is": "~1.0.0",
        "inherits": "~2.0.3",
        "isarray": "~1.0.0",
        "process-nextick-args": "~2.0.0",
        "safe-buffer": "~5.1.1",
        "string_decoder": "~1.1.1",
        "util-deprecate": "~1.0.1"
      }
    },
    "node_modules/require-directory": {
      "version": "2.1.1",
      "resolved": "https://registry.npmjs.org/require-directory/-/require-directory-2.1.1.tgz",
      "integrity": "sha512-fGxEI7+wsG9xrvdjsrlmL22OMTTiHRwAMroiEeMgq8gzoLC/PQr7RsRDSTLUg/bZAZtF+TVIkHc6/4RIKrui+Q==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=0.10.0"
      }
    },
    "node_modules/require-from-string": {
      "version": "2.0.2",
      "resolved": "https://registry.npmjs.org/require-from-string/-/require-from-string-2.0.2.tgz",
      "integrity": "sha512-Xf0nWe6RseziFMu+Ap9biiUbmplq6S9/p+7w7YXP/JBHhrUDDUhwa+vANyubuqfZWTveU//DYVGsDG7RKL/vEw==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=0.10.0"
      }
    },
    "node_modules/resedit": {
      "version": "1.7.2",
      "resolved": "https://registry.npmjs.org/resedit/-/resedit-1.7.2.tgz",
      "integrity": "sha512-vHjcY2MlAITJhC0eRD/Vv8Vlgmu9Sd3LX9zZvtGzU5ZImdTN3+d6e/4mnTyV8vEbyf1sgNIrWxhWlrys52OkEA==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "pe-library": "^0.4.1"
      },
      "engines": {
        "node": ">=12",
        "npm": ">=6"
      },
      "funding": {
        "type": "github",
        "url": "https://github.com/sponsors/jet2jet"
      }
    },
    "node_modules/resolve-alpn": {
      "version": "1.2.1",
      "resolved": "https://registry.npmjs.org/resolve-alpn/-/resolve-alpn-1.2.1.tgz",
      "integrity": "sha512-0a1F4l73/ZFZOakJnQ3FvkJ2+gSTQWz/r2KE5OdDY0TxPm5h4GkqkWWfM47T7HsbnOtcJVEF4epCVy6u7Q3K+g==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/responselike": {
      "version": "2.0.1",
      "resolved": "https://registry.npmjs.org/responselike/-/responselike-2.0.1.tgz",
      "integrity": "sha512-4gl03wn3hj1HP3yzgdI7d3lCkF95F21Pz4BPGvKHinyQzALR5CapwC8yIi0Rh58DEMQ/SguC03wFj2k0M/mHhw==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "lowercase-keys": "^2.0.0"
      },
      "funding": {
        "url": "https://github.com/sponsors/sindresorhus"
      }
    },
    "node_modules/retry": {
      "version": "0.12.0",
      "resolved": "https://registry.npmjs.org/retry/-/retry-0.12.0.tgz",
      "integrity": "sha512-9LkiTwjUh6rT555DtE9rTX+BKByPfrMzEAtnlEtdEwr3Nkffwiihqe2bWADg+OQRjt9gl6ICdmB/ZFDCGAtSow==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">= 4"
      }
    },
    "node_modules/rimraf": {
      "version": "2.6.3",
      "resolved": "https://registry.npmjs.org/rimraf/-/rimraf-2.6.3.tgz",
      "integrity": "sha512-mwqeW5XsA2qAejG46gYdENaxXjx9onRNCfn7L0duuP4hCuTIi/QO7PDK07KJfp1d+izWPrzEJDcSqBa0OZQriA==",
      "deprecated": "Rimraf versions prior to v4 are no longer supported",
      "dev": true,
      "license": "ISC",
      "peer": true,
      "dependencies": {
        "glob": "^7.1.3"
      },
      "bin": {
        "rimraf": "bin.js"
      }
    },
    "node_modules/roarr": {
      "version": "2.15.4",
      "resolved": "https://registry.npmjs.org/roarr/-/roarr-2.15.4.tgz",
      "integrity": "sha512-CHhPh+UNHD2GTXNYhPWLnU8ONHdI+5DI+4EYIAOaiD63rHeYlZvyh8P+in5999TTSFgUYuKUAjzRI4mdh/p+2A==",
      "dev": true,
      "license": "BSD-3-Clause",
      "optional": true,
      "dependencies": {
        "boolean": "^3.0.1",
        "detect-node": "^2.0.4",
        "globalthis": "^1.0.1",
        "json-stringify-safe": "^5.0.1",
        "semver-compare": "^1.0.0",
        "sprintf-js": "^1.1.2"
      },
      "engines": {
        "node": ">=8.0"
      }
    },
    "node_modules/rolldown": {
      "version": "1.3.4",
      "resolved": "https://registry.npmjs.org/rolldown/-/rolldown-1.3.4.tgz",
      "integrity": "sha512-p2rq4bfBmF0M6yaR8+A89fbkBQynZI2fxUW4G07eq9kpctAkpo7q5BZ4X4Mo4XZ7HHROu33cX9PeopUFN6u+2Q==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "@oxc-project/types": "=0.160.0",
        "@rolldown/pluginutils": "^1.0.0"
      },
      "bin": {
        "rolldown": "bin/cli.mjs"
      },
      "engines": {
        "node": "^20.19.0 || >=22.12.0"
      },
      "optionalDependencies": {
        "@rolldown/binding-android-arm-eabi": "1.3.4",
        "@rolldown/binding-android-arm64": "1.3.4",
        "@rolldown/binding-darwin-arm64": "1.3.4",
        "@rolldown/binding-darwin-x64": "1.3.4",
        "@rolldown/binding-freebsd-x64": "1.3.4",
        "@rolldown/binding-linux-arm-gnueabihf": "1.3.4",
        "@rolldown/binding-linux-arm64-gnu": "1.3.4",
        "@rolldown/binding-linux-arm64-musl": "1.3.4",
        "@rolldown/binding-linux-ppc64-gnu": "1.3.4",
        "@rolldown/binding-linux-s390x-gnu": "1.3.4",
        "@rolldown/binding-linux-x64-gnu": "1.3.4",
        "@rolldown/binding-linux-x64-musl": "1.3.4",
        "@rolldown/binding-openharmony-arm64": "1.3.4",
        "@rolldown/binding-wasm32-wasi": "1.3.4",
        "@rolldown/binding-win32-arm64-msvc": "1.3.4",
        "@rolldown/binding-win32-x64-msvc": "1.3.4"
      }
    },
    "node_modules/safe-buffer": {
      "version": "5.1.2",
      "resolved": "https://registry.npmjs.org/safe-buffer/-/safe-buffer-5.1.2.tgz",
      "integrity": "sha512-Gd2UZBJDkXlY7GbJxfsE8/nvKkUEU1G38c1siN6QP6a9PT9MmHB8GnpscSmMJSoF8LOIrt8ud/wPtojys4G6+g==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/sanitize-filename": {
      "version": "1.6.5",
      "resolved": "https://registry.npmjs.org/sanitize-filename/-/sanitize-filename-1.6.5.tgz",
      "integrity": "sha512-+dVApt46/oAFWRP0KBSnYNLRw1peY7o/b12tmpllPNFpjfwkPuZut1+DiKaD9zYx5r2SHwc+XMLSBaDiyUJw3g==",
      "dev": true,
      "license": "WTFPL OR ISC",
      "dependencies": {
        "truncate-utf8-bytes": "^1.0.0"
      }
    },
    "node_modules/sax": {
      "version": "1.6.1",
      "resolved": "https://registry.npmjs.org/sax/-/sax-1.6.1.tgz",
      "integrity": "sha512-42tBVwLWnaQvW5zc4HbZrTuWccECCZfBi92FDuwtqxasH+JbPB3/FOKb1m222K42R4WxuxzzMsTswfzgtSu64Q==",
      "dev": true,
      "license": "BlueOak-1.0.0",
      "engines": {
        "node": ">=11.0.0"
      }
    },
    "node_modules/semver": {
      "version": "7.8.6",
      "resolved": "https://registry.npmjs.org/semver/-/semver-7.8.6.tgz",
      "integrity": "sha512-9lpSSU4Mly3mrtruwLs1eLK6+gzbzqeBFwRNjIjE+9LuDpWdYctrQlQ3ej1Ilgi7gknpsTRnPoLP8DpCHqHIJw==",
      "dev": true,
      "license": "ISC",
      "bin": {
        "semver": "bin/semver.js"
      },
      "engines": {
        "node": ">=10"
      }
    },
    "node_modules/semver-compare": {
      "version": "1.0.0",
      "resolved": "https://registry.npmjs.org/semver-compare/-/semver-compare-1.0.0.tgz",
      "integrity": "sha512-YM3/ITh2MJ5MtzaM429anh+x2jiLVjqILF4m4oyQB18W7Ggea7BfqdH/wGMK7dDiMghv/6WG7znWMwUDzJiXow==",
      "dev": true,
      "license": "MIT",
      "optional": true
    },
    "node_modules/serialize-error": {
      "version": "7.0.1",
      "resolved": "https://registry.npmjs.org/serialize-error/-/serialize-error-7.0.1.tgz",
      "integrity": "sha512-8I8TjW5KMOKsZQTvoxjuSIa7foAwPWGOts+6o7sgjz41/qMD9VQHEDxi6PBvK2l0MXUmqZyNpUK+T2tQaaElvw==",
      "dev": true,
      "license": "MIT",
      "optional": true,
      "dependencies": {
        "type-fest": "^0.13.1"
      },
      "engines": {
        "node": ">=10"
      },
      "funding": {
        "url": "https://github.com/sponsors/sindresorhus"
      }
    },
    "node_modules/shebang-command": {
      "version": "2.0.0",
      "resolved": "https://registry.npmjs.org/shebang-command/-/shebang-command-2.0.0.tgz",
      "integrity": "sha512-kHxr2zZpYtdmrN1qDjrrX/Z1rR1kG8Dx+gkpK1G4eXmvXswmcE1hTWBWYUzlraYw1/yZp6YuDY77YtvbN0dmDA==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "shebang-regex": "^3.0.0"
      },
      "engines": {
        "node": ">=8"
      }
    },
    "node_modules/shebang-regex": {
      "version": "3.0.0",
      "resolved": "https://registry.npmjs.org/shebang-regex/-/shebang-regex-3.0.0.tgz",
      "integrity": "sha512-7++dFhtcx3353uBaq8DDR4NuxBetBzC7ZQOhmTQInHEd6bSrXdiEyzCvG07Z44UYdLShWUyXt5M/yhz8ekcb1A==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=8"
      }
    },
    "node_modules/signal-exit": {
      "version": "3.0.7",
      "resolved": "https://registry.npmjs.org/signal-exit/-/signal-exit-3.0.7.tgz",
      "integrity": "sha512-wnD2ZE+l+SPC/uoS0vXeE9L1+0wuaMqKlfz9AMUo38JsyLSBWSFcHR1Rri62LZc12vLr1gb3jl7iwQhgwpAbGQ==",
      "dev": true,
      "license": "ISC"
    },
    "node_modules/simple-update-notifier": {
      "version": "2.0.0",
      "resolved": "https://registry.npmjs.org/simple-update-notifier/-/simple-update-notifier-2.0.0.tgz",
      "integrity": "sha512-a2B9Y0KlNXl9u/vsW6sTIu9vGEpfKu2wRV6l1H3XEas/0gUIzGzBoP/IouTcUQbm9JWZLH3COxyn03TYlFax6w==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "semver": "^7.5.3"
      },
      "engines": {
        "node": ">=10"
      }
    },
    "node_modules/source-map": {
      "version": "0.6.1",
      "resolved": "https://registry.npmjs.org/source-map/-/source-map-0.6.1.tgz",
      "integrity": "sha512-UjgapumWlbMhkBgzT7Ykc5YXUT46F0iKu8SGXq0bcwP5dz/h0Plj6enJqjz1Zbq2l5WaqYnrVbwWOWMyF3F47g==",
      "dev": true,
      "license": "BSD-3-Clause",
      "engines": {
        "node": ">=0.10.0"
      }
    },
    "node_modules/source-map-js": {
      "version": "1.3.0",
      "resolved": "https://registry.npmjs.org/source-map-js/-/source-map-js-1.3.0.tgz",
      "integrity": "sha512-pdUVfIWcK0kCgK831ibqkZDcL7I9zljjOu0TQFnA+fiQ6y1CYqYB7RkTOHHO45FGMg5P/Mvk/+4ToQ7gAYAL5Q==",
      "dev": true,
      "license": "BSD-3-Clause",
      "engines": {
        "node": ">=6.0.0"
      }
    },
    "node_modules/source-map-support": {
      "version": "0.5.21",
      "resolved": "https://registry.npmjs.org/source-map-support/-/source-map-support-0.5.21.tgz",
      "integrity": "sha512-uBHU3L3czsIyYXKX88fdrGovxdSCoTGDRZ6SYXtSRxLZUzHg5P/66Ht6uoUlHu9EZod+inXhKo3qQgwXUT/y1w==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "buffer-from": "^1.0.0",
        "source-map": "^0.6.0"
      }
    },
    "node_modules/sprintf-js": {
      "version": "1.1.3",
      "resolved": "https://registry.npmjs.org/sprintf-js/-/sprintf-js-1.1.3.tgz",
      "integrity": "sha512-Oo+0REFV59/rz3gfJNKQiBlwfHaSESl1pcGyABQsnnIfWOFt6JNj5gCog2U6MLZ//IGYD+nA8nI+mTShREReaA==",
      "dev": true,
      "license": "BSD-3-Clause",
      "optional": true
    },
    "node_modules/stat-mode": {
      "version": "1.0.0",
      "resolved": "https://registry.npmjs.org/stat-mode/-/stat-mode-1.0.0.tgz",
      "integrity": "sha512-jH9EhtKIjuXZ2cWxmXS8ZP80XyC3iasQxMDV8jzhNJpfDb7VbQLVW4Wvsxz9QZvzV+G4YoSfBUVKDOyxLzi/sg==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">= 6"
      }
    },
    "node_modules/stockfish": {
      "version": "19.0.1",
      "resolved": "https://registry.npmjs.org/stockfish/-/stockfish-19.0.1.tgz",
      "integrity": "sha512-bTwsO4e9HAwPBKls1+szcfibmaWRNzTF20rQE/XPdB3LOSoT6XTZDr1zYwriwSRRFT5MkvqrglPmJrKEVXGnyQ==",
      "dev": true,
      "license": "GPL-3.0",
      "bin": {
        "stockfish": "scripts/cli.js"
      }
    },
    "node_modules/string_decoder": {
      "version": "1.1.1",
      "resolved": "https://registry.npmjs.org/string_decoder/-/string_decoder-1.1.1.tgz",
      "integrity": "sha512-n/ShnvDi6FHbbVfviro+WojiFzv+s8MPMHBczVePfUpDJLwoLT0ht1l4YwBCbi8pJAveEEdnkHyPyTP/mzRfwg==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "safe-buffer": "~5.1.0"
      }
    },
    "node_modules/string-width": {
      "version": "4.2.3",
      "resolved": "https://registry.npmjs.org/string-width/-/string-width-4.2.3.tgz",
      "integrity": "sha512-wKyQRQpjJ0sIp62ErSZdGsjMJWsap5oRNihHhu6G7JVO/9jIB6UyevL+tXuOqrng8j/cxKTWyWUwvSTriiZz/g==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "emoji-regex": "^8.0.0",
        "is-fullwidth-code-point": "^3.0.0",
        "strip-ansi": "^6.0.1"
      },
      "engines": {
        "node": ">=8"
      }
    },
    "node_modules/strip-ansi": {
      "version": "6.0.1",
      "resolved": "https://registry.npmjs.org/strip-ansi/-/strip-ansi-6.0.1.tgz",
      "integrity": "sha512-Y38VPSHcqkFrCpFnQ9vuSXmquuv5oXOKpGeT6aGrr3o3Gc9AlVa6JBfUSOCnbxGGZF+/0ooI7KrPuUSztUdU5A==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "ansi-regex": "^5.0.1"
      },
      "engines": {
        "node": ">=8"
      }
    },
    "node_modules/sumchecker": {
      "version": "3.0.1",
      "resolved": "https://registry.npmjs.org/sumchecker/-/sumchecker-3.0.1.tgz",
      "integrity": "sha512-MvjXzkz/BOfyVDkG0oFOtBxHX2u3gKbMHIF/dXblZsgD3BWOFLmHovIpZY7BykJdAjcqRCBi1WYBNdEC9yI7vg==",
      "dev": true,
      "license": "Apache-2.0",
      "dependencies": {
        "debug": "^4.1.0"
      },
      "engines": {
        "node": ">= 8.0"
      }
    },
    "node_modules/supports-color": {
      "version": "7.2.0",
      "resolved": "https://registry.npmjs.org/supports-color/-/supports-color-7.2.0.tgz",
      "integrity": "sha512-qpCAvRl9stuOHveKsn7HncJRvv501qIacKzQlO/+Lwxc9+0q2wLyv4Dfvt80/DPn2pqOBsJdDiogXGR9+OvwRw==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "has-flag": "^4.0.0"
      },
      "engines": {
        "node": ">=8"
      }
    },
    "node_modules/tar": {
      "version": "8.1.3",
      "resolved": "https://registry.npmjs.org/tar/-/tar-8.1.3.tgz",
      "integrity": "sha512-fHIMw03Uyq1N9ZKZhNjz3lEgr/vvZ8FtkVMxkXVSNFnNGZiSeEelLsP3RkVEq8kZbyT7u8schJSKAuMZpyOIEg==",
      "dev": true,
      "license": "BlueOak-1.0.0",
      "engines": {
        "node": ">=22"
      }
    },
    "node_modules/temp": {
      "version": "0.9.4",
      "resolved": "https://registry.npmjs.org/temp/-/temp-0.9.4.tgz",
      "integrity": "sha512-yYrrsWnrXMcdsnu/7YMYAofM1ktpL5By7vZhf15CrXijWWrEYZks5AXBudalfSWJLlnen/QUJUB5aoB0kqZUGA==",
      "dev": true,
      "license": "MIT",
      "peer": true,
      "dependencies": {
        "mkdirp": "^0.5.1",
        "rimraf": "~2.6.2"
      },
      "engines": {
        "node": ">=6.0.0"
      }
    },
    "node_modules/temp-file": {
      "version": "3.4.0",
      "resolved": "https://registry.npmjs.org/temp-file/-/temp-file-3.4.0.tgz",
      "integrity": "sha512-C5tjlC/HCtVUOi3KWVokd4vHVViOmGjtLwIh4MuzPo/nMYTV/p1urt3RnMz2IWXDdKEGJH3k5+KPxtqRsUYGtg==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "async-exit-hook": "^2.0.1",
        "fs-extra": "^10.0.0"
      }
    },
    "node_modules/tiny-async-pool": {
      "version": "1.3.0",
      "resolved": "https://registry.npmjs.org/tiny-async-pool/-/tiny-async-pool-1.3.0.tgz",
      "integrity": "sha512-01EAw5EDrcVrdgyCLgoSPvqznC0sVxDSVeiOz09FUpjh71G79VCqneOr+xvt7T1r76CF6ZZfPjHorN2+d+3mqA==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "semver": "^5.5.0"
      }
    },
    "node_modules/tiny-async-pool/node_modules/semver": {
      "version": "5.7.3",
      "resolved": "https://registry.npmjs.org/semver/-/semver-5.7.3.tgz",
      "integrity": "sha512-kM18BPOqTi0+TB68703/GJRpAML5Me+IDQsR1J26YB3EFKKNEyHIVZuWDX7+WKQB3tHwDwgk24BfhdpWUbytvQ==",
      "dev": true,
      "license": "ISC",
      "bin": {
        "semver": "bin/semver"
      }
    },
    "node_modules/tinyglobby": {
      "version": "0.2.17",
      "resolved": "https://registry.npmjs.org/tinyglobby/-/tinyglobby-0.2.17.tgz",
      "integrity": "sha512-wXR/dYpcqKmfWpEdZjiKJOwCNFndD0DMnrW/cYjVGttEkBfVgcLFHoNrlj47mjOVic9yyNu65alsgF4NQyTa2g==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "fdir": "^6.5.0",
        "picomatch": "^4.0.4"
      },
      "engines": {
        "node": ">=12.0.0"
      },
      "funding": {
        "url": "https://github.com/sponsors/SuperchupuDev"
      }
    },
    "node_modules/tmp": {
      "version": "0.2.7",
      "resolved": "https://registry.npmjs.org/tmp/-/tmp-0.2.7.tgz",
      "integrity": "sha512-e0votIpp4Uo2AJYSzVHV6xCcawuiez3DzqDAbrTc3YxBkplN6e+dM13ZeIcZnDg/QpSuU2zfZ3rzwY8ukEnaXw==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=14.14"
      }
    },
    "node_modules/tmp-promise": {
      "version": "3.0.3",
      "resolved": "https://registry.npmjs.org/tmp-promise/-/tmp-promise-3.0.3.tgz",
      "integrity": "sha512-RwM7MoPojPxsOBYnyd2hy0bxtIlVrihNs9pj5SUvY8Zz1sQcQG2tG1hSr8PDxfgEB8RNKDhqbIlroIarSNDNsQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "tmp": "^0.2.0"
      }
    },
    "node_modules/truncate-utf8-bytes": {
      "version": "1.0.2",
      "resolved": "https://registry.npmjs.org/truncate-utf8-bytes/-/truncate-utf8-bytes-1.0.2.tgz",
      "integrity": "sha512-95Pu1QXQvruGEhv62XCMO3Mm90GscOCClvrIUwCM0PYOXK3kaF3l3sIHxx71ThJfcbM2O5Au6SO3AWCSEfW4mQ==",
      "dev": true,
      "license": "WTFPL",
      "dependencies": {
        "utf8-byte-length": "^1.0.1"
      }
    },
    "node_modules/tslib": {
      "version": "2.9.1",
      "resolved": "https://registry.npmjs.org/tslib/-/tslib-2.9.1.tgz",
      "integrity": "sha512-a4Ux9VKuIMHsOS7ENbEq6hK2ZGYIT27Rtl0E4eD9KqwxhKiQeMZE/9xb3IdYwWaSOyIBQLExhQgXDTYoiCxnWA==",
      "dev": true,
      "license": "0BSD"
    },
    "node_modules/type-fest": {
      "version": "0.13.1",
      "resolved": "https://registry.npmjs.org/type-fest/-/type-fest-0.13.1.tgz",
      "integrity": "sha512-34R7HTnG0XIJcBSn5XhDd7nNFPRcXYRZrBB2O2jdKqYODldSzBAqzsWoZYYvduky73toYS/ESqxPvkDf/F0XMg==",
      "dev": true,
      "license": "(MIT OR CC0-1.0)",
      "optional": true,
      "engines": {
        "node": ">=10"
      },
      "funding": {
        "url": "https://github.com/sponsors/sindresorhus"
      }
    },
    "node_modules/undici": {
      "version": "7.30.5",
      "resolved": "https://registry.npmjs.org/undici/-/undici-7.30.5.tgz",
      "integrity": "sha512-i3Q7zyqV+qOwVSWUtILr0mXTQt0oUevFobbyCKiQ2MZKgYufbel4+RtdTcfvFt89g0kIaLkTzuYsNZNrUNnwHA==",
      "dev": true,
      "license": "MIT",
      "optional": true,
      "engines": {
        "node": ">=20.18.1"
      }
    },
    "node_modules/undici-types": {
      "version": "7.24.6",
      "resolved": "https://registry.npmjs.org/undici-types/-/undici-types-7.24.6.tgz",
      "integrity": "sha512-WRNW+sJgj5OBN4/0JpHFqtqzhpbnV0GuB+OozA9gCL7a993SmU+1JBZCzLNxYsbMfIeDL+lTsphD5jN5N+n0zg==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/universalify": {
      "version": "2.0.1",
      "resolved": "https://registry.npmjs.org/universalify/-/universalify-2.0.1.tgz",
      "integrity": "sha512-gptHNQghINnc/vTGIk0SOFGFNXw7JVrlRUtConJRlvaw6DuX0wO5Jeko9sWrMBhh+PsYAZ7oXAiOnf/UKogyiw==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">= 10.0.0"
      }
    },
    "node_modules/unzipper": {
      "version": "0.12.5",
      "resolved": "https://registry.npmjs.org/unzipper/-/unzipper-0.12.5.tgz",
      "integrity": "sha512-tXYOi9R57Uj/2Z25SOs5RRSzq886MBQj2gY8dPL+xl/kv6s6SvByoKfAtvfVeEuhntWDgjd2o9p2lb4TVPAz0A==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "bluebird": "~3.7.2",
        "duplexer2": "~0.1.4",
        "fs-extra": "11.3.1",
        "graceful-fs": "^4.2.2",
        "node-int64": "^0.4.0"
      }
    },
    "node_modules/unzipper/node_modules/fs-extra": {
      "version": "11.3.1",
      "resolved": "https://registry.npmjs.org/fs-extra/-/fs-extra-11.3.1.tgz",
      "integrity": "sha512-eXvGGwZ5CL17ZSwHWd3bbgk7UUpF6IFHtP57NYYakPvHOs8GDgDe5KJI36jIJzDkJ6eJjuzRA8eBQb6SkKue0g==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "graceful-fs": "^4.2.0",
        "jsonfile": "^6.0.1",
        "universalify": "^2.0.0"
      },
      "engines": {
        "node": ">=14.14"
      }
    },
    "node_modules/utf8-byte-length": {
      "version": "1.0.5",
      "resolved": "https://registry.npmjs.org/utf8-byte-length/-/utf8-byte-length-1.0.5.tgz",
      "integrity": "sha512-Xn0w3MtiQ6zoz2vFyUVruaCL53O/DwUvkEeOvj+uulMm0BkUGYWmBYVyElqZaSLhY6ZD0ulfU3aBra2aVT4xfA==",
      "dev": true,
      "license": "(WTFPL OR MIT)"
    },
    "node_modules/util-deprecate": {
      "version": "1.0.2",
      "resolved": "https://registry.npmjs.org/util-deprecate/-/util-deprecate-1.0.2.tgz",
      "integrity": "sha512-EPD5q1uXyFxJpCrLnCc1nHnq3gOa6DZBocAIiI2TaSCA7VCJ1UJDMagCzIkXNsUYfD1daK//LTEQ8xiIbrHtcw==",
      "dev": true,
      "license": "MIT"
    },
    "node_modules/vite": {
      "version": "8.4.1",
      "resolved": "https://registry.npmjs.org/vite/-/vite-8.4.1.tgz",
      "integrity": "sha512-2bl8n3+GkKBKQQR8CZC+t+3NvjWCBNh9S0Dbfu7hr7+Jjeg71jcZk7uKF6mo8GZXjIws+Nl6jhvAfHUO320VuQ==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "lightningcss": "^1.33.0",
        "picomatch": "^4.0.7",
        "postcss": "^8.5.34",
        "rolldown": "~1.3.4",
        "tinyglobby": "^0.2.17"
      },
      "bin": {
        "vite": "bin/vite.js"
      },
      "engines": {
        "node": "^20.19.0 || >=22.12.0"
      },
      "funding": {
        "url": "https://github.com/vitejs/vite?sponsor=1"
      },
      "optionalDependencies": {
        "fsevents": "~2.3.3",
        "napi-windows-process-start-time": "^0.1.0"
      },
      "peerDependencies": {
        "@types/node": "^20.19.0 || >=22.12.0",
        "@vitejs/devtools": "^0.7.1 || ^0.8.0",
        "esbuild": "^0.27.0 || ^0.28.0",
        "jiti": ">=1.21.0",
        "less": "^4.0.0",
        "sass": "^1.70.0",
        "sass-embedded": "^1.70.0",
        "stylus": ">=0.54.8",
        "sugarss": "^5.0.0",
        "terser": "^5.16.0",
        "tsx": "^4.8.1",
        "yaml": "^2.4.2"
      },
      "peerDependenciesMeta": {
        "@types/node": {
          "optional": true
        },
        "@vitejs/devtools": {
          "optional": true
        },
        "esbuild": {
          "optional": true
        },
        "jiti": {
          "optional": true
        },
        "less": {
          "optional": true
        },
        "sass": {
          "optional": true
        },
        "sass-embedded": {
          "optional": true
        },
        "stylus": {
          "optional": true
        },
        "sugarss": {
          "optional": true
        },
        "terser": {
          "optional": true
        },
        "tsx": {
          "optional": true
        },
        "yaml": {
          "optional": true
        }
      }
    },
    "node_modules/webcrypto-core": {
      "version": "1.9.2",
      "resolved": "https://registry.npmjs.org/webcrypto-core/-/webcrypto-core-1.9.2.tgz",
      "integrity": "sha512-gsXecm82UQNlTBURJGuqOWy1Ww08S3kZUcr3aOJS02Pk0xLtkfeUAVC0u0xhgdonFme80edSJUIJyuvL/7250Q==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "@peculiar/asn1-schema": "^2.7.0",
        "@peculiar/json-schema": "^1.1.12",
        "@peculiar/utils": "^2.0.2",
        "asn1js": "^3.0.10",
        "tslib": "^2.8.1"
      }
    },
    "node_modules/which": {
      "version": "5.0.0",
      "resolved": "https://registry.npmjs.org/which/-/which-5.0.0.tgz",
      "integrity": "sha512-JEdGzHwwkrbWoGOlIHqQ5gtprKGOenpDHpxE9zVR1bWbOtYRyPPHMe9FaP6x61CmNaTThSkb0DAJte5jD+DmzQ==",
      "dev": true,
      "license": "ISC",
      "dependencies": {
        "isexe": "^3.1.1"
      },
      "bin": {
        "node-which": "bin/which.js"
      },
      "engines": {
        "node": "^18.17.0 || >=20.5.0"
      }
    },
    "node_modules/wrap-ansi": {
      "version": "7.0.0",
      "resolved": "https://registry.npmjs.org/wrap-ansi/-/wrap-ansi-7.0.0.tgz",
      "integrity": "sha512-YVGIj2kamLSTxw6NsZjoBxfSwsn0ycdesmc4p+Q21c5zPuZ1pl+NfxVdxPtdHvmNVOQ6XSYG4AUtyt/Fi7D16Q==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "ansi-styles": "^4.0.0",
        "string-width": "^4.1.0",
        "strip-ansi": "^6.0.0"
      },
      "engines": {
        "node": ">=10"
      },
      "funding": {
        "url": "https://github.com/chalk/wrap-ansi?sponsor=1"
      }
    },
    "node_modules/wrappy": {
      "version": "1.0.2",
      "resolved": "https://registry.npmjs.org/wrappy/-/wrappy-1.0.2.tgz",
      "integrity": "sha512-l4Sp/DRseor9wL6EvV2+TuQn63dMkPjZ/sp9XkghTEbV9KlPS1xUsZ3u7/IQO4wxtcFB4bgpQPRcR3QCvezPcQ==",
      "dev": true,
      "license": "ISC"
    },
    "node_modules/xmlbuilder": {
      "version": "15.1.1",
      "resolved": "https://registry.npmjs.org/xmlbuilder/-/xmlbuilder-15.1.1.tgz",
      "integrity": "sha512-yMqGBqtXyeN1e3TGYvgNgDVZ3j84W4cwkOXQswghol6APgZWaff9lnbvN7MHYJOiXsvGPXtjTYJEiC9J2wv9Eg==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=8.0"
      }
    },
    "node_modules/y18n": {
      "version": "5.0.8",
      "resolved": "https://registry.npmjs.org/y18n/-/y18n-5.0.8.tgz",
      "integrity": "sha512-0pfFzegeDWJHJIAmTLRP2DwHjdF5s7jo9tuztdQxAhINCdvS+3nGINqPd00AphqJR/0LhANUS6/+7SCb98YOfA==",
      "dev": true,
      "license": "ISC",
      "engines": {
        "node": ">=10"
      }
    },
    "node_modules/yallist": {
      "version": "4.0.0",
      "resolved": "https://registry.npmjs.org/yallist/-/yallist-4.0.0.tgz",
      "integrity": "sha512-3wdGidZyq5PB084XLES5TpOSRA3wjXAlIWMhum2kRcv/41Sn2emQ0dycQW4uZXLejwKvg6EsvbdlVL+FYEct7A==",
      "dev": true,
      "license": "ISC"
    },
    "node_modules/yargs": {
      "version": "17.7.3",
      "resolved": "https://registry.npmjs.org/yargs/-/yargs-17.7.3.tgz",
      "integrity": "sha512-GZtjxm/J/4TSxuL3FNYjCmLktBTnIw/rVmKSIyKeYAZpmJB2ig9VauCC5xsa82GNKVKDAqpOn3KVzNt0zmrU0g==",
      "dev": true,
      "license": "MIT",
      "dependencies": {
        "cliui": "^8.0.1",
        "escalade": "^3.1.1",
        "get-caller-file": "^2.0.5",
        "require-directory": "^2.1.1",
        "string-width": "^4.2.3",
        "y18n": "^5.0.5",
        "yargs-parser": "^21.1.1"
      },
      "engines": {
        "node": ">=12"
      }
    },
    "node_modules/yargs-parser": {
      "version": "21.1.1",
      "resolved": "https://registry.npmjs.org/yargs-parser/-/yargs-parser-21.1.1.tgz",
      "integrity": "sha512-tVpsJW7DdjecAiFpbIB1e3qxIQsE6NoPc5/eTdrbbIC4h0LVsWhnoa3g+m2HclBIujHzsxZ4VJVA+GUuc2/LBw==",
      "dev": true,
      "license": "ISC",
      "engines": {
        "node": ">=12"
      }
    },
    "node_modules/yocto-queue": {
      "version": "0.1.0",
      "resolved": "https://registry.npmjs.org/yocto-queue/-/yocto-queue-0.1.0.tgz",
      "integrity": "sha512-rVksvsnNCdJ/ohGc6xgPwyN8eheCxsiLM8mxuE/t/mOVqJewPuO1miLpTHQiRgTKCLexL4MeAFVagts7HmNZ2Q==",
      "dev": true,
      "license": "MIT",
      "engines": {
        "node": ">=10"
      },
      "funding": {
        "url": "https://github.com/sponsors/sindresorhus"
      }
    }
  }
}
~~~~~

## package.json

~~~~~text
{
  "name": "repsachess",
  "version": "0.2.5",
  "private": true,
  "description": "Offline Stockfish chess analysis with a safe ranked-alternative indicator",
  "main": "electron/main.cjs",
  "type": "module",
  "license": "GPL-3.0",
  "engines": {
    "node": ">=22.12.0"
  },
  "scripts": {
    "copy:engine": "node scripts/copy-engine.cjs",
    "postinstall": "node scripts/install-electron.cjs",
    "predev": "npm run copy:engine",
    "dev": "vite --host 127.0.0.1",
    "build": "npm run copy:engine && vite build",
    "build:pages": "npm run copy:engine && vite build --base=/repsachess-tal-style/",
    "bundle:review": "node scripts/build-review-bundle.cjs",
    "release:metadata": "node scripts/write-release-metadata.cjs",
    "preview": "vite preview --host 127.0.0.1",
    "test": "node --test",
    "test:engine": "node scripts/smoke-engine.cjs",
    "test:web": "npm run build && node scripts/smoke-web.mjs && node scripts/browser-e2e.mjs",
    "test:pages": "npm run build:pages && node scripts/smoke-pages.mjs && node scripts/browser-e2e.mjs --pages",
    "desktop:dev": "node scripts/desktop-dev.cjs",
    "package:windows": "node scripts/package-windows.cjs",
    "package:linux": "npm run build && electron-builder --linux AppImage --x64 --publish never && node scripts/copy-linux-artifact.cjs",
    "package:android": "npm run build && node scripts/package-android.cjs --release"
  },
  "devDependencies": {
    "chess.js": "^1.4.0",
    "electron": "^45.6.1",
    "electron-builder": "^26.18.0",
    "playwright": "^1.65.2",
    "stockfish": "^19.0.1",
    "vite": "^8.4.1"
  },
  "build": {
    "appId": "local.repsachess.desktop",
    "productName": "repsachess",
    "files": [
      "dist/app/**/*",
      "electron/main.cjs",
      "package.json"
    ],
    "directories": {
      "output": "release"
    },
    "asar": true,
    "linux": {
      "target": [
        {
          "target": "AppImage",
          "arch": [
            "x64"
          ]
        }
      ],
      "artifactName": "repsachess-linux.AppImage",
      "category": "Utility"
    }
  },
  "overrides": {
    "tar": "8.1.3"
  }
}
~~~~~

## public/engine/Copying.txt

~~~~~text
                    GNU GENERAL PUBLIC LICENSE
                       Version 3, 29 June 2007

 Copyright (C) 2007 Free Software Foundation, Inc. <http://fsf.org/>
 Everyone is permitted to copy and distribute verbatim copies
 of this license document, but changing it is not allowed.

                            Preamble

  The GNU General Public License is a free, copyleft license for
software and other kinds of works.

  The licenses for most software and other practical works are designed
to take away your freedom to share and change the works.  By contrast,
the GNU General Public License is intended to guarantee your freedom to
share and change all versions of a program--to make sure it remains free
software for all its users.  We, the Free Software Foundation, use the
GNU General Public License for most of our software; it applies also to
any other work released this way by its authors.  You can apply it to
your programs, too.

  When we speak of free software, we are referring to freedom, not
price.  Our General Public Licenses are designed to make sure that you
have the freedom to distribute copies of free software (and charge for
them if you wish), that you receive source code or can get it if you
want it, that you can change the software or use pieces of it in new
free programs, and that you know you can do these things.

  To protect your rights, we need to prevent others from denying you
these rights or asking you to surrender the rights.  Therefore, you have
certain responsibilities if you distribute copies of the software, or if
you modify it: responsibilities to respect the freedom of others.

  For example, if you distribute copies of such a program, whether
gratis or for a fee, you must pass on to the recipients the same
freedoms that you received.  You must make sure that they, too, receive
or can get the source code.  And you must show them these terms so they
know their rights.

  Developers that use the GNU GPL protect your rights with two steps:
(1) assert copyright on the software, and (2) offer you this License
giving you legal permission to copy, distribute and/or modify it.

  For the developers' and authors' protection, the GPL clearly explains
that there is no warranty for this free software.  For both users' and
authors' sake, the GPL requires that modified versions be marked as
changed, so that their problems will not be attributed erroneously to
authors of previous versions.

  Some devices are designed to deny users access to install or run
modified versions of the software inside them, although the manufacturer
can do so.  This is fundamentally incompatible with the aim of
protecting users' freedom to change the software.  The systematic
pattern of such abuse occurs in the area of products for individuals to
use, which is precisely where it is most unacceptable.  Therefore, we
have designed this version of the GPL to prohibit the practice for those
products.  If such problems arise substantially in other domains, we
stand ready to extend this provision to those domains in future versions
of the GPL, as needed to protect the freedom of users.

  Finally, every program is threatened constantly by software patents.
States should not allow patents to restrict development and use of
software on general-purpose computers, but in those that do, we wish to
avoid the special danger that patents applied to a free program could
make it effectively proprietary.  To prevent this, the GPL assures that
patents cannot be used to render the program non-free.

  The precise terms and conditions for copying, distribution and
modification follow.

                       TERMS AND CONDITIONS

  0. Definitions.

  "This License" refers to version 3 of the GNU General Public License.

  "Copyright" also means copyright-like laws that apply to other kinds of
works, such as semiconductor masks.

  "The Program" refers to any copyrightable work licensed under this
License.  Each licensee is addressed as "you".  "Licensees" and
"recipients" may be individuals or organizations.

  To "modify" a work means to copy from or adapt all or part of the work
in a fashion requiring copyright permission, other than the making of an
exact copy.  The resulting work is called a "modified version" of the
earlier work or a work "based on" the earlier work.

  A "covered work" means either the unmodified Program or a work based
on the Program.

  To "propagate" a work means to do anything with it that, without
permission, would make you directly or secondarily liable for
infringement under applicable copyright law, except executing it on a
computer or modifying a private copy.  Propagation includes copying,
distribution (with or without modification), making available to the
public, and in some countries other activities as well.

  To "convey" a work means any kind of propagation that enables other
parties to make or receive copies.  Mere interaction with a user through
a computer network, with no transfer of a copy, is not conveying.

  An interactive user interface displays "Appropriate Legal Notices"
to the extent that it includes a convenient and prominently visible
feature that (1) displays an appropriate copyright notice, and (2)
tells the user that there is no warranty for the work (except to the
extent that warranties are provided), that licensees may convey the
work under this License, and how to view a copy of this License.  If
the interface presents a list of user commands or options, such as a
menu, a prominent item in the list meets this criterion.

  1. Source Code.

  The "source code" for a work means the preferred form of the work
for making modifications to it.  "Object code" means any non-source
form of a work.

  A "Standard Interface" means an interface that either is an official
standard defined by a recognized standards body, or, in the case of
interfaces specified for a particular programming language, one that
is widely used among developers working in that language.

  The "System Libraries" of an executable work include anything, other
than the work as a whole, that (a) is included in the normal form of
packaging a Major Component, but which is not part of that Major
Component, and (b) serves only to enable use of the work with that
Major Component, or to implement a Standard Interface for which an
implementation is available to the public in source code form.  A
"Major Component", in this context, means a major essential component
(kernel, window system, and so on) of the specific operating system
(if any) on which the executable work runs, or a compiler used to
produce the work, or an object code interpreter used to run it.

  The "Corresponding Source" for a work in object code form means all
the source code needed to generate, install, and (for an executable
work) run the object code and to modify the work, including scripts to
control those activities.  However, it does not include the work's
System Libraries, or general-purpose tools or generally available free
programs which are used unmodified in performing those activities but
which are not part of the work.  For example, Corresponding Source
includes interface definition files associated with source files for
the work, and the source code for shared libraries and dynamically
linked subprograms that the work is specifically designed to require,
such as by intimate data communication or control flow between those
subprograms and other parts of the work.

  The Corresponding Source need not include anything that users
can regenerate automatically from other parts of the Corresponding
Source.

  The Corresponding Source for a work in source code form is that
same work.

  2. Basic Permissions.

  All rights granted under this License are granted for the term of
copyright on the Program, and are irrevocable provided the stated
conditions are met.  This License explicitly affirms your unlimited
permission to run the unmodified Program.  The output from running a
covered work is covered by this License only if the output, given its
content, constitutes a covered work.  This License acknowledges your
rights of fair use or other equivalent, as provided by copyright law.

  You may make, run and propagate covered works that you do not
convey, without conditions so long as your license otherwise remains
in force.  You may convey covered works to others for the sole purpose
of having them make modifications exclusively for you, or provide you
with facilities for running those works, provided that you comply with
the terms of this License in conveying all material for which you do
not control copyright.  Those thus making or running the covered works
for you must do so exclusively on your behalf, under your direction
and control, on terms that prohibit them from making any copies of
your copyrighted material outside their relationship with you.

  Conveying under any other circumstances is permitted solely under
the conditions stated below.  Sublicensing is not allowed; section 10
makes it unnecessary.

  3. Protecting Users' Legal Rights From Anti-Circumvention Law.

  No covered work shall be deemed part of an effective technological
measure under any applicable law fulfilling obligations under article
11 of the WIPO copyright treaty adopted on 20 December 1996, or
similar laws prohibiting or restricting circumvention of such
measures.

  When you convey a covered work, you waive any legal power to forbid
circumvention of technological measures to the extent such circumvention
is effected by exercising rights under this License with respect to
the covered work, and you disclaim any intention to limit operation or
modification of the work as a means of enforcing, against the work's
users, your or third parties' legal rights to forbid circumvention of
technological measures.

  4. Conveying Verbatim Copies.

  You may convey verbatim copies of the Program's source code as you
receive it, in any medium, provided that you conspicuously and
appropriately publish on each copy an appropriate copyright notice;
keep intact all notices stating that this License and any
non-permissive terms added in accord with section 7 apply to the code;
keep intact all notices of the absence of any warranty; and give all
recipients a copy of this License along with the Program.

  You may charge any price or no price for each copy that you convey,
and you may offer support or warranty protection for a fee.

  5. Conveying Modified Source Versions.

  You may convey a work based on the Program, or the modifications to
produce it from the Program, in the form of source code under the
terms of section 4, provided that you also meet all of these conditions:

    a) The work must carry prominent notices stating that you modified
    it, and giving a relevant date.

    b) The work must carry prominent notices stating that it is
    released under this License and any conditions added under section
    7.  This requirement modifies the requirement in section 4 to
    "keep intact all notices".

    c) You must license the entire work, as a whole, under this
    License to anyone who comes into possession of a copy.  This
    License will therefore apply, along with any applicable section 7
    additional terms, to the whole of the work, and all its parts,
    regardless of how they are packaged.  This License gives no
    permission to license the work in any other way, but it does not
    invalidate such permission if you have separately received it.

    d) If the work has interactive user interfaces, each must display
    Appropriate Legal Notices; however, if the Program has interactive
    interfaces that do not display Appropriate Legal Notices, your
    work need not make them do so.

  A compilation of a covered work with other separate and independent
works, which are not by their nature extensions of the covered work,
and which are not combined with it such as to form a larger program,
in or on a volume of a storage or distribution medium, is called an
"aggregate" if the compilation and its resulting copyright are not
used to limit the access or legal rights of the compilation's users
beyond what the individual works permit.  Inclusion of a covered work
in an aggregate does not cause this License to apply to the other
parts of the aggregate.

  6. Conveying Non-Source Forms.

  You may convey a covered work in object code form under the terms
of sections 4 and 5, provided that you also convey the
machine-readable Corresponding Source under the terms of this License,
in one of these ways:

    a) Convey the object code in, or embodied in, a physical product
    (including a physical distribution medium), accompanied by the
    Corresponding Source fixed on a durable physical medium
    customarily used for software interchange.

    b) Convey the object code in, or embodied in, a physical product
    (including a physical distribution medium), accompanied by a
    written offer, valid for at least three years and valid for as
    long as you offer spare parts or customer support for that product
    model, to give anyone who possesses the object code either (1) a
    copy of the Corresponding Source for all the software in the
    product that is covered by this License, on a durable physical
    medium customarily used for software interchange, for a price no
    more than your reasonable cost of physically performing this
    conveying of source, or (2) access to copy the
    Corresponding Source from a network server at no charge.

    c) Convey individual copies of the object code with a copy of the
    written offer to provide the Corresponding Source.  This
    alternative is allowed only occasionally and noncommercially, and
    only if you received the object code with such an offer, in accord
    with subsection 6b.

    d) Convey the object code by offering access from a designated
    place (gratis or for a charge), and offer equivalent access to the
    Corresponding Source in the same way through the same place at no
    further charge.  You need not require recipients to copy the
    Corresponding Source along with the object code.  If the place to
    copy the object code is a network server, the Corresponding Source
    may be on a different server (operated by you or a third party)
    that supports equivalent copying facilities, provided you maintain
    clear directions next to the object code saying where to find the
    Corresponding Source.  Regardless of what server hosts the
    Corresponding Source, you remain obligated to ensure that it is
    available for as long as needed to satisfy these requirements.

    e) Convey the object code using peer-to-peer transmission, provided
    you inform other peers where the object code and Corresponding
    Source of the work are being offered to the general public at no
    charge under subsection 6d.

  A separable portion of the object code, whose source code is excluded
from the Corresponding Source as a System Library, need not be
included in conveying the object code work.

  A "User Product" is either (1) a "consumer product", which means any
tangible personal property which is normally used for personal, family,
or household purposes, or (2) anything designed or sold for incorporation
into a dwelling.  In determining whether a product is a consumer product,
doubtful cases shall be resolved in favor of coverage.  For a particular
product received by a particular user, "normally used" refers to a
typical or common use of that class of product, regardless of the status
of the particular user or of the way in which the particular user
actually uses, or expects or is expected to use, the product.  A product
is a consumer product regardless of whether the product has substantial
commercial, industrial or non-consumer uses, unless such uses represent
the only significant mode of use of the product.

  "Installation Information" for a User Product means any methods,
procedures, authorization keys, or other information required to install
and execute modified versions of a covered work in that User Product from
a modified version of its Corresponding Source.  The information must
suffice to ensure that the continued functioning of the modified object
code is in no case prevented or interfered with solely because
modification has been made.

  If you convey an object code work under this section in, or with, or
specifically for use in, a User Product, and the conveying occurs as
part of a transaction in which the right of possession and use of the
User Product is transferred to the recipient in perpetuity or for a
fixed term (regardless of how the transaction is characterized), the
Corresponding Source conveyed under this section must be accompanied
by the Installation Information.  But this requirement does not apply
if neither you nor any third party retains the ability to install
modified object code on the User Product (for example, the work has
been installed in ROM).

  The requirement to provide Installation Information does not include a
requirement to continue to provide support service, warranty, or updates
for a work that has been modified or installed by the recipient, or for
the User Product in which it has been modified or installed.  Access to a
network may be denied when the modification itself materially and
adversely affects the operation of the network or violates the rules and
protocols for communication across the network.

  Corresponding Source conveyed, and Installation Information provided,
in accord with this section must be in a format that is publicly
documented (and with an implementation available to the public in
source code form), and must require no special password or key for
unpacking, reading or copying.

  7. Additional Terms.

  "Additional permissions" are terms that supplement the terms of this
License by making exceptions from one or more of its conditions.
Additional permissions that are applicable to the entire Program shall
be treated as though they were included in this License, to the extent
that they are valid under applicable law.  If additional permissions
apply only to part of the Program, that part may be used separately
under those permissions, but the entire Program remains governed by
this License without regard to the additional permissions.

  When you convey a copy of a covered work, you may at your option
remove any additional permissions from that copy, or from any part of
it.  (Additional permissions may be written to require their own
removal in certain cases when you modify the work.)  You may place
additional permissions on material, added by you to a covered work,
for which you have or can give appropriate copyright permission.

  Notwithstanding any other provision of this License, for material you
add to a covered work, you may (if authorized by the copyright holders of
that material) supplement the terms of this License with terms:

    a) Disclaiming warranty or limiting liability differently from the
    terms of sections 15 and 16 of this License; or

    b) Requiring preservation of specified reasonable legal notices or
    author attributions in that material or in the Appropriate Legal
    Notices displayed by works containing it; or

    c) Prohibiting misrepresentation of the origin of that material, or
    requiring that modified versions of such material be marked in
    reasonable ways as different from the original version; or

    d) Limiting the use for publicity purposes of names of licensors or
    authors of the material; or

    e) Declining to grant rights under trademark law for use of some
    trade names, trademarks, or service marks; or

    f) Requiring indemnification of licensors and authors of that
    material by anyone who conveys the material (or modified versions of
    it) with contractual assumptions of liability to the recipient, for
    any liability that these contractual assumptions directly impose on
    those licensors and authors.

  All other non-permissive additional terms are considered "further
restrictions" within the meaning of section 10.  If the Program as you
received it, or any part of it, contains a notice stating that it is
governed by this License along with a term that is a further
restriction, you may remove that term.  If a license document contains
a further restriction but permits relicensing or conveying under this
License, you may add to a covered work material governed by the terms
of that license document, provided that the further restriction does
not survive such relicensing or conveying.

  If you add terms to a covered work in accord with this section, you
must place, in the relevant source files, a statement of the
additional terms that apply to those files, or a notice indicating
where to find the applicable terms.

  Additional terms, permissive or non-permissive, may be stated in the
form of a separately written license, or stated as exceptions;
the above requirements apply either way.

  8. Termination.

  You may not propagate or modify a covered work except as expressly
provided under this License.  Any attempt otherwise to propagate or
modify it is void, and will automatically terminate your rights under
this License (including any patent licenses granted under the third
paragraph of section 11).

  However, if you cease all violation of this License, then your
license from a particular copyright holder is reinstated (a)
provisionally, unless and until the copyright holder explicitly and
finally terminates your license, and (b) permanently, if the copyright
holder fails to notify you of the violation by some reasonable means
prior to 60 days after the cessation.

  Moreover, your license from a particular copyright holder is
reinstated permanently if the copyright holder notifies you of the
violation by some reasonable means, this is the first time you have
received notice of violation of this License (for any work) from that
copyright holder, and you cure the violation prior to 30 days after
your receipt of the notice.

  Termination of your rights under this section does not terminate the
licenses of parties who have received copies or rights from you under
this License.  If your rights have been terminated and not permanently
reinstated, you do not qualify to receive new licenses for the same
material under section 10.

  9. Acceptance Not Required for Having Copies.

  You are not required to accept this License in order to receive or
run a copy of the Program.  Ancillary propagation of a covered work
occurring solely as a consequence of using peer-to-peer transmission
to receive a copy likewise does not require acceptance.  However,
nothing other than this License grants you permission to propagate or
modify any covered work.  These actions infringe copyright if you do
not accept this License.  Therefore, by modifying or propagating a
covered work, you indicate your acceptance of this License to do so.

  10. Automatic Licensing of Downstream Recipients.

  Each time you convey a covered work, the recipient automatically
receives a license from the original licensors, to run, modify and
propagate that work, subject to this License.  You are not responsible
for enforcing compliance by third parties with this License.

  An "entity transaction" is a transaction transferring control of an
organization, or substantially all assets of one, or subdividing an
organization, or merging organizations.  If propagation of a covered
work results from an entity transaction, each party to that
transaction who receives a copy of the work also receives whatever
licenses to the work the party's predecessor in interest had or could
give under the previous paragraph, plus a right to possession of the
Corresponding Source of the work from the predecessor in interest, if
the predecessor has it or can get it with reasonable efforts.

  You may not impose any further restrictions on the exercise of the
rights granted or affirmed under this License.  For example, you may
not impose a license fee, royalty, or other charge for exercise of
rights granted under this License, and you may not initiate litigation
(including a cross-claim or counterclaim in a lawsuit) alleging that
any patent claim is infringed by making, using, selling, offering for
sale, or importing the Program or any portion of it.

  11. Patents.

  A "contributor" is a copyright holder who authorizes use under this
License of the Program or a work on which the Program is based.  The
work thus licensed is called the contributor's "contributor version".

  A contributor's "essential patent claims" are all patent claims
owned or controlled by the contributor, whether already acquired or
hereafter acquired, that would be infringed by some manner, permitted
by this License, of making, using, or selling its contributor version,
but do not include claims that would be infringed only as a
consequence of further modification of the contributor version.  For
purposes of this definition, "control" includes the right to grant
patent sublicenses in a manner consistent with the requirements of
this License.

  Each contributor grants you a non-exclusive, worldwide, royalty-free
patent license under the contributor's essential patent claims, to
make, use, sell, offer for sale, import and otherwise run, modify and
propagate the contents of its contributor version.

  In the following three paragraphs, a "patent license" is any express
agreement or commitment, however denominated, not to enforce a patent
(such as an express permission to practice a patent or covenant not to
sue for patent infringement).  To "grant" such a patent license to a
party means to make such an agreement or commitment not to enforce a
patent against the party.

  If you convey a covered work, knowingly relying on a patent license,
and the Corresponding Source of the work is not available for anyone
to copy, free of charge and under the terms of this License, through a
publicly available network server or other readily accessible means,
then you must either (1) cause the Corresponding Source to be so
available, or (2) arrange to deprive yourself of the benefit of the
patent license for this particular work, or (3) arrange, in a manner
consistent with the requirements of this License, to extend the patent
license to downstream recipients.  "Knowingly relying" means you have
actual knowledge that, but for the patent license, your conveying the
covered work in a country, or your recipient's use of the covered work
in a country, would infringe one or more identifiable patents in that
country that you have reason to believe are valid.

  If, pursuant to or in connection with a single transaction or
arrangement, you convey, or propagate by procuring conveyance of, a
covered work, and grant a patent license to some of the parties
receiving the covered work authorizing them to use, propagate, modify
or convey a specific copy of the covered work, then the patent license
you grant is automatically extended to all recipients of the covered
work and works based on it.

  A patent license is "discriminatory" if it does not include within
the scope of its coverage, prohibits the exercise of, or is
conditioned on the non-exercise of one or more of the rights that are
specifically granted under this License.  You may not convey a covered
work if you are a party to an arrangement with a third party that is
in the business of distributing software, under which you make payment
to the third party based on the extent of your activity of conveying
the work, and under which the third party grants, to any of the
parties who would receive the covered work from you, a discriminatory
patent license (a) in connection with copies of the covered work
conveyed by you (or copies made from those copies), or (b) primarily
for and in connection with specific products or compilations that
contain the covered work, unless you entered into that arrangement,
or that patent license was granted, prior to 28 March 2007.

  Nothing in this License shall be construed as excluding or limiting
any implied license or other defenses to infringement that may
otherwise be available to you under applicable patent law.

  12. No Surrender of Others' Freedom.

  If conditions are imposed on you (whether by court order, agreement or
otherwise) that contradict the conditions of this License, they do not
excuse you from the conditions of this License.  If you cannot convey a
covered work so as to satisfy simultaneously your obligations under this
License and any other pertinent obligations, then as a consequence you may
not convey it at all.  For example, if you agree to terms that obligate you
to collect a royalty for further conveying from those to whom you convey
the Program, the only way you could satisfy both those terms and this
License would be to refrain entirely from conveying the Program.

  13. Use with the GNU Affero General Public License.

  Notwithstanding any other provision of this License, you have
permission to link or combine any covered work with a work licensed
under version 3 of the GNU Affero General Public License into a single
combined work, and to convey the resulting work.  The terms of this
License will continue to apply to the part which is the covered work,
but the special requirements of the GNU Affero General Public License,
section 13, concerning interaction through a network will apply to the
combination as such.

  14. Revised Versions of this License.

  The Free Software Foundation may publish revised and/or new versions of
the GNU General Public License from time to time.  Such new versions will
be similar in spirit to the present version, but may differ in detail to
address new problems or concerns.

  Each version is given a distinguishing version number.  If the
Program specifies that a certain numbered version of the GNU General
Public License "or any later version" applies to it, you have the
option of following the terms and conditions either of that numbered
version or of any later version published by the Free Software
Foundation.  If the Program does not specify a version number of the
GNU General Public License, you may choose any version ever published
by the Free Software Foundation.

  If the Program specifies that a proxy can decide which future
versions of the GNU General Public License can be used, that proxy's
public statement of acceptance of a version permanently authorizes you
to choose that version for the Program.

  Later license versions may give you additional or different
permissions.  However, no additional obligations are imposed on any
author or copyright holder as a result of your choosing to follow a
later version.

  15. Disclaimer of Warranty.

  THERE IS NO WARRANTY FOR THE PROGRAM, TO THE EXTENT PERMITTED BY
APPLICABLE LAW.  EXCEPT WHEN OTHERWISE STATED IN WRITING THE COPYRIGHT
HOLDERS AND/OR OTHER PARTIES PROVIDE THE PROGRAM "AS IS" WITHOUT WARRANTY
OF ANY KIND, EITHER EXPRESSED OR IMPLIED, INCLUDING, BUT NOT LIMITED TO,
THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
PURPOSE.  THE ENTIRE RISK AS TO THE QUALITY AND PERFORMANCE OF THE PROGRAM
IS WITH YOU.  SHOULD THE PROGRAM PROVE DEFECTIVE, YOU ASSUME THE COST OF
ALL NECESSARY SERVICING, REPAIR OR CORRECTION.

  16. Limitation of Liability.

  IN NO EVENT UNLESS REQUIRED BY APPLICABLE LAW OR AGREED TO IN WRITING
WILL ANY COPYRIGHT HOLDER, OR ANY OTHER PARTY WHO MODIFIES AND/OR CONVEYS
THE PROGRAM AS PERMITTED ABOVE, BE LIABLE TO YOU FOR DAMAGES, INCLUDING ANY
GENERAL, SPECIAL, INCIDENTAL OR CONSEQUENTIAL DAMAGES ARISING OUT OF THE
USE OR INABILITY TO USE THE PROGRAM (INCLUDING BUT NOT LIMITED TO LOSS OF
DATA OR DATA BEING RENDERED INACCURATE OR LOSSES SUSTAINED BY YOU OR THIRD
PARTIES OR A FAILURE OF THE PROGRAM TO OPERATE WITH ANY OTHER PROGRAMS),
EVEN IF SUCH HOLDER OR OTHER PARTY HAS BEEN ADVISED OF THE POSSIBILITY OF
SUCH DAMAGES.

  17. Interpretation of Sections 15 and 16.

  If the disclaimer of warranty and limitation of liability provided
above cannot be given local legal effect according to their terms,
reviewing courts shall apply local law that most closely approximates
an absolute waiver of all civil liability in connection with the
Program, unless a warranty or assumption of liability accompanies a
copy of the Program in return for a fee.

                     END OF TERMS AND CONDITIONS

            How to Apply These Terms to Your New Programs

  If you develop a new program, and you want it to be of the greatest
possible use to the public, the best way to achieve this is to make it
free software which everyone can redistribute and change under these terms.

  To do so, attach the following notices to the program.  It is safest
to attach them to the start of each source file to most effectively
state the exclusion of warranty; and each file should have at least
the "copyright" line and a pointer to where the full notice is found.

    <one line to give the program's name and a brief idea of what it does.>
    Copyright (C) <year>  <name of author>

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, see <http://www.gnu.org/licenses/>.

Also add information on how to contact you by electronic and paper mail.

  If the program does terminal interaction, make it output a short
notice like this when it starts in an interactive mode:

    <program>  Copyright (C) <year>  <name of author>
    This program comes with ABSOLUTELY NO WARRANTY; for details type `show w'.
    This is free software, and you are welcome to redistribute it
    under certain conditions; type `show c' for details.

The hypothetical commands `show w' and `show c' should show the appropriate
parts of the General Public License.  Of course, your program's commands
might be different; for a GUI interface, you would use an "about box".

  You should also get your employer (if you work as a programmer) or school,
if any, to sign a "copyright disclaimer" for the program, if necessary.
For more information on this, and how to apply and follow the GNU GPL, see
<http://www.gnu.org/licenses/>.

  The GNU General Public License does not permit incorporating your program
into proprietary programs.  If your program is a subroutine library, you
may consider it more useful to permit linking proprietary applications with
the library.  If this is what you want to do, use the GNU Lesser General
Public License instead of this License.  But first, please read
<http://www.gnu.org/philosophy/why-not-lgpl.html>.
~~~~~

## public/engine/full/stockfish-19-single.js

~~~~~text
/*!
 * Stockfish.js 19 (c) 2026, Chess.com, LLC
 * https://github.com/nmrugg/stockfish.js
 * License: GPLv3
 *
 * Based on Stockfish (c) T. Romstad, M. Costalba, J. Kiiski, G. Linscott and other contributors.
 * https://github.com/official-stockfish/Stockfish
 */
!function(){function e(){var e,t=(e=globalThis.document?.currentScript?.src,async function(t={}){var r=t,n=!!globalThis.window,a=!!globalThis.WorkerGlobalScope,o=globalThis.process?.versions?.node&&"renderer"!=globalThis.process?.type;"undefined"!=typeof global&&"[object process]"===Object.prototype.toString.call(global.process)&&"undefined"!=typeof fetch&&("undefined"==typeof XMLHttpRequest&&(global.XMLHttpRequest=function(){var e,t={readyState:0,status:0,onerror:null,onreadystatechange:null,onload:null,open:function(t,r){e=r},send:function(){require("fs").readFile(e,function(e,r){t.readyState=4,e?(t.status=404,t.onerror(e)):(t.status=200,t.response=r,t.onreadystatechange(),t.onload())})}};return t}),fetch=null),r.print=function(e){r.listener&&r.listener(e)},r.printErr=function(e){r.listener&&r.listener(e)},r.terminate=function(){"undefined"!=typeof PThread&&PThread.Ha()};var i=[],s="./this.program",f=(e,t)=>{throw t};"undefined"!=typeof __filename?e=__filename:a&&(e=self.location.href);var u,l,c="";if(o){var d=require("node:fs");c=__dirname+"/",l=e=>(e=y(e)?new URL(e):e,d.readFileSync(e)),u=async e=>(e=y(e)?new URL(e):e,d.readFileSync(e,void 0)),process.argv.length>1&&(s=process.argv[1].replace(/\\/g,"/")),i=process.argv.slice(2),f=(e,t)=>{throw process.exitCode=e,t}}else if(n||a){try{c=new URL(".",e).href}catch{}a&&(l=e=>{var t=new XMLHttpRequest;return t.open("GET",e,!1),t.responseType="arraybuffer",t.send(null),new Uint8Array(t.response)}),u=async e=>{if((e=await fetch(e,{credentials:"same-origin"})).ok)return e.arrayBuffer();throw Error(e.status+" : "+e.url)}}var h,m,w=function(){}.bind(),p=function(){}.bind(),v=!1,y=e=>e.startsWith("file://");function g(){if(!S?.buffer?.resizable){var e=Ke.buffer;S=new Int8Array(e),ge=new Int16Array(e),pe=new Uint8Array(e),F=new Int32Array(e),ve=new Uint32Array(e),be=new Float64Array(e),ye=new BigInt64Array(e)}}function b(e){throw p(e=`Aborted(${e})`),v=!0,new WebAssembly.RuntimeError(e+". Build with -sASSERTIONS for more info.")}class k{name="ExitStatus";constructor(e){this.message=`Program terminated with exit(${e})`,this.status=e}}var S,F,T=()=>{var e=F[+Se>>2];return Se+=4,e},M=(e,t)=>{for(var r=0,n=e.length-1;n>=0;n--){var a=e[n];"."===a?e.splice(n,1):".."===a?(e.splice(n,1),r++):r&&(e.splice(n,1),r--)}if(t)for(;r;r--)e.unshift("..");return e},x=e=>{var t="/"===e.charAt(0),r="/"===e.slice(-1);return(e=M(e.split("/").filter(e=>!!e),!t).join("/"))||t||(e="."),e&&r&&(e+="/"),(t?"/":"")+e},I=e=>{var t=/^(\/?|)([\s\S]*?)((?:\.{1,2}|[^\/]+?|)(\.[^.\/]*|))(?:[\/]*)$/.exec(e).slice(1);return e=t[0],t=t[1],e||t?(t&&=t.slice(0,-1),e+t):"."},A=e=>(A=(()=>{if(o){var e=require("node:crypto");return t=>(e.randomFillSync(t),0)}return e=>(crypto.getRandomValues(e),0)})())(e),E=globalThis.TextDecoder&&new TextDecoder,G=(e,t=0)=>{for(var r=t,n=r+NaN;e[r]&&!(r>=n);)++r;if(r-t>16&&e.buffer&&E)return E.decode(e.subarray(t,r));for(n="";t<r;){var a=e[t++];if(128&a){var o=63&e[t++];if(192==(224&a))n+=String.fromCharCode((31&a)<<6|o);else{var i=63&e[t++];(a=224==(240&a)?(15&a)<<12|o<<6|i:(7&a)<<18|o<<12|i<<6|63&e[t++])<65536?n+=String.fromCharCode(a):(a-=65536,n+=String.fromCharCode(55296|a>>10,56320|1023&a))}}else n+=String.fromCharCode(a)}return n},_=[],C=e=>{for(var t=0,r=0;r<e.length;++r){var n=e.charCodeAt(r);n<=127?t++:n<=2047?t+=2:n>=55296&&n<=57343?(t+=4,++r):t+=3}return t},L=(e,t,r,n)=>{if(!(n>0))return 0;var a=r;n=r+n-1;for(var o=0;o<e.length;++o){var i=e.codePointAt(o);if(i<=127){if(r>=n)break;t[r++]=i}else if(i<=2047){if(r+1>=n)break;t[r++]=192|i>>6,t[r++]=128|63&i}else if(i<=65535){if(r+2>=n)break;t[r++]=224|i>>12,t[r++]=128|i>>6&63,t[r++]=128|63&i}else{if(r+3>=n)break;t[r++]=240|i>>18,t[r++]=128|i>>12&63,t[r++]=128|i>>6&63,t[r++]=128|63&i,o++}}return t[r]=0,r-a},D=[];function U(e,t){D[e]={input:[],output:[],R:t},ie(e,P)}var P={open(e){var t=D[e.node.rdev];if(!t)throw new H(43);e.tty=t,e.seekable=!1},close(e){e.tty.R.fsync(e.tty)},fsync(e){e.tty.R.fsync(e.tty)},read(e,t,r,n){if(!e.tty||!e.tty.R.ha)throw new H(60);for(var a=0,o=0;o<n;o++){try{var i=e.tty.R.ha(e.tty)}catch(e){throw new H(29)}if(void 0===i&&!a)throw new H(6);if(null==i)break;if(a++,t[r+o]=i,10===i)break}return a&&(e.node.atime=Date.now()),a},write(e,t,r,n){if(!e.tty||!e.tty.R.ea)throw new H(60);try{for(var a=0;a<n;a++)e.tty.R.ea(e.tty,t[r+a])}catch(e){throw new H(29)}return n&&(e.node.mtime=e.node.ctime=Date.now()),a}},j={ha(){e:{if(!_.length){var e=null;if(o){var t=Buffer.alloc(256),r=0,n=process.stdin.fd;try{r=d.readSync(n,t,0,256)}catch(e){if(!e.toString().includes("EOF"))throw e;r=0}r>0&&(e=t.slice(0,r).toString("utf-8"))}else globalThis.window?.prompt&&null!==(e=window.prompt("Input: "))&&(e+="\n");if(!e){e=null;break e}t=Array(C(e)+1),e=L(e,t,0,t.length),t.length=e,_=t}e=_.shift()}return e},ea(e,t){null===t||10===t?(w(G(e.output)),e.output=[]):0!=t&&e.output.push(t)},fsync(e){e.output?.length>0&&(w(G(e.output)),e.output=[])},qa:()=>({Aa:25856,Ca:5,za:191,Ba:35387,ya:[3,28,127,21,4,0,1,0,17,19,26,0,18,15,23,22,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]}),ra:()=>0,sa:()=>[24,80]},R={ea(e,t){null===t||10===t?(p(G(e.output)),e.output=[]):0!=t&&e.output.push(t)},fsync(e){e.output?.length>0&&(p(G(e.output)),e.output=[])}},N={N:null,P:()=>N.createNode(null,"/",16895,0),createNode(e,t,r,n){if(24576==(61440&r)||4096==(61440&r))throw new H(63);return N.N||(N.N={dir:{node:{T:N.G.T,S:N.G.S,lookup:N.G.lookup,V:N.G.V,rename:N.G.rename,unlink:N.G.unlink,rmdir:N.G.rmdir,readdir:N.G.readdir,symlink:N.G.symlink},stream:{M:N.F.M}},file:{node:{T:N.G.T,S:N.G.S},stream:{M:N.F.M,read:N.F.read,write:N.F.write,ja:N.F.ja,la:N.F.la}},link:{node:{T:N.G.T,S:N.G.S,readlink:N.G.readlink},stream:{}},ga:{node:{T:N.G.T,S:N.G.S},stream:oe}}),16384==(61440&(r=Q(e,t,r,n)).mode)?(r.G=N.N.dir.node,r.F=N.N.dir.stream,r.I={}):32768==(61440&r.mode)?(r.G=N.N.file.node,r.F=N.N.file.stream,r.J=0,r.I=N.na??(N.na=new Uint8Array(0))):40960==(61440&r.mode)?(r.G=N.N.link.node,r.F=N.N.link.stream):8192==(61440&r.mode)&&(r.G=N.N.ga.node,r.F=N.N.ga.stream),r.atime=r.mtime=r.ctime=Date.now(),e&&(e.I[t]=r,e.atime=e.mtime=e.ctime=r.atime),r},G:{T(e){var t={};return t.dev=8192==(61440&e.mode)?e.id:1,t.ino=e.id,t.mode=e.mode,t.nlink=1,t.uid=0,t.gid=0,t.rdev=e.rdev,16384==(61440&e.mode)?t.size=4096:32768==(61440&e.mode)?t.size=e.J:40960==(61440&e.mode)?t.size=e.link.length:t.size=0,t.atime=new Date(e.atime),t.mtime=new Date(e.mtime),t.ctime=new Date(e.ctime),t.blksize=4096,t.blocks=Math.ceil(t.size/t.blksize),t},S(e,t){for(var r of["mode","atime","mtime","ctime"])null!=t[r]&&(e[r]=t[r]);void 0!==t.size&&(t=t.size,e.J!=t&&(r=e.I,e.I=new Uint8Array(t),e.I.set(r.subarray(0,Math.min(t,e.J))),e.J=t))},lookup(){throw N.X||(N.X=new H(44),N.X.stack="<generic error, no stack>"),N.X},V:(e,t,r,n)=>N.createNode(e,t,r,n),rename(e,t,r){try{var n=K(t,r)}catch(e){}if(n){if(16384==(61440&e.mode))for(var a in n.I)throw new H(55);if(a=Z(n.parent.id,n.name),z[a]===n)z[a]=n.U;else for(a=z[a];a;){if(a.U===n){a.U=n.U;break}a=a.U}}delete e.parent.I[e.name],t.I[r]=e,e.name=r,t.ctime=t.mtime=e.parent.ctime=e.parent.mtime=Date.now()},unlink(e,t){delete e.I[t],e.ctime=e.mtime=Date.now()},rmdir(e,t){var r,n=K(e,t);for(r in n.I)throw new H(55);delete e.I[t],e.ctime=e.mtime=Date.now()},readdir:e=>[".","..",...Object.keys(e.I)],symlink:(e,t,r)=>((e=N.createNode(e,t,41471,0)).link=r,e),readlink(e){if(40960!=(61440&e.mode))throw new H(28);return e.link}},F:{read:(e,t,r,n,a)=>a>=e.node.J?0:(n=Math.min(e.node.J-a,n),t.set(e.node.I.subarray(a,a+n),r),n),write(e,t,r,n,a,o){if(t.buffer===S.buffer&&(o=!1),!n)return 0;if((e=e.node).mtime=e.ctime=Date.now(),o)e.I=t.subarray(r,r+n),e.J=n;else if(e.J||a){o=a+n;var i=e.I.length;i>=o||(o=Math.max(o,i*(i<1048576?2:1.125)>>>0),i&&(o=Math.max(o,256)),i=e.I.subarray(0,e.J),e.I=new Uint8Array(o),e.I.set(i)),e.I.set(t.subarray(r,r+n),a),e.J=Math.max(e.J,a+n)}else e.I=t.slice(r,r+n),e.J=n;return n},M(e,t,r){if(1===r?t+=e.position:2===r&&32768==(61440&e.node.mode)&&(t+=e.node.J),t<0)throw new H(28);return t},ja(e,t,r,n,a){if(32768!=(61440&e.node.mode))throw new H(43);if(e=e.node.I,2&a||e.buffer!==S.buffer){if(n=!0,b(),!(a=void 0))throw new H(48);e&&((r>0||r+t<e.length)&&(e=e.subarray?e.subarray(r,r+t):Array.prototype.slice.call(e,r,r+t)),S.set(e,a))}else n=!1,a=e.byteOffset;return{Ga:a,xa:n}},la:(e,t,r,n)=>(N.F.write(e,t,0,n,r,!1),0)}},O=null,$={},W=[],q=1,z=null,B=!1,J=!0,H=class{name="ErrnoError";constructor(e){this.L=e}},V=class{shared={};node=null;get flags(){return this.shared.flags}set flags(e){this.shared.flags=e}get position(){return this.shared.position}set position(e){this.shared.position=e}},X=class{G={};F={};W=null;listeners=null;fa=0;constructor(e,t,r,n){e||=this,this.parent=e,this.P=e.P,this.id=q++,this.name=t,this.mode=r,this.rdev=n,this.atime=this.mtime=this.ctime=Date.now()}get read(){return!(365&~this.mode)}set read(e){e?this.mode|=365:this.mode&=-366}get write(){return!(146&~this.mode)}set write(e){e?this.mode|=146:this.mode&=-147}va(){if(this.listeners){var e;for(t of this.listeners)t.exclusive?(e||=[]).push(t):t.ma(32);if(e){var t=(this.fa||0)%e.length;this.fa=t+1,e[t].ma(32)}}}};function Y(e,t={}){if(!e)throw new H(44);t.Z??(t.Z=!0),"/"===e.charAt(0)||(e="//"+e);var r=0;e:for(;r<40;r++){e=e.split("/").filter(e=>!!e);for(var n=O,a="/",o=0;o<e.length;o++){var i=o===e.length-1;if(i&&t.parent)break;if("."!==e[o])if(".."===e[o]){if(a=I(a),n===n.parent){e=a+"/"+e.slice(o+1).join("/"),r--;continue e}n=n.parent}else{a=x(a+"/"+e[o]);try{n=K(n,e[o])}catch(e){if(44===e?.L&&i&&t.ua)return{path:a};throw e}if(!n.W||i&&!t.Z||(n=n.W.root),40960==(61440&n.mode)&&(!i||t.Y)){if(!n.G.readlink)throw new H(52);"/"===(n=n.G.readlink(n)).charAt(0)||(n=I(a)+"/"+n),e=n+"/"+e.slice(o+1).join("/");continue e}}}return{path:a,node:n}}throw new H(32)}function Z(e,t){for(var r=0,n=0;n<t.length;n++)r=(r<<5)-r+t.charCodeAt(n)|0;return(e+r>>>0)%z.length}function K(e,t){var r=16384==(61440&e.mode)?(r=ee(e,"x"))?r:e.G.lookup?0:2:54;if(r)throw new H(r);for(r=z[Z(e.id,t)];r;r=r.U){var n=r.name;if(r.parent.id===e.id&&n===t)return r}return e.G.lookup(e,t)}function Q(e,t,r,n){return t=Z((e=new X(e,t,r,n)).parent.id,e.name),e.U=z[t],z[t]=e}function ee(e,t){return J?0:t.includes("r")&&!(292&e.mode)||t.includes("w")&&!(146&e.mode)||t.includes("x")&&!(73&e.mode)?2:0}function te(e,t){if(16384!=(61440&e.mode))return 54;try{return K(e,t),20}catch(e){}return ee(e,"wx")}function re(e){if(!(e=W[e]))throw new H(8);return e}function ne(e,t=-1){if(e=Object.assign(new V,e),-1==t)e:{for(t=0;t<=4096;t++)if(!W[t])break e;throw new H(33)}return e.fd=t,W[t]=e}function ae(e,t){var r=void 0,n=r?null:e;if(r??=e.G.S,!r)throw new H(63);try{r(n,t)}catch(e){if(e instanceof RangeError)throw new H(22);throw e}}var oe={open(e){e.F=$[e.node.rdev].F,e.F.open?.(e)},M(){throw new H(70)}};function ie(e,t){$[e]={F:t}}function se(e,t){var r="/"===t;if(r&&O)throw new H(10);if(!r&&t){var n=Y(t,{Z:!1});if(t=n.path,(n=n.node).W)throw new H(10);if(16384!=(61440&n.mode))throw new H(54)}t={type:e,Fa:{},ka:t,ta:[]},(e=e.P(t)).P=t,t.root=e,r?O=e:n&&(n.W=t,n.P&&n.P.ta.push(t))}function fe(e,t,r){var n=Y(e,{parent:!0}).node;if(!(e=e&&e.match(/([^\/]+|\/)\/*$/)[1]))throw new H(28);if("."===e||".."===e)throw new H(20);var a=te(n,e);if(a)throw new H(a);if(!n.G.V)throw new H(63);return n.G.V(n,e,t,r)}function ue(e){return fe(e,16895,0)}function le(e,t,r){void 0===r&&(r=t,t=438),fe(e,8192|t,r)}function ce(e,t){if(!((...e)=>{for(var t="",r=!1,n=e.length-1;n>=-1&&!r;n--){if("string"!=typeof(r=n>=0?e[n]:"/"))throw new TypeError("Arguments to path.resolve must be strings");if(!r)return"";t=r+"/"+t,r="/"===r.charAt(0)}return(r?"/":"")+(t=M(t.split("/").filter(e=>!!e),!r).join("/"))||"."})(e))throw new H(44);var r=Y(t,{parent:!0}).node;if(!r)throw new H(44);var n=te(r,t=t&&t.match(/([^\/]+|\/)\/*$/)[1]);if(n)throw new H(n);if(!r.G.symlink)throw new H(63);r.G.symlink(r,t,e)}function de(e,t,r=438){if(""===e)throw new H(44);if("string"==typeof t){var n={r:0,"r+":2,w:577,"w+":578,a:1089,"a+":1090}[t];if(void 0===n)throw Error(`Unknown file open mode: ${t}`);t=n}if(r=64&t?4095&r|32768:0,"object"==typeof e)n=e;else{var a=e.endsWith("/"),o=Y(e,{Y:!(131072&t),ua:!0});n=o.node,e=o.path}if(o=!1,64&t)if(n){if(128&t)throw new H(20)}else{if(a)throw new H(31);n=fe(e,511|r,0),o=!0}if(!n)throw new H(44);if(8192==(61440&n.mode)&&(t&=-513),65536&t&&16384!=(61440&n.mode))throw new H(54);if(!o&&(n?40960==(61440&n.mode)?a=32:(a=["r","w","rw"][3&t],512&t&&(a+="w"),a=16384==(61440&n.mode)&&("r"!==a||576&t)?31:ee(n,a)):a=44,a))throw new H(a);if(512&t&&!o){if(16384==(61440&(a="string"==typeof(a=n)?Y(a,{Y:!0}).node:a).mode))throw new H(31);if(32768!=(61440&a.mode))throw new H(28);if(e=ee(a,"w"))throw new H(e);ae(a,{size:0,timestamp:Date.now()})}e:{for(a=n;;){if(a===a.parent){a=a.P.ka;var i=i?"/"!==a[a.length-1]?`${a}/${i}`:a+i:a;break e}i=i?`${a.name}/${i}`:a.name,a=a.parent}i=void 0}return(t=ne({node:n,path:i,flags:-131713&t,seekable:!0,position:0,F:n.F,wa:[],error:!1})).F.open&&t.F.open(t),o&&(r&=511,ae(n="string"==typeof n?Y(n,{Y:!0}).node:n,{mode:4095&r|-4096&n.mode,ctime:Date.now(),Da:void 0})),t}function he(e,t,r){if(null===e.fd)throw new H(8);if(!e.seekable||!e.F.M)throw new H(70);if(0!=r&&1!=r&&2!=r)throw new H(28);e.position=e.F.M(e,t,r),e.wa=[]}function me(e,t,r,n){var a=void 0;if(n<0||a<0)throw new H(28);if(null===e.fd)throw new H(8);if(!(2097155&e.flags))throw new H(8);if(16384==(61440&e.node.mode))throw new H(31);if(!e.F.write)throw new H(28);e.seekable&&1024&e.flags&&he(e,0,2);var o=void 0!==a;if(o){if(!e.seekable)throw new H(70)}else a=e.position;return t=e.F.write(e,t,r,n,a,void 0),o||(e.position+=t),t}function we(e,t){e=x("/dev/"+e);var r=(e=>{var t=0;return e&&(t|=365),t})(!!t);we.ia??(we.ia=64);var n=we.ia++<<8;ie(n,{open(e){e.seekable=!1},close(){},read(e,r,n,a){for(var o=0,i=0;i<a;i++){try{var s=t()}catch(e){throw new H(29)}if(void 0===s&&!o)throw new H(6);if(null==s)break;o++,r[n+i]=s}return o&&(e.node.atime=Date.now()),o},write(e,t,r,n){for(var a=0;a<n;a++)try{(void 0)(t[r+a])}catch(e){throw new H(29)}return n&&(e.node.mtime=e.node.ctime=Date.now()),a}}),le(e,r,n)}var pe,ve,ye,ge,be,ke,Se=void 0,Fe={},Te=e=>{if(!v)try{return e()}catch(e){e instanceof k||"unwind"==e||f(1,e)}},Me=[],xe={},Ie=()=>{if(!ke){var e,t={USER:"web_user",LOGNAME:"web_user",PATH:"/",PWD:"/",HOME:"/home/web_user",LANG:(globalThis.navigator?.language??"C").replace("-","_")+".UTF-8",_:s};for(e in xe)void 0===xe[e]?delete t[e]:t[e]=xe[e];var r=[];for(e in t)r.push(`${e}=${t[e]}`);ke=r}return ke},Ae=e=>{var t=C(e)+1,r=Je(t);return L(e,pe,r,t),r},Ee=e=>{try{e()}catch(e){b(e)}};function Ge(e){var t=(...t)=>{De.push(e);try{return e(...t)}finally{v||(De.pop(),Ce&&1===_e&&!De.length&&(_e=0,Ee(Xe),"undefined"!=typeof Fibers&&Fibers.Ja()))}};return je.set(e,t),t}var _e=0,Ce=null,Le=0,De=[],Ue=new Map,Pe=new Map,je=new Map,Re=0,Ne=null,Oe=[];z=Array(4096),se(N,"/"),ue("/tmp"),ue("/home"),ue("/home/web_user"),function(){ue("/dev"),ie(259,{read:()=>0,write:(e,t,r,n)=>n,M:()=>0}),le("/dev/null",259),U(1280,j),U(1536,R),le("/dev/tty",1280),le("/dev/tty1",1536);var e=new Uint8Array(1024),t=0,r=()=>(t||(A(e),t=e.byteLength),e[--t]);we("random",r),we("urandom",r),ue("/dev/shm"),ue("/dev/shm/tmp")}(),function(){ue("/proc");var e=ue("/proc/self");ue("/proc/self/fd"),se({P(){var t=Q(e,"fd",16895,73);return t.F={M:N.F.M},t.G={lookup(e,t){var r=re(e=+t);return(e={parent:null,P:{ka:"fake"},G:{readlink:()=>r.path},id:e+1}).parent=e},readdir:()=>Array.from(W.entries()).filter(([,e])=>e).map(([e])=>e.toString())},t}},"/proc/self/fd")}(),r.print&&(w=r.print),r.printErr&&(p=r.printErr),r.wasmBinary&&(h=r.wasmBinary),r.ccall=(e,t,n,a,o)=>{function i(e){return u&&Be(u),"string"===t?e?G(pe,e):"":"boolean"===t?!!e:e}var s={string:e=>{var t=0;return null!=e&&0!==e&&(t=Ae(e)),t},array:e=>{var t=Je(e.length);return S.set(e,t),t}};e=r["_"+e];var f=[],u=0;if(a)for(var l=0;l<a.length;l++){var c=s[n[l]];c?(u||=He(),f[l]=c(a[l])):f[l]=a[l]}return n=Ce,a=e(...f),o=o?.async,Ce!=n?new Promise((e,t)=>{Ne={resolve:e,reject:t}}).then(i):(a=i(a),o?Promise.resolve(a):a)};var $e,We,qe,ze,Be,Je,He,Ve,Xe,Ye,Ze,Ke,Qe,et={98639912:()=>{try{r.onDoneSearching()}catch(e){}}},tt={b:function(e,t,r){Se=r;try{var n=re(e);switch(t){case 0:var a=T();if(a<0)break;for(;W[a];)a++;return function(e,t=-1){return e=ne(e,t),e.F?.Ea?.(e),e}(n,a).fd;case 1:case 2:case 13:case 14:return 0;case 3:return n.flags;case 4:return a=T(),n.flags=-289793&n.flags|289792&a,0;case 12:return a=T(),ge[a+0>>1]=2,0}return-28}catch(e){if("ErrnoError"!==e.name)throw e;return-e.L}},r:function(e,t,r){Se=r;try{var n=re(e);switch(t){case 21509:case 21510:case 21511:case 21512:case 21524:case 21515:return n.tty?0:-59;case 21505:if(!n.tty)return-59;if(n.tty.R.qa){e=[3,28,127,21,4,0,1,0,17,19,26,0,18,15,23,22,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0];var a=T();F[a>>2]=25856,F[a+4>>2]=5,F[a+8>>2]=191,F[a+12>>2]=35387;for(var o=0;o<32;o++)S[a+o+17]=e[o]||0}return 0;case 21506:case 21507:case 21508:if(!n.tty)return-59;if(n.tty.R.ra)for(a=T(),e=[],o=0;o<32;o++)e.push(S[a+o+17]);return 0;case 21519:return n.tty?(a=T(),F[a>>2]=0):-59;case 21520:return n.tty?-28:-59;case 21537:case 21531:if(a=T(),!n.F.pa)throw new H(59);return n.F.pa(n,t,a);case 21523:return n.tty?(n.tty.R.sa&&(o=[24,80],a=T(),ge[a>>1]=o[0],ge[a+2>>1]=o[1]),0):-59;default:return-28}}catch(e){if("ErrnoError"!==e.name)throw e;return-e.L}},d:function(e,t,r,n){Se=n;try{var a=t=t?G(pe,t):"";if("/"===a.charAt(0))t=a;else{var o=-100===e?"/":re(e).path;if(0==a.length)throw new H(44);t=o+"/"+a}var i=n?T():0;return 64&r&&(i&=-19),de(t,r,i).fd}catch(e){if("ErrnoError"!==e.name)throw e;return-e.L}},i:()=>b(""),h:()=>{},k:(e,t)=>{if(Fe[e]&&(clearTimeout(Fe[e].id),delete Fe[e]),!t)return 0;var r=setTimeout(()=>{delete Fe[e],Te(()=>qe(e,performance.now()))},t);return Fe[e]={id:r,Ia:t},0},l:(e,t,r,n)=>{var a=(new Date).getFullYear(),o=new Date(a,0,1).getTimezoneOffset();a=new Date(a,6,1).getTimezoneOffset(),ve[e>>2]=60*Math.max(o,a),F[t>>2]=Number(o!=a),e=(t=e=>{var t=Math.abs(e);return`UTC${e>=0?"-":"+"}${String(Math.floor(t/60)).padStart(2,"0")}${String(t%60).padStart(2,"0")}`})(o),t=t(a),a<o?(L(e,pe,r,17),L(t,pe,n,17)):(L(e,pe,n,17),L(t,pe,r,17))},e:function(e,t,r){return e>=0&&e<=3?(ye[r>>3]=BigInt(Math.round(1e3*(0===e?Date.now():performance.now())*1e3)),0):28},j:(e,t,r)=>{Me.length=0;for(var n;n=pe[t++];){var a=105!=n;r+=(a&=112!=n)&&r%8?4:0,Me.push(112==n?ve[r>>2]:106==n?ye[r>>3]:105==n?F[r>>2]:be[r>>3]),r+=a?8:4}return et[e](...Me)},f:e=>{var t=pe.length;if((e>>>=0)>2147483648)return!1;for(var r=1;r<=4;r*=2){var n=t*(1+.2/r);n=Math.min(n,e+100663296);e:{n=(Math.min(2147483648,65536*Math.ceil(Math.max(e,n)/65536))-Ke.buffer.byteLength+65535)/65536|0;try{Ke.grow(n),g();var a=1;break e}catch(e){}a=void 0}if(a)return!0}return!1},s:function(e){return(e=>function(e){if(!v){if(0===_e){var t=!1,r=!1;e((e=0)=>{if(!v&&(Le=e,t=!0,r)){_e=2,Ee(()=>Ye(Ce)),"undefined"!=typeof MainLoop&&MainLoop.oa&&MainLoop.resume(),e=!1;try{var n=function(){var e=Pe.get(F[Ce+8>>2]);return e=je.get(e),Te(e)}()}catch(t){n=t,e=!0}var a=!1;if(!Ce){var o=Ne;o&&(Ne=null,(e?o.reject:o.resolve)(n),a=!0)}if(e&&!a)throw n}}),r=!0,t||(_e=1,Ce=function(){var e=ze(10485772),t=e+12;if(ve[e>>2]=t,ve[e+4>>2]=t+10485760,t=De[0],!Ue.has(t)){var r=Re++;Ue.set(t,r),Pe.set(r,t)}return t=Ue.get(t),F[e+8>>2]=t,e}(),"undefined"!=typeof MainLoop&&MainLoop.oa&&MainLoop.pause(),Ee(()=>Ve(Ce)))}else 2===_e?(_e=0,Ee(Ze),We(Ce),Ce=null,Oe.forEach(Te)):b(`invalid state: ${_e}`);return Le}}(async t=>{t(await e())}))(()=>new Promise(t=>setTimeout(t,e)))},m:(e,t)=>{var r,n=0,a=0;for(r of Ie()){var o=t+n;ve[e+a>>2]=o,n+=L(r,pe,o,1/0)+1,a+=4}return 0},n:(e,t)=>{var r=Ie();for(var n of(ve[e>>2]=r.length,e=0,r))e+=C(n)+1;return ve[t>>2]=e,0},a:e=>{f(e,new k(e))},c:function(e){try{var t=re(e);if(null===t.fd)throw new H(8);t.da&&(t.da=null),t.node?.va();try{t.F.close&&t.F.close(t)}catch(e){throw e}finally{W[t.fd]=null}return t.fd=null,0}catch(e){if("ErrnoError"!==e.name)throw e;return e.L}},q:function(e,t,r,n){try{e:{var a=re(e);e=t;for(var o,i=t=0;i<r;i++){var s=ve[e>>2],f=ve[e+4>>2];e+=8;try{var u=a,l=s,c=f,d=o,h=S;if(c<0||d<0)throw new H(28);if(null===u.fd)throw new H(8);if(1==(2097155&u.flags))throw new H(8);if(16384==(61440&u.node.mode))throw new H(31);if(!u.F.read)throw new H(28);var m=void 0!==d;if(m){if(!u.seekable)throw new H(70)}else d=u.position;var w=u.F.read(u,h,l,c,d);m||(u.position+=w);var p=w}catch(e){if(t>0&&e instanceof H&&(6==e.L||6==e.L))break;throw e}if(p<0){var v=-1;break e}if(t+=p,p<f)break;void 0!==o&&(o+=p)}v=t}return ve[n>>2]=v,0}catch(e){if("ErrnoError"!==e.name)throw e;return e.L}},o:function(e,t,r,n){t=t<-9007199254740992||t>9007199254740992?NaN:Number(t);try{if(isNaN(t))return 22;var a=re(e);return he(a,t,r),ye[n>>3]=BigInt(a.position),a.da&&!t&&0===r&&(a.da=null),0}catch(e){if("ErrnoError"!==e.name)throw e;return e.L}},p:function(e,t,r,n){try{var a=re(e);if(e=t,1==r)var o=me(a,S,ve[e>>2],ve[e+4>>2]);else{for(var i=t=0,s=e;i<r;i++,s+=8)t+=ve[s+4>>2];var f=new Uint8Array(t);for(i=s=0;i<r;i++,e+=8){var u=ve[e>>2],l=ve[e+4>>2];f.set(pe.subarray(u,u+l),s),s+=l}o=me(a,f,0,t)}return ve[n>>2]=o,0}catch(e){if("ErrnoError"!==e.name)throw e;return e.L}},g:e=>{f(e,new k(e))}};return Qe=await async function(){function e(e){var t=Qe=e.exports;e={};for(let[r,n]of Object.entries(t))"function"==typeof n?(t=Ge(n),e[r]=t):e[r]=n;return e=Qe=e,$e=r._main=e.v,r._command=e.w,r._isSearching=e.x,We=e.y,qe=e.z,ze=e.A,Be=e.B,Je=e.C,He=e.D,e.E,e.H,e.K,e.O,Ve=e._,Xe=e.$,Ye=e.aa,Ze=e.ba,Ke=e.t,g(),Qe}var t,n={a:tt},a=r.instantiateWasm;return a?new Promise(t=>{a(n,r=>t(e(r)))}):(m??=r.locateFile?r.locateFile("stockfish.wasm",c):c+"stockfish.wasm",t=await async function(e){var t=m;if(!h&&!o)try{var r=fetch(t,{credentials:"same-origin"});return await WebAssembly.instantiateStreaming(r,e)}catch(e){p(`wasm streaming compile failed: ${e}`),p("falling back to ArrayBuffer instantiation")}return async function(e,t){try{var r=await async function(e){if(!h)try{var t=await u(e);return new Uint8Array(t)}catch{}if(e==m&&h)e=new Uint8Array(h);else{if(!l)throw"both async and sync fetching of the wasm failed";e=l(e)}return e}(e);return await WebAssembly.instantiate(r,t)}catch(e){p(`failed to asynchronously prepare wasm: ${e}`),b(e)}}(t,e)}(n),e(t.instance))}(),await async function(e=i){v||(r.noFSInit||B||(B=!0,ce("/dev/tty","/dev/stdin"),ce("/dev/tty","/dev/stdout"),ce("/dev/tty1","/dev/stderr"),de("/dev/stdin",0),de("/dev/stdout",1),de("/dev/stderr",1)),Qe.u(),J=!1,function(e=[]){var t=$e;e.unshift(s);var r,n=e.length,a=Je(4*(n+1)),o=a;for(r of e)ve[o>>2]=Ae(r),o+=4;ve[o>>2]=0;try{var i=t(n,a);f(i,new k(i))}catch(e){e instanceof k||"unwind"==e||f(1,e)}}(e))}(),r});return"object"==typeof exports&&"object"==typeof module?(module.exports=t,module.exports.default=t):"function"==typeof define&&define.amd&&define([],()=>t),t}"undefined"!=typeof globalThis&&"string"==typeof globalThis.name&&0===globalThis.name.indexOf("em-pthread")||"undefined"!=typeof global&&"[object process]"===Object.prototype.toString.call(global.process)&&"em-pthread"===require("node:worker_threads").workerData?e():"undefined"!=typeof onmessage&&("undefined"==typeof window||void 0===window.document)||"undefined"!=typeof global&&"[object process]"===Object.prototype.toString.call(global.process)?function(){var t,r,n,a,o="undefined"!=typeof global&&"[object process]"===Object.prototype.toString.call(global.process),i={},s=[],f=[];function u(e){if(i.ccall("command",null,["string"],[e],{async:/^go\b/.test(e)}),"quit"===e){try{i.terminate()}catch(e){}try{self.close()}catch(e){}try{process.exit()}catch(e){}}return!0}function l(){for(;f.length&&(!i._isSearching||!i._isSearching());)u(f.shift())}function c(e){"go"===(e=e.trim()).substring(0,2)||"setoption"===e.substring(0,9)?f.push(e):u(e),l()}function d(){if(i._isReady&&!i._isReady())return setTimeout(d,10);var e;i.onDoneSearching=function(){setTimeout(l,1)},i.processCommand=c,s.length&&(e=0,function t(){for(var r;e<s.length;){if((r=s[e++]).startsWith("sleep "))return setTimeout(t,r.slice(6));c(r)}}())}o?(r=require("path"),t=r.join(__dirname,r.basename(__filename,r.extname(__filename))+".wasm"),i={locateFile:function(e){return e.indexOf(".wasm")>-1?e.indexOf(".wasm.map")>-1?t+".map":t:__filename},listener:function(e){process.stdout.write(e+"\n")}},s=process.argv.slice(2),require.main===module?(e()(i).then(d),require("readline").createInterface({input:process.stdin,output:process.stdout,completer:function(e){var t=["binc ","btime ","confidence ","depth ","infinite ","mate ","maxdepth ","maxtime ","mindepth ","mintime ","moves ","movestogo ","movetime ","ponder ","searchmoves ","shallow ","winc ","wtime "];function r(t){return 0===t.toLowerCase().indexOf(e.toLowerCase())}var n=["compiler","d","eval","flip","go ","isready","ponderhit","position fen ","position startpos","position startpos moves ","quit","setoption name Clear Hash value true","setoption name Hash value ","setoption name Minimum Thinking Time value ","setoption name Move Overhead value ","setoption name MultiPV value ","setoption name Ponder value ","setoption name Skill Level value ","setoption name Slow Mover value ","setoption name Threads value ","setoption name UCI_Chess960 value false","setoption name UCI_Chess960 value true","setoption name UCI_LimitStrength value true","setoption name UCI_LimitStrength value false","setoption name UCI_Elo value ","setoption name UCI_ShowWDL value true","setoption name UCI_ShowWDL value false","setoption name nodestime value ","stop","uci","ucinewgame"].filter(r);return n.length||(n=(e=e.replace(/^.*\s/,""))?t.filter(r):t),[n,e]},historySize:100}).on("line",function(e){e&&(i.processCommand?i.processCommand(e):s.push(e),"quit"===e&&process.exit())}).on("close",function(){process.exit()}).setPrompt("")):module.exports=function(){return e()(i).then(d),i.processCommand=function(e){s.push(e)},i}):(a=self.location.hash.substr(1).split(","),t=decodeURIComponent(a[0]||location.origin+location.pathname.replace(/\.js$/i,".wasm")),function(r){{var a,o;function s(){return function(e,t,r){var i;n&&(i=function(e,t,r){var n,a,o=e/((Date.now()-r||1)/1e3),i=0;return o>0&&e<t&&(i=(t-e)/o),{percent:e/t,loaded:e,total:t,speedBytesPerSec:o,speedText:(a=o,a<1024?Math.round(a)+" B/s":a<1048576?(a/1024).toFixed(1)+" KB/s":(a/1048576).toFixed(1)+" MB/s"),eta:i,etaText:(n=i,!n||n<0?"":n<60?Math.ceil(n)+" sec":Math.round(n/60)+" min")}}(t,r,e),o=i,a||(a=setTimeout(function(){a=null,n.postMessage(o),o.percent>=1&&(n.close(),n=null)},4)))}}(i={locateFile:function(e){return e.indexOf(".wasm")>-1?e.indexOf(".wasm.map")>-1?t+".map":r||t:self.location.href},listener:function(e){postMessage(e)}}).instantiateWasm=function(e,r){var n=s();return function(e,t){return fetch(e).then(function(e){var r=Date.now();if(!e.ok)throw new Error("HTTP "+e.status+": "+e.statusText);var n=99169054,a=0,o=e.body.getReader(),i=new ReadableStream({start:function(e){!function i(){o.read().then(function(o){var s=o.done,f=o.value;if(s)return t(r,n,n),void e.close();a+=f.byteLength,t(r,a,n),e.enqueue(f),i()}).catch(function t(r){e.error(r),t(r)})}()}}),s=new Headers(e.headers);return new Response(i,{status:e.status,statusText:e.statusText,headers:s})})}(t,n).then(function(t){return WebAssembly.instantiateStreaming(t,e)}).then(function(e){return r(e.instance,e.module),e.instance.exports}).catch(function(e){throw e})}}e()(i).then(d).catch(function(e){setTimeout(function(){throw e},1)})}(),onmessage||(onmessage=function(e){if("setoption name CanOutputEngineDownloadProgress"===e.data)postMessage("info WillOutputEngineDownloadProgress");else if(e.data.progressPort)n=e.data.progressPort;else if(i.processCommand?i.processCommand(e.data):s.push(e.data),"quit"===e.data)try{self.close()}catch(e){}}))}():"object"==typeof document&&document.currentScript?document.currentScript._exports=e():e()}();
~~~~~

## public/engine/NOTICE.txt

~~~~~text
Stockfish.js 19 full single-threaded WebAssembly engine. GPL-3.0. Source: https://github.com/nmrugg/stockfish.js
~~~~~

## public/icons/repsachess.svg

~~~~~text
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="#141a16"/>
  <rect x="76" y="76" width="360" height="360" rx="44" fill="#202a23"/>
  <path d="M76 120h90v90H76zm180 0h90v90h-90zM166 210h90v90h-90zm180 0h90v90h-90zM76 300h90v90H76zm180 0h90v90h-90z" fill="#8fb59a"/>
  <path d="M278 135c-27 0-48 21-48 48 0 15 7 28 18 37l-18 83h96l-18-83c11-9 18-22 18-37 0-26-21-48-48-48zm-50 183-18 20v16h136v-16l-18-20z" fill="#e1eee3"/>
  <path d="M274 146v34m-16-17h32" stroke="#1b241e" stroke-linecap="round" stroke-width="8"/>
</svg>
~~~~~

## public/manifest.webmanifest

~~~~~text
{
  "name": "repsachess — шахматный анализ",
  "short_name": "repsachess",
  "description": "Локальный шахматный анализ с Stockfish.",
  "start_url": "./",
  "scope": "./",
  "display": "standalone",
  "background_color": "#101311",
  "theme_color": "#101311",
  "orientation": "any",
  "icons": [
    {
      "src": "./icons/repsachess.svg",
      "sizes": "any",
      "type": "image/svg+xml",
      "purpose": "any maskable"
    },
    {
      "src": "./icons/repsachess.png",
      "sizes": "180x180",
      "type": "image/png",
      "purpose": "any"
    }
  ]
}
~~~~~

## public/pieces/pieces.svg

~~~~~text
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45">
  <!-- Original repsachess Staunton-inspired artwork; included under the project GPL-3.0 license. -->
  <symbol id="wp" viewBox="0 0 45 45"><g fill="#f3f2eb" stroke="#292e36" stroke-width="1.45" stroke-linejoin="round" stroke-linecap="round"><circle cx="22.5" cy="10.2" r="4.1"/><path d="M18.5 15.1c.2 3.2 2.2 5.2 2.2 7.7 0 2.1-1.6 4.1-3.1 6.6-1.1 1.8-1.8 3.8-2.1 5.2h14c-.3-1.4-1-3.4-2.1-5.2-1.5-2.5-3.1-4.5-3.1-6.6 0-2.5 2-4.5 2.2-7.7zM14 35h17l2.2 3.7H11.8z"/><path d="M18.2 17.5h8.6M17 31.7h11" fill="none" opacity=".55"/></g></symbol>
  <symbol id="bp" viewBox="0 0 45 45"><g fill="#2b3038" stroke="#d6dae2" stroke-width="1.45" stroke-linejoin="round" stroke-linecap="round"><circle cx="22.5" cy="10.2" r="4.1"/><path d="M18.5 15.1c.2 3.2 2.2 5.2 2.2 7.7 0 2.1-1.6 4.1-3.1 6.6-1.1 1.8-1.8 3.8-2.1 5.2h14c-.3-1.4-1-3.4-2.1-5.2-1.5-2.5-3.1-4.5-3.1-6.6 0-2.5 2-4.5 2.2-7.7zM14 35h17l2.2 3.7H11.8z"/><path d="M18.2 17.5h8.6M17 31.7h11" fill="none" opacity=".55"/></g></symbol>
  <symbol id="wn" viewBox="0 0 45 45"><g fill="#f3f2eb" stroke="#292e36" stroke-width="1.35" stroke-linejoin="round" stroke-linecap="round"><path d="M10.5 37.4h24l-2.1-4-5.3-2.7 2.4-3.1 3.2-2.2 1-4.1-2.1-4.1-4.8-2.2-3-5.5-4.1 4.1-4.1-2.2-3.2 5-4.1.7-2.8 4.3 4.2 2.7-1.3 3.5-3 4.6z"/><path d="m18.7 14.8 2.2 2.8 3.6.1m-9.2 5.2 4.9 1.7m-5.6 7.3h13.3" fill="none"/><circle cx="25.6" cy="17.4" r=".95" fill="#292e36" stroke="none"/><path d="M9.3 37.4h26.4v2H9.3z"/></g></symbol>
  <symbol id="bn" viewBox="0 0 45 45"><g fill="#2b3038" stroke="#d6dae2" stroke-width="1.35" stroke-linejoin="round" stroke-linecap="round"><path d="M10.5 37.4h24l-2.1-4-5.3-2.7 2.4-3.1 3.2-2.2 1-4.1-2.1-4.1-4.8-2.2-3-5.5-4.1 4.1-4.1-2.2-3.2 5-4.1.7-2.8 4.3 4.2 2.7-1.3 3.5-3 4.6z"/><path d="m18.7 14.8 2.2 2.8 3.6.1m-9.2 5.2 4.9 1.7m-5.6 7.3h13.3" fill="none"/><circle cx="25.6" cy="17.4" r=".95" fill="#d6dae2" stroke="none"/><path d="M9.3 37.4h26.4v2H9.3z"/></g></symbol>
  <symbol id="wb" viewBox="0 0 45 45"><g fill="#f3f2eb" stroke="#292e36" stroke-width="1.45" stroke-linejoin="round" stroke-linecap="round"><path d="M22.5 5.2a3.4 3.4 0 1 1-2.5 5.7c-2.6 2-5 5.2-5 9.5 0 4.1 2.2 6.7 3.5 10.1h8c1.3-3.4 3.5-6 3.5-10.1 0-4.3-2.4-7.5-5-9.5a3.4 3.4 0 0 1-2.5-5.7zM14.4 31h16.2l2.5 4H11.9zM10.4 35.8h24.2v3.4H10.4z"/><path d="m18.6 17.1 8.3 8.8" fill="none"/><path d="M16.4 31.4h12.2" fill="none" opacity=".55"/></g></symbol>
  <symbol id="bb" viewBox="0 0 45 45"><g fill="#2b3038" stroke="#d6dae2" stroke-width="1.45" stroke-linejoin="round" stroke-linecap="round"><path d="M22.5 5.2a3.4 3.4 0 1 1-2.5 5.7c-2.6 2-5 5.2-5 9.5 0 4.1 2.2 6.7 3.5 10.1h8c1.3-3.4 3.5-6 3.5-10.1 0-4.3-2.4-7.5-5-9.5a3.4 3.4 0 0 1-2.5-5.7zM14.4 31h16.2l2.5 4H11.9zM10.4 35.8h24.2v3.4H10.4z"/><path d="m18.6 17.1 8.3 8.8" fill="none"/><path d="M16.4 31.4h12.2" fill="none" opacity=".55"/></g></symbol>
  <symbol id="wr" viewBox="0 0 45 45"><g fill="#f3f2eb" stroke="#292e36" stroke-width="1.45" stroke-linejoin="round" stroke-linecap="round"><path d="M10.4 7h6v5h4.2V7h4v5h4.2V7h6v9.7l-3.8 3.8v9l3.8 5.3v3.4H10.2v-3.4l3.8-5.3v-9l-3.6-3.8z"/><path d="M12.1 15.8h20.8M15 30h15M10.4 38.2h24.2M15.1 21.3h14.8" fill="none"/></g></symbol>
  <symbol id="br" viewBox="0 0 45 45"><g fill="#2b3038" stroke="#d6dae2" stroke-width="1.45" stroke-linejoin="round" stroke-linecap="round"><path d="M10.4 7h6v5h4.2V7h4v5h4.2V7h6v9.7l-3.8 3.8v9l3.8 5.3v3.4H10.2v-3.4l3.8-5.3v-9l-3.6-3.8z"/><path d="M12.1 15.8h20.8M15 30h15M10.4 38.2h24.2M15.1 21.3h14.8" fill="none"/></g></symbol>
  <symbol id="wq" viewBox="0 0 45 45"><g fill="#f3f2eb" stroke="#292e36" stroke-width="1.45" stroke-linejoin="round" stroke-linecap="round"><path d="m10.5 12.5 4.5 5.1 4.1-7.6 3.4 7.2 3.7-7.2 4 7.6 4.3-5.1-2.4 12.6-3.1 5.5H16l-3.1-5.5zM14.2 31.2h16.6l2.2 4H12zM10.5 35.8h24v3.4h-24z"/><circle cx="10.4" cy="10" r="1.9"/><circle cx="19" cy="7.8" r="1.9"/><circle cx="26.2" cy="7.8" r="1.9"/><circle cx="34.6" cy="10" r="1.9"/><path d="M15 26.4h15" fill="none" opacity=".55"/></g></symbol>
  <symbol id="bq" viewBox="0 0 45 45"><g fill="#2b3038" stroke="#d6dae2" stroke-width="1.45" stroke-linejoin="round" stroke-linecap="round"><path d="m10.5 12.5 4.5 5.1 4.1-7.6 3.4 7.2 3.7-7.2 4 7.6 4.3-5.1-2.4 12.6-3.1 5.5H16l-3.1-5.5zM14.2 31.2h16.6l2.2 4H12zM10.5 35.8h24v3.4h-24z"/><circle cx="10.4" cy="10" r="1.9"/><circle cx="19" cy="7.8" r="1.9"/><circle cx="26.2" cy="7.8" r="1.9"/><circle cx="34.6" cy="10" r="1.9"/><path d="M15 26.4h15" fill="none" opacity=".55"/></g></symbol>
  <symbol id="wk" viewBox="0 0 45 45"><g fill="#f3f2eb" stroke="#292e36" stroke-width="1.45" stroke-linejoin="round" stroke-linecap="round"><path d="M20.5 4.8h4v5h5v3.8h-5v4.8h-4v-4.8h-5V9.8h5zM17.2 20.1h10.6l3.4 5.1-2.5 5.9H16.3l-2.5-5.9zM14.2 31.5h16.6l2.3 4H11.9zM10.4 36h24.2v3.3H10.4z"/><path d="M18 21.6h9M16.7 30.1h11.6" fill="none" opacity=".55"/></g></symbol>
  <symbol id="bk" viewBox="0 0 45 45"><g fill="#2b3038" stroke="#d6dae2" stroke-width="1.45" stroke-linejoin="round" stroke-linecap="round"><path d="M20.5 4.8h4v5h5v3.8h-5v4.8h-4v-4.8h-5V9.8h5zM17.2 20.1h10.6l3.4 5.1-2.5 5.9H16.3l-2.5-5.9zM14.2 31.5h16.6l2.3 4H11.9zM10.4 36h24.2v3.3H10.4z"/><path d="M18 21.6h9M16.7 30.1h11.6" fill="none" opacity=".55"/></g></symbol>
</svg>
~~~~~

## public/sw.js

~~~~~text
const CACHE_PREFIX = "repsachess-shell-";
const CACHE_NAME = "repsachess-shell-v13";
const BUILD_ASSETS = [];
const scopedUrl = (path) => new URL(path, self.registration.scope).toString();
const CORE_ASSETS = [
  "",
  "index.html",
  "manifest.webmanifest",
  "icons/repsachess.svg",
  "icons/repsachess.png",
  "pieces/pieces.svg",
  "engine/full/stockfish-19-single.js",
  "engine/NOTICE.txt",
  "engine/Copying.txt",
  ...BUILD_ASSETS
].map(scopedUrl);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const requestUrl = new URL(request.url);
  const scopePath = new URL(self.registration.scope).pathname;
  if (request.method !== "GET" || requestUrl.origin !== self.location.origin || !requestUrl.pathname.startsWith(scopePath)) return;
  let cacheWritePromise = Promise.resolve();
  const responsePromise = caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && request.destination !== "document") {
          const clone = response.clone();
          cacheWritePromise = caches.open(CACHE_NAME)
            .then((cache) => cache.put(request, clone))
            .catch(() => undefined);
        }
        return response;
      }).catch(async () => {
        if (request.mode === "navigate") {
          const shell = await caches.match(scopedUrl("index.html"));
          if (shell) return shell;
        }
        throw new TypeError("repsachess resource is unavailable offline: " + requestUrl.pathname);
      });
    });
  event.respondWith(responsePromise);
  event.waitUntil(responsePromise.then(() => cacheWritePromise).catch(() => undefined));
});
~~~~~

## README.md

~~~~~text
# repsachess

Текущая версия исходников: **0.2.5**.

Локальный шахматный анализатор с интерактивной доской, полноэкранным редактором позиций и Stockfish 19 Full. Анализ выполняется локально; при ошибке загрузки Full показывается явная ошибка, Lite не используется.

## Скачать

- [Последний релиз Android и Linux](https://github.com/repsaaa/repsachess-tal-style/releases/latest) — APK и AppImage, когда они доступны.
- [Windows в Edge или Chrome](https://repsaaa.github.io/repsachess-tal-style/) — установить PWA через меню браузера; EXE снят с распространения после предупреждения Defender.
- [iPhone и iPad в Safari](https://repsaaa.github.io/repsachess-tal-style/) — «Поделиться» → «На экран Домой»; для этой версии доступна PWA, IPA не собран.

## Запуск

Требуется Node.js 22.12.0 или новее.

~~~powershell
npm install
npm run dev
~~~

Для настольного режима разработки используйте npm run desktop:dev. Для сборки PWA выполните npm run build, затем npm run preview.

Сборки:

- Android APK: `npm run package:android` → `dist/repsachess-android.apk` и версионная копия. Команда собирает только подписанную release-версию и завершается ошибкой, если нет release-подписи. Локально можно положить секретный `tools/signing/release-signing.local.json` (этот путь исключён из Git) либо задать `REPSACHESS_KEYSTORE_FILE`, `REPSACHESS_KEYSTORE_PASSWORD`, `REPSACHESS_KEY_ALIAS`, `REPSACHESS_KEY_PASSWORD`. Перед копированием скрипт проверяет APK v2-подпись, application ID, версию, флаг debuggable, разрешения и совпадение сертификата с локальным v0.1.5, если он имеется. Подпись не гарантирует, что Chrome или Play Protect перестанут предупреждать о загрузке APK с сайта.
- Windows: portable EXE временно снят с распространения после обнаружения `Trojan:Win32/Wacatac.B!ml` в сборке v0.1.1. Не скачивайте и не восстанавливайте старый v0.1.1 EXE; пока используйте веб-версию в Edge/Chrome.
- Linux AppImage: GitHub Actions собирает `repsachess-linux.AppImage` для релиза на Linux x64. Локально `npm run package:linux` запускается на Linux x64; сборка требует возможности создавать symlink.

Windows EXE остаётся отключённым после предупреждения Microsoft Defender в сборке v0.1.1. Не отключайте антивирус и не используйте старый EXE. Для Windows используйте PWA в Edge/Chrome; для iPhone/iPad установите PWA из Safari. Каждый новый APK нужно отдельно проверить локальным антивирусом; подпись не снимает предупреждение о sideload или репутации загрузки.

## Возможности

- Легальные ходы, рокировка, взятие на проходе и превращение пешки.
- Board Editor с расстановкой фигур, очередью хода, FEN и правами рокировки.
- Навигация по ходам, альтернативные продолжения и переворот доски.
- Только Stockfish 19 Full WebAssembly; при ошибке движок явно сообщает о сбое, бесшумного перехода на Lite нет.
- Рекомендации публикуются только из одного полного MultiPV-снимка для той же позиции и глубины: синий — Stockfish №1, серый — №2, фиолетовый слот — первый безопасный ход Stockfish среди №3 и далее.
- Фиолетовый слот не использует распознавание жертв, мотивов, сложности защиты или эвристический «творческий балл». Это обычный ранжированный вариант Stockfish; подпись сообщает его фактический номер и потерю оценки.
- Оценки мата не переводятся в centipawn и не сравниваются с лимитом 0.50 пешки. Матовое изменение отображается как переход Stockfish, например `M3 → M5`; смешанные mate/cp-линии допускаются только при сопоставимых безопасных WDL-данных.
- Полноэкранный Board Editor с расстановкой фигур, перемещением короля без дубликатов, очисткой прав рокировки, undo/redo, FEN и предпросмотром анализа.
- Один основной поиск MultiPV Stockfish Full выполняется до фиксированной цели 40 ply (либо до числа легальных ходов, если оно меньше). Промежуточные стрелки и оценка скрыты; итоговые ходы и шкала публикуются вместе и остаются неизменными до новой позиции или явного перезапуска.
- Ручная остановка может показать последний полный MultiPV-снимок с фактически достигнутой глубиной; он помечается как частичный и не выдаётся за результат 40 ply.
- Фиолетовый вариант выбирается из полного объективного снимка той же глубины, укладывается в предел потери 0.50 пешки и проходит дополнительное сравнение WDL, когда движок его вернул.
- Установка как PWA и работа офлайн после первой полной загрузки приложения и движка.

Stockfish.js поставляется под GPL-3.0; уведомление и текст лицензии находятся в public/engine.

## Сборочные ограничения

Для iOS IPA и macOS DMG нужны macOS и Xcode; эти сборки не подготовлены. Захват экрана, распознавание позиции и прозрачное внешнее наложение ещё не реализованы. Full Stockfish загружает примерно 95 МБ WASM; первая загрузка движка показывается в интерфейсе, после успешного получения файл кэшируется сервис-воркером для следующих запусков. При ошибке интерфейс сообщает о ней, обходного движка нет.

## iPhone и iPad

**Установка на iPhone/iPad:** откройте [repsachess в Safari](https://repsaaa.github.io/repsachess-tal-style/), нажмите **Поделиться → На экран Домой → Добавить**. Приложение появится на домашнем экране и после первой загрузки сможет работать офлайн; шахматная позиция остаётся на устройстве.

Это веб-приложение PWA, а не файл IPA из App Store. Нативный IPA требует macOS, Xcode и подписи Apple; в доступном Windows-окружении он не собран.

## Windows

Откройте [repsachess в Edge или Chrome](https://repsaaa.github.io/repsachess-tal-style/) и установите веб-приложение через меню браузера. EXE не распространяется: прежний файл вызвал предупреждение Defender, а новая неподписанная сборка всё равно может показывать предупреждение SmartScreen.

GitHub Pages сборка использует npm run build:pages и отдельную базу /repsachess-tal-style/.

## Проверки

~~~powershell
npm test
npm run test:engine
npm run test:web
npm run test:pages
npm run build
~~~
~~~~~

## scripts/browser-e2e.mjs

~~~~~text
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview } from "vite";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const pages = process.argv.includes("--pages");
const basePath = pages ? "/repsachess-tal-style/" : "/";
const port = pages ? 4182 : 4181;
const server = await preview({
  configFile: "vite.config.js",
  base: basePath,
  preview: { host: "127.0.0.1", port, strictPort: true }
});
const address = server.httpServer.address();
const baseUrl = "http://127.0.0.1:" + address.port + basePath;
const executablePath = process.env.REPSACHESS_CHROME || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const browser = await chromium.launch({ headless: true, executablePath });
const screenshotDir = resolve("review", "screenshots");
await mkdir(screenshotDir, { recursive: true });

const initFakeWorker = () => {
  const starts = ["e2e4", "d2d4", "g1f3", "c2c4", "b1c3", "g2g3", "e2e3", "d2d3", "b2b3", "g2g4"];
  const instances = [];
  class FakeWorker {
    constructor(url) {
      this.url = String(url);
      this.onmessage = null;
      this.onerror = null;
      this.fen = "";
      this.go = [];
      this.terminated = false;
      instances.push(this);
      queueMicrotask(() => this.emit("option name Hash type spin default 16 min 1 max 33554432"));
      queueMicrotask(() => this.emit("option name Threads type spin default 1 min 1 max 1024"));
      queueMicrotask(() => this.emit("option name MultiPV type spin default 1 min 1 max 500"));
      queueMicrotask(() => this.emit("option name UCI_ShowWDL type check default false"));
      queueMicrotask(() => this.emit("uciok"));
    }
    emit(data) { this.onmessage?.({ data }); }
    postMessage(message) {
      if (typeof message !== "string") return;
      if (message === "isready") { queueMicrotask(() => this.emit("readyok")); return; }
      if (message.startsWith("position fen ")) { this.fen = message.slice("position fen ".length); return; }
      if (message.startsWith("go depth ")) { this.go.push(message); return; }
      if (message === "stop") { queueMicrotask(() => this.emit("bestmove (none)")); return; }
    }
    terminate() { this.terminated = true; }
    emitSnapshot(depth, count = 10) {
      const worker = this;
      const pvLines = starts.slice(0, count).map((move) => move + " d7d5");
      pvLines.forEach((pv, index) => {
        const score = index === 0 ? 28 : index === 1 ? 25 : 20 - index;
        worker.emit("info depth " + depth + " seldepth " + (depth + 4) + " multipv " + (index + 1) +
          " score cp " + score + " wdl 390 390 220 pv " + pv);
      });
    }
    finish(bestmove = "e2e4") { this.emit("bestmove " + bestmove + " ponder d7d5"); }
  }
  Object.defineProperty(window, "__fakeStockfish", {
    configurable: false,
    value: { Worker: FakeWorker, workers: instances }
  });
  window.Worker = FakeWorker;
};

async function newPage(viewport, { touch = false } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch });
  const page = await context.newPage();
  await page.addInitScript(initFakeWorker);
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.getByText("Идёт поиск", { exact: false }).first().waitFor({ timeout: 10000 });
  await page.waitForFunction(() => window.__fakeStockfish?.workers.some((worker) => worker.go.length), null, { timeout: 10000 });
  return { context, page };
}

async function completeSnapshot(page, depth) {
  await page.evaluate((value) => window.__fakeStockfish.workers.at(-1).emitSnapshot(value, 10), depth);
  await page.waitForFunction((value) => document.querySelector("#analysis-depth")?.textContent.includes("Снимок " + value), depth);
}

try {
  // Verify that all local symbol references render in the actual browser.
  {
    const { context, page } = await newPage({ width: 390, height: 844 });
    await page.waitForFunction(() => document.querySelectorAll(".board-grid > .square .piece-svg use").length === 32);
    const svg = await page.evaluate(async () => {
      const url = document.querySelector(".piece-svg use").getAttribute("href").split("#")[0];
      const response = await fetch(url);
      const xml = new DOMParser().parseFromString(await response.text(), "image/svg+xml");
      const ids = [...xml.querySelectorAll("symbol")].map((item) => item.id);
      const bounds = [...document.querySelectorAll(".piece-svg use")].map((item) => {
        const box = item.getBBox();
        return [box.width, box.height];
      });
      return { status: response.status, ids, bounds };
    });
    assert.equal(svg.status, 200);
    assert.equal(new Set(svg.ids).size, 12, "sprite defines all 12 unique pieces");
    assert.ok(svg.bounds.every(([width, height]) => width > 0 && height > 0), "external SVG <use> paints non-empty geometry");
    const geometry = await page.evaluate(() => {
      const board = document.querySelector(".board-frame").getBoundingClientRect();
      const grid = document.querySelector(".board-grid").getBoundingClientRect();
      return { board: [board.width, board.height], grid: [grid.width, grid.height], document: [document.documentElement.scrollWidth, document.documentElement.scrollHeight] };
    });
    assert.ok(Math.abs(geometry.grid[0] - geometry.grid[1]) <= 1, "mobile board stays square");
    assert.ok(geometry.document[0] <= 390, "mobile has no horizontal overflow");
    await page.screenshot({ path: resolve(screenshotDir, "analysis-mobile-390x844.png"), fullPage: true });

    await completeSnapshot(page, 8);
    const baseline = await page.evaluate(() => ({
      depth: document.querySelector("#analysis-depth").textContent,
      best: document.querySelector("#best-move").textContent,
      score: document.querySelector("#eval-value").textContent,
      bar: document.querySelector(".eval-white-fill").style.height,
      arrows: [...document.querySelectorAll(".move-arrow")].map((line) => [line.getAttribute("class"), line.getAttribute("x1"), line.getAttribute("y1")]),
      candidates: document.querySelector("#candidate-lines").innerText.split("\n").slice(1).join("\n")
    }));
    assert.match(baseline.depth, /Снимок 8\/40/);
    assert.equal(baseline.best, "e4");
    assert.ok(baseline.arrows.some(([name]) => name.includes("arrow-best")));
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitSnapshot(9, 1));
    await page.waitForTimeout(100);
    const afterPartial = await page.evaluate(() => ({
      best: document.querySelector("#best-move").textContent,
      score: document.querySelector("#eval-value").textContent,
      bar: document.querySelector(".eval-white-fill").style.height,
      arrows: [...document.querySelectorAll(".move-arrow")].map((line) => [line.getAttribute("class"), line.getAttribute("x1"), line.getAttribute("y1")]),
      candidates: document.querySelector("#candidate-lines").innerText.split("\n").slice(1).join("\n")
    }));
    assert.deepEqual(afterPartial, { best: baseline.best, score: baseline.score, bar: baseline.bar, arrows: baseline.arrows, candidates: baseline.candidates }, "partial MultiPV keeps the last coherent snapshot");

    const beforeFlip = await page.locator(".move-arrow.arrow-best").first().evaluate((el) => [el.getAttribute("x1"), el.getAttribute("y1"), el.getAttribute("x2"), el.getAttribute("y2")]);
    await page.getByRole("button", { name: "Перевернуть доску" }).click();
    const afterFlip = await page.locator(".move-arrow.arrow-best").first().evaluate((el) => [el.getAttribute("x1"), el.getAttribute("y1"), el.getAttribute("x2"), el.getAttribute("y2")]);
    assert.notDeepEqual(afterFlip, beforeFlip, "flipping maps arrow endpoints to the reversed board");

    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitSnapshot(40, 10));
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).finish("e2e4"));
    await page.getByText(/Анализ завершён · 40\/40/).waitFor();
    assert.match(await page.locator("#analysis-depth").innerText(), /Снимок 40\/40/);
    await page.screenshot({ path: resolve(screenshotDir, "analysis-mobile-390x844-final.png"), fullPage: true });
    await context.close();
  }

  // Mouse interaction and desktop layout, including the independent editor.
  {
    const { context, page } = await newPage({ width: 1365, height: 768 });
    const geometry = await page.evaluate(() => {
      const grid = document.querySelector(".board-grid").getBoundingClientRect();
      return { size: [grid.width, grid.height], viewport: [innerWidth, innerHeight], document: [document.documentElement.scrollWidth, document.documentElement.scrollHeight] };
    });
    assert.ok(Math.abs(geometry.size[0] - geometry.size[1]) <= 1, "desktop board stays square");
    assert.ok(geometry.size[0] <= 600, "desktop board fits within its column");
    await page.screenshot({ path: resolve(screenshotDir, "analysis-desktop-1365x768.png"), fullPage: true });
    await page.getByRole("button", { name: "Создать позицию" }).click();
    await page.getByRole("dialog").waitFor();
    const before = await page.locator(".editor-board").locator(".square").count();
    assert.equal(before, 64);
    await page.screenshot({ path: resolve(screenshotDir, "editor-desktop-1365x768.png"), fullPage: true });
    await page.getByRole("button", { name: "Переместить" }).click();
    await page.locator('.editor-board [data-square="e2"]').click();
    await page.locator('.editor-board [data-square="e4"]').click();
    assert.equal(await page.locator('.editor-board [data-square="e4"] .piece-svg use').count(), 1, "editor supports two-click move");
    await context.close();
  }

  // Manual stop keeps the last full snapshot and marks it partial.
  {
    const { context, page } = await newPage({ width: 1280, height: 800 });
    await completeSnapshot(page, 12);
    await page.getByRole("button", { name: "Остановить анализ" }).click();
    await page.getByRole("button", { name: "Продолжить" }).waitFor();
    assert.match(await page.locator("#analysis-status").innerText(), /Частичный результат/);
    assert.equal(await page.locator("#best-move").innerText(), "e4");
    await context.close();
  }

  // Hide/show restarts the live search but retains the same coherent position snapshot.
  {
    const { context, page } = await newPage({ width: 1280, height: 800 });
    await completeSnapshot(page, 10);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    assert.match(await page.locator(".engine-state-text").innerText(), /Пауза в фоне/);
    assert.equal(await page.locator("#best-move").innerText(), "e4");
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length >= 2);
    assert.equal(await page.locator("#best-move").innerText(), "e4");
    assert.match(await page.locator("#analysis-depth").innerText(), /Снимок 10\/40/);
    await context.close();
  }

  // Touch input exercises the same board path as mouse input.
  {
    const { context, page } = await newPage({ width: 390, height: 844 }, { touch: true });
    await page.locator('.board-grid [data-square="e2"]').tap();
    await page.locator('.board-grid [data-square="e4"]').tap();
    await page.waitForFunction(() => document.querySelector('.board-grid [data-square="e4"] .piece-svg use'));
    await page.screenshot({ path: resolve(screenshotDir, "analysis-mobile-touch-390x844.png"), fullPage: true });
    await context.close();
  }

  // Responsive smoke across the small-phone, tablet, laptop and large-monitor sizes.
  for (const viewport of [
    { width: 320, height: 700 }, { width: 360, height: 800 },
    { width: 430, height: 932 }, { width: 768, height: 1024 },
    { width: 844, height: 390 }, { width: 1920, height: 1080 }
  ]) {
    const { context, page } = await newPage(viewport);
    const dimensions = await page.evaluate(() => {
      const board = document.querySelector(".board-grid").getBoundingClientRect();
      return { board: [board.width, board.height], scrollWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth };
    });
    assert.ok(Math.abs(dimensions.board[0] - dimensions.board[1]) <= 1,
      "square board at " + viewport.width + "x" + viewport.height);
    assert.ok(dimensions.scrollWidth <= dimensions.viewportWidth,
      "no horizontal overflow at " + viewport.width + "x" + viewport.height);
    if (viewport.width === 844) {
      const controls = await page.locator(".board-controls").evaluate((el) => el.getBoundingClientRect().bottom);
      assert.ok(controls <= viewport.height, "landscape navigation bottom " + controls.toFixed(1) + "px fits 844x390 viewport");
      await page.screenshot({ path: resolve(screenshotDir, "analysis-mobile-landscape-844x390.png"), fullPage: true });
    }
    if (viewport.width === 1920) await page.screenshot({ path: resolve(screenshotDir, "analysis-desktop-1920x1080.png"), fullPage: true });
    await context.close();
  }

  console.log("Browser E2E passed in " + (pages ? "GitHub Pages base-path" : "root") + " mode: SVG geometry, snapshot stability, final depth, manual stop, visibility resume, flip, editor, mouse/touch and 8 responsive viewports.");
} finally {
  await browser.close();
  await server.close();
}
~~~~~

## scripts/build-review-bundle.cjs

~~~~~text
const { execFileSync } = require("node:child_process");
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const output = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(root, "review", "repsachess-code-review.md");
const includedExtensions = new Set([
  ".js", ".cjs", ".mjs", ".css", ".html", ".json", ".webmanifest",
  ".yml", ".yaml", ".gradle", ".java", ".xml", ".properties",
  ".ps1", ".bat", ".sh", ".cmd", ".md", ".txt", ".svg", ".config"
]);
const excludedFiles = new Set();

const paths = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], {
  cwd: root,
  encoding: "utf8"
}).split(/\r?\n/).filter(Boolean).map((file) => file.replace(/\\/g, "/"));
const fullStockfishWorker = "public/engine/full/stockfish-19-single.js";
if (existsSync(path.join(root, fullStockfishWorker))) paths.push(fullStockfishWorker);
const uniquePaths = [...new Set(paths)];

const files = uniquePaths.filter((file) => {
  if (!existsSync(path.join(root, file))) return false;
  if (file.startsWith("node_modules/") || file.startsWith("dist/") ||
      file.startsWith("release/") || file.startsWith("review/") ||
      file.startsWith(".git/")) return false;
  if (excludedFiles.has(path.posix.basename(file))) return false;
  return includedExtensions.has(path.posix.extname(file).toLowerCase()) ||
    ["LICENSE", ".gitignore", ".gitattributes", "gradlew"].includes(path.posix.basename(file));
}).sort((a, b) => a.localeCompare(b));

const sections = [
  "# repsachess — исходники для проверки",
  "",
  "Файлов: " + files.length + ". Снимок создан из текущего Git checkout.",
  "Все бинарные файлы исключены, включая PNG-иконки и WASM-бинарники; node_modules также исключён. Full Stockfish worker JavaScript включён. Для полного комплекта используйте исходный репозиторий.",
  ""
];

for (const file of files) {
  const content = readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
  sections.push("## " + file, "", "~~~~~text", content.replace(/\s+$/, ""), "~~~~~", "");
}

mkdirSync(path.dirname(output), { recursive: true });
writeFileSync(output, sections.join("\n"), "utf8");
console.log("Created " + path.relative(root, output) + " (" + files.length + " files).");
~~~~~

## scripts/copy-android-apk.cjs

~~~~~text
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");
if (process.argv[2] !== "release") throw new Error("Only signed release APKs may be copied into dist.");
const sdkRoot = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(root, "tools", "android-sdk");
const buildToolsRoot = path.join(sdkRoot, "build-tools");
const aaptName = process.platform === "win32" ? "aapt.exe" : "aapt";
const versions = fs.existsSync(buildToolsRoot) ? fs.readdirSync(buildToolsRoot).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })) : [];
const buildTools = versions.map((version) => path.join(buildToolsRoot, version)).find((folder) =>
  fs.existsSync(path.join(folder, "lib", "apksigner.jar")) && fs.existsSync(path.join(folder, aaptName)));
if (!buildTools) throw new Error("Android apksigner.jar and aapt are required to verify the APK.");

const source = path.join(root, "android", "app", "build", "outputs", "apk", "release", "app-release.apk");
if (!fs.existsSync(source)) throw new Error("Signed release APK was not produced.");
const run = (exe, args) => {
  const result = spawnSync(exe, args, {
    cwd: root,
    encoding: "utf8",
    windowsHide: true
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || "APK verification command failed.").trim());
  return result.stdout || "";
};

const java = process.env.JAVA_HOME
  ? path.join(process.env.JAVA_HOME, "bin", process.platform === "win32" ? "java.exe" : "java")
  : "java";
const apksignerJar = path.join(buildTools, "lib", "apksigner.jar");
const signerInfo = run(java, ["-jar", apksignerJar, "verify", "--verbose", "--print-certs", source]);
if (!/Verified using v2 scheme \(APK Signature Scheme v2\): true/i.test(signerInfo)) {
  throw new Error("APK signature verification did not confirm APK Signature Scheme v2.");
}
const certificate = signerInfo.match(/Signer #1 certificate SHA-256 digest: ([0-9a-f]+)/i)?.[1]?.toLowerCase();
if (!certificate) throw new Error("Could not read the release signer certificate fingerprint.");

const badging = run(path.join(buildTools, aaptName), ["dump", "badging", source]);
if (!/^package: name='com\.repsachess\.app' versionCode='12' versionName='0\.2\.5'/m.test(badging)) {
  throw new Error("APK package identity or version does not match the v0.2.5 release.");
}
if (!/^application: label='repsachess' icon='res\//m.test(badging)) {
  throw new Error("APK does not contain the repsachess launcher icon.");
}
if (!/targetSdkVersion:'36'/i.test(badging)) throw new Error("APK does not target Android API 36.");
if (/application-debuggable/i.test(badging)) throw new Error("Refusing to distribute a debuggable APK.");
const manifest = run(path.join(buildTools, aaptName), ["dump", "xmltree", source, "AndroidManifest.xml"]);
if (/android:debuggable\(0x[0-9a-f]+\)=true/i.test(manifest)) throw new Error("APK manifest sets android:debuggable=true.");
const permissions = run(path.join(buildTools, aaptName), ["dump", "permissions", source]);
if (/uses-permission/i.test(permissions)) throw new Error("APK unexpectedly requests permissions; review the manifest before distribution.");

const previous = path.join(root, "dist", "repsachess-android-v0.1.5.apk");
if (fs.existsSync(previous)) {
  const previousInfo = run(java, ["-jar", apksignerJar, "verify", "--print-certs", previous]);
  const previousCertificate = previousInfo.match(/Signer #1 certificate SHA-256 digest: ([0-9a-f]+)/i)?.[1]?.toLowerCase();
  if (!previousCertificate || previousCertificate !== certificate) {
    throw new Error("Release signer differs from v0.1.5; Android updates would not install over the existing app.");
  }
}

const dist = path.join(root, "dist");
fs.mkdirSync(dist, { recursive: true });
const outputs = [
  path.join(dist, "repsachess-android.apk"),
  path.join(dist, "repsachess-android-v0.2.5.apk")
];
for (const destination of outputs) fs.copyFileSync(source, destination);
console.log("Verified signed, non-debuggable Android release:");
console.log("  package: com.repsachess.app v0.2.5 (versionCode 12)");
console.log("  signer SHA-256: " + certificate);
for (const destination of outputs) console.log("  " + destination);
~~~~~

## scripts/copy-engine.cjs

~~~~~text
const fs = require("node:fs");
const path = require("node:path");

const source = path.join(__dirname, "..", "node_modules", "stockfish", "bin");
const destination = path.join(__dirname, "..", "public", "engine");
const fullDestination = path.join(destination, "full");
const fullFiles = [["stockfish-19-single.js", "stockfish-19-single.js"], ["stockfish-19-single.wasm", "stockfish-19-single.wasm"]];

fs.mkdirSync(destination, { recursive: true });
fs.mkdirSync(fullDestination, { recursive: true });
for (const obsolete of ["stockfish-19-lite-single.js", "stockfish-19-lite-single.wasm"])
  fs.rmSync(path.join(destination, obsolete), { force: true });
fs.rmSync(path.join(fullDestination, "stockfish.wasm"), { force: true });

for (const [sourceName, destinationName] of fullFiles) {
  const from = path.join(source, sourceName);
  const to = path.join(fullDestination, destinationName);
  if (!fs.existsSync(from)) throw new Error("Missing full Stockfish engine asset: " + from);
  fs.copyFileSync(from, to);
}

const license = path.join(__dirname, "..", "node_modules", "stockfish", "Copying.txt");
if (fs.existsSync(license)) fs.copyFileSync(license, path.join(destination, "Copying.txt"));

fs.writeFileSync(
  path.join(destination, "NOTICE.txt"),
  "Stockfish.js 19 full single-threaded WebAssembly engine. GPL-3.0. " +
    "Source: https://github.com/nmrugg/stockfish.js\n"
);
~~~~~

## scripts/copy-linux-artifact.cjs

~~~~~text
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const source = path.join(root, "release", "repsachess-linux.AppImage");
const destination = path.join(root, "dist", "repsachess-linux.AppImage");

if (!fs.existsSync(source)) throw new Error("Linux AppImage was not produced at " + source);
fs.mkdirSync(path.dirname(destination), { recursive: true });
fs.copyFileSync(source, destination);
console.log("Created " + destination);
~~~~~

## scripts/desktop-dev.cjs

~~~~~text
const { spawn } = require("node:child_process");
const path = require("node:path");
let electronPath;
try {
  electronPath = require("electron");
} catch {
  console.error("Electron runtime is missing. Run npm install with network access before desktop:dev.");
  process.exit(1);
}

const root = path.join(__dirname, "..");
const vite = spawn(process.execPath, [path.join(root, "node_modules", "vite", "bin", "vite.js"), "--host", "127.0.0.1"], {
  cwd: root,
  stdio: "inherit"
});

const electron = spawn(electronPath, [path.join(root, "electron", "main.cjs")], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, VITE_DEV_SERVER_URL: "http://127.0.0.1:5173" }
});

function stop() {
  if (!vite.killed) vite.kill();
  if (!electron.killed) electron.kill();
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
electron.on("exit", (code) => {
  if (!vite.killed) vite.kill();
  process.exit(code || 0);
});
~~~~~

## scripts/install-electron.cjs

~~~~~text
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const electronPackage = path.join(__dirname, "..", "node_modules", "electron");
const binary = path.join(electronPackage, "dist", "electron.exe");
if (fs.existsSync(binary)) process.exit(0);

const installScript = path.join(electronPackage, "install.js");
const result = spawnSync(process.execPath, [installScript], {
  cwd: path.join(__dirname, ".."),
  stdio: "ignore"
});

if (result.error || result.status !== 0) {
  console.warn("Electron desktop runtime download was skipped. Windows packaging can still fetch it through electron-builder.");
}
~~~~~

## scripts/package-android.cjs

~~~~~text
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");
if (process.argv[2] !== "--release") {
  throw new Error("This command only creates a signed release APK. Use Gradle assembleDebug directly for development builds.");
}

const localConfigPath = path.join(root, "tools", "signing", "release-signing.local.json");
let localConfig = {};
if (fs.existsSync(localConfigPath)) {
  localConfig = JSON.parse(fs.readFileSync(localConfigPath, "utf8"));
}
const signing = {
  REPSACHESS_KEYSTORE_FILE: process.env.REPSACHESS_KEYSTORE_FILE || localConfig.storeFile,
  REPSACHESS_KEYSTORE_PASSWORD: process.env.REPSACHESS_KEYSTORE_PASSWORD || localConfig.storePassword,
  REPSACHESS_KEY_ALIAS: process.env.REPSACHESS_KEY_ALIAS || localConfig.keyAlias,
  REPSACHESS_KEY_PASSWORD: process.env.REPSACHESS_KEY_PASSWORD || localConfig.keyPassword
};
const missing = Object.entries(signing).filter(([, value]) => !value).map(([name]) => name);
if (missing.length) {
  throw new Error("Refusing to build an unsigned or debug release APK. Missing signing settings: " + missing.join(", "));
}

const keystore = path.resolve(root, signing.REPSACHESS_KEYSTORE_FILE);
if (!fs.existsSync(keystore)) throw new Error("Configured release keystore does not exist.");
for (const name of Object.keys(signing)) process.env[name] = name === "REPSACHESS_KEYSTORE_FILE" ? keystore : signing[name];

const sdkRoot = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(root, "tools", "android-sdk");
const jdkRoot = path.join(root, "tools", "jdk17");
const javaMajor = (folder) => {
  if (!folder) return 0;
  const executable = path.join(folder, "bin", process.platform === "win32" ? "java.exe" : "java");
  if (!fs.existsSync(executable)) return 0;
  const result = spawnSync(executable, ["-version"], { encoding: "utf8", windowsHide: true });
  return Number((result.stderr + result.stdout).match(/version "(\d+)/)?.[1] || 0);
};
const localJdks = fs.existsSync(jdkRoot)
  ? fs.readdirSync(jdkRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => path.join(jdkRoot, entry.name))
  : [];
const jdkFolder = [process.env.JAVA_HOME, ...localJdks].find((folder) => javaMajor(folder) === 17);
if (!jdkFolder) throw new Error("JDK 17 is required for a release build; no Java 11 or other version will be used.");

const environment = {
  ...process.env,
  ANDROID_HOME: sdkRoot,
  ANDROID_SDK_ROOT: sdkRoot,
  GRADLE_USER_HOME: path.join(root, ".gradle-local"),
  JAVA_HOME: jdkFolder
};
const gradleWrapperJar = path.join(root, "android", "gradle", "wrapper", "gradle-wrapper.jar");
if (!fs.existsSync(gradleWrapperJar)) throw new Error("Android Gradle wrapper JAR is missing.");

const javaExecutable = path.join(jdkFolder, "bin", process.platform === "win32" ? "java.exe" : "java");
const build = spawnSync(javaExecutable, [
  "-Xmx1536m", "-Xms256m", "-classpath", gradleWrapperJar,
  "org.gradle.wrapper.GradleWrapperMain", "--no-daemon", "assembleRelease"
], { cwd: path.join(root, "android"), env: environment, stdio: "inherit" });
if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status || 1);

const copy = spawnSync(process.execPath, [path.join(__dirname, "copy-android-apk.cjs"), "release"], {
  cwd: root,
  env: environment,
  stdio: "inherit"
});
if (copy.error) throw copy.error;
if (copy.status !== 0) process.exit(copy.status || 1);
~~~~~

## scripts/package-windows.cjs

~~~~~text
console.error("Windows EXE packaging is paused: Microsoft Defender detected Trojan:Win32/Wacatac.B!ml in the v0.1.1 launcher. Use the repsachess web app until a replacement is independently checked.");
process.exitCode = 1;
~~~~~

## scripts/smoke-engine.cjs

~~~~~text
const { spawn } = require("node:child_process");
const path = require("node:path");
const stockfishFactory = require("stockfish");

const enginePath = stockfishFactory.findEngine("single");
if (!enginePath) throw new Error("Stockfish 19 Full single-threaded engine was not found.");

const child = spawn(process.execPath, [enginePath], {
  cwd: path.dirname(enginePath),
  stdio: ["pipe", "pipe", "pipe"]
});

let buffer = "";
let stage = "uci";
let multipvCount = 0;
let sawWdl = false;
let sawRestrictedPv = false;
let timer;
let stderr = "";
let done = false;

function send(...commands) {
  for (const command of commands) child.stdin.write(command + "\n");
}

function finish(error) {
  if (done) return;
  done = true;
  clearTimeout(timer);
  if (error) {
    child.kill();
    console.error(error.message || error);
    if (stderr.trim()) console.error(stderr.trim());
    process.exitCode = 1;
  }
}

timer = setTimeout(() => finish(new Error("Stockfish 19 Full process smoke test timed out.")), 120000);

child.stdout.setEncoding("utf8");
child.stdout.on("data", (chunk) => {
  buffer += chunk;
  const lines = buffer.split(/\r?\n/);
  buffer = lines.pop() || "";
  for (const line of lines) processLine(line.trim());
});
child.stderr.setEncoding("utf8");
child.stderr.on("data", (chunk) => { stderr += chunk; });
child.on("error", (error) => finish(error));
child.on("exit", (code, signal) => {
  if (!done && code !== 0) finish(new Error("Stockfish Full exited with code " + code + " signal " + signal + "."));
});

function processLine(line) {
  if (!line) return;
  if (line === "uciok" && stage === "uci") {
    stage = "ready-multipv";
    send("setoption name Threads value 1", "setoption name Hash value 64", "setoption name UCI_ShowWDL value true", "setoption name MultiPV value 3", "isready");
    return;
  }
  if (line === "readyok" && stage === "ready-multipv") {
    stage = "multipv";
    send("position startpos", "go depth 8");
    return;
  }
  if (line === "readyok" && stage === "ready-restricted") {
    stage = "restricted";
    send("position startpos", "go depth 8 searchmoves d2d4");
    return;
  }
  if (line === "readyok" && stage === "ready-root") {
    stage = "root";
    send("position fen r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7", "go depth 8 searchmoves a1b1");
    return;
  }
  if (line.startsWith("info depth") && stage === "multipv") {
    const multipv = Number(line.match(/\bmultipv\s+(\d+)/)?.[1] || 1);
    multipvCount = Math.max(multipvCount, multipv);
    if (/\bwdl\s+\d+\s+\d+\s+\d+/.test(line)) sawWdl = true;
    return;
  }
  if (line.startsWith("info depth") && stage === "root" && /\bpv\s+a1b1(?:\s|$)/.test(line)) {
    sawRestrictedPv = true;
    return;
  }
  if (!line.startsWith("bestmove ")) return;
  const bestmove = line.match(/^bestmove\s+(\S+)/)?.[1] || "";
  if (stage === "multipv") {
    if (multipvCount < 3 || !sawWdl) return finish(new Error("Full engine did not provide MultiPV 3 with WDL."));
    stage = "ready-restricted";
    send("setoption name MultiPV value 1", "isready");
  } else if (stage === "restricted") {
    if (bestmove !== "d2d4") return finish(new Error("Full engine ignored searchmoves d2d4."));
    stage = "ready-root";
    send("isready");
  } else if (stage === "root") {
    if (bestmove !== "a1b1" || !sawRestrictedPv) return finish(new Error("Full engine failed legal root-move verification for a1b1."));
    console.log("Stockfish 19 Full process smoke passed (MultiPV 3, WDL, restricted root moves). ");
    finish();
    child.stdin.end("quit\n");
  }
}

send("uci");
~~~~~

## scripts/smoke-pages.mjs

~~~~~text
import assert from "node:assert/strict";
import { preview } from "vite";

const basePath = "/repsachess-tal-style/";
const server = await preview({
  configFile: "vite.config.js",
  base: basePath,
  preview: {
    host: "127.0.0.1",
    port: 4180,
    strictPort: true
  }
});

const address = server.httpServer.address();
const baseUrl = "http://127.0.0.1:" + address.port + basePath;
const get = (path, init) => fetch(baseUrl + path, init);

try {
  const indexResponse = await get("");
  assert.equal(indexResponse.status, 200);
  const index = await indexResponse.text();
  const scriptPath = index.match(/src="([^"]+\.js)"/)?.[1];
  const stylesheetPath = index.match(/href="([^"]+\.css)"/)?.[1];
  assert.ok(scriptPath?.startsWith(basePath), "JavaScript URL carries the repository base path");
  assert.ok(stylesheetPath?.startsWith(basePath), "CSS URL carries the repository base path");

  const [script, stylesheet, manifest, serviceWorker, fullWorker, wasm, icon, svgIcon] = await Promise.all([
    fetch("http://127.0.0.1:" + address.port + scriptPath),
    fetch("http://127.0.0.1:" + address.port + stylesheetPath),
    get("manifest.webmanifest"),
    get("sw.js"),
    get("engine/full/stockfish-19-single.js"),
    get("engine/full/stockfish-19-single.wasm"),
    get("icons/repsachess.png"),
    get("icons/repsachess.svg")
  ]);
  for (const response of [script, stylesheet, manifest, serviceWorker, fullWorker, wasm, icon, svgIcon]) {
    assert.equal(response.status, 200, "Pages asset is served: " + response.url);
  }

  const manifestData = await manifest.json();
  assert.equal(manifestData.start_url, "./");
  assert.equal(manifestData.scope, "./");
  assert.match(script.headers.get("content-type") || "", /javascript/i);
  assert.match(stylesheet.headers.get("content-type") || "", /text\/css/i);
  assert.match(manifest.headers.get("content-type") || "", /json/i);
  assert.match(serviceWorker.headers.get("content-type") || "", /javascript/i);
  assert.match(fullWorker.headers.get("content-type") || "", /javascript/i);
  assert.match(icon.headers.get("content-type") || "", /image\/png/i);
  const pngBytes = new Uint8Array(await icon.arrayBuffer());
  assert.deepEqual(Array.from(pngBytes.slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10], "iPhone icon has PNG signature");
  const pngView = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  assert.equal(pngView.getUint32(16), 180, "Apple touch icon is 180 px wide");
  assert.equal(pngView.getUint32(20), 180, "Apple touch icon is 180 px high");
  assert.match(svgIcon.headers.get("content-type") || "", /image\/svg\+xml/i);
  assert.match(await svgIcon.text(), /<svg[\s>]/i, "SVG icon is XML, not SPA HTML fallback");
  const scriptSource = await script.text();
  assert.ok(scriptSource.includes("repsachess-tal-style/"), "Stockfish worker uses the project base path");
  assert.ok(scriptSource.includes("engine/full/stockfish-19-single.js"), "Full Stockfish worker script is referenced");
  const workerSource = await serviceWorker.text();
  assert.match(workerSource, /new URL\(path, self\.registration\.scope\)/);
  assert.match(workerSource, /assets\/index-[^"]+\.js/);
  assert.doesNotMatch(workerSource, /"engine\/full\/stockfish-19-single\.wasm"/, "large Full WASM is not part of install precache");
  assert.match(workerSource, /cache\.put\(request, clone\)/, "Full WASM can be cached on first successful runtime fetch");
  assert.match(wasm.headers.get("content-type") || "", /application\/wasm/i);
  const wasmBytes = new Uint8Array(await wasm.arrayBuffer());
  assert.equal(wasmBytes.length, 99169054, "Full WASM body is not an HTML fallback");
  assert.deepEqual(Array.from(wasmBytes.slice(0, 4)), [0, 97, 115, 109], "Full resource has WebAssembly magic bytes");
  assert.ok((await fullWorker.text()).includes("location.pathname.replace"), "Full worker resolves WASM beside its script");
  console.log("GitHub Pages path smoke passed (PWA, typed icons/assets, valid runtime-cached Stockfish WASM).");
} finally {
  await server.close();
}
~~~~~

## scripts/smoke-web.mjs

~~~~~text
import assert from "node:assert/strict";
import { preview } from "vite";

const server = await preview({
  configFile: "vite.config.js",
  preview: {
    host: "127.0.0.1",
    port: 4179,
    strictPort: true
  }
});

const address = server.httpServer.address();
const baseUrl = "http://127.0.0.1:" + address.port;

try {
  const indexResponse = await fetch(baseUrl + "/");
  assert.equal(indexResponse.status, 200);
  const index = await indexResponse.text();
  const scriptPath = index.match(/src="([^"]+\.js)"/)?.[1];
  const stylesheetPath = index.match(/href="([^"]+\.css)"/)?.[1];
  assert.ok(scriptPath, "built JavaScript entry is linked");
  assert.ok(stylesheetPath, "built stylesheet is linked");

  const [script, stylesheet, manifest, serviceWorker, wasm, fullWorker, icon, svgIcon] = await Promise.all([
    fetch(baseUrl + scriptPath),
    fetch(baseUrl + stylesheetPath),
    fetch(baseUrl + "/manifest.webmanifest"),
    fetch(baseUrl + "/sw.js"),
    fetch(baseUrl + "/engine/full/stockfish-19-single.wasm"),
    fetch(baseUrl + "/engine/full/stockfish-19-single.js"),
    fetch(baseUrl + "/icons/repsachess.png"),
    fetch(baseUrl + "/icons/repsachess.svg")
  ]);
  for (const response of [script, stylesheet, manifest, serviceWorker, wasm, fullWorker, icon, svgIcon]) {
    assert.equal(response.status, 200, "production asset is served: " + response.url);
  }

  assert.match(wasm.headers.get("content-type") || "", /application\/wasm/i);
  assert.match(script.headers.get("content-type") || "", /javascript/i);
  assert.match(stylesheet.headers.get("content-type") || "", /text\/css/i);
  assert.match(manifest.headers.get("content-type") || "", /json/i);
  assert.match(serviceWorker.headers.get("content-type") || "", /javascript/i);
  assert.match(fullWorker.headers.get("content-type") || "", /javascript/i);
  const wasmBytes = new Uint8Array(await wasm.arrayBuffer());
  assert.equal(wasmBytes.length, 99169054, "production Full WASM body is not an HTML fallback");
  assert.deepEqual(Array.from(wasmBytes.slice(0, 4)), [0, 97, 115, 109], "production Full WASM has valid magic bytes");
  assert.match(icon.headers.get("content-type") || "", /image\/png/i);
  const pngBytes = new Uint8Array(await icon.arrayBuffer());
  assert.deepEqual(Array.from(pngBytes.slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10], "Apple touch icon has PNG signature");
  const pngView = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  assert.equal(pngView.getUint32(16), 180);
  assert.equal(pngView.getUint32(20), 180);
  assert.match(svgIcon.headers.get("content-type") || "", /image\/svg\+xml/i);
  assert.match(await svgIcon.text(), /<svg[\s>]/i);
  const workerSource = await serviceWorker.text();
  assert.match(workerSource, /assets\/index-[^"]+\.js/);
  assert.doesNotMatch(workerSource, /"engine\/full\/stockfish-19-single\.wasm"/);
  assert.match(workerSource, /engine\/full\/stockfish-19-single\.js/);
  assert.match(workerSource, /waitUntil\(responsePromise/);
  assert.match(workerSource, /cache\.put\(request, clone\)/);
  const precachedBuildAssets = workerSource.match(/const BUILD_ASSETS = (\[[^;]+\]);/)?.[1];
  assert.ok(precachedBuildAssets, "hashed production bundles are precached");
  assert.match(precachedBuildAssets, /index-[^" ]+\.js/);
  assert.match(precachedBuildAssets, /index-[^" ]+\.css/);
  assert.match(workerSource, /new URL\(path, self\.registration\.scope\)/);
  assert.match(index, /apple-touch-icon/);
  assert.match(index, /frame-src 'none'/);
  assert.doesNotMatch(index, /frame-ancestors/);
  assert.match(await script.text(), /window\.top!==window\.self/);
  assert.ok((await fullWorker.text()).includes("location.pathname.replace"), "Full worker resolves its neighboring WASM");
  assert.doesNotMatch(await stylesheet.text(), /fonts\.googleapis\.com/);
  console.log("Web smoke test passed (PWA shell, hashed assets, valid Stockfish WASM, runtime caching).");
} finally {
  await server.close();
}
~~~~~

## scripts/write-release-metadata.cjs

~~~~~text
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const root = path.join(__dirname, "..");
const dist = path.join(root, "dist");
const version = require(path.join(root, "package.json")).version;
const lockBytes = fs.readFileSync(path.join(root, "package-lock.json"));
const lock = JSON.parse(lockBytes.toString("utf8"));
if (lock.version !== version) throw new Error("package.json and package-lock.json versions do not match.");
const created = new Date().toISOString();
const escapedVersion = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const lockPackages = lock.packages || {};
const packageId = (name, versionValue, location) => "SPDXRef-" + crypto
  .createHash("sha256").update(name + "\0" + versionValue + "\0" + location).digest("hex").slice(0, 20);
const rootId = packageId("repsachess", version, "workspace-root");
const packages = [];
const packageRefs = [];
const npmPurl = (name, pkgVersion) => "pkg:npm/" + name.split("/")
  .map((part) => encodeURIComponent(part).replace("%40", "@"))
  .join("/") + "@" + encodeURIComponent(pkgVersion);

for (const [location, entry] of Object.entries(lockPackages)) {
  if (!location || !entry.version) continue;
  const name = entry.name || location.split("node_modules/").at(-1);
  if (!name) continue;
  const id = packageId(name, entry.version, location);
  const license = typeof entry.license === "string" ? entry.license :
    entry.license?.type || "NOASSERTION";
  const pkg = {
    name,
    SPDXID: id,
    versionInfo: entry.version,
    downloadLocation: entry.resolved || "NOASSERTION",
    filesAnalyzed: false,
    licenseConcluded: "NOASSERTION",
    licenseDeclared: license,
    copyrightText: "NOASSERTION",
    externalRefs: [{ referenceCategory: "PACKAGE-MANAGER", referenceType: "purl", referenceLocator: npmPurl(name, entry.version) }],
    comment: "npm lockfile entry: " + location + (entry.dev ? " (development dependency)" : "")
  };
  if (entry.integrity) pkg.sourceInfo = "integrity=" + entry.integrity;
  packages.push(pkg);
  packageRefs.push({
    id,
    name,
    version: entry.version,
    location,
    dependencies: {
      ...(entry.dependencies || {}),
      ...(entry.optionalDependencies || {}),
      ...(entry.peerDependencies || {})
    }
  });
}

const relationships = [{ spdxElementId: "SPDXRef-DOCUMENT", relationshipType: "DESCRIBES", relatedSpdxElement: rootId }];
const idByLocation = new Map(packageRefs.map((item) => [item.location, item.id]));
const rootPackage = lockPackages[""] || {};
const rootDependencies = {
  ...(rootPackage.dependencies || {}),
  ...(rootPackage.devDependencies || {}),
  ...(rootPackage.optionalDependencies || {}),
  ...(rootPackage.peerDependencies || {})
};
const resolveDependency = (fromLocation, dependencyName) => {
  let current = fromLocation;
  while (true) {
    const candidate = current ? current + "/node_modules/" + dependencyName : "node_modules/" + dependencyName;
    if (idByLocation.has(candidate)) return candidate;
    const marker = current.lastIndexOf("/node_modules/");
    if (marker >= 0) {
      current = current.slice(0, marker);
    } else if (current.startsWith("node_modules/")) {
      current = "";
    } else {
      return null;
    }
  }
};
for (const dependencyName of Object.keys(rootDependencies)) {
  const location = resolveDependency("", dependencyName);
  if (location) relationships.push({ spdxElementId: rootId, relationshipType: "DEPENDS_ON", relatedSpdxElement: idByLocation.get(location) });
}
for (const item of packageRefs) {
  for (const dependencyName of Object.keys(item.dependencies)) {
    const location = resolveDependency(item.location, dependencyName);
    if (location) relationships.push({ spdxElementId: item.id, relationshipType: "DEPENDS_ON", relatedSpdxElement: idByLocation.get(location) });
  }
}
const bom = {
  spdxVersion: "SPDX-2.3",
  dataLicense: "CC0-1.0",
  SPDXID: "SPDXRef-DOCUMENT",
  name: "repsachess npm dependency lockfile v" + version,
  documentNamespace: "https://repsachess.invalid/spdx/" + crypto.createHash("sha256").update(lockBytes).digest("hex"),
  creationInfo: { created, creators: ["Tool: repsachess-write-release-metadata"] },
  packages: [{ name: "repsachess", SPDXID: rootId, versionInfo: version, downloadLocation: "NOASSERTION", filesAnalyzed: false, licenseConcluded: "NOASSERTION", licenseDeclared: "GPL-3.0-only", copyrightText: "NOASSERTION" }, ...packages],
  relationships,
  annotations: [{ annotationDate: created, annotationType: "OTHER", annotator: "Tool: repsachess-write-release-metadata", comment: "Generated from package-lock.json with direct npm dependency relationships. Android Gradle and operating-system-provided dependencies are not described by this npm-only SBOM." }]
};
fs.mkdirSync(dist, { recursive: true });
fs.writeFileSync(path.join(dist, "repsachess-npm-sbom.spdx.json"), JSON.stringify(bom, null, 2) + "\n");

const requestedFiles = process.argv.slice(2);
const files = requestedFiles.length ? requestedFiles : fs.readdirSync(dist, { withFileTypes: true })
  .filter((entry) => entry.isFile() && new RegExp("^repsachess-(?:android|windows|linux|macos|ios)(?:-v" + escapedVersion + ")?(?:-[a-z0-9-]+)?\\.(?:apk|exe|msix|appimage|dmg|ipa)$", "i").test(entry.name))
  .map((entry) => path.join("dist", entry.name))
  .sort();
const entries = [];
for (const file of files) {
  const absolute = path.resolve(root, file);
  if (!absolute.startsWith(dist + path.sep) || !fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) {
    throw new Error("Checksum input must be an existing file inside dist: " + file);
  }
  const digest = crypto.createHash("sha256").update(fs.readFileSync(absolute)).digest("hex");
  entries.push(digest + "  " + path.relative(dist, absolute).replaceAll("\\", "/"));
}
if (entries.length) fs.writeFileSync(path.join(dist, "SHA256SUMS.txt"), entries.join("\n") + "\n");
else fs.rmSync(path.join(dist, "SHA256SUMS.txt"), { force: true });
console.log("Created dist/repsachess-npm-sbom.spdx.json" + (entries.length ? " and SHA256SUMS.txt" : "."));
~~~~~

## src/analysisController.js

~~~~~text
import { canonicalPositionId, isCompleteMultiPvSnapshot, selectStockfishAlternative } from "./core.js";

const COMPLETE_STATES = new Set(["completed", "manual-stop", "error"]);
let nextAnalysisId = 0;

function normalizedConfigKey(config) {
  return JSON.stringify(config || {});
}

/** Owns one position's objective Stockfish search and publication boundary. */
export class AnalysisController {
  constructor({ fen, config = {}, targetDepth = 0, analysisId } = {}) {
    if (!fen) throw new TypeError("AnalysisController requires a FEN position.");
    this.analysisId = analysisId ?? ++nextAnalysisId;
    this.positionId = canonicalPositionId(fen);
    this.fen = fen;
    this.config = Object.freeze({ ...config });
    this.configKey = normalizedConfigKey(this.config);
    this.targetDepth = Math.max(0, Math.floor(Number(targetDepth) || 0));
    this.status = "waiting";
    this.objectiveCurrentDepth = 0;
    this.objectiveDepth = 0;
    this.objectiveSnapshot = null;
    this.objectiveExpectedPvs = 0;
    this.finalResult = null;
    this.error = null;
    this.manuallyStopped = false;
  }

  matches({ analysisId = this.analysisId, fen = this.fen, config = this.config } = {}) {
    try {
      return this.analysisId === analysisId && this.positionId === canonicalPositionId(fen) &&
        this.configKey === normalizedConfigKey(config);
    } catch {
      return false;
    }
  }

  setStatus(status) {
    if (COMPLETE_STATES.has(this.status)) return false;
    this.status = status;
    return true;
  }

  reportObjectiveProgress(depth) {
    if (COMPLETE_STATES.has(this.status) || this.finalResult) return false;
    const value = Number(depth);
    if (!Number.isFinite(value) || value < this.objectiveCurrentDepth) return false;
    this.objectiveCurrentDepth = Math.floor(value);
    if (this.status === "waiting" || this.status === "loading") this.status = "objective-analysis";
    return true;
  }

  acceptObjectiveSnapshot(lines, expectedPvs) {
    if (COMPLETE_STATES.has(this.status) || this.finalResult ||
        !isCompleteMultiPvSnapshot(lines, expectedPvs, this.positionId, this.fen)) return false;
    const depth = lines[0].depth;
    if (depth < this.objectiveDepth) return false;
    if (depth === this.objectiveDepth && expectedPvs < this.objectiveExpectedPvs) return false;
    this.objectiveSnapshot = Object.freeze(lines.map((line) => Object.freeze({
      ...line,
      fen: this.fen,
      positionId: this.positionId
    })));
    this.objectiveDepth = depth;
    this.objectiveExpectedPvs = expectedPvs;
    this.objectiveCurrentDepth = Math.max(this.objectiveCurrentDepth, depth);
    this.status = "objective-analysis";
    return true;
  }

  publishFinal({ reason = "target-reached" } = {}) {
    if (this.finalResult || !this.objectiveSnapshot?.length || this.status === "completed" || this.status === "error") return false;
    const partial = reason === "manual-stop" && this.manuallyStopped && this.objectiveDepth < this.targetDepth;
    if (this.objectiveDepth < this.targetDepth && !partial) return false;
    if (!isCompleteMultiPvSnapshot(this.objectiveSnapshot, this.objectiveExpectedPvs, this.positionId, this.fen)) return false;
    const best = this.objectiveSnapshot[0];
    const second = this.objectiveSnapshot[1] || null;
    const creative = selectStockfishAlternative(this.objectiveSnapshot, {
      expectedPvs: this.objectiveExpectedPvs,
      positionId: this.positionId,
      fen: this.fen,
      maxLoss: Number.isFinite(Number(this.config.maxLoss)) ? Number(this.config.maxLoss) : 50
    });
    this.finalResult = Object.freeze({
      analysisId: this.analysisId,
      positionId: this.positionId,
      configKey: this.configKey,
      targetDepth: this.targetDepth,
      objectiveDepth: this.objectiveDepth,
      best,
      second,
      creative,
      candidates: this.objectiveSnapshot,
      reason,
      partial,
      targetReached: this.objectiveDepth >= this.targetDepth,
      publishedAt: Date.now()
    });
    this.status = partial ? "manual-stop" : "completed";
    return this.finalResult;
  }

  stopManually() {
    if (this.status === "error" || this.finalResult) return false;
    this.manuallyStopped = true;
    this.status = "manual-stop";
    return true;
  }

  resume() {
    if (!this.manuallyStopped || this.finalResult) return false;
    this.manuallyStopped = false;
    this.status = this.objectiveSnapshot ? "objective-analysis" : "waiting";
    return true;
  }

  fail(message) {
    if (this.finalResult) return false;
    this.error = String(message || "Analysis failed.");
    this.status = "error";
    return true;
  }
}
~~~~~

## src/core.js

~~~~~text
import { Chess } from "chess.js";

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
export const MAX_WDL_EXPECTED_SCORE_LOSS = 0.05;

function isFiniteScore(value) {
  return (typeof value === "number" || typeof value === "string") &&
    !(typeof value === "string" && value.trim() === "") && Number.isFinite(Number(value));
}

function isIntegerScore(value) {
  return (typeof value === "number" || typeof value === "string") &&
    !(typeof value === "string" && value.trim() === "") && Number.isInteger(Number(value));
}


export function formatEvaluation(candidate, sideToMove = "w") {
  if (!candidate) return "—";
  const perspective = sideToMove === "b" ? -1 : 1;
  if (candidate.mate !== undefined && candidate.mate !== null) {
    const mate = Number(candidate.mate) * perspective;
    return mate > 0 ? "M" + mate : "−M" + Math.abs(mate);
  }
  if (!isFiniteScore(candidate.cp)) return "—";
  const cp = Number(candidate.cp) * perspective;
  const pawns = (cp / 100).toFixed(2);
  return cp > 0 ? "+" + pawns : cp < 0 ? "−" + Math.abs(Number(pawns)).toFixed(2) : "0.00";
}

export function evaluationBarAnchor(boardFlipped) {
  return boardFlipped ? "top" : "bottom";
}


export function readPrincipalVariation(fen, pv, maxPlies = 80) {
  const game = new Chess(fen);
  const sans = [];
  for (const token of String(pv || "").split(/\s+/).slice(0, maxPlies)) {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(token)) break;
    try {
      const move = game.move({
        from: token.slice(0, 2),
        to: token.slice(2, 4),
        promotion: token[4]?.toLowerCase()
      });
      if (!move) break;
      sans.push(move.san);
    } catch {
      break;
    }
  }
  return sans;
}

export function groupMoveHistory(path) {
  const groups = [];
  for (const node of path || []) {
    const fields = String(node?.parent?.fen || "").trim().split(/\s+/);
    const turn = fields[1];
    const moveNumber = Number(fields[5]);
    const color = node?.move?.color;
    if ((turn !== "w" && turn !== "b") || !Number.isInteger(moveNumber) || moveNumber < 1 || color !== turn) continue;

    let group = groups.at(-1);
    const colorKey = color === "w" ? "white" : "black";
    if (!group || group.moveNumber !== moveNumber || group[colorKey]) {
      group = {
        moveNumber,
        prefix: moveNumber + (color === "w" ? "." : "..."),
        white: null,
        black: null
      };
      groups.push(group);
    }
    group[colorKey] = node;
  }
  return groups;
}


function hasValidScore(line) {
  if (line?.mate !== undefined && line.mate !== null) {
    return line.cp == null && isIntegerScore(line.mate);
  }
  return line?.mate == null && isFiniteScore(line?.cp);
}

function isLegalSnapshotLine(positionFen, line) {
  if (!hasValidScore(line) || line.bound != null || !/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(line.uci || "")) return false;
  if (line.wdl != null && (!Array.isArray(line.wdl) || line.wdl.length !== 3 ||
      line.wdl.some((value) => !Number.isFinite(Number(value)) || Number(value) < 0) ||
      line.wdl.reduce((total, value) => total + Number(value), 0) <= 0)) return false;
  if (positionFen) {
    const fenId = canonicalPositionId(positionFen);
    if (line.fen && canonicalPositionId(line.fen) !== fenId) return false;
    if (line.positionId && line.positionId !== fenId) return false;
    const tokens = String(line.pv || "").trim().split(/\s+/).filter(Boolean);
    if (!tokens.length || tokens[0].toLowerCase() !== line.uci.toLowerCase()) return false;
    const game = new Chess(positionFen);
    for (const token of tokens) {
      if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(token)) return false;
      const move = game.move({
        from: token.slice(0, 2).toLowerCase(),
        to: token.slice(2, 4).toLowerCase(),
        promotion: token[4]?.toLowerCase()
      });
      if (!move || move.lan !== token.toLowerCase()) return false;
    }
  }
  return true;
}

export function isCompleteMultiPvSnapshot(lines, expectedPvs, positionId = null, positionFen = null) {
  if (!Array.isArray(lines) || !Number.isInteger(expectedPvs) || expectedPvs < 1 ||
      lines.length !== expectedPvs) return false;
  const depth = Number(lines[0]?.depth);
  if (!Number.isInteger(depth) || depth < 1) return false;
  let snapshotFen = positionFen || lines.find((line) => line?.fen)?.fen || null;
  let snapshotId = positionId || (snapshotFen ? canonicalPositionId(snapshotFen) : null);
  if (snapshotFen && snapshotId !== canonicalPositionId(snapshotFen)) return false;
  return lines.every((line, index) => {
    if (!line || line.multipv !== index + 1 || line.depth !== depth || line.bound != null ||
        !line.uci || typeof line.pv !== "string") return false;
    if (line.positionId && snapshotId && line.positionId !== snapshotId) return false;
    if (line.fen) {
      const lineId = canonicalPositionId(line.fen);
      if (snapshotId && lineId !== snapshotId) return false;
      if (!snapshotId) snapshotId = lineId;
      snapshotFen ||= line.fen;
    }
    return isLegalSnapshotLine(snapshotFen, line);
  });
}

export function evaluationLoss(best, candidate) {
  if (!best || !candidate) return Infinity;
  if (best.mate != null || candidate.mate != null ||
      !isFiniteScore(best.cp) || !isFiniteScore(candidate.cp)) return Infinity;
  return Math.max(0, Number(best.cp) - Number(candidate.cp));
}

export function formatEvaluationDelta(best, candidate, sideToMove = "w") {
  if (!best || !candidate) return "—";
  if (best.mate != null || candidate.mate != null) {
    return formatEvaluation(best, sideToMove) + " → " + formatEvaluation(candidate, sideToMove);
  }
  const loss = evaluationLoss(best, candidate);
  if (!Number.isFinite(loss)) return "—";
  return loss === 0 ? "0.00" : "−" + (loss / 100).toFixed(2);
}

export function evaluationSafetyLimit(best, maxLoss = 50) {
  return Math.min(50, Math.max(0, Number(maxLoss) || 0));
}

function expectedScore(wdl) {
  if (!Array.isArray(wdl) || wdl.length !== 3) return null;
  const values = wdl.map(Number);
  if (values.some((value) => !Number.isFinite(value) || value < 0)) return null;
  const [wins, draws, losses] = values;
  const total = wins + draws + losses;
  if (total <= 0) return null;
  return (wins + draws / 2) / total;
}

export function wdlExpectedScoreLoss(best, candidate) {
  const bestExpectedScore = expectedScore(best?.wdl);
  const candidateExpectedScore = expectedScore(candidate?.wdl);
  if (bestExpectedScore === null || candidateExpectedScore === null) return null;
  return Math.max(0, bestExpectedScore - candidateExpectedScore);
}

export function isCandidateSafe(best, candidate, maxLoss = 50) {
  if (best?.bound || candidate?.bound) return false;
  const bestIsMate = best?.mate != null;
  const candidateIsMate = candidate?.mate != null;
  const wdlLoss = wdlExpectedScoreLoss(best, candidate);
  const wdlSafe = wdlLoss !== null && wdlLoss <= MAX_WDL_EXPECTED_SCORE_LOSS + 1e-9;

  if (!bestIsMate && !candidateIsMate) {
    if (evaluationLoss(best, candidate) > evaluationSafetyLimit(best, maxLoss)) return false;
    return wdlLoss === null || wdlSafe;
  }

  // A mate score has no centipawn equivalent. Use the actual forced outcome
  // when both lines report mate; for mixed mate/cp scores require comparable
  // WDL from both lines or refuse to recommend the alternative.
  if (bestIsMate && candidateIsMate) {
    if (best.mate > 0 && candidate.mate < 0) return false;
    if (best.mate < 0 && candidate.mate < 0 && Math.abs(candidate.mate) < Math.abs(best.mate)) return false;
    return wdlLoss === null || wdlSafe;
  }
  if (candidateIsMate && candidate.mate < 0) return false;
  return wdlLoss !== null && wdlSafe;
}

/**
 * Selects the highest Stockfish-ranked safe alternative from one complete,
 * same-position, same-depth MultiPV snapshot. This intentionally uses no
 * tactical or stylistic classification.
 */
export function selectStockfishAlternative(lines, { expectedPvs, positionId, fen, maxLoss = 50 } = {}) {
  const count = expectedPvs ?? lines?.length;
  if (!isCompleteMultiPvSnapshot(lines, count, positionId, fen) || count < 3) return null;
  const baseline = lines[0];
  const candidates = lines.slice(2).filter((line) => isCandidateSafe(baseline, line, maxLoss));
  const candidate = candidates[0];
  return candidate ? { ...candidate, loss: evaluationLoss(baseline, candidate) } : null;
}


export function positionFromEditor(board, turn, rights, ep = "-", halfmove = 0, fullmove = 1) {
  const rows = board.map((row) => {
    let empty = 0;
    let rowText = "";
    for (const piece of row) {
      if (!piece) {
        empty += 1;
      } else {
        if (empty) rowText += String(empty);
        empty = 0;
        rowText += piece.color === "w" ? piece.type.toUpperCase() : piece.type.toLowerCase();
      }
    }
    if (empty) rowText += String(empty);
    return rowText;
  });
  const castling = [
    rights.K ? "K" : "",
    rights.Q ? "Q" : "",
    rights.k ? "k" : "",
    rights.q ? "q" : ""
  ].join("") || "-";
  const halfmoveClock = Number.isInteger(Number(halfmove)) && Number(halfmove) >= 0 ? Number(halfmove) : 0;
  const fullmoveNumber = Number.isInteger(Number(fullmove)) && Number(fullmove) >= 1 ? Number(fullmove) : 1;
  return rows.join("/") + " " + turn + " " + castling + " " + (ep || "-") + " " + halfmoveClock + " " + fullmoveNumber;
}

function repetitionKey(fen) {
  return String(fen || "").trim().split(/\s+/).slice(0, 4).join(" ");
}

export function getPositionOutcome(game, historyFens = []) {
  if (game.isCheckmate()) return { type: "checkmate", winner: game.turn() === "w" ? "b" : "w" };
  if (game.isStalemate()) return { type: "stalemate" };
  if (game.isInsufficientMaterial()) return { type: "draw", reason: "insufficient-material" };
  const key = repetitionKey(game.fen());
  const occurrences = [game.fen(), ...historyFens].filter((fen) => repetitionKey(fen) === key).length;
  const halfmoveClock = Number(game.fen().trim().split(/\s+/)[4] || 0);

  // FIDE automatic draws: 75 moves without a pawn move/capture, or fivefold repetition.
  // Checkmate above takes precedence when it is delivered on the final move.
  if (halfmoveClock >= 150) return { type: "draw", reason: "seventy-five-move-rule" };
  if (occurrences >= 5) return { type: "draw", reason: "fivefold-repetition" };

  if (game.isDrawByFiftyMoves()) return { type: "claimable-draw", reason: "fifty-move-rule" };
  if (occurrences >= 3) return { type: "claimable-draw", reason: "threefold-repetition" };
  return null;
}

export function validatePositionFen(fen) {
  const fields = String(fen || "").trim().split(/\s+/);
  if (fields.length !== 6) throw new Error("Укажите FEN полностью: расстановка, очередь хода, рокировка, взятие на проходе и счётчики.");
  if (!/^\d+$/.test(fields[4]) || !/^\d+$/.test(fields[5]) || Number(fields[5]) < 1) {
    throw new Error("В FEN должны быть неотрицательный счётчик полуходов и номер хода от 1.");
  }
  let game;
  try {
    game = new Chess(fields.join(" "));
  } catch (error) {
    throw new Error("Некорректная FEN-позиция: " + (error.message || "проверьте запись и правила шахмат."));
  }
  const board = game.board();
  const kings = { w: 0, b: 0 };
  const pieceCounts = { w: 0, b: 0 };
  const pawnCounts = { w: 0, b: 0 };
  let opposingKingSquare = null;
  let whiteKingPosition = null;
  let blackKingPosition = null;
  for (let rowIndex = 0; rowIndex < board.length; rowIndex += 1) {
    const row = board[rowIndex];
    for (let file = 0; file < row.length; file += 1) {
      const piece = row[file];
      if (piece) {
        pieceCounts[piece.color] += 1;
        if (piece.type === "p") pawnCounts[piece.color] += 1;
        if (piece.type === "p" && (rowIndex === 0 || rowIndex === 7)) {
          throw new Error("Пешка не может находиться на первой или восьмой горизонтали без превращения.");
        }
      }
      if (piece?.type === "k") {
        kings[piece.color] += 1;
        if (piece.color === "w") whiteKingPosition = [file, 7 - rowIndex];
        else blackKingPosition = [file, 7 - rowIndex];
        if (piece.color !== game.turn()) opposingKingSquare = String.fromCharCode(97 + file) + String(8 - rowIndex);
      }
    }
  }
  if (kings.w !== 1 || kings.b !== 1) {
    throw new Error("На доске должен быть ровно один белый и один чёрный король.");
  }
  if (pieceCounts.w > 16 || pieceCounts.b > 16 || pawnCounts.w > 8 || pawnCounts.b > 8) {
    throw new Error("Позиция содержит невозможное количество фигур или пешек.");
  }
  if (Math.max(Math.abs(whiteKingPosition[0] - blackKingPosition[0]), Math.abs(whiteKingPosition[1] - blackKingPosition[1])) <= 1) {
    throw new Error("Короли не могут находиться на соседних клетках.");
  }
  if (game.isAttacked(opposingKingSquare, game.turn())) {
    throw new Error("Позиция некорректна: король стороны, которая не ходит, находится под шахом.");
  }
  const rights = fields[2] === "-" ? "" : fields[2];
  const castlingSquares = {
    K: ["e1", "h1", "w"], Q: ["e1", "a1", "w"],
    k: ["e8", "h8", "b"], q: ["e8", "a8", "b"]
  };
  for (const right of rights) {
    const [kingSquare, rookSquare, color] = castlingSquares[right] || [];
    if (!kingSquare || game.get(kingSquare)?.type !== "k" || game.get(kingSquare)?.color !== color ||
        game.get(rookSquare)?.type !== "r" || game.get(rookSquare)?.color !== color) {
      throw new Error("Право рокировки требует короля и ладью на исходных клетках.");
    }
  }
  const ep = fields[3];
  if (ep !== "-") {
    if (Number(fields[4]) !== 0) {
      throw new Error("После хода с взятием на проходе счётчик полуходов в FEN должен быть равен нулю.");
    }
    const [file, rankText] = ep;
    const rank = Number(rankText);
    const expectedRank = game.turn() === "b" ? 3 : 6;
    const pawnSquare = file + String(rank + (game.turn() === "b" ? 1 : -1));
    const startSquare = file + String(rank + (game.turn() === "b" ? -1 : 1));
    const justMovedColor = game.turn() === "b" ? "w" : "b";
    const pawn = game.get(pawnSquare);
    if (rank !== expectedRank || game.get(ep) || pawn?.type !== "p" || pawn.color !== justMovedColor || game.get(startSquare)) {
      throw new Error("Некорректное поле взятия на проходе в FEN.");
    }
  }
  return game;
}

export function canonicalPositionId(fen) {
  // Halfmove count can affect draw rules; fullmove count cannot affect the
  // position or engine result. Chess.js also normalizes non-capturable EP.
  return validatePositionFen(fen).fen().split(" ").slice(0, 5).join(" ");
}
~~~~~

## src/editor.js

~~~~~text
const RIGHTS_FOR_ROOK_SQUARE = Object.freeze({ h1: "K", a1: "Q", h8: "k", a8: "q" });

export function cloneEditorSnapshot(editor) {
  return {
    board: editor.board.map((row) => row.map((piece) => piece ? { ...piece } : null)),
    turn: editor.turn,
    rights: { ...editor.rights },
    ep: editor.ep,
    halfmove: editor.halfmove,
    fullmove: editor.fullmove,
    fenDraft: editor.fenDraft,
    error: ""
  };
}

export function rememberEditorChange(editor) {
  editor.undo ??= [];
  editor.redo ??= [];
  editor.undo.push(cloneEditorSnapshot(editor));
  if (editor.undo.length > 100) editor.undo.shift();
  editor.redo.length = 0;
}

export function restoreEditorHistory(editor, direction) {
  const from = direction === "undo" ? "undo" : "redo";
  const to = direction === "undo" ? "redo" : "undo";
  if (!editor[from]?.length) return false;
  editor[to].push(cloneEditorSnapshot(editor));
  const snapshot = editor[from].pop();
  Object.assign(editor, snapshot);
  editor.source = null;
  editor.fenDraft = null;
  editor.error = "";
  return true;
}

export function setEditorTurn(editor, turn) {
  if (turn !== "w" && turn !== "b") throw new Error("Очередь хода должна быть w или b.");
  if (editor.turn === turn) return false;
  rememberEditorChange(editor);
  editor.turn = turn;
  editor.ep = "";
  editor.fenDraft = null;
  editor.source = null;
  return true;
}

function squareCoordinates(square) {
  if (!/^[a-h][1-8]$/.test(square)) throw new Error("Некорректная клетка доски.");
  return { row: 8 - Number(square[1]), file: square.charCodeAt(0) - 97 };
}

function clearPieceRights(editor, piece, square) {
  if (!piece) return;
  if (piece.type === "k") {
    for (const right of piece.color === "w" ? ["K", "Q"] : ["k", "q"]) editor.rights[right] = false;
  }
  if (piece.type === "r" && RIGHTS_FOR_ROOK_SQUARE[square]) editor.rights[RIGHTS_FOR_ROOK_SQUARE[square]] = false;
}

function resetEditorMetadata(editor) {
  editor.ep = "";
  editor.halfmove = 0;
  editor.fullmove = 1;
  editor.fenDraft = null;
  editor.error = "";
  editor.previewId = (editor.previewId || 0) + 1;
}

export function eraseEditorPiece(editor, square) {
  const { row, file } = squareCoordinates(square);
  const current = editor.board[row][file];
  if (!current) return false;
  rememberEditorChange(editor);
  clearPieceRights(editor, current, square);
  editor.board[row][file] = null;
  editor.source = null;
  resetEditorMetadata(editor);
  return true;
}

export function placeEditorPiece(editor, square, piece) {
  const { row, file } = squareCoordinates(square);
  if (!piece || !["w", "b"].includes(piece.color) || !"pnbrqk".includes(piece.type)) {
    throw new Error("Выбрана неизвестная шахматная фигура.");
  }
  const existing = editor.board[row][file];
  if (existing?.color === piece.color && existing?.type === piece.type &&
      (piece.type !== "k" || editor.board.flat().filter((item) => item?.color === piece.color && item.type === "k").length === 1)) {
    return false;
  }
  rememberEditorChange(editor);
  clearPieceRights(editor, existing, square);
  if (piece.type === "k") {
    for (let r = 0; r < 8; r += 1) {
      for (let f = 0; f < 8; f += 1) {
        const found = editor.board[r][f];
        if (found?.type === "k" && found.color === piece.color) {
          clearPieceRights(editor, found, String.fromCharCode(97 + f) + String(8 - r));
          editor.board[r][f] = null;
        }
      }
    }
  }
  editor.board[row][file] = { type: piece.type, color: piece.color };
  editor.source = null;
  resetEditorMetadata(editor);
  return true;
}

export function moveEditorPiece(editor, from, to) {
  const source = squareCoordinates(from);
  const target = squareCoordinates(to);
  const piece = editor.board[source.row][source.file];
  if (!piece || from === to) return false;
  rememberEditorChange(editor);
  clearPieceRights(editor, piece, from);
  clearPieceRights(editor, editor.board[target.row][target.file], to);
  editor.board[target.row][target.file] = piece;
  editor.board[source.row][source.file] = null;
  editor.source = null;
  resetEditorMetadata(editor);
  return true;
}
~~~~~

## src/main.js

~~~~~text
import { Chess } from "chess.js";
import {
  START_FEN,
  canonicalPositionId,
  evaluationBarAnchor,
  formatEvaluationDelta,
  formatEvaluation,
  groupMoveHistory,
  getPositionOutcome,
  selectStockfishAlternative,
  positionFromEditor,
  readPrincipalVariation,
  validatePositionFen
} from "./core.js";
import { UciEngine } from "./uciEngine.js";
import { AnalysisController } from "./analysisController.js";
import { eraseEditorPiece, moveEditorPiece, placeEditorPiece, rememberEditorChange, restoreEditorHistory, setEditorTurn } from "./editor.js";
import "./style.css";

const PIECES = {
  wk: "wk", wq: "wq", wr: "wr", wb: "wb", wn: "wn", wp: "wp",
  bk: "bk", bq: "bq", br: "br", bb: "bb", bn: "bn", bp: "bp"
};
const PIECE_SPRITE = import.meta.env.BASE_URL + "pieces/pieces.svg";
const rootElement = document.querySelector("#app");
const APP_BASE_PATH = import.meta.env.BASE_URL;
if (window.top !== window.self) {
  document.body.textContent = "repsachess не открывается внутри другого сайта.";
  throw new Error("repsachess embedding is blocked.");
}
const fullEngineUrl = APP_BASE_PATH + "engine/full/stockfish-19-single.js";
const engine = new UciEngine(fullEngineUrl);
engine.onProgress = (progress) => {
  if (!progress || state.finalResult) return;
  const percent = Math.max(0, Math.min(100, Math.round(Number(progress.percent) * 100)));
  state.engineStatus = "Загрузка Stockfish 19 Full · " + percent + "%";
  renderEngineViews();
};
let toastTimer;
let progressTimer;
let editorPreviewTimer;
let deferredInstallPrompt = null;
const boundSquares = new WeakSet();
let state = {
  root: null,
  current: null,
  flipped: false,
  selectedSquare: null,
  dragSource: null,
  suppressNextClick: false,
  analysisId: 0,
  analysisController: null,
  finalResult: null,
  latestCompleteSnapshot: null,
  currentSearchDepth: 0,
  objectiveBest: null,
  objectiveSecond: null,
  liveObjectiveDepth: 0,
  renderDeferred: false,
  engineStatus: "Загрузка Stockfish",
  engineDepth: 40,
  engineProfile: "maximum",
  maxLoss: 50,
  candidates: [],
  resultPositionId: null,
  analysisProgressDepth: 0,
  best: null,
  second: null,
  creative: null,
  analysisPaused: false,
  backgroundPaused: false,
  arrowVisibility: { best: true, second: true, creative: true },
  modal: null,
  editor: null,
  pendingPromotion: null,
  menuOpen: false
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  })[char]);
}

function pieceAt(piece) {
  if (!piece) return "";
  const symbol = PIECES[piece.color + piece.type];
  return '<svg class="piece-svg" viewBox="0 0 45 45" aria-hidden="true"><use href="' + PIECE_SPRITE + "#" + symbol + '"></use></svg>';
}

function cloneBoard(board) {
  return board.map((row) => row.map((piece) => piece ? { type: piece.type, color: piece.color } : null));
}

function currentFen() {
  return state.current?.fen || START_FEN;
}

function analysisFen() {
  return state.modal === "editor" && state.editor ? editorFen() : currentFen();
}

function currentGame() {
  return new Chess(currentFen());
}

function prepareResultPosition(fen) {
  const positionId = canonicalPositionId(fen);
  if (state.resultPositionId !== positionId) {
    state.resultPositionId = positionId;
    state.analysisController = null;
    state.finalResult = null;
    state.latestCompleteSnapshot = null;
    state.candidates = [];
    state.analysisProgressDepth = 0;
    state.currentSearchDepth = 0;
    state.liveObjectiveDepth = 0;
    state.objectiveBest = null;
    state.objectiveSecond = null;
    state.best = null;
    state.second = null;
    state.creative = null;
  }
  return positionId;
}

function hasCompleteMultiPvSnapshot(lines, expectedPvs) {
  return lines.length === expectedPvs && lines.every((line, index) =>
    line.multipv === index + 1 && line.depth === lines[0]?.depth && line.bound == null);
}

function displayResult() {
  let positionId;
  try { positionId = canonicalPositionId(analysisFen()); } catch { return null; }
  if (state.finalResult?.positionId === positionId) return state.finalResult;
  if (state.latestCompleteSnapshot?.positionId === positionId) return state.latestCompleteSnapshot;
  return null;
}

function applyDisplayedSnapshot(snapshot) {
  state.best = snapshot?.best || null;
  state.second = snapshot?.second || null;
  state.creative = snapshot?.creative || null;
  state.candidates = snapshot ? [...snapshot.candidates] : [];
}

function acceptCandidateSnapshot(lines, fen, expectedPvs) {
  const positionId = prepareResultPosition(fen);
  const normalized = lines.map((line) => ({ ...line, fen, positionId }));
  const isComplete = hasCompleteMultiPvSnapshot(lines, expectedPvs);
  if (!isComplete) return false;
  const controller = state.analysisController;
  if (!controller || controller.positionId !== positionId) return false;
  if (!controller.acceptObjectiveSnapshot(normalized, expectedPvs)) return false;
  const candidates = controller.objectiveSnapshot;
  const best = candidates[0] || null;
  const second = candidates[1] || null;
  const creative = selectStockfishAlternative(candidates, {
    expectedPvs,
    positionId,
    fen,
    maxLoss: Number.isFinite(Number(controller.config.maxLoss)) ? Number(controller.config.maxLoss) : 50
  });
  state.latestCompleteSnapshot = Object.freeze({
    analysisId: controller.analysisId,
    positionId,
    configKey: controller.configKey,
    expectedPvs,
    objectiveDepth: controller.objectiveDepth,
    best,
    second,
    creative,
    candidates
  });
  applyDisplayedSnapshot(state.latestCompleteSnapshot);
  state.objectiveBest = best;
  state.objectiveSecond = second;
  state.analysisProgressDepth = controller.objectiveDepth;
  state.liveObjectiveDepth = Math.max(state.liveObjectiveDepth, controller.objectiveDepth);
  state.currentSearchDepth = Math.max(state.currentSearchDepth, controller.objectiveDepth);
  return true;
}

function legalMoveCount(fen) {
  try { return new Chess(fen).moves().length; } catch { return 0; }
}

function publishFinalResult(reason = "target-reached") {
  const controller = state.analysisController;
  if (!controller?.objectiveSnapshot?.length) return false;
  const result = controller.publishFinal({ reason });
  if (!result) return false;
  state.finalResult = result;
  state.latestCompleteSnapshot = result;
  applyDisplayedSnapshot(result);
  state.analysisProgressDepth = result.objectiveDepth;
  return true;
}

function currentAnalysisConfig() {
  return { profile: state.engineProfile, depth: state.engineDepth, maxLoss: state.maxLoss, engine: engine.profile };
}

function resumeSnapshotIntoController(controller, positionId) {
  const snapshot = state.latestCompleteSnapshot;
  if (!snapshot || snapshot.positionId !== positionId || snapshot.configKey !== controller.configKey) return false;
  const expectedPvs = snapshot.expectedPvs || snapshot.candidates.length;
  if (controller.acceptObjectiveSnapshot(snapshot.candidates, expectedPvs)) {
    state.analysisProgressDepth = controller.objectiveDepth;
    return true;
  }
  return false;
}

function toggleAnalysisPause() {
  if (state.analysisPaused) {
    state.analysisPaused = false;
    state.analysisController?.resume();
    analyzeCurrent();
    return;
  }
  if (!state.analysisController || state.finalResult) {
    analyzeCurrent();
    return;
  }
  state.analysisPaused = true;
  engine.stop();
  state.analysisController.stopManually();
  publishFinalResult("manual-stop");
  state.engineStatus = state.finalResult
    ? (state.finalResult.partial ? "Частичный результат · остановлено на глубине " : "Готово · достигнута целевая глубина ") +
      state.finalResult.objectiveDepth + "/" + state.engineDepth + " ply · " + engineName()
    : "Остановлено · нет полного MultiPV-снимка для показа · " + engineName();
  renderEngineViews();
}

function engineName() {
  return "Stockfish 19 Full";
}

function candidateCountForProfile() {
  return 10;
}

function createNode(fen, parent = null, move = null) {
  return { fen, parent, move, children: [], ply: parent ? parent.ply + 1 : 0 };
}

function currentPath() {
  const path = [];
  let node = state.current;
  while (node?.parent) {
    path.push(node);
    node = node.parent;
  }
  return path.reverse();
}

function scoreForWhite(candidate, sideToMove) {
  if (!candidate) return 0;
  if (candidate.mate !== undefined && candidate.mate !== null) {
    const value = candidate.mate > 0 ? 1200 : -1200;
    return sideToMove === "w" ? value : -value;
  }
  return sideToMove === "w" ? Number(candidate.cp || 0) : -Number(candidate.cp || 0);
}

function scoreToHeight(candidate) {
  if (!candidate) return 50;
  let turn;
  try { turn = new Chess(analysisFen()).turn(); } catch { return 50; }
  if (Array.isArray(candidate?.wdl) && candidate.wdl.length === 3) {
    const [wins, draws, losses] = candidate.wdl.map(Number);
    const total = wins + draws + losses;
    if (Number.isFinite(total) && total > 0) {
      const expectedForSideToMove = (wins + draws / 2) / total;
      const expectedForWhite = turn === "w" ? expectedForSideToMove : 1 - expectedForSideToMove;
      return Math.max(4, Math.min(96, 4 + expectedForWhite * 92));
    }
  }
  const cp = scoreForWhite(candidate, turn);
  return Math.max(4, Math.min(96, 50 + cp / 18));
}

function arrowPoints(uci) {
  if (!uci || uci.length < 4) return null;
  const file = (square) => square.charCodeAt(0) - 97;
  const rank = (square) => Number(square[1]) - 1;
  const x1 = file(uci.slice(0, 2));
  const y1 = rank(uci.slice(0, 2));
  const x2 = file(uci.slice(2, 4));
  const y2 = rank(uci.slice(2, 4));
  return state.flipped
    ? { x1: 7 - x1 + 0.5, y1: y1 + 0.5, x2: 7 - x2 + 0.5, y2: y2 + 0.5 }
    : { x1: x1 + 0.5, y1: 7 - y1 + 0.5, x2: x2 + 0.5, y2: 7 - y2 + 0.5 };
}

function arrowSvgContent() {
  const result = displayResult();
  if (!result) return '<defs></defs>';
  const arrows = [];
  const add = (candidate, className, marker, offset = 0) => {
    const point = arrowPoints(candidate?.uci);
    if (!point) return;
    const dx = point.x2 - point.x1;
    const dy = point.y2 - point.y1;
    const length = Math.hypot(dx, dy) || 1;
    const ox = (-dy / length) * offset;
    const oy = (dx / length) * offset;
    const trimStart = 0.16;
    const trimEnd = 0.20;
    arrows.push(
      '<line class="move-arrow ' + className + '" x1="' + (point.x1 + dx / length * trimStart + ox) +
      '" y1="' + (point.y1 + dy / length * trimStart + oy) +
      '" x2="' + (point.x2 - dx / length * trimEnd + ox) +
      '" y2="' + (point.y2 - dy / length * trimEnd + oy) + '" marker-end="url(#' + marker + ')" />'
    );
  };
  const best = result.best;
  const second = result.second;
  const creative = result.creative;
  if (state.arrowVisibility.best) add(best, "arrow-best", "arrow-blue");
  if (state.arrowVisibility.second && second?.uci !== best?.uci) add(second, "arrow-second", "arrow-gray");
  if (state.arrowVisibility.creative && creative?.uci) {
    const overlaps = creative.uci === best?.uci || creative.uci === second?.uci;
    add(creative, "arrow-creative" + (overlaps ? " arrow-creative-overlap" : ""), "arrow-violet", overlaps ? 0.18 : 0);
  }
  return '<defs><marker id="arrow-blue" markerWidth="0.16" markerHeight="0.16" refX="0.12" refY="0.08" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L0.16,0.08 L0,0.16 z" fill="#4ba5ff"/></marker>' +
    '<marker id="arrow-gray" markerWidth="0.16" markerHeight="0.16" refX="0.12" refY="0.08" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L0.16,0.08 L0,0.16 z" fill="#c4cbd0"/></marker>' +
    '<marker id="arrow-violet" markerWidth="0.16" markerHeight="0.16" refX="0.12" refY="0.08" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L0.16,0.08 L0,0.16 z" fill="#b487ff"/></marker></defs>' +
    arrows.join("");
}

function arrowSvg() {
  return '<svg class="arrow-overlay" viewBox="0 0 8 8" aria-hidden="true">' + arrowSvgContent() + "</svg>";
}

function boardMarkup(game, options = {}) {
  const editing = Boolean(options.editing);
  const board = editing ? state.editor.board : game.board();
  let checkedKingSquare = null;
  if (!editing && game.isCheck()) {
    for (let row = 0; row < board.length && !checkedKingSquare; row += 1) {
      for (let file = 0; file < board[row].length; file += 1) {
        const piece = board[row][file];
        if (piece?.type === "k" && piece.color === game.turn()) {
          checkedKingSquare = String.fromCharCode(97 + file) + String(8 - row);
          break;
        }
      }
    }
  }
  const lastMove = editing ? null : state.current?.move;
  const cells = [];

  for (let visualRow = 0; visualRow < 8; visualRow += 1) {
    for (let visualCol = 0; visualCol < 8; visualCol += 1) {
      const boardRow = state.flipped ? 7 - visualRow : visualRow;
      const boardCol = state.flipped ? 7 - visualCol : visualCol;
      const piece = board[boardRow][boardCol];
      const square = String.fromCharCode(97 + boardCol) + String(8 - boardRow);
      const rank = 8 - boardRow;
      const light = (boardCol + rank) % 2 === 0;
      const selected = editing
        ? state.editor.source === square
        : state.selectedSquare === square;
      const last = lastMove && (lastMove.from === square || lastMove.to === square);
      const checkedKing = checkedKingSquare === square;
      const className = "square " + (light ? "light-square" : "dark-square") +
        (selected ? " selected-square" : "") + (last ? " last-square" : "") + (checkedKing ? " check-square" : "");
      const rankLabel = visualCol === 0 ? '<span class="coordinate rank-coordinate">' + rank + "</span>" : "";
      const fileLabel = visualRow === 7 ? '<span class="coordinate file-coordinate">' + String.fromCharCode(97 + boardCol) + "</span>" : "";
      const trayPiece = "";
      cells.push(
        '<button class="' + className + trayPiece + '" type="button" data-square="' + square +
        '" aria-label="' + square + (piece ? " " + piece.color + piece.type : " пусто") + '" draggable="false">' +
        rankLabel + (piece ? '<span class="piece ' + (piece.color === "w" ? "white-piece" : "black-piece") +
          (editing ? " editor-piece" : "") + '" draggable="false">' + pieceAt(piece) + "</span>" : "") +
        fileLabel + "</button>"
      );
    }
  }
  return '<div class="board-grid' + (editing ? " editor-board" : "") + '" data-board="true">' +
    cells.join("") + ((!editing || state.editor.preview) ? arrowSvg() : "") + "</div>";
}

function syncBoardGrid(target, source) {
  if (!target || !source) return;
  const oldCells = new Map([...target.querySelectorAll(":scope > .square")].map((cell) => [cell.dataset.square, cell]));
  const oldOverlay = target.querySelector(":scope > .arrow-overlay");
  target.className = source.className;
  let index = 0;
  for (const freshCell of source.querySelectorAll(":scope > .square")) {
    let cell = oldCells.get(freshCell.dataset.square);
    if (cell) {
      oldCells.delete(freshCell.dataset.square);
      if (cell.className !== freshCell.className) cell.className = freshCell.className;
      if (cell.getAttribute("aria-label") !== freshCell.getAttribute("aria-label")) {
        cell.setAttribute("aria-label", freshCell.getAttribute("aria-label") || "");
      }
      if (cell.innerHTML !== freshCell.innerHTML) cell.innerHTML = freshCell.innerHTML;
    } else {
      cell = freshCell.cloneNode(true);
    }
    const currentAtIndex = target.children[index] || null;
    if (cell !== currentAtIndex) target.insertBefore(cell, currentAtIndex);
    index += 1;
  }
  for (const cell of oldCells.values()) cell.remove();
  const freshOverlay = source.querySelector(":scope > .arrow-overlay");
  if (freshOverlay) {
    const overlay = oldOverlay || freshOverlay.cloneNode(true);
    if (oldOverlay && oldOverlay.innerHTML !== freshOverlay.innerHTML) oldOverlay.innerHTML = freshOverlay.innerHTML;
    if (target.lastElementChild !== overlay) target.appendChild(overlay);
  } else {
    oldOverlay?.remove();
  }
}

function moveSan(fen, uci) {
  if (!uci) return "—";
  const game = new Chess(fen);
  try {
    return game.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci[4]?.toLowerCase()
    })?.san || uci;
  } catch {
    return uci;
  }
}

function renderCandidates() {
  if (!state.candidates.length) {
    return '<div class="empty-analysis"><span class="pulse-dot"></span><span>' +
      (state.analysisPaused
        ? "Анализ приостановлен. Полного набора рекомендаций пока нет."
        : "Идёт анализ · текущая глубина " + state.currentSearchDepth + "/" + state.engineDepth +
          ". Полного набора рекомендаций пока нет.") + "</span></div>";
  }
  const fen = analysisFen();
  const result = displayResult();
  return (!state.finalResult ? '<p class="candidate-note">' +
      (state.analysisPaused && result?.partial
        ? "Частичный результат · снимок глубины " + result.objectiveDepth + "/" + state.engineDepth
        : "Предварительно · последний полный снимок " + result?.objectiveDepth + "/" + state.engineDepth +
          " · поиск " + state.currentSearchDepth + "/" + state.engineDepth) + "</p>" : "") +
    '<div class="candidate-list">' + state.candidates.slice(0, 10).map((candidate, index) => {
    const san = moveSan(fen, candidate.uci);
    const selected = result?.creative?.uci === candidate.uci ? " candidate-creative" :
      result?.best?.uci === candidate.uci ? " candidate-best" : "";
    return '<div class="candidate-row' + selected + '">' +
      '<span class="candidate-number">' + String(index + 1).padStart(2, "0") + "</span>" +
      '<span class="candidate-san">' + escapeHtml(san) + "</span>" +
      '<span class="candidate-line">' + escapeHtml(readPrincipalVariation(fen, candidate.pv).slice(1, 5).join(" ")) + "</span>" +
      '<span class="candidate-eval">' + escapeHtml(formatEvaluation(candidate, new Chess(fen).turn())) + "</span>" +
      "</div>";
  }).join("") + "</div>";
}

function renderMoveHistory() {
  const path = currentPath();
  if (!path.length) return '<div class="history-empty">Сделайте ход, чтобы начать анализ.</div>';
  const movePairs = [];
  for (const group of groupMoveHistory(path)) {
    const white = group.white;
    const black = group.black;
    movePairs.push(
      '<div class="move-pair">' +
      '<span class="move-number">' + group.prefix + "</span>" +
      (white ? '<button class="move-chip' + (state.current === white ? " active" : "") + '" data-node-ply="' + white.ply + '">' +
        escapeHtml(white.move?.san || "") + "</button>" : "") +
      (black ? '<button class="move-chip' + (state.current === black ? " active" : "") +
        '" data-node-ply="' + black.ply + '">' + escapeHtml(black.move?.san || "") + "</button>" : "") +
      "</div>"
    );
  }
  return movePairs.join("");
}

function secondRecommendationMarkup() {
  const result = displayResult();
  if (!result?.second?.uci) return "";
  return '<div class="recommendation-item second-item"><span class="recommendation-label"><span class="legend-dot gray-dot"></span>Второй ход · Stockfish №2</span>' +
    '<strong class="recommendation-move">' + escapeHtml(moveSan(analysisFen(), result.second.uci)) + "</strong>" +
    '<span class="recommendation-eval">' + escapeHtml(formatEvaluation(result.second, new Chess(analysisFen()).turn())) + " · Stockfish</span></div>";
}

function creativeRecommendationMarkup() {
  const result = displayResult();
  const candidate = result?.creative;
  if (!candidate?.uci) {
    const message = state.finalResult
      ? "Безопасный вариант Stockfish после №2 не найден."
      : result
        ? "В этом полном снимке безопасный вариант после №2 не найден."
        : "Идёт анализ. Без полного снимка безопасный вариант не показывается.";
    return '<div class="creative-empty"><span class="legend-dot violet-dot"></span><span>' + message + "</span></div>";
  }
  const move = moveSan(analysisFen(), candidate.uci);
  const sideToMove = new Chess(analysisFen()).turn();
  const lossDisplay = formatEvaluationDelta(result.best, candidate, sideToMove);
  return '<div class="recommendation-item creative-item"><span class="recommendation-label"><span class="legend-dot violet-dot"></span>' +
    "Безопасный ход · Stockfish №" + candidate.multipv + "</span>" +
    '<strong class="recommendation-move">' + escapeHtml(move) + "</strong>" +
    '<span class="recommendation-eval">' + escapeHtml(formatEvaluation(candidate, sideToMove)) +
    " · Stockfish №" + candidate.multipv + " · " + escapeHtml(lossDisplay) +
    " · глубина " + candidate.depth + "</span></div>";
}

function renderEngineViews() {
  const result = displayResult();
  applyDisplayedSnapshot(result);
  const engineText = rootElement.querySelector(".engine-state-text");
  if (engineText) engineText.textContent = state.engineStatus;
  rootElement.querySelector(".engine-state")?.classList.toggle("error-state", /ошиб|недост/i.test(state.engineStatus));

  let game;
  try { game = new Chess(analysisFen()); } catch { game = currentGame(); }
  const evaluation = rootElement.querySelector("#eval-value");
  if (evaluation) evaluation.textContent = result ? formatEvaluation(result.best, game.turn()) : "—";
  const fill = rootElement.querySelector(".eval-white-fill");
  if (fill) {
    fill.style.height = (result ? scoreToHeight(result.best) : 50) + "%";
    fill.classList.toggle("eval-from-top", state.flipped);
    fill.classList.toggle("eval-from-bottom", !state.flipped);
  }
  const evalBar = rootElement.querySelector(".evaluation-bar");
  if (evalBar) {
    evalBar.classList.toggle("eval-pending", !result);
    evalBar.setAttribute("aria-label", result ? "Оценка Stockfish" : "Идёт анализ Stockfish");
  }
  const evalState = rootElement.querySelector("#eval-state");
  if (evalState) evalState.textContent = result ? (state.finalResult ? "Итоговая оценка" : "Предварительно") : "Идёт анализ";

  const board = rootElement.querySelector(".editor-screen .board-grid") || rootElement.querySelector(".board-grid");
  if (board) {
    let overlay = board.querySelector(".arrow-overlay");
    const hasVisibleArrow = result && ((state.arrowVisibility.best && result.best?.uci) ||
      (state.arrowVisibility.second && result.second?.uci) ||
      (state.arrowVisibility.creative && result.creative?.uci));
    const editing = state.modal === "editor" && state.editor;
    const showArrows = hasVisibleArrow && (!editing || state.editor.preview);
    if (!overlay && showArrows) {
      board.insertAdjacentHTML("beforeend", arrowSvg());
      overlay = board.querySelector(".arrow-overlay");
    }
    if (overlay) overlay.innerHTML = showArrows ? arrowSvgContent() : "";
  }

  const bestMove = rootElement.querySelector("#best-move");
  if (bestMove) bestMove.textContent = result?.best?.uci ? moveSan(analysisFen(), result.best.uci) : "—";
  const bestEval = rootElement.querySelector("#best-eval");
  if (bestEval) bestEval.textContent = (result ? formatEvaluation(result.best, game.turn()) : "—") + " · Stockfish";
  const secondSlot = rootElement.querySelector("#second-slot");
  if (secondSlot) secondSlot.innerHTML = secondRecommendationMarkup();
  const creativeSlot = rootElement.querySelector("#creative-slot");
  if (creativeSlot) creativeSlot.innerHTML = creativeRecommendationMarkup();
  const depth = rootElement.querySelector("#analysis-depth");
  if (depth) depth.textContent = result
    ? "Снимок " + result.objectiveDepth + "/" + state.engineDepth
    : "Поиск " + state.currentSearchDepth + "/" + state.engineDepth;
  const searchStatus = rootElement.querySelector("#analysis-status");
  if (searchStatus) {
    searchStatus.textContent = state.backgroundPaused
      ? "Анализ приостановлен в фоне · сохранённый снимок " + (result?.objectiveDepth || 0) + "/" + state.engineDepth
      : state.finalResult
      ? state.finalResult.partial ? "Частичный результат · " + state.finalResult.objectiveDepth + "/" + state.engineDepth : "Анализ завершён · " + state.finalResult.objectiveDepth + "/" + state.engineDepth
      : result ? "Предварительно · " + result.objectiveDepth + "/" + state.engineDepth + " · поиск " + state.currentSearchDepth + "/" + state.engineDepth
        : state.analysisPaused ? "Анализ приостановлен" : "Идёт поиск · " + state.currentSearchDepth + "/" + state.engineDepth;
  }
  const candidateLines = rootElement.querySelector("#candidate-lines");
  if (candidateLines) candidateLines.innerHTML = renderCandidates();
  const analysisButton = rootElement.querySelector("[data-action='toggle-analysis']");
  if (analysisButton) {
    analysisButton.textContent = state.analysisPaused ? "Продолжить" :
      state.finalResult ? "Повторить анализ" : "Остановить анализ";
    analysisButton.setAttribute("aria-pressed", String(state.analysisPaused));
  }
  const editorStatus = rootElement.querySelector("#editor-preview-state");
  if (editorStatus && state.editor) editorStatus.textContent = state.editor.status || state.engineStatus;
  const editorError = rootElement.querySelector("#editor-error");
  if (editorError && state.editor) {
    editorError.textContent = state.editor.error || "";
    editorError.classList.toggle("hidden", !state.editor.error);
  }
}

function editorRights() {
  const rights = state.editor.rights;
  return '<div class="castling-options">' +
    [["K", "Белые 0-0"], ["Q", "Белые 0-0-0"], ["k", "Чёрные 0-0"], ["q", "Чёрные 0-0-0"]].map(([key, label]) =>
      '<label class="check-option"><input type="checkbox" data-right="' + key + '"' +
      (rights[key] ? " checked" : "") + "><span>" + label + "</span></label>"
    ).join("") + "</div>";
}

function editorPieceTray(color) {
  const editor = state.editor;
  const ids = color === "b"
    ? ["bk", "bq", "br", "bb", "bn", "bp"]
    : ["wk", "wq", "wr", "wb", "wn", "wp"];
  return '<div class="editor-piece-tray ' + (color === "b" ? "black-tray" : "white-tray") + '" aria-label="' +
    (color === "b" ? "Чёрные фигуры" : "Белые фигуры") + '">' + ids.map((id) =>
      '<button class="palette-piece' + (editor.tray && editor.tray.color + editor.tray.type === id ? " active" : "") +
      '" data-piece="' + id + '" title="' + id + '">' + pieceAt({ color: id[0], type: id[1] }) + "</button>"
    ).join("") + "</div>";
}

function editorMarkup() {
  const editor = state.editor;
  return '<div class="editor-screen"><header class="editor-topbar"><button class="icon-button" data-action="close-modal" aria-label="Назад">←</button>' +
    '<div><span class="brand-word">repsachess</span><span class="editor-title" id="editor-title">Редактор позиции</span></div>' +
    '<button class="primary-button editor-apply-top" data-action="analyze-position">Анализировать</button></header>' +
    '<main class="editor-main" role="dialog" aria-modal="true" aria-labelledby="editor-title"><section class="editor-board-column">' +
    editorPieceTray("b") + '<div class="editor-board-wrap">' + boardMarkup(null, { editing: true }) + "</div>" +
    editorPieceTray("w") + '<div class="editor-quick-tools">' +
    '<button class="palette-piece' + (editor.tray === "move" ? " active" : "") + '" data-piece="move" title="Переместить" aria-label="Переместить">↔</button>' +
    '<button class="palette-piece erase-tool' + (editor.tray === "erase" ? " active" : "") + '" data-piece="erase" title="Удалить" aria-label="Удалить">⌫</button>' +
    '<button class="palette-piece" data-action="editor-undo" title="Отменить" aria-label="Отменить">↶</button>' +
    '<button class="palette-piece" data-action="editor-redo" title="Повторить" aria-label="Повторить">↷</button>' +
    '<button class="subtle-button" data-action="editor-flip">Перевернуть</button>' +
    '<button class="subtle-button" data-action="editor-clear">Очистить</button>' +
    '<button class="subtle-button" data-action="editor-reset">Начальная позиция</button></div>' +
    '<div class="editor-preview-state" id="editor-preview-state" role="status">' + escapeHtml(editor.status || (editor.preview ? "Предпросмотр анализа включён." : "Предпросмотр анализа выключен.")) + "</div></section>" +
    '<aside class="editor-tools">' +
    '<div class="tool-section"><h3>Очередь хода</h3><div class="segmented">' +
    '<button data-turn="w" class="' + (editor.turn === "w" ? "active" : "") + '">Ход белых</button>' +
    '<button data-turn="b" class="' + (editor.turn === "b" ? "active" : "") + '">Ход чёрных</button></div>' +
    '<label class="check-option editor-preview-toggle"><input id="editor-preview-toggle" type="checkbox"' + (editor.preview ? " checked" : "") +
    '><span>Предпросмотр анализа</span></label></div>' +
    '<div class="tool-section"><h3>Рокировка</h3>' + editorRights() + "</div>" +
    '<div class="tool-section"><h3>Взятие на проходе</h3><input class="text-field" id="editor-ep" maxlength="2" placeholder="—" value="' +
    escapeHtml(editor.ep === "-" ? "" : editor.ep) + '"><p class="field-hint">Например, e3</p></div>' +
    '<div class="tool-section"><h3>FEN</h3><input class="text-field" id="editor-fen" value="' +
    escapeHtml(editor.fenDraft ?? positionFromEditor(editor.board, editor.turn, editor.rights, editor.ep, editor.halfmove, editor.fullmove)) + '">' +
    '<button class="subtle-button full-width" data-action="load-fen">Загрузить FEN</button>' +
    '<button class="subtle-button full-width" data-action="copy-fen">Копировать FEN</button></div>' +
    '<p id="editor-error" class="inline-error' + (editor.error ? "" : " hidden") + '" role="alert">' + escapeHtml(editor.error) + "</p>" +
    '<button class="primary-button full-width editor-apply-bottom" data-action="analyze-position">Применить позицию и открыть анализ</button></aside></main></div>';
}

function settingsMarkup() {
  return '<div class="modal-backdrop" data-dismiss="true"><section class="modal settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">' +
    '<div class="modal-heading"><div><p class="eyebrow">ДВИЖОК</p><h2 id="settings-title">Настройки анализа</h2></div>' +
    '<button class="icon-button" data-action="close-modal" aria-label="Закрыть">×</button></div>' +
    '<div class="setting-row"><div><strong>Stockfish Full</strong><span>Целевая глубина 40 ply</span></div></div>' +
    '<p class="field-hint">Прогресс отображается во время единого полного анализа позиции.</p>' +
    '<div class="setting-row"><div><strong>Допустимая потеря</strong><span>Максимальная разница от лучшего хода</span></div>' +
    '<output id="loss-value">' + (state.maxLoss / 100).toFixed(2) + "</output></div>" +
    '<input id="loss-control" type="range" min="0" max="50" step="5" value="' + state.maxLoss + '">' +
    '<p class="field-hint">Лимит меньше 0.50 пешки в равных и критических позициях.</p>' +
    '<div class="tool-section"><h3>Стрелки</h3>' +
    [["best", "Синий · лучший ход"], ["second", "Серый · второй ход"], ["creative", "Фиолетовый · творческий ход"]].map(([key, label]) =>
      '<label class="check-option"><input type="checkbox" data-arrow="' + key + '"' + (state.arrowVisibility[key] ? " checked" : "") +
      '><span>' + label + "</span></label>").join("") + "</div>" +
    '<button class="primary-button full-width" data-action="apply-settings">Сохранить настройки</button></section></div>';
}

function promotionMarkup() {
  return '<div class="modal-backdrop promotion-backdrop"><section class="modal promotion-modal" role="dialog" aria-modal="true">' +
    '<h2>Превращение пешки</h2><p>Выберите фигуру</p><div class="promotion-options">' +
    ["q", "r", "b", "n"].map((type) => '<button data-promotion="' + type + '">' +
      pieceAt({ color: state.pendingPromotion?.color || "w", type }) + "</button>").join("") +
    "</div></section></div>";
}

function modalMarkup() {
  if (state.pendingPromotion) return promotionMarkup();
  if (state.modal === "editor" && state.editor) return editorMarkup();
  if (state.modal === "settings") return settingsMarkup();
  return "";
}

function renderBoardOnly() {
  const existing = rootElement.querySelector(".board-column > .board-and-eval .board-grid");
  if (!existing) return render();
  const template = document.createElement("template");
  template.innerHTML = boardMarkup(currentGame());
  syncBoardGrid(existing, template.content.firstElementChild);
}

function syncEditorDom() {
  const editor = state.editor;
  const screen = rootElement.querySelector(".editor-screen");
  if (!editor || !screen) return false;
  const oldBoard = screen.querySelector(".editor-board");
  if (oldBoard) {
    const template = document.createElement("template");
    template.innerHTML = boardMarkup(null, { editing: true });
    syncBoardGrid(oldBoard, template.content.firstElementChild);
  }
  screen.querySelectorAll("[data-piece]").forEach((button) => {
    const value = button.dataset.piece;
    const active = editor.tray === value || (typeof editor.tray === "object" && editor.tray && editor.tray.color + editor.tray.type === value);
    button.classList.toggle("active", Boolean(active));
  });
  screen.querySelectorAll("[data-turn]").forEach((button) => button.classList.toggle("active", button.dataset.turn === editor.turn));
  screen.querySelectorAll("[data-right]").forEach((input) => { input.checked = Boolean(editor.rights[input.dataset.right]); });
  const epInput = screen.querySelector("#editor-ep");
  if (epInput && document.activeElement !== epInput) epInput.value = editor.ep || "";
  const fenInput = screen.querySelector("#editor-fen");
  if (fenInput && document.activeElement !== fenInput) fenInput.value = editor.fenDraft ?? editorFen();
  const preview = screen.querySelector("#editor-preview-toggle");
  if (preview) preview.checked = Boolean(editor.preview);
  const status = screen.querySelector("#editor-preview-state");
  if (status) status.textContent = editor.status || state.engineStatus;
  const error = screen.querySelector("#editor-error");
  if (error) {
    error.textContent = editor.error || "";
    error.classList.toggle("hidden", !editor.error);
  }
  return true;
}

function render() {
  if (state.dragSource) {
    state.renderDeferred = true;
    return;
  }
  state.renderDeferred = false;
  if (state.modal === "editor" && syncEditorDom()) return;
  const result = displayResult();
  applyDisplayedSnapshot(result);
  const game = currentGame();
  const turn = game.turn() === "w" ? "Ход белых" : "Ход чёрных";
  const height = result ? scoreToHeight(result.best) : 50;
  const sideToMove = game.turn();
  const evalText = result ? formatEvaluation(result.best, currentGame().turn()) : "—";
  const path = currentPath();
  const branches = state.current.children;
  const errorState = state.engineStatus.toLowerCase().includes("ошиб") || state.engineStatus.toLowerCase().includes("недост");

  const previousBoard = rootElement.querySelector(".board-grid");
  rootElement.innerHTML = [
    '<main class="app-shell">',
    '<header class="topbar"><a class="brand" href="' + APP_BASE_PATH + '" aria-label="repsachess — главная"><span class="brand-mark">r</span><span class="brand-word">repsachess</span><span class="brand-sub">АНАЛИЗ</span></a>',
    '<div class="top-actions"><span class="online-badge"><span class="status-led"></span>Локально</span>',
    '<button class="subtle-button header-button" data-action="open-editor">Создать позицию</button>',
    '<button class="icon-button flip-header" data-action="flip" aria-label="Перевернуть доску" title="Перевернуть доску">⇅</button>',
    '<button class="icon-button" data-action="toggle-menu" aria-label="Меню">⋮</button>',
    (state.menuOpen ? '<div class="menu-popover"><button data-action="open-editor">Редактор позиции</button><button data-action="open-settings">Настройки анализа</button><button data-action="import-fen">Ввести FEN</button><button data-action="reset-board">Начальная позиция</button><button data-action="install-app" class="' + (deferredInstallPrompt ? "" : "hidden") + '">Установить repsachess</button></div>' : ""),
    "</div></header>",
    '<section class="page-heading"><div><p class="eyebrow">repsachess · АНАЛИЗ</p><h1>Шахматный анализ</h1></div>',
    '<div class="session-chip"><span class="session-icon">◈</span><span>Позиция этого сеанса</span></div></section>',
    '<section class="workspace"><div class="board-column"><div class="board-toolbar"><div class="turn-indicator"><span class="turn-dot ' + (sideToMove === "w" ? "white-turn" : "black-turn") + '"></span><span>' + turn + '</span></div>',
    '<div class="engine-state ' + (errorState ? "error-state" : "") + '"><span class="pulse-dot"></span><span class="engine-state-text">' + escapeHtml(state.engineStatus) + "</span></div></div>",
    '<div class="analysis-status" id="analysis-status">' + (state.finalResult ? state.finalResult.partial ? "Частичный результат · " + state.finalResult.objectiveDepth + "/" + state.engineDepth : "Анализ завершён · " + state.finalResult.objectiveDepth + "/" + state.engineDepth : result ? "Предварительно · " + result.objectiveDepth + "/" + state.engineDepth + " · поиск " + state.currentSearchDepth + "/" + state.engineDepth : "Идёт поиск · " + state.currentSearchDepth + "/" + state.engineDepth) + "</div>",
    '<div class="board-and-eval"><div class="board-frame">' + boardMarkup(game) + '</div><div class="evaluation-column' + (state.flipped ? " board-flipped" : "") + '"><span class="eval-value" id="eval-value">' + escapeHtml(evalText) + '</span><span class="eval-state" id="eval-state">' + (result ? state.finalResult ? "Итог" : "Предварительно" : "Идёт анализ") + '</span>',
    '<div class="evaluation-bar' + (result ? "" : " eval-pending") + '" aria-label="' + (result ? "Оценка Stockfish" : "Идёт анализ Stockfish") + '"><div class="eval-white-fill eval-from-' + evaluationBarAnchor(state.flipped) + '" style="height:' + height + '%"></div><div class="eval-center"></div></div>',
    '<span class="eval-side-label eval-white-label">БЕЛЫЕ</span><span class="eval-side-label eval-black-label">ЧЁРНЫЕ</span></div></div>',
    '<div class="board-controls"><button data-action="first" title="Начало" aria-label="Начало">|◀</button><button data-action="back" title="Назад" aria-label="Назад">←</button>',
    '<span class="ply-counter">' + path.length + " / " + Math.max(path.length, countNodes(state.root) - 1) + '</span>',
    '<button data-action="forward" title="Вперёд" aria-label="Вперёд">→</button><button data-action="last" title="Последняя позиция" aria-label="Последняя позиция">▶|</button>',
    '<span class="control-divider"></span><button data-action="flip" title="Перевернуть" aria-label="Перевернуть">⇅</button>',
    '<button class="editor-control" data-action="open-editor"><span>＋</span> Редактор доски</button>',
    '<button class="fen-control" data-action="import-fen" title="Ввести FEN">FEN</button>',
    ('<button class="continuous-control" data-action="toggle-analysis">' +
      (state.analysisPaused ? "Продолжить" : state.finalResult ? "Повторить анализ" : "Остановить анализ") + '</button>'), '</div>',
    "</div>",
    '<aside class="analysis-column"><section class="recommendation-card"><div class="panel-heading"><div><p class="eyebrow">РЕКОМЕНДАЦИИ</p><h2>Подсказки</h2></div><button class="icon-button compact" data-action="open-settings" title="Настройки">⚙</button></div>',
    '<div class="recommendation-item best-item"><span class="recommendation-label"><span class="legend-dot blue-dot"></span>Лучший ход · Stockfish №1</span>',
    '<strong class="recommendation-move" id="best-move">' + escapeHtml(state.best ? moveSan(currentFen(), state.best.uci) : "—") + '</strong>',
    '<span class="recommendation-eval" id="best-eval">' + escapeHtml(formatEvaluation(state.best, currentGame().turn())) + " · Stockfish</span></div>",
    '<div id="second-slot">' + secondRecommendationMarkup() + "</div>",
    '<div id="creative-slot">' + creativeRecommendationMarkup() + "</div>",
    '<div class="recommendation-footer"><span>Сторона хода</span><strong>' + turn + "</strong></div></section>",
    '<section class="candidates-card"><div class="panel-heading"><div><p class="eyebrow">ВАРИАНТЫ</p><h2>Линии анализа</h2></div><span class="depth-tag" id="analysis-depth">' + (result ? "Снимок " + result.objectiveDepth + "/" + state.engineDepth : "Поиск " + state.currentSearchDepth + "/" + state.engineDepth) + "</span></div>",
    '<div id="candidate-lines">' + renderCandidates() + "</div>",
    '<div class="candidate-note">Творческие варианты проходят проверку оценки. Движок работает на устройстве.</div></section>',
    '<div class="privacy-note"><span class="privacy-icon">◉</span><span>Позиция и расчёт остаются на этом устройстве.</span></div></aside>',
    '<div class="history-panel"><div class="panel-heading"><div><p class="eyebrow">ПАРТИЯ</p><h2>Ходы и варианты</h2></div>',
    '<span class="history-count">' + (path.length ? path.length + " ходов" : "Новая позиция") + "</span></div>",
    '<div class="move-list">' + renderMoveHistory() + "</div>",
    (branches.length ? '<div class="variation-row"><span>Варианты</span>' + branches.map((node, index) =>
      '<button class="variation-chip' + (state.current === node ? " active" : "") + '" data-branch="' + index + '">' +
      escapeHtml(node.move?.san || "Ход") + "</button>"
    ).join("") + "</div>" : ""),
    "</div></section>",
    '<footer class="footer"><span>repsachess <span class="footer-separator">·</span> ' + engineName() + '</span><span>Помощник для разрешённого анализа</span></footer>',
    modalMarkup(),
    '<div id="toast" class="toast" role="status" aria-live="polite"></div>',
    "</main>"
  ].join("");
  const freshBoard = rootElement.querySelector(".board-grid");
  if (previousBoard && freshBoard) {
    syncBoardGrid(previousBoard, freshBoard);
    freshBoard.replaceWith(previousBoard);
  }
  attachHandlers();
}

function countNodes(node) {
  if (!node) return 1;
  return 1 + node.children.reduce((sum, child) => sum + countNodes(child), 0);
}

function renderThenAnalyze() {
  try {
    const positionId = prepareResultPosition(currentFen());
    const configKey = JSON.stringify(currentAnalysisConfig());
    if (state.finalResult?.positionId === positionId && state.finalResult.configKey === configKey) {
      render();
      return;
    }
  } catch (error) {
    state.resultPositionId = null;
    state.engineStatus = "Позиция не поддерживается движком";
    state.best = null;
    state.second = null;
    state.creative = null;
    state.candidates = [];
    state.analysisController = null;
    state.finalResult = null;
    render();
    showToast(error.message || "Позиция не поддерживается движком.");
    return;
  }
  state.engineStatus = "Анализ позиции…";
  render();
  analyzeCurrent();
}

function outcomeStatus(outcome) {
  if (outcome.type === "checkmate") return "Мат · победа " + (outcome.winner === "w" ? "белых" : "чёрных");
  if (outcome.type === "stalemate") return "Пат · ничья";
  if (outcome.reason === "insufficient-material") return "Ничья · недостаточно материала";
  if (outcome.reason === "seventy-five-move-rule") return "Ничья · правило 75 ходов";
  if (outcome.reason === "fivefold-repetition") return "Ничья · пятикратное повторение";
  if (outcome.reason === "fifty-move-rule") return "Можно заявить ничью · правило 50 ходов";
  if (outcome.reason === "threefold-repetition") return "Можно заявить ничью · троекратное повторение";
  return "Партия завершена";
}

function analyzeCurrent() {
  const analysisId = ++state.analysisId;
  engine.stop();
  state.analysisPaused = false;
  state.backgroundPaused = false;
  let fen;
  let positionId;
  let game;
  try {
    game = validatePositionFen(currentFen());
    fen = game.fen();
    positionId = prepareResultPosition(fen);
  } catch (error) {
    engine.stop();
    state.resultPositionId = null;
    state.analysisController = null;
    state.finalResult = null;
    state.latestCompleteSnapshot = null;
    state.candidates = [];
    state.analysisProgressDepth = 0;
    state.currentSearchDepth = 0;
    state.best = null;
    state.second = null;
    state.creative = null;
    state.engineStatus = "Позиция не поддерживается движком";
    renderEngineViews();
    showToast(error.message || "Позиция не поддерживается движком.");
    return;
  }
  const config = currentAnalysisConfig();
  const configKey = JSON.stringify(config);
  if (state.latestCompleteSnapshot && state.latestCompleteSnapshot.configKey !== configKey) {
    state.latestCompleteSnapshot = null;
    state.finalResult = null;
    applyDisplayedSnapshot(null);
  }
  state.finalResult = null;
  applyDisplayedSnapshot(state.latestCompleteSnapshot?.positionId === positionId ? state.latestCompleteSnapshot : null);
  state.objectiveBest = state.best;
  state.objectiveSecond = state.second;
  state.analysisProgressDepth = state.latestCompleteSnapshot?.objectiveDepth || 0;
  state.liveObjectiveDepth = 0;
  state.currentSearchDepth = 0;
  state.analysisController = new AnalysisController({
    analysisId,
    fen,
    config,
    targetDepth: state.engineDepth
  });
  state.analysisController.setStatus("loading");
  resumeSnapshotIntoController(state.analysisController, positionId);
  const isCurrentAnalysis = () => {
    if (state.analysisId !== analysisId) return false;
    try { return canonicalPositionId(currentFen()) === positionId; } catch { return false; }
  };
  const path = currentPath();
  const historyNodes = path.length ? [state.root, ...path.slice(0, -1)] : [];
  const outcome = getPositionOutcome(game, historyNodes.map((node) => node.fen));
  if (outcome && outcome.type !== "claimable-draw") {
    engine.stop();
    state.latestCompleteSnapshot = null;
    state.finalResult = null;
    state.resultPositionId = positionId;
    state.candidates = [];
    state.best = null;
    state.second = null;
    state.creative = null;
    state.finalResult = null;
    state.engineStatus = outcomeStatus(outcome);
    renderEngineViews();
    return;
  }

  const isCheck = game.isCheck();
  const claimNotice = outcome ? outcomeStatus(outcome) + " · " : "";
  state.engineStatus = claimNotice + (isCheck ? "Шах · " : "") +
    (state.latestCompleteSnapshot ? "Предварительно · последний снимок " + state.latestCompleteSnapshot.objectiveDepth + "/" + state.engineDepth + " · поиск 0/" + state.engineDepth
      : "Идёт поиск · глубина 0/" + state.engineDepth) + " · " + engineName();
  const fail = (message) => {
    if (!isCurrentAnalysis()) return;
    state.analysisController?.fail(message || "Stockfish не смог проанализировать позицию.");
    state.engineStatus = "Ошибка движка";
    renderEngineViews();
    showToast(message || "Stockfish не смог проанализировать позицию.");
  };
  const runDeepCandidatePass = () => {
    if (!isCurrentAnalysis()) return;
    const expectedPvs = Math.min(candidateCountForProfile(), game.moves().length || 1);
    state.engineStatus = claimNotice + "Идёт поиск · глубина " + state.currentSearchDepth + "/" + state.engineDepth + " · " + engineName();
    renderEngineViews();
    engine.requestAnalysis({
      fen,
      multipv: expectedPvs,
      depth: state.engineDepth,
      onUpdate: (lines) => {
        if (!isCurrentAnalysis()) return;
        const accepted = acceptCandidateSnapshot(lines, fen, expectedPvs);
        const previousDepth = state.currentSearchDepth;
        const reportedDepth = Math.max(0, ...lines.map((line) => Number(line.depth) || 0));
        state.analysisController?.reportObjectiveProgress(reportedDepth);
        state.currentSearchDepth = Math.max(state.currentSearchDepth, reportedDepth);
        if (accepted || state.currentSearchDepth > previousDepth) {
          const snapshotDepth = state.latestCompleteSnapshot?.objectiveDepth;
          state.engineStatus = snapshotDepth
            ? claimNotice + "Предварительно · полный снимок " + snapshotDepth + "/" + state.engineDepth + " · поиск " + state.currentSearchDepth + "/" + state.engineDepth + " · " + engineName()
            : claimNotice + "Идёт поиск · глубина " + state.currentSearchDepth + "/" + state.engineDepth + " · " + engineName();
          renderEngineViews();
        }
      },
      onComplete: (lines) => {
        if (!isCurrentAnalysis()) return;
        if (!acceptCandidateSnapshot(lines, fen, expectedPvs) || !publishFinalResult()) {
          const reached = state.analysisController?.objectiveDepth || 0;
          state.analysisController?.fail("Полный MultiPV на целевой глубине 40 ply не подтверждён (получено " + reached + ").");
          state.engineStatus = claimNotice + "Итоговый снимок не подтверждён · показан последний полный снимок";
          renderEngineViews();
          return;
        }
        state.engineStatus = claimNotice + (isCheck ? "Шах · глубина " : "Готово · глубина ") +
          state.finalResult.objectiveDepth + " · " + engineName();
        renderEngineViews();
      },
      onError: fail
    });
  };
  runDeepCandidatePass();
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 2800);
}

function openEditor() {
  engine.stop();
  state.analysisId += 1;
  const game = currentGame();
  const fields = currentFen().split(" ");
  const rightsString = fields[2] || "-";
  state.editor = {
    board: cloneBoard(game.board()),
    turn: game.turn(),
    rights: {
      K: rightsString.includes("K"),
      Q: rightsString.includes("Q"),
      k: rightsString.includes("k"),
      q: rightsString.includes("q")
    },
    ep: fields[3] && fields[3] !== "-" ? fields[3] : "",
    halfmove: Number(fields[4] || 0),
    fullmove: Number(fields[5] || 1),
    tray: null,
    source: null,
    fenDraft: null,
    error: "",
    undo: [],
    redo: [],
    preview: true,
    previewId: 0,
    status: "Предпросмотр анализа включён."
  };
  state.modal = "editor";
  state.menuOpen = false;
  render();
  scheduleEditorPreview();
}

function editorFen() {
  const ep = state.editor.ep?.trim() || "-";
  return positionFromEditor(state.editor.board, state.editor.turn, state.editor.rights, ep, state.editor.halfmove, state.editor.fullmove);
}

function syncEditorFenField() {
  if (!state.editor) return;
  const field = rootElement.querySelector("#editor-fen");
  if (field && document.activeElement !== field) field.value = editorFen();
}

function scheduleEditorPreview(delay = 280) {
  const editor = state.editor;
  if (!editor || state.modal !== "editor") return;
  clearTimeout(editorPreviewTimer);
  const previewId = ++editor.previewId;
  engine.stop();
  if (!editor.preview) {
    editor.status = "Предпросмотр анализа выключен.";
    renderEngineViews();
    return;
  }

  let fen;
  let positionId;
  try {
    fen = validatePositionFen(editorFen()).fen();
    validateCastling(fen);
    positionId = prepareResultPosition(fen);
  } catch (error) {
    state.resultPositionId = null;
    state.analysisController = null;
    state.finalResult = null;
    state.candidates = [];
    state.best = null;
    state.second = null;
    state.creative = null;
    state.objectiveBest = null;
    state.objectiveSecond = null;
    editor.error = error.message || "Сначала исправьте позицию.";
    editor.status = "Анализ приостановлен: позиция некорректна.";
    renderEngineViews();
    return;
  }
  const config = { profile: state.engineProfile, depth: state.engineDepth, maxLoss: state.maxLoss, engine: engine.profile };
  const configKey = JSON.stringify(config);
  if (state.finalResult?.positionId === positionId && state.finalResult.configKey === configKey) {
    editor.error = "";
    editor.status = "Предпросмотр · используется завершённый анализ этой позиции.";
    renderEngineViews();
    return;
  }
  const analysisId = ++state.analysisId;
  if (state.latestCompleteSnapshot && state.latestCompleteSnapshot.configKey !== configKey) {
    state.latestCompleteSnapshot = null;
    applyDisplayedSnapshot(null);
  }
  state.analysisController = new AnalysisController({
    analysisId,
    fen,
    config,
    targetDepth: state.engineDepth
  });
  state.analysisController.setStatus("loading");
  resumeSnapshotIntoController(state.analysisController, positionId);
  state.finalResult = null;
  applyDisplayedSnapshot(state.latestCompleteSnapshot?.positionId === positionId ? state.latestCompleteSnapshot : null);
  state.liveObjectiveDepth = 0;
  state.currentSearchDepth = 0;
  const outcome = getPositionOutcome(new Chess(fen));
  if (outcome && outcome.type !== "claimable-draw") {
    state.latestCompleteSnapshot = null;
    state.finalResult = null;
    state.candidates = [];
    state.best = null;
    state.second = null;
    state.creative = null;
    editor.error = "";
    editor.status = outcomeStatus(outcome) + " · анализ не требуется.";
    renderEngineViews();
    return;
  }
  editor.error = "";
  editor.status = "Ожидаем стабильную позицию…";
  renderEngineViews();
  editorPreviewTimer = setTimeout(() => {
    const activeEditor = state.editor;
    const isCurrent = () => state.analysisId === analysisId && state.modal === "editor" && state.editor === activeEditor &&
      activeEditor?.previewId === previewId && activeEditor.preview &&
      (() => { try { return canonicalPositionId(editorFen()) === positionId; } catch { return false; } })();
    if (!isCurrent()) return;
    const onError = (message) => {
      if (!isCurrent()) return;
      state.analysisController?.fail(message || "Stockfish не смог проанализировать позицию.");
      activeEditor.status = "Ошибка Stockfish";
      state.engineStatus = "Ошибка движка";
      renderEngineViews();
      showToast(message || "Stockfish не смог проанализировать позицию.");
    };
    activeEditor.status = "Основной анализ · целевая глубина " + state.engineDepth;
    const candidatePvs = Math.min(candidateCountForProfile(), legalMoveCount(fen) || 1);
    engine.requestAnalysis({
      fen,
      multipv: candidatePvs,
      depth: state.engineDepth,
      onUpdate: (lines) => {
        if (!isCurrent()) return;
        const accepted = acceptCandidateSnapshot(lines, fen, candidatePvs);
        const previousDepth = state.currentSearchDepth;
        const reportedDepth = Math.max(0, ...lines.map((line) => Number(line.depth) || 0));
        state.analysisController?.reportObjectiveProgress(reportedDepth);
        state.currentSearchDepth = Math.max(state.currentSearchDepth, reportedDepth);
        if (accepted || state.currentSearchDepth > previousDepth) {
          activeEditor.status = state.latestCompleteSnapshot
            ? "Предварительно · полный снимок " + state.latestCompleteSnapshot.objectiveDepth + "/" + state.engineDepth + " · поиск " + state.currentSearchDepth + "/" + state.engineDepth
            : "Идёт поиск · глубина " + state.currentSearchDepth + "/" + state.engineDepth;
          state.engineStatus = activeEditor.status;
          renderEngineViews();
        }
      },
      onComplete: (lines) => {
        if (!isCurrent()) return;
        if (!acceptCandidateSnapshot(lines, fen, candidatePvs) || !publishFinalResult()) {
          state.analysisController?.fail("Полный MultiPV на целевой глубине 40 ply не подтверждён.");
          activeEditor.status = "Итоговый снимок не подтверждён · показан последний полный снимок";
          renderEngineViews();
          return;
        }
        activeEditor.status = state.finalResult.partial
          ? "Частичный снимок Stockfish · " + state.finalResult.objectiveDepth + "/" + state.engineDepth + " ply"
          : "Готово · объективная глубина " + state.finalResult.objectiveDepth + " ply";
        renderEngineViews();
      },
      onError
    });
  }, delay);
}

function loadEditorFen(value) {
  state.editor.fenDraft = value;
  try {
    const game = validatePositionFen(value.trim());
    validateCastling(game.fen());
    rememberEditorChange(state.editor);
    const fields = game.fen().split(" ");
    const rights = fields[2] || "-";
    state.editor.board = cloneBoard(game.board());
    state.editor.turn = game.turn();
    state.editor.rights = {
      K: rights.includes("K"), Q: rights.includes("Q"),
      k: rights.includes("k"), q: rights.includes("q")
    };
    state.editor.ep = fields[3] === "-" ? "" : fields[3];
    state.editor.halfmove = Number(fields[4] || 0);
    state.editor.fullmove = Number(fields[5] || 1);
    state.editor.fenDraft = game.fen();
    state.editor.error = "";
    state.editor.status = "FEN загружен.";
    render();
    scheduleEditorPreview();
  } catch (error) {
    state.editor.error = error.message || "Некорректная FEN-позиция.";
    render();
  }
}

function validateCastling(fen) {
  const fields = fen.split(" ");
  const rights = fields[2] || "-";
  if (rights === "-") return;
  const game = new Chess(fields.slice(0, 4).concat(["0", "1"]).join(" "));
  const squares = {
    K: game.get("e1")?.type === "k" && game.get("e1")?.color === "w" && game.get("h1")?.type === "r" && game.get("h1")?.color === "w",
    Q: game.get("e1")?.type === "k" && game.get("e1")?.color === "w" && game.get("a1")?.type === "r" && game.get("a1")?.color === "w",
    k: game.get("e8")?.type === "k" && game.get("e8")?.color === "b" && game.get("h8")?.type === "r" && game.get("h8")?.color === "b",
    q: game.get("e8")?.type === "k" && game.get("e8")?.color === "b" && game.get("a8")?.type === "r" && game.get("a8")?.color === "b"
  };
  if ([...rights].some((right) => !squares[right])) {
    throw new Error("Право рокировки требует короля и ладью на исходных клетках.");
  }
}

function applyEditorPosition() {
  const fen = editorFen();
  try {
    validateCastling(fen);
    const game = validatePositionFen(fen);
    state.root = createNode(game.fen());
    state.current = state.root;
    state.modal = null;
    clearTimeout(editorPreviewTimer);
    editorPreviewTimer = null;
    state.editor = null;
    state.selectedSquare = null;
    renderThenAnalyze();
  } catch (error) {
    state.editor.error = error.message || "Не удалось проверить эту позицию.";
    render();
  }
}

function addMove(from, to, promotion = "q") {
  const game = currentGame();
  const legal = game.moves({ square: from, verbose: true }).filter((move) => move.to === to);
  if (!legal.length) {
    const target = game.get(to);
    if (target?.color === game.turn()) {
      state.selectedSquare = to;
      render();
    } else {
      state.selectedSquare = null;
      render();
      showToast("Нелегальный ход.");
    }
    return;
  }
  const needsPromotion = legal.some((move) => move.promotion);
  if (needsPromotion && promotion === null) {
    state.pendingPromotion = { from, to, color: game.turn() };
    render();
    return;
  }

  const move = game.move({
    from,
    to,
    ...(needsPromotion ? { promotion } : {})
  });
  if (!move) return;

  let child = state.current.children.find((node) => node.move?.san === move.san);
  if (!child) {
    child = createNode(game.fen(), state.current, move);
    state.current.children.push(child);
  }
  state.current = child;
  state.selectedSquare = null;
  state.pendingPromotion = null;
  renderThenAnalyze();
}

function handleNormalSquare(square) {
  const game = currentGame();
  if (!state.selectedSquare) {
    const piece = game.get(square);
    if (!piece || piece.color !== game.turn()) return;
    state.selectedSquare = square;
    renderBoardOnly();
    return;
  }
  if (state.selectedSquare === square) {
    state.selectedSquare = null;
    renderBoardOnly();
    return;
  }
  addMove(state.selectedSquare, square, null);
}

function handleEditorSquare(square) {
  const file = square.charCodeAt(0) - 97;
  const row = 8 - Number(square[1]);
  const editor = state.editor;

  if (editor.tray === "erase") {
    if (eraseEditorPiece(editor, square)) {
      editor.status = "Позиция изменена.";
      render();
      scheduleEditorPreview();
    }
    return;
  }

  if (editor.tray && editor.tray !== "move") {
    if (placeEditorPiece(editor, square, editor.tray)) {
      editor.status = "Позиция изменена.";
      render();
      scheduleEditorPreview();
    }
    return;
  }

  if (editor.source) {
    if (editor.source === square) {
      editor.source = null;
      render();
    } else {
      if (moveEditorPiece(editor, editor.source, square)) {
        editor.status = "Позиция изменена.";
        render();
        scheduleEditorPreview();
      }
    }
    return;
  }

  if (editor.board[row][file]) {
    editor.source = square;
    render();
  }
}

function finishSquareDrag(from, to) {
  state.dragSource = null;
  if (!from || !to || from === to) return false;
  if (state.modal === "editor") {
    state.editor.tray = "move";
    state.editor.source = from;
    handleEditorSquare(to);
  } else {
    addMove(from, to, null);
  }
  state.suppressNextClick = true;
  setTimeout(() => { state.suppressNextClick = false; }, 250);
  return true;
}

function flushDeferredRender() {
  if (!state.dragSource && state.renderDeferred) render();
}

function navigateTo(node) {
  if (!node) return;
  state.current = node;
  state.selectedSquare = null;
  renderThenAnalyze();
}

function moveToEnd(node) {
  let cursor = node;
  while (cursor.children.length) cursor = cursor.children[0];
  return cursor;
}

function handleAction(action) {
  if (action === "toggle-analysis") return toggleAnalysisPause();
  if (action === "open-editor") return openEditor();
  if (action === "close-modal") {
    const resumeAnalysis = state.modal === "editor" || state.modal === "settings";
    state.modal = null;
    state.editor = null;
    return resumeAnalysis ? renderThenAnalyze() : render();
  }
  if (action === "toggle-menu") {
    state.menuOpen = !state.menuOpen;
    return render();
  }
  if (action === "flip") {
    state.flipped = !state.flipped;
    return render();
  }
  if (action === "open-settings") {
    engine.stop();
    state.analysisId += 1;
    state.menuOpen = false;
    state.modal = "settings";
    return render();
  }
  if (action === "apply-settings") {
    state.engineProfile = document.querySelector("#engine-profile")?.value || state.engineProfile;
    state.engineDepth = Number(document.querySelector("#depth-control")?.value || state.engineDepth);
    state.maxLoss = Number(document.querySelector("#loss-control")?.value || state.maxLoss);
    state.modal = null;
    renderThenAnalyze();
    return;
  }
  if (action === "editor-flip") {
    state.flipped = !state.flipped;
    return render();
  }
  if (action === "editor-undo" || action === "editor-redo") {
    if (restoreEditorHistory(state.editor, action === "editor-undo" ? "undo" : "redo")) {
      render();
      scheduleEditorPreview();
    }
    return;
  }
  if (action === "editor-clear") {
    rememberEditorChange(state.editor);
    state.editor.board = Array.from({ length: 8 }, () => Array(8).fill(null));
    state.editor.rights = { K: false, Q: false, k: false, q: false };
    state.editor.ep = "";
    state.editor.halfmove = 0;
    state.editor.fullmove = 1;
    state.editor.source = null;
    state.editor.fenDraft = null;
    state.editor.error = "";
    const result = render();
    scheduleEditorPreview();
    return result;
  }
  if (action === "editor-reset") {
    rememberEditorChange(state.editor);
    state.editor.board = cloneBoard(new Chess(START_FEN).board());
    state.editor.turn = "w";
    state.editor.rights = { K: true, Q: true, k: true, q: true };
    state.editor.ep = "";
    state.editor.halfmove = 0;
    state.editor.fullmove = 1;
    state.editor.source = null;
    state.editor.fenDraft = null;
    state.editor.error = "";
    const result = render();
    scheduleEditorPreview();
    return result;
  }
  if (action === "analyze-position") return applyEditorPosition();
  if (action === "load-fen") {
    return loadEditorFen(document.querySelector("#editor-fen")?.value || "");
  }
  if (action === "copy-fen") {
    const fen = editorFen();
    if (!navigator.clipboard?.writeText) return showToast("Буфер обмена недоступен в этом браузере.");
    navigator.clipboard.writeText(fen).then(() => showToast("FEN скопирован."))
      .catch(() => showToast("Не удалось скопировать FEN."));
    return;
  }
  if (action === "reset-board") {
    state.menuOpen = false;
    state.root = createNode(START_FEN);
    state.current = state.root;
    state.selectedSquare = null;
    return renderThenAnalyze();
  }
  if (action === "import-fen") {
    state.menuOpen = false;
    openEditor();
    return;
  }
  if (action === "first") return navigateTo(state.root);
  if (action === "back") return navigateTo(state.current.parent || state.current);
  if (action === "forward") return navigateTo(state.current.children[0] || state.current);
  if (action === "last") return navigateTo(moveToEnd(state.current));
  if (action === "install-app") {
    deferredInstallPrompt?.prompt();
    deferredInstallPrompt = null;
    return render();
  }
}

function attachHandlers() {
  rootElement.querySelectorAll("[data-action]").forEach((button) => {
    button.addEventListener("click", () => handleAction(button.dataset.action));
  });

  rootElement.querySelectorAll(".square").forEach((cell) => {
    if (boundSquares.has(cell)) return;
    boundSquares.add(cell);
    cell.addEventListener("click", () => {
      if (state.suppressNextClick) {
        state.suppressNextClick = false;
        return;
      }
      if (state.modal === "editor") handleEditorSquare(cell.dataset.square);
      else handleNormalSquare(cell.dataset.square);
    });
    cell.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !cell.querySelector(".piece") || !event.target.closest(".piece")) return;
      state.dragSource = cell.dataset.square;
      try { cell.setPointerCapture(event.pointerId); } catch { /* Pointer capture is optional. */ }
    });
    cell.addEventListener("pointerup", (event) => {
      const from = state.dragSource;
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest(".square");
      state.dragSource = null;
      if (from && target?.dataset.square && from !== target.dataset.square) {
        finishSquareDrag(from, target.dataset.square);
        event.preventDefault();
        flushDeferredRender();
      } else {
        setTimeout(flushDeferredRender, 0);
      }
    });
    cell.addEventListener("pointercancel", () => { state.dragSource = null; flushDeferredRender(); });
    cell.addEventListener("lostpointercapture", () => {
      if (state.dragSource === cell.dataset.square) {
        state.dragSource = null;
        flushDeferredRender();
      }
    });
  });

  rootElement.querySelectorAll("[data-node-ply]").forEach((button) => {
    button.addEventListener("click", () => {
      const targetPly = Number(button.dataset.nodePly);
      const target = currentPath().find((node) => node.ply === targetPly);
      navigateTo(target);
    });
  });

  rootElement.querySelectorAll("[data-branch]").forEach((button) => {
    button.addEventListener("click", () => {
      navigateTo(state.current.children[Number(button.dataset.branch)]);
    });
  });

  rootElement.querySelectorAll("[data-piece]").forEach((button) => {
    button.addEventListener("click", () => {
      const value = button.dataset.piece;
      state.editor.tray = value === "erase"
        ? "erase"
        : value === "move" ? "move" : { color: value[0], type: value[1] };
      state.editor.source = null;
      render();
    });
  });

  rootElement.querySelectorAll("[data-turn]").forEach((button) => {
    button.addEventListener("click", () => {
      if (!setEditorTurn(state.editor, button.dataset.turn)) return;
      state.editor.status = "Очередь хода изменена.";
      syncEditorFenField();
      render();
      scheduleEditorPreview();
    });
  });

  rootElement.querySelectorAll("[data-right]").forEach((input) => {
    input.addEventListener("change", () => {
      rememberEditorChange(state.editor);
      state.editor.rights[input.dataset.right] = input.checked;
      state.editor.fenDraft = null;
      state.editor.status = "Права рокировки изменены.";
      syncEditorFenField();
      scheduleEditorPreview();
    });
  });

  rootElement.querySelectorAll("[data-arrow]").forEach((input) => {
    input.addEventListener("change", () => {
      state.arrowVisibility[input.dataset.arrow] = input.checked;
      renderEngineViews();
    });
  });

  rootElement.querySelectorAll("[data-promotion]").forEach((button) => {
    button.addEventListener("click", () => {
      const move = state.pendingPromotion;
      if (!move) return;
      state.pendingPromotion = null;
      addMove(move.from, move.to, button.dataset.promotion);
    });
  });

  const epInput = rootElement.querySelector("#editor-ep");
  epInput?.addEventListener("focus", () => {
    if (!state.editor.epInputSnapshotTaken) {
      rememberEditorChange(state.editor);
      state.editor.epInputSnapshotTaken = true;
    }
  });
  epInput?.addEventListener("input", () => {
    state.editor.ep = epInput.value.trim();
    state.editor.fenDraft = null;
    syncEditorFenField();
    scheduleEditorPreview();
  });
  epInput?.addEventListener("change", () => { state.editor.epInputSnapshotTaken = false; });
  epInput?.addEventListener("blur", () => { state.editor.epInputSnapshotTaken = false; });
  const fenInput = rootElement.querySelector("#editor-fen");
  fenInput?.addEventListener("input", () => {
    state.editor.fenDraft = fenInput.value;
  });
  const previewInput = rootElement.querySelector("#editor-preview-toggle");
  previewInput?.addEventListener("change", () => {
    state.editor.preview = previewInput.checked;
    state.editor.status = previewInput.checked ? "Предпросмотр анализа включён." : "Предпросмотр анализа выключен.";
    scheduleEditorPreview(0);
  });

  const loss = rootElement.querySelector("#loss-control");
  loss?.addEventListener("input", () => {
    const formatted = (Number(loss.value) / 100).toFixed(2);
    rootElement.querySelector("#loss-value").value = formatted;
    rootElement.querySelector("#loss-value").textContent = formatted;
  });

  rootElement.querySelector(".modal-backdrop[data-dismiss='true']")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) {
      const resumeAnalysis = state.modal === "editor" || state.modal === "settings";
      state.modal = null;
      state.editor = null;
      if (resumeAnalysis) renderThenAnalyze();
      else render();
    }
  });
}

function registerPwa() {
  if ("serviceWorker" in navigator) {
    if (import.meta.env.PROD && location.protocol !== "file:") {
      navigator.serviceWorker.register(APP_BASE_PATH + "sw.js").catch(() => {
        state.engineStatus = "Офлайн-кэш недоступен";
      });
    } else if (import.meta.env.DEV) {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        registrations.forEach((registration) => registration.unregister());
      });
    }
  }
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (state.menuOpen) render();
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    showToast("repsachess установлен.");
  });
}

function installKeyboardNavigation() {
  window.addEventListener("keydown", (event) => {
    if (state.modal || event.target instanceof HTMLInputElement) return;
    if (event.key === "ArrowLeft") navigateTo(state.current.parent || state.current);
    if (event.key === "ArrowRight") navigateTo(state.current.children[0] || state.current);
  });
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    clearTimeout(editorPreviewTimer);
    if (!state.finalResult && state.analysisController) {
      engine.stop();
      state.analysisId += 1;
      state.backgroundPaused = true;
      state.engineStatus = state.latestCompleteSnapshot
        ? "Пауза в фоне · сохранён полный снимок " + state.latestCompleteSnapshot.objectiveDepth + "/" + state.engineDepth
        : "Пауза в фоне · полного снимка пока нет";
      renderEngineViews();
    }
    return;
  }
  if (state.analysisPaused) return;
  if (state.backgroundPaused) {
    state.backgroundPaused = false;
    if (state.modal === "editor") scheduleEditorPreview(0);
    else analyzeCurrent();
    return;
  }
  if (state.finalResult?.positionId === (() => { try { return canonicalPositionId(currentFen()); } catch { return null; } })()) {
    renderEngineViews();
    return;
  }
  if (state.modal === "editor") scheduleEditorPreview(0);
  else analyzeCurrent();
});

state.root = createNode(START_FEN);
state.current = state.root;
render();
registerPwa();
installKeyboardNavigation();
engine.start();
analyzeCurrent();
~~~~~

## src/style.css

~~~~~text
:root {
  color-scheme: dark;
  font-family: Inter, "Segoe UI", sans-serif;
  font-synthesis: none;
  text-rendering: optimizeLegibility;
  --bg: #15171c;
  --panel: #20232a;
  --panel-raised: #262a32;
  --panel-soft: #1b1e24;
  --line: #ffffff14;
  --text: #eceef2;
  --muted: #a0a6b0;
  --quiet: #737b87;
  --blue: #4ba5ff;
  --gray: #c4cbd0;
  --violet: #b487ff;
}

* { box-sizing: border-box; }
html, body, #app { min-width: 320px; min-height: 100%; margin: 0; }
body { background: var(--bg); color: var(--text); }
button, input, select { font: inherit; }
button { color: inherit; }
.hidden { display: none !important; }
.app-shell { width: min(1360px, 100%); margin: 0 auto; padding: env(safe-area-inset-top) 28px calc(18px + env(safe-area-inset-bottom)); }
.topbar { height: 58px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--line); }
.brand { display: flex; align-items: center; gap: 9px; color: var(--text); text-decoration: none; }
.brand-mark { width: 30px; height: 30px; display: grid; place-items: center; border-radius: 9px; background: #e8ebf0; color: #20232a; font-size: 21px; font-weight: 800; }
.brand-word { font-size: 15px; font-weight: 750; letter-spacing: -.4px; }
.brand-sub { margin-left: 3px; color: var(--quiet); font: 9px ui-monospace, monospace; letter-spacing: 1.4px; }
.top-actions { position: relative; display: flex; align-items: center; gap: 8px; }
.online-badge { display: inline-flex; align-items: center; gap: 7px; padding: 7px 10px; border: 1px solid var(--line); border-radius: 18px; color: var(--muted); font-size: 11px; }
.status-led, .pulse-dot { width: 7px; height: 7px; display: inline-block; flex: 0 0 auto; border-radius: 50%; background: #8dbfff; }
.subtle-button, .icon-button { min-height: 40px; border: 1px solid var(--line); border-radius: 9px; background: var(--panel); cursor: pointer; }
.subtle-button:hover, .icon-button:hover, .board-controls button:hover { border-color: #667487; background: var(--panel-raised); }
.header-button { padding: 0 12px; color: var(--text); font-size: 11px; }
.icon-button { width: 42px; display: grid; place-items: center; color: var(--muted); font-size: 17px; }
.icon-button.compact { width: 38px; min-height: 38px; }
.menu-popover { position: absolute; z-index: 20; top: 46px; right: 0; width: 220px; padding: 6px; border: 1px solid #ffffff20; border-radius: 11px; background: var(--panel-raised); box-shadow: 0 18px 48px #0008; }
.menu-popover button { width: 100%; min-height: 42px; padding: 8px 10px; border: 0; border-radius: 7px; background: transparent; color: var(--text); text-align: left; cursor: pointer; font-size: 12px; }
.menu-popover button:hover { background: #ffffff0d; }
.page-heading { display: flex; justify-content: space-between; align-items: center; min-height: 52px; padding: 8px 0; }
.page-heading .eyebrow, .eyebrow { margin: 0 0 3px; color: var(--quiet); font: 10px ui-monospace, monospace; letter-spacing: 1.3px; }
.page-heading h1 { margin: 0; font-size: 20px; font-weight: 650; letter-spacing: -.5px; }
.session-chip { display: flex; align-items: center; gap: 7px; color: var(--muted); font-size: 11px; }
.session-icon { color: var(--blue); }
.workspace { display: grid; grid-template-columns: minmax(0, 1fr) 310px; grid-template-areas: "board analysis" "history analysis"; gap: 20px; align-items: start; }
.board-column, .analysis-column { min-width: 0; }
.board-column { grid-area: board; }
.analysis-column { grid-area: analysis; }
.history-panel { grid-area: history; }
.board-toolbar { min-height: 34px; display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 8px; }
.turn-indicator { display: flex; align-items: center; gap: 8px; color: var(--text); font-size: 12px; font-weight: 600; }
.turn-dot { width: 10px; height: 10px; border: 1px solid #aeb5bf; border-radius: 50%; }
.white-turn { background: #e4e6ea; }
.black-turn { background: #383d46; }
.engine-state { display: flex; align-items: center; gap: 7px; overflow: hidden; color: var(--muted); font: 11px ui-monospace, monospace; text-overflow: ellipsis; white-space: nowrap; }
.engine-state .pulse-dot { width: 6px; height: 6px; background: #8e9ba9; }
.error-state { color: #f0a29b; }
.error-state .pulse-dot { background: #ef8175; }
.board-and-eval { display: grid; grid-template-columns: minmax(0, 1fr) 30px; gap: 10px; align-items: stretch; }
.board-frame { width: min(100%, calc(100dvh - 255px), 690px); min-width: 0; justify-self: center; padding: 4px; border: 1px solid #ffffff1c; border-radius: 10px; background: var(--panel-soft); }
.board-grid { position: relative; display: grid; grid-template: repeat(8, 1fr) / repeat(8, 1fr); width: 100%; aspect-ratio: 1; overflow: hidden; border-radius: 5px; touch-action: none; }
.square { position: relative; display: grid; place-items: center; min-width: 0; min-height: 0; padding: 0; border: 0; border-radius: 0; cursor: pointer; user-select: none; -webkit-user-select: none; }
.light-square { background: #d4d9e2; }
.dark-square { background: #828d9e; }
.square.last-square::after, .square.selected-square::after { position: absolute; inset: 0; z-index: 0; content: ""; pointer-events: none; }
.square.last-square::after { background: #f5d87566; }
.square.selected-square::after { background: #64aaff5c; box-shadow: inset 0 0 0 2px #b5d8ff; }
.square.check-square { box-shadow: inset 0 0 0 3px #e6535b; }
.square:hover { filter: brightness(1.055); }
.piece { position: relative; z-index: 3; display: block; width: 88%; height: 88%; font-size: 0; touch-action: none; }
.piece-svg { display: block; width: 100%; height: 100%; overflow: visible; }
.palette-piece .piece-svg, .promotion-options .piece-svg { width: 100%; height: 100%; }
.coordinate { position: absolute; z-index: 4; font: 9px ui-monospace, monospace; pointer-events: none; }
.rank-coordinate { top: 3px; left: 4px; }
.file-coordinate { right: 4px; bottom: 3px; }
.light-square .coordinate { color: #536176; }
.dark-square .coordinate { color: #eef0f4; }
.arrow-overlay { position: absolute; inset: 0; z-index: 2; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
.move-arrow { fill: none; stroke-width: .075; stroke-linecap: round; opacity: .92; }
.arrow-best { stroke: var(--blue); }
.arrow-second { stroke: var(--gray); stroke-dasharray: .12 .08; opacity: .88; }
.arrow-creative { stroke: var(--violet); stroke-dasharray: .18 .08; opacity: .95; }
.arrow-creative-overlap { stroke-width: .09; opacity: .98; }
.evaluation-column { position: relative; min-height: 0; align-self: stretch; }
.evaluation-bar { position: absolute; top: 5px; right: 4px; bottom: 5px; width: 16px; overflow: hidden; border: 1px solid #8e98a6; border-radius: 7px; background: #343942; }
.eval-white-fill { position: absolute; left: 0; width: 100%; background: linear-gradient(0deg,#e1e4e9,#f7f8fa); }
.eval-white-fill.eval-from-bottom { bottom: 0; }
.eval-white-fill.eval-from-top { top: 0; background: linear-gradient(180deg,#f7f8fa,#e1e4e9); }
.eval-center { position: absolute; top: 50%; left: -1px; right: -1px; height: 1px; background: #181b20; }
.eval-value { position: absolute; top: -19px; right: 0; min-width: 38px; color: var(--text); text-align: center; font: 10px ui-monospace, monospace; }
.eval-state { position: absolute; top: -34px; right: -2px; width: max-content; color: var(--muted); font: 9px "Segoe UI",sans-serif; white-space: nowrap; }
.evaluation-bar.eval-pending { background: linear-gradient(180deg,#454a53 0 50%,#343942 50%); }
.evaluation-bar.eval-pending .eval-white-fill { background: #aab2bd; opacity: .45; }
.eval-side-label { position: absolute; color: var(--quiet); writing-mode: vertical-rl; font: 8px ui-monospace, monospace; letter-spacing: 1px; }
.eval-white-label { bottom: 4px; right: 20px; }
.eval-black-label { top: 4px; right: 20px; }
.evaluation-column.board-flipped .eval-white-label { top: 4px; bottom: auto; }
.evaluation-column.board-flipped .eval-black-label { top: auto; bottom: 4px; }
.board-controls { display: flex; align-items: center; gap: 5px; margin: 10px 0 14px; padding: 5px; border: 1px solid var(--line); border-radius: 10px; background: var(--panel-soft); }
.board-controls button { min-width: 40px; min-height: 40px; padding: 0 8px; border: 1px solid transparent; border-radius: 7px; background: transparent; color: var(--muted); cursor: pointer; font-size: 13px; }
.board-controls .editor-control { margin-left: auto; border-color: var(--line); color: var(--text); font-size: 11px; }
.editor-control span { color: var(--blue); font-size: 17px; }
.board-controls .fen-control { color: var(--muted); font: 10px ui-monospace, monospace; }
.ply-counter { min-width: 54px; color: var(--quiet); text-align: center; font: 9px ui-monospace, monospace; }
.control-divider { width: 1px; height: 22px; background: var(--line); }
.continuous-control { min-height: 40px; padding: 0 11px; border: 1px solid #7258a3; border-radius: 8px; background: #30243f; color: #e3d5ff; cursor: pointer; font-size: 10px; }
.history-panel, .recommendation-card, .candidates-card { padding: 14px; border: 1px solid var(--line); border-radius: 11px; background: var(--panel); }
.panel-heading { display: flex; align-items: center; justify-content: space-between; }
.panel-heading h2 { margin: 0; color: var(--text); font-size: 14px; font-weight: 620; }
.panel-heading .eyebrow { margin-bottom: 3px; }
.analysis-column { display: grid; gap: 10px; }
.recommendation-item { display: grid; grid-template-columns: 1fr auto; gap: 4px 9px; padding: 12px 0; border-bottom: 1px solid var(--line); }
.recommendation-label { display: flex; align-items: center; gap: 7px; color: var(--muted); font-size: 11px; }
.legend-dot { width: 8px; height: 8px; display: inline-block; border-radius: 3px; }
.blue-dot { background: var(--blue); }
.gray-dot { background: var(--gray); }
.violet-dot { background: var(--violet); }
.recommendation-move { grid-column: 2; grid-row: 1 / span 2; align-self: center; color: var(--text); font: 600 21px ui-monospace, monospace; }
.second-item .recommendation-move { color: #d3d8df; }
.creative-item .recommendation-move { color: #dfd0ff; }
.recommendation-eval { grid-column: 1; color: var(--muted); font: 10px ui-monospace, monospace; }
.brilliant-mark { color: #e7c77f; font-size: 14px; }
.creative-empty { min-height: 50px; display: flex; align-items: center; gap: 8px; padding: 10px 0; border-bottom: 1px solid var(--line); color: var(--muted); font-size: 11px; line-height: 1.45; }
.recommendation-footer { display: flex; justify-content: space-between; padding-top: 11px; color: var(--muted); font-size: 10px; }
.recommendation-footer strong { color: var(--text); font-weight: 550; }
.depth-tag, .history-count { color: var(--muted); font: 10px ui-monospace, monospace; }
.candidate-list { display: grid; gap: 2px; margin-top: 9px; }
.candidate-row { display: grid; grid-template-columns: 22px 48px minmax(0,1fr) 42px; align-items: center; gap: 5px; min-height: 32px; padding: 0 6px; border-radius: 6px; color: var(--muted); }
.candidate-row:nth-child(even) { background: #ffffff06; }
.candidate-row.candidate-best { background: #24415b66; color: #d5eaff; }
.candidate-row.candidate-creative { background: #49376b55; color: #ebdfff; }
.candidate-number { color: var(--quiet); font: 9px ui-monospace, monospace; }
.candidate-san { color: var(--text); font: 600 11px ui-monospace, monospace; }
.candidate-line { overflow: hidden; color: var(--muted); text-overflow: ellipsis; white-space: nowrap; font-size: 11px; }
.candidate-eval { color: var(--muted); text-align: right; font: 9px ui-monospace, monospace; }
.candidate-note, .privacy-note { padding-top: 8px; color: var(--muted); font-size: 11px; line-height: 1.45; }
.analysis-status { min-height: 25px; padding: 4px 2px 6px; color: var(--muted); font-size: 12px; line-height: 1.35; }
.privacy-note { display: flex; gap: 7px; align-items: center; padding: 3px 4px; }
.privacy-icon { color: #9db5d1; font-size: 13px; }
.move-list { display: flex; flex-wrap: wrap; gap: 4px 11px; max-height: 96px; overflow: auto; padding: 10px 0 2px; }
.move-pair { display: inline-flex; align-items: center; gap: 4px; }
.move-number { color: var(--quiet); font: 10px ui-monospace, monospace; }
.move-chip, .variation-chip { min-height: 32px; padding: 4px 7px; border: 1px solid transparent; border-radius: 5px; background: transparent; color: var(--muted); cursor: pointer; font-size: 11px; }
.move-chip:hover, .move-chip.active, .variation-chip.active { border-color: #667487; background: #ffffff0c; color: var(--text); }
.history-empty, .empty-analysis { padding: 14px 2px; color: var(--muted); font-size: 11px; }
.variation-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 9px; padding-top: 8px; border-top: 1px solid var(--line); }
.variation-row > span { color: var(--muted); font-size: 10px; }
.variation-chip { border-color: var(--line); background: var(--panel-soft); }
.footer { display: flex; justify-content: space-between; gap: 12px; padding: 14px 2px 0; color: var(--quiet); font: 9px ui-monospace, monospace; }
.footer-separator { padding: 0 5px; }
.modal-backdrop { position: fixed; inset: 0; z-index: 40; display: grid; place-items: center; padding: 16px; background: #08090bd9; backdrop-filter: blur(7px); }
.modal { width: min(520px, 100%); max-height: calc(100dvh - 32px); overflow: auto; padding: 20px; border: 1px solid #ffffff24; border-radius: 14px; background: var(--panel); box-shadow: 0 24px 70px #0009; }
.modal-heading { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.modal-heading h2, .promotion-modal h2 { margin: 0; font-size: 20px; letter-spacing: -.5px; }
.setting-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 15px; }
.setting-row div { display: grid; gap: 4px; }
.setting-row strong { color: var(--text); font-size: 12px; }
.setting-row span, .field-hint { color: var(--muted); font-size: 10px; line-height: 1.45; }
.setting-row output { color: var(--text); font: 13px ui-monospace, monospace; }
.profile-select, .text-field { min-height: 40px; padding: 8px 10px; border: 1px solid #ffffff24; border-radius: 7px; outline: 0; background: var(--panel-soft); color: var(--text); font-size: 11px; }
.profile-select { min-width: 145px; }
.text-field { width: 100%; font: 11px ui-monospace, monospace; }
.text-field:focus, .profile-select:focus { border-color: #93a6bc; }
input[type="range"] { width: 100%; margin: 12px 0 3px; accent-color: var(--blue); }
.field-hint { margin: 6px 0 0; }
.tool-section { padding: 11px; border: 1px solid var(--line); border-radius: 9px; background: var(--panel-soft); }
.tool-section h3 { margin: 0 0 9px; color: var(--muted); font-size: 11px; font-weight: 600; }
.check-option { display: flex; align-items: center; gap: 7px; color: var(--muted); font-size: 10px; }
.check-option input { accent-color: var(--blue); }
.primary-button { min-height: 44px; padding: 0 13px; border: 1px solid #a7c7e9; border-radius: 8px; background: #dce8f4; color: #20252d; cursor: pointer; font-size: 12px; font-weight: 700; }
.primary-button:hover { background: #f0f5fb; }
.full-width { width: 100%; }
.settings-modal .primary-button { margin-top: 16px; }
.castling-options { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.segmented { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; margin-bottom: 9px; }
.segmented button { min-height: 38px; padding: 7px; border: 1px solid var(--line); border-radius: 7px; background: var(--panel); color: var(--muted); cursor: pointer; font-size: 10px; }
.segmented button.active { border-color: #8da1b7; background: #303945; color: var(--text); }
.inline-error { margin: 0; color: #f0a29b; font-size: 11px; line-height: 1.45; }
.promotion-modal { width: min(340px,100%); text-align: center; }
.promotion-modal p { margin: 7px 0 16px; color: var(--muted); font-size: 11px; }
.promotion-options { display: grid; grid-template-columns: repeat(4,1fr); gap: 8px; }
.promotion-options button { height: 60px; padding: 6px; border: 1px solid var(--line); border-radius: 9px; background: var(--panel-soft); cursor: pointer; }
.toast { position: fixed; left: 50%; bottom: max(18px,env(safe-area-inset-bottom)); z-index: 70; max-width: min(500px,calc(100vw - 28px)); padding: 11px 15px; border: 1px solid #ffffff24; border-radius: 9px; background: var(--panel-raised); color: var(--text); font-size: 11px; box-shadow: 0 10px 38px #0008; opacity: 0; transform: translate(-50%,14px); pointer-events: none; transition: .2s ease; }
.toast.visible { opacity: 1; transform: translate(-50%,0); }

/* Full-screen editor: the board and both piece trays share one measured column. */
.editor-screen { position: fixed; inset: env(safe-area-inset-top) 0 0; z-index: 60; overflow: auto; padding: 0 24px max(16px,env(safe-area-inset-bottom)); background: var(--bg); }
.editor-topbar { position: sticky; top: 0; z-index: 4; display: flex; align-items: center; gap: 12px; height: 54px; margin: 0 -24px 9px; padding: 0 24px; border-bottom: 1px solid var(--line); background: #15171cf2; backdrop-filter: blur(12px); }
.editor-topbar > div { display: grid; gap: 1px; }
.editor-title { color: var(--muted); font-size: 10px; }
.editor-apply-top { margin-left: auto; }
.editor-main { display: grid; grid-template-columns: minmax(0,1fr) 285px; gap: 20px; width: min(1240px,100%); margin: 0 auto; align-items: start; }
.editor-board-column { width: min(100%,calc(100dvh - 270px),680px); margin: 0 auto; }
.editor-piece-tray { display: grid; grid-template-columns: repeat(6,minmax(0,1fr)); gap: 6px; padding: 5px 0; }
.editor-piece-tray .palette-piece { display: grid; place-items: center; min-width: 0; height: 46px; padding: 4px; overflow: hidden; border: 1px solid var(--line); border-radius: 7px; background: var(--panel); cursor: pointer; }
.editor-piece-tray .piece-svg { width: 32px; height: 32px; max-width: 100%; max-height: 100%; overflow: hidden; }
.editor-piece-tray .palette-piece.active, .palette-piece.active { border-color: #a88bde; background: #362d47; }
.editor-board-wrap { width: 100%; padding: 4px; border: 1px solid var(--line); border-radius: 9px; background: var(--panel-soft); }
.editor-quick-tools { display: flex; flex-wrap: wrap; gap: 6px; padding-top: 7px; }
.editor-quick-tools .palette-piece { display: grid; place-items: center; width: 42px; min-height: 42px; border: 1px solid var(--line); border-radius: 7px; background: var(--panel); cursor: pointer; }
.editor-quick-tools .subtle-button { min-height: 42px; padding: 0 10px; font-size: 10px; }
.editor-preview-state { min-height: 27px; padding: 6px 2px; color: var(--muted); font-size: 10px; }
.editor-tools { display: grid; gap: 8px; }
.editor-tools .tool-section { padding: 10px; }
.editor-preview-toggle { margin-top: 9px; }
.editor-apply-bottom { min-height: 46px; }
.subtle-button.full-width { min-height: 38px; margin-top: 4px; padding: 0 9px; text-align: left; font-size: 10px; }
.erase-tool { color: #f0aaa3; }

@media (min-width: 1500px) {
  .app-shell { width: min(1420px,100%); }
  .workspace { grid-template-columns: minmax(0,1fr) 320px; gap: 24px; }
  .board-frame { width: min(100%,calc(100dvh - 255px),720px); }
}

@media (max-width: 820px) {
  .app-shell { padding-right: 12px; padding-left: 12px; }
  .topbar { height: 52px; }
  .brand-sub, .online-badge, .page-heading, .session-chip { display: none; }
  .top-actions { gap: 5px; }
  .header-button, .icon-button { min-height: 44px; }
  .header-button { max-width: 145px; padding: 0 10px; font-size: 11px; }
  .icon-button { width: 44px; }
  .workspace { grid-template-columns: minmax(0,1fr); grid-template-areas: "board" "analysis" "history"; gap: 8px; }
  .board-toolbar { min-height: 30px; margin-bottom: 7px; }
  .board-and-eval { grid-template-columns: minmax(0,1fr) 27px; gap: 6px; }
  .board-frame { width: min(100%,calc(100dvh - 190px)); padding: 3px; border-radius: 8px; }
  .evaluation-bar { top: 4px; right: 3px; bottom: 4px; width: 13px; }
  .eval-side-label { right: 16px; font-size: 7px; }
  .eval-value { top: -17px; min-width: 38px; font-size: 11px; }
  .eval-state { top: -32px; right: 0; font-size: 10px; }
  .coordinate { font-size: 8px; }
  .board-controls { flex-wrap: wrap; gap: 3px; margin: 8px 0 10px; padding: 4px; }
  .board-controls button { min-width: 44px; min-height: 44px; padding: 0 7px; font-size: 14px; }
  .board-controls .editor-control { margin-left: auto; padding: 0 9px; font-size: 10px; }
  .continuous-control { min-height: 44px; padding: 0 10px; font-size: 11px; }
  .analysis-column { grid-template-columns: 1fr; gap: 8px; }
  .recommendation-card, .candidates-card, .history-panel { padding: 12px; }
  .recommendation-move { font-size: 23px; }
  .recommendation-label { font-size: 12px; }
  .recommendation-eval, .creative-reason, .candidate-san { font-size: 12px; }
  .candidate-line { font-size: 11px; }
  .candidate-row { min-height: 40px; grid-template-columns: 24px 52px minmax(0,1fr) 52px; }
  .analysis-status { font-size: 13px; }
  .candidate-note, .privacy-note { font-size: 12px; }
  .candidate-line { font-size: 12px; }
  .footer { font-size: 8px; }
  .editor-screen { padding-right: 10px; padding-left: 10px; }
  .editor-topbar { height: 52px; margin-right: -10px; margin-left: -10px; padding: 0 10px; }
  .editor-topbar .icon-button { width: 44px; }
  .editor-apply-top { min-height: 44px; padding: 0 10px; font-size: 11px; }
  .editor-main { grid-template-columns: minmax(0,1fr); gap: 5px; }
  .editor-board-column { width: min(100%,calc(100dvh - 195px),560px); }
  .editor-piece-tray { gap: 4px; padding: 3px 0; }
  .editor-piece-tray .palette-piece { min-height: 44px; height: 44px; }
  .editor-quick-tools { gap: 5px; padding-top: 5px; }
  .editor-quick-tools .palette-piece { width: 44px; min-height: 44px; }
  .editor-quick-tools .subtle-button { min-height: 44px; padding: 0 8px; font-size: 10px; }
  .editor-tools { grid-template-columns: repeat(2,minmax(0,1fr)); gap: 6px; }
  .editor-tools .tool-section { padding: 8px; }
  .editor-tools .segmented > button, .editor-tools .subtle-button { min-height: 44px; }
  .editor-tools .text-field { min-height: 44px; }
  .editor-tools .tool-section:nth-child(n+2), .editor-tools .inline-error, .editor-apply-bottom { grid-column: 1 / -1; }
  .editor-apply-bottom { position: sticky; bottom: 6px; z-index: 3; box-shadow: 0 6px 20px #0008; }
  .settings-modal { padding: 16px; }
  .profile-select { min-width: 130px; }
}

@media (max-width: 360px) {
  .header-button { max-width: 112px; padding: 0 7px; font-size: 10px; }
  .flip-header { display: none; }
}

@media (max-height: 520px) and (max-width: 900px) and (orientation: landscape) {
  .app-shell { padding-top: max(3px,env(safe-area-inset-top)); padding-bottom: max(4px,env(safe-area-inset-bottom)); }
  .topbar { height: 42px; }
  .page-heading { display: none; }
  .workspace { grid-template-columns: minmax(0,1fr) 250px; gap: 10px; }
  .board-toolbar { min-height: 25px; margin-bottom: 4px; }
  .board-frame { width: min(100%,calc(100dvh - 170px)); padding: 2px; }
  .board-and-eval { grid-template-columns: minmax(0,1fr) 23px; gap: 4px; }
  .board-controls { flex-wrap: wrap; margin: 5px 0; padding: 2px; }
  .board-controls { gap: 2px; }
  .board-controls button { min-width: 44px; min-height: 44px; padding: 0 5px; }
  .board-controls .editor-control { margin-left: auto; padding: 0 5px; font-size: 9px; }
  .board-controls .continuous-control { min-height: 44px; padding: 0 7px; font-size: 9px; }
  .ply-counter { min-width: 38px; }
  .board-controls .fen-control { display: none; }
  .analysis-column { gap: 5px; }
  .recommendation-card, .candidates-card, .history-panel { padding: 8px; }
  .candidate-row { min-height: 28px; }
  .editor-screen { padding: 0 8px 6px; }
  .editor-topbar { height: 42px; margin: 0 -8px 4px; padding: 0 8px; }
  .editor-main { grid-template-columns: minmax(0,1fr) 225px; gap: 8px; }
  .editor-board-column { width: min(100%,calc(100dvh - 95px)); }
  .editor-piece-tray .palette-piece { height: 44px; min-height: 44px; }
}
~~~~~

## src/uciEngine.js

~~~~~text
import { Chess } from "chess.js";

export function parseInfoLine(line) {
  if (!line.startsWith("info ")) return null;
  const depth = Number(line.match(/\bdepth\s+(\d+)/)?.[1] || 0);
  const seldepth = Number(line.match(/\bseldepth\s+(\d+)/)?.[1] || 0);
  const multipv = Number(line.match(/\bmultipv\s+(\d+)/)?.[1] || 1);
  const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
  const pv = line.match(/\bpv\s+(.+)$/)?.[1]?.trim();
  if (!scoreMatch || !pv) return null;
  const wdlMatch = line.match(/\bwdl\s+(\d+)\s+(\d+)\s+(\d+)/);
  const bound = /\blowerbound\b/.test(line) ? "lowerbound" : /\bupperbound\b/.test(line) ? "upperbound" : null;
  return {
    depth,
    seldepth,
    multipv,
    cp: scoreMatch[1] === "cp" ? Number(scoreMatch[2]) : null,
    mate: scoreMatch[1] === "mate" ? Number(scoreMatch[2]) : null,
    pv,
    bound,
    wdl: wdlMatch ? wdlMatch.slice(1).map(Number) : null,
    uci: pv.split(/\s+/)[0]
  };
}

function isLegalPrincipalVariation(fen, pv) {
  try {
    const game = new Chess(fen);
    const moves = String(pv || "").trim().split(/\s+/).filter(Boolean);
    if (!moves.length) return false;
    for (const token of moves) {
      const match = token.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/i);
      if (!match) return false;
      const move = game.move({ from: match[1].toLowerCase(), to: match[2].toLowerCase(), promotion: match[3]?.toLowerCase() });
      if (!move || move.lan !== token.toLowerCase()) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function resourceSettings() {
  const memoryGb = Number(globalThis.navigator?.deviceMemory);
  const hashMb = Math.max(64, Math.min(256, Math.round((Number.isFinite(memoryGb) && memoryGb > 0 ? memoryGb : 4) * 32)));
  const cores = Math.max(1, Number(globalThis.navigator?.hardwareConcurrency) || 2);
  const threads = globalThis.crossOriginIsolated ? Math.max(1, Math.min(4, Math.floor(cores / 2))) : 1;
  return { hashMb, threads };
}

export class UciEngine {
  constructor(scriptUrl, startupTimeoutMs = 120000) {
    this.scriptUrl = scriptUrl;
    this.profile = "full";
    this.worker = null;
    this.ready = false;
    this.active = null;
    this.pending = null;
    this.failure = null;
    this.watchdogTimer = null;
    this.watchdogToken = null;
    this.startupTimer = null;
    this.startupToken = null;
    this.startupTimeoutMs = Math.max(1, Number(startupTimeoutMs) || 120000);
    this.options = new Map();
    this.nextAnalysisId = 0;
    this.progressPort = null;
    this.onProgress = null;
  }

  start() {
    if (this.worker) return;
    try {
      const worker = new Worker(this.scriptUrl);
      this.worker = worker;
      worker.onmessage = (event) => {
        if (this.worker !== worker) return;
        this.handleLine(String(event.data || "").trim());
      };
      worker.onerror = (event) => {
        if (this.worker !== worker) return;
        this.handleWorkerError(event.message || "Не удалось запустить Stockfish.");
      };
      if (typeof window !== "undefined" && typeof MessageChannel === "function") {
        const channel = new MessageChannel();
        this.progressPort?.close?.();
        this.progressPort = channel.port1;
        channel.port1.onmessage = (event) => {
          if (this.worker !== worker) return;
          const progress = event.data;
          if (progress && Number.isFinite(Number(progress.percent))) {
            this.resetStartupWatchdog("Stockfish Full долго загружает WASM.");
            this.onProgress?.(progress);
          }
        };
        worker.postMessage({ progressPort: channel.port2 }, [channel.port2]);
      }
      this.resetStartupWatchdog("Stockfish не ответил на запрос UCI.");
      worker.postMessage("uci");
    } catch (error) {
      this.handleWorkerError(error?.message || "Не удалось запустить Stockfish.");
    }
  }

  requestAnalysis({ fen, multipv = 1, depth, rootMove, rootMoves, onUpdate, onComplete, onError }) {
    let legalUciMoves;
    try {
      legalUciMoves = new Set(new Chess(fen).moves({ verbose: true }).map((move) => move.lan));
    } catch (error) {
      onError?.("Некорректная FEN-позиция: " + (error.message || "проверьте запись."));
      return;
    }
    const legalMoveCount = legalUciMoves.size;
    const count = Math.max(1, Math.min(Math.floor(Number(multipv) || 1), legalMoveCount || 1));
    const requestedMoves = [...(rootMoves || []), ...(rootMove ? [rootMove] : [])];
    const hasIllegalRootMove = requestedMoves.some((move) =>
      typeof move !== "string" || !/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(move) || !legalUciMoves.has(move.toLowerCase()));
    if (hasIllegalRootMove) {
      onError?.("Отказ: searchmoves содержит нелегальный ход для этой FEN-позиции.");
      return;
    }
    const moves = [...new Set(requestedMoves.map((move) => move.toLowerCase()))];
    const job = {
      id: ++this.nextAnalysisId,
      positionId: fen,
      fen,
      multipv: Math.min(count, moves.length || count),
      expectedPvs: Math.min(count, moves.length || count),
      depth: Math.max(1, Math.floor(Number(depth) || 1)),
      rootMoves: moves,
      onUpdate,
      onComplete,
      onError,
      depthSnapshots: new Map()
    };
    if (this.active) this.active.cancelled = true;
    this.pending = job;
    this.start();
    if (this.active) {
      this.worker?.postMessage("stop");
    } else if (this.ready) {
      this.startPending();
    }
  }

  readOption(line) {
    const match = line.match(/^option name (.+?) type (\w+)(.*)$/);
    if (!match) return;
    const [, name, type, rest] = match;
    const max = Number(rest.match(/\bmax\s+(\d+)/)?.[1]);
    this.options.set(name, { type, max: Number.isFinite(max) ? max : null });
  }

  setOption(name, value) {
    if (this.options.has(name)) this.worker?.postMessage("setoption name " + name + " value " + value);
  }

  handleLine(line) {
    if (this.active) this.resetWatchdog(this.active);
    if (line.startsWith("option name ")) {
      this.readOption(line);
      return;
    }
    if (line === "uciok") {
      this.resetStartupWatchdog("Stockfish не завершил начальную проверку готовности.");
      const { hashMb, threads } = resourceSettings();
      const maxHash = this.options.get("Hash")?.max;
      this.setOption("Hash", maxHash ? Math.min(hashMb, maxHash) : hashMb);
      const maxThreads = this.options.get("Threads")?.max;
      this.setOption("Threads", maxThreads ? Math.min(threads, maxThreads) : 1);
      this.setOption("UCI_ShowWDL", "true");
      this.setOption("UCI_LimitStrength", "false");
      this.setOption("Skill Level", 20);
      this.worker.postMessage("isready");
      return;
    }
    if (line === "readyok") {
      this.clearStartupWatchdog();
      this.ready = true;
      this.onProgress?.({ ready: true, percent: 1 });
      this.startPending();
      return;
    }
    if (line.startsWith("info ")) {
      const parsed = parseInfoLine(line);
      if (!parsed || !this.active || this.active.cancelled || !isLegalPrincipalVariation(this.active.fen, parsed.pv)) return;
      let snapshot = this.active.depthSnapshots.get(parsed.depth);
      if (!snapshot) {
        snapshot = new Map();
        this.active.depthSnapshots.set(parsed.depth, snapshot);
      }
      const previous = snapshot.get(parsed.multipv);
      if (previous?.bound === null && parsed.bound !== null) return;
      snapshot.set(parsed.multipv, parsed);
      const lines = [...snapshot.entries()].sort((a, b) => a[0] - b[0]).map(([, item]) => item);
      this.active.onUpdate?.(lines);
      return;
    }
    if (line.startsWith("bestmove ")) {
      this.clearWatchdog();
      const completed = this.active;
      this.active = null;
      if (completed && !completed.cancelled) {
        const snapshots = [...completed.depthSnapshots.entries()].sort((a, b) => a[0] - b[0]);
        const isCompleteSnapshot = (values) => values.size === completed.expectedPvs &&
          Array.from({ length: completed.expectedPvs }, (_, index) => values.get(index + 1))
            .every((entry) => entry && entry.bound === null);
        const fullSnapshot = snapshots.filter(([, values]) => isCompleteSnapshot(values)).at(-1);
        const lines = fullSnapshot ? [...fullSnapshot[1].values()].sort((a, b) => a.multipv - b.multipv) : [];
        const bestmove = line.slice("bestmove ".length).trim().split(/\s+/)[0];
        const legalUciMoves = new Set(new Chess(completed.fen).moves({ verbose: true }).map((move) => move.lan));
        if (bestmove === "(none)" && legalUciMoves.size === 0 && lines.length === 0) completed.onComplete?.([]);
        else if (bestmove === "(none)" || !legalUciMoves.has(bestmove.toLowerCase()) ||
            (completed.rootMoves.length && !completed.rootMoves.includes(bestmove.toLowerCase())) ||
            lines.some((candidate) => !isLegalPrincipalVariation(completed.fen, candidate.pv) ||
              !legalUciMoves.has(candidate.uci.toLowerCase()) ||
              (completed.rootMoves.length && !completed.rootMoves.includes(candidate.uci.toLowerCase())))) {
          completed.onError?.("Stockfish вернул нелегальный ход в principal variation для этой позиции.");
        } else if (lines.length && bestmove.toLowerCase() !== lines[0].uci.toLowerCase()) {
          completed.onError?.("Результат Stockfish не совпал с завершённым MultiPV-снимком.");
        } else if (lines.length === completed.expectedPvs) completed.onComplete?.(lines);
        else completed.onError?.("Stockfish не вернул полный и сопоставимый MultiPV-снимок для этой позиции.");
      }
      this.startPending();
    }
  }

  startPending() {
    if (!this.ready || this.active || !this.pending) return;
    this.active = this.pending;
    this.pending = null;
    this.active.depthSnapshots.clear();
    this.worker.postMessage("setoption name MultiPV value " + this.active.multipv);
    this.worker.postMessage("position fen " + this.active.fen);
    const moves = this.active.rootMoves.length ? " searchmoves " + this.active.rootMoves.join(" ") : "";
    this.worker.postMessage("go depth " + this.active.depth + moves);
    this.resetWatchdog(this.active);
  }

  resetWatchdog(job) {
    this.clearWatchdog();
    const token = {};
    this.watchdogToken = token;
    this.watchdogTimer = setTimeout(() => {
      if (this.watchdogToken !== token || this.active !== job) return;
      this.watchdogToken = null;
      this.watchdogTimer = null;
      this.handleWorkerError("Stockfish слишком долго не отвечает.");
    }, 90000);
  }

  resetStartupWatchdog(message) {
    this.clearStartupWatchdog();
    const token = {};
    this.startupToken = token;
    this.startupTimer = setTimeout(() => {
      if (this.startupToken !== token) return;
      this.startupToken = null;
      this.startupTimer = null;
      if (!this.ready && this.worker) this.handleWorkerError(message);
    }, this.startupTimeoutMs);
  }

  clearStartupWatchdog() {
    clearTimeout(this.startupTimer);
    this.startupTimer = null;
    this.startupToken = null;
  }

  clearWatchdog() {
    clearTimeout(this.watchdogTimer);
    this.watchdogTimer = null;
    this.watchdogToken = null;
  }

  handleWorkerError(message) {
    this.clearStartupWatchdog();
    this.clearWatchdog();
    const retry = this.pending || (this.active && !this.active.cancelled ? this.active : null);
    this.worker?.terminate();
    this.progressPort?.close?.();
    this.progressPort = null;
    this.worker = null;
    this.active = null;
    this.ready = false;
    this.options.clear();
    this.pending = null;
    this.failure = message;
    retry?.onError?.(message);
  }

  stop() {
    this.pending = null;
    if (this.active) {
      this.active.cancelled = true;
      this.worker?.postMessage("stop");
    }
  }

  terminate() {
    this.clearStartupWatchdog();
    this.clearWatchdog();
    this.worker?.terminate();
    this.progressPort?.close?.();
    this.progressPort = null;
    this.worker = null;
    this.active = null;
    this.pending = null;
    this.ready = false;
    this.options.clear();
  }
}
~~~~~

## test/analysis-controller.test.js

~~~~~text
import test from "node:test";
import assert from "node:assert/strict";
import { canonicalPositionId } from "../src/core.js";
import { AnalysisController } from "../src/analysisController.js";

const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const moves = ["e2e4", "d2d4", "g1f3", "c2c4", "b1c3", "g2g3", "e2e3", "d2d3", "b2b3", "g2g4"];
function linesAt(depth, scores = [40, 35, 18, 12]) {
  return moves.slice(0, scores.length).map((uci, index) => ({
    fen, positionId: canonicalPositionId(fen), depth, multipv: index + 1,
    cp: scores[index], mate: null, wdl: [400, 400, 200],
    uci, pv: `${uci} d7d5`, bound: null
  }));
}

test("keeps only complete monotonic objective MultiPV snapshots for one position", () => {
  const controller = new AnalysisController({ fen, config: { profile: "deep" }, targetDepth: 30 });
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(8), 4), true);
  assert.equal(controller.objectiveDepth, 8);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(8).slice(0, 3), 4), false);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(2), 4), false);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(30), 4), true);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(10), 4), false);
  assert.equal(controller.objectiveDepth, 30);
  assert.deepEqual(controller.objectiveSnapshot.map((line) => line.depth), [30, 30, 30, 30]);
});

test("publishes one frozen result with the safe #3+ alternative only at target depth", () => {
  const controller = new AnalysisController({ fen, config: { maxLoss: 50 }, targetDepth: 40 });
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(40), 4), true);
  const result = controller.publishFinal();
  assert.equal(result.objectiveDepth, 40);
  assert.equal(result.best.uci, "e2e4");
  assert.equal(result.second.uci, "d2d4");
  assert.equal(result.creative.uci, "g1f3");
  assert.equal(result.creative.multipv, 3);
  assert.equal(result.creative.loss, 22);
  assert.equal(result.creative.cp, result.candidates[2].cp);
  assert.equal(result.creative.pv, result.candidates[2].pv);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(41), 4), false);
  assert.equal(controller.finalResult, result);
  assert.equal(Object.isFrozen(result), true);
});

test("will not publish provisional, foreign, mixed-depth, incomplete, or bound snapshots", () => {
  const controller = new AnalysisController({ fen, targetDepth: 40 });
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(40).slice(0, 3), 4), false);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(40).map((line, i) => i === 2 ? { ...line, depth: 39 } : line), 4), false);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(40).map((line, i) => i === 2 ? { ...line, bound: "lowerbound" } : line), 4), false);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(40).map((line, i) => i === 2 ? { ...line, positionId: "foreign" } : line), 4), false);
  assert.equal(controller.publishFinal(), false);
  assert.equal(controller.finalResult, null);
});

test("rejects empty cp/mate scores and cannot publish a creative result", () => {
  const controller = new AnalysisController({ fen, config: { maxLoss: 50 }, targetDepth: 40 });
  const emptyScoreLines = linesAt(40).map((line) => ({ ...line, cp: null, mate: null }));
  assert.equal(controller.acceptObjectiveSnapshot(emptyScoreLines, 4), false);
  assert.equal(controller.objectiveSnapshot, null);
  assert.equal(controller.publishFinal(), false);
  assert.equal(controller.finalResult, null);
});

test("does not force a lower ranked move when every #3+ candidate exceeds the score limit", () => {
  const controller = new AnalysisController({ fen, config: { maxLoss: 50 }, targetDepth: 40 });
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(40, [70, 60, 10, -20]), 4), true);
  assert.equal(controller.publishFinal().creative, null);
});

test("manual stop publishes only the last complete snapshot and clearly marks it partial", () => {
  const controller = new AnalysisController({ fen, targetDepth: 40 });
  controller.acceptObjectiveSnapshot(linesAt(20), 4);
  controller.reportObjectiveProgress(28);
  assert.equal(controller.objectiveCurrentDepth, 28);
  assert.equal(controller.stopManually(), true);
  const result = controller.publishFinal({ reason: "manual-stop" });
  assert.equal(result.objectiveDepth, 20);
  assert.equal(result.partial, true);
  assert.equal(result.targetReached, false);
  assert.equal(controller.objectiveSnapshot[0].depth, 20);
});

test("manual stop after the target-depth snapshot keeps the result final, not partial", () => {
  const controller = new AnalysisController({ fen, targetDepth: 40 });
  controller.acceptObjectiveSnapshot(linesAt(40), 4);
  controller.stopManually();
  const result = controller.publishFinal({ reason: "manual-stop" });
  assert.equal(result.objectiveDepth, 40);
  assert.equal(result.targetReached, true);
  assert.equal(result.partial, false);
});

test("analysis identity includes canonical position and engine configuration", () => {
  const controller = new AnalysisController({ fen, config: { profile: "balanced", depth: 40 }, targetDepth: 40 });
  assert.equal(controller.matches({ fen, config: { profile: "balanced", depth: 40 } }), true);
  assert.equal(controller.matches({ fen, config: { profile: "fast", depth: 40 } }), false);
  assert.equal(controller.matches({ fen: fen.replace(" 0 1", " 0 7"), config: { profile: "balanced", depth: 40 } }), true);
});
~~~~~

## test/core.test.js

~~~~~text
import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import {
  canonicalPositionId,
  evaluationBarAnchor,
  evaluationSafetyLimit,
  evaluationLoss,
  formatEvaluation,
  formatEvaluationDelta,
  groupMoveHistory,
  getPositionOutcome,
  isCompleteMultiPvSnapshot,
  isCandidateSafe,
  positionFromEditor,
  readPrincipalVariation,
  selectStockfishAlternative,
  validatePositionFen,
} from "../src/core.js";
import { parseInfoLine, UciEngine } from "../src/uciEngine.js";

const startFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function completedLines(depth, scores = [40, 35, 18, -30]) {
  const moves = ["e2e4", "d2d4", "g1f3", "c2c4"];
  return moves.map((uci, index) => ({
    fen: startFen,
    positionId: canonicalPositionId(startFen),
    depth,
    multipv: index + 1,
    cp: scores[index],
    mate: null,
    wdl: [400, 400, 200],
    uci,
    pv: `${uci} d7d5`,
    bound: null
  }));
}

test("parses UCI MultiPV score, depth, WDL and principal variation", () => {
  const parsed = parseInfoLine("info depth 14 seldepth 18 multipv 3 score cp 42 nodes 8800 wdl 390 480 130 pv e2e4 c7c5 g1f3");
  assert.equal(parsed.depth, 14);
  assert.equal(parsed.multipv, 3);
  assert.equal(parsed.cp, 42);
  assert.equal(parsed.mate, null);
  assert.deepEqual(parsed.wdl, [390, 480, 130]);
  assert.equal(parsed.uci, "e2e4");
  const bound = parseInfoLine("info depth 15 seldepth 21 multipv 2 score cp -33 upperbound pv d2d4 d7d5");
  assert.equal(bound.seldepth, 21);
  assert.equal(bound.bound, "upperbound");
});

test("formats centipawn and mate evaluations from the side-to-move perspective", () => {
  assert.equal(formatEvaluation({ cp: 82 }), "+0.82");
  assert.equal(formatEvaluation({ cp: -82 }), "−0.82");
  assert.equal(formatEvaluation({ cp: 0 }), "0.00");
  assert.equal(formatEvaluation({ mate: 3 }), "M3");
  assert.equal(formatEvaluation({ mate: -4 }), "−M4");
  assert.equal(formatEvaluation({ cp: 82 }, "b"), "−0.82");
  assert.equal(formatEvaluation({ mate: 3 }, "b"), "−M3");
  assert.equal(formatEvaluation({ mate: -4 }, "b"), "M4");
  assert.equal(formatEvaluation({ cp: null, mate: null }), "—");
});

test("orients the white evaluation region toward white's side after flipping the board", () => {
  assert.equal(evaluationBarAnchor(false), "bottom");
  assert.equal(evaluationBarAnchor(true), "top");
});

test("mate evaluations never become centipawn loss and display the actual mate transition", () => {
  const mateThree = { mate: 3, cp: null };
  const mateFive = { mate: 5, cp: null };
  assert.equal(evaluationLoss(mateThree, mateFive), Infinity);
  assert.equal(isCandidateSafe(mateThree, mateFive), true, "both Stockfish lines retain a forced win");
  assert.equal(formatEvaluationDelta(mateThree, mateFive), "M3 → M5");
  assert.equal(isCandidateSafe({ mate: -3, cp: null }, { mate: -5, cp: null }), true);
  assert.equal(isCandidateSafe({ mate: -3, cp: null }, { mate: -2, cp: null }), false);
  assert.equal(isCandidateSafe(mateThree, { mate: -1, cp: null }), false, "a forced win cannot be exchanged for a forced loss");
  assert.equal(formatEvaluationDelta({ mate: 3, cp: null }, { mate: 5, cp: null }, "b"), "−M3 → −M5");
});

test("rejects empty Stockfish scores instead of interpreting null centipawns as zero", () => {
  const lines = completedLines(20).map((line) => ({ ...line, cp: null, mate: null }));
  assert.equal(isCompleteMultiPvSnapshot(lines, 4, canonicalPositionId(startFen), startFen), false);
  assert.equal(isCompleteMultiPvSnapshot(completedLines(20, [0, 0, 0, 0]), 4, canonicalPositionId(startFen), startFen), true);
  const mateLines = completedLines(20).map((line) => ({ ...line, cp: null, mate: 0 }));
  assert.equal(isCompleteMultiPvSnapshot(mateLines, 4, canonicalPositionId(startFen), startFen), true);
  assert.equal(isCompleteMultiPvSnapshot(lines.map((line) => ({ ...line, cp: "" })), 4, canonicalPositionId(startFen), startFen), false);
  assert.equal(isCompleteMultiPvSnapshot(mateLines.map((line) => ({ ...line, mate: "" })), 4, canonicalPositionId(startFen), startFen), false);
  assert.equal(evaluationLoss({ cp: 30, mate: null }, { cp: null, mate: null }), Infinity);
  assert.equal(isCandidateSafe({ cp: 30, mate: null }, { cp: null, mate: null }), false);
  assert.equal(selectStockfishAlternative(lines, { expectedPvs: 4, fen: startFen }), null);
});

test("mate versus centipawn candidates require comparable WDL unless mate fields establish the outcome", () => {
  const bestMate = { mate: 3, cp: null };
  const cpWithoutWdl = { cp: 120, mate: null };
  assert.equal(isCandidateSafe(bestMate, cpWithoutWdl), false);

  const bestMateWithWdl = { ...bestMate, wdl: [600, 300, 100] };
  const closeCpWithWdl = { ...cpWithoutWdl, wdl: [580, 320, 100] };
  const poorCpWithWdl = { ...cpWithoutWdl, wdl: [350, 350, 300] };
  assert.equal(isCandidateSafe(bestMateWithWdl, closeCpWithWdl), true);
  assert.equal(isCandidateSafe(bestMateWithWdl, poorCpWithWdl), false);

  const bestCp = { cp: 40, mate: null };
  const winningMate = { mate: 3, cp: null };
  assert.equal(isCandidateSafe(bestCp, winningMate), false, "mixed mate/cp scores need WDL data");
  assert.equal(isCandidateSafe(
    { ...bestCp, wdl: [500, 300, 200] },
    { ...winningMate, wdl: [500, 300, 200] }
  ), true, "comparable WDL confirms safety without inventing a cp delta");
  assert.equal(formatEvaluationDelta(bestCp, winningMate), "+0.40 → M3");
  assert.equal(formatEvaluationDelta({ cp: 50, mate: null }, { cp: 50, mate: null }), "0.00");
});

test("WDL distinguishes safe and unsafe alternatives when both lines report mate", () => {
  const best = { mate: 3, cp: null, wdl: [700, 200, 100] };
  const close = { mate: 5, cp: null, wdl: [680, 200, 120] };
  const differentOutcome = { mate: 5, cp: null, wdl: [500, 300, 200] };
  assert.equal(isCandidateSafe(best, close), true);
  assert.equal(isCandidateSafe(best, differentOutcome), false);
});

test("missing WDL permits mate-to-mate decisions, but blocks mixed mate/cp recommendations", () => {
  assert.equal(isCandidateSafe({ mate: 3, cp: null }, { mate: 5, cp: null }), true);
  assert.equal(isCandidateSafe({ mate: 3, cp: null }, { cp: 80, mate: null }), false);
  assert.equal(isCandidateSafe({ cp: 80, mate: null }, { mate: 3, cp: null }), false);
  assert.equal(isCandidateSafe({ cp: 80, mate: null }, { cp: 30, mate: null }), true);
});

test("a forced loss cannot pass mixed-score safety using deceptively close WDL", () => {
  assert.equal(isCandidateSafe(
    { cp: 0, mate: null, wdl: [500, 300, 200] },
    { cp: null, mate: -1, wdl: [480, 300, 220] }
  ), false);
});

test("configured centipawn loss limit is honored in near-equal positions", () => {
  const best = { cp: 80, mate: null };
  const creative = { cp: 30, mate: null };
  assert.equal(evaluationSafetyLimit(best, 50), 50);
  assert.equal(evaluationSafetyLimit(best, 60), 50);
  assert.equal(isCandidateSafe(best, creative, 50), true);
  assert.equal(isCandidateSafe(best, { cp: 30, mate: null }, 60), true, "exactly 50 cp remains inside the hard cap");
  assert.equal(formatEvaluationDelta(best, { cp: 30, mate: null }), "−0.50");
  assert.equal(isCandidateSafe(best, { cp: 29, mate: null }, 60), false, "a configured limit cannot exceed the hard 50 cp cap");
  assert.equal(isCandidateSafe(best, { cp: 29, mate: null }, 50), false);
  assert.equal(evaluationSafetyLimit({ cp: 150, mate: null }, 50), 50);
  assert.equal(isCandidateSafe({ cp: 150, mate: null }, { cp: 100, mate: null }, 50), true);
});

test("WDL reduces the safety allowance when both lines have probabilities", () => {
  const best = { cp: 80, mate: null, wdl: [500, 300, 200] };
  const withinGuard = { cp: 50, mate: null, wdl: [450, 300, 250] };
  const outsideGuard = { cp: 50, mate: null, wdl: [440, 300, 260] };
  assert.equal(isCandidateSafe(best, withinGuard, 50), true);
  assert.equal(isCandidateSafe(best, outsideGuard, 50), false);
  assert.equal(isCandidateSafe(best, { cp: 50, mate: null }, 50), true);
});

test("rejects bound-only evaluations for creative recommendations", () => {
  const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const best = { fen, uci: "e2e4", cp: 30, mate: null, pv: "e2e4 d7d5" };
  const boundCandidate = { fen, uci: "b1c3", cp: 20, mate: null, bound: "upperbound", pv: "b1c3 d7d5 g1f3" };
  assert.equal(isCandidateSafe(best, boundCandidate), false);
});

test("finishes MultiPV from one common completed depth instead of mixing partial depths", () => {
  const originalWorker = globalThis.Worker;
  class FakeWorker {
    commands = [];
    postMessage(command) { this.commands.push(command); }
    terminate() {}
  }
  globalThis.Worker = FakeWorker;
  const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  let completed;
  const engine = new UciEngine("stockfish-full.js");
  try {
    engine.requestAnalysis({ fen, multipv: 2, depth: 20, onComplete: (lines) => { completed = lines; } });
    engine.handleLine("option name Hash type spin default 16 min 1 max 1024");
    engine.handleLine("uciok");
    engine.handleLine("readyok");
    engine.handleLine("info depth 14 multipv 1 score cp 20 pv e2e4 e7e5");
    engine.handleLine("info depth 14 multipv 2 score cp 15 pv d2d4 d7d5");
    engine.handleLine("info depth 15 multipv 1 score cp 24 pv e2e4 e7e5");
    engine.handleLine("bestmove e2e4");
    assert.deepEqual(completed.map((line) => [line.depth, line.multipv]), [[14, 1], [14, 2]]);
  } finally {
    engine.terminate();
    globalThis.Worker = originalWorker;
  }
});

test("reports a synchronous Worker startup failure instead of leaving a request pending", () => {
  const originalWorker = globalThis.Worker;
  globalThis.Worker = class { constructor() { throw new Error("Worker blocked"); } };
  const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  let errors = 0;
  const engine = new UciEngine("full.js", 10);
  try {
    engine.requestAnalysis({ fen, depth: 8, onError: () => { errors += 1; } });
    assert.equal(engine.pending, null);
    assert.equal(errors, 1);
  } finally {
    engine.terminate();
    globalThis.Worker = originalWorker;
  }
});

test("times out a Worker that never completes its UCI handshake", async () => {
  const originalWorker = globalThis.Worker;
  globalThis.Worker = class { postMessage() {} terminate() {} };
  const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const engine = new UciEngine("silent.js", 5);
  try {
    const error = await new Promise((resolve) => {
      engine.requestAnalysis({ fen, depth: 8, onError: resolve });
    });
    assert.match(error, /не ответил на запрос UCI/i);
    assert.equal(engine.pending, null);
    assert.equal(engine.worker, null);
  } finally {
    engine.terminate();
    globalThis.Worker = originalWorker;
  }
});

test("Full engine failure is surfaced without silently switching engines", () => {
  const originalWorker = globalThis.Worker;
  const workers = [];
  class FakeWorker {
    commands = [];
    constructor(url) { this.url = url; workers.push(this); }
    postMessage(command) { this.commands.push(command); }
    terminate() {}
  }
  globalThis.Worker = FakeWorker;
  const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  let completed = 0;
  const engine = new UciEngine("full.js", 1000);
  let failure = "";
  try {
    engine.requestAnalysis({ fen, depth: 8, onComplete: () => { completed += 1; }, onError: (message) => { failure = message; } });
    const fullWorker = workers[0];
    fullWorker.onerror({ message: "RuntimeError: unreachable" });
    assert.equal(workers.length, 1);
    assert.equal(engine.scriptUrl, "full.js");
    assert.match(failure, /RuntimeError: unreachable/);

    fullWorker.onmessage({ data: "uciok" });
    fullWorker.onerror({ message: "late error" });
    assert.equal(engine.ready, false);
    assert.equal(engine.worker, null);
    assert.equal(completed, 0);
  } finally {
    engine.terminate();
    globalThis.Worker = originalWorker;
  }
});

test("chooses the highest ranked safe quiet Stockfish alternative from #3 onward", () => {
  const lines = completedLines(40, [40, 35, 18, -30]);
  const selected = selectStockfishAlternative(lines, {
    expectedPvs: 4, positionId: canonicalPositionId(startFen), fen: startFen
  });
  assert.equal(selected.uci, "g1f3");
  assert.equal(selected.multipv, 3);
  assert.equal(selected.loss, 22);
  assert.equal(selected.cp, lines[2].cp);
  assert.equal(selected.pv, lines[2].pv);
});

test("mate-ranked alternatives keep mate data and never receive a fabricated cp loss", () => {
  const lines = completedLines(40).map((line, index) => ({
    ...line,
    cp: null,
    mate: [3, 4, 5, -1][index],
    wdl: null
  }));
  const selected = selectStockfishAlternative(lines, {
    expectedPvs: 4, positionId: canonicalPositionId(startFen), fen: startFen
  });
  assert.equal(selected.uci, "g1f3");
  assert.equal(selected.mate, 5);
  assert.equal(selected.loss, Infinity);
  assert.equal(formatEvaluationDelta(lines[0], selected), "M3 → M5");
});

test("rejects unsafe lower ranked candidates regardless of tactical or sacrifice motifs", () => {
  const lines = completedLines(40, [60, 55, -10, -20]);
  assert.equal(selectStockfishAlternative(lines, { expectedPvs: 4, fen: startFen }), null);
});

test("does not publish an incomplete, mixed-depth, bound, or foreign-position MultiPV snapshot", () => {
  const lines = completedLines(40);
  assert.equal(isCompleteMultiPvSnapshot(lines, 4, canonicalPositionId(startFen), startFen), true);
  assert.equal(selectStockfishAlternative(lines.slice(0, 3), { expectedPvs: 4, fen: startFen }), null);
  assert.equal(selectStockfishAlternative(lines.map((line, i) => i === 3 ? { ...line, depth: 39 } : line), { expectedPvs: 4, fen: startFen }), null);
  assert.equal(selectStockfishAlternative(lines.map((line, i) => i === 2 ? { ...line, bound: "lowerbound" } : line), { expectedPvs: 4, fen: startFen }), null);
  assert.equal(selectStockfishAlternative(lines.map((line, i) => i === 2 ? { ...line, fen: "4k3/8/8/8/8/8/8/4K3 w - - 0 1" } : line), { expectedPvs: 4, fen: startFen }), null);
});

test("converts a legal UCI principal variation to SAN", () => {
  assert.deepEqual(
    readPrincipalVariation("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", "e2e4 e7e5 g1f3"),
    ["e4", "e5", "Nf3"]
  );
});

test("groups move history using the position's side to move and fullmove number", () => {
  const makePath = (fen, moves) => {
    const game = new Chess(fen);
    let parent = { fen: game.fen(), parent: null, move: null };
    return moves.map((uci) => {
      const move = game.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci[4]
      });
      const node = { fen: game.fen(), parent, move };
      parent = node;
      return node;
    });
  };

  const regular = groupMoveHistory(makePath(
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    ["e2e4", "e7e5", "g1f3"]
  ));
  assert.deepEqual(regular.map(({ prefix, white, black }) => [prefix, white?.move.san, black?.move.san]), [
    ["1.", "e4", "e5"],
    ["2.", "Nf3", undefined]
  ]);

  const blackToMove = groupMoveHistory(makePath(
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 42",
    ["e7e5", "g1f3", "b8c6"]
  ));
  assert.deepEqual(blackToMove.map(({ prefix, white, black }) => [prefix, white?.move.san, black?.move.san]), [
    ["42...", undefined, "e5"],
    ["43.", "Nf3", "Nc6"]
  ]);
});

test("builds a full FEN from an editor board and validates both kings", () => {
  const game = new Chess();
  const fen = positionFromEditor(game.board(), "w", { K: true, Q: true, k: true, q: true }, "-");
  assert.equal(fen, game.fen());
  assert.equal(positionFromEditor(game.board(), "b", { K: true, Q: true, k: true, q: true }, "e3", 17, 42),
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq e3 17 42");
  assert.equal(validatePositionFen(fen).fen(), game.fen());
  assert.throws(() => validatePositionFen("8/8/8/8/8/8/8/8 w - - 0 1"), /king/i);
  assert.throws(() => validatePositionFen("4k3/8/8/8/8/8/4r3/4K3 b - - 0 1"), /side that does not move|не ходит/i);
  assert.throws(() => validatePositionFen("8/8/8/8/8/8/4k3/4K3 w - - 0 1"), /adjacent|соседних/i);
  assert.throws(() => validatePositionFen("7k/NNNNNNNN/NNNNNNNN/8/8/8/8/K7 w - - 0 1"), /piece|фигур/i);
  assert.throws(() => validatePositionFen("4k3/8/8/8/8/8/8/4K3 w K - 0 1"), /castling|рокировки/i);
  assert.throws(() => validatePositionFen("4k3/8/8/8/8/8/8/4K3 w - e3 0 1"), /en.passant|проходе/i);
  assert.throws(() => validatePositionFen("4k3/8/8/4p3/8/8/8/4K3 w - e6 2 2"), /halfmove|полуходов/i);
  assert.doesNotThrow(() => validatePositionFen("4k3/8/8/4p3/8/8/8/4K3 w - e6 0 2"));
});

test("canonical position ID normalizes a non-capturable en-passant field", () => {
  const withIrrelevantEp = "4k3/8/8/8/4P3/8/8/4K3 b - e3 0 1";
  const withoutEp = "4k3/8/8/8/4P3/8/8/4K3 b - - 0 1";
  assert.equal(canonicalPositionId(withIrrelevantEp), canonicalPositionId(withoutEp));
  assert.equal(canonicalPositionId("4k3/8/8/8/4P3/8/8/4K3 b - - 0 7"), canonicalPositionId(withoutEp));
});

test("recognizes terminal positions and reports claimable draws without treating them as terminal", () => {
  const mate = new Chess("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3");
  assert.deepEqual(getPositionOutcome(mate), { type: "checkmate", winner: "b" });

  const stalemate = new Chess("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
  assert.deepEqual(getPositionOutcome(stalemate), { type: "stalemate" });

  const insufficient = new Chess("4k3/8/8/8/8/8/8/4K3 w - - 0 1");
  assert.deepEqual(getPositionOutcome(insufficient), { type: "draw", reason: "insufficient-material" });

  const fiftyMove = new Chess("7k/8/8/8/8/8/8/KR6 w - - 100 1");
  assert.deepEqual(getPositionOutcome(fiftyMove), { type: "claimable-draw", reason: "fifty-move-rule" });
  const seventyFiveMove = new Chess("7k/8/8/8/8/8/8/KR6 w - - 150 1");
  assert.deepEqual(getPositionOutcome(seventyFiveMove), { type: "draw", reason: "seventy-five-move-rule" });
  const checkmateAtSeventyFive = new Chess("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 150 3");
  assert.deepEqual(getPositionOutcome(checkmateAtSeventyFive), { type: "checkmate", winner: "b" });

  const repeatedFen = "7k/8/8/8/8/8/8/KR6 w - - 0 1";
  assert.deepEqual(getPositionOutcome(new Chess(repeatedFen), [repeatedFen, repeatedFen]),
    { type: "claimable-draw", reason: "threefold-repetition" });
  assert.equal(getPositionOutcome(new Chess(repeatedFen), [repeatedFen]), null);
  assert.deepEqual(getPositionOutcome(new Chess(repeatedFen), [repeatedFen, repeatedFen, repeatedFen, repeatedFen]),
    { type: "draw", reason: "fivefold-repetition" });
});
~~~~~

## test/editor.test.js

~~~~~text
import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import {
  eraseEditorPiece,
  moveEditorPiece,
  placeEditorPiece,
  restoreEditorHistory,
  setEditorTurn
} from "../src/editor.js";

function editorFromFen(fen = new Chess().fen()) {
  const game = new Chess(fen);
  const fields = game.fen().split(" ");
  const rights = fields[2] || "-";
  return {
    board: game.board().map((row) => row.map((piece) => piece ? { type: piece.type, color: piece.color } : null)),
    turn: game.turn(),
    rights: { K: rights.includes("K"), Q: rights.includes("Q"), k: rights.includes("k"), q: rights.includes("q") },
    ep: fields[3] === "-" ? "" : fields[3],
    halfmove: Number(fields[4]),
    fullmove: Number(fields[5]),
    source: null,
    undo: [],
    redo: []
  };
}

function pieceAt(editor, square) {
  return editor.board[8 - Number(square[1])][square.charCodeAt(0) - 97];
}

test("setting a king relocates the existing king and clears both castling rights", () => {
  const editor = editorFromFen();
  assert.equal(placeEditorPiece(editor, "e4", { color: "w", type: "k" }), true);
  assert.equal(pieceAt(editor, "e1"), null);
  assert.deepEqual(pieceAt(editor, "e4"), { color: "w", type: "k" });
  assert.equal(editor.board.flat().filter((piece) => piece?.color === "w" && piece.type === "k").length, 1);
  assert.deepEqual([editor.rights.K, editor.rights.Q], [false, false]);
});

test("moving or erasing an original rook clears its matching castling right", () => {
  const editor = editorFromFen();
  moveEditorPiece(editor, "h1", "h2");
  assert.equal(editor.rights.K, false);
  assert.equal(editor.rights.Q, true);
  assert.equal(eraseEditorPiece(editor, "a8"), true);
  assert.equal(editor.rights.q, false);
});

test("undo and redo restore board placement and castling flags", () => {
  const editor = editorFromFen();
  moveEditorPiece(editor, "e1", "e2");
  assert.equal(pieceAt(editor, "e2")?.type, "k");
  assert.equal(editor.rights.K, false);
  assert.equal(restoreEditorHistory(editor, "undo"), true);
  assert.equal(pieceAt(editor, "e1")?.type, "k");
  assert.equal(editor.rights.K, true);
  assert.equal(restoreEditorHistory(editor, "redo"), true);
  assert.equal(pieceAt(editor, "e2")?.type, "k");
  assert.equal(editor.rights.K, false);
});

test("changing the side to move clears an incompatible en-passant square and undo restores it", () => {
  const editor = editorFromFen("4k3/8/8/8/3pP3/8/8/4K3 b - e3 0 1");
  assert.equal(setEditorTurn(editor, "w"), true);
  assert.equal(editor.ep, "");
  assert.equal(restoreEditorHistory(editor, "undo"), true);
  assert.equal(editor.turn, "b");
  assert.equal(editor.ep, "e3");
  assert.equal(restoreEditorHistory(editor, "redo"), true);
  assert.equal(editor.turn, "w");
  assert.equal(editor.ep, "");
  assert.equal(setEditorTurn(editor, "w"), false);
});

test("does not add duplicate no-op editor history for identical piece placement", () => {
  const editor = editorFromFen();
  assert.equal(placeEditorPiece(editor, "a2", { color: "w", type: "p" }), false);
  assert.equal(editor.undo.length, 0);
});
~~~~~

## test/uci-protocol.test.js

~~~~~text
import test from "node:test";
import assert from "node:assert/strict";
import { UciEngine } from "../src/uciEngine.js";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const MATE = "7k/6Q1/6K1/8/8/8/8/8 b - - 0 1";

function installWorker() {
  const previous = { Worker: globalThis.Worker, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  const workers = [];
  globalThis.Worker = class FakeWorker {
    commands = [];
    terminated = false;
    constructor(url) { this.url = url; workers.push(this); }
    postMessage(command) { this.commands.push(command); }
    terminate() { this.terminated = true; }
    emit(data) { this.onmessage?.({ data }); }
  };
  globalThis.setTimeout = (callback, delay) => ({ callback, delay, cleared: false });
  globalThis.clearTimeout = (timer) => { if (timer) timer.cleared = true; };
  return {
    workers,
    restore() {
      globalThis.Worker = previous.Worker;
      globalThis.setTimeout = previous.setTimeout;
      globalThis.clearTimeout = previous.clearTimeout;
    }
  };
}

function ready(engine, worker) {
  worker.emit("uciok");
  worker.emit("readyok");
  assert.equal(engine.ready, true);
}

test("UCI rejects mixed-depth or bound-only MultiPV as a final result", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let finalLines = null;
  let error = "";
  try {
    engine.requestAnalysis({ fen: START, multipv: 2, depth: 10, onComplete: (lines) => { finalLines = lines; }, onError: (message) => { error = message; } });
    const worker = runtime.workers[0];
    ready(engine, worker);
    worker.emit("info depth 10 multipv 1 score cp 25 pv e2e4 e7e5");
    worker.emit("info depth 9 multipv 2 score cp 18 pv d2d4 d7d5");
    worker.emit("bestmove e2e4");
    assert.equal(finalLines, null);
    assert.match(error, /полный и сопоставимый MultiPV/i);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("UCI chooses the latest complete same-depth MultiPV snapshot", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let result = null;
  try {
    engine.requestAnalysis({ fen: START, multipv: 2, depth: 10, onComplete: (lines) => { result = lines; } });
    const worker = runtime.workers[0];
    ready(engine, worker);
    worker.emit("info depth 8 multipv 1 score cp 25 pv e2e4 e7e5");
    worker.emit("info depth 8 multipv 2 score cp 18 pv d2d4 d7d5");
    worker.emit("info depth 9 multipv 1 score cp 22 pv e2e4 c7c5");
    worker.emit("bestmove e2e4");
    assert.deepEqual(result.map((line) => [line.multipv, line.depth, line.uci]), [
      [1, 8, "e2e4"], [2, 8, "d2d4"]
    ]);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("UCI handles a terminal position without an infinite analysis mode", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let result = null;
  try {
    engine.requestAnalysis({ fen: MATE, depth: 40, onComplete: (lines) => { result = lines; } });
    const worker = runtime.workers[0];
    ready(engine, worker);
    assert.ok(worker.commands.includes("go depth 40"));
    worker.emit("bestmove (none)");
    assert.deepEqual(result, []);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("UCI rejects malformed FEN before starting a Worker", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let error = "";
  try {
    engine.requestAnalysis({ fen: "not a fen", onError: (message) => { error = message; } });
    assert.match(error, /Некорректная FEN/i);
    assert.equal(runtime.workers.length, 0);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("UCI rejects an undefined searchmoves entry before starting a Worker", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let error = "";
  try {
    engine.requestAnalysis({ fen: START, rootMoves: [undefined], onError: (message) => { error = message; } });
    assert.match(error, /searchmoves содержит нелегальный ход/i);
    assert.equal(runtime.workers.length, 0);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("UCI rejects a returned MultiPV root outside requested searchmoves", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let error = "";
  try {
    engine.requestAnalysis({ fen: START, multipv: 1, depth: 10, rootMoves: ["e2e4"], onError: (message) => { error = message; } });
    const worker = runtime.workers[0];
    ready(engine, worker);
    worker.emit("info depth 10 multipv 1 score cp 20 pv d2d4 d7d5");
    worker.emit("bestmove d2d4");
    assert.match(error, /нелегальный ход в principal variation/i);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("UCI rejects an illegal continuation inside a returned PV", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let error = "";
  try {
    engine.requestAnalysis({ fen: START, multipv: 1, depth: 10, onError: (message) => { error = message; } });
    const worker = runtime.workers[0];
    ready(engine, worker);
    worker.emit("info depth 10 multipv 1 score cp 20 pv e2e4 a1a8");
    worker.emit("bestmove e2e4");
    assert.match(error, /полный и сопоставимый MultiPV/i);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("UCI rejects bestmove that disagrees with the completed MultiPV snapshot", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let error = "";
  try {
    engine.requestAnalysis({ fen: START, multipv: 1, depth: 10, onError: (message) => { error = message; } });
    const worker = runtime.workers[0];
    ready(engine, worker);
    worker.emit("info depth 10 multipv 1 score cp 20 pv e2e4 e7e5");
    worker.emit("bestmove d2d4");
    assert.match(error, /не совпал с завершённым MultiPV/i);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});
~~~~~

## test/uci-watchdog.test.js

~~~~~text
import test from "node:test";
import assert from "node:assert/strict";
import { UciEngine } from "../src/uciEngine.js";

const START_POSITION = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function installFakeRuntime() {
  const originalWorker = globalThis.Worker;
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const workers = [];
  const timers = [];

  globalThis.Worker = class FakeWorker {
    commands = [];
    terminated = false;

    constructor(url) {
      this.url = url;
      workers.push(this);
    }

    postMessage(command) { this.commands.push(command); }
    terminate() { this.terminated = true; }
  };
  globalThis.setTimeout = (callback, delay) => {
    const timer = { callback, delay, cleared: false };
    timers.push(timer);
    return timer;
  };
  globalThis.clearTimeout = (timer) => {
    if (timer) timer.cleared = true;
  };

  return {
    workers,
    timers,
    restore() {
      globalThis.Worker = originalWorker;
      globalThis.setTimeout = originalSetTimeout;
      globalThis.clearTimeout = originalClearTimeout;
    }
  };
}

test("Full startup failure does not switch engines or accept stale watchdog callbacks", () => {
  const runtime = installFakeRuntime();
  const engine = new UciEngine("stockfish-full.js", 25);
  let errors = 0;
  try {
    engine.requestAnalysis({ fen: START_POSITION, onError: () => { errors += 1; } });
    const staleStartupTimer = runtime.timers[0];
    const fullWorker = runtime.workers[0];

    fullWorker.onerror({ message: "full worker failed" });
    assert.equal(runtime.workers.length, 1);
    assert.equal(engine.worker, null);
    assert.equal(errors, 1);
    assert.equal(staleStartupTimer.cleared, true);

    // Simulate a callback already queued when clearTimeout ran.
    staleStartupTimer.callback();

    assert.equal(engine.worker, null);
    assert.equal(errors, 1);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("Full analysis failure does not retry on Lite or accept a stale watchdog", () => {
  const runtime = installFakeRuntime();
  const engine = new UciEngine("stockfish-full.js", 25);
  let errors = 0;
  try {
    engine.requestAnalysis({ fen: START_POSITION, onError: () => { errors += 1; } });
    const fullWorker = runtime.workers[0];
    fullWorker.onmessage({ data: "uciok" });
    fullWorker.onmessage({ data: "readyok" });
    const staleSearchTimer = runtime.timers.at(-1);
    const retriedJob = engine.active;
    assert.equal(staleSearchTimer.delay, 90000);

    fullWorker.onerror({ message: "full worker failed during search" });
    assert.equal(runtime.workers.length, 1);
    assert.equal(engine.worker, null);
    assert.equal(engine.active, null);
    assert.equal(errors, 1);

    // Simulate the old analysis timeout callback running after the retry began.
    staleSearchTimer.callback();

    assert.equal(engine.worker, null);
    assert.equal(engine.active, null);
    assert.notEqual(engine.active, retriedJob);
    assert.equal(errors, 1);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});
~~~~~

## vite.config.js

~~~~~text
import { defineConfig } from "vite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

function injectPrecacheAssets() {
  return {
    name: "repsachess-precache-assets",
    closeBundle() {
      const output = resolve(process.cwd(), "dist", "app");
      const assetsDir = resolve(output, "assets");
      const assets = readdirSync(assetsDir)
        .filter((name) => /\.(?:js|css)$/.test(name))
        .map((name) => "assets/" + name);
      const cacheVersion = createHash("sha256").update(assets.slice().sort().join("\n")).digest("hex").slice(0, 12);
      const serviceWorkerPath = resolve(output, "sw.js");
      const serviceWorker = readFileSync(serviceWorkerPath, "utf8")
        .replace("const BUILD_ASSETS = []", "const BUILD_ASSETS = " + JSON.stringify(assets))
        .replace(/const CACHE_NAME = "repsachess-shell-[^"]+";/,
          'const CACHE_NAME = "repsachess-shell-' + cacheVersion + '";');
      writeFileSync(serviceWorkerPath, serviceWorker);
    }
  };
}

export default defineConfig({
  plugins: [injectPrecacheAssets()],
  base: process.env.REPSACHESS_BASE_PATH || "/",
  build: {
    outDir: "dist/app",
    emptyOutDir: true,
    sourcemap: true
  },
  server: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp"
    }
  }
});
~~~~~
