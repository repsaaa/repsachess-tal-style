import assert from "node:assert/strict";
import { preview } from "vite";

const server = await preview({
  configFile: "vite.config.js",
  preview: {
    host: "127.0.0.1",
    port: 4179,
    strictPort: true
  }
});

const address = server.httpServer.address();
const baseUrl = "http://127.0.0.1:" + address.port;

try {
  const indexResponse = await fetch(baseUrl + "/");
  assert.equal(indexResponse.status, 200);
  const index = await indexResponse.text();
  const scriptPath = index.match(/src="([^"]+\.js)"/)?.[1];
  const stylesheetPath = index.match(/href="([^"]+\.css)"/)?.[1];
  assert.ok(scriptPath, "built JavaScript entry is linked");
  assert.ok(stylesheetPath, "built stylesheet is linked");

  const [script, stylesheet, manifest, serviceWorker, wasm, fullEngine] = await Promise.all([
    fetch(baseUrl + scriptPath),
    fetch(baseUrl + stylesheetPath),
    fetch(baseUrl + "/manifest.webmanifest"),
    fetch(baseUrl + "/sw.js"),
    fetch(baseUrl + "/engine/stockfish-19-lite-single.wasm"),
    fetch(baseUrl + "/engine/full/stockfish-19-single.wasm", { method: "HEAD" })
  ]);
  for (const response of [script, stylesheet, manifest, serviceWorker, wasm, fullEngine]) {
    assert.equal(response.status, 200, "production asset is served: " + response.url);
  }

  assert.match(wasm.headers.get("content-type") || "", /application\/wasm/i);
  const workerSource = await serviceWorker.text();
  assert.match(workerSource, /assets\/index-[^"]+\.js/);
  assert.match(workerSource, /stockfish-19-lite-single\.wasm/);
  assert.match(workerSource, /new URL\(path, self\.registration\.scope\)/);
  assert.match(index, /apple-touch-icon/);
  assert.doesNotMatch(await stylesheet.text(), /fonts\.googleapis\.com/);
  console.log("Web smoke test passed (PWA shell, hashed assets, Stockfish WASM, offline precache).");
} finally {
  await server.close();
}
