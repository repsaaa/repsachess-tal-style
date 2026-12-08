import test from "node:test";
import assert from "node:assert/strict";
import { inspectAndroidApkUpdate, inspectPwaUpdate } from "../src/pwaUpdates.js";

test("PWA update check invokes the service worker once and reports a found update", async () => {
  let updates = 0;
  let listener;
  const registration = {
    installing: null,
    waiting: null,
    addEventListener(_name, callback) { listener = callback; },
    removeEventListener() { listener = null; },
    async update() { updates += 1; listener?.(); }
  };
  const container = { async getRegistration(scope) { assert.equal(scope, "/repsachess/"); return registration; } };
  const result = await inspectPwaUpdate(container, "/repsachess/", null, 0);
  assert.equal(updates, 1);
  assert.equal(result.status, "update-found");
  assert.equal(result.registration, registration);
});

test("PWA update check handles an up-to-date or unregistered app without failing", async () => {
  const upToDate = await inspectPwaUpdate({ async getRegistration() {
    return { installing: null, waiting: null, async update() {} };
  } }, "/", null, 0);
  assert.equal(upToDate.status, "up-to-date");
  assert.equal((await inspectPwaUpdate({ async getRegistration() { return null; } }, "/", null, 0)).status, "unregistered");
  assert.equal((await inspectPwaUpdate(null, "/", null, 0)).status, "unsupported");
  assert.equal((await inspectPwaUpdate({ async getRegistration() { throw new Error("offline"); } }, "/", null, 0)).status, "unavailable");
});

test("Android update check offers only a newer signed APK from the exact project release", async () => {
  let url = "";
  const check = (release) => inspectAndroidApkUpdate("0.2.22", async (requested, options) => {
    url = requested;
    assert.equal(options.method, "GET");
    return { ok: true, async json() { return release; } };
  });
  const apkUrl = "https://github.com/repsaaa/repsachess-tal-style/releases/download/v0.2.23/repsachess-android.apk";
  const found = await check({ tag_name: "v0.2.23", draft: false, prerelease: false,
    assets: [{ name: "repsachess-android.apk", browser_download_url: apkUrl }] });
  assert.equal(url, "https://api.github.com/repos/repsaaa/repsachess-tal-style/releases/latest");
  assert.deepEqual(found, { status: "update-found", version: "v0.2.23", downloadUrl: apkUrl });
});

test("Android update check handles current, malformed, missing APK, draft and offline releases", async () => {
  const response = (release) => async () => ({ ok: true, async json() { return release; } });
  assert.equal((await inspectAndroidApkUpdate("0.2.23", response({ tag_name: "v0.2.23", assets: [] }))).status, "up-to-date");
  assert.equal((await inspectAndroidApkUpdate("0.2.22", response({ tag_name: "v0.2.23", assets: [] }))).status, "unavailable");
  assert.equal((await inspectAndroidApkUpdate("0.2.22", response({ tag_name: "v0.2.23", draft: true, assets: [] }))).status, "unavailable");
  assert.equal((await inspectAndroidApkUpdate("0.2.22", response({ tag_name: "nightly", assets: [] }))).status, "unavailable");
  assert.equal((await inspectAndroidApkUpdate("0.2.22", response({ tag_name: "v0.2.23", assets: [
    { name: "repsachess-android.apk", browser_download_url: "https://evil.example/repsachess-android.apk" }
  ] }))).status, "unavailable");
  assert.equal((await inspectAndroidApkUpdate("0.2.22", response({ tag_name: "v0.2.23", assets: [
    { name: "repsachess-android.apk", browser_download_url: "https://github.com/repsaaa/repsachess-tal-style/releases/download/v0.2.22/repsachess-android.apk" }
  ] }))).status, "unavailable");
  assert.equal((await inspectAndroidApkUpdate("0.2.22", async () => { throw new Error("offline"); })).status, "unavailable");
});

test("Android release metadata lookup aborts a stalled request after its independent timeout", async () => {
  let observedSignal;
  const result = await inspectAndroidApkUpdate("0.2.22", (_url, options) => {
    observedSignal = options.signal;
    return new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
  }, 5);
  assert.equal(result.status, "unavailable");
  assert.equal(observedSignal.aborted, true);
});
