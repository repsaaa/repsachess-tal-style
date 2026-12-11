const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const appVersion = require(path.join(root, "package.json")).version;
const gradleConfig = fs.readFileSync(path.join(root, "android", "app", "build.gradle"), "utf8");
const versionCode = Number(gradleConfig.match(/versionCode\s+(\d+)/)?.[1]);
if (!/^\d+\.\d+\.\d+$/.test(appVersion) || !Number.isInteger(versionCode)) {
  throw new Error("Could not read the app version and Android versionCode.");
}
const expectedSigner = "9540763b8a169b37e803f6808c04a9cfc3016bf96bbb2579c661f21dec1d0316";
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
if (certificate !== expectedSigner) {
  throw new Error("Release signer differs from the verified existing repsachess release key.");
}

const badging = run(path.join(buildTools, aaptName), ["dump", "badging", source]);
const versionPattern = appVersion.replaceAll(".", "\\.");
if (!new RegExp("^package: name='com\\.repsachess\\.app' versionCode='" + versionCode + "' versionName='" + versionPattern + "'", "m").test(badging)) {
  throw new Error("APK package identity or version does not match package.json/build.gradle.");
}
if (!/^application: label='repsachess' icon='res\//m.test(badging)) {
  throw new Error("APK does not contain the repsachess launcher icon.");
}
if (!/targetSdkVersion:'36'/i.test(badging)) throw new Error("APK does not target Android API 36.");
if (/application-debuggable/i.test(badging)) throw new Error("Refusing to distribute a debuggable APK.");
const manifest = run(path.join(buildTools, aaptName), ["dump", "xmltree", source, "AndroidManifest.xml"]);
if (/android:debuggable\(0x[0-9a-f]+\)=true/i.test(manifest)) throw new Error("APK manifest sets android:debuggable=true.");
const permissions = run(path.join(buildTools, aaptName), ["dump", "permissions", source]);
const requestedPermissions = [...permissions.matchAll(/uses-permission(?:-sdk-\d+)?\s*:\s*name='([^']+)'/gi)].map((match) => match[1]);
if (requestedPermissions.some((permission) => permission !== "android.permission.INTERNET") ||
    requestedPermissions.filter((permission) => permission === "android.permission.INTERNET").length !== 1) {
  throw new Error("APK must request only INTERNET, exactly once, for the GitHub Releases update check.");
}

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
  path.join(dist, "repsachess-android-v" + appVersion + ".apk")
];
for (const destination of outputs) fs.copyFileSync(source, destination);
console.log("Verified signed, non-debuggable Android release:");
console.log("  package: com.repsachess.app v" + appVersion + " (versionCode " + versionCode + ")");
console.log("  signer SHA-256: " + certificate);
for (const destination of outputs) console.log("  " + destination);
