import test from "node:test";
import assert from "node:assert/strict";
import { canonicalPositionId } from "../src/core.js";
import { AnalysisController } from "../src/analysisController.js";

const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const moves = ["e2e4", "d2d4", "g1f3", "c2c4", "b1c3", "g2g3", "e2e3", "d2d3", "b2b3", "g2g4"];
function linesAt(depth, scores = [40, 35, 18, 12]) {
  return moves.slice(0, scores.length).map((uci, index) => ({
    fen, positionId: canonicalPositionId(fen), depth, multipv: index + 1,
    cp: scores[index], mate: null, wdl: [400, 400, 200],
    uci, pv: `${uci} d7d5`, bound: null
  }));
}

test("keeps only complete monotonic objective MultiPV snapshots for one position", () => {
  const controller = new AnalysisController({ fen, config: { profile: "deep" }, targetDepth: 30 });
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(8), 4), true);
  assert.equal(controller.objectiveDepth, 8);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(8).slice(0, 3), 4), false);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(2), 4), false);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(30), 4), true);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(10), 4), false);
  assert.equal(controller.objectiveDepth, 30);
  assert.deepEqual(controller.objectiveSnapshot.map((line) => line.depth), [30, 30, 30, 30]);
});

test("publishes one frozen result with the safe #3+ alternative only at target depth", () => {
  const controller = new AnalysisController({ fen, config: { maxLoss: 50 }, targetDepth: 40 });
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(40), 4), true);
  const result = controller.publishFinal();
  assert.equal(result.objectiveDepth, 40);
  assert.equal(result.best.uci, "e2e4");
  assert.equal(result.second.uci, "d2d4");
  assert.equal(result.creative.uci, "g1f3");
  assert.equal(result.creative.multipv, 3);
  assert.equal(result.creative.loss, 22);
  assert.equal(result.creative.cp, result.candidates[2].cp);
  assert.equal(result.creative.pv, result.candidates[2].pv);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(41), 4), false);
  assert.equal(controller.finalResult, result);
  assert.equal(Object.isFrozen(result), true);
});

test("will not publish provisional, foreign, mixed-depth, incomplete, or bound snapshots", () => {
  const controller = new AnalysisController({ fen, targetDepth: 40 });
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(40).slice(0, 3), 4), false);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(40).map((line, i) => i === 2 ? { ...line, depth: 39 } : line), 4), false);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(40).map((line, i) => i === 2 ? { ...line, bound: "lowerbound" } : line), 4), false);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(40).map((line, i) => i === 2 ? { ...line, positionId: "foreign" } : line), 4), false);
  assert.equal(controller.publishFinal(), false);
  assert.equal(controller.finalResult, null);
});

test("rejects empty cp/mate scores and cannot publish a creative result", () => {
  const controller = new AnalysisController({ fen, config: { maxLoss: 50 }, targetDepth: 40 });
  const emptyScoreLines = linesAt(40).map((line) => ({ ...line, cp: null, mate: null }));
  assert.equal(controller.acceptObjectiveSnapshot(emptyScoreLines, 4), false);
  assert.equal(controller.objectiveSnapshot, null);
  assert.equal(controller.publishFinal(), false);
  assert.equal(controller.finalResult, null);
});

test("does not force a lower ranked move when every #3+ candidate exceeds the score limit", () => {
  const controller = new AnalysisController({ fen, config: { maxLoss: 50 }, targetDepth: 40 });
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(40, [70, 60, 10, -20]), 4), true);
  assert.equal(controller.publishFinal().creative, null);
});

test("manual stop publishes only the last complete snapshot and clearly marks it partial", () => {
  const controller = new AnalysisController({ fen, targetDepth: 40 });
  controller.acceptObjectiveSnapshot(linesAt(20), 4);
  controller.reportObjectiveProgress(28);
  assert.equal(controller.objectiveCurrentDepth, 28);
  assert.equal(controller.stopManually(), true);
  const result = controller.publishFinal({ reason: "manual-stop" });
  assert.equal(result.objectiveDepth, 20);
  assert.equal(result.partial, true);
  assert.equal(result.targetReached, false);
  assert.equal(controller.objectiveSnapshot[0].depth, 20);
});

test("manual stop after the target-depth snapshot keeps the result final, not partial", () => {
  const controller = new AnalysisController({ fen, targetDepth: 40 });
  controller.acceptObjectiveSnapshot(linesAt(40), 4);
  controller.stopManually();
  const result = controller.publishFinal({ reason: "manual-stop" });
  assert.equal(result.objectiveDepth, 40);
  assert.equal(result.targetReached, true);
  assert.equal(result.partial, false);
});

test("analysis identity includes canonical position and engine configuration", () => {
  const controller = new AnalysisController({ fen, config: { profile: "balanced", depth: 40 }, targetDepth: 40 });
  assert.equal(controller.matches({ fen, config: { profile: "balanced", depth: 40 } }), true);
  assert.equal(controller.matches({ fen, config: { profile: "fast", depth: 40 } }), false);
  assert.equal(controller.matches({ fen: fen.replace(" 0 1", " 0 7"), config: { profile: "balanced", depth: 40 } }), true);
});
