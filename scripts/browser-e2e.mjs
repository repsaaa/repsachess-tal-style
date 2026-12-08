import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview } from "vite";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const pages = process.argv.includes("--pages");
const basePath = pages ? "/repsachess-tal-style/" : "/";
const port = pages ? 4182 : 4181;
const server = await preview({ configFile: "vite.config.js", base: basePath,
  preview: { host: "127.0.0.1", port, strictPort: true } });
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
    emitLine(depth, rank, cp = 40 - rank * 2) {
      const move = this.depthMoves?.[depth]?.[rank - 1] || this.moves()[rank - 1];
      const reply = this.fen.split(" ")[1] === "b" ? "g1f3" : black[0];
      this.emit("info depth " + depth + " seldepth " + (depth + 1) + " multipv " + rank +
        " score cp " + cp + " wdl 400 400 200 pv " + move + " " + reply);
    }
    emitSnapshot(depth, count = 10) { for (let rank = 1; rank <= count; rank += 1) this.emitLine(depth, rank); }
    finish(bestmove = this.moves()[0]) { this.emit("bestmove " + bestmove); }
    terminate() { this.terminated = true; }
  }
  window.__fakeStockfish = { workers };
  window.Worker = FakeWorker;
};

async function openPage(viewport = { width: 390, height: 844 }, { cloud, touch = false, cloudResponse, localSearch = true, hardTimeoutTest = false } = {}) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, serviceWorkers: "block" });
  const page = await context.newPage();
  const cloudRequests = [];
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
  await page.addInitScript(installFakeWorker);
  // Do not wait for an intentionally delayed Cloud Eval route; tests need to
  // inject local PV lines while that request is still in flight.
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__fakeStockfish?.workers.length > 0 && document.querySelector("#eval-state"), null, { timeout: 10000 });
  if (localSearch) await page.waitForFunction(() => window.__fakeStockfish.workers.some((worker) => worker.go.length), null, { timeout: 10000 });
  return { context, page, cloudRequests };
}

