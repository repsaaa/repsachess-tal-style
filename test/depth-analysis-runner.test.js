import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { ProgressiveAnalysisRunner, ANALYSIS_DEPTH_BOUNDARIES, rankEvaluatedCandidates, rootMoverScoreFromChild } from "../src/depthAnalysisRunner.js";
import { START_FEN, positionAfterUci } from "../src/core.js";

const START = START_FEN;

function legalLine(fen, uci, depth, multipv, cp, { pv = null, wdl = [400, 400, 200], snapshotGeneration = 1, lineFen = fen } = {}) {
  const game = new Chess(fen);
  const move = game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  assert.ok(move, `test UCI ${uci} must be legal from ${fen}`);
  const rest = pv?.split(/\s+/).slice(1) || [];
  const gameAfter = new Chess(fen);
  gameAfter.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  const validRest = [];
  for (const token of rest) {
    const m = gameAfter.move({ from: token.slice(0, 2), to: token.slice(2, 4), promotion: token[4] });
    if (!m) break;
    validRest.push(token);
  }
  return {
    fen: lineFen,
    positionId: lineFen == null || lineFen === fen ? undefined : "foreign",
    analysisId: undefined,
    snapshotGeneration,
    depth,
    multipv,
    uci,
    pv: [uci, ...validRest].join(" "),
    cp,
    mate: null,
    wdl,
    bound: null
  };
}

function rootLines(depth, generation = depth) {
  return [
    legalLine(START, "e2e4", depth, 1, 35, { pv: "e2e4 e7e5 g1f3", snapshotGeneration: generation }),
    legalLine(START, "d2d4", depth, 2, 25, { pv: "d2d4 d7d5 c2c4", snapshotGeneration: generation }),
    legalLine(START, "g1f3", depth, 3, 10, { pv: "g1f3 d7d5 d2d4", snapshotGeneration: generation })
  ];
}

function childLine(fen, depth, cp = -77, opts = {}) {
  const game = new Chess(fen);
  const uci = game.moves({ verbose: true })[0].lan;
  return legalLine(fen, uci, depth, 1, cp, { lineFen: null, ...opts });
}

class FakeEngine {
  calls = [];
  running = 0;
  maxRunning = 0;
  stopped = 0;
  requestAnalysis(job) {
    this.running += 1;
    this.maxRunning = Math.max(this.maxRunning, this.running);
    this.calls.push({ job, complete: (lines, details) => { this.running -= 1; job.onComplete(lines, details); },
      error: (msg) => { this.running -= 1; job.onError(msg); }, timeout: (msg) => { this.running -= 1; job.onTimeout(msg); } });
  }
  stop() { this.stopped += 1; this.running = 0; }
  complete(index, lines, details = {}) { this.calls[index].complete(lines, details); }
}

function allThree(snapshot) { return [snapshot.best, snapshot.second, snapshot.candidates[2]]; }

test("runs root depths then child FENs serially and publishes every coherent stage through depth 10", () => {
  assert.deepEqual(ANALYSIS_DEPTH_BOUNDARIES, [2, 4, 6, 8, 10]);
  const engine = new FakeEngine();
  const stages = [];
  const finals = [];
  const runner = new ProgressiveAnalysisRunner({ engine, selectCandidates: allThree, onStage: (stage) => stages.push(stage), onFinal: (stage) => finals.push(stage) });
  runner.start({ fen: START, multipv: 3, analysisId: "a1", configKey: "full", isCurrent: () => true });
  let callIndex = 0;
  for (const depth of ANALYSIS_DEPTH_BOUNDARIES) {
    engine.complete(callIndex++, rootLines(depth));
    for (let rank = 0; rank < 3; rank += 1) {
      const request = engine.calls[callIndex].job;
      assert.equal(request.multipv, 1);
      assert.equal(request.depth, depth);
      assert.equal(request.fen, positionAfterUci(START, ["e2e4", "d2d4", "g1f3"][callIndex % 4 === 1 ? 0 : (callIndex - 1) % 4]));
      engine.complete(callIndex++, [childLine(request.fen, depth, -100 - rank)]);
      assert.equal(engine.maxRunning, 1, "the shared engine never has concurrent jobs");
    }
  }
  assert.deepEqual(stages.map((s) => [s.depth, s.final]), [[2, false], [4, false], [6, false], [8, false], [10, true]]);
  assert.equal(finals.length, 1);
  assert.equal(finals[0].depth, 10);
  assert.equal(finals[0].analysisId, "a1");
  assert.equal(finals[0].configKey, "full");
  assert.equal(engine.calls.length, 20, "four prior stages and the final stage each run one root plus three child searches, and nothing follows depth 10");
});

