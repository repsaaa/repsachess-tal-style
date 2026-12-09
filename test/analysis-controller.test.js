import test from "node:test";
import assert from "node:assert/strict";
import { canonicalPositionId, isCandidateSafe, isSecondMoveWithinThreshold } from "../src/core.js";
import { AnalysisController, retainStrongerSnapshot, resolveSearchTimeoutResult } from "../src/analysisController.js";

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
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(8, [39, 34, 17, 11]), 4), false, "same depth cannot replace an accepted full snapshot");
  assert.equal(controller.objectiveDepth, 8);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(8).slice(0, 3), 4), false);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(2), 4), false);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(30), 4), true);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(10), 4), false);
  assert.equal(controller.objectiveDepth, 30);
  assert.deepEqual(controller.objectiveSnapshot.map((line) => line.depth), [30, 30, 30, 30]);
});

test("a complete snapshot cannot move behind an already published progress depth", () => {
  const controller = new AnalysisController({ fen, targetDepth: 40 });
  assert.ok(controller.acceptProgressLines(linesAt(30).slice(0, 1), 4));
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(20), 4), false);
  assert.equal(controller.progressDepth, 30);
  assert.equal(controller.objectiveDepth, 0);
  assert.equal(controller.progressSnapshot[0].depth, 30);
});

test("publishes best, second, and only safe creative lines sequentially by coherent depth", () => {
  const controller = new AnalysisController({ fen, config: { maxLoss: 50 }, targetDepth: 40 });
  const first = controller.acceptProgressLines(linesAt(1).slice(0, 1), 4);
  assert.equal(first.best.uci, "e2e4");
  assert.equal(first.second, null);
  assert.equal(first.creative, null);
  assert.equal(first.candidates.length, 1);

  const second = controller.acceptProgressLines(linesAt(1).slice(0, 2), 4);
  assert.equal(second.best.cp, 40);
  assert.equal(second.second.uci, "d2d4");
  assert.equal(second.creative, null);
  const third = controller.acceptProgressLines(linesAt(1).slice(0, 3), 4);
  assert.equal(third.creative.uci, "g1f3");
  assert.equal(third.creative.multipv, 3);
  assert.equal(third.objectiveDepth, 1, "early recommendations do not wait for target depth 40");

  const deeperBest = controller.acceptProgressLines(linesAt(2).slice(0, 1), 4);
  assert.equal(deeperBest, null, "rank one at a deeper depth does not replace a coherent older set");
  const deeperSecond = controller.acceptProgressLines(linesAt(2).slice(0, 2), 4);
  assert.equal(deeperSecond, null, "rank two still waits for the previously visible creative line");
  const deeper = controller.acceptProgressLines(linesAt(2).slice(0, 3), 4);
  assert.equal(deeper.objectiveDepth, 2);
  assert.equal(deeper.second.uci, "d2d4");
  assert.equal(deeper.creative.uci, "g1f3");

  const refinement = controller.acceptProgressLines(linesAt(2, [3, 2, 1, 0]), 4);
  assert.equal(refinement.creative.uci, "c2c4", "complete candidate pool allows one lower-ranked safe refinement");
  const sameDepthUpdate = controller.acceptProgressLines(linesAt(2, [-10, -20, -30, -40]), 4);
  assert.equal(sameDepthUpdate.best.cp, -10, "a newer complete same-depth refinement is published");
  assert.equal(controller.publishedSnapshot.best.cp, -10);

  const thirdDepthBest = controller.acceptProgressLines(linesAt(3).slice(0, 1), 4);
  assert.equal(thirdDepthBest, null, "the last coherent three-arrow set stays visible during the next iteration");
  assert.equal(controller.publishedSnapshot.objectiveDepth, 2);
  const nextDepth = controller.acceptProgressLines(linesAt(3).slice(0, 3), 4);
  assert.equal(nextDepth.objectiveDepth, 3);
  assert.equal(nextDepth.best.uci, "e2e4");
  assert.equal(nextDepth.second.uci, "d2d4");
  assert.equal(controller.acceptProgressLines(linesAt(2), 4), null, "lower depth is ignored");
});

