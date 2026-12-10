import { chromium, _electron } from "playwright";
import { preview } from "vite";

const electronMode = process.argv.includes("--electron");
const pagesMode = process.argv.includes("--pages");
const cloudHitMode = process.argv.includes("--cloud-hit");
const waitMs = Number(process.argv.find((argument) => argument.startsWith("--wait-ms="))?.split("=")[1]) || 60000;
let server;
let browser;
let electronApp;
let page;
let context;
const wasmRequests = [];
const wasmRequestStarts = new WeakMap();
const pageErrors = [];
const failedRequests = [];

const installCloudHitRoute = async (target) => {
  await target.route("https://lichess.org/api/cloud-eval**", async (route) => {
    const url = new URL(route.request().url());
    const moves = ["e2e4 e7e5", "d2d4 d7d5", "g1f3 d7d5", "c2c4 e7e5", "b1c3 d7d5",
      "g2g3 e7e5", "e2e3 d7d5", "d2d3 e7e5", "b2b3 d7d5", "g2g4 d7d5"];
    await route.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" },
      body: JSON.stringify({ fen: url.searchParams.get("fen"), depth: 30, knodes: 10000,
        pvs: moves.map((line, index) => ({ moves: line, cp: 30 - index, wdl: [300, 400, 300] })) }) });
  });
};

const workerProbe = () => {
  const NativeWorker = window.Worker;
  window.__repsachessBench = { options: {}, go: [], workers: 0 };
  window.Worker = new Proxy(NativeWorker, {
    construct(Target, args) {
      const worker = Reflect.construct(Target, args, Target);
      const url = String(args[0] || "");
      if (url.includes("stockfish-19-single")) {
        window.__repsachessBench.workers += 1;
        const post = worker.postMessage.bind(worker);
        worker.postMessage = (message, ...rest) => {
          if (typeof message === "string") {
            const option = message.match(/^setoption name (Threads|Hash|MultiPV) value (.+)$/);
            if (option) window.__repsachessBench.options[option[1]] = option[2];
            if (message.startsWith("go depth ")) window.__repsachessBench.go.push(message);
          }
          return post(message, ...rest);
        };
      }
      return worker;
    }
  });
};

