import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { ProgressiveAnalysisRunner, ANALYSIS_DEPTH_BOUNDARIES } from "../src/depthAnalysisRunner.js";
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

test("runs root depths then child FENs serially and publishes every coherent stage through depth 12", () => {
  assert.deepEqual(ANALYSIS_DEPTH_BOUNDARIES, [3, 6, 9, 12]);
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
  assert.deepEqual(stages.map((s) => [s.depth, s.final]), [[3, false], [6, false], [9, false], [12, true]]);
  assert.equal(finals.length, 1);
  assert.equal(finals[0].depth, 12);
  assert.equal(finals[0].analysisId, "a1");
  assert.equal(finals[0].configKey, "full");
  assert.equal(engine.calls.length, 16, "no root or child searches are queued after the depth-12 stage");
});

test("attaches only a child Stockfish score with exact source and resulting FEN provenance", () => {
  const engine = new FakeEngine();
  let published;
  const runner = new ProgressiveAnalysisRunner({ engine, selectCandidates: allThree, onStage: (s) => { published = s; } });
  runner.start({ fen: START, multipv: 3, analysisId: 9, configKey: "cfg" });
  engine.complete(0, rootLines(3, 44));
  const rootCandidate = rootLines(3, 44)[0];
  const childFen = new Chess(START);
  childFen.move({ from: "e2", to: "e4" });
  engine.complete(1, [childLine(childFen.fen(), 3, -321)]);
  engine.complete(2, [childLine(engine.calls[2].job.fen, 3, -120)]);
  engine.complete(3, [childLine(engine.calls[3].job.fen, 3, 88)]);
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
    rootAnalysisId: 9, rootDepth: 3, rootGeneration: 44, uci: "e2e4", resultingFen: childFen.fen(),
    resultingPositionId: candidate.afterMoveEvaluation.resultingPositionId,
    engineVersion: "Stockfish 19 Full", configKey: "cfg", depth: 3
  });
  assert.equal(candidate.afterMoveEvaluation.line.fen, childFen.fen());
});

