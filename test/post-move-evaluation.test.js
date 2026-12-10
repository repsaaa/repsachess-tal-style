import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { START_FEN, canonicalPositionId, evaluationBarFill, formatWhitePerspectiveEvaluation, getTerminalPositionOutcome, positionAfterUci } from "../src/core.js";
import { capturePlayedMoveEvaluation, evaluationForCurrentPosition, finalizeUnavailablePostMoveEvaluations,
  evaluationStatusText, positionEvaluationForNode, terminalPositionEvaluation } from "../src/postMoveEvaluation.js";

const CONFIG = { profile: "progressive", depth: 10, maxLoss: 50, engine: "full" };
const CONFIG_KEY = JSON.stringify(CONFIG);
const ENGINE = "Stockfish 19 Full";

function legalFirstUci(fen) {
  return new Chess(fen).moves({ verbose: true })[0].lan;
}

function evaluatedChild(fen, uci, cp, wdl, mate = null, depth = 10) {
  const resultingFen = positionAfterUci(fen, uci);
  const resultingPositionId = canonicalPositionId(resultingFen);
  const reply = legalFirstUci(resultingFen);
  return {
    sourceFen: new Chess(fen).fen(), sourcePositionId: canonicalPositionId(fen),
    rootAnalysisId: 7, rootDepth: depth, rootGeneration: 1, uci,
    resultingFen, resultingPositionId, engineVersion: ENGINE, configKey: CONFIG_KEY, depth,
    line: { fen: resultingFen, positionId: resultingPositionId, analysisId: 7, depth, multipv: 1,
      uci: reply, pv: reply, cp, mate, wdl }
  };
}

function makeSnapshot(fen) {
  const moves = new Chess(fen).moves({ verbose: true }).slice(0, 3);
  const positionId = canonicalPositionId(fen);
  const cpValues = [23, 18, 15];
  const candidates = moves.map((move, index) => {
    const childFen = positionAfterUci(fen, move.lan);
    return {
      fen, positionId, analysisId: 7, configKey: CONFIG_KEY, source: "stockfish", depth: 10,
      multipv: index + 1, uci: move.lan, pv: move.lan, cp: cpValues[index], mate: null,
      wdl: [620 - index * 20, 280 + index * 20, 100],
      afterMoveEvaluation: evaluatedChild(fen, move.lan, [70, 40, 20][index], [700, 200, 100])
    };
  });
  return { source: "stockfish", positionId, configKey: CONFIG_KEY, objectiveDepth: 10,
    analysisId: 7, expectedPvs: candidates.length, candidates, best: candidates[0],
    second: candidates[1], creative: candidates[2] };
}

function makeNode(fen, parent, uci, postMoveEvaluation) {
  const game = new Chess(parent.fen);
  const move = game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return { fen, parent, move, postMoveEvaluation };
}

for (const [label, fen, role] of [
  ["white best", START_FEN, "best"], ["white second", START_FEN, "second"], ["white creative", START_FEN, "creative"],
  ["black best", START_FEN.replace(" w ", " b "), "best"], ["black second", START_FEN.replace(" w ", " b "), "second"],
  ["black creative", START_FEN.replace(" w ", " b "), "creative"]
]) {
  test(`played ${label} preserves that candidate's real child-FEN cp and WDL on its history node`, () => {
    const snapshot = makeSnapshot(fen);
    const selected = snapshot[role];
    const afterFen = positionAfterUci(fen, selected.uci);
    const evaluation = capturePlayedMoveEvaluation(snapshot, fen, selected.uci, afterFen, CONFIG);
    assert.ok(evaluation);
    assert.equal(evaluation.line.cp, role === "best" ? 70 : role === "second" ? 40 : 20);
    assert.equal(evaluation.line.mate, null);
    assert.deepEqual(evaluation.line.wdl, [700, 200, 100]);
    assert.equal(evaluation.sourceTurn, new Chess(fen).turn());

    const node = makeNode(afterFen, { fen }, selected.uci, evaluation);
    assert.equal(positionEvaluationForNode(node, afterFen, CONFIG), evaluation);
    // A fresh search belongs to this new FEN; it supplies new recommendations independently.
    const newRootResult = { fen: afterFen, objectiveDepth: 3, best: { cp: -28, wdl: [300, 400, 300] } };
    assert.equal(newRootResult.best.cp, -28);
    assert.equal(positionEvaluationForNode(node, afterFen, CONFIG).line.cp, evaluation.line.cp);
  });
}

