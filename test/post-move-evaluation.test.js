import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { START_FEN, canonicalPositionId, evaluationBarFill, formatWhitePerspectiveEvaluation, getTerminalPositionOutcome, positionAfterUci } from "../src/core.js";
import { capturePlayedMoveEvaluation, evaluationForCurrentPosition, finalizeUnavailablePostMoveEvaluations,
  evaluationStatusText, positionEvaluationForNode, retainCompatiblePlayedMoveEvaluation, terminalPositionEvaluation } from "../src/postMoveEvaluation.js";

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
  const moves = new Chess(fen).moves({ verbose: true }).slice(0, 5);
  const positionId = canonicalPositionId(fen);
  const cpValues = [23, 18, 15, 11, 6];
  const rootCandidates = moves.map((move, index) => {
    const childFen = positionAfterUci(fen, move.lan);
    return {
      fen, positionId, analysisId: 7, configKey: CONFIG_KEY, source: "stockfish", depth: 10,
      multipv: index + 1, uci: move.lan, pv: move.lan, cp: cpValues[index], mate: null,
      wdl: [620 - index * 20, 280 + index * 20, 100],
      afterMoveEvaluation: evaluatedChild(fen, move.lan, [70, 40, 20, 10, 5][index], [700, 200, 100])
    };
  });
  const rankedCandidates = rootCandidates.slice().sort((a, b) => b.afterMoveEvaluation.line.cp - a.afterMoveEvaluation.line.cp)
    .map((candidate, index) => ({ ...candidate, rootMultiPvRank: candidate.multipv, recommendationRank: index + 1 }));
  return { source: "stockfish", positionId, configKey: CONFIG_KEY, objectiveDepth: 10,
    analysisId: 7, expectedPvs: rootCandidates.length, rootCandidates, rankedCandidates,
    comparable: true, rankingComplete: true, count: rankedCandidates.length, poolSize: rootCandidates.length };
}

function makeNode(fen, parent, uci, postMoveEvaluation) {
  const game = new Chess(parent.fen);
  const move = game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return { fen, parent, move, postMoveEvaluation };
}

for (const [label, fen, role] of [
  ["white PV1", START_FEN, 1], ["white PV2", START_FEN, 2], ["white fifth candidate", START_FEN, 5],
  ["black PV1", START_FEN.replace(" w ", " b "), 1], ["black PV2", START_FEN.replace(" w ", " b "), 2],
  ["black fifth candidate", START_FEN.replace(" w ", " b "), 5]
]) {
  test(`played ${label} preserves that candidate's real child-FEN cp and WDL on its history node`, () => {
    const snapshot = makeSnapshot(fen);
    const selected = snapshot.rankedCandidates.find((candidate) => candidate.recommendationRank === role);
    const afterFen = positionAfterUci(fen, selected.uci);
    const evaluation = capturePlayedMoveEvaluation(snapshot, fen, selected.uci, afterFen, CONFIG);
    assert.ok(evaluation);
    assert.equal(evaluation.line.cp, role === 1 ? 70 : role === 2 ? 40 : 5);
    assert.equal(evaluation.line.mate, null);
    assert.deepEqual(evaluation.line.wdl, [700, 200, 100]);
    assert.equal(evaluation.sourceTurn, new Chess(fen).turn());
    assert.equal(new Chess(afterFen).turn(), new Chess(fen).turn() === "w" ? "b" : "w");

    const node = makeNode(afterFen, { fen }, selected.uci, evaluation);
    assert.equal(positionEvaluationForNode(node, afterFen, CONFIG), evaluation);
    const displayed = evaluationForCurrentPosition(node, afterFen, CONFIG);
    assert.equal(displayed.cached, evaluation);
    assert.equal(displayed.candidate.cp, evaluation.line.cp, "cached child cp is reused exactly, without another turn-based conversion");
    assert.deepEqual(displayed.candidate.wdl, evaluation.line.wdl, "cached WDL remains the exact child search result");
    assert.equal(displayed.turn, new Chess(afterFen).turn());
    // A fresh search belongs to this new FEN; it supplies new recommendations independently.
    const newRootResult = { fen: afterFen, objectiveDepth: 3, objectiveBest: { cp: -28, wdl: [300, 400, 300] } };
    assert.equal(newRootResult.objectiveBest.cp, -28);
    assert.equal(positionEvaluationForNode(node, afterFen, CONFIG).line.cp, evaluation.line.cp);
  });
}

