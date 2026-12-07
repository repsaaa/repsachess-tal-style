import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const androidMain = await readFile(new URL("../android/app/src/main/java/com/repsachess/app/MainActivity.java", import.meta.url), "utf8");
const androidBuild = await readFile(new URL("../android/app/build.gradle", import.meta.url), "utf8");
const androidCopy = await readFile(new URL("../scripts/copy-android-apk.cjs", import.meta.url), "utf8");
const electronMain = await readFile(new URL("../electron/main.cjs", import.meta.url), "utf8");
const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));

test("Android native request policy allows only the exact Cloud Eval GET and blocks other external URLs", () => {
  const method = androidMain.match(/private static boolean isLichessCloudEval\(Uri uri, String method\) \{([\s\S]*?)\n    \}/);
  assert.ok(method, "Android has a dedicated Cloud Eval allowlist");
  for (const requiredCheck of [
    '"GET".equalsIgnoreCase(method)',
    '"https".equals(uri.getScheme())',
    '"lichess.org".equals(uri.getHost())',
    'uri.getPort() == -1',
    '"/api/cloud-eval".equals(uri.getPath())'
  ]) assert.ok(method[1].includes(requiredCheck), "allowlist requires " + requiredCheck);
  assert.match(androidMain,
    /if \(isLichessCloudEval\(uri, request\.getMethod\(\)\)\) return null;\s*if \(!isAppOrigin\(uri\)\) return forbiddenResponse\(\);/,
    "the request interceptor allows only Cloud Eval before blocking other external origins");
  assert.match(androidMain, /if \(!isAppOrigin\(uri\)\) return forbiddenResponse\(\);/,
    "all other non-app Android requests are blocked");
});

test("Android and Electron identify the versioned app in Cloud Eval User-Agent", () => {
  assert.ok(androidBuild.includes('versionName "' + packageJson.version + '"'));
  assert.ok(androidMain.includes('" repsachess/' + packageJson.version + '"'));
  assert.ok(androidCopy.includes("versionName='" + packageJson.version.replaceAll(".", "\\.") + "'"));
  assert.match(electronMain, /requestHeaders\["User-Agent"\] = "repsachess\/" \+ app\.getVersion\(\)/);
  assert.match(electronMain, /urls: \["https:\/\/lichess\.org\/api\/cloud-eval\*"\]/);
});
