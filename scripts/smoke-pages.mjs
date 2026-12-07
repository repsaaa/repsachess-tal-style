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

  const [script, stylesheet, manifest, serviceWorker, fullWorker, wasm, icon, svgIcon, ...pieces] = await Promise.all([
    fetch("http://127.0.0.1:" + address.port + scriptPath),
    fetch("http://127.0.0.1:" + address.port + stylesheetPath),
    get("manifest.webmanifest"),
    get("sw.js"),
    get("engine/full/stockfish-19-single.js"),
    get("engine/full/stockfish-19-single.wasm"),
    get("icons/repsachess.png"),
    get("icons/repsachess.svg"),
    ...["wP", "wN", "wB", "wR", "wQ", "wK", "bP", "bN", "bB", "bR", "bQ", "bK"]
      .map((piece) => get("pieces/cburnett/" + piece + ".svg"))
  ]);
  for (const response of [script, stylesheet, manifest, serviceWorker, fullWorker, wasm, icon, svgIcon, ...pieces]) {
    assert.equal(response.status, 200, "Pages asset is served: " + response.url);
  }

  const manifestData = await manifest.json();
  assert.equal(manifestData.start_url, "./");
  assert.equal(manifestData.scope, "./");
  assert.match(script.headers.get("content-type") || "", /javascript/i);
  assert.match(stylesheet.headers.get("content-type") || "", /text\/css/i);
  assert.match(manifest.headers.get("content-type") || "", /json/i);
  assert.match(serviceWorker.headers.get("content-type") || "", /javascript/i);
  assert.match(fullWorker.headers.get("content-type") || "", /javascript/i);
  assert.match(icon.headers.get("content-type") || "", /image\/png/i);
  const pngBytes = new Uint8Array(await icon.arrayBuffer());
  assert.deepEqual(Array.from(pngBytes.slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10], "iPhone icon has PNG signature");
  const pngView = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  assert.equal(pngView.getUint32(16), 180, "Apple touch icon is 180 px wide");
  assert.equal(pngView.getUint32(20), 180, "Apple touch icon is 180 px high");
  assert.match(svgIcon.headers.get("content-type") || "", /image\/svg\+xml/i);
  assert.match(await svgIcon.text(), /<svg[\s>]/i, "SVG icon is XML, not SPA HTML fallback");
  assert.ok(pieces.every((response) => /image\/svg\+xml/i.test(response.headers.get("content-type") || "")), "all twelve pieces are served as SVGs under the Pages base path");
  const scriptSource = await script.text();
  assert.ok(scriptSource.includes("repsachess-tal-style/"), "Stockfish worker uses the project base path");
  assert.ok(scriptSource.includes("engine/full/stockfish-19-single.js"), "Full Stockfish worker script is referenced");
  const workerSource = await serviceWorker.text();
  assert.match(workerSource, /pieces\/cburnett\/wN\.svg/);
  assert.match(workerSource, /new URL\(path, self\.registration\.scope\)/);
  assert.match(workerSource, /assets\/index-[^"]+\.js/);
  assert.doesNotMatch(workerSource, /"engine\/full\/stockfish-19-single\.wasm"/, "large Full WASM is not part of install precache");
  assert.match(workerSource, /cache\.put\(request, clone\)/, "Full WASM can be cached on first successful runtime fetch");
  assert.match(wasm.headers.get("content-type") || "", /application\/wasm/i);
  const wasmBytes = new Uint8Array(await wasm.arrayBuffer());
  assert.equal(wasmBytes.length, 99169054, "Full WASM body is not an HTML fallback");
  assert.deepEqual(Array.from(wasmBytes.slice(0, 4)), [0, 97, 115, 109], "Full resource has WebAssembly magic bytes");
  assert.ok((await fullWorker.text()).includes("location.pathname.replace"), "Full worker resolves WASM beside its script");
  console.log("GitHub Pages path smoke passed (PWA, typed icons/assets, valid runtime-cached Stockfish WASM).");
} finally {
  await server.close();
}