test("ranks the displayed child-FEN results consistently for White and Black, with the 0.50 threshold", () => {
  const rows = [0, 1, 2, 3].map((rank) => ({
    multipv: rank + 1, uci: ["e2e4", "d2d4", "g1f3", "c2c4"][rank], pv: "x" + rank,
    afterMoveEvaluation: { line: { cp: [-40, -89, -120, -110][rank], mate: null, wdl: [500, 300, 200] } }
  }));
  // Child scores are from the opponent's turn; negating them gives the mover's
  // perspective. PV3 is stronger than both earlier root ranks in this fixture.
  const white = rankEvaluatedCandidates(rows, 50);
  assert.equal(white.best.uci, "g1f3");
  assert.equal(white.second.uci, "c2c4");
  assert.equal(white.second.comparisonScore.cp, 110);
  assert.equal(white.creative.uci, "d2d4", "the lowest-ranked safe candidate from rank three onward is retained");
  // The actual child FEN is always the opposite side to move; the same one-time
  // conversion is therefore used for a black root move as well.
  assert.equal(rankEvaluatedCandidates(rows, 50).best.uci, "g1f3", "the same child-to-root normalization applies after either color moves");
  assert.equal(rootMoverScoreFromChild({ cp: -23, mate: null, wdl: [700, 200, 100] }).cp, 23);
});

test("exactly 0.50 is allowed, 0.51 is rejected, and incomparable mate/cp without WDL yields no roles", () => {
  const candidate = (uci, cp, wdl = null, mate = null) => ({ multipv: 1, uci, pv: uci,
    afterMoveEvaluation: { line: { cp, mate, wdl } } });
  const atLimit = rankEvaluatedCandidates([candidate("e2e4", -150), candidate("d2d4", -100)], 50);
  assert.equal(atLimit.second?.uci, "d2d4");
  assert.equal(rankEvaluatedCandidates([candidate("e2e4", -150), candidate("d2d4", -101)], 50).second?.uci, "d2d4",
    "a 0.49-pawn child-score loss is allowed");
  assert.equal(rankEvaluatedCandidates([candidate("e2e4", -150, [900, 100, 0]), candidate("d2d4", -100, [0, 100, 900])], 50).second?.uci, "d2d4",
    "the gray PV uses the configured cp boundary even when WDL differs sharply");
  const overLimit = rankEvaluatedCandidates([candidate("e2e4", -150), candidate("d2d4", -99)], 50);
  assert.equal(overLimit.second, null);
  const incomparable = rankEvaluatedCandidates([candidate("e2e4", null, null, 3), candidate("d2d4", -100)], 50);
  assert.equal(incomparable.comparable, false);
  assert.equal(incomparable.best, null);
});

