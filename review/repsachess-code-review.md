# repsachess — исходники для проверки

Файлов: 42. Снимок создан из текущего Git checkout.
Бинарные файлы и node_modules исключены; JavaScript Stockfish включён.

## .gitattributes

~~~~~text
* text=auto
android/gradlew text eol=lf
android/gradlew.bat text eol=crlf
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
          node-version: 22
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

## .gitignore

~~~~~text
node_modules/
.cache/
.gradle-local/
android/.gradle/
tools/
release/
dist/*
!dist/repsachess-android.apk
!dist/repsachess-windows.exe
android/app/build/
android/app/src/main/assets/
~~~~~

## android/app/build.gradle

~~~~~text
plugins {
    id "com.android.application"
}

android {
    namespace "com.repsachess.app"
    compileSdk 33

    defaultConfig {
        applicationId "com.repsachess.app"
        minSdk 24
        targetSdk 33
        versionCode 2
        versionName "0.1.1"
    }

    buildTypes {
        release {
            minifyEnabled false
        }
    }
}

dependencies {
    implementation "androidx.webkit:webkit:1.7.0"
}

tasks.register("copyWebApp", Copy) {
    from("$rootDir/../dist/app")
    into("$projectDir/src/main/assets")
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
        android:label="repsachess"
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
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import java.io.IOException;
import java.io.InputStream;

public final class MainActivity extends Activity {
    private WebView webView;
    private WebViewAssetLoader assetLoader;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        window.setStatusBarColor(Color.rgb(16, 19, 17));
        window.setNavigationBarColor(Color.rgb(16, 19, 17));
        window.getDecorView().setSystemUiVisibility(0);

        assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setLoadsImagesAutomatically(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        webView.setBackgroundColor(Color.rgb(16, 19, 17));
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("/engine/stockfish-19-lite-single.wasm".equals(uri.getPath())) {
                    try {
                        InputStream wasm = getAssets().open("engine/stockfish-19-lite-single.wasm");
                        return new WebResourceResponse("application/wasm", null, wasm);
                    } catch (IOException ignored) {
                        return null;
                    }
                }
                return assetLoader.shouldInterceptRequest(uri);
            }
        });

        setContentView(webView);
        webView.loadUrl("https://appassets.androidplatform.net/index.html");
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
    id "com.android.application" version "7.4.2" apply false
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
distributionSha256Sum=f6b8596b10cce501591e92f229816aa4046424f3b24d771751b06779d58c8ec4
distributionUrl=https\://services.gradle.org/distributions/gradle-7.5.1-bin.zip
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

The Android host is a thin native WebView wrapper around the same local app bundle used by the desktop and PWA builds. The engine is loaded from the packaged assets; the app does not need network access.

The project uses Android Gradle Plugin 7.4.2 with Gradle 7.5.1, JDK 17, Android SDK Platform 33, and Build Tools 33.0.2. Run npm run package:android from the repository root. The command builds the web bundle, copies it into Android assets, assembles the debug APK, and copies it to dist/repsachess-android.apk.

The debug APK is installable for local use. A signed release package needs the user's release signing key.

## Preparing the local toolchain

The packaging script expects JDK 17 under `tools/jdk17` (a child folder containing `bin/java.exe`) and the Android SDK under `tools/android-sdk`. Install SDK Platform 33 and Build Tools 33.0.2 there before running the command. The `tools/` directory is intentionally ignored by Git because it contains machine-specific SDK/JDK files; a fresh clone therefore needs this setup step. Gradle dependencies are resolved by the wrapper on first build.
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
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json"
};

async function serveApp() {
  const root = path.join(app.getAppPath(), "dist", "app");
  server = http.createServer(async (request, response) => {
    try {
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
        contents = await fs.readFile(filename);
      } catch {
        filename = path.join(root, "index.html");
        contents = await fs.readFile(filename);
      }

      response.writeHead(200, {
        "Content-Type": mimeTypes[path.extname(filename)] || "application/octet-stream",
        "Cache-Control": "no-store",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp"
      });
      response.end(contents);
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

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  await window.loadURL(devUrl || await serveApp());
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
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

## package.json

~~~~~text
{
  "name": "repsachess",
  "version": "0.1.1",
  "private": true,
  "description": "Offline chess analysis with a creative-move layer",
  "main": "electron/main.cjs",
  "type": "module",
  "license": "GPL-3.0",
  "scripts": {
    "copy:engine": "node scripts/copy-engine.cjs",
    "postinstall": "node scripts/install-electron.cjs",
    "predev": "npm run copy:engine",
    "dev": "vite --host 127.0.0.1",
    "build": "npm run copy:engine && vite build",
    "build:pages": "npm run copy:engine && vite build --base=/repsachess-tal-style/",
    "bundle:review": "node scripts/build-review-bundle.cjs",
    "preview": "vite preview --host 127.0.0.1",
    "test": "node --test",
    "test:engine": "node scripts/smoke-engine.cjs",
    "test:web": "npm run build && node scripts/smoke-web.mjs",
    "test:pages": "npm run build:pages && node scripts/smoke-pages.mjs",
    "desktop:dev": "node scripts/desktop-dev.cjs",
    "package:windows": "npm run build && node scripts/package-windows.cjs",
    "package:linux": "npm run build && electron-builder --linux AppImage --x64 --publish never && node scripts/copy-linux-artifact.cjs",
    "package:android": "npm run build && node scripts/package-android.cjs"
  },
  "dependencies": {},
  "devDependencies": {
    "chess.js": "^1.4.0",
    "electron": "^45.6.1",
    "electron-builder": "^26.18.0",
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
    "win": {
      "target": [
        {
          "target": "portable",
          "arch": [
            "x64"
          ]
        }
      ],
      "artifactName": "repsachess-windows.exe"
    },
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
    },
    "portable": {
      "artifactName": "repsachess-windows.exe"
    }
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

## public/engine/NOTICE.txt

~~~~~text
Stockfish.js 19 lite single-threaded WebAssembly engine. GPL-3.0. Source: https://github.com/nmrugg/stockfish.js
~~~~~

## public/engine/stockfish-19-lite-single.js

~~~~~text
/*!
 * Stockfish.js 19 (c) 2026, Chess.com, LLC
 * https://github.com/nmrugg/stockfish.js
 * License: GPLv3
 *
 * Based on Stockfish (c) T. Romstad, M. Costalba, J. Kiiski, G. Linscott and other contributors.
 * https://github.com/official-stockfish/Stockfish
 *
 * Nets by Chris Bao (sscg13)
 * https://tests.stockfishchess.org/nns?network_name=nn-61e7af4bb97d
 */
