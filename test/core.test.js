import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import {
  canonicalPositionId,
  evaluationBarFill,
  evaluationBarAnchor,
  isOrderedMultiPvPrefix,
  evaluationSafetyLimit,
  evaluationLoss,
  formatEvaluation,
  formatWhitePerspectiveEvaluation,
  formatSideToMoveEvaluation,
  formatEvaluationDelta,
  positionAfterUci,
  groupMoveHistory,
  getPositionOutcome,
  isCompleteMultiPvSnapshot,
  isValidMultiPvPrefix,
  isCandidateSafe,
  isSecondMoveWithinThreshold,
  positionFromEditor,
  readPrincipalVariation,
  selectStockfishAlternative,
  validatePositionFen,
} from "../src/core.js";
import { parseInfoLine, UciEngine } from "../src/uciEngine.js";

const startFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function completedLines(depth, scores = [40, 35, 18, -30]) {
  const moves = ["e2e4", "d2d4", "g1f3", "c2c4"];
  return moves.map((uci, index) => ({
    fen: startFen,
    positionId: canonicalPositionId(startFen),
    depth,
    multipv: index + 1,
    cp: scores[index],
    mate: null,
    wdl: [400, 400, 200],
    uci,
    pv: `${uci} d7d5`,
    bound: null
  }));
}

test("parses UCI MultiPV score, depth, WDL and principal variation", () => {
  const parsed = parseInfoLine("info depth 14 seldepth 18 multipv 3 score cp 42 nodes 8800 wdl 390 480 130 pv e2e4 c7c5 g1f3");
  assert.equal(parsed.depth, 14);
  assert.equal(parsed.multipv, 3);
  assert.equal(parsed.cp, 42);
  assert.equal(parsed.mate, null);
  assert.deepEqual(parsed.wdl, [390, 480, 130]);
  assert.equal(parsed.uci, "e2e4");
  const bound = parseInfoLine("info depth 12 seldepth 17 multipv 2 score cp -33 upperbound pv d2d4 d7d5");
  assert.equal(bound.seldepth, 17);
  assert.equal(bound.bound, "upperbound");
});

test("formats centipawn and mate evaluations in White's perspective", () => {
  assert.equal(formatEvaluation({ cp: 82 }), "+0.82");
  assert.equal(formatEvaluation({ cp: -82 }), "−0.82");
  assert.equal(formatEvaluation({ cp: 0 }), "0.00");
  assert.equal(formatEvaluation({ mate: 3 }), "M3");
  assert.equal(formatEvaluation({ mate: -4 }), "−M4");
  assert.equal(formatEvaluation({ cp: 82 }, "b"), "−0.82");
  assert.equal(formatEvaluation({ cp: -82 }, "b"), "+0.82", "all displayed scores resolve to White's perspective");
  assert.equal(formatEvaluation({ cp: 700 }), "+7.00", "raw UCI score can be shown as the side-to-move candidate score");
  assert.equal(formatEvaluation({ cp: 700 }, "b"), "−7.00", "the same black-to-move score converts to White's evaluation on the bar");
  assert.equal(formatSideToMoveEvaluation({ cp: 700 }), "+7.00", "recommendation score is shown for the side that can play the move");
  assert.equal(formatEvaluation({ mate: 3 }, "b"), "−M3");
  assert.equal(formatEvaluation({ mate: -4 }, "b"), "M4");
  assert.equal(formatEvaluation({ cp: null, mate: null }), "—");
});

test("orients the white evaluation region toward white's side after flipping the board", () => {
  assert.equal(evaluationBarAnchor(false), "bottom");
  assert.equal(evaluationBarAnchor(true), "top");
});

test("evaluation scale uses WDL only, handles side to move and stays neutral when WDL is absent", () => {
  const whiteAdvantageFromSideToMove = { cp: 700, mate: null, wdl: [700, 200, 100] };
  assert.ok(Math.abs(evaluationBarFill(whiteAdvantageFromSideToMove, "w") - 77.6) < 1e-9);
  assert.ok(Math.abs(evaluationBarFill(whiteAdvantageFromSideToMove, "b") - 22.4) < 1e-9);
  assert.equal(evaluationBarFill({ cp: 700, mate: null }, "w"), null,
    "Cloud Eval without WDL has no invented centipawn-to-probability conversion");
  assert.equal(evaluationBarFill({ mate: 3, cp: null }, "w"), null,
    "mate text does not fabricate a probability if WDL was not supplied");
  assert.equal(evaluationBarAnchor(true), "top", "flipping only changes the visual anchor");
  assert.equal(evaluationBarAnchor(false), "bottom");
});

