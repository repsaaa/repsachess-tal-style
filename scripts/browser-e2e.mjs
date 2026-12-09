import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview } from "vite";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const pages = process.argv.includes("--pages");
const basePath = pages ? "/repsachess-tal-style/" : "/";
const port = Number(process.env.REPSACHESS_E2E_PORT) || 0;
const server = await preview({ configFile: "vite.config.js", base: basePath,
  preview: { host: "127.0.0.1", port, strictPort: port !== 0 } });
const address = server.httpServer.address();
const baseUrl = "http://127.0.0.1:" + address.port + basePath;
const browser = await chromium.launch({ headless: true,
  executablePath: process.env.REPSACHESS_CHROME || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" });
const screenshots = resolve("review", "screenshots");
await mkdir(screenshots, { recursive: true });

const installFakeWorker = () => {
  const starts = ["e2e4", "d2d4", "g1f3", "c2c4", "b1c3", "g2g3", "e2e3", "d2d3", "b2b3", "g2g4"];
  const black = ["d7d5", "e7e5", "c7c5", "g8f6", "b8c6", "d7d6", "g7g6", "b7b6", "a7a6", "h7h6"];
  const workers = [];
  class FakeWorker {
    constructor(url) {
      this.url = String(url); this.commands = []; this.go = []; this.fen = ""; this.terminated = false;
      workers.push(this);
      queueMicrotask(() => this.emit("option name Hash type spin default 16 min 1 max 33554432"));
      queueMicrotask(() => this.emit("option name Threads type spin default 1 min 1 max 1024"));
      queueMicrotask(() => this.emit("option name MultiPV type spin default 1 min 1 max 500"));
      queueMicrotask(() => this.emit("option name UCI_ShowWDL type check default false"));
      queueMicrotask(() => this.emit("uciok"));
    }
    emit(data) { this.onmessage?.({ data }); }
    postMessage(message) {
      if (typeof message !== "string") return;
      this.commands.push(message);
      if (message === "isready") queueMicrotask(() => this.emit("readyok"));
      if (message.startsWith("position fen ")) this.fen = message.slice("position fen ".length);
      if (message.startsWith("go depth ")) this.go.push(message);
      if (message === "stop") queueMicrotask(() => this.emit("bestmove (none)"));
    }
    moves() { return this.fen.split(" ")[1] === "b" ? black : starts; }
    emitLine(depth, rank, cp = 40 - rank * 2, wdl = [400, 400, 200]) {
      const move = this.depthMoves?.[depth]?.[rank - 1] || this.moves()[rank - 1];
      const reply = this.fen.split(" ")[1] === "b" ? "g1f3" : black[0];
      this.emit("info depth " + depth + " seldepth " + (depth + 1) + " multipv " + rank +
        " score cp " + cp + " wdl " + wdl.join(" ") + " pv " + move + " " + reply);
    }
    emitSnapshot(depth, count = 10) { for (let rank = 1; rank <= count; rank += 1) this.emitLine(depth, rank); }
    finish(bestmove = this.moves()[0]) { this.emit("bestmove " + bestmove); }
    terminate() { this.terminated = true; }
  }
  window.__fakeStockfish = { workers };
  window.Worker = FakeWorker;
};

async function openPage(viewport = { width: 390, height: 844 }, { cloud, touch = false, cloudResponse, localSearch = true, hardTimeoutTest = false, android = false, androidVersion = "0.2.26", releases, pwaUpdate = false } = {}) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, serviceWorkers: "block",
    ...(android ? { userAgent: "Mozilla/5.0 (Linux; Android 15; Mobile) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 repsachess/" + androidVersion } : {}) });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.error("Browser page error:", error.stack || error.message));
  page.on("console", (message) => { if (message.type() === "error") console.error("Browser console error:", message.text()); });
  const cloudRequests = [];
  const updateRequests = [];
  await context.route("https://api.github.com/repos/repsaaa/repsachess-tal-style/releases?per_page=100", async (route) => {
    updateRequests.push({ url: route.request().url(), method: route.request().method() });
    await route.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" },
      body: JSON.stringify(releases || [{ tag_name: "v0.2.27", draft: false, prerelease: false, published_at: "2026-12-09T10:00:00Z",
        assets: [{ name: "repsachess-android.apk", state: "uploaded", browser_download_url: "https://github.com/repsaaa/repsachess-tal-style/releases/download/v0.2.27/repsachess-android.apk" }] }]) });
  });
  await context.route("https://lichess.org/api/cloud-eval**", async (route) => {
    const url = new URL(route.request().url());
    cloudRequests.push(url.href);
    const response = cloudResponse ? await cloudResponse(url) : { status: 404, body: "{}" };
    if (response.abort) return route.abort(response.abort);
    if (response.delayMs) await new Promise((resolve) => setTimeout(resolve, response.delayMs));
    try {
      await route.fulfill({ status: response.status, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" },
        body: JSON.stringify(response.body) });
    } catch {
      // The app's AbortController can cancel a deliberately delayed route during timeout coverage.
    }
  });
  await page.route(/stockfish-19-single\.wasm(?:\?.*)?$/, (route) => route.fulfill({ status: 200, contentType: "application/wasm", body: "" }));
  if (hardTimeoutTest) await page.addInitScript(() => {
    const nativeSetTimeout = window.setTimeout.bind(window);
    let simulatedNow = 0;
    Object.defineProperty(window.performance, "now", { configurable: true, value: () => simulatedNow });
    nativeSetTimeout(() => window.setInterval(() => { simulatedNow += 50000; }, 50), 0);
    window.setTimeout = (callback, delay = 0, ...args) => nativeSetTimeout(callback, Number(delay) === 120000 ? 150 : delay, ...args);
  });
  await page.addInitScript(({ cloud }) => {
    if (typeof cloud === "boolean") localStorage.setItem("repsachess.cloudEval.enabled", String(cloud));
  }, { cloud });
  if (pwaUpdate) await page.addInitScript(() => {
    const listeners = new Map();
    const worker = { postMessage(message) {
      window.__pwaActivationMessage = message;
      sessionStorage.setItem("repsachess-test-activation-message", JSON.stringify(message));
      sessionStorage.setItem("repsachess-test-update-accepted", "1");
      setTimeout(() => listeners.get("controllerchange")?.(), 0);
    } };
    const registration = {
      installing: null,
      get waiting() { return sessionStorage.getItem("repsachess-test-update-accepted") ? null : worker; },
      async update() {}, addEventListener() {}, removeEventListener() {}
    };
    const container = {
      controller: {}, async getRegistration() { return registration; }, async register() { return registration; },
      addEventListener(name, callback) { listeners.set(name, callback); }
    };
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: container });
  });
  await page.addInitScript(installFakeWorker);
  // Do not wait for an intentionally delayed Cloud Eval route; tests need to
  // inject local PV lines while that request is still in flight.
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__fakeStockfish?.workers.length > 0 && document.querySelector("#eval-state"), null, { timeout: 10000 });
  if (localSearch) await page.waitForFunction(() => window.__fakeStockfish.workers.some((worker) => worker.go.length), null, { timeout: 10000 });
  return { context, page, cloudRequests, updateRequests };
}

