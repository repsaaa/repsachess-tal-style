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

  const [script, stylesheet, manifest, serviceWorker, wasm, fullWorker, icon, svgIcon, ...pieces] = await Promise.all([
    fetch(baseUrl + scriptPath),
    fetch(baseUrl + stylesheetPath),
    fetch(baseUrl + "/manifest.webmanifest"),
    fetch(baseUrl + "/sw.js"),
    fetch(baseUrl + "/engine/full/stockfish-19-single.wasm"),
    fetch(baseUrl + "/engine/full/stockfish-19-single.js"),
    fetch(baseUrl + "/icons/repsachess.png"),
    fetch(baseUrl + "/icons/repsachess.svg"),
    ...["wP", "wN", "wB", "wR", "wQ", "wK", "bP", "bN", "bB", "bR", "bQ", "bK"]
      .map((piece) => fetch(baseUrl + "/pieces/cburnett/" + piece + ".svg"))
  ]);
  for (const response of [script, stylesheet, manifest, serviceWorker, wasm, fullWorker, icon, svgIcon, ...pieces]) {
    assert.equal(response.status, 200, "production asset is served: " + response.url);
  }

  assert.match(wasm.headers.get("content-type") || "", /application\/wasm/i);
  assert.match(script.headers.get("content-type") || "", /javascript/i);
  assert.match(stylesheet.headers.get("content-type") || "", /text\/css/i);
  assert.match(manifest.headers.get("content-type") || "", /json/i);
  assert.match(serviceWorker.headers.get("content-type") || "", /javascript/i);
  assert.match(fullWorker.headers.get("content-type") || "", /javascript/i);
  const wasmBytes = new Uint8Array(await wasm.arrayBuffer());
  assert.equal(wasmBytes.length, 99169054, "production Full WASM body is not an HTML fallback");
  assert.deepEqual(Array.from(wasmBytes.slice(0, 4)), [0, 97, 115, 109], "production Full WASM has valid magic bytes");
  assert.match(icon.headers.get("content-type") || "", /image\/png/i);
  const pngBytes = new Uint8Array(await icon.arrayBuffer());
  assert.deepEqual(Array.from(pngBytes.slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10], "Apple touch icon has PNG signature");
  const pngView = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  assert.equal(pngView.getUint32(16), 180);
  assert.equal(pngView.getUint32(20), 180);
  assert.match(svgIcon.headers.get("content-type") || "", /image\/svg\+xml/i);
  assert.match(await svgIcon.text(), /<svg[\s>]/i);
  assert.ok(pieces.every((response) => /image\/svg\+xml/i.test(response.headers.get("content-type") || "")), "all twelve chess figures are served as SVGs");
  const workerSource = await serviceWorker.text();
  assert.match(workerSource, /assets\/index-[^"]+\.js/);
  assert.doesNotMatch(workerSource, /"engine\/full\/stockfish-19-single\.wasm"/);
  assert.match(workerSource, /engine\/full\/stockfish-19-single\.js/);
  assert.match(workerSource, /waitUntil\(responsePromise/);
  assert.match(workerSource, /cache\.put\(request, clone\)/);
  const precachedBuildAssets = workerSource.match(/const BUILD_ASSETS = (\[[^;]+\]);/)?.[1];
  assert.ok(precachedBuildAssets, "hashed production bundles are precached");
  assert.match(precachedBuildAssets, /index-[^" ]+\.js/);
  assert.match(precachedBuildAssets, /index-[^" ]+\.css/);
  assert.match(workerSource, /new URL\(path, self\.registration\.scope\)/);
  assert.match(index, /apple-touch-icon/);
  assert.match(index, /frame-src 'none'/);
  assert.doesNotMatch(index, /frame-ancestors/);
  assert.match(await script.text(), /window\.top!==window\.self/);
  assert.ok((await fullWorker.text()).includes("location.pathname.replace"), "Full worker resolves its neighboring WASM");
  assert.doesNotMatch(await stylesheet.text(), /fonts\.googleapis\.com/);
  console.log("Web smoke test passed (PWA shell, hashed assets, valid Stockfish WASM, runtime caching).");
} finally {
  await server.close();
}