test("white and black UCI scores convert to White's perspective only for display", () => {
  assert.equal(formatWhitePerspectiveEvaluation({ cp: 38 }, "w"), "+0.38");
  assert.equal(formatWhitePerspectiveEvaluation({ cp: -38 }, "w"), "−0.38");
  assert.equal(formatWhitePerspectiveEvaluation({ cp: 38 }, "b"), "−0.38");
  assert.equal(formatWhitePerspectiveEvaluation({ cp: -38 }, "b"), "+0.38");
  assert.equal(positionAfterUci(startFen, "e2e4"), "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1");
});

test("black-to-move candidate text and evaluation bar use White's perspective", () => {
  const game = new Chess(startFen);
  game.move("e4");
  assert.equal(game.turn(), "b");
  const candidate = { cp: 700, mate: null, wdl: [700, 200, 100] };
  assert.equal(formatSideToMoveEvaluation(candidate), "+7.00", "raw UCI remains in the side-to-move perspective internally");
  assert.equal(formatEvaluation(candidate, game.turn()), "−7.00", "the numeric position score remains White-centric");
  assert.ok(Math.abs(evaluationBarFill(candidate, game.turn()) - 22.4) < 1e-9,
    "the white expected-result fill is consistent with the numeric white score");
  assert.equal(evaluationBarAnchor(true), "top", "board rotation changes only the white region's display anchor");
});

test("PV1, PV2 and PV3 keep their own scores when converted for black-to-move display", () => {
  const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1";
  const positionId = canonicalPositionId(fen);
  const lines = [
    { fen, positionId, analysisId: 7, snapshotGeneration: 3, depth: 10, multipv: 1, uci: "d7d5", pv: "d7d5 e2e4", cp: -200, mate: null, wdl: [100, 200, 700], bound: null },
    { fen, positionId, analysisId: 7, snapshotGeneration: 3, depth: 10, multipv: 2, uci: "e7e5", pv: "e7e5 e2e4", cp: -250, mate: null, wdl: [80, 220, 700], bound: null },
    { fen, positionId, analysisId: 7, snapshotGeneration: 3, depth: 10, multipv: 3, uci: "c7c5", pv: "c7c5 d2d4", cp: -270, mate: null, wdl: [70, 200, 730], bound: null }
  ];
  assert.equal(isCompleteMultiPvSnapshot(lines, 3, positionId, fen), true);
  assert.ok(lines.every((line) => line.analysisId === 7 && line.depth === 10 && line.snapshotGeneration === 3));
  assert.deepEqual(lines.map((line) => line.uci), ["d7d5", "e7e5", "c7c5"], "rank, UCI move, score and PV stay paired");
  assert.deepEqual(lines.map((line) => formatWhitePerspectiveEvaluation(line, "b")), ["+2.00", "+2.50", "+2.70"],
    "each recommendation converts its own PV once to White's perspective");
  const whiteFill = lines.map((line) => evaluationBarFill(line, "b"));
  assert.ok(Math.abs(whiteFill[0] - 77.6) < 1e-9 && Math.abs(whiteFill[1] - 78.52) < 1e-9,
    "the white portion of the WDL scale is calculated from each matching PV record");
  assert.equal(evaluationBarAnchor(false), "bottom");
  assert.equal(evaluationBarAnchor(true), "top", "board orientation changes the painted edge, not the numerical white value");
});