!function(){function e(){var e,t=(e=globalThis.document?.currentScript?.src,async function(t={}){var r=t,n=!!globalThis.window,a=!!globalThis.WorkerGlobalScope,o=globalThis.process?.versions?.node&&"renderer"!=globalThis.process?.type;"undefined"!=typeof global&&"[object process]"===Object.prototype.toString.call(global.process)&&"undefined"!=typeof fetch&&("undefined"==typeof XMLHttpRequest&&(global.XMLHttpRequest=function(){var e,t={readyState:0,status:0,onerror:null,onreadystatechange:null,onload:null,open:function(t,r){e=r},send:function(){require("fs").readFile(e,function(e,r){t.readyState=4,e?(t.status=404,t.onerror(e)):(t.status=200,t.response=r,t.onreadystatechange(),t.onload())})}};return t}),fetch=null),r.print=function(e){r.listener&&r.listener(e)},r.printErr=function(e){r.listener&&r.listener(e)},r.terminate=function(){"undefined"!=typeof PThread&&PThread.Ha()};var i=[],s="./this.program",f=(e,t)=>{throw t};"undefined"!=typeof __filename?e=__filename:a&&(e=self.location.href);var u,l,c="";if(o){var d=require("node:fs");c=__dirname+"/",l=e=>(e=y(e)?new URL(e):e,d.readFileSync(e)),u=async e=>(e=y(e)?new URL(e):e,d.readFileSync(e,void 0)),process.argv.length>1&&(s=process.argv[1].replace(/\\/g,"/")),i=process.argv.slice(2),f=(e,t)=>{throw process.exitCode=e,t}}else if(n||a){try{c=new URL(".",e).href}catch{}a&&(l=e=>{var t=new XMLHttpRequest;return t.open("GET",e,!1),t.responseType="arraybuffer",t.send(null),new Uint8Array(t.response)}),u=async e=>{if((e=await fetch(e,{credentials:"same-origin"})).ok)return e.arrayBuffer();throw Error(e.status+" : "+e.url)}}var h,m,w=function(){}.bind(),p=function(){}.bind(),v=!1,y=e=>e.startsWith("file://");function g(){if(!S?.buffer?.resizable){var e=Ke.buffer;S=new Int8Array(e),ge=new Int16Array(e),pe=new Uint8Array(e),F=new Int32Array(e),ve=new Uint32Array(e),be=new Float64Array(e),ye=new BigInt64Array(e)}}function b(e){throw p(e=`Aborted(${e})`),v=!0,new WebAssembly.RuntimeError(e+". Build with -sASSERTIONS for more info.")}class k{name="ExitStatus";constructor(e){this.message=`Program terminated with exit(${e})`,this.status=e}}var S,F,T=()=>{var e=F[+Se>>2];return Se+=4,e},M=(e,t)=>{for(var r=0,n=e.length-1;n>=0;n--){var a=e[n];"."===a?e.splice(n,1):".."===a?(e.splice(n,1),r++):r&&(e.splice(n,1),r--)}if(t)for(;r;r--)e.unshift("..");return e},x=e=>{var t="/"===e.charAt(0),r="/"===e.slice(-1);return(e=M(e.split("/").filter(e=>!!e),!t).join("/"))||t||(e="."),e&&r&&(e+="/"),(t?"/":"")+e},I=e=>{var t=/^(\/?|)([\s\S]*?)((?:\.{1,2}|[^\/]+?|)(\.[^.\/]*|))(?:[\/]*)$/.exec(e).slice(1);return e=t[0],t=t[1],e||t?(t&&=t.slice(0,-1),e+t):"."},A=e=>(A=(()=>{if(o){var e=require("node:crypto");return t=>(e.randomFillSync(t),0)}return e=>(crypto.getRandomValues(e),0)})())(e),E=globalThis.TextDecoder&&new TextDecoder,G=(e,t=0)=>{for(var r=t,n=r+NaN;e[r]&&!(r>=n);)++r;if(r-t>16&&e.buffer&&E)return E.decode(e.subarray(t,r));for(n="";t<r;){var a=e[t++];if(128&a){var o=63&e[t++];if(192==(224&a))n+=String.fromCharCode((31&a)<<6|o);else{var i=63&e[t++];(a=224==(240&a)?(15&a)<<12|o<<6|i:(7&a)<<18|o<<12|i<<6|63&e[t++])<65536?n+=String.fromCharCode(a):(a-=65536,n+=String.fromCharCode(55296|a>>10,56320|1023&a))}}else n+=String.fromCharCode(a)}return n},_=[],C=e=>{for(var t=0,r=0;r<e.length;++r){var n=e.charCodeAt(r);n<=127?t++:n<=2047?t+=2:n>=55296&&n<=57343?(t+=4,++r):t+=3}return t},L=(e,t,r,n)=>{if(!(n>0))return 0;var a=r;n=r+n-1;for(var o=0;o<e.length;++o){var i=e.codePointAt(o);if(i<=127){if(r>=n)break;t[r++]=i}else if(i<=2047){if(r+1>=n)break;t[r++]=192|i>>6,t[r++]=128|63&i}else if(i<=65535){if(r+2>=n)break;t[r++]=224|i>>12,t[r++]=128|i>>6&63,t[r++]=128|63&i}else{if(r+3>=n)break;t[r++]=240|i>>18,t[r++]=128|i>>12&63,t[r++]=128|i>>6&63,t[r++]=128|63&i,o++}}return t[r]=0,r-a},D=[];function U(e,t){D[e]={input:[],output:[],R:t},ie(e,P)}var P={open(e){var t=D[e.node.rdev];if(!t)throw new H(43);e.tty=t,e.seekable=!1},close(e){e.tty.R.fsync(e.tty)},fsync(e){e.tty.R.fsync(e.tty)},read(e,t,r,n){if(!e.tty||!e.tty.R.ha)throw new H(60);for(var a=0,o=0;o<n;o++){try{var i=e.tty.R.ha(e.tty)}catch(e){throw new H(29)}if(void 0===i&&!a)throw new H(6);if(null==i)break;if(a++,t[r+o]=i,10===i)break}return a&&(e.node.atime=Date.now()),a},write(e,t,r,n){if(!e.tty||!e.tty.R.ea)throw new H(60);try{for(var a=0;a<n;a++)e.tty.R.ea(e.tty,t[r+a])}catch(e){throw new H(29)}return n&&(e.node.mtime=e.node.ctime=Date.now()),a}},j={ha(){e:{if(!_.length){var e=null;if(o){var t=Buffer.alloc(256),r=0,n=process.stdin.fd;try{r=d.readSync(n,t,0,256)}catch(e){if(!e.toString().includes("EOF"))throw e;r=0}r>0&&(e=t.slice(0,r).toString("utf-8"))}else globalThis.window?.prompt&&null!==(e=window.prompt("Input: "))&&(e+="\n");if(!e){e=null;break e}t=Array(C(e)+1),e=L(e,t,0,t.length),t.length=e,_=t}e=_.shift()}return e},ea(e,t){null===t||10===t?(w(G(e.output)),e.output=[]):0!=t&&e.output.push(t)},fsync(e){e.output?.length>0&&(w(G(e.output)),e.output=[])},qa:()=>({Aa:25856,Ca:5,za:191,Ba:35387,ya:[3,28,127,21,4,0,1,0,17,19,26,0,18,15,23,22,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]}),ra:()=>0,sa:()=>[24,80]},R={ea(e,t){null===t||10===t?(p(G(e.output)),e.output=[]):0!=t&&e.output.push(t)},fsync(e){e.output?.length>0&&(p(G(e.output)),e.output=[])}},N={N:null,P:()=>N.createNode(null,"/",16895,0),createNode(e,t,r,n){if(24576==(61440&r)||4096==(61440&r))throw new H(63);return N.N||(N.N={dir:{node:{T:N.G.T,S:N.G.S,lookup:N.G.lookup,V:N.G.V,rename:N.G.rename,unlink:N.G.unlink,rmdir:N.G.rmdir,readdir:N.G.readdir,symlink:N.G.symlink},stream:{M:N.F.M}},file:{node:{T:N.G.T,S:N.G.S},stream:{M:N.F.M,read:N.F.read,write:N.F.write,ja:N.F.ja,la:N.F.la}},link:{node:{T:N.G.T,S:N.G.S,readlink:N.G.readlink},stream:{}},ga:{node:{T:N.G.T,S:N.G.S},stream:oe}}),16384==(61440&(r=Q(e,t,r,n)).mode)?(r.G=N.N.dir.node,r.F=N.N.dir.stream,r.I={}):32768==(61440&r.mode)?(r.G=N.N.file.node,r.F=N.N.file.stream,r.J=0,r.I=N.na??(N.na=new Uint8Array(0))):40960==(61440&r.mode)?(r.G=N.N.link.node,r.F=N.N.link.stream):8192==(61440&r.mode)&&(r.G=N.N.ga.node,r.F=N.N.ga.stream),r.atime=r.mtime=r.ctime=Date.now(),e&&(e.I[t]=r,e.atime=e.mtime=e.ctime=r.atime),r},G:{T(e){var t={};return t.dev=8192==(61440&e.mode)?e.id:1,t.ino=e.id,t.mode=e.mode,t.nlink=1,t.uid=0,t.gid=0,t.rdev=e.rdev,16384==(61440&e.mode)?t.size=4096:32768==(61440&e.mode)?t.size=e.J:40960==(61440&e.mode)?t.size=e.link.length:t.size=0,t.atime=new Date(e.atime),t.mtime=new Date(e.mtime),t.ctime=new Date(e.ctime),t.blksize=4096,t.blocks=Math.ceil(t.size/t.blksize),t},S(e,t){for(var r of["mode","atime","mtime","ctime"])null!=t[r]&&(e[r]=t[r]);void 0!==t.size&&(t=t.size,e.J!=t&&(r=e.I,e.I=new Uint8Array(t),e.I.set(r.subarray(0,Math.min(t,e.J))),e.J=t))},lookup(){throw N.X||(N.X=new H(44),N.X.stack="<generic error, no stack>"),N.X},V:(e,t,r,n)=>N.createNode(e,t,r,n),rename(e,t,r){try{var n=K(t,r)}catch(e){}if(n){if(16384==(61440&e.mode))for(var a in n.I)throw new H(55);if(a=Z(n.parent.id,n.name),z[a]===n)z[a]=n.U;else for(a=z[a];a;){if(a.U===n){a.U=n.U;break}a=a.U}}delete e.parent.I[e.name],t.I[r]=e,e.name=r,t.ctime=t.mtime=e.parent.ctime=e.parent.mtime=Date.now()},unlink(e,t){delete e.I[t],e.ctime=e.mtime=Date.now()},rmdir(e,t){var r,n=K(e,t);for(r in n.I)throw new H(55);delete e.I[t],e.ctime=e.mtime=Date.now()},readdir:e=>[".","..",...Object.keys(e.I)],symlink:(e,t,r)=>((e=N.createNode(e,t,41471,0)).link=r,e),readlink(e){if(40960!=(61440&e.mode))throw new H(28);return e.link}},F:{read:(e,t,r,n,a)=>a>=e.node.J?0:(n=Math.min(e.node.J-a,n),t.set(e.node.I.subarray(a,a+n),r),n),write(e,t,r,n,a,o){if(t.buffer===S.buffer&&(o=!1),!n)return 0;if((e=e.node).mtime=e.ctime=Date.now(),o)e.I=t.subarray(r,r+n),e.J=n;else if(e.J||a){o=a+n;var i=e.I.length;i>=o||(o=Math.max(o,i*(i<1048576?2:1.125)>>>0),i&&(o=Math.max(o,256)),i=e.I.subarray(0,e.J),e.I=new Uint8Array(o),e.I.set(i)),e.I.set(t.subarray(r,r+n),a),e.J=Math.max(e.J,a+n)}else e.I=t.slice(r,r+n),e.J=n;return n},M(e,t,r){if(1===r?t+=e.position:2===r&&32768==(61440&e.node.mode)&&(t+=e.node.J),t<0)throw new H(28);return t},ja(e,t,r,n,a){if(32768!=(61440&e.node.mode))throw new H(43);if(e=e.node.I,2&a||e.buffer!==S.buffer){if(n=!0,b(),!(a=void 0))throw new H(48);e&&((r>0||r+t<e.length)&&(e=e.subarray?e.subarray(r,r+t):Array.prototype.slice.call(e,r,r+t)),S.set(e,a))}else n=!1,a=e.byteOffset;return{Ga:a,xa:n}},la:(e,t,r,n)=>(N.F.write(e,t,0,n,r,!1),0)}},O=null,$={},W=[],q=1,z=null,B=!1,J=!0,H=class{name="ErrnoError";constructor(e){this.L=e}},V=class{shared={};node=null;get flags(){return this.shared.flags}set flags(e){this.shared.flags=e}get position(){return this.shared.position}set position(e){this.shared.position=e}},X=class{G={};F={};W=null;listeners=null;fa=0;constructor(e,t,r,n){e||=this,this.parent=e,this.P=e.P,this.id=q++,this.name=t,this.mode=r,this.rdev=n,this.atime=this.mtime=this.ctime=Date.now()}get read(){return!(365&~this.mode)}set read(e){e?this.mode|=365:this.mode&=-366}get write(){return!(146&~this.mode)}set write(e){e?this.mode|=146:this.mode&=-147}va(){if(this.listeners){var e;for(t of this.listeners)t.exclusive?(e||=[]).push(t):t.ma(32);if(e){var t=(this.fa||0)%e.length;this.fa=t+1,e[t].ma(32)}}}};function Y(e,t={}){if(!e)throw new H(44);t.Z??(t.Z=!0),"/"===e.charAt(0)||(e="//"+e);var r=0;e:for(;r<40;r++){e=e.split("/").filter(e=>!!e);for(var n=O,a="/",o=0;o<e.length;o++){var i=o===e.length-1;if(i&&t.parent)break;if("."!==e[o])if(".."===e[o]){if(a=I(a),n===n.parent){e=a+"/"+e.slice(o+1).join("/"),r--;continue e}n=n.parent}else{a=x(a+"/"+e[o]);try{n=K(n,e[o])}catch(e){if(44===e?.L&&i&&t.ua)return{path:a};throw e}if(!n.W||i&&!t.Z||(n=n.W.root),40960==(61440&n.mode)&&(!i||t.Y)){if(!n.G.readlink)throw new H(52);"/"===(n=n.G.readlink(n)).charAt(0)||(n=I(a)+"/"+n),e=n+"/"+e.slice(o+1).join("/");continue e}}}return{path:a,node:n}}throw new H(32)}function Z(e,t){for(var r=0,n=0;n<t.length;n++)r=(r<<5)-r+t.charCodeAt(n)|0;return(e+r>>>0)%z.length}function K(e,t){var r=16384==(61440&e.mode)?(r=ee(e,"x"))?r:e.G.lookup?0:2:54;if(r)throw new H(r);for(r=z[Z(e.id,t)];r;r=r.U){var n=r.name;if(r.parent.id===e.id&&n===t)return r}return e.G.lookup(e,t)}function Q(e,t,r,n){return t=Z((e=new X(e,t,r,n)).parent.id,e.name),e.U=z[t],z[t]=e}function ee(e,t){return J?0:t.includes("r")&&!(292&e.mode)||t.includes("w")&&!(146&e.mode)||t.includes("x")&&!(73&e.mode)?2:0}function te(e,t){if(16384!=(61440&e.mode))return 54;try{return K(e,t),20}catch(e){}return ee(e,"wx")}function re(e){if(!(e=W[e]))throw new H(8);return e}function ne(e,t=-1){if(e=Object.assign(new V,e),-1==t)e:{for(t=0;t<=4096;t++)if(!W[t])break e;throw new H(33)}return e.fd=t,W[t]=e}function ae(e,t){var r=void 0,n=r?null:e;if(r??=e.G.S,!r)throw new H(63);try{r(n,t)}catch(e){if(e instanceof RangeError)throw new H(22);throw e}}var oe={open(e){e.F=$[e.node.rdev].F,e.F.open?.(e)},M(){throw new H(70)}};function ie(e,t){$[e]={F:t}}function se(e,t){var r="/"===t;if(r&&O)throw new H(10);if(!r&&t){var n=Y(t,{Z:!1});if(t=n.path,(n=n.node).W)throw new H(10);if(16384!=(61440&n.mode))throw new H(54)}t={type:e,Fa:{},ka:t,ta:[]},(e=e.P(t)).P=t,t.root=e,r?O=e:n&&(n.W=t,n.P&&n.P.ta.push(t))}function fe(e,t,r){var n=Y(e,{parent:!0}).node;if(!(e=e&&e.match(/([^\/]+|\/)\/*$/)[1]))throw new H(28);if("."===e||".."===e)throw new H(20);var a=te(n,e);if(a)throw new H(a);if(!n.G.V)throw new H(63);return n.G.V(n,e,t,r)}function ue(e){return fe(e,16895,0)}function le(e,t,r){void 0===r&&(r=t,t=438),fe(e,8192|t,r)}function ce(e,t){if(!((...e)=>{for(var t="",r=!1,n=e.length-1;n>=-1&&!r;n--){if("string"!=typeof(r=n>=0?e[n]:"/"))throw new TypeError("Arguments to path.resolve must be strings");if(!r)return"";t=r+"/"+t,r="/"===r.charAt(0)}return(r?"/":"")+(t=M(t.split("/").filter(e=>!!e),!r).join("/"))||"."})(e))throw new H(44);var r=Y(t,{parent:!0}).node;if(!r)throw new H(44);var n=te(r,t=t&&t.match(/([^\/]+|\/)\/*$/)[1]);if(n)throw new H(n);if(!r.G.symlink)throw new H(63);r.G.symlink(r,t,e)}function de(e,t,r=438){if(""===e)throw new H(44);if("string"==typeof t){var n={r:0,"r+":2,w:577,"w+":578,a:1089,"a+":1090}[t];if(void 0===n)throw Error(`Unknown file open mode: ${t}`);t=n}if(r=64&t?4095&r|32768:0,"object"==typeof e)n=e;else{var a=e.endsWith("/"),o=Y(e,{Y:!(131072&t),ua:!0});n=o.node,e=o.path}if(o=!1,64&t)if(n){if(128&t)throw new H(20)}else{if(a)throw new H(31);n=fe(e,511|r,0),o=!0}if(!n)throw new H(44);if(8192==(61440&n.mode)&&(t&=-513),65536&t&&16384!=(61440&n.mode))throw new H(54);if(!o&&(n?40960==(61440&n.mode)?a=32:(a=["r","w","rw"][3&t],512&t&&(a+="w"),a=16384==(61440&n.mode)&&("r"!==a||576&t)?31:ee(n,a)):a=44,a))throw new H(a);if(512&t&&!o){if(16384==(61440&(a="string"==typeof(a=n)?Y(a,{Y:!0}).node:a).mode))throw new H(31);if(32768!=(61440&a.mode))throw new H(28);if(e=ee(a,"w"))throw new H(e);ae(a,{size:0,timestamp:Date.now()})}e:{for(a=n;;){if(a===a.parent){a=a.P.ka;var i=i?"/"!==a[a.length-1]?`${a}/${i}`:a+i:a;break e}i=i?`${a.name}/${i}`:a.name,a=a.parent}i=void 0}return(t=ne({node:n,path:i,flags:-131713&t,seekable:!0,position:0,F:n.F,wa:[],error:!1})).F.open&&t.F.open(t),o&&(r&=511,ae(n="string"==typeof n?Y(n,{Y:!0}).node:n,{mode:4095&r|-4096&n.mode,ctime:Date.now(),Da:void 0})),t}function he(e,t,r){if(null===e.fd)throw new H(8);if(!e.seekable||!e.F.M)throw new H(70);if(0!=r&&1!=r&&2!=r)throw new H(28);e.position=e.F.M(e,t,r),e.wa=[]}function me(e,t,r,n){var a=void 0;if(n<0||a<0)throw new H(28);if(null===e.fd)throw new H(8);if(!(2097155&e.flags))throw new H(8);if(16384==(61440&e.node.mode))throw new H(31);if(!e.F.write)throw new H(28);e.seekable&&1024&e.flags&&he(e,0,2);var o=void 0!==a;if(o){if(!e.seekable)throw new H(70)}else a=e.position;return t=e.F.write(e,t,r,n,a,void 0),o||(e.position+=t),t}function we(e,t){e=x("/dev/"+e);var r=(e=>{var t=0;return e&&(t|=365),t})(!!t);we.ia??(we.ia=64);var n=we.ia++<<8;ie(n,{open(e){e.seekable=!1},close(){},read(e,r,n,a){for(var o=0,i=0;i<a;i++){try{var s=t()}catch(e){throw new H(29)}if(void 0===s&&!o)throw new H(6);if(null==s)break;o++,r[n+i]=s}return o&&(e.node.atime=Date.now()),o},write(e,t,r,n){for(var a=0;a<n;a++)try{(void 0)(t[r+a])}catch(e){throw new H(29)}return n&&(e.node.mtime=e.node.ctime=Date.now()),a}}),le(e,r,n)}var pe,ve,ye,ge,be,ke,Se=void 0,Fe={},Te=e=>{if(!v)try{return e()}catch(e){e instanceof k||"unwind"==e||f(1,e)}},Me=[],xe={},Ie=()=>{if(!ke){var e,t={USER:"web_user",LOGNAME:"web_user",PATH:"/",PWD:"/",HOME:"/home/web_user",LANG:(globalThis.navigator?.language??"C").replace("-","_")+".UTF-8",_:s};for(e in xe)void 0===xe[e]?delete t[e]:t[e]=xe[e];var r=[];for(e in t)r.push(`${e}=${t[e]}`);ke=r}return ke},Ae=e=>{var t=C(e)+1,r=Je(t);return L(e,pe,r,t),r},Ee=e=>{try{e()}catch(e){b(e)}};function Ge(e){var t=(...t)=>{De.push(e);try{return e(...t)}finally{v||(De.pop(),Ce&&1===_e&&!De.length&&(_e=0,Ee(Xe),"undefined"!=typeof Fibers&&Fibers.Ja()))}};return je.set(e,t),t}var _e=0,Ce=null,Le=0,De=[],Ue=new Map,Pe=new Map,je=new Map,Re=0,Ne=null,Oe=[];z=Array(4096),se(N,"/"),ue("/tmp"),ue("/home"),ue("/home/web_user"),function(){ue("/dev"),ie(259,{read:()=>0,write:(e,t,r,n)=>n,M:()=>0}),le("/dev/null",259),U(1280,j),U(1536,R),le("/dev/tty",1280),le("/dev/tty1",1536);var e=new Uint8Array(1024),t=0,r=()=>(t||(A(e),t=e.byteLength),e[--t]);we("random",r),we("urandom",r),ue("/dev/shm"),ue("/dev/shm/tmp")}(),function(){ue("/proc");var e=ue("/proc/self");ue("/proc/self/fd"),se({P(){var t=Q(e,"fd",16895,73);return t.F={M:N.F.M},t.G={lookup(e,t){var r=re(e=+t);return(e={parent:null,P:{ka:"fake"},G:{readlink:()=>r.path},id:e+1}).parent=e},readdir:()=>Array.from(W.entries()).filter(([,e])=>e).map(([e])=>e.toString())},t}},"/proc/self/fd")}(),r.print&&(w=r.print),r.printErr&&(p=r.printErr),r.wasmBinary&&(h=r.wasmBinary),r.ccall=(e,t,n,a,o)=>{function i(e){return u&&Be(u),"string"===t?e?G(pe,e):"":"boolean"===t?!!e:e}var s={string:e=>{var t=0;return null!=e&&0!==e&&(t=Ae(e)),t},array:e=>{var t=Je(e.length);return S.set(e,t),t}};e=r["_"+e];var f=[],u=0;if(a)for(var l=0;l<a.length;l++){var c=s[n[l]];c?(u||=He(),f[l]=c(a[l])):f[l]=a[l]}return n=Ce,a=e(...f),o=o?.async,Ce!=n?new Promise((e,t)=>{Ne={resolve:e,reject:t}}).then(i):(a=i(a),o?Promise.resolve(a):a)};var $e,We,qe,ze,Be,Je,He,Ve,Xe,Ye,Ze,Ke,Qe,et={1222568:()=>{try{r.onDoneSearching()}catch(e){}}},tt={b:function(e,t,r){Se=r;try{var n=re(e);switch(t){case 0:var a=T();if(a<0)break;for(;W[a];)a++;return function(e,t=-1){return e=ne(e,t),e.F?.Ea?.(e),e}(n,a).fd;case 1:case 2:case 13:case 14:return 0;case 3:return n.flags;case 4:return a=T(),n.flags=-289793&n.flags|289792&a,0;case 12:return a=T(),ge[a+0>>1]=2,0}return-28}catch(e){if("ErrnoError"!==e.name)throw e;return-e.L}},r:function(e,t,r){Se=r;try{var n=re(e);switch(t){case 21509:case 21510:case 21511:case 21512:case 21524:case 21515:return n.tty?0:-59;case 21505:if(!n.tty)return-59;if(n.tty.R.qa){e=[3,28,127,21,4,0,1,0,17,19,26,0,18,15,23,22,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0];var a=T();F[a>>2]=25856,F[a+4>>2]=5,F[a+8>>2]=191,F[a+12>>2]=35387;for(var o=0;o<32;o++)S[a+o+17]=e[o]||0}return 0;case 21506:case 21507:case 21508:if(!n.tty)return-59;if(n.tty.R.ra)for(a=T(),e=[],o=0;o<32;o++)e.push(S[a+o+17]);return 0;case 21519:return n.tty?(a=T(),F[a>>2]=0):-59;case 21520:return n.tty?-28:-59;case 21537:case 21531:if(a=T(),!n.F.pa)throw new H(59);return n.F.pa(n,t,a);case 21523:return n.tty?(n.tty.R.sa&&(o=[24,80],a=T(),ge[a>>1]=o[0],ge[a+2>>1]=o[1]),0):-59;default:return-28}}catch(e){if("ErrnoError"!==e.name)throw e;return-e.L}},d:function(e,t,r,n){Se=n;try{var a=t=t?G(pe,t):"";if("/"===a.charAt(0))t=a;else{var o=-100===e?"/":re(e).path;if(0==a.length)throw new H(44);t=o+"/"+a}var i=n?T():0;return 64&r&&(i&=-19),de(t,r,i).fd}catch(e){if("ErrnoError"!==e.name)throw e;return-e.L}},i:()=>b(""),h:()=>{},k:(e,t)=>{if(Fe[e]&&(clearTimeout(Fe[e].id),delete Fe[e]),!t)return 0;var r=setTimeout(()=>{delete Fe[e],Te(()=>qe(e,performance.now()))},t);return Fe[e]={id:r,Ia:t},0},l:(e,t,r,n)=>{var a=(new Date).getFullYear(),o=new Date(a,0,1).getTimezoneOffset();a=new Date(a,6,1).getTimezoneOffset(),ve[e>>2]=60*Math.max(o,a),F[t>>2]=Number(o!=a),e=(t=e=>{var t=Math.abs(e);return`UTC${e>=0?"-":"+"}${String(Math.floor(t/60)).padStart(2,"0")}${String(t%60).padStart(2,"0")}`})(o),t=t(a),a<o?(L(e,pe,r,17),L(t,pe,n,17)):(L(e,pe,n,17),L(t,pe,r,17))},e:function(e,t,r){return e>=0&&e<=3?(ye[r>>3]=BigInt(Math.round(1e3*(0===e?Date.now():performance.now())*1e3)),0):28},j:(e,t,r)=>{Me.length=0;for(var n;n=pe[t++];){var a=105!=n;r+=(a&=112!=n)&&r%8?4:0,Me.push(112==n?ve[r>>2]:106==n?ye[r>>3]:105==n?F[r>>2]:be[r>>3]),r+=a?8:4}return et[e](...Me)},f:e=>{var t=pe.length;if((e>>>=0)>2147483648)return!1;for(var r=1;r<=4;r*=2){var n=t*(1+.2/r);n=Math.min(n,e+100663296);e:{n=(Math.min(2147483648,65536*Math.ceil(Math.max(e,n)/65536))-Ke.buffer.byteLength+65535)/65536|0;try{Ke.grow(n),g();var a=1;break e}catch(e){}a=void 0}if(a)return!0}return!1},s:function(e){return(e=>function(e){if(!v){if(0===_e){var t=!1,r=!1;e((e=0)=>{if(!v&&(Le=e,t=!0,r)){_e=2,Ee(()=>Ye(Ce)),"undefined"!=typeof MainLoop&&MainLoop.oa&&MainLoop.resume(),e=!1;try{var n=function(){var e=Pe.get(F[Ce+8>>2]);return e=je.get(e),Te(e)}()}catch(t){n=t,e=!0}var a=!1;if(!Ce){var o=Ne;o&&(Ne=null,(e?o.reject:o.resolve)(n),a=!0)}if(e&&!a)throw n}}),r=!0,t||(_e=1,Ce=function(){var e=ze(10485772),t=e+12;if(ve[e>>2]=t,ve[e+4>>2]=t+10485760,t=De[0],!Ue.has(t)){var r=Re++;Ue.set(t,r),Pe.set(r,t)}return t=Ue.get(t),F[e+8>>2]=t,e}(),"undefined"!=typeof MainLoop&&MainLoop.oa&&MainLoop.pause(),Ee(()=>Ve(Ce)))}else 2===_e?(_e=0,Ee(Ze),We(Ce),Ce=null,Oe.forEach(Te)):b(`invalid state: ${_e}`);return Le}}(async t=>{t(await e())}))(()=>new Promise(t=>setTimeout(t,e)))},m:(e,t)=>{var r,n=0,a=0;for(r of Ie()){var o=t+n;ve[e+a>>2]=o,n+=L(r,pe,o,1/0)+1,a+=4}return 0},n:(e,t)=>{var r=Ie();for(var n of(ve[e>>2]=r.length,e=0,r))e+=C(n)+1;return ve[t>>2]=e,0},a:e=>{f(e,new k(e))},c:function(e){try{var t=re(e);if(null===t.fd)throw new H(8);t.da&&(t.da=null),t.node?.va();try{t.F.close&&t.F.close(t)}catch(e){throw e}finally{W[t.fd]=null}return t.fd=null,0}catch(e){if("ErrnoError"!==e.name)throw e;return e.L}},q:function(e,t,r,n){try{e:{var a=re(e);e=t;for(var o,i=t=0;i<r;i++){var s=ve[e>>2],f=ve[e+4>>2];e+=8;try{var u=a,l=s,c=f,d=o,h=S;if(c<0||d<0)throw new H(28);if(null===u.fd)throw new H(8);if(1==(2097155&u.flags))throw new H(8);if(16384==(61440&u.node.mode))throw new H(31);if(!u.F.read)throw new H(28);var m=void 0!==d;if(m){if(!u.seekable)throw new H(70)}else d=u.position;var w=u.F.read(u,h,l,c,d);m||(u.position+=w);var p=w}catch(e){if(t>0&&e instanceof H&&(6==e.L||6==e.L))break;throw e}if(p<0){var v=-1;break e}if(t+=p,p<f)break;void 0!==o&&(o+=p)}v=t}return ve[n>>2]=v,0}catch(e){if("ErrnoError"!==e.name)throw e;return e.L}},o:function(e,t,r,n){t=t<-9007199254740992||t>9007199254740992?NaN:Number(t);try{if(isNaN(t))return 22;var a=re(e);return he(a,t,r),ye[n>>3]=BigInt(a.position),a.da&&!t&&0===r&&(a.da=null),0}catch(e){if("ErrnoError"!==e.name)throw e;return e.L}},p:function(e,t,r,n){try{var a=re(e);if(e=t,1==r)var o=me(a,S,ve[e>>2],ve[e+4>>2]);else{for(var i=t=0,s=e;i<r;i++,s+=8)t+=ve[s+4>>2];var f=new Uint8Array(t);for(i=s=0;i<r;i++,e+=8){var u=ve[e>>2],l=ve[e+4>>2];f.set(pe.subarray(u,u+l),s),s+=l}o=me(a,f,0,t)}return ve[n>>2]=o,0}catch(e){if("ErrnoError"!==e.name)throw e;return e.L}},g:e=>{f(e,new k(e))}};return Qe=await async function(){function e(e){var t=Qe=e.exports;e={};for(let[r,n]of Object.entries(t))"function"==typeof n?(t=Ge(n),e[r]=t):e[r]=n;return e=Qe=e,$e=r._main=e.v,r._command=e.w,r._isSearching=e.x,We=e.y,qe=e.z,ze=e.A,Be=e.B,Je=e.C,He=e.D,e.E,e.H,e.K,e.O,Ve=e._,Xe=e.$,Ye=e.aa,Ze=e.ba,Ke=e.t,g(),Qe}var t,n={a:tt},a=r.instantiateWasm;return a?new Promise(t=>{a(n,r=>t(e(r)))}):(m??=r.locateFile?r.locateFile("stockfish.wasm",c):c+"stockfish.wasm",t=await async function(e){var t=m;if(!h&&!o)try{var r=fetch(t,{credentials:"same-origin"});return await WebAssembly.instantiateStreaming(r,e)}catch(e){p(`wasm streaming compile failed: ${e}`),p("falling back to ArrayBuffer instantiation")}return async function(e,t){try{var r=await async function(e){if(!h)try{var t=await u(e);return new Uint8Array(t)}catch{}if(e==m&&h)e=new Uint8Array(h);else{if(!l)throw"both async and sync fetching of the wasm failed";e=l(e)}return e}(e);return await WebAssembly.instantiate(r,t)}catch(e){p(`failed to asynchronously prepare wasm: ${e}`),b(e)}}(t,e)}(n),e(t.instance))}(),await async function(e=i){v||(r.noFSInit||B||(B=!0,ce("/dev/tty","/dev/stdin"),ce("/dev/tty","/dev/stdout"),ce("/dev/tty1","/dev/stderr"),de("/dev/stdin",0),de("/dev/stdout",1),de("/dev/stderr",1)),Qe.u(),J=!1,function(e=[]){var t=$e;e.unshift(s);var r,n=e.length,a=Je(4*(n+1)),o=a;for(r of e)ve[o>>2]=Ae(r),o+=4;ve[o>>2]=0;try{var i=t(n,a);f(i,new k(i))}catch(e){e instanceof k||"unwind"==e||f(1,e)}}(e))}(),r});return"object"==typeof exports&&"object"==typeof module?(module.exports=t,module.exports.default=t):"function"==typeof define&&define.amd&&define([],()=>t),t}"undefined"!=typeof globalThis&&"string"==typeof globalThis.name&&0===globalThis.name.indexOf("em-pthread")||"undefined"!=typeof global&&"[object process]"===Object.prototype.toString.call(global.process)&&"em-pthread"===require("node:worker_threads").workerData?e():"undefined"!=typeof onmessage&&("undefined"==typeof window||void 0===window.document)||"undefined"!=typeof global&&"[object process]"===Object.prototype.toString.call(global.process)?function(){var t,r,n,a,o="undefined"!=typeof global&&"[object process]"===Object.prototype.toString.call(global.process),i={},s=[],f=[];function u(e){if(i.ccall("command",null,["string"],[e],{async:/^go\b/.test(e)}),"quit"===e){try{i.terminate()}catch(e){}try{self.close()}catch(e){}try{process.exit()}catch(e){}}return!0}function l(){for(;f.length&&(!i._isSearching||!i._isSearching());)u(f.shift())}function c(e){"go"===(e=e.trim()).substring(0,2)||"setoption"===e.substring(0,9)?f.push(e):u(e),l()}function d(){if(i._isReady&&!i._isReady())return setTimeout(d,10);var e;i.onDoneSearching=function(){setTimeout(l,1)},i.processCommand=c,s.length&&(e=0,function t(){for(var r;e<s.length;){if((r=s[e++]).startsWith("sleep "))return setTimeout(t,r.slice(6));c(r)}}())}o?(r=require("path"),t=r.join(__dirname,r.basename(__filename,r.extname(__filename))+".wasm"),i={locateFile:function(e){return e.indexOf(".wasm")>-1?e.indexOf(".wasm.map")>-1?t+".map":t:__filename},listener:function(e){process.stdout.write(e+"\n")}},s=process.argv.slice(2),require.main===module?(e()(i).then(d),require("readline").createInterface({input:process.stdin,output:process.stdout,completer:function(e){var t=["binc ","btime ","confidence ","depth ","infinite ","mate ","maxdepth ","maxtime ","mindepth ","mintime ","moves ","movestogo ","movetime ","ponder ","searchmoves ","shallow ","winc ","wtime "];function r(t){return 0===t.toLowerCase().indexOf(e.toLowerCase())}var n=["compiler","d","eval","flip","go ","isready","ponderhit","position fen ","position startpos","position startpos moves ","quit","setoption name Clear Hash value true","setoption name Hash value ","setoption name Minimum Thinking Time value ","setoption name Move Overhead value ","setoption name MultiPV value ","setoption name Ponder value ","setoption name Skill Level value ","setoption name Slow Mover value ","setoption name Threads value ","setoption name UCI_Chess960 value false","setoption name UCI_Chess960 value true","setoption name UCI_LimitStrength value true","setoption name UCI_LimitStrength value false","setoption name UCI_Elo value ","setoption name UCI_ShowWDL value true","setoption name UCI_ShowWDL value false","setoption name nodestime value ","stop","uci","ucinewgame"].filter(r);return n.length||(n=(e=e.replace(/^.*\s/,""))?t.filter(r):t),[n,e]},historySize:100}).on("line",function(e){e&&(i.processCommand?i.processCommand(e):s.push(e),"quit"===e&&process.exit())}).on("close",function(){process.exit()}).setPrompt("")):module.exports=function(){return e()(i).then(d),i.processCommand=function(e){s.push(e)},i}):(a=self.location.hash.substr(1).split(","),t=decodeURIComponent(a[0]||location.origin+location.pathname.replace(/\.js$/i,".wasm")),function(r){{var a,o;function s(){return function(e,t,r){var i;n&&(i=function(e,t,r){var n,a,o=e/((Date.now()-r||1)/1e3),i=0;return o>0&&e<t&&(i=(t-e)/o),{percent:e/t,loaded:e,total:t,speedBytesPerSec:o,speedText:(a=o,a<1024?Math.round(a)+" B/s":a<1048576?(a/1024).toFixed(1)+" KB/s":(a/1048576).toFixed(1)+" MB/s"),eta:i,etaText:(n=i,!n||n<0?"":n<60?Math.ceil(n)+" sec":Math.round(n/60)+" min")}}(t,r,e),o=i,a||(a=setTimeout(function(){a=null,n.postMessage(o),o.percent>=1&&(n.close(),n=null)},4)))}}(i={locateFile:function(e){return e.indexOf(".wasm")>-1?e.indexOf(".wasm.map")>-1?t+".map":r||t:self.location.href},listener:function(e){postMessage(e)}}).instantiateWasm=function(e,r){var n=s();return function(e,t){return fetch(e).then(function(e){var r=Date.now();if(!e.ok)throw new Error("HTTP "+e.status+": "+e.statusText);var n=1845971,a=0,o=e.body.getReader(),i=new ReadableStream({start:function(e){!function i(){o.read().then(function(o){var s=o.done,f=o.value;if(s)return t(r,n,n),void e.close();a+=f.byteLength,t(r,a,n),e.enqueue(f),i()}).catch(function t(r){e.error(r),t(r)})}()}}),s=new Headers(e.headers);return new Response(i,{status:e.status,statusText:e.statusText,headers:s})})}(t,n).then(function(t){return WebAssembly.instantiateStreaming(t,e)}).then(function(e){return r(e.instance,e.module),e.instance.exports}).catch(function(e){throw e})}}e()(i).then(d).catch(function(e){setTimeout(function(){throw e},1)})}(),onmessage||(onmessage=function(e){if("setoption name CanOutputEngineDownloadProgress"===e.data)postMessage("info WillOutputEngineDownloadProgress");else if(e.data.progressPort)n=e.data.progressPort;else if(i.processCommand?i.processCommand(e.data):s.push(e.data),"quit"===e.data)try{self.close()}catch(e){}}))}():"object"==typeof document&&document.currentScript?document.currentScript._exports=e():e()}();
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

## public/sw.js

~~~~~text
const CACHE_NAME = "repsachess-shell-v3";
const BUILD_ASSETS = [];
const scopedUrl = (path) => new URL(path, self.registration.scope).toString();
const CORE_ASSETS = [
  "",
  "index.html",
  "manifest.webmanifest",
  "icons/repsachess.svg",
  "icons/repsachess.png",
  "engine/stockfish-19-lite-single.js",
  "engine/stockfish-19-lite-single.wasm",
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
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && request.destination !== "document") {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      }).catch(() => caches.match(scopedUrl("index.html")));
    })
  );
});
~~~~~

## README.md

~~~~~text
# repsachess

Локальный шахматный анализатор с интерактивной доской, редактором позиций и Stockfish 19 Lite. Основная логика работает в браузере и не отправляет позицию на сервер.

## Запуск

Требуется Node.js 20.19+.

~~~powershell
npm install
npm run dev
~~~

Для настольного режима разработки используйте npm run desktop:dev. Для сборки PWA выполните npm run build, затем npm run preview.

Сборки:

- Android APK: `npm run package:android` → `dist/repsachess-android.apk` (debug-подпись для локальной установки).
- Windows portable EXE: `npm run package:windows` → `dist/repsachess-windows.exe`. Интерфейс встроен в EXE, запуск идёт в отдельном окне установленного Edge или Chrome; локальный сервер слушает только `127.0.0.1`.
- Linux AppImage: `npm run package:linux` на Linux x64; сборка AppImage требует возможности создавать symlink.

Встроенный smoke-тест Windows EXE проверяет отдачу HTML, JavaScript и Stockfish WASM локальным сервером. APK прошёл проверку подписи, однако его запуск на устройстве или эмуляторе здесь не проверен.

## Возможности

- Легальные ходы, рокировка, взятие на проходе и превращение пешки.
- Board Editor с расстановкой фигур, очередью хода, FEN и правами рокировки.
- Навигация по ходам, альтернативные продолжения и переворот доски.
- Локальный Stockfish 19 Lite в WebAssembly с MultiPV.
- Творческая подсказка среди безопасных кандидатов в пределах настроенной потери оценки.
- Установка как PWA и работа офлайн после первого открытия.

Stockfish.js поставляется под GPL-3.0; уведомление и текст лицензии находятся в public/engine.

## Сборочные ограничения

Для iOS IPA и macOS DMG нужны macOS и Xcode; эти сборки не подготовлены. Захват экрана, распознавание позиции и прозрачное внешнее наложение ещё не реализованы. Анализ выполняется локально в Stockfish 19 Lite.

## iPhone и iPad

Отдельный IPA пока не собран: для него нужны macOS, Xcode и подпись Apple. На iPhone приложение можно установить как веб-приложение: откройте https://repsaaa.github.io/repsachess-tal-style/ в Safari, нажмите «Поделиться» → «На экран Домой» и включите «Открывать как веб-приложение». После первой загрузки доска и Stockfish работают локально; сервер не получает шахматную позицию.

GitHub Pages сборка использует npm run build:pages и отдельную базу /repsachess-tal-style/.

Проверочный сводный файл исходников можно пересобрать командой npm run bundle:review; результат сохраняется в review/repsachess-code-review.md.

## Проверки

~~~powershell
npm test
npm run test:engine
npm run test:web
npm run build
~~~
~~~~~

## scripts/build-review-bundle.cjs

~~~~~text
const { execFileSync } = require("node:child_process");
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "review", "repsachess-code-review.md");
const includedExtensions = new Set([
  ".js", ".cjs", ".mjs", ".css", ".html", ".json", ".webmanifest",
  ".yml", ".yaml", ".gradle", ".java", ".xml", ".properties",
  ".ps1", ".bat", ".sh", ".cmd", ".md", ".txt", ".svg", ".config"
]);
const excludedFiles = new Set(["package-lock.json"]);

const paths = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], {
  cwd: root,
  encoding: "utf8"
}).split(/\r?\n/).filter(Boolean).map((file) => file.replace(/\\/g, "/"));

const files = paths.filter((file) => {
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
  "Бинарные файлы и node_modules исключены; JavaScript Stockfish включён.",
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

const source = path.join(__dirname, "..", "android", "app", "build", "outputs", "apk", "debug", "app-debug.apk");
const destinationDirectory = path.join(__dirname, "..", "dist");
const destination = path.join(destinationDirectory, "repsachess-android.apk");

if (!fs.existsSync(source)) throw new Error("Android APK was not produced at " + source);
fs.mkdirSync(destinationDirectory, { recursive: true });
fs.copyFileSync(source, destination);
console.log("Created " + destination);
~~~~~

## scripts/copy-engine.cjs

~~~~~text
const fs = require("node:fs");
const path = require("node:path");

const source = path.join(__dirname, "..", "node_modules", "stockfish", "bin");
const destination = path.join(__dirname, "..", "public", "engine");
const files = [
  "stockfish-19-lite-single.js",
  "stockfish-19-lite-single.wasm"
];

fs.mkdirSync(destination, { recursive: true });

for (const filename of files) {
  const from = path.join(source, filename);
  const to = path.join(destination, filename);
  if (!fs.existsSync(from)) throw new Error("Missing Stockfish engine asset: " + from);
  fs.copyFileSync(from, to);
}

const license = path.join(__dirname, "..", "node_modules", "stockfish", "Copying.txt");
if (fs.existsSync(license)) fs.copyFileSync(license, path.join(destination, "Copying.txt"));

fs.writeFileSync(
  path.join(destination, "NOTICE.txt"),
  "Stockfish.js 19 lite single-threaded WebAssembly engine. GPL-3.0. " +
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
const sdkRoot = path.join(root, "tools", "android-sdk");
const jdkRoot = path.join(root, "tools", "jdk17");
const jdkFolder = fs.existsSync(jdkRoot)
  ? fs.readdirSync(jdkRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(jdkRoot, entry.name))
      .find((folder) => fs.existsSync(path.join(folder, "bin", "java.exe")))
  : null;

const environment = {
  ...process.env,
  ANDROID_HOME: sdkRoot,
  ANDROID_SDK_ROOT: sdkRoot,
  GRADLE_USER_HOME: path.join(root, ".gradle-local"),
  ...(jdkFolder ? { JAVA_HOME: jdkFolder } : {})
};
const gradleWrapper = path.join(root, "android", "gradlew.bat");

if (!fs.existsSync(gradleWrapper)) {
  throw new Error("Android Gradle wrapper is missing. Run the documented wrapper setup first.");
}

const build = spawnSync(gradleWrapper, ["assembleDebug"], {
  cwd: path.join(root, "android"),
  env: environment,
  stdio: "inherit",
  shell: true
});

if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status || 1);

const copy = spawnSync(process.execPath, [path.join(__dirname, "copy-android-apk.cjs")], {
  cwd: root,
  stdio: "inherit"
});

if (copy.error) throw copy.error;
if (copy.status !== 0) process.exit(copy.status || 1);
~~~~~

## scripts/package-windows.cjs

~~~~~text
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const appDirectory = path.join(root, "dist", "app");
const stage = path.join(root, "release", "windows-browser");
const launcher = path.join(stage, "repsachess-windows.exe");
const destination = path.join(root, "dist", "repsachess-windows.exe");
const windowsRoot = process.env.WINDIR || "C:\\Windows";
const compilerCandidates = [
  path.join(windowsRoot, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe"),
  path.join(windowsRoot, "Microsoft.NET", "Framework", "v4.0.30319", "csc.exe")
];
const compiler = compilerCandidates.find((candidate) => fs.existsSync(candidate));

if (!compiler) throw new Error("The .NET Framework C# compiler was not found.");
if (!fs.existsSync(path.join(appDirectory, "index.html"))) {
  throw new Error("Run the web build before packaging Windows.");
}
fs.mkdirSync(stage, { recursive: true });

function collectFiles(directory, prefix = "") {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix ? prefix + "/" + entry.name : entry.name;
    const fullPath = path.join(directory, entry.name);
    return entry.isDirectory()
      ? collectFiles(fullPath, relative)
      : [{ fullPath, relative }];
  });
}

const framework = path.dirname(compiler);
const source = path.join(__dirname, "windows-launcher.cs");
const args = [
  "/nologo",
  "/target:winexe",
  "/optimize+",
  "/out:" + launcher,
  "/reference:" + path.join(framework, "System.Windows.Forms.dll"),
  source
];
for (const file of collectFiles(appDirectory)) {
  const token = Buffer.from(file.relative, "utf8").toString("base64url");
  args.splice(args.length - 1, 0, "/resource:" + file.fullPath + ",repsachess.asset." + token);
}
const compile = spawnSync(compiler, args, { cwd: root, stdio: "inherit" });
if (compile.error) throw compile.error;
if (compile.status !== 0) process.exit(compile.status || 1);

fs.copyFileSync(launcher, destination);
console.log("Created " + destination);
~~~~~

## scripts/smoke-engine.cjs

~~~~~text
let finished = false;
let stage = 0;
let sawCandidate = false;
let sawWdl = false;
let restrictedBestMove = "";
let stockfish;

const timeout = setTimeout(() => {
  if (finished) return;
  finished = true;
  stockfish?.terminate();
  console.error("Stockfish smoke test timed out.");
  process.exitCode = 1;
}, 45000);

stockfish = require("stockfish")("lite-single", (line) => {
  const text = String(line);
  if (text.includes("uciok") && stage === 0) {
    stage = 1;
    stockfish.processCommand("setoption name Threads value 1");
    stockfish.processCommand("setoption name Hash value 64");
    stockfish.processCommand("setoption name UCI_ShowWDL value true");
    stockfish.processCommand("setoption name MultiPV value 3");
    stockfish.processCommand("isready");
    return;
  }
  if (text.includes("readyok") && stage === 1) {
    stage = 2;
    stockfish.processCommand("position startpos");
    stockfish.processCommand("go depth 8");
    return;
  }
  if (text.includes("readyok") && stage === 3) {
    stage = 4;
    stockfish.processCommand("position startpos");
    stockfish.processCommand("go depth 8 searchmoves d2d4");
    return;
  }
  if (text.includes("info depth") && text.includes("multipv")) {
    sawCandidate = true;
    if (/\bwdl\s+\d+\s+\d+\s+\d+/.test(text)) sawWdl = true;
  }
  if (text.includes("bestmove ") && stage === 2) {
    stage = 3;
    stockfish.processCommand("setoption name MultiPV value 1");
    stockfish.processCommand("isready");
    return;
  }
  if (text.includes("bestmove ") && stage === 4) {
    restrictedBestMove = text.match(/bestmove\s+(\S+)/)?.[1] || "";
    finished = true;
    clearTimeout(timeout);
    stockfish.terminate();
    if (!sawCandidate || !sawWdl || restrictedBestMove !== "d2d4") {
      console.error("Stockfish MultiPV, WDL, or root-move verification failed.");
      process.exitCode = 1;
      return;
    }
    console.log("Stockfish UCI smoke test passed (MultiPV 3, WDL, one thread/64 MB Hash; verified root move d2d4).");
  }
});

stockfish.processCommand("uci");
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
const get = (path) => fetch(baseUrl + path);

try {
  const indexResponse = await get("");
  assert.equal(indexResponse.status, 200);
  const index = await indexResponse.text();
  const scriptPath = index.match(/src="([^"]+\.js)"/)?.[1];
  const stylesheetPath = index.match(/href="([^"]+\.css)"/)?.[1];
  assert.ok(scriptPath?.startsWith(basePath), "JavaScript URL carries the repository base path");
  assert.ok(stylesheetPath?.startsWith(basePath), "CSS URL carries the repository base path");

  const [script, stylesheet, manifest, serviceWorker, wasm, icon] = await Promise.all([
    fetch("http://127.0.0.1:" + address.port + scriptPath),
    fetch("http://127.0.0.1:" + address.port + stylesheetPath),
    get("manifest.webmanifest"),
    get("sw.js"),
    get("engine/stockfish-19-lite-single.wasm"),
    get("icons/repsachess.png")
  ]);
  for (const response of [script, stylesheet, manifest, serviceWorker, wasm, icon]) {
    assert.equal(response.status, 200, "Pages asset is served: " + response.url);
  }

  const manifestData = await manifest.json();
  assert.equal(manifestData.start_url, "./");
  assert.equal(manifestData.scope, "./");
  const scriptSource = await script.text();
  assert.ok(scriptSource.includes("repsachess-tal-style/"), "Stockfish worker uses the project base path");
  assert.ok(scriptSource.includes("engine/stockfish-19-lite-single.js"), "Stockfish worker script is referenced");
  const workerSource = await serviceWorker.text();
  assert.match(workerSource, /new URL\(path, self\.registration\.scope\)/);
  assert.match(workerSource, /assets\/index-[^"]+\.js/);
  assert.match(wasm.headers.get("content-type") || "", /application\/wasm/i);
  console.log("GitHub Pages path smoke passed (PWA, assets, worker, Stockfish WASM).");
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

  const [script, stylesheet, manifest, serviceWorker, wasm] = await Promise.all([
    fetch(baseUrl + scriptPath),
    fetch(baseUrl + stylesheetPath),
    fetch(baseUrl + "/manifest.webmanifest"),
    fetch(baseUrl + "/sw.js"),
    fetch(baseUrl + "/engine/stockfish-19-lite-single.wasm")
  ]);
  for (const response of [script, stylesheet, manifest, serviceWorker, wasm]) {
    assert.equal(response.status, 200, "production asset is served: " + response.url);
  }

  assert.match(wasm.headers.get("content-type") || "", /application\/wasm/i);
  const workerSource = await serviceWorker.text();
  assert.match(workerSource, /assets\/index-[^"]+\.js/);
  assert.match(workerSource, /stockfish-19-lite-single\.wasm/);
  assert.match(workerSource, /new URL\(path, self\.registration\.scope\)/);
  assert.match(index, /apple-touch-icon/);
  assert.doesNotMatch(await stylesheet.text(), /fonts\.googleapis\.com/);
  console.log("Web smoke test passed (PWA shell, hashed assets, Stockfish WASM, offline precache).");
} finally {
  await server.close();
}
~~~~~

## src/core.js

~~~~~text
import { Chess } from "chess.js";

export const PIECE_VALUES = Object.freeze({ p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 });
export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
export const MAX_WDL_EXPECTED_SCORE_LOSS = 0.05;

export function scoreToNumber(candidate) {
  if (candidate?.mate === undefined || candidate.mate === null) return Number(candidate?.cp || 0);
  return candidate.mate > 0
    ? 100000 - candidate.mate * 100
    : -100000 - candidate.mate * 100;
}

export function formatEvaluation(candidate, sideToMove = "w") {
  if (!candidate) return "—";
  const perspective = sideToMove === "b" ? -1 : 1;
  if (candidate.mate !== undefined && candidate.mate !== null) {
    const mate = Number(candidate.mate) * perspective;
    return mate > 0 ? "M" + mate : "−M" + Math.abs(mate);
  }
  const cp = Number(candidate.cp || 0) * perspective;
  const pawns = (cp / 100).toFixed(2);
  return cp > 0 ? "+" + pawns : cp < 0 ? "−" + Math.abs(Number(pawns)).toFixed(2) : "0.00";
}

export function materialByColor(game, color) {
  return game.board().flat().reduce((total, piece) => {
    if (!piece || piece.color !== color) return total;
    return total + PIECE_VALUES[piece.type];
  }, 0);
}

export function materialDifference(game, color) {
  const opponent = color === "w" ? "b" : "w";
  return materialByColor(game, color) - materialByColor(game, opponent);
}

export function readPrincipalVariation(fen, pv, maxPlies = 10) {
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

export function inspectLine(fen, pv) {
  const game = new Chess(fen);
  const rootColor = game.turn();
  const before = materialDifference(game, rootColor);
  let checks = 0;
  let captures = 0;
  let promotions = 0;
  let firstMove = null;
  let parsedPlies = 0;

  for (const token of String(pv || "").split(/\s+/).slice(0, 8)) {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(token)) break;
    try {
      const move = game.move({
        from: token.slice(0, 2),
        to: token.slice(2, 4),
        promotion: token[4]?.toLowerCase()
      });
      if (!move) break;
      if (parsedPlies === 0) firstMove = move;
      if (move.captured) captures += PIECE_VALUES[move.captured];
      if (move.promotion) promotions += 1;
      if (game.isCheck()) checks += 1;
      parsedPlies += 1;
    } catch {
      break;
    }
  }

  const after = materialDifference(game, rootColor);
  return {
    rootColor,
    firstMove,
    materialLoss: Math.max(0, before - after),
    checks,
    captures,
    promotions,
    parsedPlies,
    san: readPrincipalVariation(fen, pv)
  };
}

export function creativeScore(line) {
  const info = inspectLine(line.fen, line.pv);
  const sacrifice = Math.min(1, info.materialLoss / 3.5);
  const defenseDifficulty = Math.min(1, (info.checks * 0.34) + (info.captures * 0.1) + (info.parsedPlies >= 6 ? 0.2 : 0));
  const tactical = Math.min(1, (info.checks * 0.22) + (info.captures * 0.12) + (info.promotions * 0.55));
  const initiative = Math.min(1, (info.checks * 0.25) + (info.captures * 0.08) + (info.parsedPlies >= 6 ? 0.12 : 0));
  const nonObvious = line.isBest ? 0 : 1;
  const score = Math.round(
    sacrifice * 35 +
    defenseDifficulty * 25 +
    tactical * 20 +
    initiative * 15 +
    nonObvious * 5
  );
  return { score, info };
}

export function evaluationLoss(best, candidate) {
  if (!best || !candidate) return Infinity;
  if (best.mate !== undefined && best.mate !== null) {
    if (best.mate > 0) {
      if (candidate.mate === undefined || candidate.mate === null || candidate.mate <= 0) return Infinity;
      return Math.max(0, (candidate.mate - best.mate) * 100);
    }
    if (best.mate < 0 && candidate.mate !== undefined && candidate.mate !== null && candidate.mate < 0) {
      return Math.max(0, (Math.abs(best.mate) - Math.abs(candidate.mate)) * 100);
    }
    return 0;
  }
  if (candidate.mate !== undefined && candidate.mate !== null) {
    if (candidate.mate > 0) return 0;
    return Infinity;
  }
  return Math.max(0, Number(best.cp || 0) - Number(candidate.cp || 0));
}

export function evaluationSafetyLimit(best, maxLoss = 50) {
  const configuredLimit = Math.max(0, Number(maxLoss) || 0);
  return Math.abs(Number(best?.cp || 0)) <= 100 && (best?.mate === undefined || best?.mate === null)
    ? Math.min(configuredLimit, 35)
    : configuredLimit;
}

function expectedScore(wdl) {
  if (!Array.isArray(wdl) || wdl.length !== 3) return null;
  const [wins, draws, losses] = wdl.map(Number);
  const total = wins + draws + losses;
  if (!Number.isFinite(total) || total <= 0) return null;
  return (wins + draws / 2) / total;
}

export function wdlExpectedScoreLoss(best, candidate) {
  const bestExpectedScore = expectedScore(best?.wdl);
  const candidateExpectedScore = expectedScore(candidate?.wdl);
  if (bestExpectedScore === null || candidateExpectedScore === null) return null;
  return Math.max(0, bestExpectedScore - candidateExpectedScore);
}

export function isCandidateSafe(best, candidate, maxLoss = 50) {
  if (evaluationLoss(best, candidate) > evaluationSafetyLimit(best, maxLoss)) return false;
  const wdlLoss = wdlExpectedScoreLoss(best, candidate);
  return wdlLoss === null || wdlLoss <= MAX_WDL_EXPECTED_SCORE_LOSS + 1e-9;
}

export function chooseCreativeCandidate(candidates, maxLoss = 50) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const best = candidates.reduce((top, item) => scoreToNumber(item) > scoreToNumber(top) ? item : top, candidates[0]);
  if (best.mate !== undefined && best.mate !== null && best.mate < 0) return null;

  const eligible = candidates
    .filter((item) => item.uci && item.uci !== best.uci)
    .map((item) => {
      const loss = evaluationLoss(best, item);
      const creativity = creativeScore({ ...item, fen: best.fen, isBest: false });
      return { ...item, loss, creativity: creativity.score, signals: creativity.info };
    })
    .filter((item) => isCandidateSafe(best, item, maxLoss) && item.creativity >= 35 && hasCreativeEvidence(item.signals))
    .sort((a, b) => b.creativity - a.creativity || a.loss - b.loss);

  return eligible[0] || null;
}

export function validateCreativeCandidate(candidates, candidateUci, maxLoss = 50) {
  if (!Array.isArray(candidates) || candidates.length === 0) return { best: null, creative: null };
  const best = candidates.reduce((top, item) => scoreToNumber(item) > scoreToNumber(top) ? item : top, candidates[0]);
  const creative = candidates.find((item) => item.uci === candidateUci) || null;
  if (!creative || creative.uci === best.uci || (best.mate !== undefined && best.mate !== null && best.mate < 0) ||
      !isCandidateSafe(best, creative, maxLoss)) {
    return { best, creative: null };
  }
  return { best, creative };
}

function hasCreativeEvidence(signals) {
  return signals.materialLoss >= 1 ||
    signals.promotions > 0 ||
    signals.checks >= 2 ||
    (signals.captures >= 2 && signals.parsedPlies >= 6);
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
  const game = new Chess(fen);
  const board = game.board();
  const kings = { w: 0, b: 0 };
  let opposingKingSquare = null;
  for (let rowIndex = 0; rowIndex < board.length; rowIndex += 1) {
    const row = board[rowIndex];
    for (let file = 0; file < row.length; file += 1) {
      const piece = row[file];
      if (piece?.type === "k") {
        kings[piece.color] += 1;
        if (piece.color !== game.turn()) opposingKingSquare = String.fromCharCode(97 + file) + String(8 - rowIndex);
      }
    }
  }
  if (kings.w !== 1 || kings.b !== 1) {
    throw new Error("На доске должен быть ровно один белый и один чёрный король.");
  }
  if (game.isAttacked(opposingKingSquare, game.turn())) {
    throw new Error("Позиция некорректна: король стороны, которая не ходит, находится под шахом.");
  }
  return game;
}
~~~~~

## src/main.js

~~~~~text
import { Chess } from "chess.js";
import {
  START_FEN,
  chooseCreativeCandidate,
  formatEvaluation,
  groupMoveHistory,
  getPositionOutcome,
  positionFromEditor,
  readPrincipalVariation,
  validateCreativeCandidate,
  validatePositionFen
} from "./core.js";
import { UciEngine } from "./uciEngine.js";
import "./style.css";

const PIECES = {
  wk: "♔", wq: "♕", wr: "♖", wb: "♗", wn: "♘", wp: "♙",
  bk: "♚", bq: "♛", br: "♜", bb: "♝", bn: "♞", bp: "♟"
};
const rootElement = document.querySelector("#app");
const APP_BASE_PATH = import.meta.env.BASE_URL;
const engine = new UciEngine(APP_BASE_PATH + "engine/stockfish-19-lite-single.js");
let toastTimer;
let progressTimer;
let deferredInstallPrompt = null;
let state = {
  root: null,
  current: null,
  flipped: false,
  selectedSquare: null,
  dragSource: null,
  suppressNextClick: false,
  engineStatus: "Загрузка Stockfish",
  engineDepth: 10,
  maxLoss: 50,
  candidates: [],
  best: null,
  creative: null,
  verifying: false,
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
  return piece ? PIECES[piece.color + piece.type] : "";
}

function cloneBoard(board) {
  return board.map((row) => row.map((piece) => piece ? { type: piece.type, color: piece.color } : null));
}

function currentFen() {
  return state.current?.fen || START_FEN;
}

function currentGame() {
  return new Chess(currentFen());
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
  const cp = scoreForWhite(candidate, currentGame().turn());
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

function arrowSvg() {
  const arrows = [];
  const add = (candidate, className, marker) => {
    const point = arrowPoints(candidate?.uci);
    if (!point) return;
    arrows.push(
      '<line class="move-arrow ' + className + '" x1="' + point.x1 + '" y1="' + point.y1 +
      '" x2="' + point.x2 + '" y2="' + point.y2 + '" marker-end="url(#' + marker + ')" />'
    );
  };
  add(state.best, "arrow-best", "arrow-blue");
  if (state.creative?.uci !== state.best?.uci) add(state.creative, "arrow-creative", "arrow-violet");
  return '<svg class="arrow-overlay" viewBox="0 0 8 8" aria-hidden="true">' +
    '<defs><marker id="arrow-blue" markerWidth="5" markerHeight="5" refX="3.9" refY="2.5" orient="auto" markerUnits="strokeWidth"><path d="M0,0 L5,2.5 L0,5 z" fill="#4ba5ff"/></marker>' +
    '<marker id="arrow-violet" markerWidth="5" markerHeight="5" refX="3.9" refY="2.5" orient="auto" markerUnits="strokeWidth"><path d="M0,0 L5,2.5 L0,5 z" fill="#b487ff"/></marker></defs>' +
    arrows.join("") + "</svg>";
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
      const trayPiece = editing && state.editor.tray && state.editor.tray.color === "w" ? " tray-target" : "";
      cells.push(
        '<button class="' + className + trayPiece + '" type="button" data-square="' + square +
        '" aria-label="' + square + (piece ? " " + piece.color + piece.type : " пусто") + '"' +
        (piece ? ' draggable="true"' : "") + ">" +
        rankLabel + (piece ? '<span class="piece ' + (piece.color === "w" ? "white-piece" : "black-piece") +
          (editing ? " editor-piece" : "") + '" draggable="' + String(!editing) + '">' + pieceAt(piece) + "</span>" : "") +
        fileLabel + "</button>"
      );
    }
  }
  return '<div class="board-grid' + (editing ? " editor-board" : "") + '" data-board="true">' +
    cells.join("") + (editing ? "" : arrowSvg()) + "</div>";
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
      escapeHtml(state.engineStatus) + "</span></div>";
  }
  const fen = currentFen();
  return '<div class="candidate-list">' + state.candidates.slice(0, 8).map((candidate, index) => {
    const san = moveSan(fen, candidate.uci);
    const selected = state.creative?.uci === candidate.uci ? " candidate-creative" :
      state.best?.uci === candidate.uci ? " candidate-best" : "";
    return '<div class="candidate-row' + selected + '">' +
      '<span class="candidate-number">' + String(index + 1).padStart(2, "0") + "</span>" +
      '<span class="candidate-san">' + escapeHtml(san) + "</span>" +
      '<span class="candidate-line">' + escapeHtml(readPrincipalVariation(fen, candidate.pv).slice(1, 5).join(" ")) + "</span>" +
      '<span class="candidate-eval">' + escapeHtml(formatEvaluation(candidate, currentGame().turn())) + "</span>" +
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

function editorRights() {
  const rights = state.editor.rights;
  return '<div class="castling-options">' +
    [["K", "Белые 0-0"], ["Q", "Белые 0-0-0"], ["k", "Чёрные 0-0"], ["q", "Чёрные 0-0-0"]].map(([key, label]) =>
      '<label class="check-option"><input type="checkbox" data-right="' + key + '"' +
      (rights[key] ? " checked" : "") + "><span>" + label + "</span></label>"
    ).join("") + "</div>";
}

function editorMarkup() {
  const editor = state.editor;
  const palette = ["wq", "wr", "wb", "wn", "wp", "bq", "br", "bb", "bn", "bp"];
  return '<div class="modal-backdrop" data-dismiss="true"><section class="modal editor-modal" role="dialog" aria-modal="true" aria-labelledby="editor-title">' +
    '<div class="modal-heading"><div><p class="eyebrow">POSITION LAB</p><h2 id="editor-title">Редактор позиции</h2></div>' +
    '<button class="icon-button" data-action="close-modal" aria-label="Закрыть">×</button></div>' +
    '<p class="modal-copy">Выберите фигуру для установки или коснитесь фигуры на доске, чтобы переместить её.</p>' +
    '<div class="editor-layout"><div class="editor-board-wrap">' + boardMarkup(null, { editing: true }) + "</div>" +
    '<div class="editor-tools"><div class="tool-section"><h3>Фигуры</h3><div class="piece-palette">' +
    palette.map((id) => '<button class="palette-piece' + (editor.tray?.color + editor.tray?.type === id ? " active" : "") +
      '" data-piece="' + id + '" title="' + id + '">' + PIECES[id] + "</button>").join("") +
    '<button class="palette-piece erase-tool' + (editor.tray === "erase" ? " active" : "") + '" data-piece="erase" title="Удалить">⌫</button>' +
    "</div></div>" +
    '<div class="tool-section"><h3>Позиция</h3><div class="segmented">' +
    '<button data-turn="w" class="' + (editor.turn === "w" ? "active" : "") + '">Ход белых</button>' +
    '<button data-turn="b" class="' + (editor.turn === "b" ? "active" : "") + '">Ход чёрных</button></div>' +
    '<button class="subtle-button full-width" data-action="editor-flip">Перевернуть доску</button>' +
    '<button class="subtle-button full-width" data-action="editor-clear">Очистить доску</button>' +
    '<button class="subtle-button full-width" data-action="editor-reset">Начальная расстановка</button></div>' +
    '<div class="tool-section"><h3>Рокировка</h3>' + editorRights() + "</div>" +
    '<div class="tool-section"><h3>Взятие на проходе</h3><input class="text-field" id="editor-ep" maxlength="2" placeholder="—" value="' +
    escapeHtml(editor.ep === "-" ? "" : editor.ep) + '"><p class="field-hint">Например, e3</p></div>' +
    '<div class="tool-section"><h3>FEN</h3><input class="text-field" id="editor-fen" value="' +
    escapeHtml(positionFromEditor(editor.board, editor.turn, editor.rights, editor.ep, editor.halfmove, editor.fullmove)) + '">' +
    '<button class="subtle-button full-width" data-action="load-fen">Загрузить FEN</button></div>' +
    (editor.error ? '<p class="inline-error">' + escapeHtml(editor.error) + "</p>" : "") +
    '<button class="primary-button full-width" data-action="analyze-position">Применить и анализировать</button></div></div></section></div>';
}

function settingsMarkup() {
  return '<div class="modal-backdrop" data-dismiss="true"><section class="modal settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">' +
    '<div class="modal-heading"><div><p class="eyebrow">ENGINE</p><h2 id="settings-title">Настройки анализа</h2></div>' +
    '<button class="icon-button" data-action="close-modal" aria-label="Закрыть">×</button></div>' +
    '<div class="setting-row"><div><strong>Глубина</strong><span>Чем выше глубина, тем дольше расчёт</span></div>' +
    '<output id="depth-value">' + state.engineDepth + "</output></div>" +
    '<input id="depth-control" type="range" min="8" max="18" step="1" value="' + state.engineDepth + '">' +
    '<div class="setting-row"><div><strong>Допустимая потеря</strong><span>Максимальная разница от лучшего хода</span></div>' +
    '<output id="loss-value">' + (state.maxLoss / 100).toFixed(2) + "</output></div>" +
    '<input id="loss-control" type="range" min="0" max="50" step="5" value="' + state.maxLoss + '">' +
    '<p class="field-hint">Лимит меньше 0.50 пешки в равных и критических позициях.</p>' +
    '<button class="primary-button full-width" data-action="apply-settings">Сохранить настройки</button></section></div>';
}

function promotionMarkup() {
  return '<div class="modal-backdrop promotion-backdrop"><section class="modal promotion-modal" role="dialog" aria-modal="true">' +
    '<h2>Превращение пешки</h2><p>Выберите фигуру</p><div class="promotion-options">' +
    ["q", "r", "b", "n"].map((type) => '<button data-promotion="' + type + '">' +
      PIECES[(state.pendingPromotion?.color || "w") + type] + "</button>").join("") +
    "</div></section></div>";
}

function modalMarkup() {
  if (state.pendingPromotion) return promotionMarkup();
  if (state.modal === "editor" && state.editor) return editorMarkup();
  if (state.modal === "settings") return settingsMarkup();
  return "";
}

function render() {
  const game = currentGame();
  const turn = game.turn() === "w" ? "Ход белых" : "Ход чёрных";
  const height = scoreToHeight(state.best);
  const sideToMove = game.turn();
  const evalText = formatEvaluation(state.best, currentGame().turn());
  const path = currentPath();
  const branches = state.current.children;
  const errorState = state.engineStatus.toLowerCase().includes("ошиб") || state.engineStatus.toLowerCase().includes("недост");

  rootElement.innerHTML = [
    '<main class="app-shell">',
    '<header class="topbar"><a class="brand" href="' + APP_BASE_PATH + '" aria-label="repsachess — главная"><span class="brand-mark">r</span><span class="brand-word">repsachess</span><span class="brand-sub">ANALYSIS</span></a>',
    '<div class="top-actions"><span class="online-badge"><span class="status-led"></span>Локально</span>',
    '<button class="subtle-button header-button" data-action="open-editor">Создать позицию</button>',
    '<button class="icon-button flip-header" data-action="flip" aria-label="Перевернуть доску" title="Перевернуть доску">⇅</button>',
    '<button class="icon-button" data-action="toggle-menu" aria-label="Меню">⋮</button>',
    (state.menuOpen ? '<div class="menu-popover"><button data-action="open-editor">Редактор позиции</button><button data-action="open-settings">Настройки анализа</button><button data-action="import-fen">Ввести FEN</button><button data-action="reset-board">Начальная позиция</button><button data-action="install-app" class="' + (deferredInstallPrompt ? "" : "hidden") + '">Установить repsachess</button></div>' : ""),
    "</div></header>",
    '<section class="page-heading"><div><p class="eyebrow">OFFLINE CHESS ANALYSIS</p><h1>Позиция под контролем.</h1><p class="page-subtitle">Точный расчёт Stockfish и творческий выбор без риска зевка.</p></div>',
    '<div class="session-chip"><span class="session-icon">◈</span><span>Позиция этого сеанса</span></div></section>',
    '<section class="workspace"><div class="board-column"><div class="board-toolbar"><div class="turn-indicator"><span class="turn-dot ' + (sideToMove === "w" ? "white-turn" : "black-turn") + '"></span><span>' + turn + '</span></div>',
    '<div class="engine-state ' + (errorState ? "error-state" : "") + '"><span class="pulse-dot"></span>' + escapeHtml(state.engineStatus) + "</div></div>",
    '<div class="board-and-eval"><div class="board-frame">' + boardMarkup(game) + '</div><div class="evaluation-column"><span class="eval-value">' + escapeHtml(evalText) + '</span>',
    '<div class="evaluation-bar" aria-label="Оценка Stockfish"><div class="eval-white-fill" style="height:' + height + '%"></div><div class="eval-center"></div></div>',
    '<span class="eval-side-label">БЕЛЫЕ</span><span class="eval-side-label dark-label">ЧЁРНЫЕ</span></div></div>',
    '<div class="board-controls"><button data-action="first" title="Начало" aria-label="Начало">|◀</button><button data-action="back" title="Назад" aria-label="Назад">←</button>',
    '<span class="ply-counter">' + path.length + " / " + Math.max(path.length, countNodes(state.root) - 1) + '</span>',
    '<button data-action="forward" title="Вперёд" aria-label="Вперёд">→</button><button data-action="last" title="Последняя позиция" aria-label="Последняя позиция">▶|</button>',
    '<span class="control-divider"></span><button data-action="flip" title="Перевернуть" aria-label="Перевернуть">⇅</button>',
    '<button class="editor-control" data-action="open-editor"><span>＋</span> Редактор доски</button>',
    '<button class="fen-control" data-action="import-fen" title="Ввести FEN">FEN</button></div>',
    '<div class="history-panel"><div class="panel-heading"><div><p class="eyebrow">MOVE HISTORY</p><h2>Ходы и варианты</h2></div>',
    '<span class="history-count">' + (path.length ? path.length + " ходов" : "Новая позиция") + "</span></div>",
    '<div class="move-list">' + renderMoveHistory() + "</div>",
    (branches.length ? '<div class="variation-row"><span>Варианты</span>' + branches.map((node, index) =>
      '<button class="variation-chip' + (state.current === node ? " active" : "") + '" data-branch="' + index + '">' +
      escapeHtml(node.move?.san || "Ход") + "</button>"
    ).join("") + "</div>" : ""),
    "</div></div>",
    '<aside class="analysis-column"><section class="recommendation-card"><div class="panel-heading"><div><p class="eyebrow">RECOMMENDATION</p><h2>Подсказки</h2></div><button class="icon-button compact" data-action="open-settings" title="Настройки">⚙</button></div>',
    '<div class="recommendation-item best-item"><span class="recommendation-label"><span class="legend-dot blue-dot"></span>Лучший ход</span>',
    '<strong class="recommendation-move">' + escapeHtml(state.best ? moveSan(currentFen(), state.best.uci) : "—") + '</strong>',
    '<span class="recommendation-eval">' + escapeHtml(formatEvaluation(state.best, currentGame().turn())) + " · Stockfish</span></div>",
    (state.creative && state.creative.uci !== state.best?.uci ?
      '<div class="recommendation-item creative-item"><span class="recommendation-label"><span class="legend-dot violet-dot"></span>Творческий ход</span>' +
      '<strong class="recommendation-move">' + escapeHtml(moveSan(currentFen(), state.creative.uci)) +
      (state.creative.creativity >= 70 ? ' <span class="brilliant-mark">‼</span>' : "") + '</strong>' +
      '<span class="recommendation-eval">' + escapeHtml(formatEvaluation(state.creative, currentGame().turn())) + " · repsachess " + state.creative.creativity + "/100</span></div>" :
      '<div class="creative-empty"><span class="legend-dot violet-dot"></span><span>Для этой позиции нет безопасной творческой альтернативы.</span></div>'),
    '<div class="recommendation-footer"><span>Сторона хода</span><strong>' + turn + "</strong></div></section>",
    '<section class="candidates-card"><div class="panel-heading"><div><p class="eyebrow">MULTIPV</p><h2>Линии анализа</h2></div><span class="depth-tag">' + (state.candidates[0]?.depth || "—") + " ply</span></div>",
    renderCandidates(),
    '<div class="candidate-note">Творческие варианты проходят проверку оценки. Движок работает на устройстве.</div></section>',
    '<div class="privacy-note"><span class="privacy-icon">◉</span><span>Позиция и расчёт остаются на этом устройстве.</span></div></aside></section>',
    '<footer class="footer"><span>repsachess <span class="footer-separator">·</span> Stockfish 19 Lite</span><span>Помощник для разрешённого анализа</span></footer>',
    modalMarkup(),
    '<div id="toast" class="toast" role="status" aria-live="polite"></div>',
    "</main>"
  ].join("");
  attachHandlers();
}

function countNodes(node) {
  if (!node) return 1;
  return 1 + node.children.reduce((sum, child) => sum + countNodes(child), 0);
}

function renderThenAnalyze() {
  state.candidates = [];
  state.best = null;
  state.creative = null;
  state.verifying = false;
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
  const fen = currentFen();
  let game;
  try {
    game = validatePositionFen(fen);
  } catch (error) {
    engine.stop();
    state.candidates = [];
    state.best = null;
    state.creative = null;
    state.verifying = false;
    state.engineStatus = "Позиция не поддерживается движком";
    render();
    showToast(error.message || "Позиция не поддерживается движком.");
    return;
  }
  const path = currentPath();
  const historyNodes = path.length ? [state.root, ...path.slice(0, -1)] : [];
  const historyFens = historyNodes.map((node) => node.fen);
  const outcome = getPositionOutcome(game, historyFens);
  if (outcome && outcome.type !== "claimable-draw") {
    engine.stop();
    state.candidates = [];
    state.best = null;
    state.creative = null;
    state.verifying = false;
    state.engineStatus = outcomeStatus(outcome);
    render();
    return;
  }
  const isCheck = game.isCheck();
  const claimNotice = outcome ? outcomeStatus(outcome) + " · " : "";
  state.engineStatus = claimNotice + (isCheck ? "Шах · " : "") + "Stockfish анализирует…";
  let lastUiUpdate = 0;
  engine.requestAnalysis({
    fen,
    multipv: 8,
    depth: state.engineDepth,
    onUpdate: (lines) => {
      if (state.current?.fen !== fen) return;
      const now = Date.now();
      if (now - lastUiUpdate < 400 && lines[0]?.depth < state.engineDepth) return;
      lastUiUpdate = now;
      state.candidates = lines.map((line) => ({ ...line, fen }));
      state.best = state.candidates[0] || null;
      state.creative = null;
      state.engineStatus = claimNotice + (isCheck ? "Шах · " : "") + "Глубина " + (lines[0]?.depth || 0) + " · Stockfish 19 Lite";
      render();
    },
    onComplete: (lines) => {
      if (state.current?.fen !== fen) return;
      state.candidates = lines.map((line) => ({ ...line, fen }));
      state.best = state.candidates[0] || null;
      const creative = chooseCreativeCandidate(state.candidates, state.maxLoss);
      state.creative = null;
      if (creative) {
        verifyCreativeCandidate(fen, creative, claimNotice);
        return;
      }
      state.engineStatus = claimNotice + (isCheck ? "Шах · глубина " : "Готово · глубина ") + (lines[0]?.depth || 0);
      render();
    },
    onError: (message) => {
      if (state.current?.fen !== fen) return;
      state.engineStatus = "Ошибка движка";
      render();
      showToast(message || "Stockfish не смог проанализировать позицию.");
    }
  });
}

function verifyCreativeCandidate(fen, candidate, statusPrefix = "") {
  state.verifying = true;
  state.creative = null;
  state.engineStatus = statusPrefix + "Проверяем творческий ход…";
  render();
  const verificationDepth = Math.min(20, state.engineDepth + 2);
  engine.requestAnalysis({
    fen,
    multipv: 8,
    depth: verificationDepth,
    onUpdate: (lines) => {
      if (state.current?.fen !== fen || !lines[0]) return;
      state.engineStatus = statusPrefix + "Проверка безопасности · глубина " + lines[0].depth;
    },
    onComplete: (lines) => {
      if (state.current?.fen !== fen) return;
      if (!lines[0]) {
        state.creative = null;
        state.verifying = false;
        state.engineStatus = statusPrefix + "Готово · творческий ход отклонён";
        render();
        return;
      }
      const refinedLines = lines.map((line) => ({ ...line, fen }));
      const { best: refinedBest, creative: refinedCreative } = validateCreativeCandidate(
        refinedLines,
        candidate.uci,
        state.maxLoss
      );
      state.candidates = refinedLines;
      state.best = refinedBest;
      if (refinedCreative) {
        state.creative = { ...refinedCreative, creativity: candidate.creativity, signals: candidate.signals };
        state.engineStatus = statusPrefix + "Ход проверен";
      } else {
        state.creative = null;
        state.engineStatus = statusPrefix + "Творческий ход отклонён";
      }
      state.verifying = false;
      render();
    },
    onError: () => {
      if (state.current?.fen !== fen) return;
      state.creative = null;
      state.verifying = false;
      state.engineStatus = statusPrefix + "Готово · творческий ход не прошёл проверку";
      render();
    }
  });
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
    error: ""
  };
  state.modal = "editor";
  state.menuOpen = false;
  render();
}

function editorFen() {
  const ep = state.editor.ep?.trim() || "-";
  return positionFromEditor(state.editor.board, state.editor.turn, state.editor.rights, ep, state.editor.halfmove, state.editor.fullmove);
}

function loadEditorFen(value) {
  try {
    const game = validatePositionFen(value.trim());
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
    state.editor.error = "";
    render();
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
    render();
    return;
  }
  if (state.selectedSquare === square) {
    state.selectedSquare = null;
    render();
    return;
  }
  addMove(state.selectedSquare, square, null);
}

function handleEditorSquare(square) {
  const file = square.charCodeAt(0) - 97;
  const row = 8 - Number(square[1]);
  const editor = state.editor;

  if (editor.tray === "erase") {
    editor.board[row][file] = null;
    editor.ep = "";
    editor.halfmove = 0;
    editor.fullmove = 1;
    editor.source = null;
    editor.error = "";
    render();
    return;
  }

  if (editor.tray) {
    editor.board[row][file] = { type: editor.tray.type, color: editor.tray.color };
    editor.ep = "";
    editor.halfmove = 0;
    editor.fullmove = 1;
    editor.error = "";
    render();
    return;
  }

  if (editor.source) {
    const fromFile = editor.source.charCodeAt(0) - 97;
    const fromRow = 8 - Number(editor.source[1]);
    if (editor.source === square) {
      editor.source = null;
    } else {
      editor.board[row][file] = editor.board[fromRow][fromFile];
      editor.board[fromRow][fromFile] = null;
      editor.ep = "";
      editor.halfmove = 0;
      editor.fullmove = 1;
      editor.source = null;
      editor.error = "";
    }
    render();
    return;
  }

  if (editor.board[row][file]) {
    editor.source = square;
    render();
  }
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
  if (action === "open-editor") return openEditor();
  if (action === "close-modal") {
    state.modal = null;
    state.editor = null;
    return render();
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
    state.menuOpen = false;
    state.modal = "settings";
    return render();
  }
  if (action === "apply-settings") {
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
  if (action === "editor-clear") {
    state.editor.board = Array.from({ length: 8 }, () => Array(8).fill(null));
    state.editor.rights = { K: false, Q: false, k: false, q: false };
    state.editor.ep = "";
    state.editor.halfmove = 0;
    state.editor.fullmove = 1;
    state.editor.source = null;
    state.editor.error = "";
    return render();
  }
  if (action === "editor-reset") {
    state.editor.board = cloneBoard(new Chess(START_FEN).board());
    state.editor.turn = "w";
    state.editor.rights = { K: true, Q: true, k: true, q: true };
    state.editor.ep = "";
    state.editor.halfmove = 0;
    state.editor.fullmove = 1;
    state.editor.source = null;
    state.editor.error = "";
    return render();
  }
  if (action === "analyze-position") return applyEditorPosition();
  if (action === "load-fen") {
    return loadEditorFen(document.querySelector("#editor-fen")?.value || "");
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
    cell.addEventListener("click", () => {
      if (state.suppressNextClick) {
        state.suppressNextClick = false;
        return;
      }
      if (state.modal === "editor") handleEditorSquare(cell.dataset.square);
      else handleNormalSquare(cell.dataset.square);
    });
    cell.addEventListener("dragstart", (event) => {
      state.dragSource = cell.dataset.square;
      event.dataTransfer?.setData("text/plain", state.dragSource);
    });
    cell.addEventListener("dragover", (event) => event.preventDefault());
    cell.addEventListener("dragend", () => { state.dragSource = null; });
    cell.addEventListener("drop", (event) => {
      event.preventDefault();
      const from = state.dragSource || event.dataTransfer?.getData("text/plain");
      if (!from) return;
      if (state.modal === "editor") {
        state.editor.tray = null;
        state.editor.source = from;
        handleEditorSquare(cell.dataset.square);
      } else {
        addMove(from, cell.dataset.square, null);
      }
      state.suppressNextClick = true;
      setTimeout(() => { state.suppressNextClick = false; }, 250);
      state.dragSource = null;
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
        : { color: value[0], type: value[1] };
      state.editor.source = null;
      render();
    });
  });

  rootElement.querySelectorAll("[data-turn]").forEach((button) => {
    button.addEventListener("click", () => {
      state.editor.turn = button.dataset.turn;
      render();
    });
  });

  rootElement.querySelectorAll("[data-right]").forEach((input) => {
    input.addEventListener("change", () => {
      state.editor.rights[input.dataset.right] = input.checked;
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
  epInput?.addEventListener("input", () => {
    state.editor.ep = epInput.value.trim();
  });
  const fenInput = rootElement.querySelector("#editor-fen");
  fenInput?.addEventListener("input", () => {
    const active = document.activeElement;
    if (active === fenInput) fenInput.dataset.dirty = "true";
  });

  const depth = rootElement.querySelector("#depth-control");
  depth?.addEventListener("input", () => {
    rootElement.querySelector("#depth-value").value = depth.value;
    rootElement.querySelector("#depth-value").textContent = depth.value;
  });
  const loss = rootElement.querySelector("#loss-control");
  loss?.addEventListener("input", () => {
    const formatted = (Number(loss.value) / 100).toFixed(2);
    rootElement.querySelector("#loss-value").value = formatted;
    rootElement.querySelector("#loss-value").textContent = formatted;
  });

  rootElement.querySelector(".modal-backdrop[data-dismiss='true']")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) {
      state.modal = null;
      state.editor = null;
      render();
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
  font-family: "Manrope", "Segoe UI", sans-serif;
  color: #eef3ef;
  background: #101311;
  font-synthesis: none;
  text-rendering: optimizeLegibility;
  --surface: #181d1a;
  --surface-raised: #1d2420;
  --surface-soft: #202823;
  --line: rgba(224, 240, 228, .09);
  --muted: #8d9990;
  --quiet: #5f6b63;
  --mint: #a7d2af;
  --mint-strong: #7cc58b;
  --blue: #4ba5ff;
  --violet: #b487ff;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  min-width: 320px;
  min-height: 100vh;
  background:
    radial-gradient(800px 460px at 50% -150px, rgba(93, 134, 101, .12), transparent 68%),
    #101311;
}

button, input { font: inherit; }
button { color: inherit; }
.app-shell { width: min(1440px, 100%); margin: 0 auto; padding: 0 42px 24px; }

.topbar {
  height: 74px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--line);
}

.brand { display: flex; align-items: center; gap: 10px; text-decoration: none; color: inherit; }
.brand-mark {
  width: 31px; height: 31px; display: grid; place-items: center; border-radius: 9px;
  color: #132018; background: var(--mint); font-weight: 800; font-size: 22px;
}
.brand-word { font-weight: 800; letter-spacing: -.5px; font-size: 15px; }
.brand-sub { margin-left: 4px; color: #77877b; font: 10px "DM Mono", monospace; letter-spacing: 1.5px; }
.top-actions { position: relative; display: flex; align-items: center; gap: 10px; }
.online-badge {
  display: inline-flex; align-items: center; gap: 7px; color: #9eb4a2; font-size: 11px;
  padding: 8px 11px; border: 1px solid var(--line); border-radius: 20px; margin-right: 5px;
}
.status-led { width: 6px; height: 6px; border-radius: 50%; background: #73cf8a; box-shadow: 0 0 9px #73cf8a88; }
.subtle-button, .icon-button {
  border: 1px solid var(--line); background: #171d19; border-radius: 9px; cursor: pointer;
  transition: background .18s ease, border-color .18s ease, transform .18s ease;
}
.subtle-button:hover, .icon-button:hover, .board-controls button:hover { background: #28332b; border-color: #506757; }
.header-button { padding: 9px 13px; font-size: 11px; color: #d3e2d6; }
.icon-button { width: 36px; height: 36px; display: grid; place-items: center; color: #a6b1a8; font-size: 17px; }
.icon-button.compact { width: 31px; height: 31px; font-size: 15px; }
.menu-popover {
  position: absolute; z-index: 20; right: 0; top: 45px; width: 210px; padding: 6px;
  background: #202722; border: 1px solid #3b463e; border-radius: 12px; box-shadow: 0 18px 48px #0008;
}
.menu-popover button {
  display: block; width: 100%; padding: 10px; border: 0; border-radius: 7px; text-align: left;
  color: #d8e1da; background: transparent; cursor: pointer; font-size: 12px;
}
.menu-popover button:hover { background: #303b33; }
.hidden { display: none !important; }

.page-heading {
  display: flex; justify-content: space-between; align-items: end; padding: 31px 0 23px;
}
.eyebrow { margin: 0 0 7px; color: #849789; font: 9px "DM Mono", monospace; letter-spacing: 1.65px; }
.page-heading h1 { margin: 0; font-size: clamp(24px, 3vw, 35px); letter-spacing: -1.5px; font-weight: 700; }
.page-subtitle { margin: 7px 0 0; color: #829087; font-size: 12px; }
.session-chip { display: flex; gap: 8px; align-items: center; padding-bottom: 4px; color: #829087; font-size: 10px; }
.session-icon { color: var(--mint); font-size: 15px; }

.workspace { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 28px; align-items: start; }
.board-column { min-width: 0; }
.board-toolbar { display: flex; justify-content: space-between; align-items: center; height: 35px; margin-bottom: 11px; }
.turn-indicator { display: flex; align-items: center; gap: 9px; color: #d7e1d9; font-size: 12px; font-weight: 600; }
.turn-dot { width: 10px; height: 10px; border-radius: 50%; border: 1px solid #a9b5ad; box-shadow: 0 0 0 3px #ffffff08; }
.white-turn { background: #e8eee8; }
.black-turn { background: #39433c; }
.engine-state { display: flex; align-items: center; gap: 7px; color: #90a697; font: 10px "DM Mono", monospace; }
.error-state { color: #ec9f8e; }
.pulse-dot { display: inline-block; width: 6px; height: 6px; background: var(--mint-strong); border-radius: 50%; box-shadow: 0 0 8px #80ca90; }
.error-state .pulse-dot { background: #e88b79; box-shadow: 0 0 8px #e88b79; }

.board-and-eval { display: grid; grid-template-columns: minmax(0, 1fr) 39px; gap: 14px; align-items: stretch; }
.board-frame { min-width: 0; padding: 5px; background: #1e2821; border: 1px solid #344237; border-radius: 12px; box-shadow: 0 16px 42px #0509077a; }
.board-grid {
  position: relative; display: grid; grid-template-columns: repeat(8, 1fr); grid-template-rows: repeat(8, 1fr);
  aspect-ratio: 1; width: 100%; overflow: hidden; border-radius: 7px; touch-action: manipulation;
}
.square {
  position: relative; display: grid; place-items: center; min-width: 0; min-height: 0; padding: 0;
  border: 0; border-radius: 0; cursor: pointer; user-select: none; -webkit-user-select: none;
}
.light-square { background: #dce8d9; }
.dark-square { background: #749278; }
.square.last-square::after {
  position: absolute; inset: 0; content: ""; background: #f0df6780; pointer-events: none;
}
.square.check-square { box-shadow: inset 0 0 0 3px #d45d5d; }
.square.selected-square::after {
  position: absolute; inset: 0; content: ""; background: #e5df4680; box-shadow: inset 0 0 0 3px #fbf39c; pointer-events: none;
}
.square:hover { filter: brightness(1.07); }
.piece {
  position: relative; z-index: 1; line-height: 1; font-family: "Segoe UI Symbol", "Noto Sans Symbols 2", serif;
  font-size: clamp(25px, 5.2vw, 65px); transform: translateY(-1px);
}
.white-piece { color: #f5f7ed; text-shadow: -1px -1px 0 #34493b, 1px -1px 0 #34493b, -1px 1px 0 #34493b, 1px 1px 0 #34493b, 0 3px 4px #18251cbb; }
.black-piece { color: #27342b; text-shadow: 0 1px 0 #d9e8d8, 0 3px 3px #18301e80; }
.coordinate { position: absolute; z-index: 2; font: 9px "DM Mono", monospace; pointer-events: none; }
.rank-coordinate { top: 4px; left: 4px; }
.file-coordinate { right: 4px; bottom: 3px; }
.light-square .coordinate { color: #58765e; }
.dark-square .coordinate { color: #e4eddf; }
.arrow-overlay { position: absolute; inset: 0; z-index: 3; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
.move-arrow { fill: none; stroke-width: .14; stroke-linecap: round; opacity: .78; }
.arrow-best { stroke: var(--blue); }
.arrow-creative { stroke: var(--violet); stroke-dasharray: .25 .09; opacity: .86; }
.evaluation-column { display: flex; flex-direction: column; align-items: center; min-height: 100%; }
.eval-value { min-height: 23px; color: #d7e2d9; font: 11px "DM Mono", monospace; }
.evaluation-bar {
  position: relative; flex: 1; width: 16px; min-height: 200px; margin: 4px 0;
  overflow: hidden; border: 1px solid #7c8b7e; border-radius: 8px; background: #202722;
  box-shadow: inset 0 2px 6px #0008;
}
.eval-white-fill { position: absolute; bottom: 0; left: 0; width: 100%; background: linear-gradient(0deg,#dde8dc,#eef3e8); transition: height .35s ease; }
.eval-center { position: absolute; top: 50%; left: -2px; right: -2px; height: 1px; background: #455148; }
.eval-side-label { color: #78877c; writing-mode: vertical-rl; font: 8px "DM Mono", monospace; letter-spacing: 1px; }
.dark-label { margin-top: 5px; color: #637067; }

.board-controls {
  display: flex; gap: 5px; align-items: center; margin: 13px 0 20px; padding: 8px;
  border: 1px solid var(--line); background: #151a17; border-radius: 11px;
}
.board-controls button {
  min-width: 33px; height: 31px; padding: 0 8px; border: 1px solid transparent; border-radius: 7px;
  color: #b5c2b8; background: transparent; cursor: pointer; font-size: 13px;
}
.ply-counter { min-width: 50px; color: #69776d; text-align: center; font: 9px "DM Mono", monospace; }
.control-divider { width: 1px; height: 19px; margin: 0 4px; background: var(--line); }
.board-controls .editor-control { margin-left: auto; padding: 0 10px; color: #d2e3d5; border-color: #39473d; font-size: 10px; }
.editor-control span { color: var(--mint); font-size: 16px; vertical-align: -1px; }
.board-controls .fen-control { color: #87988b; font: 9px "DM Mono", monospace; }

.history-panel, .recommendation-card, .candidates-card {
  padding: 17px; border: 1px solid var(--line); border-radius: 12px; background: linear-gradient(135deg,#1a201c,#171c19);
}
.panel-heading { display: flex; align-items: center; justify-content: space-between; }
.panel-heading h2 { margin: 0; color: #e4ebe5; font-size: 14px; letter-spacing: -.3px; }
.panel-heading .eyebrow { margin-bottom: 4px; font-size: 8px; }
.history-count, .depth-tag { color: #728078; font: 9px "DM Mono", monospace; }
.move-list { display: flex; flex-wrap: wrap; gap: 5px 14px; max-height: 104px; overflow: auto; padding: 13px 0 2px; }
.move-pair { display: inline-flex; align-items: center; gap: 4px; }
.move-number { color: #77847a; font: 10px "DM Mono", monospace; }
.move-chip {
  border: 1px solid transparent; border-radius: 5px; padding: 4px 6px; background: transparent;
  color: #b7c5ba; font-size: 11px; cursor: pointer;
}
.move-chip:hover, .move-chip.active { color: #d9ebdc; background: #2a362d; border-color: #455748; }
.history-empty { padding: 15px 0 2px; color: #758179; font-size: 11px; }
.variation-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 11px; padding-top: 10px; border-top: 1px solid var(--line); }
.variation-row > span { margin-right: 3px; color: #78867c; font-size: 9px; }
.variation-chip { padding: 5px 8px; border: 1px solid #343f37; border-radius: 7px; background: #202721; color: #c3d1c5; cursor: pointer; font-size: 10px; }
.variation-chip.active { border-color: #68816c; color: #dcf0df; }

.analysis-column { display: grid; gap: 13px; }
.recommendation-card { padding: 17px; }
.recommendation-item { display: grid; grid-template-columns: 1fr auto; gap: 4px 10px; padding: 14px 0; border-bottom: 1px solid var(--line); }
.recommendation-label { display: flex; align-items: center; gap: 7px; color: #8e9b91; font-size: 10px; }
.legend-dot { display: inline-block; width: 7px; height: 7px; border-radius: 2px; }
.blue-dot { background: var(--blue); box-shadow: 0 0 7px #4ba5ff72; }
.violet-dot { background: var(--violet); box-shadow: 0 0 7px #b487ff72; }
.recommendation-move { grid-column: 2; grid-row: 1 / span 2; align-self: center; color: #f1f5f0; font: 600 21px "DM Mono", monospace; }
.creative-item .recommendation-move { color: #d8c6ff; }
.recommendation-eval { grid-column: 1; color: #66756b; font: 9px "DM Mono", monospace; }
.brilliant-mark { color: #d9bf84; font-size: 13px; }
.creative-empty { display: flex; gap: 9px; align-items: center; min-height: 62px; padding: 12px 0; color: #87938a; font-size: 10px; line-height: 1.5; border-bottom: 1px solid var(--line); }
.recommendation-footer { display: flex; justify-content: space-between; padding-top: 13px; color: #77847a; font-size: 9px; }
.recommendation-footer strong { color: #b9c9bd; font-weight: 600; }
.candidates-card { padding: 17px 14px 13px; }
.candidate-list { display: grid; gap: 2px; margin-top: 11px; }
.candidate-row {
  display: grid; grid-template-columns: 24px 54px minmax(0,1fr) 43px; align-items: center; gap: 6px;
  min-height: 36px; padding: 0 7px; border-radius: 7px; color: #94a097;
}
.candidate-row:nth-child(even) { background: #1e2520; }
.candidate-row.candidate-best { background: #182b36; color: #d2ebff; }
.candidate-row.candidate-creative { background: #2a2137; color: #e8ddff; }
.candidate-number { color: #65756a; font: 9px "DM Mono", monospace; }
.candidate-san { color: #e1e9e2; font: 600 12px "DM Mono", monospace; }
.candidate-line { overflow: hidden; color: #839087; text-overflow: ellipsis; white-space: nowrap; font-size: 9px; }
.candidate-eval { color: #aab8ad; text-align: right; font: 9px "DM Mono", monospace; }
.candidate-note { padding-top: 11px; color: #718076; font-size: 9px; line-height: 1.55; }
.empty-analysis { display: flex; gap: 9px; align-items: center; padding: 22px 4px; color: #839087; font-size: 11px; }
.privacy-note { display: flex; gap: 9px; align-items: center; padding: 6px 4px; color: #77857a; font-size: 9px; line-height: 1.5; }
.privacy-icon { color: #84aa8b; font-size: 14px; }
.footer { display: flex; justify-content: space-between; padding: 20px 2px 0; color: #566259; font: 9px "DM Mono", monospace; }
.footer-separator { padding: 0 6px; color: #7d9180; }

.modal-backdrop {
  position: fixed; inset: 0; z-index: 40; display: grid; place-items: center; padding: 20px;
  background: #050806c9; backdrop-filter: blur(7px);
}
.modal {
  width: min(520px, 100%); max-height: calc(100vh - 40px); overflow: auto; padding: 22px;
  border: 1px solid #3b473e; border-radius: 16px; background: #191f1b; box-shadow: 0 28px 90px #000a;
}
.editor-modal { width: min(980px, 100%); }
.modal-heading { display: flex; align-items: center; justify-content: space-between; margin-bottom: 11px; }
.modal-heading h2, .promotion-modal h2 { margin: 0; font-size: 20px; letter-spacing: -.6px; }
.modal-copy { max-width: 760px; margin: 0 0 17px; color: #8c9990; font-size: 11px; line-height: 1.6; }
.editor-layout { display: grid; grid-template-columns: minmax(260px,1fr) minmax(250px,320px); gap: 20px; align-items: start; }
.editor-board-wrap { padding: 5px; border: 1px solid #35443a; border-radius: 12px; background: #202a23; }
.editor-tools { display: grid; gap: 13px; }
.tool-section { padding: 12px; border: 1px solid var(--line); border-radius: 10px; background: #1d241f; }
.tool-section h3 { margin: 0 0 10px; color: #aebdb1; font-size: 10px; font-weight: 600; }
.piece-palette { display: grid; grid-template-columns: repeat(6,1fr); gap: 5px; }
.palette-piece { height: 39px; border: 1px solid transparent; border-radius: 7px; background: #252e28; color: #e5eee5; font: 25px "Segoe UI Symbol", serif; cursor: pointer; }
.palette-piece:hover, .palette-piece.active { border-color: #89b695; background: #304337; }
.erase-tool { color: #e09b8c; font: 17px "DM Mono", monospace; }
.segmented { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; margin-bottom: 9px; }
.segmented button { padding: 8px; border: 1px solid #354138; border-radius: 7px; background: #202822; color: #87958a; cursor: pointer; font-size: 9px; }
.segmented button.active { border-color: #6f9c77; background: #304636; color: #d7e8d9; }
.full-width { width: 100%; }
.subtle-button.full-width { margin-top: 5px; padding: 8px; text-align: left; color: #a9b6ac; font-size: 9px; }
.castling-options { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.check-option { display: flex; align-items: center; gap: 6px; color: #9aa79d; font-size: 9px; }
.check-option input { accent-color: #89bc92; }
.text-field { width: 100%; padding: 9px; border: 1px solid #38443b; border-radius: 7px; outline: 0; background: #131814; color: #cfdbd0; font: 10px "DM Mono", monospace; }
.text-field:focus { border-color: #7da986; }
.field-hint { margin: 6px 0 0; color: #657269; font-size: 8px; }
.inline-error { margin: 0; color: #f0a08f; font-size: 10px; line-height: 1.5; }
.primary-button { padding: 11px 14px; border: 1px solid #91bd98; border-radius: 8px; background: #a7d2af; color: #152119; cursor: pointer; font-size: 11px; font-weight: 700; }
.primary-button:hover { background: #c0e0c5; }
.setting-row { display: flex; align-items: center; justify-content: space-between; margin-top: 18px; }
.setting-row div { display: grid; gap: 4px; }
.setting-row strong { color: #dbe5dc; font-size: 11px; }
.setting-row span { color: #7e8b81; font-size: 9px; }
.setting-row output { color: #b7d5bb; font: 13px "DM Mono", monospace; }
input[type="range"] { width: 100%; margin: 12px 0 3px; accent-color: #8ab995; }
.settings-modal .primary-button { margin-top: 20px; }
.promotion-modal { width: min(340px,100%); text-align: center; }
.promotion-modal p { margin: 7px 0 18px; color: #8c9990; font-size: 11px; }
.promotion-options { display: grid; grid-template-columns: repeat(4,1fr); gap: 8px; }
.promotion-options button { height: 62px; border: 1px solid #3c493f; border-radius: 10px; background: #202822; color: #e4eee5; font: 40px "Segoe UI Symbol",serif; cursor: pointer; }
.promotion-options button:hover { background: #324638; border-color: #83b28c; }
.toast { position: fixed; left: 50%; bottom: 22px; z-index: 70; max-width: min(500px,calc(100vw - 28px)); padding: 11px 15px; border: 1px solid #49584c; border-radius: 9px; background: #252e28; color: #e1eae2; font-size: 11px; box-shadow: 0 10px 38px #0008; opacity: 0; transform: translate(-50%,14px); pointer-events: none; transition: .2s ease; }
.toast.visible { opacity: 1; transform: translate(-50%,0); }

@media (max-width: 1000px) {
  .app-shell { padding-left: 26px; padding-right: 26px; }
  .workspace { grid-template-columns: minmax(0,1fr) 300px; gap: 18px; }
  .board-and-eval { grid-template-columns: minmax(0,1fr) 32px; gap: 9px; }
  .analysis-column { gap: 10px; }
  .recommendation-card, .candidates-card { padding: 14px; }
  .candidate-row { grid-template-columns: 22px 48px minmax(0,1fr) 40px; gap: 4px; }
}

@media (max-width: 760px) {
  .app-shell { padding: 0 16px 18px; }
  .topbar { height: 62px; }
  .brand-sub, .online-badge { display: none; }
  .top-actions { gap: 6px; }
  .header-button { padding: 8px 10px; font-size: 9px; }
  .page-heading { padding: 24px 0 18px; }
  .page-heading h1 { font-size: 26px; }
  .page-subtitle { max-width: 340px; font-size: 10px; }
  .session-chip { display: none; }
  .workspace { grid-template-columns: minmax(0,1fr); gap: 15px; }
  .analysis-column { grid-template-columns: 1fr; }
  .board-toolbar { height: 29px; margin-bottom: 9px; }
  .board-and-eval { grid-template-columns: minmax(0,1fr) 30px; gap: 8px; }
  .board-frame { padding: 4px; border-radius: 9px; }
  .board-grid { border-radius: 5px; }
  .piece { font-size: clamp(28px, 10.1vw, 64px); }
  .coordinate { font-size: 8px; }
  .evaluation-bar { width: 13px; min-height: 160px; }
  .board-controls { margin: 10px 0 14px; padding: 5px; gap: 2px; }
  .board-controls button { min-width: 29px; padding: 0 5px; font-size: 11px; }
  .board-controls .editor-control { padding: 0 7px; font-size: 9px; }
  .history-panel { padding: 14px; }
  .footer { gap: 8px; font-size: 8px; }
  .editor-modal { padding: 16px; }
  .editor-layout { grid-template-columns: minmax(0,1fr); }
  .editor-board-wrap { max-width: 500px; margin: auto; }
  .editor-tools { grid-template-columns: 1fr 1fr; }
  .editor-tools > .tool-section:last-of-type { grid-column: 1 / -1; }
  .editor-tools > .primary-button { grid-column: 1 / -1; }
}

@media (max-width: 410px) {
  .app-shell { padding-left: 10px; padding-right: 10px; }
  .brand-word { font-size: 13px; }
  .top-actions { gap: 4px; }
  .header-button { max-width: 105px; padding: 7px; font-size: 8px; }
  .icon-button { width: 32px; height: 32px; }
  .page-heading h1 { font-size: 23px; }
  .engine-state { font-size: 8px; }
  .board-and-eval { grid-template-columns: minmax(0,1fr) 25px; gap: 6px; }
  .evaluation-bar { width: 11px; }
  .board-controls button { min-width: 25px; }
  .board-controls .editor-control { font-size: 8px; }
  .control-divider { margin: 0 1px; }
  .editor-tools { grid-template-columns: 1fr; }
  .editor-tools > .tool-section:last-of-type, .editor-tools > .primary-button { grid-column: auto; }
}
~~~~~

## src/uciEngine.js

~~~~~text
export function parseInfoLine(line) {
  if (!line.startsWith("info ")) return null;
  const depth = Number(line.match(/\bdepth\s+(\d+)/)?.[1] || 0);
  const multipv = Number(line.match(/\bmultipv\s+(\d+)/)?.[1] || 1);
  const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
  const pv = line.match(/\bpv\s+(.+)$/)?.[1]?.trim();
  if (!scoreMatch || !pv) return null;
  const wdlMatch = line.match(/\bwdl\s+(\d+)\s+(\d+)\s+(\d+)/);
  return {
    depth,
    multipv,
    cp: scoreMatch[1] === "cp" ? Number(scoreMatch[2]) : null,
    mate: scoreMatch[1] === "mate" ? Number(scoreMatch[2]) : null,
    pv,
    wdl: wdlMatch ? wdlMatch.slice(1).map(Number) : null,
    uci: pv.split(/\s+/)[0]
  };
}

export class UciEngine {
  constructor(scriptUrl) {
    this.scriptUrl = scriptUrl;
    this.worker = null;
    this.ready = false;
    this.active = null;
    this.pending = null;
    this.failure = null;
  }

  start() {
    if (this.worker) return;
    this.worker = new Worker(this.scriptUrl);
    this.worker.onmessage = (event) => this.handleLine(String(event.data || "").trim());
    this.worker.onerror = (event) => {
      this.failure = event.message || "Не удалось запустить Stockfish.";
      this.active?.onError?.(this.failure);
      this.pending?.onError?.(this.failure);
      this.active = null;
      this.pending = null;
    };
    this.worker.postMessage("uci");
  }

  requestAnalysis({ fen, multipv, depth, rootMove, onUpdate, onComplete, onError }) {
    this.start();
    const job = { fen, multipv, depth, rootMove, onUpdate, onComplete, onError, lines: new Map() };
    if (this.active) this.active.cancelled = true;
    this.pending = job;
    if (this.active) {
      this.worker.postMessage("stop");
    } else if (this.ready) {
      this.startPending();
    }
  }

  handleLine(line) {
    if (line === "uciok") {
      this.worker.postMessage("setoption name Threads value 1");
      this.worker.postMessage("setoption name Hash value 64");
      this.worker.postMessage("setoption name UCI_ShowWDL value true");
      this.worker.postMessage("isready");
      return;
    }
    if (line === "readyok") {
      this.ready = true;
      this.startPending();
      return;
    }
    if (line.startsWith("info ")) {
      const parsed = parseInfoLine(line);
      if (!parsed || !this.active || this.active.cancelled) return;
      const previous = this.active.lines.get(parsed.multipv);
      if (!previous || parsed.depth >= previous.depth) {
        this.active.lines.set(parsed.multipv, parsed);
        this.active.onUpdate?.([...this.active.lines.values()].sort((a, b) => a.multipv - b.multipv));
      }
      return;
    }
    if (line.startsWith("bestmove ")) {
      const completed = this.active;
      this.active = null;
      if (completed && !completed.cancelled) {
        const lines = [...completed.lines.values()].sort((a, b) => a.multipv - b.multipv);
        if (lines.length) completed.onComplete?.(lines);
        else completed.onError?.("Stockfish не вернул варианты для этой позиции.");
      }
      this.startPending();
    }
  }

  startPending() {
    if (!this.ready || this.active || !this.pending) return;
    this.active = this.pending;
    this.pending = null;
    this.active.lines.clear();
    this.worker.postMessage("setoption name MultiPV value " + this.active.multipv);
    this.worker.postMessage("position fen " + this.active.fen);
    this.worker.postMessage("go depth " + this.active.depth +
      (this.active.rootMove ? " searchmoves " + this.active.rootMove : ""));
  }

  stop() {
    this.pending = null;
    if (this.active) {
      this.active.cancelled = true;
      this.worker?.postMessage("stop");
    }
  }

  terminate() {
    this.worker?.terminate();
    this.worker = null;
    this.active = null;
    this.pending = null;
    this.ready = false;
  }
}
~~~~~

## test/core.test.js

~~~~~text
import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import {
  chooseCreativeCandidate,
  evaluationSafetyLimit,
  evaluationLoss,
  formatEvaluation,
  groupMoveHistory,
  getPositionOutcome,
  inspectLine,
  isCandidateSafe,
  positionFromEditor,
  readPrincipalVariation,
  validateCreativeCandidate,
  validatePositionFen
} from "../src/core.js";
import { parseInfoLine } from "../src/uciEngine.js";

test("parses UCI MultiPV score, depth, WDL and principal variation", () => {
  const parsed = parseInfoLine("info depth 14 seldepth 18 multipv 3 score cp 42 nodes 8800 wdl 390 480 130 pv e2e4 c7c5 g1f3");
  assert.equal(parsed.depth, 14);
  assert.equal(parsed.multipv, 3);
  assert.equal(parsed.cp, 42);
  assert.equal(parsed.mate, null);
  assert.deepEqual(parsed.wdl, [390, 480, 130]);
  assert.equal(parsed.uci, "e2e4");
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
});

test("mate-distance loss prefers faster wins and slower losses", () => {
  assert.equal(evaluationLoss({ mate: 3 }, { mate: 2 }), 0);
  assert.equal(evaluationLoss({ mate: 3 }, { mate: 5 }), 200);
  assert.equal(evaluationLoss({ mate: -3 }, { mate: -5 }), 0);
  assert.equal(evaluationLoss({ mate: -3 }, { mate: -2 }), 100);
  assert.equal(evaluationLoss({ mate: 3 }, { cp: 250, mate: null }), Infinity);
  assert.equal(evaluationLoss({ mate: -3 }, { cp: -250, mate: null }), 0);
});

test("deeper safety uses the same reduced limit for near-equal positions", () => {
  const best = { cp: 80, mate: null };
  const creative = { cp: 40, mate: null };
  assert.equal(evaluationSafetyLimit(best, 50), 35);
  assert.equal(isCandidateSafe(best, creative, 50), false);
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

test("detects material loss and tactical signals in an engine line", () => {
  const details = inspectLine(
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    "e2e4 d7d5 d2d4 d5e4 g1f3 g8f6"
  );
  assert.equal(details.materialLoss, 1);
  assert.equal(details.captures, 1);
  assert.equal(details.parsedPlies, 6);
});

test("selects a tactical third candidate inside the safety limit", () => {
  const fen = "4k3/8/8/8/8/8/8/KR6 w - - 0 1";
  const candidates = [
    { fen, multipv: 1, uci: "b1b2", cp: 30, mate: null, pv: "b1b2 e8d8" },
    { fen, multipv: 2, uci: "a1a2", cp: 25, mate: null, pv: "a1a2 e8d8" },
    { fen, multipv: 3, uci: "b1b8", cp: 15, mate: null, pv: "b1b8 e8f7 b8b7 f7e6" },
    { fen, multipv: 4, uci: "b1b3", cp: -80, mate: null, pv: "b1b3 e8d8" }
  ];
  assert.equal(inspectLine(fen, candidates[2].pv).checks, 2);
  assert.equal(evaluationLoss(candidates[0], candidates[2]), 15);
  assert.equal(chooseCreativeCandidate(candidates, 50)?.multipv, 3);
  assert.equal(chooseCreativeCandidate(candidates, 10), null);
  const overLimitTactic = { ...candidates[2], multipv: 4, cp: -25 };
  assert.equal(evaluationLoss(candidates[0], overLimitTactic), 55);
  assert.equal(chooseCreativeCandidate([candidates[0], overLimitTactic], 50), null);
});

test("rechecks creative safety against the strongest move from deeper MultiPV", () => {
  const lines = [
    { uci: "e2e4", cp: 140, mate: null },
    { uci: "d2d4", cp: 160, mate: null },
    { uci: "b1c3", cp: 100, mate: null }
  ];
  const rejected = validateCreativeCandidate(lines, "b1c3", 50);
  assert.equal(rejected.best.uci, "d2d4");
  assert.equal(rejected.creative, null);

  const accepted = validateCreativeCandidate([
    lines[1],
    { uci: "b1c3", cp: 125, mate: null }
  ], "b1c3", 50);
  assert.equal(accepted.best.uci, "d2d4");
  assert.equal(accepted.creative.uci, "b1c3");

  assert.equal(validateCreativeCandidate(lines, "d2d4", 50).creative, null);
  assert.equal(validateCreativeCandidate(lines, "g1f3", 50).creative, null);
});

test("ignores quiet alternatives and isolated checks as creative recommendations", () => {
  const openingFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const quietLines = [
    { fen: openingFen, uci: "e2e4", cp: 25, mate: null, pv: "e2e4 d7d5 g1f3 g8f6" },
    { fen: openingFen, uci: "b1c3", cp: 20, mate: null, pv: "b1c3 d7d5 g1f3 g8f6" }
  ];
  assert.equal(chooseCreativeCandidate(quietLines), null);

  const checkFen = "4k3/8/8/8/8/8/8/K3R3 w - - 0 1";
  const checkLines = [
    { fen: checkFen, uci: "e1e2", cp: 20, mate: null, pv: "e1e2 e8d8" },
    { fen: checkFen, uci: "e1e7", cp: 15, mate: null, pv: "e1e7 e8d8" }
  ];
  assert.equal(chooseCreativeCandidate(checkLines), null);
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

## vite.config.js

~~~~~text
import { defineConfig } from "vite";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

function injectPrecacheAssets() {
  return {
    name: "repsachess-precache-assets",
    closeBundle() {
      const output = resolve(process.cwd(), "dist", "app");
      const index = readFileSync(resolve(output, "index.html"), "utf8");
      const assetsDir = resolve(output, "assets");
      const assets = readdirSync(assetsDir)
        .filter((name) => /\.(?:js|css)$/.test(name))
        .map((name) => "assets/" + name);
      const serviceWorkerPath = resolve(output, "sw.js");
      const serviceWorker = readFileSync(serviceWorkerPath, "utf8")
        .replace("const BUILD_ASSETS = [];", "const BUILD_ASSETS = " + JSON.stringify(assets) + ";");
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
