import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview } from "vite";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { Chess } from "chess.js";
import { START_FEN } from "../src/core.js";
import { ANALYSIS_DEPTH_BOUNDARIES, ANALYSIS_TARGET_DEPTH } from "../src/analysisConfig.js";

const pages = process.argv.includes("--pages");
const basePath = pages ? "/repsachess-tal-style/" : "/";
const server = await preview({ configFile: "vite.config.js", base: basePath, preview: { host: "127.0.0.1", port: 0 } });
const address = server.httpServer.address();
const baseUrl = "http://127.0.0.1:" + address.port + basePath;
const browser = await chromium.launch({ headless: true,
  executablePath: process.env.REPSACHESS_CHROME || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" });
const screenshots = resolve("review", "screenshots");
await mkdir(screenshots, { recursive: true });

const installFakeWorker = () => {
  const whiteMoves = ["e2e4", "d2d4", "g1f3", "c2c4", "b1c3"];
  const blackMoves = ["d7d5", "e7e5", "c7c5", "g8f6", "b8c6"];
  const workers = [];
  class FakeWorker {
    constructor(url) {
      this.url = String(url); this.commands = []; this.go = []; this.fen = ""; this.multipv = 1;
      this.terminated = false; this.snapshotPvs = new Map(); workers.push(this);
      queueMicrotask(() => this.emit("option name Hash type spin default 16 min 1 max 33554432"));
      queueMicrotask(() => this.emit("option name Threads type spin default 1 min 1 max 1024"));
      queueMicrotask(() => this.emit("option name MultiPV type spin default 1 min 1 max 500"));
      queueMicrotask(() => this.emit("option name UCI_ShowWDL type check default false"));
      queueMicrotask(() => this.emit("option name UCI_LimitStrength type check default false"));
      queueMicrotask(() => this.emit("option name Skill Level type spin default 20 min 0 max 20"));
      queueMicrotask(() => this.emit("uciok"));
    }
    emit(data) { this.onmessage?.({ data }); }
    postMessage(message) {
      if (typeof message !== "string") return;
      this.commands.push(message);
      if (message === "isready") {
        this.releaseReady = () => this.emit("readyok");
        if (!new URL(location.href).searchParams.has("delayStockfishReady")) queueMicrotask(this.releaseReady);
      }
      if (message.startsWith("setoption name MultiPV value ")) this.multipv = Number(message.slice(message.lastIndexOf(" ") + 1));
      if (message.startsWith("position fen ")) this.fen = message.slice("position fen ".length);
      if (message.startsWith("go depth ")) {
        const depth = Number(message.match(/go depth (\d+)/)?.[1] || 0);
        this.go.push({ command: message, depth, fen: this.fen, multipv: this.multipv });
        this.snapshotPvs.set(depth, new Map());
      }
      if (message === "stop") queueMicrotask(() => this.emit("bestmove (none)"));
    }
    moves(fen = this.fen) {
      const board = new Map();
      const rows = fen.split(" ")[0].split("/");
      for (let row = 0; row < 8; row += 1) {
        let file = 0;
        for (const token of rows[row]) {
          if (/\d/.test(token)) file += Number(token);
          else board.set(String.fromCharCode(97 + file++) + String(8 - row), token);
        }
      }
      const blackToMove = fen.split(" ")[1] === "b";
      const candidates = blackToMove ? blackMoves : whiteMoves;
      return candidates.filter((lan) => {
        const from = board.get(lan.slice(0, 2));
        const to = board.get(lan.slice(2, 4));
        if (!from || (from === from.toLowerCase()) !== blackToMove || to && (to === to.toLowerCase()) === blackToMove) return false;
        const dx = lan.charCodeAt(2) - lan.charCodeAt(0);
        const dy = Number(lan[3]) - Number(lan[1]);
        const type = from.toLowerCase();
        if (type === "n") return Math.abs(dx) * Math.abs(dy) === 2;
        if (type !== "p") return false;
        const direction = blackToMove ? -1 : 1;
        if (dx !== 0 || dy !== direction && dy !== direction * 2) return false;
        if (to) return false;
        if (Math.abs(dy) === 2) {
          const middle = lan.slice(0, 2)[0] + String(Number(lan[1]) + direction);
          if (board.has(middle) || Number(lan[1]) !== (blackToMove ? 7 : 2)) return false;
        }
        return true;
      }).map((lan) => ({ lan }));
    }
    emitLine(depth, rank, cp = 45 - rank * 2, wdl = [500, 300, 200]) {
      const blackToMove = this.fen.split(" ")[1] === "b";
      const move = this.moves()[rank - 1];
      if (!move) throw new Error(`rank ${rank} is legal for ${this.fen}`);
      const pv = move.lan;
      this.snapshotPvs.get(depth)?.set(rank, move.lan);
      this.emit("info depth " + depth + " seldepth " + (depth + 1) + " multipv " + rank +
        " score cp " + cp + " wdl " + wdl.join(" ") + " pv " + pv);
    }
    emitSnapshot(depth, count, { cp = 45, wdl = [500, 300, 200] } = {}) {
      for (let rank = 1; rank <= count; rank += 1) this.emitLine(depth, rank, cp - (rank - 1) * 2, wdl);
    }
    finish(bestmove = this.snapshotPvs.get(this.go.at(-1)?.depth)?.get(1)) {
      if (!bestmove) throw new Error("bestmove matches PV1 for the active snapshot");
      this.emit("bestmove " + bestmove);
    }
    fail(message = "Injected worker failure") { this.onerror?.({ message }); }
    terminate() { this.terminated = true; }
  }
  window.__fakeStockfish = { workers };
  window.Worker = FakeWorker;
};

async function openPage(viewport = { width: 1366, height: 900 }, touch = false, { delayReady = false } = {}) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, serviceWorkers: "block" });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.error("Browser page error:", error.stack || error.message));
  page.on("console", (message) => { if (message.type() === "error") console.error("Browser console error:", message.text()); });
  await page.addInitScript(installFakeWorker);
  await page.goto(baseUrl + (delayReady ? "?delayStockfishReady=1" : ""), { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__fakeStockfish?.workers.length > 0 && document.querySelector("#eval-state"));
  if (!delayReady) await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length > 0).catch(async (error) => {
    console.error("Initial analysis did not start:", await page.evaluate(() => ({
      href: location.href,
      status: document.querySelector("#eval-state")?.textContent,
      best: document.querySelector('.recommendation-item[data-rank="1"] .recommendation-eval')?.textContent,
      workers: window.__fakeStockfish.workers.map((worker) => ({ commands: worker.commands.slice(-12), go: worker.go }))
    })));
    throw error;
  });
  return { context, page };
}

