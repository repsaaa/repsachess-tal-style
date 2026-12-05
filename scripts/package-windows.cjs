const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const appDirectory = path.join(root, "dist", "app");
const stage = path.join(root, "release", "windows-browser");
const launcher = path.join(stage, "repsachess-windows.exe");
const destination = path.join(root, "dist", "repsachess-windows.exe");
const version = require(path.join(root, "package.json")).version;
const windowsRoot = process.env.WINDIR || "C:\\Windows";
const compilerCandidates = [
  path.join(windowsRoot, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe"),
  path.join(windowsRoot, "Microsoft.NET", "Framework", "v4.0.30319", "csc.exe")
];
const compiler = compilerCandidates.find((candidate) => fs.existsSync(candidate));

if (!compiler) throw new Error("The .NET Framework C# compiler was not found.");
if (!fs.existsSync(path.join(appDirectory, "index.html"))) {
  throw new Error("Run the web build before packaging Windows.");
}
fs.mkdirSync(stage, { recursive: true });
const assemblyInfo = path.join(stage, "AssemblyInfo.cs");
fs.writeFileSync(assemblyInfo, [
  "using System.Reflection;",
  '[assembly: AssemblyTitle("repsachess")]',
  '[assembly: AssemblyProduct("repsachess")]',
  '[assembly: AssemblyDescription("Local chess analysis assistant")]',
  '[assembly: AssemblyCompany("repsachess")]',
  '[assembly: AssemblyVersion("' + version + '.0")]',
  '[assembly: AssemblyFileVersion("' + version + '.0")]',
  '[assembly: AssemblyInformationalVersion("' + version + '")]'
].join("\n"), "utf8");

function collectFiles(directory, prefix = "") {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix ? prefix + "/" + entry.name : entry.name;
    const fullPath = path.join(directory, entry.name);
    return entry.isDirectory()
      ? collectFiles(fullPath, relative)
      : [{ fullPath, relative }];
  });
}

const framework = path.dirname(compiler);
const source = path.join(__dirname, "windows-launcher.cs");
const args = [
  "/nologo",
  "/target:winexe",
  "/optimize+",
  "/out:" + launcher,
  "/reference:" + path.join(framework, "System.Windows.Forms.dll"),
  source,
  assemblyInfo
];
for (const file of collectFiles(appDirectory)) {
  const token = Buffer.from(file.relative, "utf8").toString("base64url");
  args.splice(args.length - 2, 0, "/resource:" + file.fullPath + ",repsachess.asset." + token);
}
const compile = spawnSync(compiler, args, { cwd: root, stdio: "inherit" });
if (compile.error) throw compile.error;
if (compile.status !== 0) process.exit(compile.status || 1);

fs.copyFileSync(launcher, destination);
console.log("Created " + destination);