test("black-to-move raw ranking and the 50cp safety boundary stay in Stockfish perspective", () => {
  const fen = startFen.replace(" w ", " b ");
  const positionId = canonicalPositionId(fen);
  const lines = ["d7d5", "e7e5", "c7c5"].map((uci, index) => ({
    fen, positionId, depth: 10, multipv: index + 1,
    cp: [100, 90, 50][index], mate: null, wdl: [400, 400, 200],
    uci, pv: uci + " e2e4", bound: null
  }));
  assert.equal(isOrderedMultiPvPrefix(lines), true, "raw black-to-move scores remain highest-first");
  assert.equal(isSecondMoveWithinThreshold(lines[0], lines[1], 500), true, "the gray move uses raw cp loss and the hard 50cp cap");
  const creative = selectStockfishAlternative(lines, { expectedPvs: 3, fen, positionId, maxLoss: 500 });
  assert.equal(creative.uci, "c7c5", "a 50cp loss is safe without sign inversion");
  assert.equal(creative.loss, 50);
  assert.equal(formatWhitePerspectiveEvaluation(creative, "b"), "−0.50", "only display converts the selected black line to White's view");
});

test("UCI MultiPV rank order uses side-to-move scores, mate distance, and WDL only when comparable", () => {
  assert.equal(isOrderedMultiPvPrefix([{ cp: 25 }, { cp: 18 }]), true);
  assert.equal(isOrderedMultiPvPrefix([{ cp: 18 }, { cp: 25 }]), false,
    "UCI score comparison is not inverted for black-to-move positions");
  assert.equal(isOrderedMultiPvPrefix([{ mate: 3, cp: null }, { mate: 5, cp: null }]), true,
    "a shorter forced win ranks first");
  assert.equal(isOrderedMultiPvPrefix([{ mate: -5, cp: null }, { mate: -3, cp: null }]), true,
    "a longer forced-loss defense ranks first");
  assert.equal(isOrderedMultiPvPrefix([{ mate: 3, cp: null }, { cp: 15, mate: null }]), true,
    "mixed score types without WDL are retained in engine order");
  assert.equal(isOrderedMultiPvPrefix([
    { mate: 3, cp: null, wdl: [100, 100, 800] },
    { cp: 15, mate: null, wdl: [900, 50, 50] }
  ]), false, "WDL rejects a clear inversion across mate and centipawn rows");
  assert.equal(isOrderedMultiPvPrefix([{ cp: 20, wdl: null }, { cp: null, mate: 2, wdl: null }]), true,
    "absence of WDL alone does not discard a valid rank");
});

test("mate evaluations never become centipawn loss and display the actual mate transition", () => {
  const mateThree = { mate: 3, cp: null };
  const mateFive = { mate: 5, cp: null };
  assert.equal(evaluationLoss(mateThree, mateFive), Infinity);
  assert.equal(isCandidateSafe(mateThree, mateFive), true, "both Stockfish lines retain a forced win");
  assert.equal(formatEvaluationDelta(mateThree, mateFive), "M3 → M5");
  assert.equal(isCandidateSafe({ mate: -3, cp: null }, { mate: -5, cp: null }), true);
  assert.equal(isCandidateSafe({ mate: -3, cp: null }, { mate: -2, cp: null }), false);
  assert.equal(isCandidateSafe(mateThree, { mate: -1, cp: null }), false, "a forced win cannot be exchanged for a forced loss");
  assert.equal(formatEvaluationDelta({ mate: 3, cp: null }, { mate: 5, cp: null }, "b"), "−M3 → −M5");
});

test("rejects empty Stockfish scores instead of interpreting null centipawns as zero", () => {
  const lines = completedLines(20).map((line) => ({ ...line, cp: null, mate: null }));
  assert.equal(isCompleteMultiPvSnapshot(lines, 4, canonicalPositionId(startFen), startFen), false);
  assert.equal(isCompleteMultiPvSnapshot(completedLines(20, [0, 0, 0, 0]), 4, canonicalPositionId(startFen), startFen), true);
  const mateLines = completedLines(20).map((line) => ({ ...line, cp: null, mate: 0 }));
  assert.equal(isCompleteMultiPvSnapshot(mateLines, 4, canonicalPositionId(startFen), startFen), true);
  assert.equal(isCompleteMultiPvSnapshot(lines.map((line) => ({ ...line, cp: "" })), 4, canonicalPositionId(startFen), startFen), false);
  assert.equal(isCompleteMultiPvSnapshot(mateLines.map((line) => ({ ...line, mate: "" })), 4, canonicalPositionId(startFen), startFen), false);
  assert.equal(evaluationLoss({ cp: 30, mate: null }, { cp: null, mate: null }), Infinity);
  assert.equal(isCandidateSafe({ cp: 30, mate: null }, { cp: null, mate: null }), false);
  assert.equal(selectStockfishAlternative(lines, { expectedPvs: 4, fen: startFen }), null);
});

