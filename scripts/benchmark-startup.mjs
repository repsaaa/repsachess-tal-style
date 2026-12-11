import { chromium, _electron } from "playwright";
import { preview } from "vite";
import { ANALYSIS_DEPTH_BOUNDARIES, ANALYSIS_TARGET_DEPTH } from "../src/analysisConfig.js";

const electronMode = process.argv.includes("--electron");
const pagesMode = process.argv.includes("--pages");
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

const workerProbe = () => {
  const NativeWorker = window.Worker;
  window.__repsachessBench = { options: {}, optionHistory: [], go: [], workers: 0 };
  window.Worker = new Proxy(NativeWorker, {
    construct(Target, args) {
      const worker = Reflect.construct(Target, args, Target);
      const url = String(args[0] || "");
      if (url.includes("stockfish-19-single")) {
        window.__repsachessBench.workers += 1;
        const post = worker.postMessage.bind(worker);
        worker.postMessage = (message, ...rest) => {
          if (typeof message === "string") {
            const option = message.match(/^setoption name (Threads|Hash|Skill Level|UCI_LimitStrength|UCI_ShowWDL|MultiPV) value (.+)$/);
            if (option) {
              window.__repsachessBench.options[option[1]] = option[2];
              window.__repsachessBench.optionHistory.push([option[1], option[2]]);
            }
            if (message.startsWith("go depth ")) window.__repsachessBench.go.push({
              command: message,
              depth: Number(message.match(/^go depth (\d+)/)?.[1] || 0),
              multipv: Number(window.__repsachessBench.options.MultiPV || 1)
            });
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
    await page.goto("http://127.0.0.1:" + server.httpServer.address().port + basePath, { waitUntil: "domcontentloaded" });
  }

  async function measureStartup(label) {
    const requestStart = wasmRequests.length;
    const firstFiveMeasurement = page.waitForFunction(() =>
      performance.getEntriesByName("repsachess:first-visible-recommendations-depth-3").length > 0,
    null, { timeout: waitMs }).then(() => page.evaluate(() => {
      const mark = (name) => performance.getEntriesByName("repsachess:" + name).at(0)?.startTime ?? null;
      const recommendations = [...document.querySelectorAll(".recommendation-item[data-rank]")].map((element) => ({
        rank: Number(element.getAttribute("data-rank")),
        uci: element.getAttribute("data-uci")
      }));
      return {
        depth: 3,
        atMs: mark("first-visible-recommendations-depth-3"),
        fromPageLoadMs: mark("first-visible-recommendations-depth-3") === null
          ? null : Math.round(mark("first-visible-recommendations-depth-3")),
        searchStartMs: mark("search-start"),
        fromSearchMs: mark("first-visible-recommendations-depth-3") === null || mark("search-start") === null
          ? null : Math.round(mark("first-visible-recommendations-depth-3") - mark("search-start")),
        recommendationCount: recommendations.length,
        arrowCount: document.querySelectorAll(".move-arrow.arrow-rank-1, .move-arrow.arrow-rank-2, .move-arrow.arrow-rank-3").length,
        recommendations
      };
    })).catch(() => null);
    const resultObserved = page.waitForFunction(() =>
      performance.getEntriesByName("repsachess:analysis-complete").length > 0,
    null, { timeout: waitMs }).then(() => true).catch(() => false);
    const firstFive = await firstFiveMeasurement;
    const didComplete = await resultObserved;

    const report = await page.evaluate((targetDepth) => {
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
        firstCompleteSnapshotFromPageLoadMs: mark("first-complete-snapshot") === null
          ? null : Math.round(mark("first-complete-snapshot")),
        firstCompleteSnapshotFromSearchMs: mark("first-complete-snapshot") === null || mark("search-start") === null
          ? null : Math.round(mark("first-complete-snapshot") - mark("search-start")),
        targetDepth,
        analysisCompleteMs: mark("analysis-complete"),
        finalResultFromPageLoadMs: mark("analysis-complete") === null ? null : Math.round(mark("analysis-complete")),
        finalResultFromSearchMs: mark("analysis-complete") === null || mark("search-start") === null ? null : Math.round(mark("analysis-complete") - mark("search-start")),
        resultSource: document.querySelector('.recommendation-item[data-rank="1"] .recommendation-eval')?.textContent || "",
        wasm,
        workerOptions: window.__repsachessBench?.options || null,
        firstWorkerOptions: (() => {
          const history = window.__repsachessBench?.optionHistory || [];
          const first = {};
          for (const [name, value] of history) if (!(name in first)) first[name] = value;
          return first;
        })(),
        rootStageDepths: [...new Set((window.__repsachessBench?.go || [])
          .filter((job) => job.multipv === 5).map((job) => job.depth))],
        go: window.__repsachessBench?.go || null,
        status: document.querySelector("#eval-state")?.textContent || "",
        best: document.querySelector('.recommendation-item[data-rank="1"] .recommendation-move')?.textContent || "",
        recommendations: [...document.querySelectorAll(".recommendation-item[data-rank]")].map((element) => ({
          rank: Number(element.getAttribute("data-rank")),
          uci: element.getAttribute("data-uci"),
          text: element.textContent?.trim() || ""
        })),
        recommendationCount: document.querySelectorAll(".recommendation-item[data-rank]").length,
        rankArrowCount: document.querySelectorAll(".move-arrow.arrow-rank-1, .move-arrow.arrow-rank-2, .move-arrow.arrow-rank-3").length,
        visibleArrowLimit: 3
      };
    }, ANALYSIS_TARGET_DEPTH);
    return {
      run: label,
      firstFiveRecommendationsWithin3s: firstFive?.fromSearchMs !== null && firstFive?.fromSearchMs <= 3000,
      firstFive,
      finalTargetDepthReached: didComplete && report.recommendations.some((item) => item.text.includes("глубина " + ANALYSIS_TARGET_DEPTH)),
      resultObserved: didComplete,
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
    mode: electronMode ? "Electron app" : pagesMode ? "PWA Pages-path preview" : "PWA root preview",
    cold,
    repeat
  }, null, 2));
} finally {
  await browser?.close();
  await electronApp?.close();
  await server?.close();
}
