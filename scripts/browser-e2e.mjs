import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview } from "vite";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const pages = process.argv.includes("--pages");
const basePath = pages ? "/repsachess-tal-style/" : "/";
const port = pages ? 4182 : 4181;
const server = await preview({
  configFile: "vite.config.js",
  base: basePath,
  preview: { host: "127.0.0.1", port, strictPort: true }
});
const address = server.httpServer.address();
const baseUrl = "http://127.0.0.1:" + address.port + basePath;
const executablePath = process.env.REPSACHESS_CHROME || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const browser = await chromium.launch({ headless: true, executablePath });
const screenshotDir = resolve("review", "screenshots");
await mkdir(screenshotDir, { recursive: true });

const initFakeWorker = () => {
  const starts = ["e2e4", "d2d4", "g1f3", "c2c4", "b1c3", "g2g3", "e2e3", "d2d3", "b2b3", "g2g4"];
  const instances = [];
  class FakeWorker {
    constructor(url) {
      this.url = String(url);
      this.onmessage = null;
      this.onerror = null;
      this.fen = "";
      this.go = [];
      this.terminated = false;
      instances.push(this);
      queueMicrotask(() => this.emit("option name Hash type spin default 16 min 1 max 33554432"));
      queueMicrotask(() => this.emit("option name Threads type spin default 1 min 1 max 1024"));
      queueMicrotask(() => this.emit("option name MultiPV type spin default 1 min 1 max 500"));
      queueMicrotask(() => this.emit("option name UCI_ShowWDL type check default false"));
      queueMicrotask(() => this.emit("uciok"));
    }
    emit(data) { this.onmessage?.({ data }); }
    postMessage(message) {
      if (typeof message !== "string") return;
      if (message === "isready") { queueMicrotask(() => this.emit("readyok")); return; }
      if (message.startsWith("position fen ")) { this.fen = message.slice("position fen ".length); return; }
      if (message.startsWith("go depth ")) { this.go.push(message); return; }
      if (message === "stop") { queueMicrotask(() => this.emit("bestmove (none)")); return; }
    }
    terminate() { this.terminated = true; }
    emitSnapshot(depth, count = 10) {
      const worker = this;
      const moves = this.fen.split(" ")[1] === "b"
        ? ["d7d5", "e7e5", "c7c5", "g8f6", "b8c6", "d7d6", "g7g6", "b7b6", "a7a6", "h7h6"]
        : starts;
      const pvLines = moves.slice(0, count);
      pvLines.forEach((pv, index) => {
        const score = index === 0 ? 28 : index === 1 ? 25 : 20 - index;
        worker.emit("info depth " + depth + " seldepth " + (depth + 4) + " multipv " + (index + 1) +
          " score cp " + score + " wdl 390 390 220 pv " + pv);
      });
    }
    emitLine(depth, multipv, score = multipv === 1 ? 28 : multipv === 2 ? 25 : 20 - multipv) {
      const moves = this.fen.split(" ")[1] === "b"
        ? ["d7d5", "e7e5", "c7c5", "g8f6", "b8c6", "d7d6", "g7g6", "b7b6", "a7a6", "h7h6"]
        : starts;
      const move = moves[multipv - 1];
      this.emit("info depth " + depth + " seldepth " + (depth + 4) + " multipv " + multipv +
        " score cp " + score + " wdl 390 390 220 pv " + move);
    }
    finish(bestmove = "e2e4") { this.emit("bestmove " + bestmove + " ponder d7d5"); }
  }
  Object.defineProperty(window, "__fakeStockfish", {
    configurable: false,
    value: { Worker: FakeWorker, workers: instances }
  });
  window.Worker = FakeWorker;
};

async function newPage(viewport, { touch = false, serviceWorkers = "allow" } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch, serviceWorkers });
  const page = await context.newPage();
  // The E2E worker is deterministic and does not instantiate WASM; avoid
  // downloading the production 95 MiB binary in every fake-engine browser.
  await page.route(/stockfish-19-single\.wasm(?:\?.*)?$/, (route) => route.fulfill({
    status: 200,
    contentType: "application/wasm",
    body: ""
  }));
  await page.addInitScript(initFakeWorker);
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.locator("#analysis-status").waitFor({ timeout: 10000 });
  await page.waitForFunction(() => window.__fakeStockfish?.workers.some((worker) => worker.go.length), null, { timeout: 10000 });
  return { context, page };
}

