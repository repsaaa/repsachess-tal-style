/** Trigger a browser-managed service worker update without reloading early. */
export async function inspectPwaUpdate(container, scope, currentRegistration = null, settleMs = 300) {
  if (!container || typeof container.getRegistration !== "function") return { status: "unsupported" };
  try {
    const registration = currentRegistration || await container.getRegistration(scope);
    if (!registration || typeof registration.update !== "function") return { status: "unregistered" };
    let updateFound = Boolean(registration.installing || registration.waiting);
    const onUpdateFound = () => { updateFound = true; };
    registration.addEventListener?.("updatefound", onUpdateFound, { once: true });
    try {
      await registration.update();
      await new Promise((resolve) => setTimeout(resolve, settleMs));
    } finally {
      registration.removeEventListener?.("updatefound", onUpdateFound);
    }
    return { status: updateFound || registration.installing || registration.waiting ? "update-found" : "up-to-date", registration };
  } catch (error) {
    return { status: "unavailable", error };
  }
}

const LATEST_RELEASE_API = "https://api.github.com/repos/repsaaa/repsachess-tal-style/releases/latest";
const ANDROID_APK_ASSET = "repsachess-android.apk";
const ANDROID_APK_PREFIX = "https://github.com/repsaaa/repsachess-tal-style/releases/download/";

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

/** Resolve a signed Android APK from the project's latest public release. */
export async function inspectAndroidApkUpdate(currentVersion, fetchImpl = globalThis.fetch, timeoutMs = 8000) {
  const current = parseVersion(currentVersion);
  if (!current || typeof fetchImpl !== "function") return { status: "unavailable" };
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await fetchImpl(LATEST_RELEASE_API, {
      method: "GET",
      headers: { Accept: "application/vnd.github+json" },
      cache: "no-store",
      ...(controller ? { signal: controller.signal } : {})
    });
    if (!response?.ok) return { status: "unavailable" };
    const release = await response.json();
    const latest = parseVersion(release?.tag_name);
    if (!latest || release?.draft || release?.prerelease) return { status: "unavailable" };
    if (compareVersions(latest, current) <= 0) return { status: "up-to-date", version: release.tag_name };
    const asset = release.assets?.find((item) => item?.name === ANDROID_APK_ASSET);
    const url = String(asset?.browser_download_url || "");
    const expectedUrl = ANDROID_APK_PREFIX + release.tag_name + "/" + ANDROID_APK_ASSET;
    if (url !== expectedUrl) {
      return { status: "unavailable" };
    }
    return { status: "update-found", version: release.tag_name, downloadUrl: url };
  } catch {
    return { status: "unavailable" };
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}
