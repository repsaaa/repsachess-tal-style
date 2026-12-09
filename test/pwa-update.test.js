import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { activatePwaUpdate, androidVersionFromUserAgent, inspectAndroidApkUpdate, inspectPwaUpdate } from "../src/pwaUpdates.js";

const apkRelease = (version, options = {}) => ({
  tag_name: "v" + version,
  draft: Boolean(options.draft),
  prerelease: Boolean(options.prerelease),
  published_at: options.publishedAt || "2026-12-01T10:00:00Z",
  assets: options.assets ?? (options.apk === false ? [] : [{
    name: "repsachess-android.apk",
    state: "uploaded",
    browser_download_url: "https://github.com/repsaaa/repsachess-tal-style/releases/download/v" + version + "/repsachess-android.apk"
  }])
});

const releaseFetcher = (releases, { status = 200, throwError = false } = {}) => async (url, options) => {
  assert.equal(url, "https://api.github.com/repos/repsaaa/repsachess-tal-style/releases?per_page=100");
  assert.equal(options.method, "GET");
  if (throwError) throw new Error("offline");
  return { ok: status >= 200 && status < 300, status, async json() { return releases; } };
};

test("PWA update check offers an already waiting worker without activating it", async () => {
  let updates = 0;
  const messages = [];
  const registration = {
    installing: null,
    waiting: { postMessage(message) { messages.push(message); } },
    addEventListener() {}, removeEventListener() {},
    async update() { updates += 1; }
  };
  const container = { controller: {}, async getRegistration(scope) { assert.equal(scope, "/repsachess/"); return registration; } };
  const result = await inspectPwaUpdate(container, "/repsachess/", null, 0);
  assert.equal(updates, 0, "an already waiting worker needs no network poll");
  assert.equal(result.status, "update-found");
  assert.equal(result.registration, registration);
  assert.deepEqual(messages, [], "checking does not activate or reload the page");
  assert.equal(activatePwaUpdate(registration), true);
  assert.deepEqual(messages, [{ type: "REPSACHESS_ACTIVATE_UPDATE" }], "activation is sent only by explicit user action");
});

test("PWA update check notices a newly installed waiting worker without auto-activation", async () => {
  let updateFound;
  let stateChange;
  const worker = {
    state: "installing",
    addEventListener(name, callback) { if (name === "statechange") stateChange = callback; },
    removeEventListener() {}
  };
  const registration = {
    installing: null, waiting: null, active: {},
    addEventListener(name, callback) { if (name === "updatefound") updateFound = callback; },
    removeEventListener() {},
    async update() {
      this.installing = worker;
      updateFound();
      worker.state = "installed";
      this.waiting = worker;
      stateChange();
    }
  };
  const result = await inspectPwaUpdate({ controller: {}, async getRegistration() { return registration; } }, "/", null, 50);
  assert.equal(result.status, "update-found");
  assert.equal(registration.waiting, worker);
  assert.equal(worker.state, "installed");
});

test("PWA worker activates a waiting update only after the explicit client message", async () => {
  const serviceWorker = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.doesNotMatch(serviceWorker, /\.then\(\(\)\s*=>\s*self\.skipWaiting\(\)\)/,
    "installation does not skip the waiting phase automatically");
  assert.match(serviceWorker, /event\.data\?\.type\s*===\s*"REPSACHESS_ACTIVATE_UPDATE"[\s\S]*?self\.skipWaiting\(\)/,
    "only the explicit user-triggered message asks the worker to activate");
});

test("PWA update check handles current, unregistered, unsupported and offline states", async () => {
  const upToDate = await inspectPwaUpdate({ async getRegistration() {
    return { installing: null, waiting: null, async update() {} };
  } }, "/", null, 0);
  assert.equal(upToDate.status, "up-to-date");
  assert.equal((await inspectPwaUpdate({ async getRegistration() { return null; } }, "/", null, 0)).status, "unregistered");
  assert.equal((await inspectPwaUpdate(null, "/", null, 0)).status, "unsupported");
  assert.equal((await inspectPwaUpdate({ async getRegistration() { throw new Error("offline"); } }, "/", null, 0)).status, "unavailable");
  assert.equal(activatePwaUpdate({ waiting: null }), false);
});

test("Android auto-update selects the latest newer stable release that actually contains the APK", async () => {
  const found = await inspectAndroidApkUpdate("0.2.26", releaseFetcher([
    apkRelease("0.2.29", { apk: false }),
    apkRelease("0.2.28", { apk: false }),
    apkRelease("0.2.27")
  ]));
  assert.deepEqual(found, {
    status: "update-found",
    version: "v0.2.27",
    downloadUrl: "https://github.com/repsaaa/repsachess-tal-style/releases/download/v0.2.27/repsachess-android.apk"
  });
});

