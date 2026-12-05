const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const source = path.join(root, "release", "repsachess-linux.AppImage");
const destination = path.join(root, "dist", "repsachess-linux.AppImage");

if (!fs.existsSync(source)) throw new Error("Linux AppImage was not produced at " + source);
fs.mkdirSync(path.dirname(destination), { recursive: true });
fs.copyFileSync(source, destination);
console.log("Created " + destination);
