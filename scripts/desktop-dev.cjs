const { spawn } = require("node:child_process");
const path = require("node:path");
let electronPath;
try {
  electronPath = require("electron");
} catch {
  console.error("Electron runtime is missing. Run npm install with network access before desktop:dev.");
  process.exit(1);
}

const root = path.join(__dirname, "..");
const vite = spawn(process.execPath, [path.join(root, "node_modules", "vite", "bin", "vite.js"), "--host", "127.0.0.1"], {
  cwd: root,
  stdio: "inherit"
});

const electron = spawn(electronPath, [path.join(root, "electron", "main.cjs")], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, VITE_DEV_SERVER_URL: "http://127.0.0.1:5173" }
});

function stop() {
  if (!vite.killed) vite.kill();
  if (!electron.killed) electron.kill();
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
electron.on("exit", (code) => {
  if (!vite.killed) vite.kill();
  process.exit(code || 0);
});