test("mate child result retains actual mate and WDL without cp conversion", () => {
  const snapshot = makeSnapshot(START_FEN);
  snapshot.best.afterMoveEvaluation = evaluatedChild(START_FEN, snapshot.best.uci, null, [980, 20, 0], 3);
  const afterFen = positionAfterUci(START_FEN, snapshot.best.uci);
  const evaluation = capturePlayedMoveEvaluation(snapshot, START_FEN, snapshot.best.uci, afterFen, CONFIG);
  assert.ok(evaluation);
  assert.equal(evaluation.line.cp, null);
  assert.equal(evaluation.line.mate, 3);
  assert.deepEqual(evaluation.line.wdl, [980, 20, 0]);
});

test("a played stalemating hint retains the actual terminal result without a fabricated score or PV", () => {
  const sourceFen = "k7/8/2K5/1Q6/8/8/8/8 w - - 0 1";
  const uci = "b5b6";
  const resultingFen = positionAfterUci(sourceFen, uci);
  const terminalOutcome = getTerminalPositionOutcome(resultingFen);
  assert.deepEqual(terminalOutcome, { type: "stalemate", winner: null });
  const candidate = {
    fen: sourceFen, positionId: canonicalPositionId(sourceFen), analysisId: 7, configKey: CONFIG_KEY,
    source: "stockfish", depth: 10, multipv: 1, uci, pv: uci, cp: 0, mate: null, wdl: null,
    afterMoveStatus: "ready",
    afterMoveEvaluation: {
      sourceFen, sourcePositionId: canonicalPositionId(sourceFen), rootAnalysisId: 7, rootDepth: 10,
      rootGeneration: 1, uci, resultingFen, resultingPositionId: canonicalPositionId(resultingFen),
      engineVersion: ENGINE, configKey: CONFIG_KEY, depth: 10, line: null, terminalOutcome, moverColor: "w",
      terminalHistoryFens: []
    }
  };
  const result = { source: "stockfish", positionId: canonicalPositionId(sourceFen), configKey: CONFIG_KEY,
    analysisId: 7, candidates: [candidate], best: candidate, second: null, creative: null };
  const captured = capturePlayedMoveEvaluation(result, sourceFen, uci, resultingFen, CONFIG);
  assert.ok(captured);
  assert.equal(captured.line, null);
  assert.equal(captured.terminalOutcome.type, "stalemate");
  const node = makeNode(resultingFen, { fen: sourceFen }, uci, captured);
  assert.equal(positionEvaluationForNode(node, resultingFen, CONFIG), captured);
  assert.deepEqual(evaluationForCurrentPosition(node, resultingFen, CONFIG).candidate, {
    terminalOutcome: { type: "stalemate", winner: null }
  });
  assert.equal(evaluationBarFill({ terminalOutcome }, "b"), 50);
  assert.equal(formatWhitePerspectiveEvaluation({ terminalOutcome }, "b"), "Пат · ничья");
});

test("current-position evaluation reports actual terminal outcomes without a saved recommendation", () => {
  const terminals = [
    ["white wins by checkmate", "7k/6Q1/6K1/8/8/8/8/8 b - - 0 1", [], "checkmate", "Мат · победа белых", 96],
    ["black wins by checkmate", "rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3", [], "checkmate", "Мат · победа чёрных", 4],
    ["stalemate", "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1", [], "stalemate", "Пат · ничья", 50],
    ["automatic 75-move draw", "7k/8/8/8/8/8/8/KR6 w - - 150 1", [], "draw", "Ничья", 50],
    ["automatic fivefold repetition", "7k/8/8/8/8/8/8/KR6 w - - 0 1",
      ["7k/8/8/8/8/8/8/KR6 w - - 0 1", "7k/8/8/8/8/8/8/KR6 w - - 0 1",
        "7k/8/8/8/8/8/8/KR6 w - - 0 1", "7k/8/8/8/8/8/8/KR6 w - - 0 1"], "draw", "Ничья", 50]
  ];
  for (const [label, fen, history, type, text, fill] of terminals) {
    const view = terminalPositionEvaluation(fen, history);
    assert.ok(view, label);
    assert.equal(view.terminalOutcome.type, type, label);
    assert.equal(view.candidate.cp, undefined, "no centipawn score is fabricated");
    assert.equal(view.candidate.wdl, undefined, "no WDL is fabricated");
    assert.equal(formatWhitePerspectiveEvaluation(view.candidate, view.turn), text, label);
    assert.equal(evaluationBarFill(view.candidate, view.turn), fill, label);
    assert.equal(evaluationBarFill(view.candidate, view.turn), evaluationBarFill(view.candidate, view.turn === "w" ? "b" : "w"),
      "terminal score fill does not change with side-to-move display or board orientation");
  }
  assert.equal(terminalPositionEvaluation("7k/8/8/8/8/8/8/KR6 w - - 100 1"), null,
    "claimable draws remain playable and are not represented as an automatic terminal result");
});