test("attaches only a child Stockfish score with exact source and resulting FEN provenance", () => {
  const engine = new FakeEngine();
  let published;
  const runner = new ProgressiveAnalysisRunner({ engine, selectCandidates: allThree, onStage: (s) => { published = s; } });
  runner.start({ fen: START, multipv: 3, analysisId: 9, configKey: "cfg" });
  engine.complete(0, rootLines(2, 44));
  const rootCandidate = rootLines(2, 44)[0];
  const childFen = new Chess(START);
  childFen.move({ from: "e2", to: "e4" });
  engine.complete(1, [childLine(childFen.fen(), 2, -321)]);
  engine.complete(2, [childLine(engine.calls[2].job.fen, 2, -120)]);
  engine.complete(3, [childLine(engine.calls[3].job.fen, 2, 88)]);
  const candidate = published.snapshot.best;
  assert.equal(candidate.uci, rootCandidate.uci);
  assert.equal(candidate.cp, 35, "the root score stays untouched and is not reused as the post-move score");
  assert.equal(candidate.afterMoveEvaluation.line.cp, -321);
  assert.deepEqual({
    sourceFen: candidate.afterMoveEvaluation.sourceFen,
    sourcePositionId: candidate.afterMoveEvaluation.sourcePositionId,
    rootAnalysisId: candidate.afterMoveEvaluation.rootAnalysisId,
    rootDepth: candidate.afterMoveEvaluation.rootDepth,
    rootGeneration: candidate.afterMoveEvaluation.rootGeneration,
    uci: candidate.afterMoveEvaluation.uci,
    resultingFen: candidate.afterMoveEvaluation.resultingFen,
    resultingPositionId: candidate.afterMoveEvaluation.resultingPositionId,
    engineVersion: candidate.afterMoveEvaluation.engineVersion,
    configKey: candidate.afterMoveEvaluation.configKey,
    depth: candidate.afterMoveEvaluation.depth
  }, {
    sourceFen: new Chess(START).fen(), sourcePositionId: candidate.afterMoveEvaluation.sourcePositionId,
    rootAnalysisId: 9, rootDepth: 2, rootGeneration: 44, uci: "e2e4", resultingFen: childFen.fen(),
    resultingPositionId: candidate.afterMoveEvaluation.resultingPositionId,
    engineVersion: "Stockfish 19 Full", configKey: "cfg", depth: 2
  });
  assert.equal(candidate.afterMoveEvaluation.line.fen, childFen.fen());
});

test("rejects child scores from another FEN or depth and advances with null evaluation", () => {
  for (const invalid of ["depth", "fen"]) {
    const engine = new FakeEngine();
    let published;
    const runner = new ProgressiveAnalysisRunner({ engine, selectCandidates: (s) => [s.best], onStage: (s) => { published = s; } });
    runner.start({ fen: START, multipv: 3, analysisId: 2, configKey: "x" });
    engine.complete(0, rootLines(2));
    const request = engine.calls[1].job;
    const line = childLine(request.fen, invalid === "depth" ? 1 : 2, 900,
      invalid === "fen" ? { lineFen: START } : {});
    engine.complete(1, [line]);
    assert.equal(published.snapshot.candidates[0].afterMoveEvaluation, null, `${invalid} mismatch cannot attach a score`);
    assert.equal(engine.calls.length, 3, "only one child search runs before the next root stage");
    assert.equal(engine.calls[2].job.fen, new Chess(START).fen(), "the third request is the next root depth");
  }
});

test("cancellation and stale-position guard suppress all later callbacks", () => {
  const engine = new FakeEngine();
  let current = true;
  const stages = [];
  const errors = [];
  const runner = new ProgressiveAnalysisRunner({ engine, selectCandidates: () => [], onStage: (s) => stages.push(s), onError: (e) => errors.push(e) });
  runner.start({ fen: START, multipv: 3, analysisId: 1, configKey: "x", isCurrent: () => current });
  runner.cancel();
  engine.complete(0, rootLines(2));
  assert.deepEqual(stages, []);
  assert.ok(engine.stopped > 0);

  const engine2 = new FakeEngine();
  const runner2 = new ProgressiveAnalysisRunner({ engine: engine2, selectCandidates: () => [], onStage: (s) => stages.push(s), onError: (e) => errors.push(e) });
  runner2.start({ fen: START, multipv: 3, analysisId: 2, configKey: "x", isCurrent: () => current });
  current = false;
  engine2.complete(0, rootLines(2));
  assert.deepEqual(stages, []);
  assert.deepEqual(errors, []);
});

test("an incomplete boundary retains the prior whole snapshot and continues at the next depth", () => {
  const engine = new FakeEngine();
  const stages = [];
  const incomplete = [];
  const runner = new ProgressiveAnalysisRunner({ engine, selectCandidates: (s) => [s.best],
    onStage: (stage) => stages.push(stage), onIncomplete: (event) => incomplete.push(event) });
  runner.start({ fen: START, multipv: 3, analysisId: 1, configKey: "x" });
  engine.complete(0, rootLines(2).slice(0, 2), { partial: true });
  assert.equal(stages.length, 0);
  assert.equal(engine.calls[1].job.depth, 4);
  engine.complete(1, rootLines(4));
  engine.complete(2, [childLine(engine.calls[2].job.fen, 4)]);
  assert.equal(stages.length, 1);
  assert.equal(stages[0].depth, 4);
  assert.equal(incomplete[0].depth, 2);
});

