const fs = require("node:fs");
const path = require("node:path");

const variant = process.argv[2] || "debug";
if (variant !== "debug" && variant !== "release") {
  throw new Error("Expected Android build variant 'debug' or 'release'.");
}
const source = path.join(__dirname, "..", "android", "app", "build", "outputs", "apk", variant, "app-" + variant + ".apk");
const destinationDirectory = path.join(__dirname, "..", "dist");
const version = require(path.join(__dirname, "..", "package.json")).version;
const destination = path.join(destinationDirectory, "repsachess-android-v" + version + ".apk");

if (!fs.existsSync(source)) throw new Error("Android APK was not produced at " + source);
fs.mkdirSync(destinationDirectory, { recursive: true });
fs.copyFileSync(source, destination);
console.log("Created " + destination + " (" + variant + ")");