test("accepts only contiguous legal MultiPV prefixes for provisional display", () => {
  const lines = completedLines(5, [40, 35, 18, 12]);
  assert.equal(isValidMultiPvPrefix(lines.slice(0, 1), 10, canonicalPositionId(startFen), startFen), true);
  assert.equal(isValidMultiPvPrefix(lines.slice(0, 2), 10, canonicalPositionId(startFen), startFen), true);
  assert.equal(isValidMultiPvPrefix(lines.slice(0, 3), 10, canonicalPositionId(startFen), startFen), true);
  assert.equal(isValidMultiPvPrefix(lines.slice(0, 3).map((line, index) => ({ ...line, snapshotGeneration: index === 0 ? 7 : undefined })), 10, canonicalPositionId(startFen), startFen), false,
    "tagged and untagged PV rows cannot be combined into one snapshot");
  assert.equal(isValidMultiPvPrefix([lines[0], { ...lines[2], multipv: 3 }], 10, canonicalPositionId(startFen), startFen), false,
    "a rank gap is never treated as a complete provisional prefix");
  assert.equal(isValidMultiPvPrefix(lines.slice(0, 3).map((line, index) => index === 1 ? { ...line, depth: 4 } : line), 10,
    canonicalPositionId(startFen), startFen), false, "provisional lines must have one depth");
  assert.equal(isCompleteMultiPvSnapshot(lines.slice(0, 3), 10, canonicalPositionId(startFen), startFen), false,
    "prefixes stay distinct from complete MultiPV sets");
});

test("mate versus centipawn candidates require comparable WDL unless mate fields establish the outcome", () => {
  const bestMate = { mate: 3, cp: null };
  const cpWithoutWdl = { cp: 120, mate: null };
  assert.equal(isCandidateSafe(bestMate, cpWithoutWdl), false);

  const bestMateWithWdl = { ...bestMate, wdl: [600, 300, 100] };
  const closeCpWithWdl = { ...cpWithoutWdl, wdl: [580, 320, 100] };
  const poorCpWithWdl = { ...cpWithoutWdl, wdl: [350, 350, 300] };
  assert.equal(isCandidateSafe(bestMateWithWdl, closeCpWithWdl), true);
  assert.equal(isCandidateSafe(bestMateWithWdl, poorCpWithWdl), false);

  const bestCp = { cp: 40, mate: null };
  const winningMate = { mate: 3, cp: null };
  assert.equal(isCandidateSafe(bestCp, winningMate), false, "mixed mate/cp scores need WDL data");
  assert.equal(isCandidateSafe(
    { ...bestCp, wdl: [500, 300, 200] },
    { ...winningMate, wdl: [500, 300, 200] }
  ), true, "comparable WDL confirms safety without inventing a cp delta");
  assert.equal(formatEvaluationDelta(bestCp, winningMate), "+0.40 → M3");
  assert.equal(formatEvaluationDelta({ cp: 50, mate: null }, { cp: 50, mate: null }), "0.00");
});

test("WDL distinguishes safe and unsafe alternatives when both lines report mate", () => {
  const best = { mate: 3, cp: null, wdl: [700, 200, 100] };
  const close = { mate: 5, cp: null, wdl: [680, 200, 120] };
  const differentOutcome = { mate: 5, cp: null, wdl: [500, 300, 200] };
  assert.equal(isCandidateSafe(best, close), true);
  assert.equal(isCandidateSafe(best, differentOutcome), false);
});

test("missing WDL permits mate-to-mate decisions, but blocks mixed mate/cp recommendations", () => {
  assert.equal(isCandidateSafe({ mate: 3, cp: null }, { mate: 5, cp: null }), true);
  assert.equal(isCandidateSafe({ mate: 3, cp: null }, { cp: 80, mate: null }), false);
  assert.equal(isCandidateSafe({ cp: 80, mate: null }, { mate: 3, cp: null }), false);
  assert.equal(isCandidateSafe({ cp: 80, mate: null }, { cp: 30, mate: null }), true);
});

