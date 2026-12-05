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
