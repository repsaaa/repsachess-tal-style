const { execFileSync } = require("node:child_process");
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "review", "repsachess-code-review.md");
const includedExtensions = new Set([
  ".js", ".cjs", ".mjs", ".css", ".html", ".json", ".webmanifest",
  ".yml", ".yaml", ".gradle", ".java", ".xml", ".properties",
  ".ps1", ".bat", ".sh", ".cmd", ".md", ".txt", ".svg", ".config"
]);
const excludedFiles = new Set(["package-lock.json"]);

const paths = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], {
  cwd: root,
  encoding: "utf8"
}).split(/\r?\n/).filter(Boolean).map((file) => file.replace(/\\/g, "/"));

const files = paths.filter((file) => {
  if (file.startsWith("node_modules/") || file.startsWith("dist/") ||
      file.startsWith("release/") || file.startsWith("review/") ||
      file.startsWith(".git/")) return false;
  if (excludedFiles.has(path.posix.basename(file))) return false;
  return includedExtensions.has(path.posix.extname(file).toLowerCase()) ||
    ["LICENSE", ".gitignore", ".gitattributes", "gradlew"].includes(path.posix.basename(file));
}).sort((a, b) => a.localeCompare(b));

const sections = [
  "# repsachess — исходники для проверки",
  "",
  "Файлов: " + files.length + ". Снимок создан из текущего Git checkout.",
  "Бинарные файлы и node_modules исключены; JavaScript Stockfish включён.",
  ""
];

for (const file of files) {
  const content = readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
  sections.push("## " + file, "", "~~~~~text", content.replace(/\s+$/, ""), "~~~~~", "");
}

mkdirSync(path.dirname(output), { recursive: true });
writeFileSync(output, sections.join("\n"), "utf8");
console.log("Created " + path.relative(root, output) + " (" + files.length + " files).");
