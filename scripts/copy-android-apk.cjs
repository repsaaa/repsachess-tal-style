const fs = require("node:fs");
const path = require("node:path");

const source = path.join(__dirname, "..", "android", "app", "build", "outputs", "apk", "debug", "app-debug.apk");
const destinationDirectory = path.join(__dirname, "..", "dist");
const version = require(path.join(__dirname, "..", "package.json")).version;
const destination = path.join(destinationDirectory, "repsachess-android-v" + version + ".apk");

if (!fs.existsSync(source)) throw new Error("Android APK was not produced at " + source);
fs.mkdirSync(destinationDirectory, { recursive: true });
fs.copyFileSync(source, destination);
console.log("Created " + destination);
