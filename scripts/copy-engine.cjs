const fs = require("node:fs");
const path = require("node:path");

const source = path.join(__dirname, "..", "node_modules", "stockfish", "bin");
const destination = path.join(__dirname, "..", "public", "engine");
const files = [
  "stockfish-19-lite-single.js",
  "stockfish-19-lite-single.wasm"
];
const fullDestination = path.join(destination, "full");
const fullFiles = ["stockfish-19-single.js", "stockfish-19-single.wasm"];

fs.mkdirSync(destination, { recursive: true });
fs.mkdirSync(fullDestination, { recursive: true });

for (const filename of files) {
  const from = path.join(source, filename);
  const to = path.join(destination, filename);
  if (!fs.existsSync(from)) throw new Error("Missing Stockfish engine asset: " + from);
  fs.copyFileSync(from, to);
}

for (const filename of fullFiles) {
  const from = path.join(source, filename);
  const to = path.join(fullDestination, filename);
  if (!fs.existsSync(from)) throw new Error("Missing full Stockfish engine asset: " + from);
  fs.copyFileSync(from, to);
}

const license = path.join(__dirname, "..", "node_modules", "stockfish", "Copying.txt");
if (fs.existsSync(license)) fs.copyFileSync(license, path.join(destination, "Copying.txt"));

fs.writeFileSync(
  path.join(destination, "NOTICE.txt"),
  "Stockfish.js 19 full single-threaded and Lite single-threaded WebAssembly engines. GPL-3.0. " +
    "Source: https://github.com/nmrugg/stockfish.js\n"
);
