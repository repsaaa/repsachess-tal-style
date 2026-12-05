import { defineConfig } from "vite";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

function injectPrecacheAssets() {
  return {
    name: "repsachess-precache-assets",
    closeBundle() {
      const output = resolve(process.cwd(), "dist", "app");
      const index = readFileSync(resolve(output, "index.html"), "utf8");
      const assets = [...index.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]);
      const serviceWorkerPath = resolve(output, "sw.js");
      const serviceWorker = readFileSync(serviceWorkerPath, "utf8")
        .replace("const BUILD_ASSETS = [];", "const BUILD_ASSETS = " + JSON.stringify(assets) + ";");
      writeFileSync(serviceWorkerPath, serviceWorker);
    }
  };
}

export default defineConfig({
  plugins: [injectPrecacheAssets()],
  base: "/",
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
