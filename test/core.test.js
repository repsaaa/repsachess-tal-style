import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import {
  chooseCreativeCandidate,
  evaluationBarAnchor,
  evaluationSafetyLimit,
  evaluationLoss,
  formatEvaluation,
  groupMoveHistory,
  getPositionOutcome,
  inspectLine,
  isCandidateSafe,
  positionFromEditor,
  readPrincipalVariation,
  validatePositionFen
} from "../src/core.js";
import { parseInfoLine, UciEngine } from "../src/uciEngine.js";

test("parses UCI MultiPV score, depth, WDL and principal variation", () => {
  const parsed = parseInfoLine("info depth 14 seldepth 18 multipv 3 score cp 42 nodes 8800 wdl 390 480 130 pv e2e4 c7c5 g1f3");
  assert.equal(parsed.depth, 14);
  assert.equal(parsed.multipv, 3);
  assert.equal(parsed.cp, 42);
  assert.equal(parsed.mate, null);
  assert.deepEqual(parsed.wdl, [390, 480, 130]);
  assert.equal(parsed.uci, "e2e4");
  const bound = parseInfoLine("info depth 15 seldepth 21 multipv 2 score cp -33 upperbound pv d2d4 d7d5");
  assert.equal(bound.seldepth, 21);
  assert.equal(bound.bound, "upperbound");
});

test("formats centipawn and mate evaluations from the side-to-move perspective", () => {
  assert.equal(formatEvaluation({ cp: 82 }), "+0.82");
  assert.equal(formatEvaluation({ cp: -82 }), "−0.82");
  assert.equal(formatEvaluation({ cp: 0 }), "0.00");
  assert.equal(formatEvaluation({ mate: 3 }), "M3");
  assert.equal(formatEvaluation({ mate: -4 }), "−M4");
  assert.equal(formatEvaluation({ cp: 82 }, "b"), "−0.82");
  assert.equal(formatEvaluation({ mate: 3 }, "b"), "−M3");
  assert.equal(formatEvaluation({ mate: -4 }, "b"), "M4");
});

test("orients the white evaluation region toward white's side after flipping the board", () => {
  assert.equal(evaluationBarAnchor(false), "bottom");
  assert.equal(evaluationBarAnchor(true), "top");
});

test("mate-distance loss prefers faster wins and slower losses", () => {
  assert.equal(evaluationLoss({ mate: 3 }, { mate: 2 }), 0);
  assert.equal(evaluationLoss({ mate: 3 }, { mate: 5 }), 200);
  assert.equal(evaluationLoss({ mate: -3 }, { mate: -5 }), 0);
  assert.equal(evaluationLoss({ mate: -3 }, { mate: -2 }), 100);
  assert.equal(evaluationLoss({ mate: 3 }, { cp: 250, mate: null }), Infinity);
  assert.equal(evaluationLoss({ mate: -3 }, { cp: -250, mate: null }), 0);
});

