import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import test from "node:test";

const androidMain = await readFile(new URL("../android/app/src/main/java/com/repsachess/app/MainActivity.java", import.meta.url), "utf8");
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const androidBuild = await readFile(new URL("../android/app/build.gradle", import.meta.url), "utf8");
const androidCopy = await readFile(new URL("../scripts/copy-android-apk.cjs", import.meta.url), "utf8");
const electronMain = await readFile(new URL("../electron/main.cjs", import.meta.url), "utf8");
const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const { isAllowedAppRequest } = createRequire(import.meta.url)("../electron/network-policy.cjs");

test("Android native request policy allows only the exact paginated release-list GET externally", () => {
  assert.doesNotMatch(androidMain, /lichess\.org|api\/cloud-eval/i, "Cloud Eval is absent from the Android network policy");
  assert.match(androidMain,
    /if \(isAndroidReleasesApi\(uri, request\.getMethod\(\)\)\) return null;\s*if \(!isAppOrigin\(uri\)\) return forbiddenResponse\(\);/,
    "the request interceptor allows the exact project release-list endpoint and blocks other external hosts");
  assert.match(androidMain, /"api\.github\.com"\.equals\(uri\.getHost\(\)\)[\s\S]*?"\/repos\/repsaaa\/repsachess-tal-style\/releases"\.equals\(uri\.getPath\(\)\)[\s\S]*?"per_page=100"\.equals\(uri\.getQuery\(\)\)/,
    "release metadata requests are limited to the exact public stable-release list request");
  assert.match(androidMain, /startActivity\(new Intent\(Intent\.ACTION_VIEW, uri\)\)/,
    "the native host opens only its exact APK download URL in the Android download handler");
  assert.match(androidMain, /releases\/download\/v\[0-9\][\s\S]*?repsachess-android/,
    "the native host allowlists only versioned signed APK asset paths");
  assert.match(androidMain, /if \(!isAppOrigin\(uri\)\) return forbiddenResponse\(\);/,
    "all other non-app Android requests are blocked");
  assert.match(androidMain, /setWebChromeClient\(new WebChromeClient\(\)[\s\S]*?onJsConfirm[\s\S]*?new android\.app\.AlertDialog\.Builder/,
    "Android presents the update confirmation in a native WebView dialog");
  assert.doesNotMatch(html, /lichess\.org|api\/cloud-eval/i);
  assert.match(html, /connect-src[^\"]*https:\/\/api\.github\.com/,
    "the packaged page CSP permits the explicitly allowlisted release metadata host");
});

test("Android update metadata uses the versioned app identity", () => {
  assert.match(androidBuild, /versionName appPackage\.version\.toString\(\)/);
  assert.match(androidMain, /" repsachess\/" \+ BuildConfig\.VERSION_NAME/);
  assert.match(androidCopy, /require\(path\.join\(root, "package\.json"\)\)\.version/);
  assert.match(androidCopy, /verified existing repsachess release key/);
  assert.match(androidMain, /isAndroidReleasesApi/);
  assert.match(packageJson.version, /^\d+\.\d+\.\d+$/);
  assert.doesNotMatch(electronMain, /lichess\.org|api\/cloud-eval/i);
});

test("Electron allows local requests only and denies Cloud Eval and other external URLs", () => {
  const policy = { appOrigin: "http://127.0.0.1:43210", developmentOrigin: "http://127.0.0.1:5173" };
  assert.equal(isAllowedAppRequest({ ...policy, url: "http://127.0.0.1:43210/assets/app.js", method: "GET" }), true);
  assert.equal(isAllowedAppRequest({ ...policy, url: "http://127.0.0.1:5173/@vite/client", method: "GET" }), true);
  for (const request of [
    { url: "https://lichess.org/api/cloud-eval?fen=position", method: "GET" },
    { url: "https://lichess.org/api/cloud-eval", method: "POST" },
    { url: "http://lichess.org/api/cloud-eval?fen=x", method: "GET" },
    { url: "https://lichess.org/api/cloud-eval/other?fen=x", method: "GET" },
    { url: "https://lichess.org/api/eval?fen=x", method: "GET" },
    { url: "https://evil.example/api/cloud-eval?fen=x", method: "GET" },
    { url: "https://lichess.org:8443/api/cloud-eval?fen=x", method: "GET" },
    { url: "not a URL", method: "GET" }
  ]) assert.equal(isAllowedAppRequest({ ...policy, ...request }), false, JSON.stringify(request));
  assert.doesNotMatch(electronMain, /lichess\.org|api\/cloud-eval/i);
  assert.match(electronMain,
    /onBeforeRequest\(\{ urls: \["http:\/\/\*\/\*", "https:\/\/\*\/\*"\] \}, \(details, callback\) => \{[\s\S]*?cancel: !isAllowedAppRequest/,
    "Electron installs the policy on outgoing HTTP(S) requests");
});