test("Android lookup accepts the newest APK release and ignores draft/prerelease releases", async () => {
  const found = await inspectAndroidApkUpdate("0.2.26", releaseFetcher([
    apkRelease("0.2.29", { prerelease: true }),
    apkRelease("0.2.28", { draft: true }),
    apkRelease("0.2.27")
  ]));
  assert.equal(found.version, "v0.2.27");
});

test("Android updater reports current or older installed versions without offering a downgrade", async () => {
  const releases = [apkRelease("0.2.27"), apkRelease("0.2.25")];
  assert.deepEqual(await inspectAndroidApkUpdate("0.2.27", releaseFetcher(releases)), { status: "up-to-date", version: "v0.2.27" });
  assert.deepEqual(await inspectAndroidApkUpdate("0.2.28", releaseFetcher(releases)), { status: "up-to-date", version: "v0.2.27" });
  assert.equal((await inspectAndroidApkUpdate("0.2.26", releaseFetcher([apkRelease("0.2.25")]))).status, "up-to-date");
});

test("Android lookup rejects missing assets, invalid name/URL, and mismatched release URLs", async () => {
  assert.deepEqual(await inspectAndroidApkUpdate("0.2.26", releaseFetcher([apkRelease("0.2.27", { apk: false })])), {
    status: "unavailable", reason: "no-apk-release"
  });
  const pendingAsset = await inspectAndroidApkUpdate("0.2.26", releaseFetcher([
    apkRelease("0.2.27", { assets: [
      { name: "repsachess-android.apk", state: "new", browser_download_url: "https://github.com/repsaaa/repsachess-tal-style/releases/download/v0.2.27/repsachess-android.apk" }
    ] })
  ]));
  assert.equal(pendingAsset.reason, "no-apk-release");
  for (const asset of [
    { name: "repsachess-android-v0.2.27.apk", browser_download_url: "https://github.com/repsaaa/repsachess-tal-style/releases/download/v0.2.27/repsachess-android.apk" },
    { name: "repsachess-android.apk", browser_download_url: "https://evil.example/repsachess-android.apk" },
    { name: "repsachess-android.apk", browser_download_url: "https://github.com/repsaaa/repsachess-tal-style/releases/download/v0.2.26/repsachess-android.apk" }
  ]) {
    assert.equal((await inspectAndroidApkUpdate("0.2.26", releaseFetcher([apkRelease("0.2.27", { assets: [asset] })]))).status, "unavailable");
  }
});

test("Android lookup reports rate limit, offline, timeout, malformed metadata and invalid version", async () => {
  assert.deepEqual(await inspectAndroidApkUpdate("0.2.26", releaseFetcher([], { status: 429 })), { status: "unavailable", reason: "rate-limited" });
  assert.deepEqual(await inspectAndroidApkUpdate("0.2.26", releaseFetcher([], { status: 500 })), { status: "unavailable", reason: "http-error" });
  assert.deepEqual(await inspectAndroidApkUpdate("0.2.26", releaseFetcher([], { throwError: true })), { status: "unavailable", reason: "network-error" });
  assert.deepEqual(await inspectAndroidApkUpdate("nightly", releaseFetcher([])), { status: "unavailable", reason: "invalid-version" });
  assert.deepEqual(await inspectAndroidApkUpdate("0.2.26", async (_url, options) => {
    await new Promise((resolve, reject) => options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
  }, 5), { status: "unavailable", reason: "timeout" });
});

test("Android version is read from the WebView user agent and malformed markers are not guessed", () => {
  assert.equal(androidVersionFromUserAgent("Mozilla/5.0 (Linux; Android 15) repsachess/0.2.26 (+https://github.com/repsaaa/repsachess-tal-style)"), "0.2.26");
  assert.equal(androidVersionFromUserAgent("Mozilla/5.0 Chrome/131.0"), null);
  assert.equal(androidVersionFromUserAgent("Android repsachess/nightly"), null);
});

test("Android release metadata lookup aborts a stalled request after its independent timeout", async () => {
  let observedSignal;
  const result = await inspectAndroidApkUpdate("0.2.23", (_url, options) => {
    observedSignal = options.signal;
    return new Promise((_resolve, reject) => options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
  }, 5);
  assert.equal(result.status, "unavailable");
  assert.equal(result.reason, "timeout");
  assert.equal(observedSignal.aborted, true);
});
