import { defineConfig } from "vite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import packageJson from "./package.json" with { type: "json" };

function injectPrecacheAssets() {
  return {
    name: "repsachess-precache-assets",
    closeBundle() {
      const output = resolve(process.cwd(), "dist", "app");
      const assetsDir = resolve(output, "assets");
      const assets = readdirSync(assetsDir)
        .filter((name) => /\.(?:js|css)$/.test(name))
        .map((name) => "assets/" + name);
      const cacheVersion = createHash("sha256").update(assets.slice().sort().join("\n")).digest("hex").slice(0, 12);
      const serviceWorkerPath = resolve(output, "sw.js");
      const serviceWorker = readFileSync(serviceWorkerPath, "utf8")
        .replace("const BUILD_ASSETS = []", "const BUILD_ASSETS = " + JSON.stringify(assets))
        .replace(/const CACHE_NAME = "repsachess-shell-[^"]+";/,
          'const CACHE_NAME = "repsachess-shell-' + cacheVersion + '";');
      writeFileSync(serviceWorkerPath, serviceWorker);
    }
  };
}

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(packageJson.version) },
  plugins: [injectPrecacheAssets()],
  base: process.env.REPSACHESS_BASE_PATH || "/",
  build: {
    outDir: "dist/app",
    emptyOutDir: true,
    sourcemap: true
  },
  server: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp"
    }
  }
});
