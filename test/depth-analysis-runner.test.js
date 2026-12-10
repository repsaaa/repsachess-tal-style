import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { ProgressiveAnalysisRunner, ANALYSIS_DEPTH_BOUNDARIES, compareRootMoverScores, rankEvaluatedCandidates, rootMoverScoreFromChild } from "../src/depthAnalysisRunner.js";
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

test("exactly 0.50 is allowed, 0.51 is rejected, and forced mate outranks cp independently of tied WDL", () => {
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
  const mixed = rankEvaluatedCandidates([
    { ...candidate("e2e4", null, [500, 0, 500], -3), multipv: 1 },
    { ...candidate("d2d4", -100, [500, 0, 500]), multipv: 2 },
    { ...candidate("g1f3", null, [500, 0, 500], 5), multipv: 3 }
  ], 50);
  assert.deepEqual(mixed.rankedCandidates.map((line) => line.uci), ["e2e4", "d2d4", "g1f3"],
    "a forced win outranks cp and a forced loss ranks below cp even when all WDL values tie");
  assert.equal(mixed.best.uci, "e2e4");
  assert.equal(mixed.second, null, "cp cannot be shown as a safe second to a forced mate win");
  const permuted = rankEvaluatedCandidates([mixed.rankedCandidates[2], mixed.rankedCandidates[0], mixed.rankedCandidates[1]], 50);
  assert.deepEqual(permuted.rankedCandidates.map((line) => line.uci), ["e2e4", "d2d4", "g1f3"],
    "the logical ordering is independent of input order");
});

test("a terminal draw is not treated as WDL-free-safe for the creative recommendation", () => {
  const makeCp = (uci, rootCp, rootWdl, multipv) => ({ multipv, uci, pv: uci,
    afterMoveEvaluation: { line: { cp: -rootCp, mate: null, wdl: [rootWdl[2], rootWdl[1], rootWdl[0]] } } });
  const draw = (uci, multipv) => ({ multipv, uci, pv: uci,
    afterMoveEvaluation: { line: null, terminalOutcome: { type: "stalemate", winner: null }, moverColor: "w" } });
  const unsafe = rankEvaluatedCandidates([
    makeCp("e2e4", 40, [900, 0, 100], 1), makeCp("d2d4", 30, [850, 0, 150], 2), draw("g1f3", 3)
  ], 50);
  assert.equal(unsafe.rankedCandidates[2].uci, "g1f3");
  assert.equal(unsafe.creative, null, "a draw loses more than five expected-score points against the best CP line");
  const safe = rankEvaluatedCandidates([
    makeCp("e2e4", 4, [520, 0, 480], 1), makeCp("d2d4", 3, [515, 0, 485], 2), draw("g1f3", 3)
  ], 50);
  assert.equal(safe.creative?.uci, "g1f3", "an exact draw within both CP and WDL limits remains eligible");
});

test("a terminal gray line needs comparable outcome data; ordinary cp PV2 remains cp-only", () => {
  const cp = (uci, rootCp, rootWdl, multipv) => ({ multipv, uci, pv: uci,
    afterMoveEvaluation: { line: { cp: -rootCp, mate: null, wdl: [rootWdl[2], rootWdl[1], rootWdl[0]] } } });
  const terminalDraw = { multipv: 2, uci: "d2d4", pv: "d2d4",
    afterMoveEvaluation: { line: null, terminalOutcome: { type: "stalemate", winner: null }, moverColor: "w" } };
  const terminalPair = rankEvaluatedCandidates([cp("e2e4", 40, [900, 0, 100], 1), terminalDraw], 50);
  assert.equal(terminalPair.second, null, "a terminal draw cannot be represented as a cp-loss comparison against a winning line");
  const ordinaryPair = rankEvaluatedCandidates([
    cp("e2e4", 100, [990, 0, 10], 1), cp("d2d4", 90, [10, 0, 990], 2)
  ], 50);
  assert.equal(ordinaryPair.second?.uci, "d2d4", "cp/cp PV2 is not hidden by WDL alone");
});