async function workerInfo(page) {
  return page.evaluate(() => {
    const worker = window.__fakeStockfish.workers.at(-1);
    return { workerIndex: window.__fakeStockfish.workers.length - 1, go: worker.go, fen: worker.fen, multipv: worker.multipv };
  });
}

async function completeStage(page, depth, rootOptions = {}) {
  const before = await workerInfo(page);
  const workerIndex = before.workerIndex;
  const rootFen = before.go.at(-1)?.fen;
  const rootJob = before.go.at(-1);
  assert.equal(rootJob.depth, depth, `root search is at requested boundary ${depth}`);
  assert.equal(rootJob.fen, rootFen);
  await page.evaluate(({ depth, rootOptions }) => {
    const worker = window.__fakeStockfish.workers.at(-1);
    worker.emitSnapshot(depth, worker.multipv, rootOptions);
    worker.finish();
  }, { depth, rootOptions });

  let observed = before.go.length;
  let childResponses = 0;
  for (let count = 0; count < 12; count += 1) {
    const hasNextJob = await page.waitForFunction(({ workerIndex, observed }) => window.__fakeStockfish.workers[workerIndex]?.go.length > observed,
      { workerIndex, observed }, { timeout: depth === ANALYSIS_TARGET_DEPTH ? 1500 : 30000 }).then(() => true).catch(() => false);
    if (!hasNextJob && depth === ANALYSIS_TARGET_DEPTH) break;
    assert.ok(hasNextJob, `Stockfish schedules the next stage after depth ${depth}`);
    const current = await workerInfo(page);
    const job = current.go.at(-1);
    if (job.fen === rootFen && job.depth !== depth) break;
    const childCp = rootOptions.childCps?.[childResponses] ?? -77;
    await page.evaluate(({ depth, childCp }) => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.emitLine(depth, 1, childCp, [700, 200, 100]);
      worker.finish();
    }, { depth, childCp });
    childResponses += 1;
    observed = current.go.length;
  }
  await page.waitForFunction(({ depth }) => document.querySelector("#recommendation-depth")?.textContent.includes(String(depth)) ||
    document.querySelector('.recommendation-item[data-rank="1"] .recommendation-eval')?.textContent.includes("глубина " + depth), { depth }, { timeout: 10000 }).catch(() => {});
  return { rootFen, workerIndex };
}