test("publishes same-depth Stockfish refinements from a newer line with the same rank", () => {
  const controller = new AnalysisController({ fen, config: { maxLoss: 50 }, targetDepth: 10 });
  const initial = controller.acceptProgressLines(linesAt(4).slice(0, 3), 10);
  assert.equal(initial.best.cp, 40);
  const refined = controller.acceptProgressLines(linesAt(4, [44, 35, 18]).slice(0, 3), 10);
  assert.equal(refined.best.cp, 44);
  assert.equal(refined.objectiveDepth, 4);
  assert.equal(refined.candidates.every((line) => line.depth === 4), true);
});

test("keeps the previous complete recommendation while a new MultiPV generation is incomplete", () => {
  const controller = new AnalysisController({ fen, config: { maxLoss: 50 }, targetDepth: 40 });
  const old = linesAt(8).slice(0, 3).map((line) => ({ ...line, snapshotGeneration: 1 }));
  const initial = controller.acceptProgressLines(old, 10);
  assert.ok(initial?.creative);

  const nextBest = { ...linesAt(9)[0], snapshotGeneration: 2 };
  assert.equal(controller.acceptProgressLines([nextBest], 10), null);
  assert.equal(controller.publishedSnapshot, initial, "new PV1 alone does not clear a displayed pair/creative line");
  const staleSecond = { ...linesAt(8)[1], snapshotGeneration: 1 };
  assert.equal(controller.acceptProgressLines([nextBest, staleSecond], 10), null,
    "ranks from different generations cannot form a pair");
  assert.equal(controller.publishedSnapshot, initial);

  const nextPair = [nextBest, { ...linesAt(9)[1], snapshotGeneration: 2 }];
  assert.equal(controller.acceptProgressLines(nextPair, 10), null,
    "the previous three-row set remains until the new packet contains a creative candidate rank");
  const nextTriple = [...nextPair, { ...linesAt(9)[2], snapshotGeneration: 2 }];
  const refreshed = controller.acceptProgressLines(nextTriple, 10);
  assert.equal(refreshed.objectiveDepth, 9);
  assert.equal(refreshed.candidates.every((line) => line.snapshotGeneration === 2), true);
  assert.equal(refreshed.second.uci, "d2d4");
});

test("bestmove with incomplete target generation preserves the last coherent set as partial", () => {
  const controller = new AnalysisController({ fen, config: { maxLoss: 100 }, targetDepth: 10 });
  const firstGeneration = linesAt(10).slice(0, 3).map((line) => ({ ...line, snapshotGeneration: 1 }));
  const displayed = controller.acceptProgressLines(firstGeneration, 10);
  assert.ok(displayed?.second && displayed?.creative);

  const newerPv1 = { ...linesAt(10, [60, 55, 50])[0], snapshotGeneration: 2 };
  assert.equal(controller.acceptProgressLines([newerPv1], 10), null,
    "a lone later PV1 cannot replace the previously published coherent recommendation");
  const partial = controller.publishFinal({ reason: "incomplete-multipv" });
  assert.equal(partial.partial, true);
  assert.equal(partial.complete, false);
  assert.equal(partial.targetReached, true, "the engine reached target depth even though the last packet was incomplete");
  assert.deepEqual(partial.candidates.map((line) => line.snapshotGeneration), [1, 1, 1]);
  assert.equal(partial.best.uci, displayed.best.uci);
  assert.equal(partial.second.uci, displayed.second.uci);
  assert.equal(partial.creative.uci, displayed.creative.uci);
});

test("rejects inverted Stockfish rank scores without replacing the prior visible pair", () => {
  const controller = new AnalysisController({ fen, targetDepth: 40 });
  const visible = controller.acceptProgressLines(linesAt(5).slice(0, 2), 4);
  assert.ok(visible?.second);
  const inverted = linesAt(6, [20, 40]).map((line) => ({ ...line, snapshotGeneration: 100 }));
  assert.equal(controller.acceptProgressLines(inverted, 4), null);
  assert.equal(controller.publishedSnapshot, visible);
});