async function completeSnapshot(page, depth) {
  await page.evaluate((value) => window.__fakeStockfish.workers.at(-1).emitSnapshot(value, 10), depth);
  await page.waitForFunction((value) => document.querySelector("#analysis-status")?.textContent.includes("линии " + value + " ply"), depth);
}

async function assertArrowMatchesMove(page, selector, uci, flipped = false) {
  const actual = await page.locator(selector).first().evaluate((line) => [
    Number(line.getAttribute("x1")), Number(line.getAttribute("y1")),
    Number(line.getAttribute("x2")), Number(line.getAttribute("y2"))
  ]);
  const center = (square) => {
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]) - 1;
    return flipped ? [7 - file + .5, rank + .5] : [file + .5, 7 - rank + .5];
  };
  const from = center(uci.slice(0, 2));
  const to = center(uci.slice(2, 4));
  const startTrim = Math.hypot(actual[0] - from[0], actual[1] - from[1]);
  const endTrim = Math.hypot(actual[2] - to[0], actual[3] - to[1]);
  assert.ok(Math.abs(startTrim - .16) < .02, selector + " starts at " + uci.slice(0, 2));
  assert.ok(Math.abs(endTrim - .20) < .02, selector + " points to " + uci.slice(2, 4));
}

try {
  // Verify that all twelve licensed local Cburnett SVGs load in the actual browser.
  {
    const { context, page } = await newPage({ width: 390, height: 844 });
    await page.waitForFunction(() => {
      const pieces = [...document.querySelectorAll(".board-grid > .square img.piece-svg")];
      return pieces.length === 32 && pieces.every((piece) => piece.complete);
    });
    const pieceAssets = await page.locator(".board-grid > .square img.piece-svg").evaluateAll((pieces) => ({
      files: [...new Set(pieces.map((piece) => new URL(piece.src).pathname.split("/").at(-1)))].sort(),
      bounds: pieces.map((piece) => {
        const box = piece.getBoundingClientRect();
        return [box.width, box.height, piece.naturalWidth, piece.naturalHeight];
      })
    }));
    assert.equal(pieceAssets.files.length, 12, "the board loads all 12 distinct Cburnett figures");
    assert.ok(pieceAssets.files.includes("wN.svg") && pieceAssets.files.includes("bN.svg"), "both horse silhouettes are present");
    assert.ok(pieceAssets.bounds.every(([width, height, naturalWidth, naturalHeight]) => width > 0 && height > 0 && Math.abs(width - height) <= 1 && naturalWidth > 0 && naturalHeight > 0),
      "all piece SVGs load with visible square bounds");
    await page.locator(".engine-waiting").waitFor();
    assert.match(await page.locator("#analysis-status").innerText(), /начальный расчёт|загрузка stockfish/i,
      "the app explains why the first recommendations have not arrived yet");
    const geometry = await page.evaluate(() => {
      const board = document.querySelector(".board-frame").getBoundingClientRect();
      const grid = document.querySelector(".board-grid").getBoundingClientRect();
      return { board: [board.width, board.height], grid: [grid.width, grid.height], document: [document.documentElement.scrollWidth, document.documentElement.scrollHeight] };
    });
    assert.ok(Math.abs(geometry.grid[0] - geometry.grid[1]) <= 1, "mobile board stays square");
    assert.ok(geometry.document[0] <= 390, "mobile has no horizontal overflow");
    await page.screenshot({ path: resolve(screenshotDir, "analysis-mobile-390x844.png"), fullPage: true });

    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(8, 1));
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent === "e4");
    assert.match(await page.locator("#analysis-status").innerText(), /линии 8 ply/i);
    assert.equal(await page.locator("#second-slot").innerText(), "", "second recommendation waits for its own line");
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(8, 1, -40));
    await page.waitForTimeout(100);
    assert.equal(await page.locator("#best-move").innerText(), "e4", "repeated same-depth MPV 1 cannot rewrite the published move");
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(8, 2));
    await page.getByText("Второй ход", { exact: true }).waitFor();
    assert.equal(await page.locator("#second-slot .recommendation-move").innerText(), "d4");
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(8, 3));
    await page.getByText("Творческий ход", { exact: true }).waitFor();
    assert.equal(await page.locator("#creative-slot .recommendation-move").innerText(), "Nf3");
    for (let rank = 4; rank <= 10; rank += 1) {
      await page.evaluate((index) => window.__fakeStockfish.workers.at(-1).emitLine(8, index), rank);
    }
    await page.waitForFunction(() => document.querySelector("#creative-slot .recommendation-move")?.textContent === "g4");
    for (let repeat = 0; repeat < 100; repeat += 1) {
      await page.evaluate((index) => window.__fakeStockfish.workers.at(-1).emitLine(8, index, 100), repeat % 10 + 1);
    }
    await page.waitForTimeout(100);
    assert.equal(await page.locator("#best-move").innerText(), "e4", "repeated same-depth lines cannot change blue recommendation");
    assert.equal(await page.locator("#creative-slot .recommendation-move").innerText(), "g4", "completed pool refinement remains frozen within this depth");
    await assertArrowMatchesMove(page, ".arrow-best", "e2e4");
    await assertArrowMatchesMove(page, ".arrow-second", "d2d4");
    await assertArrowMatchesMove(page, ".arrow-creative", "g2g4");
    const secondArrowStyle = await page.locator(".move-arrow.arrow-second").first().evaluate((el) => ({
      stroke: getComputedStyle(el).stroke,
      dash: getComputedStyle(el).strokeDasharray,
      marker: el.getAttribute("marker-end")
    }));
    assert.equal(secondArrowStyle.stroke, "rgb(196, 203, 208)", "second-best Stockfish move uses the gray arrow color");
    assert.equal(secondArrowStyle.dash, "none", "second-best arrow is solid and visually distinct");
    assert.match(secondArrowStyle.marker, /arrow-gray/, "second-best arrow has the matching gray arrowhead");
    const creativeArrowStyle = await page.locator(".move-arrow.arrow-creative").first().evaluate((el) => ({
      stroke: getComputedStyle(el).stroke,
      dash: getComputedStyle(el).strokeDasharray,
      marker: el.getAttribute("marker-end")
    }));
    assert.equal(creativeArrowStyle.stroke, "rgb(180, 135, 255)", "creative arrow uses the purple recommendation color");
    assert.equal(creativeArrowStyle.dash, "none", "creative arrow is continuous, not dashed");
    assert.match(creativeArrowStyle.marker, /arrow-violet/, "creative arrow has the purple arrowhead");
    const recommendationsText = await page.locator(".recommendation-card").innerText();
    assert.doesNotMatch(recommendationsText, /жертва в PV|подготовка линии|№10/i, "cards show moves and real engine scores without motif or internal-rank labels");
    const baseline = await page.evaluate(() => ({
      depth: document.querySelector("#analysis-status").textContent,
      best: document.querySelector("#best-move").textContent,
      score: document.querySelector("#eval-value").textContent,
      bar: document.querySelector(".eval-white-fill").style.height,
      arrows: [...document.querySelectorAll(".move-arrow")].map((line) => [line.getAttribute("class"), line.getAttribute("x1"), line.getAttribute("y1")])
    }));
    assert.match(baseline.depth, /линии 8 ply/i);
    assert.equal(baseline.best, "e4");
    assert.ok(baseline.arrows.some(([name]) => name.includes("arrow-best")));
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitSnapshot(8, 1));
    await page.waitForTimeout(100);
    const afterPartial = await page.evaluate(() => ({
      best: document.querySelector("#best-move").textContent,
      score: document.querySelector("#eval-value").textContent,
      bar: document.querySelector(".eval-white-fill").style.height,
      arrows: [...document.querySelectorAll(".move-arrow")].map((line) => [line.getAttribute("class"), line.getAttribute("x1"), line.getAttribute("y1")])
    }));
    assert.deepEqual(afterPartial, { best: baseline.best, score: baseline.score, bar: baseline.bar, arrows: baseline.arrows }, "partial MultiPV keeps the last coherent snapshot");

    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(9, 1));
    await page.waitForFunction(() => document.querySelector("#analysis-status")?.textContent.includes("поиск 9/40"));
    assert.equal(await page.locator("#second-slot .recommendation-move").innerText(), "d4",
      "the last coherent recommendation set remains visible while a deeper MultiPV is incomplete");
    assert.equal(await page.locator(".move-arrow.arrow-second").count(), 1,
      "a partial deeper stage does not make the gray arrow disappear");
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.emitLine(9, 2);
      worker.emitLine(9, 3);
    });
    await page.waitForFunction(() => document.querySelector("#analysis-status")?.textContent.includes("линии 9 ply"));
    assert.equal(await page.locator("#second-slot .recommendation-move").innerText(), "d4");
    assert.equal(await page.locator("#creative-slot .recommendation-move").innerText(), "Nf3");

    const beforeFlip = await page.locator(".move-arrow.arrow-best").first().evaluate((el) => [el.getAttribute("x1"), el.getAttribute("y1"), el.getAttribute("x2"), el.getAttribute("y2")]);
    await page.getByRole("button", { name: "Перевернуть доску" }).click();
    const afterFlip = await page.locator(".move-arrow.arrow-best").first().evaluate((el) => [el.getAttribute("x1"), el.getAttribute("y1"), el.getAttribute("x2"), el.getAttribute("y2")]);
    assert.notDeepEqual(afterFlip, beforeFlip, "flipping maps arrow endpoints to the reversed board");
    await assertArrowMatchesMove(page, ".arrow-best", "e2e4", true);

    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitSnapshot(40, 10));
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).finish("e2e4"));
    await page.waitForFunction(() => document.querySelector("#analysis-status")?.textContent.includes("Готово · 40 ply · стрелки зафиксированы"));
    assert.match(await page.locator("#analysis-status").innerText(), /Готово · 40 ply · стрелки зафиксированы/);
    const frozenRecommendations = await page.evaluate(() => ({
      best: document.querySelector("#best-move").textContent,
      second: document.querySelector("#second-slot").textContent,
      creative: document.querySelector("#creative-slot").textContent,
      arrows: [...document.querySelectorAll(".move-arrow")].map((line) => [line.getAttribute("class"), line.getAttribute("x1"), line.getAttribute("y1"), line.getAttribute("x2"), line.getAttribute("y2")])
    }));
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.emitSnapshot(41, 10);
      worker.emitLine(42, 1, -120);
      worker.finish("d2d4");
    });
    await page.waitForTimeout(100);
    const afterFinalUpdates = await page.evaluate(() => ({
      best: document.querySelector("#best-move").textContent,
      second: document.querySelector("#second-slot").textContent,
      creative: document.querySelector("#creative-slot").textContent,
      arrows: [...document.querySelectorAll(".move-arrow")].map((line) => [line.getAttribute("class"), line.getAttribute("x1"), line.getAttribute("y1"), line.getAttribute("x2"), line.getAttribute("y2")])
    }));
    assert.deepEqual(afterFinalUpdates, frozenRecommendations, "moves and all arrows stay frozen after target depth is finalized");
    await page.screenshot({ path: resolve(screenshotDir, "analysis-mobile-390x844-final.png"), fullPage: true });

    assert.equal(await page.getByRole("button", { name: "Повторить анализ" }).count(), 0,
      "completed positions do not show a redundant manual reanalysis button");

    const activeSearch = await page.evaluate(() => ({
      count: window.__fakeStockfish.workers.length,
      go: window.__fakeStockfish.workers.at(-1).go.length
    }));
    await page.locator('.board-grid [data-square="e2"]').click();
    await page.locator('.board-grid [data-square="e4"]').click();
    assert.equal(await page.locator(".move-arrow").count(), 0, "changing position immediately removes stale arrows");
    await page.waitForFunction((previous) => {
      const workers = window.__fakeStockfish.workers;
      return workers.length > previous.count || workers.at(-1).go.length > previous.go;
    }, activeSearch);
    assert.equal(await page.locator("#best-move").innerText(), "—", "new position shows no stale prior-position recommendation before its first line");
    await context.close();
  }

  // Mouse interaction and desktop layout, including the independent editor.
  {
    const { context, page } = await newPage({ width: 1365, height: 768 });
    const geometry = await page.evaluate(() => {
      const grid = document.querySelector(".board-grid").getBoundingClientRect();
      return { size: [grid.width, grid.height], viewport: [innerWidth, innerHeight], document: [document.documentElement.scrollWidth, document.documentElement.scrollHeight] };
    });
    assert.ok(Math.abs(geometry.size[0] - geometry.size[1]) <= 1, "desktop board stays square");
    assert.ok(geometry.size[0] <= 600, "desktop board fits within its column");
    await page.screenshot({ path: resolve(screenshotDir, "analysis-desktop-1365x768.png"), fullPage: true });
    await page.getByRole("button", { name: "Создать позицию" }).click();
    await page.getByRole("dialog").waitFor();
    const before = await page.locator(".editor-board").locator(".square").count();
    assert.equal(before, 64);
    await page.screenshot({ path: resolve(screenshotDir, "editor-desktop-1365x768.png"), fullPage: true });
    await page.getByRole("button", { name: "Переместить" }).click();
    await page.locator('.editor-board [data-square="e2"]').click();
    await page.locator('.editor-board [data-square="e4"]').click();
    assert.equal(await page.locator('.editor-board [data-square="e4"] img.piece-svg').count(), 1, "editor supports two-click move with the shared figure set");
    const requestsBeforeApply = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    await page.getByRole("button", { name: "Анализировать" }).click();
    await page.waitForFunction(() => !document.querySelector(".editor-screen"));
    await page.waitForFunction((previous) => window.__fakeStockfish.workers.at(-1).go.length > previous,
      requestsBeforeApply);
    assert.equal(await page.locator('.board-grid [data-square="e4"] img.piece-svg').count(), 1,
      "applying the editor position preserves its edited board");
    await context.close();
  }

  // Manual stop keeps the last full snapshot and marks it partial.
  {
    const { context, page } = await newPage({ width: 1280, height: 800 });
    await completeSnapshot(page, 12);
    await page.getByRole("button", { name: "Остановить анализ" }).click();
    await page.getByRole("button", { name: "Продолжить" }).waitFor();
    assert.match(await page.locator("#analysis-status").innerText(), /Остановлено/);
    assert.equal(await page.locator("#best-move").innerText(), "e4");
    const retained = await page.locator("#eval-value").innerText();
    const searchBeforeResume = await page.evaluate(() => ({
      count: window.__fakeStockfish.workers.length,
      go: window.__fakeStockfish.workers.at(-1).go.length
    }));
    await page.getByRole("button", { name: "Продолжить" }).click();
    await page.waitForFunction((previous) => {
      const workers = window.__fakeStockfish.workers;
      return workers.length > previous.count || workers.at(-1).go.length > previous.go;
    }, searchBeforeResume);
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(8, 1));
    await page.waitForFunction(() => document.querySelector("#analysis-status")?.textContent.includes("сохранено 12 ply"));
    assert.equal(await page.locator("#best-move").innerText(), "e4", "resume after partial stop retains the visible higher-depth recommendation");
    assert.equal(await page.locator("#eval-value").innerText(), retained, "partial resume does not regress the evaluation bar");
    await context.close();
  }

  // Hide/show restarts the live search but retains the same coherent position snapshot.
  {
    const { context, page } = await newPage({ width: 1280, height: 800 });
    await completeSnapshot(page, 10);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    assert.match(await page.locator("#analysis-status").innerText(), /На паузе · сохранено 10 ply/);
    assert.equal(await page.locator("#best-move").innerText(), "e4");
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length >= 2);
    assert.equal(await page.locator("#best-move").innerText(), "e4");
    assert.match(await page.locator("#analysis-status").innerText(), /сохранено 10 ply/i);
    await context.close();
  }

  // Touch input exercises the same board path as mouse input.
  {
    const { context, page } = await newPage({ width: 390, height: 844 }, { touch: true });
    await page.locator('.board-grid [data-square="e2"]').tap();
    await page.locator('.board-grid [data-square="e4"]').tap();
    await page.waitForFunction(() => document.querySelector('.board-grid [data-square="e4"] img.piece-svg'));
    await page.screenshot({ path: resolve(screenshotDir, "analysis-mobile-touch-390x844.png"), fullPage: true });
    await context.close();
  }

  // Cloud Eval is opt-in; its provisional arrows never become local recommendations or evaluation.
  {
    const { context, page } = await newPage({ width: 390, height: 844 }, { serviceWorkers: "block" });
    const activeSearches = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    const cloudRequests = [];
    await context.route("https://lichess.org/api/cloud-eval**", async (route) => {
      const requestUrl = new URL(route.request().url());
      const fen = requestUrl.searchParams.get("fen");
      cloudRequests.push({ fen, multiPv: requestUrl.searchParams.get("multiPv") });
      const blackToMove = fen.split(" ")[1] === "b";
      const pvs = blackToMove
        ? [{ moves: "c7c5 g1f3", cp: 10 }, { moves: "e7e5 g1f3", cp: 15 }]
        : [{ moves: "d2d4 d7d5", cp: 75 }, { moves: "c2c4 e7e5", cp: 0 }];
      await route.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" },
        body: JSON.stringify({ fen, depth: 32, knodes: 10000, pvs }) });
    });
    await page.waitForTimeout(100);
    assert.equal(cloudRequests.length, 0, "Cloud Eval is disabled by default and makes no network request");
    await page.getByRole("button", { name: "Меню" }).click();
    await page.getByRole("button", { name: "Настройки анализа" }).click();
    assert.match(await page.locator(".cloud-setting .field-hint").innerText(),
      /браузерной pwa нельзя задать user-agent через fetch/i);
    await page.getByRole("checkbox", { name: /необязательный кэш lichess cloud eval/i }).check();
    await page.getByRole("button", { name: "Сохранить настройки" }).click();
    await page.getByText("Кэш Lichess · предварительно", { exact: true }).waitFor();
    await page.locator(".cloud-preview-line strong").first().waitFor();
    assert.equal(await page.locator(".cloud-preview-line strong").first().innerText(), "d4");
    assert.equal(await page.locator(".cloud-preview-line").first().locator("span").nth(1).innerText(), "+0.75",
      "cached evaluation is explicitly shown in White's perspective in its own card");
    assert.equal(await page.locator("#best-move").innerText(), "—", "cloud candidate does not become a Stockfish recommendation");
    assert.equal(await page.locator("#eval-value").innerText(), "—", "Cloud Eval never supplies the evaluation-bar number");
    assert.equal(await page.locator("#eval-state").innerText(), "Идёт анализ", "the evaluation bar remains pending without a local line");
    assert.equal(await page.locator(".evaluation-bar").getAttribute("aria-label"), "Идёт анализ Stockfish");
    assert.equal(await page.locator(".move-arrow.arrow-cloud-preview").count(), 2,
      "cached lines are visibly provisional until local Stockfish responds");
    assert.equal(cloudRequests.length, 1);
    assert.equal(cloudRequests[0].multiPv, "3");
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length), activeSearches,
      "enabling Cloud Eval does not stop or restart Stockfish");
    assert.equal(await page.locator(".move-arrow.arrow-cloud-preview").count(), 2,
      "cached first and second lines appear as temporary blue and gray arrows");
    assert.match(await page.locator(".cloud-preview-note").innerText(), /сплошные.*предварительный кэш/i);
    assert.match(await page.locator(".cloud-preview-note").innerText(), /оценка в карточке lichess дана с точки зрения белых; шкала показывает stockfish или ожидание/i);
    assert.deepEqual(await page.locator(".move-arrow.arrow-cloud-preview").evaluateAll((arrows) =>
      arrows.map((arrow) => getComputedStyle(arrow).strokeDasharray)), ["none", "none"],
    "Cloud Eval preview arrows are solid while remaining visually provisional");
    assert.equal(await page.locator(".move-arrow.arrow-creative").count(), 0,
      "Cloud Eval never creates a purple creative arrow");

    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(8, 1));
    await page.waitForFunction(() => document.querySelector("#best-move")?.textContent === "e4");
    assert.equal(await page.locator("#eval-state").innerText(), "Предварительно",
      "the evaluation bar switches to the local Stockfish result when its first line arrives");
    assert.equal(await page.locator(".move-arrow.arrow-cloud-preview").count(), 1,
      "the first local line immediately replaces only the provisional blue arrow");
    assert.equal(await page.locator(".move-arrow.arrow-cloud-preview.arrow-best").count(), 0);
    assert.equal(await page.locator(".move-arrow.arrow-cloud-preview.arrow-second").count(), 1,
      "the gray Cloud Eval arrow remains provisional until its matching local line arrives");
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(8, 2));
    await page.waitForFunction(() => document.querySelectorAll(".move-arrow.arrow-cloud-preview").length === 0);
    assert.equal(await page.locator(".move-arrow.arrow-cloud-preview").count(), 0,
      "local Stockfish arrows replace provisional Cloud Eval arrows");
    assert.ok(await page.locator(".move-arrow.arrow-best").count() > 0);
    for (let depth = 9; depth <= 12; depth += 1) {
      await page.evaluate((value) => window.__fakeStockfish.workers.at(-1).emitSnapshot(value, 10), depth);
    }
    assert.equal(cloudRequests.length, 1, "Stockfish progress ticks never issue Cloud Eval requests");

    await page.getByRole("button", { name: "Меню" }).click();
    await page.getByRole("button", { name: "Настройки анализа" }).click();
    const runningSearches = await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length);
    await page.getByRole("checkbox", { name: /необязательный кэш lichess cloud eval/i }).check();
    await page.getByRole("button", { name: "Сохранить настройки" }).click();
    await page.waitForTimeout(100);
    assert.equal(cloudRequests.length, 1, "reanalysis of the same FEN reuses the session cache");
    assert.equal(await page.evaluate(() => window.__fakeStockfish.workers.at(-1).go.length), runningSearches,
      "opening and closing settings without engine changes does not restart the analysis");
    assert.equal(await page.locator(".cloud-preview-line strong").first().innerText(), "d4");
    assert.equal(await page.locator("#best-move").innerText(), "e4", "local Stockfish independently owns the blue recommendation");

    await page.getByRole("button", { name: "Создать позицию" }).click();
    await page.getByRole("dialog").waitFor();
    await page.locator('[data-piece="wp"]').click();
    await page.locator('.editor-board [data-square="a3"]').click();
    await page.waitForTimeout(350);
    assert.equal(cloudRequests.length, 1, "editing a draft position never sends it to Cloud Eval");
    await page.locator(".editor-topbar [data-action='close-modal']").click();
    await page.locator(".editor-screen").waitFor({ state: "detached" });
    assert.equal(cloudRequests.length, 1, "returning to the already cached position reuses its result");

    assert.equal(cloudRequests.length, 1);
    await context.close();
  }

  // Responsive smoke across the small-phone, tablet, laptop and large-monitor sizes.
  for (const viewport of [
    { width: 320, height: 700 }, { width: 360, height: 800 },
    { width: 430, height: 932 }, { width: 768, height: 1024 },
    { width: 844, height: 390 }, { width: 1920, height: 1080 }
  ]) {
    const { context, page } = await newPage(viewport);
    const dimensions = await page.evaluate(() => {
      const board = document.querySelector(".board-grid").getBoundingClientRect();
      return { board: [board.width, board.height], scrollWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth };
    });
    assert.ok(Math.abs(dimensions.board[0] - dimensions.board[1]) <= 1,
      "square board at " + viewport.width + "x" + viewport.height + " (" + dimensions.board.join("×") + ")");
    assert.ok(dimensions.scrollWidth <= dimensions.viewportWidth,
      "no horizontal overflow at " + viewport.width + "x" + viewport.height);
    if (viewport.width === 844) {
      const controls = await page.locator(".board-controls").evaluate((el) => el.getBoundingClientRect().bottom);
      assert.ok(controls <= viewport.height, "landscape navigation bottom " + controls.toFixed(1) + "px fits 844x390 viewport");
      await page.screenshot({ path: resolve(screenshotDir, "analysis-mobile-landscape-844x390.png"), fullPage: true });
    }
    if (viewport.width === 1920) await page.screenshot({ path: resolve(screenshotDir, "analysis-desktop-1920x1080.png"), fullPage: true });
    await context.close();
  }

  // A fast stream of increasingly deep rank-1 updates is coalesced in the UI.
  {
    const { context, page } = await newPage({ width: 390, height: 844 });
    await page.evaluate(() => {
      window.__statusMutations = 0;
      new MutationObserver((records) => { window.__statusMutations += records.length; })
        .observe(document.querySelector("#analysis-status"), { childList: true, characterData: true, subtree: true });
      const worker = window.__fakeStockfish.workers.at(-1);
      for (let depth = 1; depth <= 100; depth += 1) worker.emitLine(depth, 1);
    });
    await page.waitForTimeout(300);
    const mutations = await page.evaluate(() => window.__statusMutations);
    assert.ok(mutations <= 3, "100 fast depth updates are coalesced instead of repainting every engine message (observed " + mutations + ")");
    await context.close();
  }

console.log("Browser E2E passed in " + (pages ? "GitHub Pages base-path" : "root") + " mode: early #1/#2/#3–10, coherent depth replacement, throttled progress rendering, final depth, manual stop/resume, position changes, mouse/touch, Cloud Eval isolation and responsive viewports.");
} finally {
  await browser.close();
  await server.close();
}