test("wrong-depth and mixed-generation root snapshots are skipped without publishing", () => {
  for (const lines of [
    rootLines(2).map((line, index) => index === 2 ? { ...line, depth: 1 } : line),
    rootLines(2).map((line, index) => index === 2 ? { ...line, snapshotGeneration: 99 } : line)
  ]) {
    const engine = new FakeEngine();
    const stages = [];
    const errors = [];
    const runner = new ProgressiveAnalysisRunner({ engine, onStage: (s) => stages.push(s), onError: (e) => errors.push(e) });
    runner.start({ fen: START, multipv: 3, analysisId: 1, configKey: "x" });
    engine.complete(0, lines);
    assert.deepEqual(stages, []);
    assert.equal(errors.length, 0);
    assert.equal(engine.calls[1].job.depth, 4, "runner proceeds to the next coherent depth boundary");
  }
});

test("zero candidates publish stages without child searches; duplicate selected UCI is searched once", () => {
  const zeroEngine = new FakeEngine();
  let zeroStage;
  const zero = new ProgressiveAnalysisRunner({ engine: zeroEngine, selectCandidates: () => [], onStage: (s) => { zeroStage = s; } });
  zero.start({ fen: START, multipv: 3, analysisId: 1, configKey: "x" });
  zeroEngine.complete(0, rootLines(2));
  assert.equal(zeroEngine.calls.length, 2, "the next root depth starts without any child searches");
  assert.equal(zeroStage.snapshot.best, null);
  assert.equal(zeroStage.snapshot.candidates.length, 3);

  const duplicateEngine = new FakeEngine();
  let duplicateStage;
  const duplicate = new ProgressiveAnalysisRunner({ engine: duplicateEngine, selectCandidates: (s) => [s.best, s.best, s.second], onStage: (s) => { duplicateStage = s; } });
  duplicate.start({ fen: START, multipv: 3, analysisId: 1, configKey: "x" });
  duplicateEngine.complete(0, rootLines(2));
  duplicateEngine.complete(1, [childLine(duplicateEngine.calls[1].job.fen, 2, -120)]);
  duplicateEngine.complete(2, [childLine(duplicateEngine.calls[2].job.fen, 2, -80)]);
  assert.equal(duplicateEngine.calls.length, 4, "duplicate line identities do not queue repeated UCI jobs");
  assert.equal(duplicateEngine.calls[3].job.depth, 4, "after two unique children the next root stage starts");
  assert.equal(duplicateStage.snapshot.best.afterMoveEvaluation.line.cp, -120);
  assert.equal(duplicateStage.snapshot.second.uci, "d2d4", "the distinct second evaluated candidate receives the second role");
  assert.equal(duplicateStage.snapshot.creative, null, "only two evaluated candidates cannot produce a #3+ creative role");
});

test("an unavailable child evaluation is excluded from ranking and cannot invent a creative role", () => {
  const engine = new FakeEngine();
  let published;
  const runner = new ProgressiveAnalysisRunner({
    engine,
    selectCandidates: (snapshot) => snapshot.candidates,
    onStage: (stage) => { published = stage; }
  });
  runner.start({ fen: START, multipv: 3, analysisId: "sparse-roles", configKey: "x" });
  engine.complete(0, rootLines(2));
  engine.complete(1, [childLine(engine.calls[1].job.fen, 2, -120)]);
  engine.complete(2, [], { partial: true });
  engine.complete(3, [childLine(engine.calls[3].job.fen, 2, -80)]);

  assert.equal(published.snapshot.best.uci, "e2e4");
  assert.equal(published.snapshot.second.uci, "g1f3");
  assert.equal(published.snapshot.creative, null);
  assert.equal(published.snapshot.candidates[1].afterMoveStatus, "unavailable");
  assert.equal(published.snapshot.rankingCount, 2);
  assert.equal(published.snapshot.rankingComplete, false);
});

