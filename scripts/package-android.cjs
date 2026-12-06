const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const sdkRoot = path.join(root, "tools", "android-sdk");
const jdkRoot = path.join(root, "tools", "jdk17");
const signingConfigPath = path.join(root, "tools", "signing", "release-signing.local.json");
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
let buildVariant = "debug";
if (fs.existsSync(signingConfigPath)) {
  const signing = JSON.parse(fs.readFileSync(signingConfigPath, "utf8"));
  const required = ["storeFile", "storePassword", "keyAlias", "keyPassword"];
  const missing = required.filter((key) => !signing[key]);
  if (missing.length) {
    throw new Error("Local Android release signing config is incomplete: " + missing.join(", "));
  }
  environment.REPSACHESS_KEYSTORE_FILE = path.resolve(root, signing.storeFile);
  environment.REPSACHESS_KEYSTORE_PASSWORD = signing.storePassword;
  environment.REPSACHESS_KEY_ALIAS = signing.keyAlias;
  environment.REPSACHESS_KEY_PASSWORD = signing.keyPassword;
  buildVariant = "release";
}
const gradleWrapperJar = path.join(root, "android", "gradle", "wrapper", "gradle-wrapper.jar");

if (!fs.existsSync(gradleWrapperJar)) {
  throw new Error("Android Gradle wrapper JAR is missing. Run the documented wrapper setup first.");
}

const javaExecutable = jdkFolder ? path.join(jdkFolder, "bin", "java.exe") : "java";
const build = spawnSync(javaExecutable, [
  "-Xmx64m",
  "-Xms64m",
  "-classpath",
  gradleWrapperJar,
  "org.gradle.wrapper.GradleWrapperMain",
  "--no-daemon",
  "assemble" + buildVariant[0].toUpperCase() + buildVariant.slice(1)
], {
  cwd: path.join(root, "android"),
  env: environment,
  stdio: "inherit"
});

if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status || 1);

const copy = spawnSync(process.execPath, [path.join(__dirname, "copy-android-apk.cjs"), buildVariant], {
  cwd: root,
  stdio: "inherit"
});

if (copy.error) throw copy.error;
if (copy.status !== 0) process.exit(copy.status || 1);
