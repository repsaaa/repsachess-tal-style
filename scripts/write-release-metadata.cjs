const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const root = path.join(__dirname, "..");
const dist = path.join(root, "dist");
const version = require(path.join(root, "package.json")).version;
const lockBytes = fs.readFileSync(path.join(root, "package-lock.json"));
const lock = JSON.parse(lockBytes.toString("utf8"));
if (lock.version !== version) throw new Error("package.json and package-lock.json versions do not match.");
const created = new Date().toISOString();
const escapedVersion = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const lockPackages = lock.packages || {};
const packageId = (name, versionValue, location) => "SPDXRef-" + crypto
  .createHash("sha256").update(name + "\0" + versionValue + "\0" + location).digest("hex").slice(0, 20);
const rootId = packageId("repsachess", version, "workspace-root");
const packages = [];
const packageRefs = [];
const npmPurl = (name, pkgVersion) => "pkg:npm/" + name.split("/")
  .map((part) => encodeURIComponent(part).replace("%40", "@"))
  .join("/") + "@" + encodeURIComponent(pkgVersion);

for (const [location, entry] of Object.entries(lockPackages)) {
  if (!location || !entry.version) continue;
  const name = entry.name || location.split("node_modules/").at(-1);
  if (!name) continue;
  const id = packageId(name, entry.version, location);
  const license = typeof entry.license === "string" ? entry.license :
    entry.license?.type || "NOASSERTION";
  const pkg = {
    name,
    SPDXID: id,
    versionInfo: entry.version,
    downloadLocation: entry.resolved || "NOASSERTION",
    filesAnalyzed: false,
    licenseConcluded: "NOASSERTION",
    licenseDeclared: license,
    copyrightText: "NOASSERTION",
    externalRefs: [{ referenceCategory: "PACKAGE-MANAGER", referenceType: "purl", referenceLocator: npmPurl(name, entry.version) }],
    comment: "npm lockfile entry: " + location + (entry.dev ? " (development dependency)" : "")
  };
  if (entry.integrity) pkg.sourceInfo = "integrity=" + entry.integrity;
  packages.push(pkg);
  packageRefs.push({
    id,
    name,
    version: entry.version,
    location,
    dependencies: {
      ...(entry.dependencies || {}),
      ...(entry.optionalDependencies || {}),
      ...(entry.peerDependencies || {})
    }
  });
}

const relationships = [{ spdxElementId: "SPDXRef-DOCUMENT", relationshipType: "DESCRIBES", relatedSpdxElement: rootId }];
const idByLocation = new Map(packageRefs.map((item) => [item.location, item.id]));
const rootPackage = lockPackages[""] || {};
const rootDependencies = {
  ...(rootPackage.dependencies || {}),
  ...(rootPackage.devDependencies || {}),
  ...(rootPackage.optionalDependencies || {}),
  ...(rootPackage.peerDependencies || {})
};
const resolveDependency = (fromLocation, dependencyName) => {
  let current = fromLocation;
  while (true) {
    const candidate = current ? current + "/node_modules/" + dependencyName : "node_modules/" + dependencyName;
    if (idByLocation.has(candidate)) return candidate;
    const marker = current.lastIndexOf("/node_modules/");
    if (marker >= 0) {
      current = current.slice(0, marker);
    } else if (current.startsWith("node_modules/")) {
      current = "";
    } else {
      return null;
    }
  }
};
for (const dependencyName of Object.keys(rootDependencies)) {
  const location = resolveDependency("", dependencyName);
  if (location) relationships.push({ spdxElementId: rootId, relationshipType: "DEPENDS_ON", relatedSpdxElement: idByLocation.get(location) });
}
for (const item of packageRefs) {
  for (const dependencyName of Object.keys(item.dependencies)) {
    const location = resolveDependency(item.location, dependencyName);
    if (location) relationships.push({ spdxElementId: item.id, relationshipType: "DEPENDS_ON", relatedSpdxElement: idByLocation.get(location) });
  }
}
const bom = {
  spdxVersion: "SPDX-2.3",
  dataLicense: "CC0-1.0",
  SPDXID: "SPDXRef-DOCUMENT",
  name: "repsachess npm dependency lockfile v" + version,
  documentNamespace: "https://repsachess.invalid/spdx/" + crypto.createHash("sha256").update(lockBytes).digest("hex"),
  creationInfo: { created, creators: ["Tool: repsachess-write-release-metadata"] },
  packages: [{ name: "repsachess", SPDXID: rootId, versionInfo: version, downloadLocation: "NOASSERTION", filesAnalyzed: false, licenseConcluded: "NOASSERTION", licenseDeclared: "GPL-3.0-only", copyrightText: "NOASSERTION" }, ...packages],
  relationships,
  annotations: [{ annotationDate: created, annotationType: "OTHER", annotator: "Tool: repsachess-write-release-metadata", comment: "Generated from package-lock.json with direct npm dependency relationships. Android Gradle and operating-system-provided dependencies are not described by this npm-only SBOM." }]
};
fs.mkdirSync(dist, { recursive: true });
fs.writeFileSync(path.join(dist, "repsachess-npm-sbom.spdx.json"), JSON.stringify(bom, null, 2) + "\n");

const requestedFiles = process.argv.slice(2);
const files = requestedFiles.length ? requestedFiles : fs.readdirSync(dist, { withFileTypes: true })
  .filter((entry) => entry.isFile() && (
    new RegExp("^repsachess-(?:android|windows|linux|macos|ios)(?:-v" + escapedVersion + ")?(?:-[a-z0-9-]+)?\\.(?:apk|exe|msix|appimage|dmg|ipa)$", "i").test(entry.name) ||
    entry.name === "repsachess-v" + version + "-all-project-files.md"
  ))
  .map((entry) => path.join("dist", entry.name))
  .sort();
const entries = [];
for (const file of files) {
  const absolute = path.resolve(root, file);
  if (!absolute.startsWith(dist + path.sep) || !fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) {
    throw new Error("Checksum input must be an existing file inside dist: " + file);
  }
  const digest = crypto.createHash("sha256").update(fs.readFileSync(absolute)).digest("hex");
  entries.push(digest + "  " + path.relative(dist, absolute).replaceAll("\\", "/"));
}
if (entries.length) fs.writeFileSync(path.join(dist, "SHA256SUMS.txt"), entries.join("\n") + "\n");
else fs.rmSync(path.join(dist, "SHA256SUMS.txt"), { force: true });
console.log("Created dist/repsachess-npm-sbom.spdx.json" + (entries.length ? " and SHA256SUMS.txt" : "."));