test("a forced loss cannot pass mixed-score safety using deceptively close WDL", () => {
  assert.equal(isCandidateSafe(
    { cp: 0, mate: null, wdl: [500, 300, 200] },
    { cp: null, mate: -1, wdl: [480, 300, 220] }
  ), false);
});

test("configured centipawn loss limit is capped at half a pawn", () => {
  const best = { cp: 80, mate: null };
  const creative = { cp: 30, mate: null };
  assert.equal(evaluationSafetyLimit(best, 50), 50);
  assert.equal(evaluationSafetyLimit(best, 100), 50);
  assert.equal(evaluationSafetyLimit(best, 140), 50, "the configurable safety limit cannot exceed 0.50 pawn");
  assert.equal(isCandidateSafe(best, creative, 50), true);
  assert.equal(isCandidateSafe(best, { cp: 30, mate: null }, 60), true, "exactly 50 cp remains inside the hard limit");
  assert.equal(formatEvaluationDelta(best, { cp: 30, mate: null }), "−0.50");
  assert.equal(isCandidateSafe(best, { cp: 19, mate: null }, 60), false, "the configured limit is still enforced");
  assert.equal(isCandidateSafe(best, { cp: 29, mate: null }, 50), false);
  assert.equal(evaluationSafetyLimit({ cp: 150, mate: null }, 50), 50);
  assert.equal(isCandidateSafe({ cp: 150, mate: null }, { cp: 100, mate: null }, 50), true);
  assert.equal(isCandidateSafe({ cp: 150, mate: null }, { cp: 100, mate: null }, 100), true,
    "the 0.50-pawn boundary is allowed even if configuration requests more");
  assert.equal(isCandidateSafe({ cp: 150, mate: null }, { cp: 99, mate: null }, 100), false,
    "a gap greater than 0.50 pawn remains unsafe");
});

test("PV2 uses only the configured centipawn limit while creative safety keeps WDL checks", () => {
  const best = { cp: 120, mate: null, wdl: [800, 150, 50] };
  const underLimitLargeWdlDrop = { cp: 70, mate: null, wdl: [600, 150, 250] };
  assert.equal(isSecondMoveWithinThreshold(best, underLimitLargeWdlDrop, 100), true,
    "PV2 remains visible at the 0.50 cp boundary even though WDL falls sharply");
  assert.equal(isCandidateSafe(best, underLimitLargeWdlDrop, 100), false,
    "creative candidates retain the existing WDL safety guard");
  assert.equal(isSecondMoveWithinThreshold(best, { ...underLimitLargeWdlDrop, cp: 70 }, 100), true,
    "exactly 0.50 pawn is included");
  assert.equal(isSecondMoveWithinThreshold(best, { ...underLimitLargeWdlDrop, cp: 69 }, 100), false,
    "more than 0.50 pawn is excluded");
  assert.equal(isSecondMoveWithinThreshold({ mate: 3, cp: null, wdl: [700, 200, 100] },
    { mate: 5, cp: null, wdl: [680, 200, 120] }, 100), true,
    "same-outcome mate scores are checked as mates, never converted into centipawns");
  assert.equal(isSecondMoveWithinThreshold({ mate: 3, cp: null }, { cp: 10, mate: null }, 100), false,
    "mixed mate/cp scores without comparable WDL are not shown as a pawn comparison");
  assert.equal(isSecondMoveWithinThreshold({ mate: 3, cp: null }, { mate: -1, cp: null }, 100), false,
    "a forced win and forced loss are not presented as a safe pair");
});

test("WDL reduces the safety allowance when both lines have probabilities", () => {
  const best = { cp: 80, mate: null, wdl: [500, 300, 200] };
  const withinGuard = { cp: 50, mate: null, wdl: [450, 300, 250] };
  const outsideGuard = { cp: 50, mate: null, wdl: [440, 300, 260] };
  assert.equal(isCandidateSafe(best, withinGuard, 50), true);
  assert.equal(isCandidateSafe(best, outsideGuard, 50), false);
  assert.equal(isCandidateSafe(best, { cp: 50, mate: null }, 50), true);
});

test("rejects bound-only evaluations for creative recommendations", () => {
  const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const best = { fen, uci: "e2e4", cp: 30, mate: null, pv: "e2e4 d7d5" };
  const boundCandidate = { fen, uci: "b1c3", cp: 20, mate: null, bound: "upperbound", pv: "b1c3 d7d5 g1f3" };
  assert.equal(isCandidateSafe(best, boundCandidate), false);
});

