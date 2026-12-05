import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import {
  chooseCreativeCandidate,
  evaluationSafetyLimit,
  evaluationLoss,
  formatEvaluation,
  groupMoveHistory,
  getPositionOutcome,
  inspectLine,
  isCandidateSafe,
  positionFromEditor,
  readPrincipalVariation,
  validateCreativeCandidate,
  validatePositionFen
} from "../src/core.js";
import { parseInfoLine } from "../src/uciEngine.js";

test("parses UCI MultiPV score, depth, WDL and principal variation", () => {
  const parsed = parseInfoLine("info depth 14 seldepth 18 multipv 3 score cp 42 nodes 8800 wdl 390 480 130 pv e2e4 c7c5 g1f3");
  assert.equal(parsed.depth, 14);
  assert.equal(parsed.multipv, 3);
  assert.equal(parsed.cp, 42);
  assert.equal(parsed.mate, null);
  assert.deepEqual(parsed.wdl, [390, 480, 130]);
  assert.equal(parsed.uci, "e2e4");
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

test("rechecks creative safety against the strongest move from deeper MultiPV", () => {
  const lines = [
    { uci: "e2e4", cp: 140, mate: null },
    { uci: "d2d4", cp: 160, mate: null },
    { uci: "b1c3", cp: 100, mate: null }
  ];
  const rejected = validateCreativeCandidate(lines, "b1c3", 50);
  assert.equal(rejected.best.uci, "d2d4");
  assert.equal(rejected.creative, null);

  const accepted = validateCreativeCandidate([
    lines[1],
    { uci: "b1c3", cp: 125, mate: null }
  ], "b1c3", 50);
  assert.equal(accepted.best.uci, "d2d4");
  assert.equal(accepted.creative.uci, "b1c3");

  assert.equal(validateCreativeCandidate(lines, "d2d4", 50).creative, null);
  assert.equal(validateCreativeCandidate(lines, "g1f3", 50).creative, null);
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