try {
  // Root MultiPV supplies candidates; ranking and card scores both use child-FEN analyses.
  {
    const { context, page } = await openPage();
    const start = await workerInfo(page);
    assert.equal(start.go[0].depth, ANALYSIS_DEPTH_BOUNDARIES[0], "first root search starts at the first coherent boundary");
    assert.equal(start.go[0].multipv, 5, "the root candidate pool uses MultiPV 5");
    assert.equal(await page.evaluate(() => performance.getEntriesByName("repsachess:engine-ready").length), 1,
      "late UI status suppression still records the actual engine-ready performance mark");
    assert.equal(await page.locator(".move-arrow").count(), 0, "no synthetic arrow appears while Stockfish is still searching");

    await completeStage(page, 3, { cp: 23, wdl: [800, 100, 100], childCps: [-40, -89, -120, -110, -91] });
    await page.waitForFunction(() => document.querySelector('.recommendation-item[data-rank="1"]') && document.querySelector(".move-arrow.arrow-rank-1"));
    assert.equal(await page.locator("#eval-value").innerText(), "+0.23", "the bar shows the root-FEN score");
    assert.equal(await page.locator('.recommendation-item[data-rank="1"]').getAttribute("data-uci"), "g1f3",
      "a candidate from root MultiPV rank 3 becomes recommendation rank 1 by its checked child score");
    assert.match(await page.locator('.recommendation-item[data-rank="1"] .recommendation-eval').innerText(), /\+1\.20.*после хода.*белая перспектива.*глубина 3/,
      "the first card shows the actual child-FEN score once in White perspective");
    assert.equal(await page.locator('.recommendation-item[data-rank="2"]').getAttribute("data-uci"), "c2c4",
      "the next recommendation follows the child-score ranking within the 50 cp filter");
    assert.equal(await page.locator('.recommendation-item[data-rank="3"]').getAttribute("data-uci"), "b1c3");
    assert.equal(await page.locator(".recommendation-item[data-rank]").count(), 4, "only the four checked candidates within 50 cp are rendered");
    assert.match(await page.locator(".recommendation-basis").innerText(), /4 из 5 вариантов MultiPV/);
    assert.deepEqual(await page.locator(".arrow-overlay .move-arrow").evaluateAll((els) => els.map((el) => el.getAttribute("class"))),
      ["move-arrow arrow-rank-3", "move-arrow arrow-rank-2", "move-arrow arrow-rank-1"],
      "only the top three arrows paint in rank order so blue rank 1 remains on top");
    assert.equal(await page.locator(".eval-white-fill").evaluate((el) => el.style.height), "82.2%", "the scale uses root WDL from the same root line");
    assert.equal(await page.locator(".recommendation-line").count(), 4, "each qualifying recommendation has its own continuation");
    assert.equal(await page.locator(".move-arrow").count(), 3, "four qualifying cards are retained while the board shows only three arrows");
    assert.equal(await page.locator(".move-arrow.arrow-rank-2").count(), 1);
    assert.equal(await page.evaluate(() => performance.getEntriesByName("repsachess:first-visible-filtered-recommendations").length), 1,
      "the filtered recommendation set is marked only after its cards and arrows match the publication");
    assert.deepEqual(await page.locator(".recommendation-item[data-rank]").evaluateAll((els) => els.map((el) => [el.dataset.rank, el.dataset.multipvRank])),
      [["1", "3"], ["2", "4"], ["3", "5"], ["4", "2"]],
      "cards distinguish their final recommendation order from source MultiPV ranks");
    assert.deepEqual(await page.locator(".recommendation-item[data-rank]").evaluateAll((els) => els.map((el) => getComputedStyle(el.querySelector(".recommendation-rank-dot")).backgroundColor)),
      ["rgb(52, 152, 255)", "rgb(166, 173, 183)", "rgb(166, 173, 183)", "rgb(166, 173, 183)"],
      "cards use blue for first and neutral gray for all remaining ranks");
    assert.deepEqual(await page.locator(".move-arrow").evaluateAll((els) => els.map((el) => getComputedStyle(el).stroke)),
      ["rgb(166, 173, 183)", "rgb(166, 173, 183)", "rgb(52, 152, 255)"],
      "the three arrows use neutral gray and blue, with the blue arrow on top");
    assert.deepEqual(await page.locator(".move-arrow").evaluateAll((els) => els.map((el) => getComputedStyle(el).strokeWidth)),
      ["0.09px", "0.12px", "0.12px"], "third, second and first arrow widths follow their specified ratios");
    assert.deepEqual(await page.locator(".arrow-overlay marker").evaluateAll((els) => els.map((marker) => [
      marker.id, marker.getAttribute("markerWidth"), marker.getAttribute("markerHeight"),
      getComputedStyle(marker.querySelector("path")).fill
    ])), [
      ["rank-marker-1", "0.24", "0.24", "rgb(52, 152, 255)"],
      ["rank-marker-2", "0.24", "0.24", "rgb(166, 173, 183)"],
      ["rank-marker-3", "0.18", "0.18", "rgb(166, 173, 183)"]
    ], "each marker scales with its line width and uses only the requested colors");
    assert.deepEqual(await page.locator(".move-arrow").evaluateAll((els) => els.map((el) => getComputedStyle(el).strokeDasharray)),
      ["none", "none", "none"], "all three arrow lines are solid");
    const firstRecommendation = await page.locator('.recommendation-item[data-rank="1"]').getAttribute("data-uci");
    const firstRecommendationScore = await page.locator('.recommendation-item[data-rank="1"] .recommendation-eval').innerText();
    await page.locator('[data-action="flip"]').first().click();
    assert.equal(await page.locator('.recommendation-item[data-rank="1"]').getAttribute("data-uci"), firstRecommendation,
      "flipping the board cannot change the selected candidate");
    assert.equal(await page.locator('.recommendation-item[data-rank="1"] .recommendation-eval').innerText(), firstRecommendationScore,
      "flipping the board cannot change the white-perspective card score");
    await page.locator('[data-action="flip"]').first().click();
    await page.screenshot({ path: resolve(screenshots, "analysis-desktop-progressive.png"), fullPage: true });

    const beforeNext = await workerInfo(page);
    assert.equal(beforeNext.go.at(-1).depth, 6, "analysis deepens only after the stage and child checks finish");
    const oldArrow = await page.locator(".move-arrow.arrow-rank-1").getAttribute("data-uci");
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(6, 1, 200));
    assert.equal(await page.locator(".move-arrow.arrow-rank-1").getAttribute("data-uci"), oldArrow,
      "partial PV1 info cannot replace the last complete stage");
    for (const depth of ANALYSIS_DEPTH_BOUNDARIES.slice(1)) await completeStage(page, depth);
    assert.match(await page.locator('.recommendation-item[data-rank="1"] .recommendation-eval').innerText(), /глубина 12/);
    const frozenMove = await page.locator(".move-arrow.arrow-rank-1").getAttribute("data-uci");
    const frozenEval = await page.locator("#eval-value").innerText();
    assert.equal((await workerInfo(page)).go.at(-1).depth, ANALYSIS_TARGET_DEPTH, "no search is scheduled beyond target depth");
    const finalSearchCount = (await workerInfo(page)).go.length;
    const rootStages = (await workerInfo(page)).go.filter((job) => job.fen === start.go[0].fen && job.multipv === 5).map((job) => job.depth);
    assert.deepEqual(rootStages, ANALYSIS_DEPTH_BOUNDARIES, "all root stages use the configured depth boundaries");
    assert.equal(finalSearchCount, 24, "five candidates across four stages require exactly four roots plus twenty child checks");
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emit("info depth 30 multipv 1 score cp 999 pv d2d4"));
    assert.equal((await workerInfo(page)).go.length, finalSearchCount, "a frozen target-depth analysis issues no more searches");
    assert.equal(await page.locator(".move-arrow.arrow-rank-1").getAttribute("data-uci"), frozenMove);
    assert.equal(await page.locator("#eval-value").innerText(), frozenEval, "late messages cannot mutate the frozen result");
    await context.close();
  }

  // Black-to-move cards retain White-perspective signs and rank by Black's perspective.
  {
    const { context, page } = await openPage();
    await page.locator('[data-action="import-fen"]').click();
    await page.locator("#analysis-fen-input").fill("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1");
    await page.locator('[data-action="apply-fen"]').click();
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.at(-1)?.fen.includes(" b KQkq "));
    const root = await workerInfo(page);
    assert.equal(root.go.at(-1).multipv, 5);
    assert.equal(root.go.at(-1).depth, ANALYSIS_DEPTH_BOUNDARIES[0]);
    await completeStage(page, 3, { cp: 23, wdl: [800, 100, 100], childCps: [-40, -89, -120, -110, -91] });
    assert.match(await page.locator(".turn-indicator").innerText(), /Ход чёрных/);
    assert.equal(await page.locator("#eval-value").innerText(), "−0.23", "the root evaluation remains in White perspective with Black to move");
    assert.equal(await page.locator('.recommendation-item[data-rank="1"]').getAttribute("data-multipv-rank"), "3",
      "final recommendation rank is distinct from the original MultiPV rank");
    assert.match(await page.locator('.recommendation-item[data-rank="1"] .recommendation-eval').innerText(), /−1\.20.*после хода.*белая перспектива/,
      "the Black candidate card keeps its negative White-perspective score after the move");
    const firstUci = await page.locator('.recommendation-item[data-rank="1"]').getAttribute("data-uci");
    const firstScore = await page.locator('.recommendation-item[data-rank="1"] .recommendation-eval').innerText();
    const arrowsBeforeFlip = await page.locator(".move-arrow").evaluateAll((els) => els.map((el) => ({
      rank: [...el.classList].map((name) => name.match(/^arrow-rank-(\d+)$/)?.[1]).find(Boolean),
      uci: el.dataset.uci, x1: el.getAttribute("x1"), y1: el.getAttribute("y1"), x2: el.getAttribute("x2"), y2: el.getAttribute("y2")
    })));
    assert.equal(arrowsBeforeFlip.length, 3, "the black-to-move position shows only the first three filtered recommendations");
    assert.deepEqual(arrowsBeforeFlip.map(({ rank, uci }) => [rank, uci]), [
      ["3", await page.locator('.recommendation-item[data-rank="3"]').getAttribute("data-uci")],
      ["2", await page.locator('.recommendation-item[data-rank="2"]').getAttribute("data-uci")],
      ["1", firstUci]
    ], "each black-position arrow references the exact visible card candidate");
    await page.locator('[data-action="flip"]').first().click();
    assert.equal(await page.locator('.recommendation-item[data-rank="1"]').getAttribute("data-uci"), firstUci);
    assert.equal(await page.locator('.recommendation-item[data-rank="1"] .recommendation-eval').innerText(), firstScore);
    const arrowsAfterFlip = await page.locator(".move-arrow").evaluateAll((els) => els.map((el) => ({
      rank: [...el.classList].map((name) => name.match(/^arrow-rank-(\d+)$/)?.[1]).find(Boolean),
      uci: el.dataset.uci, x1: el.getAttribute("x1"), y1: el.getAttribute("y1"), x2: el.getAttribute("x2"), y2: el.getAttribute("y2")
    })));
    assert.deepEqual(arrowsAfterFlip.map(({ rank, uci }) => [rank, uci]), arrowsBeforeFlip.map(({ rank, uci }) => [rank, uci]),
      "flipping for Black preserves card-to-arrow rank/UCI correspondence");
    assert.notDeepEqual(arrowsAfterFlip.map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2]),
      arrowsBeforeFlip.map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2]), "the SVG geometry follows the flipped board orientation");
    await context.close();
  }

  // Playing an actually displayed hint saves its own child score; the new search changes recommendations independently.
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, true);
    await completeStage(page, 3, { cp: 23, wdl: [800, 100, 100] });
    await page.screenshot({ path: resolve(screenshots, "analysis-mobile-progressive.png"), fullPage: true });
    const uci = await page.locator('.recommendation-card .recommendation-item[data-rank="1"]').getAttribute("data-uci");
    for (const depth of ANALYSIS_DEPTH_BOUNDARIES.slice(1)) await completeStage(page, depth);
    assert.equal(await page.evaluate(() => performance.getEntriesByName("repsachess:analysis-complete").length), 1,
      "the final-result mark is set after final recommendation rendering");
    const beforeMove = await workerInfo(page);
    const previousCachedWhiteScore = await page.locator('.recommendation-item[data-rank="1"] .recommendation-eval').innerText();
    const searches = beforeMove.go.length;
    await page.locator(`.board-grid [data-square="${uci.slice(0, 2)}"]`).click();
    await page.locator(`.board-grid [data-square="${uci.slice(2, 4)}"]`).click();
    await page.waitForFunction((count) => window.__fakeStockfish.workers.at(-1).go.length > count, searches);
    const heldScale = await page.locator("#eval-value").innerText();
    assert.equal(heldScale, "+0.77", "played hint keeps its child-FEN prediction while the new root search starts");
    assert.match(previousCachedWhiteScore, /после хода/);
    await completeStage(page, 3, { cp: -28, wdl: [400, 400, 200] });
    assert.equal(await page.locator("#eval-value").innerText(), "+0.77", "a shallower new root snapshot does not overwrite the deeper exact child-FEN evaluation");
    for (const depth of ANALYSIS_DEPTH_BOUNDARIES.slice(1)) await completeStage(page, depth, depth === ANALYSIS_TARGET_DEPTH ? { cp: 45, wdl: [500, 300, 200] } : {});
    assert.equal(await page.locator("#eval-value").innerText(), "+0.77",
      "an equal-depth root MultiPV evaluation does not overwrite the played hint's target-depth child forecast");
    assert.equal((await workerInfo(page)).go.at(-1).depth, ANALYSIS_TARGET_DEPTH, "the new-position search also stops at target depth");
    const newBestSan = await page.locator('.recommendation-item[data-rank="1"] .recommendation-move').innerText();
    const newRootFen = (await workerInfo(page)).go.filter((job) => job.multipv === 5).at(-1).fen;
    assert.ok(new Chess(newRootFen).moves().includes(newBestSan), "new recommendations are legal moves from the new current FEN");

    const beforeBack = await workerInfo(page);
    await page.locator('[data-action="back"]').click();
    await page.waitForFunction(({ count, rootFen }) => {
      const jobs = window.__fakeStockfish.workers.at(-1)?.go || [];
      return jobs.length > count && jobs.at(-1).fen === rootFen;
    }, { count: beforeBack.go.length, rootFen: beforeMove.go.find((job) => job.multipv === 5).fen });
    const beforeReplay = await workerInfo(page);
    await page.locator(`.board-grid [data-square="${uci.slice(0, 2)}"]`).click();
    await page.locator(`.board-grid [data-square="${uci.slice(2, 4)}"]`).click();
    await page.waitForFunction((count) => window.__fakeStockfish.workers.at(-1).go.length > count,
      beforeReplay.go.length);
    assert.equal(await page.locator("#eval-value").innerText(), "+0.77",
      "replaying the existing target-depth branch before its new root analysis completes preserves its saved child forecast");
    await context.close();
  }

  // Manual stop during the next root search keeps the last child-enriched, coherent stage.
  {
    const { context, page } = await openPage();
    await completeStage(page, 3);
    const arrow = await page.locator(".move-arrow.arrow-rank-1").getAttribute("data-uci");
    const cardScore = await page.locator('.recommendation-item[data-rank="1"] .recommendation-eval').innerText();
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).emitLine(6, 1, 200));
    await page.locator('[data-action="toggle-analysis"]').click();
    assert.equal(await page.locator(".move-arrow.arrow-rank-1").getAttribute("data-uci"), arrow,
      "manual stop preserves the last published root/child set");
    assert.equal(await page.locator('.recommendation-item[data-rank="1"] .recommendation-eval').innerText(), cardScore,
      "manual stop keeps the exact child-FEN evaluation instead of exposing an unfinished candidate");
    await context.close();
  }

  // Stopping before the first child-FEN result must close pending card scores instead of leaving a spinner.
  {
    const { context, page } = await openPage();
    await page.evaluate(() => {
      const worker = window.__fakeStockfish.workers.at(-1);
      worker.emitSnapshot(3, worker.multipv);
      worker.finish();
    });
    await page.waitForFunction(() => window.__fakeStockfish.workers.at(-1).go.length > 1,
      null, { timeout: 5000 });
    await page.locator('[data-action="toggle-analysis"]').click();
    assert.match(await page.locator("#engine-wait-slot").innerText(), /Остановлено до первого полного согласованного результата/,
      "manual stop before the first fully ranked child set does not expose raw root recommendations");
    assert.equal(await page.locator(".recommendation-item[data-rank]").count(), 0,
      "an unfinished root MultiPV is not published as ranked recommendations");
    assert.doesNotMatch(await page.locator(".recommendation-card").innerText(), /анализируется/,
      "a stopped child job cannot remain falsely pending");
    assert.doesNotMatch(await page.locator("#engine-wait-slot").innerText(), /Считаем позицию|продолжается/i,
      "manual stop before a complete snapshot has a stopped status, not a running spinner");
    await context.close();
  }

  // An actual Worker error uses the same stopped state in every recommendation slot.
  {
    const { context, page } = await openPage();
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).fail("<img src=x onerror=alert(1)>"));
    await page.waitForFunction(() => document.querySelector("#engine-wait-slot")?.textContent.includes("Ошибка движка"));
    assert.match(await page.locator("#engine-wait-slot").innerText(), /Ошибка движка/);
    assert.match(await page.locator(".recommendation-card").innerText(), /<img src=x onerror=alert\(1\)>/);
    assert.equal(await page.locator(".recommendation-card img").count(), 0, "engine error text is escaped instead of parsed as markup");
    assert.equal(await page.locator("#engine-wait-slot img, .recommendation-card img").count(), 0,
      "the same engine error cannot become markup in other status slots");
    assert.doesNotMatch(await page.locator(".recommendation-card").innerText(), /анализируется/i);
    await context.close();
  }

  // A delayed ready notification cannot overwrite a completed game's terminal status.
  {
    const { context, page } = await openPage({ width: 1366, height: 900 }, false, { delayReady: true });
    await page.locator('[data-action="import-fen"]').click();
    await page.locator("#analysis-fen-input").fill("7k/5Q2/6K1/8/8/8/8/8 w - - 0 1");
    await page.locator('[data-action="apply-fen"]').click();
    await page.locator('[data-square="f7"]').click();
    await page.locator('[data-square="g7"]').click();
    await page.waitForFunction(() => document.querySelector("#engine-wait-slot")?.textContent.includes("Мат · победа белых"));
    await page.evaluate(() => window.__fakeStockfish.workers.at(-1).releaseReady());
    assert.match(await page.locator("#engine-wait-slot").innerText(), /Мат · победа белых/);
    assert.doesNotMatch(await page.locator("#engine-wait-slot").innerText(), /загружен|считаем позицию/i);
    await context.close();
  }

  // Current-position terminal evaluation is independent of saved move forecasts and board orientation.
  {
    const { context, page } = await openPage();
    await page.locator('[data-action="import-fen"]').click();
    await page.locator("#analysis-fen-input").fill("7k/5Q2/6K1/8/8/8/8/8 w - - 0 1");
    await page.locator('[data-action="apply-fen"]').click();
    const initialSearchCount = (await workerInfo(page)).go.length;
    await page.locator('[data-square="f7"]').click();
    await page.locator('[data-square="g7"]').click();
    await page.waitForFunction(() => document.querySelector("#eval-value")?.textContent === "Мат · победа белых");
    assert.equal(await page.locator(".eval-white-fill").evaluate((el) => el.style.height), "96%",
      "a manually played mating move displays the actual terminal white win without a child-score cache");
    assert.equal(await page.locator("#eval-state").innerText(), "Текущая позиция · мат",
      "terminal score provenance describes the current position, not a played-hint forecast");
    assert.doesNotMatch(await page.locator(".recommendation-card").innerText(), /анализируется/i);
    assert.match(await page.locator("#engine-wait-slot").innerText(), /Мат · победа белых/);
    const terminalSearchCount = (await workerInfo(page)).go.length;
    assert.ok(terminalSearchCount >= initialSearchCount);
    await page.locator('[data-action="flip"]').first().click();
    assert.equal(await page.locator("#eval-value").innerText(), "Мат · победа белых",
      "flipping only changes the visual bar anchor, not terminal score perspective");
    assert.equal(await page.locator(".eval-white-fill").evaluate((el) => el.style.height), "96%");
    await page.locator('[data-action="back"]').click();
    await page.waitForFunction(() => document.querySelector("#eval-value")?.textContent !== "Мат · победа белых");
    await page.locator('[data-action="forward"]').click();
    await page.waitForFunction(() => document.querySelector("#eval-value")?.textContent === "Мат · победа белых");
    await page.locator(".header-create-button").click();
    await page.locator('[data-action="analyze-position"]').first().click();
    assert.equal(await page.locator("#eval-value").innerText(), "Мат · победа белых",
      "applying the terminal Board Editor position derives the terminal scale from the current FEN");
    assert.equal(await page.locator("#eval-state").innerText(), "Текущая позиция · мат");
    await context.close();
  }

  // The mobile editor is still usable and applying a position starts a new root analysis.
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, true);
    await page.locator(".header-create-button").click();
    await page.screenshot({ path: resolve(screenshots, "board-editor-mobile.png"), fullPage: true });
    const beforeApply = await workerInfo(page);
    const searchCountBeforeApply = beforeApply.go.length;
    await page.locator(".editor-screen .board-grid [data-square='a2']").click();
    await page.locator(".editor-screen .board-grid [data-square='a4']").click();
    const duringDraft = await workerInfo(page);
    assert.equal(duringDraft.go.length, searchCountBeforeApply, "editing a draft sends no Stockfish search");
    assert.equal(await page.locator(".editor-screen .move-arrow, .editor-screen .recommendation-item").count(), 0,
      "the editor does not expose game recommendations or PV arrows");
    await page.locator('[data-action="analyze-position"]').first().click();
    await page.waitForFunction((count) => window.__fakeStockfish.workers.at(-1).go.length === count + 1, searchCountBeforeApply);
    const afterApply = await workerInfo(page);
    assert.equal(afterApply.go.at(-1).depth, ANALYSIS_DEPTH_BOUNDARIES[0]);
    assert.equal(afterApply.go.length, searchCountBeforeApply + 1, "applying the validated editor position starts exactly one new root search");
    assert.notEqual(afterApply.go.at(-1).fen, "", "applied editor position enters the regular analysis path");
    assert.ok(beforeApply.go.length > 0, "the original position had an active local search before opening editor");
    await context.close();
  }

  console.log("Browser E2E passed: coherent 3/6/9/12 stages, threshold-filtered post-move rankings for both sides, white-perspective scores, DOM-verified cards/arrows, exact post-move forecasts, equal-depth retention, frozen final result, and editor isolation/apply.");
  console.log("Screenshots: " + screenshots);
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