test("the current-FEN scale holds the played-line forecast through equal depth, then accepts a strictly deeper search", () => {
  const snapshot = makeSnapshot(START_FEN);
  const uci = snapshot.best.uci;
  const afterFen = positionAfterUci(START_FEN, uci);
  snapshot.best.afterMoveEvaluation = evaluatedChild(START_FEN, uci, -23, [650, 240, 110]);
  const evaluation = capturePlayedMoveEvaluation(snapshot, START_FEN, uci, afterFen, CONFIG);
  const node = makeNode(afterFen, { fen: START_FEN }, uci, evaluation);

  const samePositionSearch = (objectiveDepth, cp, wdl) => ({
    source: "stockfish", positionId: canonicalPositionId(afterFen), configKey: CONFIG_KEY, objectiveDepth,
    best: { cp, mate: null, wdl }
  });
  const earlyNewSearch = samePositionSearch(3, -28, [300, 400, 300]);
  const held = evaluationForCurrentPosition(node, afterFen, CONFIG, earlyNewSearch);
  assert.equal(held.candidate.cp, -23, "saved child-FEN Stockfish score remains +0.23 from White's perspective while a shallower root search is running");
  assert.deepEqual(held.candidate.wdl, [650, 240, 110], "the scale uses WDL from the same saved child line");
  assert.equal(held.turn, "b", "after e4, score conversion uses the resulting side-to-move exactly once");
  assert.equal(held.source, "stockfish");

  const equalDepthSearch = samePositionSearch(10, -28, [300, 400, 300]);
  equalDepthSearch.best = { cp: -28, mate: null, wdl: [590, 260, 150] };
  const equalDepth = evaluationForCurrentPosition(node, afterFen, CONFIG, equalDepthSearch);
  assert.equal(equalDepth.candidate.cp, -23, "equal-depth root MultiPV (+0.28 for White) cannot replace the saved child forecast (+0.23)");
  assert.deepEqual(equalDepth.candidate.wdl, [650, 240, 110]);
  assert.equal(formatWhitePerspectiveEvaluation(equalDepth.candidate, equalDepth.turn), "+0.23");
  assert.equal(formatWhitePerspectiveEvaluation(equalDepthSearch.best, equalDepth.turn), "+0.28");
  assert.equal(evaluationBarFill(equalDepth.candidate, equalDepth.turn), evaluationBarFill(held.candidate, held.turn),
    "the displayed WDL scale does not jump when the root search reaches the saved depth");
  assert.ok(Math.abs(evaluationBarFill(equalDepth.candidate, equalDepth.turn) - 25.16) < 1e-10,
    "the displayed scale fill remains the saved child WDL (23% expected score for White)");

  const mismatchedConfig = { ...samePositionSearch(20, -40, [500, 300, 200]), configKey: "different-config" };
  assert.equal(evaluationForCurrentPosition(node, afterFen, CONFIG, mismatchedConfig).candidate.cp, -23,
    "a deeper search with a different configuration cannot overwrite the exact saved forecast");

  const newer = samePositionSearch(11, -12, [350, 450, 200]);
  const updated = evaluationForCurrentPosition(node, afterFen, CONFIG, newer);
  assert.equal(updated.candidate.cp, -12, "a newer/deeper actual search for the current FEN can replace the cached child score");
  assert.deepEqual(updated.candidate.wdl, [350, 450, 200]);
  assert.equal(updated.cached, null);
});

test("an unrecommended move does not inherit another move's child evaluation", () => {
  const snapshot = makeSnapshot(START_FEN);
  const afterFen = positionAfterUci(START_FEN, "c2c4");
  assert.equal(capturePlayedMoveEvaluation(snapshot, START_FEN, "c2c4", afterFen, CONFIG), null);
});