test("second and creative recommendations honor the 0.50-pawn boundary in controller snapshots", () => {
  const controller = new AnalysisController({ fen, config: { maxLoss: 100 }, targetDepth: 40 });
  const atLimit = controller.acceptProgressLines(linesAt(5, [200, 150, 150]), 10);
  assert.equal(atLimit.second.uci, "d2d4");
  assert.equal(atLimit.creative.uci, "g1f3");

  const outsideLimit = new AnalysisController({ fen, config: { maxLoss: 100 }, targetDepth: 40 });
  const rejected = outsideLimit.acceptProgressLines(linesAt(5, [200, 149, 149]), 10);
  assert.equal(isSecondMoveWithinThreshold(rejected.best, rejected.second, 100), false,
    "the objective second line remains available for analysis, but UI hides it above the cp limit");
  assert.equal(rejected.creative, null);
});

test("controller rejects a MultiPV prefix that mixes tagged and untagged rows", () => {
  const controller = new AnalysisController({ fen, targetDepth: 40 });
  const mixed = linesAt(5).slice(0, 3).map((line, index) => index === 0 ? { ...line, snapshotGeneration: 7 } : line);
  assert.equal(controller.acceptProgressLines(mixed, 10), null);
  assert.equal(controller.publishedSnapshot, null);
});

test("hard search timeout fixes the last coherent recommendations as partial without claiming the target", () => {
  const controller = new AnalysisController({ fen, config: { maxLoss: 50 }, targetDepth: 10 });
  const visible = controller.acceptProgressLines(linesAt(8).slice(0, 3), 10);
  assert.equal(visible.creative.uci, "g1f3");
  const partial = controller.publishFinal({ reason: "hard-timeout" });
  assert.equal(partial.partial, true);
  assert.equal(partial.complete, false, "the partial snapshot is never labeled as a complete final analysis");
  assert.equal(partial.targetReached, false);
  assert.equal(partial.objectiveDepth, 8);
  assert.equal(partial.best.uci, "e2e4");
  assert.equal(partial.second.uci, "d2d4");
  assert.equal(partial.creative.uci, "g1f3");
  assert.equal(controller.acceptProgressLines(linesAt(10).slice(0, 3), 10), null,
    "late messages cannot mutate a timed-out partial final");
});

test("hard timeout does not replace a retained deeper result for the same position and config", () => {
  const prior = { positionId: "same", configKey: "same-config", objectiveDepth: 10, best: { uci: "e2e4" } };
  const shallowPartial = { positionId: "same", configKey: "same-config", objectiveDepth: 7, best: { uci: "d2d4" } };
  const equalDepthUpdate = { ...shallowPartial, objectiveDepth: 10 };
  assert.equal(retainStrongerSnapshot(prior, shallowPartial, 10), prior);
  assert.equal(retainStrongerSnapshot(prior, equalDepthUpdate, 10), equalDepthUpdate);
  assert.equal(retainStrongerSnapshot(prior, { ...shallowPartial, positionId: "other" }, 10).positionId, "other");
  assert.equal(retainStrongerSnapshot(prior, { ...shallowPartial, configKey: "changed" }, 10).configKey, "changed");
});

test("a search timeout with no fresh lines keeps only a matching retained Stockfish result", () => {
  const prior = { source: "stockfish", positionId: canonicalPositionId(fen), configKey: '{"profile":"fast"}', objectiveDepth: 10 };
  assert.deepEqual(resolveSearchTimeoutResult(null, prior, prior.positionId, prior.configKey), { result: prior, retained: true });
  assert.equal(resolveSearchTimeoutResult(null, { ...prior, source: "lichess-cloud-eval" }, prior.positionId, prior.configKey), null);
  assert.equal(resolveSearchTimeoutResult(null, prior, "different-position", prior.configKey), null);
  assert.equal(resolveSearchTimeoutResult(null, prior, prior.positionId, "different-config"), null);
  const freshPartial = { ...prior, objectiveDepth: 12 };
  assert.deepEqual(resolveSearchTimeoutResult(freshPartial, prior, prior.positionId, prior.configKey), { result: freshPartial, retained: false });
  const shallowPartial = { ...prior, objectiveDepth: 3 };
  assert.deepEqual(resolveSearchTimeoutResult(shallowPartial, prior, prior.positionId, prior.configKey), { result: prior, retained: true });
});

