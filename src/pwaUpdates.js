/** Check for a waiting browser worker without activating or reloading it. */
export async function inspectPwaUpdate(container, scope, currentRegistration = null, settleMs = 10000) {
  if (!container || typeof container.getRegistration !== "function") return { status: "unsupported" };
  try {
    const registration = currentRegistration || await container.getRegistration(scope);
    if (!registration || typeof registration.update !== "function") return { status: "unregistered" };
    if (registration.waiting) return { status: "update-found", registration };

    let updateFound = false;
    const alreadyControlled = Boolean(container.controller);
    let installingWorker = null;
    let stateListener = null;
    let updateFoundListener = null;
    let resolveWorker;
    const workerResult = new Promise((resolve) => { resolveWorker = resolve; });
    const watchWorker = (worker) => {
      if (!worker || worker === installingWorker) return;
      if (installingWorker && stateListener) installingWorker.removeEventListener?.("statechange", stateListener);
      installingWorker = worker;
      stateListener = () => {
        if (registration.waiting || (installingWorker.state === "installed" && alreadyControlled)) resolveWorker(true);
        else if (installingWorker.state === "installed" && !alreadyControlled) resolveWorker(false);
        else if (installingWorker.state === "redundant") resolveWorker(false);
      };
      installingWorker.addEventListener?.("statechange", stateListener);
      stateListener();
    };
    updateFoundListener = () => {
      updateFound = true;
      watchWorker(registration.installing);
    };
    registration.addEventListener?.("updatefound", updateFoundListener, { once: true });
    try {
      await registration.update();
    } catch (error) {
      if (!updateFound && !registration.installing) throw error;
    }
    if (registration.waiting) return { status: "update-found", registration };
    if (registration.installing) watchWorker(registration.installing);
    if (updateFound || registration.installing) {
      let timeoutId;
      const installed = await Promise.race([
        workerResult,
        new Promise((resolve) => { timeoutId = setTimeout(() => resolve(false), Math.max(0, settleMs)); })
      ]);
      if (timeoutId) clearTimeout(timeoutId);
      if (installed || registration.waiting) return { status: "update-found", registration };
      if (!alreadyControlled && installingWorker?.state === "installed") return { status: "up-to-date", registration };
      return { status: "unavailable", reason: "install-timeout", registration };
    }
    return { status: "up-to-date", registration };
  } catch (error) {
    return { status: "unavailable", reason: "check-failed", error };
  }
}

/** Activation is deliberately explicit: call only from the user's update action. */
export function activatePwaUpdate(registration) {
  const waiting = registration?.waiting;
  if (!waiting || typeof waiting.postMessage !== "function") return false;
  waiting.postMessage({ type: "REPSACHESS_ACTIVATE_UPDATE" });
  return true;
}

const RELEASES_API = "https://api.github.com/repos/repsaaa/repsachess-tal-style/releases?per_page=100";
const ANDROID_APK_ASSET = "repsachess-android.apk";
const ANDROID_APK_PREFIX = "https://github.com/repsaaa/repsachess-tal-style/releases/download/";

export function androidVersionFromUserAgent(userAgent) {
  const match = String(userAgent || "").match(/(?:^|\s)repsachess\/(\d+\.\d+\.\d+)(?=\s|$)/i);
  return match?.[1] || null;
}

function parseVersion(value) {
  const match = String(value || "").match(/^v?(\d+)\.(\d+)\.(\d+)$/);
  return match ? match.slice(1).map(Number) : null;
}

function compareVersions(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] > right[index] ? 1 : -1;
  }
  return 0;
}

function releaseApk(release) {
  const version = parseVersion(release?.tag_name);
  if (!version || release?.draft || release?.prerelease || !Array.isArray(release?.assets)) return null;
  const asset = release.assets.find((item) => item?.name === ANDROID_APK_ASSET && item?.state === "uploaded");
  if (!asset) return null;
  const expectedUrl = ANDROID_APK_PREFIX + release.tag_name + "/" + ANDROID_APK_ASSET;
  let actual;
  try { actual = new URL(String(asset.browser_download_url || "")); } catch { return null; }
  if (actual.href !== expectedUrl || actual.protocol !== "https:" || actual.hostname !== "github.com") return null;
  return { version, tag: release.tag_name, url: expectedUrl, publishedAt: Date.parse(release.published_at || "") || 0 };
}

/** Find the newest stable project release that actually contains a valid APK asset. */
export async function inspectAndroidApkUpdate(currentVersion, fetchImpl = globalThis.fetch, timeoutMs = 8000) {
  const current = parseVersion(currentVersion);
  if (!current || typeof fetchImpl !== "function") return { status: "unavailable", reason: "invalid-version" };
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await fetchImpl(RELEASES_API, {
      method: "GET",
      headers: { Accept: "application/vnd.github+json" },
      cache: "no-store",
      ...(controller ? { signal: controller.signal } : {})
    });
    if (!response?.ok) return { status: "unavailable", reason: response?.status === 429 ? "rate-limited" : "http-error" };
    const releases = await response.json();
    if (!Array.isArray(releases)) return { status: "unavailable", reason: "invalid-response" };
    const candidates = releases.map(releaseApk).filter(Boolean).sort((a, b) =>
      compareVersions(b.version, a.version) || b.publishedAt - a.publishedAt);
    const latest = candidates[0];
    if (!latest) return { status: "unavailable", reason: "no-apk-release" };
    if (compareVersions(latest.version, current) <= 0) return { status: "up-to-date", version: latest.tag };
    return { status: "update-found", version: latest.tag, downloadUrl: latest.url };
  } catch (error) {
    return { status: "unavailable", reason: controller?.signal.aborted ? "timeout" : "network-error" };
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}