test("child evaluation is rejected for Cloud Eval, stale FEN, configuration, and branch mismatch", () => {
  const snapshot = makeSnapshot(START_FEN);
  const uci = snapshot.best.uci;
  const afterFen = positionAfterUci(START_FEN, uci);
  assert.equal(capturePlayedMoveEvaluation({ ...snapshot, source: "lichess-cloud-eval" }, START_FEN, uci, afterFen, CONFIG), null);
  assert.equal(capturePlayedMoveEvaluation(snapshot, START_FEN.replace(" w ", " b "), uci, afterFen, CONFIG), null);
  assert.equal(capturePlayedMoveEvaluation(snapshot, START_FEN, uci, positionAfterUci(START_FEN, "d2d4"), CONFIG), null);
  assert.equal(capturePlayedMoveEvaluation(snapshot, START_FEN, uci, afterFen, { ...CONFIG, depth: 40 }), null);

  const evaluation = capturePlayedMoveEvaluation(snapshot, START_FEN, uci, afterFen, CONFIG);
  const wrongBranch = makeNode(positionAfterUci(START_FEN, "d2d4"), { fen: START_FEN }, uci, evaluation);
  assert.equal(positionEvaluationForNode(wrongBranch, wrongBranch.fen, CONFIG), null);
  const mismatchedNode = { ...makeNode(afterFen, { fen: START_FEN }, uci, evaluation), fen: positionAfterUci(START_FEN, "d2d4") };
  assert.equal(positionEvaluationForNode(mismatchedNode, mismatchedNode.fen, CONFIG), null);
});

test("sibling branches keep separate child evaluations and missing branch data stays empty", () => {
  const root = { fen: START_FEN };
  const snapshot = makeSnapshot(START_FEN);
  const bestFen = positionAfterUci(START_FEN, snapshot.best.uci);
  const bestEval = capturePlayedMoveEvaluation(snapshot, START_FEN, snapshot.best.uci, bestFen, CONFIG);
  const hinted = makeNode(bestFen, root, snapshot.best.uci, bestEval);
  const otherFen = positionAfterUci(START_FEN, "c2c4");
  const unhinted = makeNode(otherFen, root, "c2c4", null);
  assert.equal(positionEvaluationForNode(hinted, bestFen, CONFIG).line.cp, 70);
  assert.equal(positionEvaluationForNode(unhinted, otherFen, CONFIG), null);
});

test("interrupted analysis closes pending child scores as unavailable and keeps candidate roles aligned", () => {
  const snapshot = makeSnapshot(START_FEN);
  snapshot.best.afterMoveEvaluation = null;
  snapshot.best.afterMoveStatus = "pending";
  snapshot.second.afterMoveEvaluation = evaluatedChild(START_FEN, snapshot.second.uci, 35, [400, 400, 200]);
  snapshot.second.afterMoveStatus = "ready";
  snapshot.creative.afterMoveEvaluation = null;
  snapshot.creative.afterMoveStatus = "pending";

  const closed = finalizeUnavailablePostMoveEvaluations(snapshot);
  assert.equal(closed.best.afterMoveStatus, "unavailable");
  assert.equal(closed.creative.afterMoveStatus, "unavailable");
  assert.equal(closed.second.afterMoveStatus, "ready");
  assert.equal(closed.second.afterMoveEvaluation.line.cp, 35);
  assert.equal(closed.best, closed.candidates[0]);
  assert.equal(closed.second, closed.candidates[1]);
  assert.equal(closed.creative, closed.candidates[2]);
});

test("terminal evaluation UI label identifies the current FEN, not a played-hint cache", () => {
  const mate = terminalPositionEvaluation("7k/6Q1/6K1/8/8/8/8/8 b - - 0 1");
  assert.equal(evaluationStatusText(mate), "Текущая позиция · мат");
  const stalemate = terminalPositionEvaluation("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
  assert.equal(evaluationStatusText(stalemate), "Текущая позиция · пат");
  assert.equal(evaluationStatusText({ terminalOutcome: { type: "stalemate", winner: null } }), "Текущая позиция · пат");
  assert.equal(evaluationStatusText({ terminalOutcome: { type: "draw", winner: null, reason: "75-move" } }), "Текущая позиция · ничья");
});