try {
  // Default Cloud Eval runs without a settings visit; a miss immediately falls back to one local depth-five search.
  {
    const { context, page, cloudRequests } = await openPage();
    assert.equal(await page.evaluate(() => localStorage.getItem("repsachess.cloudEval.enabled")), null,
      "the default does not require a stored settings toggle");
    assert.equal(await page.locator("#analysis-status").count(), 0, "board has no technical depth/progress counter");
    const command = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go[0]);
    assert.equal(command, "go depth 5", "local search is one-shot at fixed depth five");
    await page.waitForTimeout(100);
    assert.equal(cloudRequests.length, 1, "the fixed position is queried once by default");
    assert.deepEqual(await page.evaluate((url) => [...new URL(url).searchParams.keys()].sort(), cloudRequests[0]),
      ["fen", "multiPv", "variant"], "request sends only the position and API parameters, without game history or personal data");
    await page.evaluate(() => {
      window.__fakeStockfish.workers.at(-1).emitLine(5, 1);
    });
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent === "e4");
    assert.equal(await page.locator(".move-arrow.arrow-best").count(), 1, "blue arrow appears as soon as the first legal line arrives");
    assert.equal(await page.locator(".move-arrow.arrow-second").count(), 0);
    assert.equal(await page.locator(".move-arrow.arrow-creative").count(), 0);
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(5, 2));
    await page.waitForFunction(() => document.querySelector("#second-slot .recommendation-move")?.textContent === "d4");
    assert.equal(await page.locator(".move-arrow.arrow-second").count(), 1, "gray arrow appears with the second legal line");
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitSnapshot(5, 9));
    await page.waitForFunction(() => document.querySelector("#creative-slot .recommendation-move")?.textContent);
    assert.equal(await page.locator(".move-arrow.arrow-creative").count(), 1, "purple arrow appears only after a safe rank-three-or-lower candidate arrives");
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.emitLine(5, 10);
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
    assert.equal(await page.locator("#cloud-eval-enabled").isChecked(), true,
      "automatic Cloud Eval is visibly enabled by default in settings");
    await page.getByRole("button", { name: "Закрыть" }).click();
    assert.deepEqual(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go), ["go depth 5"],
      "viewing and closing settings does not restart the one-shot search");
    const frozen = await page.locator(".recommendation-card").innerText();
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.emitSnapshot(8, 10); worker.finish("d2d4");
    });
    await page.waitForTimeout(50);
    assert.equal(await page.locator(".recommendation-card").innerText(), frozen, "the published result is frozen");
    assert.deepEqual(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go), ["go depth 5"], "no deeper search follows publication");
    await page.screenshot({ path: resolve(screenshots, pages ? "quick-pages-mobile.png" : "quick-mobile.png"), fullPage: true });

    // A changed FEN cancels the old request and clears arrows before a new search.
    await page.locator('.board-grid [data-square="e2"]').click();
    await page.locator('.board-grid [data-square="e4"]').click();
    assert.equal(await page.locator(".move-arrow").count(), 0, "old arrows clear immediately after position change");
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length >= 2);
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.at(-1)), "go depth 5");
    assert.equal(await page.locator("#best-move").innerText(), "—", "old-position result cannot update the new FEN");
    await page.evaluate(() => { const worker = window.__fakeStockfish.workers.at(-1); worker.emitSnapshot(5, 10); worker.finish(); });
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent === "d5");
    assert.equal(await page.locator("#eval-value").innerText(), "−0.38",
      "black-to-move engine scores are displayed in White's perspective");
    const evalHeight = await page.locator(".eval-white-fill").evaluate((element) => element.style.height);
    await page.locator("[data-action='flip']").first().click();
    assert.equal(await page.locator("#eval-value").innerText(), "−0.38", "flipping does not change the score sign");
    assert.equal(await page.locator(".eval-white-fill").evaluate((element) => element.style.height), evalHeight,
      "flipping changes only the physical scale orientation");
    await context.close();
  }

  // Explicitly disabling the optional cache remains supported and runs Stockfish directly.
  {
    const { context, page, cloudRequests } = await openPage({ width: 390, height: 844 }, { cloud: false });
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go[0]), "go depth 5");
    await page.waitForTimeout(80);
    assert.equal(cloudRequests.length, 0, "an explicit opt-out makes no Cloud Eval request");
    await context.close();
  }

  // Local Stockfish starts before the delayed Cloud Eval reply and owns the first published line.
  {
    const { context, page, cloudRequests } = await openPage({ width: 390, height: 844 }, { cloud: true,
      cloudResponse: (url) => ({ delayMs: 1500, status: 200, body: { fen: url.searchParams.get("fen"), depth: 30, pvs: [
        { moves: "e2e4 e7e5", cp: 40, wdl: [400, 400, 200] },
        { moves: "d2d4 d7d5", cp: 35, wdl: [400, 400, 200] },
        { moves: "g1f3 d7d5", cp: 30, wdl: [400, 400, 200] }
      ] } }) });
    const worker = await page.evaluateHandle(() => window.__fakeStockfish.workers.at(-1));
    await page.evaluate(() => {
      const current = window.__fakeStockfish.workers.at(-1);
      current.emitLine(5, 1); current.emitLine(5, 2); current.emitLine(5, 3);
    });
    const localPublished = await page.waitForFunction(() => document.querySelector("#best-eval")?.textContent.includes("Stockfish"), null, { timeout: 5000 })
      .then(() => true).catch(() => false);
    if (!localPublished) console.log("Delayed Cloud race diagnostics: " + JSON.stringify(await page.evaluate(() => ({
      source: document.querySelector("#best-eval")?.textContent,
      state: document.querySelector("#eval-state")?.textContent,
      moves: ["#best-move", "#second-slot .recommendation-move", "#creative-slot .recommendation-move"].map((selector) => document.querySelector(selector)?.textContent),
      worker: { go: window.__fakeStockfish.workers.at(-1)?.go, commands: window.__fakeStockfish.workers.at(-1)?.commands, terminated: window.__fakeStockfish.workers.at(-1)?.terminated },
      toast: document.querySelector(".toast.visible")?.textContent
    }))));
    assert.equal(localPublished, true, "local lines should publish before the deliberately delayed Cloud Eval hit");
    await page.waitForFunction(() => document.querySelector("#creative-slot .recommendation-move")?.textContent);
    const localMoves = await page.locator("#best-move, #second-slot .recommendation-move, #creative-slot .recommendation-move").allTextContents();
    assert.deepEqual(localMoves, ["e4", "d4", "Nf3"]);
    await page.waitForTimeout(1600);
    assert.equal(cloudRequests.length, 1, "the Cloud request runs concurrently and only once for this FEN");
    assert.deepEqual(await page.locator("#best-move, #second-slot .recommendation-move, #creative-slot .recommendation-move").allTextContents(), localMoves,
      "a valid Cloud result arriving after the first local line cannot replace displayed recommendations");
    assert.match(await page.locator("#best-eval").innerText(), /Stockfish/);
    assert.deepEqual(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go), ["go depth 5"],
      "late Cloud completion does not restart or duplicate local search");
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).commands.includes("stop")), false,
      "late Cloud completion does not cancel the already-published local analysis");
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).finish());
    await worker.dispose();
    await context.close();
  }

  // If a valid cache arrives before the first local PV, it may replace the display and stop that one local search.
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, { cloud: true,
      cloudResponse: (url) => ({ delayMs: 500, status: 200, body: { fen: url.searchParams.get("fen"), depth: 30, pvs: [
        { moves: "e2e4 e7e5", cp: 40, wdl: [400, 400, 200] },
        { moves: "d2d4 d7d5", cp: 35, wdl: [400, 400, 200] },
        { moves: "g1f3 d7d5", cp: 30, wdl: [400, 400, 200] }
      ] } }) });
    const worker = await page.evaluateHandle(() => window.__fakeStockfish.workers.at(-1));
    await page.waitForFunction(() => document.querySelector("#best-eval")?.textContent.includes("Lichess Cloud Eval"));
    assert.deepEqual(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go), ["go depth 5"],
      "local depth-five search is dispatched in parallel before Cloud wins");
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).commands.includes("stop")), true,
      "an accepted full Cloud result stops the still-unpublished local search");
    assert.equal(await page.locator("#best-move").innerText(), "e4");
    await worker.dispose();
    await context.close();
  }

  // A complete Cloud set may win only before any local Stockfish line is published.
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, { cloud: true, localSearch: false,
      cloudResponse: (url) => ({ status: 200, body: { fen: url.searchParams.get("fen"), depth: 30, pvs: [
        { moves: "e2e4 e7e5", cp: 40, wdl: [400, 400, 200] },
        { moves: "d2d4 d7d5", cp: 35, wdl: [400, 400, 200] },
        { moves: "g1f3 d7d5", cp: 30, wdl: [400, 400, 200] }
      ] } }) });
    await page.waitForFunction(() => document.querySelector("#best-eval")?.textContent.includes("Lichess Cloud Eval"));
    assert.equal(await page.locator("#best-move").innerText(), "e4");
    assert.ok(await page.locator(".move-arrow.arrow-best").count());
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.length), 1,
      "the local Stockfish worker starts concurrently even when the valid cache wins");
    const localSearches = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    assert.ok(localSearches <= 1, "a cache win never starts duplicate local searches");
    if (localSearches === 1) assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).commands.includes("stop")), true,
      "a winning complete cache stops an already-dispatched local search");
    await page.waitForTimeout(50);
    assert.match(await page.locator("#eval-state").innerText(), /WDL/);
    await context.close();
  }

  // Touch input exercises manual movement and the automatic new-FEN search path.
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, { cloud: false, touch: true });
    const before = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    await page.locator('.board-grid [data-square="e2"]').tap();
    await page.locator('.board-grid [data-square="e4"]').tap();
    await page.waitForFunction(() => document.querySelector('.board-grid [data-square="e4"] img.piece-svg'));
    await page.waitForFunction((count) => window.__fakeStockfish.workers.at(-1).go.length > count, before);
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.at(-1)), "go depth 5");
    await page.screenshot({ path: resolve(screenshots, "quick-mobile-touch.png"), fullPage: true });
    await context.close();
  }

  // A complete Cloud Eval set can be final; a short/unsafe cache falls back to local depth five.
  {
    const { context, page, cloudRequests: requests } = await openPage({ width: 390, height: 844 }, {
      localSearch: false,
      cloudResponse: (url) => ({ status: 200, body: {
        fen: url.searchParams.get("fen"), depth: 26, knodes: 1000, pvs: [
        { moves: "e2e4 e7e5", cp: 40 },
        { moves: "d2d4 d7d5", cp: 35 },
        { moves: "g1f3 d7d5", cp: 30 }
      ]
      } }) });
    await page.waitForFunction(() => document.querySelector("#best-eval")?.textContent.includes("Lichess Cloud Eval"));
    assert.equal(requests.length, 1, "one Cloud Eval request is made for the position");
    const cacheWinnerSearches = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    assert.ok(cacheWinnerSearches <= 1, "Cloud and local start concurrently without duplicate searches");
    if (cacheWinnerSearches === 1) assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).commands.includes("stop")), true,
      "a complete safe cache result stops a local search that already reached go");
    assert.equal(await page.locator("#best-move").innerText(), "e4");
    assert.equal(await page.locator("#second-slot .recommendation-move").innerText(), "d4");
    assert.ok(await page.locator("#creative-slot .recommendation-move").count());
    assert.equal(await page.locator("#best-line").innerText(), "e4 e5");
    assert.equal(await page.locator("#second-slot .recommendation-line").innerText(), "d4 d5");
    assert.ok((await page.locator(".evaluation-bar").getAttribute("aria-label")).includes("WDL недоступен"),
      "missing cache WDL is marked neutral without distorting cp score");
    assert.equal(await page.locator("#best-eval").innerText().then((text) => text.includes("Lichess Cloud Eval")), true);
    const priorGoCount = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    await page.getByRole("button", { name: "Создать позицию" }).click();
    await page.getByRole("dialog").waitFor();
    await page.waitForFunction((count) => window.__fakeStockfish.workers.at(-1).go.length > count, priorGoCount);
    assert.equal(requests.length, 1, "opening the editor does not reuse Cloud Eval as its draft preview or send another request");
    await page.evaluate(() => { const worker = window.__fakeStockfish.workers.at(-1); worker.emitSnapshot(5, 10); worker.finish(); });
    await page.waitForFunction(() => document.querySelector("#editor-best-line")?.textContent.trim() === "e4 d5");
    assert.equal(await page.locator("#editor-best-line").innerText(), "e4 d5");
    await context.close();
  }

  // One valid or partial cloud line cannot be promoted; fallback waits for full depth-five MultiPV.
  {
    const { context, page, cloudRequests: requests } = await openPage({ width: 390, height: 844 }, { cloud: true,
      cloudResponse: (url) => ({ status: 200, body: { fen: url.searchParams.get("fen"), depth: 24,
        pvs: [{ moves: "e2e4 e7e5", cp: 40 }, { moves: "d2d4 d7d5", cp: 35 }] } }) });
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length > 0);
    assert.equal(requests.length, 1);
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.at(-1)), "go depth 5");
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitSnapshot(5, 9));
    await page.waitForTimeout(50);
    assert.equal(await page.locator("#best-move").innerText(), "e4", "the first coherent local line appears before all requested PV rows arrive");
    assert.equal(await page.locator("#second-slot .recommendation-move").innerText(), "d4",
      "the second arrow appears as soon as the coherent prefix contains rank two");
    assert.ok(await page.locator("#creative-slot .recommendation-move").count(),
      "the purple arrow appears only after a safe rank-three-or-lower candidate arrives");
    assert.match(await page.locator("#eval-state").innerText(), /Предварительно/,
      "streamed lines are visibly provisional until bestmove finalizes depth five");
    await page.evaluate(() => { const worker = window.__fakeStockfish.workers.at(-1); worker.emitLine(5, 10); worker.finish(); });
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent === "e4");
    assert.equal(await page.locator("#eval-state").innerText(), "WDL · Stockfish");
    assert.equal(requests.length, 1, "UCI updates do not repeat Cloud Eval");
    await context.close();
  }

  // Local arrows appear rank by rank from real Stockfish info rows, then freeze after depth five.
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, { cloud: false, localSearch: false });
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length > 0);
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(5, 1));
    await page.waitForFunction(() => document.querySelector(".move-arrow.arrow-best"));
    assert.equal(await page.locator(".move-arrow.arrow-second").count(), 0);
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(5, 2));
    await page.waitForFunction(() => document.querySelector(".move-arrow.arrow-second"));
    assert.equal(await page.locator(".move-arrow.arrow-creative").count(), 0);
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(5, 3));
    await page.waitForFunction(() => document.querySelector(".move-arrow.arrow-creative"));
    assert.match(await page.locator("#eval-state").innerText(), /Предварительно/);
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).finish());
    await page.waitForFunction(() => !document.querySelector("#eval-state")?.textContent.includes("Предварительно"));
    const finalMoves = await page.locator("#best-move, #second-slot .recommendation-move, #creative-slot .recommendation-move").allTextContents();
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(5, 4));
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
      worker.emitLine(4, 1); worker.emitLine(4, 2); worker.emitLine(4, 3);
      worker.depthMoves = { 5: ["c2c4", "b1c3", "g2g3"] };
      worker.emitLine(5, 1); worker.emitLine(5, 2);
    });
    await page.waitForFunction(() => document.querySelector(".move-arrow.arrow-creative"));
    assert.deepEqual(await page.locator("#best-move, #second-slot .recommendation-move, #creative-slot .recommendation-move").allTextContents(), ["e4", "d4", "Nf3"],
      "incomplete depth-five rows do not replace the complete depth-four arrow set");
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(5, 3));
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent === "c4");
    assert.deepEqual(await page.locator("#best-move, #second-slot .recommendation-move, #creative-slot .recommendation-move").allTextContents(), ["c4", "Nc3", "g3"]);
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).finish("c2c4"));
    await page.waitForFunction(() => !document.querySelector("#eval-state")?.textContent.includes("Предварительно"));
    await context.close();
  }

  // A Worker that keeps emitting info but never emits bestmove is stopped by the absolute wall-clock deadline.
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, { cloud: false, localSearch: false, hardTimeoutTest: true });
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length > 0);
    const interval = await page.evaluate(() => setInterval(() => {
      window.__fakeStockfish.workers.at(-1)?.emitLine(1, 1);
    }, 15));
    await page.waitForFunction(() => document.querySelector(".toast.visible")?.textContent.includes("жёсткий предел времени поиска"), null, { timeout: 3000 });
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).terminated), true,
      "continuous info traffic cannot extend the hard search deadline");
    await page.evaluate((id) => clearInterval(id), interval);
    await context.close();
  }

  // Network denial or HTTP 429 does not block the local Full-engine fallback.
  for (const cloudResponse of [
    () => ({ abort: "internetdisconnected" }),
    () => ({ status: 429, body: "{}" })
  ]) {
    const { context, page } = await openPage({ width: 390, height: 844 }, { cloudResponse });
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length > 0);
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.at(-1)), "go depth 5");
    await context.close();
  }

  // A timed-out Cloud Eval request also falls back to local Stockfish without blocking the page.
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, {
      cloudResponse: () => ({ delayMs: 2800, status: 404, body: "{}" })
    });
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length > 0);
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.at(-1)), "go depth 5");
    await context.close();
  }

  // Board editor uses local quick analysis only and does not send its draft FEN to Cloud Eval.
  {
    const { context, page, cloudRequests: requests } = await openPage({ width: 1365, height: 768 }, { cloud: true });
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length > 0);
    const requestCount = requests.length;
    const priorSearches = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    await page.getByRole("button", { name: "Создать позицию" }).click();
    await page.getByRole("dialog").waitFor();
    await page.waitForFunction((count) => window.__fakeStockfish.workers.at(-1).go.length > count, priorSearches);
    await page.evaluate(() => { const worker = window.__fakeStockfish.workers.at(-1); worker.emitSnapshot(5, 10); worker.finish(); });
    await page.waitForFunction(() => document.querySelector("#editor-best-move")?.textContent === "e4");
    assert.equal(await page.locator("#editor-second-slot .recommendation-line").innerText(), "d4 d5",
      "editor preview shows the local second recommendation's SAN line");
    assert.ok(await page.locator("#editor-creative-slot .recommendation-line").count(),
      "editor preview shows the local creative continuation");
    assert.equal(requests.length, requestCount, "opening the editor analyzes locally without requesting the committed position again");
    await page.getByRole("button", { name: "Переместить" }).click();
    await page.locator('.editor-board [data-square="e2"]').click();
    await page.locator('.editor-board [data-square="e4"]').click();
    await page.waitForTimeout(350);
    assert.equal(requests.length, requestCount, "editor draft positions are never queried in Cloud Eval");
    const expectedAppliedFen = await page.locator("#editor-fen").inputValue();
    const searchesBeforeApply = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    await page.getByRole("button", { name: "Применить позицию и открыть анализ" }).click();
    await page.waitForFunction((count) => window.__fakeStockfish.workers.at(-1).go.length > count, searchesBeforeApply);
    assert.equal(requests.length, requestCount + 1, "applying the position enters the regular automatic Cloud Eval path");
    assert.equal(new URL(requests.at(-1)).searchParams.get("fen"), expectedAppliedFen,
      "the applied canonical position, not an earlier board FEN, is queried");
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.at(-1)), "go depth 5");
    await page.screenshot({ path: resolve(screenshots, "quick-editor-desktop.png"), fullPage: true });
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
    await context.close();
  }
  console.log("Browser E2E passed: parallel Cloud/local winner races, sequential PV arrows, coherent depth transitions, hard stalled-Worker deadline, depth-five freeze, fallback, stale-FEN cancellation, editor privacy, and responsive layouts.");
} finally {
  await browser.close();
  await server.close();
}
