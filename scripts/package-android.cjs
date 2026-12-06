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
