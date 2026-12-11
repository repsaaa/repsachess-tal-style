import test from "node:test";
import assert from "node:assert/strict";
import { canonicalPositionId } from "../src/core.js";
import { AnalysisController, retainStrongerSnapshot, resolveSearchTimeoutResult } from "../src/analysisController.js";
import { ANALYSIS_TARGET_DEPTH } from "../src/analysisConfig.js";

const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const moves = ["e2e4", "d2d4", "g1f3", "c2c4", "b1c3"];
function linesAt(depth, scores = [40, 35, 18, 12, 4], generation = depth) {
  return moves.slice(0, scores.length).map((uci, index) => ({
    fen, positionId: canonicalPositionId(fen), depth, multipv: index + 1,
    cp: scores[index], mate: null, wdl: [400, 400, 200],
    uci, pv: `${uci} d7d5`, bound: null, snapshotGeneration: generation
  }));
}

test("accepts monotonic, validated root MultiPV snapshots for one analysis identity", () => {
  const controller = new AnalysisController({ fen, config: { engineProfile: "full" }, targetDepth: ANALYSIS_TARGET_DEPTH });
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(8), 5), true);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(8, [39, 34, 17, 11, 3]), 5), false);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(6), 5), false);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(ANALYSIS_TARGET_DEPTH), 5), true);
  assert.equal(controller.objectiveDepth, ANALYSIS_TARGET_DEPTH);
  assert.deepEqual(controller.objectiveSnapshot.map((line) => line.depth), Array(5).fill(ANALYSIS_TARGET_DEPTH));
});

test("progress snapshots expose root candidates and objective best without inventing recommendation roles", () => {
  const controller = new AnalysisController({ fen, targetDepth: ANALYSIS_TARGET_DEPTH, config: { maxLoss: 50 } });
  const progress = controller.acceptProgressLines(linesAt(4), 5);
  assert.deepEqual(progress.rootCandidates.map((line) => line.multipv), [1, 2, 3, 4, 5]);
  assert.equal(progress.objectiveBest.uci, "e2e4");
  for (const alias of ["best", "second", "creative", "candidates"]) assert.equal(alias in progress, false);
  assert.equal(controller.acceptProgressLines(linesAt(2), 5), null, "older progress cannot replace a newer snapshot");
});

test("progress will not mix a partial new generation into a previously published full root pool", () => {
  const controller = new AnalysisController({ fen, targetDepth: ANALYSIS_TARGET_DEPTH });
  const original = controller.acceptProgressLines(linesAt(8, undefined, 1), 5);
  assert.ok(original);
  assert.equal(controller.acceptProgressLines(linesAt(10, [60], 2), 5), null);
  assert.equal(controller.publishedSnapshot, original);
  const updated = controller.acceptProgressLines(linesAt(10, [60, 30, 20, 10, 0], 2), 5);
  assert.ok(updated);
  assert.equal(updated.objectiveDepth, 10);
  assert.ok(updated.rootCandidates.every((line) => line.snapshotGeneration === 2));
});

test("publishes a frozen target-depth result with the raw root rank order", () => {
  const controller = new AnalysisController({ fen, targetDepth: ANALYSIS_TARGET_DEPTH });
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(ANALYSIS_TARGET_DEPTH), 5), true);
  const result = controller.publishFinal();
  assert.equal(result.complete, true);
  assert.equal(result.targetReached, true);
  assert.equal(result.objectiveBest.multipv, 1);
  assert.deepEqual(result.rootCandidates.map((line) => line.multipv), [1, 2, 3, 4, 5]);
  for (const alias of ["best", "second", "creative", "candidates"]) assert.equal(alias in result, false);
  assert.equal(Object.isFrozen(result), true);
});

test("partial timeout preserves the last coherent progress set and marks it partial", () => {
  const controller = new AnalysisController({ fen, targetDepth: ANALYSIS_TARGET_DEPTH });
  const progress = controller.acceptProgressLines(linesAt(8), 5);
  assert.ok(progress);
  const result = controller.publishFinal({ reason: "hard-timeout" });
  assert.equal(result.partial, true);
  assert.equal(result.targetReached, false);
  assert.deepEqual(result.rootCandidates.map((line) => line.uci), moves);
});

test("retained result selection requires matching position and configuration", () => {
  const retained = { source: "stockfish", positionId: "same", configKey: "same-config", objectiveDepth: 10 };
  const partial = { positionId: "same", configKey: "same-config", objectiveDepth: 7 };
  assert.deepEqual(resolveSearchTimeoutResult(partial, retained, "same", "same-config"), { result: retained, retained: true });
  assert.equal(resolveSearchTimeoutResult(partial, retained, "other", "same-config").result, partial);
  assert.equal(retainStrongerSnapshot(partial, { ...partial, objectiveDepth: 6 }), partial);
});