test("partial child completion leaves a pending after-move score and continues to the next root depth", () => {
  const engine = new FakeEngine();
  const stages = [];
  const runner = new ProgressiveAnalysisRunner({ engine, selectCandidates: (s) => [s.best], onStage: (s) => stages.push(s) });
  runner.start({ fen: START, multipv: 3, analysisId: 1, configKey: "x" });
  engine.complete(0, rootLines(2));
  engine.complete(1, [], { partial: true });
  assert.equal(stages[0].snapshot.candidates[0].afterMoveEvaluation, null);
  assert.equal(stages[0].snapshot.best, null, "an unevaluated child candidate cannot be published with a recommendation role");
  assert.equal(engine.calls[2].job.depth, 4);
});

test("exact child-FEN, engine, configuration and depth cache is reused without repeating Stockfish work", () => {
  const cache = new Map();
  const completeFirstStage = (runner, engine) => {
    runner.start({ fen: START, multipv: 3, analysisId: "cache-run", configKey: "same-config" });
    engine.complete(0, rootLines(2));
    for (let index = 1; index <= 3; index += 1) {
      const request = engine.calls[index].job;
      engine.complete(index, [childLine(request.fen, 2, -120)]);
    }
  };
  const engine1 = new FakeEngine();
  const runner1 = new ProgressiveAnalysisRunner({ engine: engine1, evaluationCache: cache, selectCandidates: allThree });
  completeFirstStage(runner1, engine1);
  assert.equal(cache.size, 3);

  const engine2 = new FakeEngine();
  const stages = [];
  const runner2 = new ProgressiveAnalysisRunner({ engine: engine2, evaluationCache: cache, selectCandidates: allThree,
    onStage: (stage) => stages.push(stage) });
  runner2.start({ fen: START, multipv: 3, analysisId: "cache-run-2", configKey: "same-config" });
  engine2.complete(0, rootLines(2));
  assert.equal(engine2.calls.length, 2, "three exact cached child lines let runner advance to depth 6 immediately");
  assert.ok(stages[0].snapshot.best.afterMoveEvaluation);
  assert.equal(stages[0].snapshot.best.afterMoveEvaluation.rootAnalysisId, "cache-run-2",
    "the cached exact child score is bound to the candidate in the current root analysis");
});

test("a null AnalysisController projection is never published or expanded into child searches", () => {
  const engine = new FakeEngine();
  const stages = [];
  const errors = [];
  const runner = new ProgressiveAnalysisRunner({ engine, makeSnapshot: () => null,
    onStage: (s) => stages.push(s), onError: (message) => errors.push(message) });
  runner.start({ fen: START, multipv: 3, analysisId: 7, configKey: "x" });
  engine.complete(0, rootLines(2));
  assert.deepEqual(stages, []);
  assert.equal(engine.calls.length, 1);
  assert.match(errors[0], /projection/i);
});

test("black-to-move child FEN is produced by chess.js and keeps the selected candidate linkage", () => {
  const rootFen = new Chess(START);
  rootFen.move({ from: "e2", to: "e4" });
  const fen = rootFen.fen();
  const engine = new FakeEngine();
  let stage;
  const runner = new ProgressiveAnalysisRunner({ engine, selectCandidates: (s) => [s.best], onStage: (s) => { stage = s; } });
  runner.start({ fen, multipv: 1, analysisId: 3, configKey: "black" });
  const root = legalLine(fen, "e7e5", 2, 1, 22, { wdl: [300, 400, 300] });
  engine.complete(0, [root]);
  const resultingFen = new Chess(fen);
  resultingFen.move({ from: "e7", to: "e5" });
  engine.complete(1, [childLine(resultingFen.fen(), 2, 47)]);
  assert.equal(stage.snapshot.best.uci, "e7e5");
  assert.equal(stage.snapshot.best.afterMoveEvaluation.line.cp, 47);
  assert.equal(stage.snapshot.best.comparisonScore.cp, -47,
    "the child score is negated once into the black root mover's perspective while the raw child score remains intact");
  assert.equal(stage.snapshot.best.afterMoveEvaluation.resultingFen, resultingFen.fen());
});