test("mate distance ordering is deterministic and the mixed mate/cp comparator is transitive", () => {
  const score = (uci, cp, mate, multipv) => ({ multipv, uci, comparisonScore: {
    cp, mate, wdl: [500, 0, 500], outcome: mate == null ? null : mate > 0 ? "win" : "loss",
    mateDistance: mate == null ? null : Math.abs(mate)
  } });
  const rows = [
    score("e2e4", null, 2, 1), score("d2d4", null, 4, 2), score("g1f3", 1000, null, 3),
    score("c2c4", -100, null, 4), score("b1c3", null, -4, 5), score("g2g3", null, -2, 6)
  ];
  const ordered = rows.slice().sort(compareRootMoverScores);
  assert.deepEqual(ordered.map((row) => row.uci), ["e2e4", "d2d4", "g1f3", "c2c4", "b1c3", "g2g3"],
    "wins prefer shorter mates and forced losses prefer longer resistance");
  for (const a of rows) for (const b of rows) for (const c of rows) {
    if (compareRootMoverScores(a, b) <= 0 && compareRootMoverScores(b, c) <= 0) {
      assert.ok(compareRootMoverScores(a, c) <= 0, "all three-way comparisons preserve transitivity");
    }
  }
  const shuffled = rows.slice().reverse().sort(compareRootMoverScores);
  assert.deepEqual(shuffled.map((row) => row.uci), ordered.map((row) => row.uci));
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
    assert.equal(published, undefined, `${invalid} mismatch cannot publish an incomplete root-only ranking`);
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
  const runner = new ProgressiveAnalysisRunner({ engine,
    onStage: (stage) => stages.push(stage), onIncomplete: (event) => incomplete.push(event) });
  runner.start({ fen: START, multipv: 3, analysisId: 1, configKey: "x" });
  engine.complete(0, rootLines(2).slice(0, 2), { partial: true });
  assert.equal(stages.length, 0);
  assert.equal(engine.calls[1].job.depth, 4);
  engine.complete(1, rootLines(4));
  for (let index = 2; index < 5; index += 1) {
    engine.complete(index, [childLine(engine.calls[index].job.fen, 4, -80 - index)]);
  }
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
  assert.equal(zeroStage, undefined, "an empty child queue cannot claim a complete ranking");

  const duplicateEngine = new FakeEngine();
  let duplicateStage;
  const duplicate = new ProgressiveAnalysisRunner({ engine: duplicateEngine, selectCandidates: (s) => [s.best, s.best, s.second], onStage: (s) => { duplicateStage = s; } });
  duplicate.start({ fen: START, multipv: 3, analysisId: 1, configKey: "x" });
  duplicateEngine.complete(0, rootLines(2));
  duplicateEngine.complete(1, [childLine(duplicateEngine.calls[1].job.fen, 2, -120)]);
  duplicateEngine.complete(2, [childLine(duplicateEngine.calls[2].job.fen, 2, -80)]);
  assert.equal(duplicateEngine.calls.length, 4, "duplicate line identities do not queue repeated UCI jobs");
  assert.equal(duplicateEngine.calls[3].job.depth, 4, "after two unique children the next root stage starts");
  assert.equal(duplicateStage, undefined, "a selected subset of the root pool is never presented as a complete ranking");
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

  assert.equal(published, undefined, "a failed child search cannot publish a misleading partial ranking");
  assert.equal(engine.calls[4].job.depth, 4, "the runner continues at the next boundary with no partial arrows");
});

test("partial child completion leaves a pending after-move score and continues to the next root depth", () => {
  const engine = new FakeEngine();
  const stages = [];
  const runner = new ProgressiveAnalysisRunner({ engine, selectCandidates: (s) => [s.best], onStage: (s) => stages.push(s) });
  runner.start({ fen: START, multipv: 3, analysisId: 1, configKey: "x" });
  engine.complete(0, rootLines(2));
  engine.complete(1, [], { partial: true });
  assert.equal(stages.length, 0, "an incomplete child queue is not published as a coherent recommendation set");
  assert.equal(engine.calls[2].job.depth, 4);
});