test("finishes MultiPV from one common completed depth instead of mixing partial depths", () => {
  const originalWorker = globalThis.Worker;
  class FakeWorker {
    commands = [];
    postMessage(command) { this.commands.push(command); }
    terminate() {}
  }
  globalThis.Worker = FakeWorker;
  const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  let completed;
  const engine = new UciEngine("stockfish-full.js");
  try {
    engine.requestAnalysis({ fen, multipv: 2, depth: 20, onComplete: (lines) => { completed = lines; } });
    engine.handleLine("option name Hash type spin default 16 min 1 max 1024");
    engine.handleLine("uciok");
    engine.handleLine("readyok");
    engine.handleLine("info depth 20 multipv 1 score cp 20 pv e2e4 e7e5");
    engine.handleLine("info depth 20 multipv 2 score cp 15 pv d2d4 d7d5");
    engine.handleLine("info depth 19 multipv 1 score cp 24 pv e2e4 e7e5");
    engine.handleLine("bestmove e2e4");
    assert.deepEqual(completed.map((line) => [line.depth, line.multipv]), [[20, 1], [20, 2]]);
  } finally {
    engine.terminate();
    globalThis.Worker = originalWorker;
  }
});

test("reports a synchronous Worker startup failure instead of leaving a request pending", () => {
  const originalWorker = globalThis.Worker;
  globalThis.Worker = class { constructor() { throw new Error("Worker blocked"); } };
  const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  let errors = 0;
  const engine = new UciEngine("full.js", 10);
  try {
    engine.requestAnalysis({ fen, depth: 8, onError: () => { errors += 1; } });
    assert.equal(engine.pending, null);
    assert.equal(errors, 1);
  } finally {
    engine.terminate();
    globalThis.Worker = originalWorker;
  }
});

test("times out a Worker that never completes its UCI handshake", async () => {
  const originalWorker = globalThis.Worker;
  globalThis.Worker = class { postMessage() {} terminate() {} };
  const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const engine = new UciEngine("silent.js", 5);
  try {
    const error = await new Promise((resolve) => {
      engine.requestAnalysis({ fen, depth: 8, onError: resolve });
    });
    assert.match(error, /не ответил на запрос UCI/i);
    assert.equal(engine.pending, null);
    assert.equal(engine.worker, null);
  } finally {
    engine.terminate();
    globalThis.Worker = originalWorker;
  }
});

test("Full engine failure is surfaced without silently switching engines", () => {
  const originalWorker = globalThis.Worker;
  const workers = [];
  class FakeWorker {
    commands = [];
    constructor(url) { this.url = url; workers.push(this); }
    postMessage(command) { this.commands.push(command); }
    terminate() {}
  }
  globalThis.Worker = FakeWorker;
  const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  let completed = 0;
  const engine = new UciEngine("full.js", 1000);
  let failure = "";
  try {
    engine.requestAnalysis({ fen, depth: 8, onComplete: () => { completed += 1; }, onError: (message) => { failure = message; } });
    const fullWorker = workers[0];
    fullWorker.onerror({ message: "RuntimeError: unreachable" });
    assert.equal(workers.length, 1);
    assert.equal(engine.scriptUrl, "full.js");
    assert.match(failure, /RuntimeError: unreachable/);

    fullWorker.onmessage({ data: "uciok" });
    fullWorker.onerror({ message: "late error" });
    assert.equal(engine.ready, false);
    assert.equal(engine.worker, null);
    assert.equal(completed, 0);
  } finally {
    engine.terminate();
    globalThis.Worker = originalWorker;
  }
});

test("chooses the lowest-ranked safe quiet Stockfish alternative from #3 onward", () => {
  const lines = completedLines(40, [100, 95, 80, 50]);
  const selected = selectStockfishAlternative(lines, {
    expectedPvs: 4, positionId: canonicalPositionId(startFen), fen: startFen
  });
  assert.equal(selected.uci, "c2c4");
  assert.equal(selected.multipv, 4);
  assert.equal(selected.loss, 50);
  assert.equal(selected.cp, lines[3].cp);
  assert.equal(selected.pv, lines[3].pv);
});

