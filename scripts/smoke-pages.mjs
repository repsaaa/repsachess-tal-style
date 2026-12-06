import assert from "node:assert/strict";
import { preview } from "vite";

const basePath = "/repsachess-tal-style/";
const server = await preview({
  configFile: "vite.config.js",
  base: basePath,
  preview: {
    host: "127.0.0.1",
    port: 4180,
    strictPort: true
  }
});

const address = server.httpServer.address();
const baseUrl = "http://127.0.0.1:" + address.port + basePath;
const get = (path, init) => fetch(baseUrl + path, init);

try {
  const indexResponse = await get("");
  assert.equal(indexResponse.status, 200);
  const index = await indexResponse.text();
  const scriptPath = index.match(/src="([^"]+\.js)"/)?.[1];
  const stylesheetPath = index.match(/href="([^"]+\.css)"/)?.[1];
  assert.ok(scriptPath?.startsWith(basePath), "JavaScript URL carries the repository base path");
  assert.ok(stylesheetPath?.startsWith(basePath), "CSS URL carries the repository base path");

  const [script, stylesheet, manifest, serviceWorker, wasm, fullEngine, icon] = await Promise.all([
    fetch("http://127.0.0.1:" + address.port + scriptPath),
    fetch("http://127.0.0.1:" + address.port + stylesheetPath),
    get("manifest.webmanifest"),
    get("sw.js"),
    get("engine/stockfish-19-lite-single.wasm"),
    get("engine/full/stockfish-19-single.wasm", { method: "HEAD" }),
    get("icons/repsachess.png")
  ]);
  for (const response of [script, stylesheet, manifest, serviceWorker, wasm, fullEngine, icon]) {
    assert.equal(response.status, 200, "Pages asset is served: " + response.url);
  }

  const manifestData = await manifest.json();
  assert.equal(manifestData.start_url, "./");
  assert.equal(manifestData.scope, "./");
  const scriptSource = await script.text();
  assert.ok(scriptSource.includes("repsachess-tal-style/"), "Stockfish worker uses the project base path");
  assert.ok(scriptSource.includes("engine/stockfish-19-lite-single.js"), "Stockfish worker script is referenced");
  const workerSource = await serviceWorker.text();
  assert.match(workerSource, /new URL\(path, self\.registration\.scope\)/);
  assert.match(workerSource, /assets\/index-[^"]+\.js/);
  assert.match(wasm.headers.get("content-type") || "", /application\/wasm/i);
  console.log("GitHub Pages path smoke passed (PWA, assets, worker, Stockfish WASM).");
} finally {
  await server.close();
}
