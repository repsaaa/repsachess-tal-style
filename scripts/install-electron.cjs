const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const electronPackage = path.join(__dirname, "..", "node_modules", "electron");
const binary = path.join(electronPackage, "dist", "electron.exe");
if (fs.existsSync(binary)) process.exit(0);

const installScript = path.join(electronPackage, "install.js");
const result = spawnSync(process.execPath, [installScript], {
  cwd: path.join(__dirname, ".."),
  stdio: "ignore"
});

if (result.error || result.status !== 0) {
  console.warn("Electron desktop runtime download was skipped. Windows packaging can still fetch it through electron-builder.");
}