test("mate child result retains actual mate and WDL without cp conversion", () => {
  const snapshot = makeSnapshot(START_FEN);
  const selected = snapshot.rankedCandidates[0];
  const child = evaluatedChild(START_FEN, selected.uci, null, [980, 20, 0], 3);
  selected.afterMoveEvaluation = child;
  snapshot.rootCandidates.find((candidate) => candidate.uci === selected.uci).afterMoveEvaluation = child;
  const afterFen = positionAfterUci(START_FEN, selected.uci);
  const evaluation = capturePlayedMoveEvaluation(snapshot, START_FEN, selected.uci, afterFen, CONFIG);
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
    analysisId: 7, rootCandidates: [candidate], rankedCandidates: [{ ...candidate, rootMultiPvRank: 1, recommendationRank: 1 }] };
  result.rootCandidates[0].afterMoveEvaluation = result.rankedCandidates[0].afterMoveEvaluation;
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
  const selected = snapshot.rankedCandidates[0];
  const uci = selected.uci;
  const afterFen = positionAfterUci(START_FEN, uci);
  const child = evaluatedChild(START_FEN, uci, -23, [650, 240, 110]);
  selected.afterMoveEvaluation = child;
  snapshot.rootCandidates.find((candidate) => candidate.uci === uci).afterMoveEvaluation = child;
  const evaluation = capturePlayedMoveEvaluation(snapshot, START_FEN, uci, afterFen, CONFIG);
  const node = makeNode(afterFen, { fen: START_FEN }, uci, evaluation);

  const samePositionSearch = (objectiveDepth, cp, wdl) => ({
    source: "stockfish", positionId: canonicalPositionId(afterFen), configKey: CONFIG_KEY, objectiveDepth,
    objectiveBest: { cp, mate: null, wdl }
  });
  const earlyNewSearch = samePositionSearch(3, -28, [300, 400, 300]);
  const held = evaluationForCurrentPosition(node, afterFen, CONFIG, earlyNewSearch);
  assert.equal(held.candidate.cp, -23, "saved child-FEN Stockfish score remains +0.23 from White's perspective while a shallower root search is running");
  assert.deepEqual(held.candidate.wdl, [650, 240, 110], "the scale uses WDL from the same saved child line");
  assert.equal(held.turn, "b", "after e4, score conversion uses the resulting side-to-move exactly once");
  assert.equal(held.source, "stockfish");

  const equalDepthSearch = samePositionSearch(10, -28, [300, 400, 300]);
  equalDepthSearch.objectiveBest = { cp: -28, mate: null, wdl: [590, 260, 150] };
  const equalDepth = evaluationForCurrentPosition(node, afterFen, CONFIG, equalDepthSearch);
  assert.equal(equalDepth.candidate.cp, -23, "equal-depth root MultiPV (+0.28 for White) cannot replace the saved child forecast (+0.23)");
  assert.deepEqual(equalDepth.candidate.wdl, [650, 240, 110]);
  assert.equal(formatWhitePerspectiveEvaluation(equalDepth.candidate, equalDepth.turn), "+0.23");
  assert.equal(formatWhitePerspectiveEvaluation(equalDepthSearch.objectiveBest, equalDepth.turn), "+0.28");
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
  const afterFen = positionAfterUci(START_FEN, "h2h4");
  assert.equal(capturePlayedMoveEvaluation(snapshot, START_FEN, "h2h4", afterFen, CONFIG), null);
});

test("child evaluation is rejected for Cloud Eval, stale FEN, configuration, and branch mismatch", () => {
  const snapshot = makeSnapshot(START_FEN);
  const uci = snapshot.rankedCandidates[0].uci;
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
  const pv1 = snapshot.rankedCandidates[0];
  const bestFen = positionAfterUci(START_FEN, pv1.uci);
  const bestEval = capturePlayedMoveEvaluation(snapshot, START_FEN, pv1.uci, bestFen, CONFIG);
  const hinted = makeNode(bestFen, root, pv1.uci, bestEval);
  const otherFen = positionAfterUci(START_FEN, "c2c4");
  const unhinted = makeNode(otherFen, root, "c2c4", null);
  assert.equal(positionEvaluationForNode(hinted, bestFen, CONFIG).line.cp, 70);
  assert.equal(positionEvaluationForNode(unhinted, otherFen, CONFIG), null);
});