try {
  // The configurable half-pawn cap applies to both the gray second move and
  // the purple alternative; only a coherent real Stockfish prefix is used.
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, { cloud: false });
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.emitLine(10, 1, 200);
      worker.emitLine(10, 2, 99);
      worker.emitLine(10, 3, 98);
    });
    await page.waitForFunction(() => document.querySelector("#best-eval")?.textContent.includes("+2.00"));
    assert.equal(await page.locator("#second-slot .second-item").count(), 0, "gray move is hidden above a 0.50-pawn loss");
    assert.equal(await page.locator(".move-arrow.arrow-second").count(), 0, "gray arrow follows the same above-limit rule");
    assert.equal(await page.locator("#creative-slot .recommendation-item").count(), 0, "purple move is rejected above the 0.50-pawn limit");
    await context.close();
  }

  // The gray PV2 uses the 0.50-pawn threshold even when WDL differs sharply.
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, { cloud: false, localSearch: false });
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length > 0);
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.emitLine(10, 1, 120, [800, 150, 50]);
      worker.emitLine(10, 2, 70, [600, 150, 250]);
    });
    await page.waitForFunction(() => document.querySelector("#second-slot .second-item"));
    await page.waitForFunction(() => document.querySelector(".move-arrow.arrow-second"));
    assert.equal(await page.locator("#second-slot .recommendation-move").innerText(), "d4",
      "PV2 remains visible at the exact 0.50 pawn boundary despite a large WDL drop");
    await context.close();
  }
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, { cloud: false });
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.emitLine(10, 1, 200);
      worker.emitLine(10, 2, 150);
      worker.emitLine(10, 3, 150);
    });
    await page.waitForFunction(() => document.querySelector("#creative-slot .recommendation-item"));
    assert.equal(await page.locator("#second-slot .second-item").count(), 1, "gray move is shown at the 0.50-pawn boundary");
    assert.equal(await page.locator(".move-arrow.arrow-second").count(), 1, "gray arrow is also shown at the 0.50-pawn boundary");
    assert.equal(await page.locator("#creative-slot .recommendation-item").count(), 1, "purple move is shown at the 0.50-pawn boundary");
    await context.close();
  }

  // White-to-move cards, number, and bar share White's perspective while keeping each PV's own score.
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, { cloud: false, localSearch: false });
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length > 0);
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      for (let rank = 1; rank <= 10; rank += 1) {
        const wdl = rank === 1 ? [500, 400, 100] : rank === 2 ? [490, 400, 110] : [460, 400, 140];
        worker.emitLine(10, rank, 40 - rank * 2, wdl);
      }
      worker.finish();
    });
    await page.waitForFunction(() => document.querySelector("#creative-slot .recommendation-item"));
    assert.equal(await page.locator("#eval-value").innerText(), "+0.38");
    assert.equal(await page.locator("#best-eval").innerText(), "+0.38 · белая перспектива · Stockfish 19 Full");
    assert.equal(await page.locator("#second-slot .recommendation-eval").innerText(), "+0.36 · белая перспектива · Stockfish 19 Full");
    assert.equal(await page.locator("#creative-slot .recommendation-eval").innerText(), "+0.20 · белая перспектива · Stockfish 19 Full",
      "the purple card uses its selected safe PV's own score, not PV1 or PV3 by assumption");
    assert.equal(await page.locator("[data-action='preview-position']").count(), 0, "hint preview controls are removed; forecasts are attached to played moves");
    await context.close();
  }

  // Exact regression from the report: a played +0.23 line stays on the bar while the new search says +0.28.
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, { cloud: false, localSearch: false });
    const rootWorker = await page.evaluateHandle(() => window.__fakeStockfish.workers.at(-1));
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      for (let rank = 1; rank <= 10; rank += 1) {
        const wdl = rank === 1 ? [450, 400, 150] : rank === 2 ? [440, 400, 160] : [420, 400, 180];
        worker.emitLine(10, rank, 23 - (rank - 1), wdl);
      }
      worker.finish("e2e4");
    });
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent === "e4");
    const searches = await page.evaluate(() => window.__fakeStockfish.workers.reduce((sum, worker) => sum + worker.go.length, 0));
    await page.locator('.board-grid [data-square="e2"]').click();
    await page.locator('.board-grid [data-square="e4"]').click();
    await page.waitForFunction((count) => window.__fakeStockfish.workers.reduce((sum, worker) => sum + worker.go.length, 0) > count, searches);
    assert.equal(await page.locator("#eval-value").innerText(), "+0.23");
    assert.equal(await page.locator(".eval-white-fill").evaluate((element) => element.style.height), "63.8%");
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.depthMoves = { 10: ["d7d5"] };
      worker.emitLine(10, 1, 28, [300, 400, 300]);
    });
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent === "d5");
    assert.equal(await page.locator("#best-eval").innerText(), "−0.28 · белая перспектива · Stockfish 19 Full");
    assert.equal(await page.locator("#eval-value").innerText(), "+0.23", "new +0.28 Stockfish result only updates the next recommendation");
    assert.equal(await page.locator(".eval-white-fill").evaluate((element) => element.style.height), "63.8%",
      "the displayed WDL still belongs to the played +0.23 PV, not the new [300,400,300] line");
    await rootWorker.dispose();
    await context.close();
  }

  // The app always starts a local depth-ten search and ignores the legacy Cloud Eval preference.
  {
    const { context, page, cloudRequests } = await openPage();
    assert.equal(await page.evaluate(() => localStorage.getItem("repsachess.cloudEval.enabled")), null,
      "the default does not require a stored network preference");
    assert.equal(await page.locator("#analysis-status").count(), 0, "board has no technical depth/progress counter");
    const command = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go[0]);
    assert.equal(command, "go depth 10", "local search has one fixed target depth of ten ply");
    await page.waitForTimeout(100);
    assert.equal(cloudRequests.length, 0, "Cloud Eval is disabled by default");
    assert.equal(await page.locator("#cloud-eval-enabled").count(), 0, "Cloud Eval has no user-facing toggle");
    await page.evaluate(() => {
      window.__fakeStockfish.workers.at(-1).emitLine(10, 1);
    });
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent === "e4");
    assert.equal(await page.locator(".move-arrow.arrow-best").count(), 1, "blue arrow appears as soon as the first legal line arrives");
    assert.equal(await page.locator(".move-arrow.arrow-second").count(), 0);
    assert.equal(await page.locator(".move-arrow.arrow-creative").count(), 0);
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(10, 2));
    await page.waitForFunction(() => document.querySelector("#second-slot .recommendation-move")?.textContent === "d4");
    assert.equal(await page.locator(".move-arrow.arrow-second").count(), 1, "gray arrow appears with the second legal line");
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitSnapshot(10, 9));
    await page.waitForFunction(() => document.querySelector("#creative-slot .recommendation-move")?.textContent);
    assert.equal(await page.locator(".move-arrow.arrow-creative").count(), 1, "purple arrow appears only after a safe rank-three-or-lower candidate arrives");
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.emitLine(10, 10);
      worker.finish();
    });
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent !== "—");
    assert.equal(await page.locator("#best-move").innerText(), "e4");
    assert.equal(await page.locator("#second-slot .recommendation-move").innerText(), "d4");
    assert.ok(await page.locator("#creative-slot .recommendation-move").count(), "safe alternative is selected from rank three onward");
    assert.equal(await page.locator("#best-line").innerText(), "e4 d5", "best recommendation includes its legal SAN line");
    assert.equal(await page.locator("#second-slot .recommendation-line").innerText(), "d4 d5", "second recommendation includes its legal SAN line");
    assert.ok(await page.locator("#creative-slot .recommendation-line").count(), "creative recommendation includes its legal SAN line");
    assert.equal(await page.locator("#eval-state").innerText(), "WDL · Stockfish");
    assert.equal(await page.locator(".move-arrow.arrow-best").count(), 1);
    assert.equal(await page.locator(".move-arrow.arrow-second").count(), 1);
    assert.equal(await page.locator(".move-arrow.arrow-creative").count(), 1);
    await page.locator(".recommendation-card [data-action='open-settings']").click();
    assert.equal(await page.locator("#cloud-eval-enabled").count(), 0,
      "Cloud Eval remains unavailable in settings");
    await page.getByRole("button", { name: "Закрыть" }).click();
    assert.deepEqual(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go), ["go depth 10"],
      "viewing and closing settings does not restart the one-shot search");
    const frozen = await page.locator(".recommendation-card").innerText();
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.emitSnapshot(12, 10); worker.finish("d2d4");
    });
    await page.waitForTimeout(50);
    assert.equal(await page.locator(".recommendation-card").innerText(), frozen, "the published result is frozen");
    assert.deepEqual(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go), ["go depth 10"], "no second search follows publication");
    await page.screenshot({ path: resolve(screenshots, pages ? "quick-pages-mobile.png" : "quick-mobile.png"), fullPage: true });

    // A changed FEN cancels the old request and clears arrows before a new search.
    await page.locator('.board-grid [data-square="e2"]').click();
    await page.locator('.board-grid [data-square="e4"]').click();
    assert.equal(await page.locator(".move-arrow").count(), 0, "old arrows clear immediately after position change");
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length >= 2);
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.at(-1)), "go depth 10");
    assert.equal(await page.locator("#best-move").innerText(), "—", "old-position result cannot update the new FEN");
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      for (let rank = 1; rank <= 10; rank += 1) {
        const wdl = rank === 1 ? [400, 400, 200] : rank === 2 ? [390, 400, 210] : [360, 400, 240];
        worker.emitLine(10, rank, 40 - rank * 2, wdl);
      }
      worker.finish();
    });
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent === "d5");
    assert.equal(await page.locator(".analysis-column .best-item").getAttribute("data-uci"), "d7d5");
    assert.equal(await page.locator(".analysis-column .best-item .recommendation-eval").innerText(), "−0.38 · белая перспектива · Stockfish 19 Full");
    assert.equal(await page.locator("#second-slot .second-item").getAttribute("data-uci"), "e7e5");
    assert.equal(await page.locator("#second-slot .recommendation-move").innerText(), "e5");
    assert.equal(await page.locator("#second-slot .recommendation-eval").innerText(), "−0.36 · белая перспектива · Stockfish 19 Full");
    assert.equal(await page.locator("#creative-slot .creative-item").getAttribute("data-uci"), "h7h6");
    assert.equal(await page.locator(".move-arrow.arrow-best").getAttribute("data-uci"), "d7d5");
    assert.equal(await page.locator(".move-arrow.arrow-second").getAttribute("data-uci"), "e7e5");
    assert.equal(await page.locator(".move-arrow.arrow-creative").getAttribute("data-uci"), "h7h6");
    assert.equal(await page.locator("#best-line").innerText(), "d5 Nf3");
    assert.equal(await page.locator("#second-slot .recommendation-line").innerText(), "e5 Nf3");
    assert.equal(await page.locator("#creative-slot .recommendation-eval").innerText(), "−0.20 · белая перспектива · Stockfish 19 Full",
      "the purple card uses its selected safe PV's own score converted to White's perspective");
    assert.equal(await page.locator("#eval-value").innerText(), "+0.38",
      "the played white hint remains on the bar while black-to-move recommendations are analyzed");
    const evalHeight = await page.locator(".eval-white-fill").evaluate((element) => element.style.height);
    assert.equal(evalHeight, "59.2%", "the saved white PV's WDL remains paired with its score after the turn changes");
    assert.match(await page.locator("#eval-state").innerText(), /Прогноз сыгранной подсказки/);
    const bestArrowStart = await page.locator(".move-arrow.arrow-best").evaluate((element) => [element.getAttribute("x1"), element.getAttribute("y1")]);
    await page.locator("[data-action='flip']").first().click();
    assert.equal(await page.locator("#eval-value").innerText(), "+0.38", "flipping does not change the saved forecast's score sign");
    assert.equal(await page.locator(".eval-white-fill").evaluate((element) => element.style.height), evalHeight,
      "flipping changes only the physical scale orientation");
    assert.notDeepEqual(await page.locator(".move-arrow.arrow-best").evaluate((element) => [element.getAttribute("x1"), element.getAttribute("y1")]), bestArrowStart,
      "rotating the board changes arrow coordinates while preserving its UCI candidate");
    assert.equal(await page.locator(".move-arrow.arrow-best").getAttribute("data-uci"), "d7d5");
    assert.equal(await page.locator("[data-action='preview-position']").count(), 0, "the separate preview control is absent");
    const searchesBeforeHint = await page.evaluate(() => window.__fakeStockfish.workers.reduce((sum, worker) => sum + worker.go.length, 0));
    // Play the black-side purple hint (h6): its forecast is -0.20 and WDL 44.48% from White's view.
    await page.locator('.board-column .square[data-square="h7"]').click();
    await page.locator('.board-column .square[data-square="h6"]').click();
    await page.waitForFunction((count) => window.__fakeStockfish.workers.reduce((sum, worker) => sum + worker.go.length, 0) === count + 1, searchesBeforeHint);
    assert.equal(await page.locator("#eval-value").innerText(), "−0.20", "playing the purple hint pins its own score to the resulting node");
    assert.equal(await page.locator(".eval-white-fill").evaluate((element) => element.style.height), "44.48%",
      "the saved purple WDL is converted once using the source position's black-to-move perspective");
    assert.match(await page.locator("#eval-state").innerText(), /Прогноз сыгранной подсказки/);
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).fen),
      "rnbqkbnr/ppppppp1/7p/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2");

    // The new position's local analysis supplies fresh recommendations, but its +0.28 must not replace the -0.20 forecast.
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.depthMoves = { 10: ["d2d4"] };
      worker.emitLine(10, 1, 28, [500, 300, 200]);
    });
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent === "d4");
    assert.equal(await page.locator("#best-eval").innerText(), "+0.28 · белая перспектива · Stockfish 19 Full");
    assert.equal(await page.locator("#eval-value").innerText(), "−0.20", "new search cannot overwrite the previous move's forecast");
    assert.equal(await page.locator(".eval-white-fill").evaluate((element) => element.style.height), "44.48%");

    // Play the next position's blue hint. It replaces the prior forecast with this PV's +0.28 and WDL.
    const searchesBeforeNextHint = await page.evaluate(() => window.__fakeStockfish.workers.reduce((sum, worker) => sum + worker.go.length, 0));
    await page.locator('.board-column .square[data-square="d2"]').click();
    await page.locator('.board-column .square[data-square="d4"]').click();
    await page.waitForFunction((count) => window.__fakeStockfish.workers.reduce((sum, worker) => sum + worker.go.length, 0) === count + 1, searchesBeforeNextHint);
    assert.equal(await page.locator("#eval-value").innerText(), "+0.28", "the next played hint replaces the previous node forecast");
    assert.equal(await page.locator(".eval-white-fill").evaluate((element) => element.style.height), "63.8%");
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.depthMoves = { 10: ["d7d5"] };
      worker.emitLine(10, 1, 40, [600, 300, 100]);
    });
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent === "d5");
    assert.equal(await page.locator("#best-eval").innerText(), "−0.40 · белая перспектива · Stockfish 19 Full");
    assert.equal(await page.locator("#eval-value").innerText(), "+0.28", "black's new search is separate from the pinned white forecast");
    assert.equal(await page.locator(".eval-white-fill").evaluate((element) => element.style.height), "63.8%");

    // History navigation restores the forecast of the exact node.
    await page.locator("[data-action='back']").click();
    assert.equal(await page.locator("#eval-value").innerText(), "−0.20");
    assert.equal(await page.locator(".eval-white-fill").evaluate((element) => element.style.height), "44.48%");
    await page.locator("[data-action='forward']").click();
    assert.equal(await page.locator("#eval-value").innerText(), "+0.28");
    assert.equal(await page.locator(".eval-white-fill").evaluate((element) => element.style.height), "63.8%");

    // A legal but unrecommended move on a sibling branch has no inherited forecast.
    await page.locator("[data-action='back']").click();
    const searchesBeforeUnhinted = await page.evaluate(() => window.__fakeStockfish.workers.reduce((sum, worker) => sum + worker.go.length, 0));
    await page.locator('.board-column .square[data-square="c2"]').click();
    await page.locator('.board-column .square[data-square="c4"]').click();
    await page.waitForFunction((count) => window.__fakeStockfish.workers.reduce((sum, worker) => sum + worker.go.length, 0) > count, searchesBeforeUnhinted);
    assert.equal(await page.locator("#eval-state").innerText(), "Ожидаем расчёт", "an unrecommended move does not inherit a hint forecast");
    await page.locator("[data-action='back']").click();
    assert.equal(await page.locator(".variation-chip").count(), 2, "the same position retains independent sibling branches");
    await page.locator(".variation-chip").filter({ hasText: "d4" }).click();
    assert.equal(await page.locator("#eval-value").innerText(), "+0.28", "selecting the original branch restores its own forecast");
    assert.equal(await page.locator(".eval-white-fill").evaluate((element) => element.style.height), "63.8%");
    assert.equal(await page.locator(".position-preview-banner").count(), 0);

    // Applying a position from the editor starts a fresh root and cannot carry an old edge forecast.
    await page.locator(".header-create-button").click();
    await page.locator(".editor-apply-top").click();
    assert.doesNotMatch(await page.locator("#eval-state").innerText(), /Прогноз сыгранной подсказки/);
    await page.locator("[data-action='toggle-menu']").click();
    await page.locator(".menu-popover [data-action='reset-board']").click();
    assert.doesNotMatch(await page.locator("#eval-state").innerText(), /Прогноз сыгранной подсказки/);
    await context.close();
  }

  // A stale true preference cannot enable Cloud Eval after updating the app.
  {
    const { context, page, cloudRequests } = await openPage({ width: 390, height: 844 }, { cloud: true,
      cloudResponse: (url) => ({ status: 200, body: { fen: url.searchParams.get("fen"), depth: 30, pvs: [] } }) });
    assert.equal(await page.evaluate(() => localStorage.getItem("repsachess.cloudEval.enabled")), "true");
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go[0]), "go depth 10");
    await page.waitForTimeout(100);
    assert.equal(cloudRequests.length, 0, "a legacy saved true value still produces no request");
    await context.close();
  }

  // Touch input exercises manual movement and the automatic new-FEN depth-ten search path.
  {
    const { context, page, cloudRequests } = await openPage({ width: 390, height: 844 }, { cloud: false, touch: true });
    const before = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    await page.locator('.board-grid [data-square="e2"]').tap();
    await page.locator('.board-grid [data-square="e4"]').tap();
    await page.waitForFunction(() => document.querySelector('.board-grid [data-square="e4"] img.piece-svg'));
    await page.waitForFunction((count) => window.__fakeStockfish.workers.at(-1).go.length > count, before);
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.at(-1)), "go depth 10");
    assert.equal(cloudRequests.length, 0, "manual moves also remain local and never request Cloud Eval");
    await page.screenshot({ path: resolve(screenshots, "quick-mobile-touch.png"), fullPage: true });
    await context.close();
  }

  // Even with a valid-looking mock Cloud response and old localStorage=true, requests stay disabled.
  {
    const { context, page, cloudRequests } = await openPage({ width: 390, height: 844 }, { cloud: true,
      cloudResponse: (url) => ({ delayMs: 200, status: 200, body: { fen: url.searchParams.get("fen"), depth: 30,
        pvs: [{ moves: "e2e4 e7e5", cp: 40 }, { moves: "d2d4 d7d5", cp: 35 }, { moves: "g1f3 d7d5", cp: 30 }] } }) });
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go[0]), "go depth 10");
    await page.waitForTimeout(250);
    assert.equal(cloudRequests.length, 0, "the Cloud module does not run from the user flow");
    assert.match(await page.locator("#best-eval").innerText(), /Stockfish/);
    await context.close();
  }

  // Local arrows appear rank by rank from real Stockfish info rows, then freeze after depth ten.
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, { cloud: false, localSearch: false });
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length > 0);
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(10, 1));
    await page.waitForFunction(() => document.querySelector(".move-arrow.arrow-best"));
    assert.equal(await page.locator(".move-arrow.arrow-second").count(), 0);
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(10, 2));
    await page.waitForFunction(() => document.querySelector(".move-arrow.arrow-second"));
    assert.equal(await page.locator(".move-arrow.arrow-creative").count(), 0);
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(10, 3));
    await page.waitForFunction(() => document.querySelector(".move-arrow.arrow-creative"));
    assert.match(await page.locator("#eval-state").innerText(), /Предварительно/);
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.emitSnapshot(10, 10);
      worker.finish();
    });
    await page.waitForFunction(() => !document.querySelector("#eval-state")?.textContent.includes("Предварительно"));
    const finalMoves = await page.locator("#best-move, #second-slot .recommendation-move, #creative-slot .recommendation-move").allTextContents();
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(10, 4));
    assert.deepEqual(await page.locator("#best-move, #second-slot .recommendation-move, #creative-slot .recommendation-move").allTextContents(), finalMoves,
      "late updates cannot change the frozen target-depth recommendations");
    await context.close();
  }

  // At a depth transition the entire previously coherent arrow set stays visible until the new set is ready.
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, { cloud: false, localSearch: false });
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length > 0);
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.emitLine(8, 1); worker.emitLine(8, 2); worker.emitLine(8, 3);
      worker.depthMoves = { 9: ["c2c4", "b1c3", "g2g3"] };
      worker.emitLine(9, 1); worker.emitLine(9, 2);
    });
    await page.waitForFunction(() => document.querySelector(".move-arrow.arrow-creative"));
    assert.deepEqual(await page.locator("#best-move, #second-slot .recommendation-move, #creative-slot .recommendation-move").allTextContents(), ["e4", "d4", "Nf3"],
      "incomplete depth-nine rows do not replace the complete depth-eight arrow set");
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(9, 3));
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent === "c4");
    assert.deepEqual(await page.locator("#best-move, #second-slot .recommendation-move, #creative-slot .recommendation-move").allTextContents(), ["c4", "Nc3", "g3"]);
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.depthMoves = { 10: ["c2c4", "b1c3", "g2g3"] };
      worker.emitSnapshot(10, 10);
    });
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent === "c4");
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).finish("c2c4"));
    await page.waitForFunction(() => !document.querySelector("#eval-state")?.textContent.includes("Предварительно"));
    await context.close();
  }

  // The Analysis Board has a working FEN import modal separate from Board Editor.
  {
    const { context, page, cloudRequests } = await openPage({ width: 390, height: 844 }, { cloud: false, localSearch: false });
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length > 0);
    const searchesBefore = await page.evaluate(() => window.__fakeStockfish.workers.reduce((sum, worker) => sum + worker.go.length, 0));
    await page.locator(".board-controls [data-action='import-fen']").click();
    await page.getByRole("dialog", { name: "Ввести FEN" }).waitFor();
    await page.locator("#analysis-fen-input").fill("not a fen");
    await page.getByRole("button", { name: "Применить позицию" }).click();
    await page.getByRole("alert").waitFor();
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.reduce((sum, worker) => sum + worker.go.length, 0)), searchesBefore,
      "invalid FEN does not start a search");
    await page.locator("#analysis-fen-input").fill("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1");
    await page.getByRole("button", { name: "Применить позицию" }).click();
    await page.waitForFunction((count) => window.__fakeStockfish.workers.reduce((sum, worker) => sum + worker.go.length, 0) > count, searchesBefore);
    assert.equal(await page.locator(".turn-indicator").innerText(), "Ход чёрных");
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).fen),
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1",
      "the imported exact FEN reaches the UCI engine");
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.reduce((sum, worker) => sum + worker.go.length, 0)), searchesBefore + 1,
      "valid import schedules exactly one new search");
    await page.evaluate(() => { const worker = window.__fakeStockfish.workers.at(-1); worker.emitSnapshot(10, 10); worker.finish(); });
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent === "d5");
    const completedSearches = await page.evaluate(() => window.__fakeStockfish.workers.reduce((sum, worker) => sum + worker.go.length, 0));
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitSnapshot(12, 10));
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.reduce((sum, worker) => sum + worker.go.length, 0)), completedSearches,
      "the imported position's recommendations stay frozen after bestmove");
    assert.equal(cloudRequests.length, 0, "FEN import starts local analysis only");
    assert.equal(await page.locator(".editor-screen #analysis-fen-input").count(), 0,
      "the FEN input is not part of Board Editor");
    await context.close();
  }

  // A Worker that keeps emitting info but never emits bestmove is stopped by the absolute wall-clock deadline.
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, { cloud: false, localSearch: false, hardTimeoutTest: true });
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length > 0);
    const interval = await page.evaluate(() => setInterval(() => {
      window.__fakeStockfish.workers.at(-1)?.emitLine(1, 1);
    }, 15));
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(1, 1));
    await page.waitForFunction(() => document.querySelector("#engine-wait-slot")?.textContent.includes("Цель глубины 10 ply не достигнута"), null, { timeout: 3000 });
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).terminated), true,
      "continuous info traffic cannot extend the hard search deadline");
    assert.equal(await page.locator("#best-move").innerText(), "e4", "the last valid line is preserved as a partial result");
    assert.equal(await page.locator("#engine-wait-slot .partial-result").count(), 1,
      "the displayed result is explicitly marked as partial because target depth was not reached");
    assert.match(await page.locator("#eval-state").innerText(), /Предварительно/,
      "a partial score is not styled as a complete final evaluation");
    await page.evaluate((id) => clearInterval(id), interval);
    await context.close();
  }

  // Board editor only builds a position; Apply sends the exact FEN through one normal search.
  {
    const { context, page, cloudRequests: requests } = await openPage({ width: 1365, height: 768 }, { cloud: true, localSearch: false });
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length > 0);
    const requestCount = requests.length;
    const priorSearches = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    await page.getByRole("button", { name: "Создать позицию" }).click();
    await page.getByRole("dialog").waitFor();
    assert.equal(await page.locator(".editor-screen .history-panel, .editor-screen .board-controls, .editor-screen .recommendation-card, .editor-screen .recommendation-line, .editor-screen .arrow-overlay, .editor-screen #editor-preview-toggle").count(), 0,
      "editor has no history, recommendations, PV hints, arrows, or engine preview control");
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length), priorSearches,
      "opening the editor starts no Stockfish search");
    assert.equal(requests.length, requestCount, "opening the editor makes no Cloud request");
    await page.getByRole("button", { name: "Очистить" }).click();
    await page.getByRole("button", { name: "Применить позицию и открыть анализ" }).click();
    await page.waitForFunction(() => document.querySelector("#editor-error")?.textContent.length > 0);
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length), priorSearches,
      "invalid editor positions show an error without starting Stockfish");
    await page.getByRole("button", { name: "Отменить" }).click();
    await page.getByRole("button", { name: "Переместить" }).click();
    await page.locator('.editor-board [data-square="e2"]').click();
    await page.locator('.editor-board [data-square="e4"]').click();
    await page.getByRole("button", { name: "Ход чёрных" }).click();
    assert.equal(requests.length, requestCount, "editor draft positions are never queried in Cloud Eval");
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length), priorSearches,
      "draft edits do not start Stockfish searches");
    assert.equal(await page.locator("#editor-fen, [data-action='load-fen'], [data-action='copy-fen']").count(), 0,
      "the Board Editor contains no FEN import/copy controls");
    const searchesBeforeApply = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    await page.getByRole("button", { name: "Применить позицию и открыть анализ" }).click();
    await page.waitForFunction((count) => window.__fakeStockfish.workers.at(-1).go.length > count, searchesBeforeApply);
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length), searchesBeforeApply + 1,
      "Apply starts exactly one search");
    assert.equal(requests.length, requestCount, "applying a position still sends no Cloud request");
    assert.equal(await page.locator('.board-column .square[data-square="e4"] .piece').count(), 1,
      "the edited e4 pawn is applied to the analysis board");
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.at(-1)), "go depth 10");
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).commands.filter((command) => command.startsWith("position fen ")).at(-1)),
      "position fen rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
      "Apply submits the exact manually assembled FEN including its selected side to move");
    await page.screenshot({ path: resolve(screenshots, "quick-editor-desktop.png"), fullPage: true });
    await context.close();
  }

  // The Android window fits system bars; this mobile viewport simulates the
  // resulting content area and verifies the sticky editor controls remain hit-testable.
  {
    const { context, page } = await openPage({ width: 320, height: 700 }, { cloud: false, touch: true });
    await page.getByRole("button", { name: "Создать позицию" }).click();
    await page.getByRole("dialog").waitFor();
    await page.addStyleTag({ content: ".editor-screen{top:28px!important;height:calc(100dvh - 28px)!important}" });
    const screen = page.locator(".editor-screen");
    await screen.evaluate((node) => { node.scrollTop = node.scrollHeight; });
    await screen.evaluate((node) => { node.scrollTop = 0; });
    for (const selector of [".editor-topbar [aria-label='Назад']", ".editor-topbar .editor-apply-top"]) {
      const hit = await page.locator(selector).evaluate((node) => {
        const rect = node.getBoundingClientRect();
        const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return { visible: rect.top >= 28 && rect.bottom <= innerHeight, receivesPointer: Boolean(target && node.contains(target)) };
      });
      assert.equal(hit.visible, true, selector + " remains below the simulated system inset");
      assert.equal(hit.receivesPointer, true, selector + " is the element hit by a tap");
    }
    await page.locator(".editor-topbar [aria-label='Назад']").click();
    assert.equal(await page.getByRole("dialog").count(), 0, "Back closes the editor");
    await page.getByRole("button", { name: "Создать позицию" }).click();
    await page.getByRole("dialog").waitFor();
    await page.getByRole("button", { name: "Анализировать" }).click();
    assert.equal(await page.getByRole("dialog").count(), 0, "Analyze applies the editor position");
    await context.close();
  }

  // The browser updater offers a waiting worker but reloads only after the user accepts it.
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, { cloud: false, pwaUpdate: true });
    let mainNavigations = 0;
    page.on("framenavigated", (frame) => { if (frame === page.mainFrame()) mainNavigations += 1; });
    await page.locator(".app-update-notice").waitFor({ state: "visible" });
    assert.match(await page.locator(".app-update-notice").innerText(), /Обновить сейчас/);
    const navigationCountBeforeAccept = mainNavigations;
    const searchesBefore = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(mainNavigations, navigationCountBeforeAccept, "a detected PWA update does not reload during play");
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length), searchesBefore,
      "background update discovery does not restart the engine");
    await page.getByRole("button", { name: "Обновить сейчас" }).click();
    await page.waitForFunction(() => JSON.parse(sessionStorage.getItem("repsachess-test-activation-message") || "null")?.type === "REPSACHESS_ACTIVATE_UPDATE");
    await page.waitForFunction(() => window.__pwaActivationMessage === undefined && window.__fakeStockfish?.workers?.length > 0);
    assert.ok(mainNavigations > navigationCountBeforeAccept, "page reloads after the user accepts the update");
    const searchesAfter = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    assert.ok(searchesAfter > 0, "analysis starts normally after a confirmed PWA update");
    await context.close();
  }

  // The manual PWA check remains available and does not call the Android API or restart chess analysis.
  {
    const { context, page, updateRequests } = await openPage({ width: 1365, height: 768 }, { cloud: false });
    const updateButton = page.locator(".header-update-button");
    await updateButton.waitFor({ state: "visible" });
    assert.match(await updateButton.getAttribute("aria-label"), /установлена версия 0\.2\.28/i);
    assert.match((await updateButton.innerText()).trim(), /Проверить обновления|Повторить/);
    const searchesBefore = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    await updateButton.click();
    await page.waitForFunction(() => document.querySelector("#toast")?.classList.contains("visible"));
    const searchesAfter = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    assert.equal(searchesAfter, searchesBefore, "checking app updates leaves the Stockfish search alone");
    assert.equal(updateRequests.length, 0, "PWA update check uses Service Worker and does not call Android release API");
    await context.close();
  }

  // Android checks once after the first render, skips newer releases with no APK, and keeps manual recheck.
  {
    const { context, page, updateRequests } = await openPage({ width: 390, height: 844 }, { cloud: false, android: true,
      releases: [
        { tag_name: "v0.2.29", draft: false, prerelease: false, assets: [] },
        { tag_name: "v0.2.28", draft: false, prerelease: false, assets: [] },
        { tag_name: "v0.2.27", draft: false, prerelease: false,
          assets: [{ name: "repsachess-android.apk", state: "uploaded", browser_download_url: "https://github.com/repsaaa/repsachess-tal-style/releases/download/v0.2.27/repsachess-android.apk" }] }
      ] });
    const updateButton = page.locator(".header-update-button");
    assert.ok(await updateButton.isVisible(), "Android update button is visible in the top bar");
    await page.locator(".app-update-notice").waitFor({ state: "visible" });
    assert.equal(updateRequests.length, 1, "Android automatically checks exactly once after startup");
    assert.equal(await page.locator(".app-update-notice button").innerText(), "Скачать");
    assert.match(await page.locator(".app-update-notice").innerText(), /v0\.2\.27/);
    assert.equal(await updateButton.getAttribute("data-action"), "check-app-update", "manual update check remains in the header");
    const searchesBefore = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    await updateButton.click();
    await page.waitForFunction(() => document.querySelector("#toast")?.classList.contains("visible"));
    assert.equal(updateRequests.length, 2, "manual recheck performs a second request only after the user taps");
    assert.equal(updateRequests[0].method, "GET");
    const searchesAfter = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    assert.equal(searchesAfter, searchesBefore, "automatic and manual update checks leave the Stockfish search alone");
    await context.close();
  }

  for (const viewport of [{ width: 320, height: 700 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
    const { context, page } = await openPage(viewport, { cloud: false });
    const geometry = await page.evaluate(() => {
      const board = document.querySelector(".board-grid").getBoundingClientRect();
      return { board: [board.width, board.height], scrollWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth };
    });
    assert.ok(Math.abs(geometry.board[0] - geometry.board[1]) <= 1, "square board at " + viewport.width + "px");
    assert.ok(geometry.scrollWidth <= geometry.viewportWidth, "no horizontal overflow at " + viewport.width + "px");
    assert.ok(await page.locator(".header-update-button").isVisible(), "update button stays reachable at " + viewport.width + "px");
    if (viewport.width <= 820) {
      const updateWidth = await page.locator(".header-update-button").evaluate((node) => node.getBoundingClientRect().width);
      assert.ok(updateWidth >= 44, "mobile update target is at least 44px at " + viewport.width + "px");
    }
    await context.close();
  }
  console.log("Browser E2E passed: top-bar PWA/Android update actions, no update fetch on position analysis, no engine restart, Cloud disabled, coherent arrows/depths, hard Worker deadline, editor privacy, and responsive layouts.");
} finally {
  await browser.close();
  await server.close();
}