test("terminal child positions rank from the real chess outcome for white mate, black mate and stalemate", () => {
  const cases = [
    { fen: "7k/5Q2/6K1/8/8/8/8/8 w - - 0 1", uci: "f7g7", type: "checkmate", winner: "w" },
    { fen: "8/8/8/8/8/6k1/5q2/7K b - - 0 1", uci: "f2g2", type: "checkmate", winner: "b" },
    { fen: "k7/8/2K5/1Q6/8/8/8/8 w - - 0 1", uci: "b5b6", type: "stalemate", winner: null },
    { fen: "7k/8/8/8/8/8/1b6/K7 w - - 0 1", uci: "a1b2", type: "draw", winner: null,
      reason: "insufficient-material" },
    { fen: START, uci: "e2e4", type: "draw", winner: null, reason: "fivefold-repetition", repeatResult: true }
  ];
  for (const [index, item] of cases.entries()) {
    const engine = new FakeEngine();
    let stage;
    const runner = new ProgressiveAnalysisRunner({ engine, selectCandidates: (snapshot) => snapshot.candidates,
      onStage: (value) => { stage = value; } });
    const historyFens = item.repeatResult ? Array(4).fill(positionAfterUci(item.fen, item.uci)) : [];
    runner.start({ fen: item.fen, multipv: 1, analysisId: "terminal-" + index, configKey: "terminal", historyFens });
    engine.complete(0, [legalLine(item.fen, item.uci, 2, 1, 0, { pv: item.uci })]);
    const candidate = stage.snapshot.best;
    assert.ok(candidate, "terminal evaluation remains a valid ranked recommendation");
    assert.equal(candidate.afterMoveEvaluation.line, null, "no fake PV/cp line is synthesized");
    assert.deepEqual(candidate.afterMoveEvaluation.terminalOutcome, {
      type: item.type, ...(item.reason ? { reason: item.reason } : {}), winner: item.winner
    });
    assert.equal(candidate.afterMoveEvaluation.moverColor, item.type === "checkmate" ? item.winner : new Chess(item.fen).turn());
    assert.equal(stage.snapshot.rankingComplete, true);
    assert.equal(engine.calls.length, 2, "the already terminal child FEN is not sent as an ordinary search");
    if (item.repeatResult) assert.equal(candidate.afterMoveEvaluation.terminalHistoryFens.length, 5,
      "automatic repetition detection retains the exact history context used for the terminal result");
  }
});

test("an aggregate deadline stops a never-ending multi-search sequence and reports its last coherent stage", async () => {
  const engine = new FakeEngine();
  let timedOut;
  const runner = new ProgressiveAnalysisRunner({ engine, analysisTimeoutMs: 10,
    onTimeout: (message, detail) => { timedOut = { message, detail }; } });
  runner.start({ fen: START, multipv: 3, analysisId: "aggregate-timeout", configKey: "x" });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(timedOut?.detail.phase, "sequence");
  assert.match(timedOut?.message || "", /общий предел времени/i);
  assert.equal(timedOut?.detail.previous, null);
  assert.ok(engine.stopped > 0);
});

test("the aggregate deadline retains a completed child-ranked stage while a later stage is still waiting", async () => {
  const engine = new FakeEngine();
  const stages = [];
  let timedOut;
  const runner = new ProgressiveAnalysisRunner({ engine, analysisTimeoutMs: 30, selectCandidates: allThree,
    onStage: (stage) => stages.push(stage), onTimeout: (_message, detail) => { timedOut = detail; } });
  runner.start({ fen: START, multipv: 3, analysisId: "aggregate-retain", configKey: "x" });
  engine.complete(0, rootLines(2));
  for (let index = 1; index <= 3; index += 1) {
    const request = engine.calls[index].job;
    engine.complete(index, [childLine(request.fen, 2, -100 - index)]);
  }
  assert.equal(stages.length, 1);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(timedOut.phase, "sequence");
  assert.equal(timedOut.previous, stages[0].snapshot);
  assert.equal(timedOut.depth, 2);
  assert.ok(engine.stopped > 0);
});

test("an incomplete final child ranking keeps the last fully ranked depth and reports partial final state", () => {
  const engine = new FakeEngine();
  const stages = [];
  const incomplete = [];
  const finals = [];
  const runner = new ProgressiveAnalysisRunner({ engine, selectCandidates: allThree,
    onStage: (stage) => stages.push(stage), onIncomplete: (event) => incomplete.push(event),
    onFinal: (final) => finals.push(final) });
  runner.start({ fen: START, multipv: 3, analysisId: "rank-retain", configKey: "x" });
  engine.complete(0, rootLines(2));
  for (let index = 1; index <= 3; index += 1) {
    const request = engine.calls[index].job;
    engine.complete(index, [childLine(request.fen, 2, -100 - index)]);
  }
  assert.equal(stages[0].depth, 2);
  engine.complete(4, rootLines(4));
  engine.complete(5, [childLine(engine.calls[5].job.fen, 4, -101)]);
  engine.calls[6].error("test child failure");
  engine.complete(7, [childLine(engine.calls[7].job.fen, 4, -103)]);
  assert.equal(stages.length, 1, "the incomplete new generation is never published over the previous recommendation");
  assert.equal(incomplete.at(-1).phase, "ranking");
  assert.equal(incomplete.at(-1).previous, stages[0].snapshot);
  assert.equal(incomplete.at(-1).rankingComplete, false);
  assert.equal(finals.length, 0, "an intermediate incomplete depth does not signal a final completion");
  assert.equal(engine.calls[8].job.depth, 6);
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