test("replaying a saved depth-12 branch before the new analysis completes retains its compatible forecast", () => {
  const snapshot = makeSnapshot(START_FEN);
  const selected = snapshot.rankedCandidates[0];
  const afterFen = positionAfterUci(START_FEN, selected.uci);
  const depth12 = evaluatedChild(START_FEN, selected.uci, -23, [650, 240, 110], null, 12);
  selected.depth = 12;
  selected.afterMoveEvaluation = depth12;
  snapshot.objectiveDepth = 12;
  snapshot.rootCandidates[0].depth = 12;
  snapshot.rootCandidates[0].afterMoveEvaluation = depth12;
  const saved = capturePlayedMoveEvaluation(snapshot, START_FEN, selected.uci, afterFen, CONFIG);
  assert.ok(saved);
  const root = { fen: START_FEN };
  const child = makeNode(afterFen, root, selected.uci, saved);

  // Equivalent to: go back, replay the existing SAN branch before new root MultiPV is complete.
  assert.equal(retainCompatiblePlayedMoveEvaluation(child, null, afterFen, CONFIG), saved);
  assert.equal(child.postMoveEvaluation.line.cp, -23);
  assert.deepEqual(child.postMoveEvaluation.line.wdl, [650, 240, 110]);

  const deeper = evaluatedChild(START_FEN, selected.uci, -18, [680, 220, 100], null, 13);
  assert.equal(retainCompatiblePlayedMoveEvaluation(child, deeper, afterFen, CONFIG).line.cp, -18,
    "only a validated strictly deeper result replaces the saved score");
  const equalDepth = evaluatedChild(START_FEN, selected.uci, -20, [670, 230, 100], null, 12);
  assert.equal(retainCompatiblePlayedMoveEvaluation(child, equalDepth, afterFen, CONFIG), saved,
    "an equal-depth rerun cannot move a previously published branch forecast");
  const shallower = evaluatedChild(START_FEN, selected.uci, -10, [700, 200, 100], null, 11);
  assert.equal(retainCompatiblePlayedMoveEvaluation(child, shallower, afterFen, CONFIG), saved,
    "a shallower result cannot replace the saved depth-12 evaluation");
  assert.equal(retainCompatiblePlayedMoveEvaluation(child, { ...deeper, configKey: "stale" }, afterFen, CONFIG), saved);
  assert.equal(retainCompatiblePlayedMoveEvaluation(child, { ...deeper, uci: "d2d4" }, afterFen, CONFIG), saved);
  assert.equal(retainCompatiblePlayedMoveEvaluation(child, deeper, positionAfterUci(START_FEN, "d2d4"), CONFIG), null);
});

test("interrupted analysis closes pending child scores as unavailable and keeps candidate roles aligned", () => {
  const snapshot = makeSnapshot(START_FEN);
  const pending = snapshot.rankedCandidates[0];
  const ready = snapshot.rankedCandidates[1];
  pending.afterMoveEvaluation = null;
  pending.afterMoveStatus = "pending";
  ready.afterMoveEvaluation = evaluatedChild(START_FEN, ready.uci, 35, [400, 400, 200]);
  ready.afterMoveStatus = "ready";
  const pendingRoot = snapshot.rootCandidates.find((candidate) => candidate.uci === pending.uci);
  const readyRoot = snapshot.rootCandidates.find((candidate) => candidate.uci === ready.uci);
  pendingRoot.afterMoveEvaluation = null;
  pendingRoot.afterMoveStatus = "pending";
  readyRoot.afterMoveEvaluation = ready.afterMoveEvaluation;
  readyRoot.afterMoveStatus = "ready";

  const closed = finalizeUnavailablePostMoveEvaluations(snapshot);
  assert.equal(closed.rankedCandidates[0].afterMoveStatus, "unavailable");
  assert.equal(closed.rankedCandidates[1].afterMoveStatus, "ready");
  assert.equal(closed.rankedCandidates[1].afterMoveEvaluation.line.cp, 35);
  assert.equal(closed.rootCandidates.find((candidate) => candidate.uci === pending.uci).afterMoveStatus, "unavailable");
  assert.equal(closed.rootCandidates.find((candidate) => candidate.uci === ready.uci).afterMoveStatus, "ready");
  for (const alias of ["best", "second", "creative", "candidates"]) assert.equal(alias in closed, false);
});

test("terminal evaluation UI label identifies the current FEN, not a played-hint cache", () => {
  const mate = terminalPositionEvaluation("7k/6Q1/6K1/8/8/8/8/8 b - - 0 1");
  assert.equal(evaluationStatusText(mate), "Текущая позиция · мат");
  const stalemate = terminalPositionEvaluation("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
  assert.equal(evaluationStatusText(stalemate), "Текущая позиция · пат");
  assert.equal(evaluationStatusText({ terminalOutcome: { type: "stalemate", winner: null } }), "Текущая позиция · пат");
  assert.equal(evaluationStatusText({ terminalOutcome: { type: "draw", winner: null, reason: "75-move" } }), "Текущая позиция · ничья");
});