test("deeper safety uses the same reduced limit for near-equal positions", () => {
  const best = { cp: 80, mate: null };
  const creative = { cp: 40, mate: null };
  assert.equal(evaluationSafetyLimit(best, 50), 35);
  assert.equal(isCandidateSafe(best, creative, 50), false);
  assert.equal(evaluationSafetyLimit({ cp: 150, mate: null }, 50), 50);
  assert.equal(isCandidateSafe({ cp: 150, mate: null }, { cp: 100, mate: null }, 50), true);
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
  const engine = new UciEngine("stockfish-lite.js");
  try {
    engine.requestAnalysis({ fen, multipv: 2, depth: 20, onComplete: (lines) => { completed = lines; } });
    engine.handleLine("option name Hash type spin default 16 min 1 max 1024");
    engine.handleLine("uciok");
    engine.handleLine("readyok");
    engine.handleLine("info depth 14 multipv 1 score cp 20 pv e2e4 e7e5");
    engine.handleLine("info depth 14 multipv 2 score cp 15 pv d2d4 d7d5");
    engine.handleLine("info depth 15 multipv 1 score cp 24 pv e2e4 e7e5");
    engine.handleLine("bestmove e2e4");
    assert.deepEqual(completed.map((line) => [line.depth, line.multipv]), [[14, 1], [14, 2]]);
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
  const engine = new UciEngine("full.js", null, 10);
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
  const engine = new UciEngine("silent.js", null, 5);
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

test("ignores late messages from a replaced Worker after falling back", () => {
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
  const engine = new UciEngine("full.js", "lite.js", 1000);
  try {
    engine.requestAnalysis({ fen, depth: 8, onComplete: () => { completed += 1; } });
    const fullWorker = workers[0];
    fullWorker.onerror({ message: "full unavailable" });
    const liteWorker = workers[1];
    assert.equal(engine.scriptUrl, "lite.js");

    fullWorker.onmessage({ data: "uciok" });
    fullWorker.onerror({ message: "late error" });
    assert.equal(engine.ready, false);
    assert.equal(engine.worker, liteWorker);
    assert.equal(liteWorker.commands.includes("isready"), false);

    liteWorker.onmessage({ data: "option name Hash type spin default 16 min 1 max 1024" });
    liteWorker.onmessage({ data: "uciok" });
    liteWorker.onmessage({ data: "readyok" });
    liteWorker.onmessage({ data: "info depth 8 multipv 1 score cp 20 pv e2e4 e7e5" });
    liteWorker.onmessage({ data: "bestmove e2e4" });
    assert.equal(completed, 1);
  } finally {
    engine.terminate();
    globalThis.Worker = originalWorker;
  }
});

test("uses the complete available PV and does not call the supplied Rb1 exchange a sacrifice", () => {
  const fen = "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7";
  const game = new Chess(fen);
  const pv = [game.move({ from: "a1", to: "b1" }).lan];
  for (let ply = 0; ply < 30 && !game.isGameOver(); ply += 1) {
    const legal = game.moves({ verbose: true });
    const move = legal[(ply * 7 + 3) % legal.length];
    pv.push(game.move({ from: move.from, to: move.to, promotion: move.promotion }).lan);
  }
  const details = inspectLine(fen, pv.join(" "));
  assert.ok(details.parsedPlies > 8);
  assert.equal(details.firstMove.san, "Rb1");
  assert.equal(details.offeredSacrifice, null);
  assert.equal(details.rootChecks, 0);
  assert.equal(chooseCreativeCandidate([
    { fen, multipv: 1, uci: "d1e2", cp: 28, mate: null, pv: "d1e2 c8f5" },
    { fen, multipv: 2, uci: "a1b1", cp: 20, mate: null, pv: pv.join(" ") }
  ]), null);
});

test("does not classify a queen trade followed by recapture as a sacrifice", () => {
  const fen = "7k/8/4q3/8/2Q5/8/8/K2R4 w - - 0 1";
  const candidate = {
    fen,
    multipv: 2,
    uci: "c4d5",
    cp: 10,
    mate: null,
    pv: "c4d5 e6d5 d1d5"
  };
  const details = inspectLine(fen, candidate.pv);
  assert.equal(details.acceptedSacrifice, true);
  assert.equal(details.materialLoss, 0);
  assert.equal(details.sacrificeRecovered, true);
  assert.equal(chooseCreativeCandidate([
    { fen, multipv: 1, uci: "d1d8", cp: 10, mate: null, pv: "d1d8 e6d8" },
    candidate
  ]), null);
});

test("does not award creativity for an opponent promotion", () => {
  const fen = "7k/8/8/8/8/8/6p1/K7 w - - 0 1";
  const line = inspectLine(fen, "a1a2 g2g1q");
  assert.equal(line.rootPromotions, 0);
  assert.equal(line.opponentPromotions, 1);
  assert.equal(chooseCreativeCandidate([
    { fen, multipv: 1, uci: "a1b1", cp: 0, mate: null, pv: "a1b1 h8g8" },
    { fen, multipv: 2, uci: "a1a2", cp: 0, mate: null, pv: "a1a2 g2g1q" }
  ]), null);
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

test("detects material loss and tactical signals in an engine line", () => {
  const details = inspectLine(
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    "e2e4 d7d5 d2d4 d5e4 g1f3 g8f6"
  );
  assert.equal(details.materialLoss, 1);
  assert.equal(details.captures, 1);
  assert.equal(details.parsedPlies, 6);
});

test("selects a tactical third candidate inside the safety limit", () => {
  const fen = "4k3/8/8/8/8/8/8/KR6 w - - 0 1";
  const candidates = [
    { fen, multipv: 1, uci: "b1b2", cp: 30, mate: null, pv: "b1b2 e8d8" },
    { fen, multipv: 2, uci: "a1a2", cp: 25, mate: null, pv: "a1a2 e8d8" },
    { fen, multipv: 3, uci: "b1b8", cp: 15, mate: null, pv: "b1b8 e8f7 b8b7 f7e6" },
    { fen, multipv: 4, uci: "b1b3", cp: -80, mate: null, pv: "b1b3 e8d8" }
  ];
  assert.equal(inspectLine(fen, candidates[2].pv).checks, 2);
  assert.equal(evaluationLoss(candidates[0], candidates[2]), 15);
  assert.equal(chooseCreativeCandidate(candidates, 50)?.multipv, 3);
  assert.equal(chooseCreativeCandidate(candidates, 10), null);
  const overLimitTactic = { ...candidates[2], multipv: 4, cp: -25 };
  assert.equal(evaluationLoss(candidates[0], overLimitTactic), 55);
  assert.equal(chooseCreativeCandidate([candidates[0], overLimitTactic], 50), null);
});

test("reselects safe creative moves from deeper MultiPV and recomputes their tactics", () => {
  const fen = "4k3/8/8/8/8/8/8/KR6 w - - 0 1";
  const refined = [
    { fen, uci: "b1b2", cp: 160, mate: null, pv: "b1b2 e8d8" },
    { fen, uci: "b1a1", cp: 100, mate: null, pv: "b1a1 e8d8" },
    { fen, uci: "b1b8", cp: 125, mate: null, pv: "b1b8 e8f7 b8b7 f7e6" }
  ];
  const selected = chooseCreativeCandidate(refined, 50);
  assert.equal(selected?.uci, "b1b8");
  assert.equal(selected?.loss, 35);
  assert.equal(selected?.signals.checks, 2);

  const staleTactic = chooseCreativeCandidate([
    refined[0],
    { ...refined[2], cp: 150, pv: "b1b8 e8d8" }
  ], 50);
  assert.equal(staleTactic, null);
});

test("ignores quiet alternatives and isolated checks as creative recommendations", () => {
  const openingFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const quietLines = [
    { fen: openingFen, uci: "e2e4", cp: 25, mate: null, pv: "e2e4 d7d5 g1f3 g8f6" },
    { fen: openingFen, uci: "b1c3", cp: 20, mate: null, pv: "b1c3 d7d5 g1f3 g8f6" }
  ];
  assert.equal(chooseCreativeCandidate(quietLines), null);

  const checkFen = "4k3/8/8/8/8/8/8/K3R3 w - - 0 1";
  const checkLines = [
    { fen: checkFen, uci: "e1e2", cp: 20, mate: null, pv: "e1e2 e8d8" },
    { fen: checkFen, uci: "e1e7", cp: 15, mate: null, pv: "e1e7 e8d8" }
  ];
  assert.equal(chooseCreativeCandidate(checkLines), null);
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
