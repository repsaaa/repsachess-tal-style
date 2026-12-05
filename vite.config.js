import { defineConfig } from "vite";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

function injectPrecacheAssets() {
  return {
    name: "repsachess-precache-assets",
    closeBundle() {
      const output = resolve(process.cwd(), "dist", "app");
      const index = readFileSync(resolve(output, "index.html"), "utf8");
      const assetsDir = resolve(output, "assets");
      const assets = readdirSync(assetsDir)
        .filter((name) => /\.(?:js|css)$/.test(name))
        .map((name) => "assets/" + name);
      const serviceWorkerPath = resolve(output, "sw.js");
      const serviceWorker = readFileSync(serviceWorkerPath, "utf8")
        .replace("const BUILD_ASSETS = [];", "const BUILD_ASSETS = " + JSON.stringify(assets) + ";");
      writeFileSync(serviceWorkerPath, serviceWorker);
    }
  };
}

export default defineConfig({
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