try {
  if (electronMode) {
    electronApp = await _electron.launch({ args: ["."] });
    page = await electronApp.firstWindow();
    await page.addInitScript(workerProbe);
    if (cloudHitMode) await installCloudHitRoute(page);
    else await page.evaluate(() => localStorage.setItem("repsachess.cloudEval.enabled", "false"));
    await page.reload({ waitUntil: "domcontentloaded" });
  } else {
    const basePath = pagesMode ? "/repsachess-tal-style/" : "/";
    server = await preview({
      configFile: "vite.config.js",
      base: basePath,
      // GitHub Pages cannot send these headers; emulate its default non-isolated
      // behavior so the benchmark never implies that Pages enables WASM threads.
      preview: {
        host: "127.0.0.1", port: 4191, strictPort: true,
        headers: pagesMode
          ? { "Cross-Origin-Opener-Policy": "unsafe-none", "Cross-Origin-Embedder-Policy": "unsafe-none" }
          : undefined
      }
    });
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.REPSACHESS_CHROME || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
    });
    context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    if (!cloudHitMode) {
      await context.addInitScript(() => localStorage.setItem("repsachess.cloudEval.enabled", "false"));
    }
    context.on("request", (request) => {
      if (request.url().endsWith("stockfish-19-single.wasm")) {
        const at = Date.now();
        wasmRequestStarts.set(request, at);
        wasmRequests.push({ event: "request", at, url: request.url(), type: request.resourceType() });
      }
    });
    context.on("response", (response) => {
      if (response.url().endsWith("stockfish-19-single.wasm")) {
        wasmRequests.push({ event: "response", at: Date.now(), status: response.status(), contentLength: response.headers()["content-length"] || null });
      }
    });
    context.on("requestfailed", (request) => {
      if (request.url().endsWith("stockfish-19-single.wasm")) {
        wasmRequests.push({ event: "failed", at: Date.now(), error: request.failure()?.errorText || "unknown" });
      }
    });
    context.on("requestfinished", async (request) => {
      if (!request.url().endsWith("stockfish-19-single.wasm")) return;
      try {
        const response = await request.response();
        const finishedAt = Date.now();
        wasmRequests.push({ event: "finished", at: finishedAt, elapsedMs: finishedAt - (wasmRequestStarts.get(request) || finishedAt), status: response.status() });
        console.log("WASM response: " + response.status() + ", content-length=" + (response.headers()["content-length"] || "unknown"));
      } catch { /* timing result below is still useful if response metadata is unavailable */ }
    });
    page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.on("requestfailed", (request) => failedRequests.push({ url: request.url(), error: request.failure()?.errorText || "unknown" }));
    await page.addInitScript(workerProbe);
    if (cloudHitMode) await installCloudHitRoute(page);
    await page.goto("http://127.0.0.1:" + server.httpServer.address().port + basePath, { waitUntil: "domcontentloaded" });
  }

  async function measureStartup(label) {
    const requestStart = wasmRequests.length;
    const sawResultInInitialWait = await page.waitForFunction(() =>
      performance.getEntriesByName("repsachess:analysis-complete").length > 0,
    null, { timeout: 3000 }).then(() => true).catch(() => false);
    const resultObserved = sawResultInInitialWait || await page.waitForFunction(() =>
      performance.getEntriesByName("repsachess:analysis-complete").length > 0,
    null, { timeout: waitMs }).then(() => true).catch(() => false);

    const report = await page.evaluate(() => {
      const mark = (name) => performance.getEntriesByName("repsachess:" + name).at(0)?.startTime ?? null;
      const wasm = performance.getEntriesByType("resource")
        .filter((entry) => entry.name.endsWith("stockfish-19-single.wasm"))
        .map((entry) => ({ startMs: Math.round(entry.startTime), endMs: Math.round(entry.responseEnd), durationMs: Math.round(entry.duration), transferBytes: entry.transferSize || null }))
        .at(-1) || null;
      return {
        page: location.href,
        documentTitle: document.title,
        appRoot: document.querySelector("#app")?.innerText?.slice(0, 300) || null,
        appRootHtmlLength: document.querySelector("#app")?.innerHTML?.length ?? null,
        scripts: [...document.scripts].map((script) => script.src),
        pageErrors: window.__benchPageErrors || [],
        isolated: crossOriginIsolated,
        hardwareConcurrency: navigator.hardwareConcurrency,
        deviceMemoryGiB: navigator.deviceMemory ?? null,
        uciReadyMs: Math.round(mark("engine-ready") ?? NaN),
        searchStartMs: Math.round(mark("search-start") ?? NaN),
        firstPv1Ms: Math.round(mark("first-valid-line") ?? NaN),
        firstPv123Ms: Math.round(mark("first-valid-pv-1-to-3") ?? NaN),
        firstCompleteSnapshotMs: mark("first-complete-snapshot"),
        firstCompleteSnapshotFromSearchMs: mark("first-complete-snapshot") === null || mark("search-start") === null
          ? null : Math.round(mark("first-complete-snapshot") - mark("search-start")),
        firstBlueArrowAtMs: Math.round(mark("first-visible-blue-arrow") ?? NaN),
        firstGrayArrowAtMs: Math.round(mark("first-visible-gray-arrow") ?? NaN),
        firstPurpleArrowAtMs: Math.round(mark("first-visible-purple-arrow") ?? NaN),
        firstSafeThreeRecommendationsMs: Math.round(mark("first-safe-three-recommendations") ?? NaN),
        firstVisibleSafeThreeArrowsMs: mark("first-visible-safe-three-arrows"),
        analysisCompleteMs: mark("analysis-complete"),
        firstBlueArrowMs: mark("first-visible-blue-arrow") === null || mark("search-start") === null ? null : Math.round(mark("first-visible-blue-arrow") - mark("search-start")),
        firstGrayArrowMs: mark("first-visible-gray-arrow") === null || mark("search-start") === null ? null : Math.round(mark("first-visible-gray-arrow") - mark("search-start")),
        firstPurpleArrowMs: mark("first-visible-purple-arrow") === null || mark("search-start") === null ? null : Math.round(mark("first-visible-purple-arrow") - mark("search-start")),
        finalResultFromSearchMs: mark("analysis-complete") === null || mark("search-start") === null ? null : Math.round(mark("analysis-complete") - mark("search-start")),
        finalResultMs: mark("analysis-complete") === null || mark("search-start") === null ? null : Math.round(mark("analysis-complete") - mark("search-start")),
        resultSource: document.querySelector("#best-eval")?.textContent || "",
        cacheStatus: document.querySelector(".cloud-preview-message")?.textContent || "",
        wasm,
        workerOptions: window.__repsachessBench?.options || null,
        go: window.__repsachessBench?.go || null,
        status: document.querySelector("#eval-state")?.textContent || "",
        best: document.querySelector("#best-move")?.textContent || "",
        second: document.querySelector("#second-slot")?.textContent || "",
        creative: document.querySelector("#creative-slot")?.textContent || "",
        arrows: document.querySelectorAll(".move-arrow.arrow-best, .move-arrow.arrow-second, .move-arrow.arrow-creative").length
      };
    });
    return {
      run: label,
      firstResultWithin3s: report.finalResultMs !== null && report.finalResultMs <= 3000,
      firstVisibleArrowWithin3s: report.firstBlueArrowMs !== null && report.firstBlueArrowMs <= 3000,
      resultObserved,
      wasmRequests: wasmRequests.slice(requestStart),
      pageErrors: pageErrors.slice(),
      failedRequests: failedRequests.slice(),
      ...report
    };
  }

  const cold = await measureStartup("cold");
  await page.reload({ waitUntil: "domcontentloaded" });
  const repeat = await measureStartup("repeat");
  console.log(JSON.stringify({
    mode: (electronMode ? "Electron app" : pagesMode ? "PWA Pages-path preview" : "PWA root preview") + (cloudHitMode ? " (mock Cloud Eval hit)" : ""),
    cold,
    repeat
  }, null, 2));
} finally {
  await browser?.close();
  await electronApp?.close();
  await server?.close();
}