test("selects the most unusual safe candidate in the investigated range, without exceeding safety", () => {
  const moves = ["e2e4", "d2d4", "g1f3", "c2c4", "b1c3", "g2g3", "e2e3", "d2d3"];
  const lines = moves.map((uci, index) => ({
    fen: startFen,
    positionId: canonicalPositionId(startFen),
    depth: 32,
    multipv: index + 1,
    cp: [40, 35, 34, 32, 30, 27, 24, 20][index],
    mate: null,
    wdl: [390, 390, 220],
    uci,
    pv: uci + " d7d5",
    bound: null
  }));
  const selected = selectStockfishAlternative(lines, {
    expectedPvs: lines.length, positionId: canonicalPositionId(startFen), fen: startFen
  });
  assert.equal(selected.uci, "d2d3");
  assert.equal(selected.multipv, 8);

  const unsafeLast = lines.slice(0, 5).map((line, index) => ({
    ...line, multipv: index + 1, cp: [40, 35, 30, 25, -61][index]
  }));
  assert.equal(selectStockfishAlternative(unsafeLast, {
    expectedPvs: 5, positionId: canonicalPositionId(startFen), fen: startFen
  }).multipv, 4);
});

test("mate-ranked alternatives keep mate data and never receive a fabricated cp loss", () => {
  const lines = completedLines(40).map((line, index) => ({
    ...line,
    cp: null,
    mate: [3, 4, 5, -1][index],
    wdl: null
  }));
  const selected = selectStockfishAlternative(lines, {
    expectedPvs: 4, positionId: canonicalPositionId(startFen), fen: startFen
  });
  assert.equal(selected.uci, "g1f3");
  assert.equal(selected.mate, 5);
  assert.equal(selected.loss, Infinity);
  assert.equal(formatEvaluationDelta(lines[0], selected), "M3 → M5");
});

test("rejects unsafe lower ranked candidates regardless of tactical or sacrifice motifs", () => {
  const lines = completedLines(40, [60, 55, -45, -50]);
  assert.equal(selectStockfishAlternative(lines, { expectedPvs: 4, fen: startFen }), null);
});

test("does not publish an incomplete, mixed-depth, bound, or foreign-position MultiPV snapshot", () => {
  const lines = completedLines(40);
  assert.equal(isCompleteMultiPvSnapshot(lines, 4, canonicalPositionId(startFen), startFen), true);
  assert.equal(selectStockfishAlternative(lines.slice(0, 3), { expectedPvs: 4, fen: startFen }), null);
  assert.equal(selectStockfishAlternative(lines.map((line, i) => i === 3 ? { ...line, depth: 39 } : line), { expectedPvs: 4, fen: startFen }), null);
  assert.equal(selectStockfishAlternative(lines.map((line, i) => i === 2 ? { ...line, bound: "lowerbound" } : line), { expectedPvs: 4, fen: startFen }), null);
  assert.equal(selectStockfishAlternative(lines.map((line, i) => i === 2 ? { ...line, fen: "4k3/8/8/8/8/8/8/4K3 w - - 0 1" } : line), { expectedPvs: 4, fen: startFen }), null);
});

test("converts a legal UCI principal variation to SAN", () => {
  assert.deepEqual(
    readPrincipalVariation("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", "e2e4 e7e5 g1f3"),
    ["e4", "e5", "Nf3"]
  );
});

test("groups move history using the position's side to move and fullmove number", () => {
  const makePath = (fen, moves) => {
    const game = new Chess(fen);
    let parent = { fen: game.fen(), parent: null, move: null };
    return moves.map((uci) => {
      const move = game.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci[4]
      });
      const node = { fen: game.fen(), parent, move };
      parent = node;
      return node;
    });
  };

  const regular = groupMoveHistory(makePath(
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    ["e2e4", "e7e5", "g1f3"]
  ));
  assert.deepEqual(regular.map(({ prefix, white, black }) => [prefix, white?.move.san, black?.move.san]), [
    ["1.", "e4", "e5"],
    ["2.", "Nf3", undefined]
  ]);

  const blackToMove = groupMoveHistory(makePath(
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 42",
    ["e7e5", "g1f3", "b8c6"]
  ));
  assert.deepEqual(blackToMove.map(({ prefix, white, black }) => [prefix, white?.move.san, black?.move.san]), [
    ["42...", undefined, "e5"],
    ["43.", "Nf3", "Nc6"]
  ]);
});

