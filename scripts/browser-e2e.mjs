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
      this.emit("info depth " + depth + " seldepth " + (depth + 1) + " multipv " + rank +
        " score cp " + cp + " wdl 400 400 200 pv " + this.moves()[rank - 1]);
    }
    emitSnapshot(depth, count = 10) { for (let rank = 1; rank <= count; rank += 1) this.emitLine(depth, rank); }
    finish(bestmove = this.moves()[0]) { this.emit("bestmove " + bestmove); }
    terminate() { this.terminated = true; }
  }
  window.__fakeStockfish = { workers };
  window.Worker = FakeWorker;
};

async function openPage(viewport = { width: 390, height: 844 }, { cloud = false, touch = false, cloudResponse, localSearch = true } = {}) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, serviceWorkers: "block" });
  const page = await context.newPage();
  const cloudRequests = [];
  await context.route("https://lichess.org/api/cloud-eval**", async (route) => {
    const url = new URL(route.request().url());
    cloudRequests.push(url.href);
    const response = cloudResponse ? await cloudResponse(url) : { status: 404, body: "{}" };
    await route.fulfill({ status: response.status, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" },
      body: JSON.stringify(response.body) });
  });
  await page.route(/stockfish-19-single\.wasm(?:\?.*)?$/, (route) => route.fulfill({ status: 200, contentType: "application/wasm", body: "" }));
  await page.addInitScript(({ cloud }) => {
    localStorage.setItem("repsachess.cloudEval.enabled", String(cloud));
  }, { cloud });
  await page.addInitScript(installFakeWorker);
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__fakeStockfish?.workers.length > 0 && document.querySelector("#eval-state"), null, { timeout: 10000 });
  if (localSearch) await page.waitForFunction(() => window.__fakeStockfish.workers.some((worker) => worker.go.length), null, { timeout: 10000 });
  return { context, page, cloudRequests };
}

try {
  // Default local search publishes only after all ten same-depth lines and bestmove.
  {
    const { context, page, cloudRequests } = await openPage();
    assert.equal(await page.locator("#analysis-status").count(), 0, "board has no technical depth/progress counter");
    const command = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go[0]);
    assert.equal(command, "go depth 5", "local search is one-shot at fixed depth five");
    await page.waitForTimeout(100);
    assert.equal(cloudRequests.length, 0, "Cloud Eval is disabled by default and makes no network request");
    await page.evaluate(() => {
      window.__fakeStockfish.workers.at(-1).emitSnapshot(5, 9);
    });
    await page.waitForTimeout(80);
    assert.equal(await page.locator("#best-move").innerText(), "—", "incomplete depth-five MultiPV does not publish");
    assert.equal(await page.locator(".move-arrow").count(), 0);
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.emitLine(5, 10);
      worker.finish();
    });
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent !== "—");
    assert.equal(await page.locator("#best-move").innerText(), "e4");
    assert.equal(await page.locator("#second-slot .recommendation-move").innerText(), "d4");
    assert.ok(await page.locator("#creative-slot .recommendation-move").count(), "safe alternative is selected from rank three onward");
    assert.equal(await page.locator("#eval-state").innerText(), "Итог Stockfish");
    assert.equal(await page.locator(".move-arrow.arrow-best").count(), 1);
    assert.equal(await page.locator(".move-arrow.arrow-second").count(), 1);
    assert.equal(await page.locator(".move-arrow.arrow-creative").count(), 1);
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
    await context.close();
  }

  // Touch input exercises manual movement and the automatic new-FEN search path.
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, { touch: true });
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
    const { context, page, cloudRequests: requests } = await openPage({ width: 390, height: 844 }, { cloud: true,
      localSearch: false,
      cloudResponse: (url) => ({ status: 200, body: {
        fen: url.searchParams.get("fen"), depth: 26, knodes: 1000, pvs: [
        { moves: "e2e4 e7e5", cp: 40 },
        { moves: "d2d4 d7d5", cp: 35 },
        { moves: "g1f3 d7d5", cp: 30 }
      ]
      } }) });
    await page.waitForFunction(() => document.querySelector("#eval-state")?.textContent === "Кэш Lichess");
    assert.equal(requests.length, 1, "one Cloud Eval request is made for the position");
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length), 0,
      "a complete safe cache result suppresses local search");
    assert.equal(await page.locator("#best-move").innerText(), "e4");
    assert.equal(await page.locator("#second-slot .recommendation-move").innerText(), "d4");
    assert.ok(await page.locator("#creative-slot .recommendation-move").count());
    assert.equal(await page.locator("#best-eval").innerText().then((text) => text.includes("Lichess Cloud Eval")), true);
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
    assert.equal(await page.locator("#best-move").innerText(), "—", "partial local PV pool is not published");
    await page.evaluate(() => { const worker = window.__fakeStockfish.workers.at(-1); worker.emitLine(5, 10); worker.finish(); });
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent === "e4");
    assert.equal(await page.locator("#eval-state").innerText(), "Итог Stockfish");
    assert.equal(requests.length, 1, "UCI updates do not repeat Cloud Eval");
    await context.close();
  }

  // Board editor uses local quick analysis only and does not send its draft FEN to Cloud Eval.
  {
    const { context, page, cloudRequests: requests } = await openPage({ width: 1365, height: 768 }, { cloud: true });
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length > 0);
    const requestCount = requests.length;
    await page.getByRole("button", { name: "Создать позицию" }).click();
    await page.getByRole("dialog").waitFor();
    await page.getByRole("button", { name: "Переместить" }).click();
    await page.locator('.editor-board [data-square="e2"]').click();
    await page.locator('.editor-board [data-square="e4"]').click();
    await page.waitForTimeout(350);
    assert.equal(requests.length, requestCount, "editor draft positions are never queried in Cloud Eval");
    await page.screenshot({ path: resolve(screenshots, "quick-editor-desktop.png"), fullPage: true });
    await context.close();
  }

  for (const viewport of [{ width: 320, height: 700 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
    const { context, page } = await openPage(viewport);
    const geometry = await page.evaluate(() => {
      const board = document.querySelector(".board-grid").getBoundingClientRect();
      return { board: [board.width, board.height], scrollWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth };
    });
    assert.ok(Math.abs(geometry.board[0] - geometry.board[1]) <= 1, "square board at " + viewport.width + "px");
    assert.ok(geometry.scrollWidth <= geometry.viewportWidth, "no horizontal overflow at " + viewport.width + "px");
    await context.close();
  }
  console.log("Browser E2E passed: fixed depth-5 publication, complete MultiPV, frozen results, cache hit/fallback, stale-FEN cancellation, editor privacy, and responsive layouts.");
} finally {
  await browser.close();
  await server.close();
}