test("finalizes a depth-ten contiguous prefix when Stockfish returns fewer than requested lines", () => {
  const controller = new AnalysisController({ fen, config: { profile: "quick", depth: 10, maxLoss: 50 }, targetDepth: 10 });
  const prefix = linesAt(10).slice(0, 2);
  assert.equal(controller.acceptObjectiveSnapshot(prefix, 10, controller.analysisId, { allowPartial: true }), true);
  const final = controller.publishFinal();
  assert.equal(final.objectiveDepth, 10);
  assert.equal(final.complete, true, "the fixed-depth search completed");
  assert.equal(final.completeMultiPv, false, "the engine provided a valid prefix, not every requested candidate");
  assert.equal(final.best.uci, "e2e4");
  assert.equal(final.second.uci, "d2d4");
  assert.equal(final.creative, null, "no third line means no fabricated creative recommendation");
  assert.equal(controller.acceptProgressLines(linesAt(10), 10), null, "published final recommendations remain frozen");
});

test("creative line advances through safe ranks and still accepts later same-depth score updates", () => {
  const controller = new AnalysisController({ fen, config: { maxLoss: 50 }, targetDepth: 40 });
  const scores = [40, 38, 35, 33, 30, 27, 24, 20, 15, 12];
  const full = linesAt(8, scores);
  assert.equal(controller.acceptProgressLines(full.slice(0, 1), 10).creative, null);
  controller.acceptProgressLines(full.slice(0, 2), 10);
  const early = controller.acceptProgressLines(full.slice(0, 3), 10);
  assert.equal(early.creative.multipv, 3);
  for (let count = 4; count < 10; count += 1) {
    const progressive = controller.acceptProgressLines(full.slice(0, count), 10);
    assert.equal(progressive.candidates.length, count);
    assert.equal(progressive.creative.multipv, count, "new safe ranks are published as soon as the contiguous prefix grows");
  }
  const refined = controller.acceptProgressLines(full, 10);
  assert.equal(refined.creative.multipv, 10);
  assert.equal(controller.creativeStageCount, 2);
  const scoreRefinement = controller.acceptProgressLines(full.map((line) => ({ ...line, cp: line.cp - 10 })), 10);
  assert.equal(scoreRefinement.best.cp, 30);
  assert.equal(scoreRefinement.objectiveDepth, 8);
  assert.equal(controller.publishedSnapshot.creative.multipv, 10);
});

test("progress ignores mixed-depth, foreign, illegal and bound-only lines", () => {
  const controller = new AnalysisController({ fen, targetDepth: 40 });
  assert.equal(controller.acceptProgressLines(linesAt(7).map((line, index) => index === 1 ? { ...line, depth: 6 } : line), 4), null);
  assert.equal(controller.acceptProgressLines([{ ...linesAt(7)[0], positionId: "foreign" }], 4), null);
  assert.equal(controller.acceptProgressLines([{ ...linesAt(7)[0], uci: "e2e5", pv: "e2e5" }], 4), null);
  assert.equal(controller.acceptProgressLines([{ ...linesAt(7)[0], bound: "lowerbound" }], 4), null);
  const valid = controller.acceptProgressLines(linesAt(7).slice(0, 1), 4);
  assert.equal(valid.best.uci, "e2e4");
  assert.equal(valid.objectiveDepth, 7);
});

test("rejects stale analysis identifiers on progress and final snapshots", () => {
  const controller = new AnalysisController({ fen, targetDepth: 40, analysisId: 7 });
  assert.equal(controller.acceptProgressLines(linesAt(10), 4, 6), null);
  assert.equal(controller.acceptProgressLines(linesAt(10).map((line) => ({ ...line, analysisId: 6 })), 4, 7), null);
  assert.equal(controller.progressDepth, 0);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(40), 4, 6), false);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(40).map((line) => ({ ...line, analysisId: 6 })), 4, 7), false);
  assert.equal(controller.finalResult, null);
});