test("rejects child scores from another FEN or depth and advances with null evaluation", () => {
  for (const invalid of ["depth", "fen"]) {
    const engine = new FakeEngine();
    let published;
    const runner = new ProgressiveAnalysisRunner({ engine, selectCandidates: (s) => [s.best], onStage: (s) => { published = s; } });
    runner.start({ fen: START, multipv: 3, analysisId: 2, configKey: "x" });
    engine.complete(0, rootLines(3));
    const request = engine.calls[1].job;
    const line = childLine(request.fen, invalid === "depth" ? 2 : 3, 900,
      invalid === "fen" ? { lineFen: START } : {});
    engine.complete(1, [line]);
    assert.equal(published.snapshot.best.afterMoveEvaluation, null, `${invalid} mismatch cannot attach a score`);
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
  engine.complete(0, rootLines(3));
  assert.deepEqual(stages, []);
  assert.ok(engine.stopped > 0);

  const engine2 = new FakeEngine();
  const runner2 = new ProgressiveAnalysisRunner({ engine: engine2, selectCandidates: () => [], onStage: (s) => stages.push(s), onError: (e) => errors.push(e) });
  runner2.start({ fen: START, multipv: 3, analysisId: 2, configKey: "x", isCurrent: () => current });
  current = false;
  engine2.complete(0, rootLines(3));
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
  engine.complete(0, rootLines(3).slice(0, 2), { partial: true });
  assert.equal(stages.length, 0);
  assert.equal(engine.calls[1].job.depth, 6);
  engine.complete(1, rootLines(6));
  engine.complete(2, [childLine(engine.calls[2].job.fen, 6)]);
  assert.equal(stages.length, 1);
  assert.equal(stages[0].depth, 6);
  assert.equal(incomplete[0].depth, 3);
});

test("wrong-depth and mixed-generation root snapshots are skipped without publishing", () => {
  for (const lines of [
    rootLines(3).map((line, index) => index === 2 ? { ...line, depth: 2 } : line),
    rootLines(3).map((line, index) => index === 2 ? { ...line, snapshotGeneration: 99 } : line)
  ]) {
    const engine = new FakeEngine();
    const stages = [];
    const errors = [];
    const runner = new ProgressiveAnalysisRunner({ engine, onStage: (s) => stages.push(s), onError: (e) => errors.push(e) });
    runner.start({ fen: START, multipv: 3, analysisId: 1, configKey: "x" });
    engine.complete(0, lines);
    assert.deepEqual(stages, []);
    assert.equal(errors.length, 0);
    assert.equal(engine.calls[1].job.depth, 6, "runner proceeds to the next coherent depth boundary");
  }
});

test("zero candidates publish stages without child searches; duplicate selected UCI is searched once", () => {
  const zeroEngine = new FakeEngine();
  let zeroStage;
  const zero = new ProgressiveAnalysisRunner({ engine: zeroEngine, selectCandidates: () => [], onStage: (s) => { zeroStage = s; } });
  zero.start({ fen: START, multipv: 3, analysisId: 1, configKey: "x" });
  zeroEngine.complete(0, rootLines(3));
  assert.equal(zeroEngine.calls.length, 2, "the next root depth starts without any child searches");
  assert.equal(zeroStage.snapshot.best, null);
  assert.equal(zeroStage.snapshot.candidates.length, 3);

  const duplicateEngine = new FakeEngine();
  let duplicateStage;
  const duplicate = new ProgressiveAnalysisRunner({ engine: duplicateEngine, selectCandidates: (s) => [s.best, s.best, s.second], onStage: (s) => { duplicateStage = s; } });
  duplicate.start({ fen: START, multipv: 3, analysisId: 1, configKey: "x" });
  duplicateEngine.complete(0, rootLines(3));
  duplicateEngine.complete(1, [childLine(duplicateEngine.calls[1].job.fen, 3, -120)]);
  duplicateEngine.complete(2, [childLine(duplicateEngine.calls[2].job.fen, 3, -80)]);
  assert.equal(duplicateEngine.calls.length, 4, "duplicate line identities do not queue repeated UCI jobs");
  assert.equal(duplicateEngine.calls[3].job.depth, 6, "after two unique children the next root stage starts");
  assert.equal(duplicateStage.snapshot.best.afterMoveEvaluation.line.cp, -120);
  assert.equal(duplicateStage.snapshot.second, null, "one Stockfish root move is not published twice under different roles");
  assert.equal(duplicateStage.snapshot.creative.afterMoveEvaluation.line.cp, -80);
});

test("a missing gray candidate does not shift the purple child evaluation into the second role", () => {
  const engine = new FakeEngine();
  let published;
  const runner = new ProgressiveAnalysisRunner({
    engine,
    selectCandidates: (snapshot) => [snapshot.best, null, snapshot.creative],
    onStage: (stage) => { published = stage; }
  });
  runner.start({ fen: START, multipv: 3, analysisId: "sparse-roles", configKey: "x" });
  engine.complete(0, rootLines(3));
  engine.complete(1, [childLine(engine.calls[1].job.fen, 3, -120)]);
  engine.complete(2, [childLine(engine.calls[2].job.fen, 3, -80)]);

  assert.equal(published.snapshot.best.afterMoveStatus, "ready");
  assert.equal(published.snapshot.second, null);
  assert.equal(published.snapshot.creative.uci, "g1f3");
  assert.equal(published.snapshot.creative.afterMoveStatus, "ready");
  assert.equal(published.snapshot.creative.afterMoveEvaluation.line.cp, -80);
  assert.equal(engine.calls[2].job.fen, positionAfterUci(START, "g1f3"));
});

test("partial child completion leaves a pending after-move score and continues to the next root depth", () => {
  const engine = new FakeEngine();
  const stages = [];
  const runner = new ProgressiveAnalysisRunner({ engine, selectCandidates: (s) => [s.best], onStage: (s) => stages.push(s) });
  runner.start({ fen: START, multipv: 3, analysisId: 1, configKey: "x" });
  engine.complete(0, rootLines(3));
  engine.complete(1, [], { partial: true });
  assert.equal(stages[0].snapshot.best.afterMoveEvaluation, null);
  assert.equal(engine.calls[2].job.depth, 6);
});

test("exact child-FEN, engine, configuration and depth cache is reused without repeating Stockfish work", () => {
  const cache = new Map();
  const completeFirstStage = (runner, engine) => {
    runner.start({ fen: START, multipv: 3, analysisId: "cache-run", configKey: "same-config" });
    engine.complete(0, rootLines(3));
    for (let index = 1; index <= 3; index += 1) {
      const request = engine.calls[index].job;
      engine.complete(index, [childLine(request.fen, 3, -120)]);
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
  engine2.complete(0, rootLines(3));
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
  engine.complete(0, rootLines(3));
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
  const root = legalLine(fen, "e7e5", 3, 1, 22, { wdl: [300, 400, 300] });
  engine.complete(0, [root]);
  const resultingFen = new Chess(fen);
  resultingFen.move({ from: "e7", to: "e5" });
  engine.complete(1, [childLine(resultingFen.fen(), 3, 47)]);
  assert.equal(stage.snapshot.best.uci, "e7e5");
  assert.equal(stage.snapshot.best.afterMoveEvaluation.line.cp, 47);
  assert.equal(stage.snapshot.best.afterMoveEvaluation.resultingFen, resultingFen.fen());
});