test("builds a full FEN from an editor board and validates both kings", () => {
  const game = new Chess();
  const fen = positionFromEditor(game.board(), "w", { K: true, Q: true, k: true, q: true }, "-");
  assert.equal(fen, game.fen());
  assert.equal(positionFromEditor(game.board(), "b", { K: true, Q: true, k: true, q: true }, "e3", 17, 42),
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq e3 17 42");
  assert.equal(validatePositionFen(fen).fen(), game.fen());
  assert.throws(() => validatePositionFen("8/8/8/8/8/8/8/8 w - - 0 1"), /king/i);
  assert.throws(() => validatePositionFen("4k3/8/8/8/8/8/4r3/4K3 b - - 0 1"), /side that does not move|не ходит/i);
  assert.throws(() => validatePositionFen("8/8/8/8/8/8/4k3/4K3 w - - 0 1"), /adjacent|соседних/i);
  assert.throws(() => validatePositionFen("7k/NNNNNNNN/NNNNNNNN/8/8/8/8/K7 w - - 0 1"), /piece|фигур/i);
  assert.throws(() => validatePositionFen("4k3/8/8/8/8/8/8/4K3 w K - 0 1"), /castling|рокировки/i);
  assert.throws(() => validatePositionFen("4k3/8/8/8/8/8/8/4K3 w - e3 0 1"), /en.passant|проходе/i);
  assert.throws(() => validatePositionFen("4k3/8/8/4p3/8/8/8/4K3 w - e6 2 2"), /halfmove|полуходов/i);
  assert.doesNotThrow(() => validatePositionFen("4k3/8/8/4p3/8/8/8/4K3 w - e6 0 2"));
});

test("canonical position ID normalizes a non-capturable en-passant field", () => {
  const withIrrelevantEp = "4k3/8/8/8/4P3/8/8/4K3 b - e3 0 1";
  const withoutEp = "4k3/8/8/8/4P3/8/8/4K3 b - - 0 1";
  assert.equal(canonicalPositionId(withIrrelevantEp), canonicalPositionId(withoutEp));
  assert.equal(canonicalPositionId("4k3/8/8/8/4P3/8/8/4K3 b - - 0 7"), canonicalPositionId(withoutEp));
});

test("recognizes terminal positions and reports claimable draws without treating them as terminal", () => {
  const mate = new Chess("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3");
  assert.deepEqual(getPositionOutcome(mate), { type: "checkmate", winner: "b" });

  const stalemate = new Chess("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
  assert.deepEqual(getPositionOutcome(stalemate), { type: "stalemate" });

  const insufficient = new Chess("4k3/8/8/8/8/8/8/4K3 w - - 0 1");
  assert.deepEqual(getPositionOutcome(insufficient), { type: "draw", reason: "insufficient-material" });

  const fiftyMove = new Chess("7k/8/8/8/8/8/8/KR6 w - - 100 1");
  assert.deepEqual(getPositionOutcome(fiftyMove), { type: "claimable-draw", reason: "fifty-move-rule" });
  const seventyFiveMove = new Chess("7k/8/8/8/8/8/8/KR6 w - - 150 1");
  assert.deepEqual(getPositionOutcome(seventyFiveMove), { type: "draw", reason: "seventy-five-move-rule" });
  const checkmateAtSeventyFive = new Chess("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 150 3");
  assert.deepEqual(getPositionOutcome(checkmateAtSeventyFive), { type: "checkmate", winner: "b" });

  const repeatedFen = "7k/8/8/8/8/8/8/KR6 w - - 0 1";
  assert.deepEqual(getPositionOutcome(new Chess(repeatedFen), [repeatedFen, repeatedFen]),
    { type: "claimable-draw", reason: "threefold-repetition" });
  assert.equal(getPositionOutcome(new Chess(repeatedFen), [repeatedFen]), null);
  assert.deepEqual(getPositionOutcome(new Chess(repeatedFen), [repeatedFen, repeatedFen, repeatedFen, repeatedFen]),
    { type: "draw", reason: "fivefold-repetition" });
});