test("an invalid new-depth line cannot erase the last valid publication or break manual stop", () => {
  const controller = new AnalysisController({ fen, config: { maxLoss: 50 }, targetDepth: 40 });
  assert.ok(controller.acceptProgressLines(linesAt(7).slice(0, 3), 4));
  const priorPublication = controller.publishedSnapshot;
  assert.equal(controller.acceptProgressLines([{ ...linesAt(8)[0], cp: null, mate: null }], 4), null);
  assert.equal(controller.progressDepth, 7);
  assert.equal(controller.progressSnapshot[0].depth, 7);
  assert.equal(controller.publishedSnapshot, priorPublication);
  assert.equal(controller.acceptProgressLines([{ ...linesAt(8)[0], multipv: 2 }], 4), null);
  assert.equal(controller.progressDepth, 7);
  controller.stopManually();
  const result = controller.publishFinal({ reason: "manual-stop" });
  assert.equal(result.objectiveDepth, 7);
  assert.equal(result.best.uci, "e2e4");
});

test("publishes one frozen result with the safe #3+ alternative only at target depth", () => {
  const controller = new AnalysisController({ fen, config: { maxLoss: 50 }, targetDepth: 40 });
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(40), 4), true);
  const result = controller.publishFinal();
  assert.equal(result.objectiveDepth, 40);
  assert.equal(result.best.uci, "e2e4");
  assert.equal(result.second.uci, "d2d4");
  assert.equal(result.creative.uci, "c2c4");
  assert.equal(result.creative.multipv, 4);
  assert.equal(result.creative.loss, 28);
  assert.equal(result.creative.cp, result.candidates[3].cp);
  assert.equal(result.creative.pv, result.candidates[3].pv);
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(41), 4), false);
  assert.equal(controller.acceptProgressLines(linesAt(41), 4), null);
  assert.equal(controller.finalResult, result);
  assert.equal(controller.publishedSnapshot, result);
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
  assert.equal(result.candidates[0].depth, 20);
});

test("manual stop can publish currently validated staged lines without a complete MultiPV set", () => {
  const controller = new AnalysisController({ fen, config: { maxLoss: 50 }, targetDepth: 40 });
  assert.ok(controller.acceptProgressLines(linesAt(12).slice(0, 3), 4));
  controller.reportObjectiveProgress(17);
  assert.equal(controller.stopManually(), true);
  const result = controller.publishFinal({ reason: "manual-stop" });
  assert.equal(result.objectiveDepth, 12);
  assert.equal(result.partial, true);
  assert.equal(result.best.uci, "e2e4");
  assert.equal(result.second.uci, "d2d4");
  assert.equal(result.creative.uci, "g1f3");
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

test("depth-ten controller publishes one target snapshot and freezes it", () => {
  const controller = new AnalysisController({ fen, config: { profile: "progressive", depth: 10, maxLoss: 50 }, targetDepth: 10 });
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(10), 4), true);
  const final = controller.publishFinal();
  assert.equal(final.objectiveDepth, 10);
  assert.equal(final.targetReached, true);
  assert.equal(final.source, "stockfish");
  assert.equal(controller.acceptProgressLines(linesAt(11), 4), null, "later updates cannot alter the published result");
  assert.equal(controller.publishFinal(), false);
  assert.equal(controller.finalResult, final);
});

test("cloud cache can finalize a validated complete set without waiting for local target depth", () => {
  const controller = new AnalysisController({ fen, config: { profile: "quick", depth: 10, maxLoss: 50 }, targetDepth: 10 });
  assert.equal(controller.acceptObjectiveSnapshot(linesAt(2), 4), true);
  assert.equal(controller.publishFinal(), false, "local result cannot publish below target depth");
  const cachedController = new AnalysisController({ fen, config: { profile: "quick", depth: 10, maxLoss: 50 }, targetDepth: 10 });
  assert.equal(cachedController.acceptObjectiveSnapshot(linesAt(2).slice(0, 3), 3), true);
  const final = cachedController.publishFinal({ reason: "cloud-cache" });
  assert.equal(final.objectiveDepth, 2);
  assert.equal(final.source, "lichess-cloud-eval");
  assert.equal(final.targetReached, false, "a Cloud result does not claim the local depth-ten target was run");
  assert.equal(final.creative?.uci, "g1f3");
});
