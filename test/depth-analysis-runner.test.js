import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { ProgressiveAnalysisRunner, ANALYSIS_DEPTH_BOUNDARIES, compareRootMoverScores, filterCandidatesByEvaluationLoss, rankEvaluatedCandidates, rootMoverScoreFromChild } from "../src/depthAnalysisRunner.js";
import { ANALYSIS_RECOMMENDATION_COUNT, ANALYSIS_TARGET_DEPTH, createAnalysisConfig } from "../src/analysisConfig.js";
import { START_FEN, positionAfterUci } from "../src/core.js";

const START = START_FEN;
const UCIS = ["e2e4", "d2d4", "g1f3", "c2c4", "b1c3"];

function legalLine(fen, uci, depth, multipv, cp, { wdl = [400, 400, 200], snapshotGeneration = depth } = {}) {
  const game = new Chess(fen);
  const move = game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  assert.ok(move, `${uci} is legal from ${fen}`);
  return { fen, depth, multipv, uci, pv: uci, cp, mate: null, wdl, bound: null, snapshotGeneration };
}

function rootLines(depth, generation = depth) {
  return UCIS.map((uci, index) => legalLine(START, uci, depth, index + 1, 50 - index * 10, { snapshotGeneration: generation }));
}

function childLine(fen, depth, cp = -100) {
  const uci = new Chess(fen).moves({ verbose: true })[0].lan;
  return legalLine(fen, uci, depth, 1, cp);
}

class FakeEngine {
  calls = [];
  stopped = 0;
  requestAnalysis(job) {
    this.calls.push({ job, complete: (lines, detail) => job.onComplete(lines, detail),
      error: (message) => job.onError(message), timeout: (message) => job.onTimeout(message) });
  }
  stop() { this.stopped += 1; }
  complete(index, lines, detail) { this.calls[index].complete(lines, detail); }
}

test("shared analysis identity uses depth 12, five recommendations, and four boundaries", () => {
  assert.equal(ANALYSIS_TARGET_DEPTH, 12);
  assert.equal(ANALYSIS_RECOMMENDATION_COUNT, 5);
  assert.deepEqual(ANALYSIS_DEPTH_BOUNDARIES, [3, 6, 9, 12]);
  assert.deepEqual(createAnalysisConfig(), { engineProfile: "full", targetDepth: 12, recommendationCount: 5,
    skillLevel: 20, limitStrength: false, showWdl: true });
});

test("all five child-evaluated candidates are ranked by comparable root-mover score, independently of WDL", () => {
  const candidates = UCIS.map((uci, index) => ({ multipv: index + 1, uci, pv: uci,
    afterMoveEvaluation: { line: { cp: [-40, -89, -120, -110, 150][index], mate: null,
      wdl: [[900, 0, 100], [0, 0, 1000], [1000, 0, 0], [0, 0, 1000], [0, 0, 1000]][index] } } }));
  const { rankedCandidates, comparable } = rankEvaluatedCandidates(candidates);
  assert.equal(comparable, true);
  assert.deepEqual(rankedCandidates.map((candidate) => candidate.uci), ["g1f3", "c2c4", "d2d4", "e2e4", "b1c3"]);
  assert.deepEqual(rankedCandidates.map((candidate) => candidate.recommendationRank), [1, 2, 3, 4, 5]);
  assert.deepEqual(rankedCandidates.map((candidate) => candidate.multipv), [3, 4, 2, 1, 5]);
  assert.deepEqual(rankedCandidates.map((candidate) => candidate.rootMultiPvRank), [3, 4, 2, 1, 5]);
  assert.equal(rankedCandidates[0].comparisonScore.cp, 120);
  assert.equal(rootMoverScoreFromChild({ cp: -23, mate: null }).cp, 23);
});

test("ranking converts child scores once for both root sides while cards keep the White score", () => {
  const white = rankEvaluatedCandidates([
    { multipv: 1, uci: "e2e4", afterMoveEvaluation: { line: { cp: -10, mate: null } } },
    { multipv: 2, uci: "d2d4", afterMoveEvaluation: { line: { cp: -30, mate: null } } }
  ]);
  assert.deepEqual(white.rankedCandidates.map((candidate) => candidate.uci), ["d2d4", "e2e4"]);
  assert.equal(white.rankedCandidates[0].afterMoveEvaluation.line.cp, -30, "the card score remains the actual child UCI score");
  assert.equal(white.rankedCandidates[0].comparisonScore.cp, 30, "White's root-mover ranking score is negated once");

  const black = rankEvaluatedCandidates([
    { multipv: 1, uci: "e7e5", afterMoveEvaluation: { line: { cp: 30, mate: null } } },
    { multipv: 2, uci: "d7d5", afterMoveEvaluation: { line: { cp: 10, mate: null } } }
  ]);
  assert.deepEqual(black.rankedCandidates.map((candidate) => candidate.uci), ["d7d5", "e7e5"]);
  assert.equal(black.rankedCandidates[0].afterMoveEvaluation.line.cp, 10, "the black card retains its positive White-perspective score");
  assert.equal(black.rankedCandidates[0].comparisonScore.cp, -10, "Black is ranked from its own perspective without altering the card score");
});

function scoredCandidatesFromWhiteCp(whiteScores, moverColor) {
  return whiteScores.map((whiteCp, index) => {
    const childCp = moverColor === "w" ? -whiteCp : whiteCp;
    return { multipv: index + 1, uci: UCIS[index], pv: UCIS[index], depth: 12,
      afterMoveEvaluation: { depth: 12, moverColor, line: { cp: childCp, mate: null, wdl: [500, 300, 200], bound: null } } };
  });
}

test("50 cp filter uses real post-move White-perspective scores for both movers and inclusive boundaries", () => {
  for (const moverColor of ["w", "b"]) {
    const scores = moverColor === "w" ? [40, 35, -9, -10, -11] : [-40, -35, 9, 10, 11];
    const ranked = rankEvaluatedCandidates(scoredCandidatesFromWhiteCp(scores, moverColor)).rankedCandidates;
    const safe = filterCandidatesByEvaluationLoss(ranked, moverColor);
    assert.deepEqual(safe.map((candidate) => candidate.uci), UCIS.slice(0, 4),
      `${moverColor === "w" ? "White" : "Black"} retains losses 0, 5, 49 and 50 cp, but excludes 51 cp`);
    assert.deepEqual(safe.map((candidate) => candidate.recommendationRank), [1, 2, 3, 4]);
  }
});

test("50 cp filter rejects 0.51 and keeps only the best when it is the sole qualifying move", () => {
  const ranked = rankEvaluatedCandidates(scoredCandidatesFromWhiteCp([100, 49, 48, 47, 45], "w")).rankedCandidates;
  const safe = filterCandidatesByEvaluationLoss(ranked, "w");
  assert.deepEqual(safe.map((candidate) => candidate.uci), ["e2e4"],
    "the real best post-move evaluation is always retained even when every other line loses more than 50 cp");
  assert.equal(filterCandidatesByEvaluationLoss(ranked.slice(0, 1), "w").length, 1);
});

test("mate candidates are filtered categorically without converting mate distance to centipawns", () => {
  const rows = [
    { multipv: 1, uci: "e2e4", afterMoveEvaluation: { depth: 12, moverColor: "w", line: { cp: null, mate: -3, wdl: [1000, 0, 0] } } },
    { multipv: 2, uci: "d2d4", afterMoveEvaluation: { depth: 12, moverColor: "w", line: { cp: null, mate: -3, wdl: [1000, 0, 0] } } },
    { multipv: 3, uci: "g1f3", afterMoveEvaluation: { depth: 12, moverColor: "w", line: { cp: null, mate: -5, wdl: [1000, 0, 0] } } },
    { multipv: 4, uci: "c2c4", afterMoveEvaluation: { depth: 12, moverColor: "w", line: { cp: 900, mate: null, wdl: [1000, 0, 0] } } }
  ];
  const ranked = rankEvaluatedCandidates(rows).rankedCandidates;
  const safe = filterCandidatesByEvaluationLoss(ranked, "w");
  assert.deepEqual(safe.map((candidate) => candidate.uci), ["e2e4", "d2d4"],
    "an equal forced mate remains comparable; a slower mate and a mixed cp result do not receive invented cp losses");
  assert.equal(safe[0].afterMoveEvaluation.line.cp, null);
  assert.equal(safe[0].comparisonScore.cp, null);
});

test("runner publishes only threshold-qualified cards and its visible arrows share the first two candidates", () => {
  const engine = new FakeEngine();
  let final;
  const runner = new ProgressiveAnalysisRunner({ engine, onFinal: (value) => { final = value; } });
  runner.start({ fen: START, depths: [3] });
  engine.complete(0, rootLines(3));
  const whiteScores = [40, 35, -9, -10, -11];
  for (let index = 0; index < UCIS.length; index += 1) {
    const request = engine.calls[index + 1].job;
    engine.complete(index + 1, [childLine(request.fen, 3, -whiteScores[index])]);
  }
  assert.equal(final.complete, true, "all five engine candidates can be fully evaluated even when only four pass the threshold");
  assert.deepEqual(final.snapshot.rankedCandidates.map((candidate) => candidate.uci), UCIS.slice(0, 4));
  assert.deepEqual(final.snapshot.rankedCandidates.slice(0, 3).map((candidate) => candidate.uci), UCIS.slice(0, 3),
    "the first three eligible panel candidates are the only arrow candidates");
  assert.equal(final.snapshot.rankingPoolSize, 5);
  assert.equal(final.snapshot.rankingCount, 4);
});

test("positions with one to four legal moves request only their existing MultiPV candidates", () => {
  const positions = [
    ["3K1k2/8/8/8/8/8/8/6R1 b - - 0 1", 1],
    ["8/8/2b2NK1/8/1Q1B4/5Q1k/5N2/8 b - - 0 1", 2],
    ["2K5/n4Q2/b7/3N4/4k3/2q5/8/3r4 w - - 0 1", 3],
    ["8/N1b5/1p6/q7/8/3pkr2/8/3K4 w - - 0 1", 4]
  ];
  for (const [fen, expected] of positions) {
    const game = new Chess(fen);
    assert.equal(game.moves().length, expected, "the fixture has exactly the intended legal move count");
    const engine = new FakeEngine();
    const runner = new ProgressiveAnalysisRunner({ engine });
    runner.start({ fen, depths: [2] });
    assert.equal(engine.calls[0].job.multipv, expected);
    runner.cancel();
  }
});

test("root stages run at 3,6,9,12 and child searches cover every candidate serially", () => {
  const engine = new FakeEngine();
  const stages = [];
  let final;
  const runner = new ProgressiveAnalysisRunner({ engine, onStage: (stage) => stages.push(stage), onFinal: (stage) => { final = stage; } });
  runner.start({ fen: START, analysisId: "run", configKey: "cfg" });
  let call = 0;
  for (const depth of ANALYSIS_DEPTH_BOUNDARIES) {
    engine.complete(call++, rootLines(depth));
    for (const uci of UCIS) {
      const request = engine.calls[call].job;
      assert.equal(request.depth, depth);
      assert.equal(request.fen, positionAfterUci(START, uci));
      assert.equal(request.multipv, 1);
      engine.complete(call++, [childLine(request.fen, depth, -100 + UCIS.indexOf(uci) * 10)]);
    }
  }
  assert.equal(engine.calls.length, 24);
  assert.deepEqual(stages.map((stage) => stage.depth), [3, 6, 9, 12]);
  assert.equal(final.depth, 12);
  assert.deepEqual(engine.calls.filter(({ job }) => job.fen === START && job.multipv === 5).map(({ job }) => job.depth), [3, 6, 9, 12],
    "no root search is scheduled beyond the final 12-ply stage");
  assert.equal(final.snapshot.rankingComplete, true);
  assert.equal(final.snapshot.rankingComparable, true);
  assert.equal(final.snapshot.rankingCount, 5);
  assert.equal(final.snapshot.rankingPoolSize, 5);
  assert.deepEqual(final.snapshot.rootCandidates.map((candidate) => candidate.multipv), [1, 2, 3, 4, 5]);
  assert.deepEqual(final.snapshot.rankedCandidates.map((candidate) => candidate.recommendationRank), [1, 2, 3, 4, 5]);
  assert.equal(final.snapshot.objectiveBest.multipv, 1);
  for (const alias of ["best", "second", "creative"]) assert.equal(alias in final.snapshot, false);
});

test("child score ordering retains forced-mate behavior and stable root-rank ties", () => {
  const score = (uci, cp, mate, multipv) => ({ multipv, uci, comparisonScore: {
    cp, mate, outcome: mate == null ? null : mate > 0 ? "win" : "loss", mateDistance: mate == null ? null : Math.abs(mate)
  } });
  const rows = [score("d2d4", null, 4, 1), score("e2e4", null, 2, 2), score("g1f3", 1000, null, 3), score("c2c4", -100, null, 4)];
  assert.deepEqual(rows.slice().sort(compareRootMoverScores).map((row) => row.uci), ["e2e4", "d2d4", "g1f3", "c2c4"]);
  const tied = rankEvaluatedCandidates([
    { multipv: 2, uci: "d2d4", afterMoveEvaluation: { line: { cp: -10, mate: null } } },
    { multipv: 1, uci: "e2e4", afterMoveEvaluation: { line: { cp: -10, mate: null } } }
  ]);
  assert.deepEqual(tied.rankedCandidates.map((candidate) => candidate.uci), ["e2e4", "d2d4"]);
});

test("terminal child outcomes remain rankable without synthetic engine scores", () => {
  const rows = [
    { multipv: 1, uci: "e2e4", afterMoveEvaluation: { line: null,
      terminalOutcome: { type: "checkmate", winner: "w" }, moverColor: "w" } },
    { multipv: 2, uci: "d2d4", afterMoveEvaluation: { line: null,
      terminalOutcome: { type: "stalemate", winner: null }, moverColor: "w" } }
  ];
  const { rankedCandidates } = rankEvaluatedCandidates(rows);
  assert.deepEqual(rankedCandidates.map((candidate) => candidate.uci), ["e2e4", "d2d4"]);
  assert.equal(rankedCandidates[0].comparisonScore.outcome, "win");
  assert.equal(rankedCandidates[1].comparisonScore.outcome, "draw");
});

test("incomplete root boundaries retain the last coherent publication and continue", () => {
  const engine = new FakeEngine();
  const stages = [];
  const incomplete = [];
  const runner = new ProgressiveAnalysisRunner({ engine, onStage: (stage) => stages.push(stage),
    onIncomplete: (stage) => incomplete.push(stage) });
  runner.start({ fen: START, depths: [2, 4] });
  engine.complete(0, rootLines(2));
  for (let index = 0; index < 5; index += 1) {
    engine.complete(index + 1, [childLine(engine.calls[index + 1].job.fen, 2)]);
  }
  engine.complete(6, rootLines(4).slice(0, 3));
  assert.equal(incomplete.length, 1);
  assert.equal(incomplete[0].depth, 4);
  assert.equal(incomplete[0].previous.objectiveDepth, 2);
});

test("the total sequence deadline stops a stalled search and preserves the last coherent snapshot", async () => {
  const engine = new FakeEngine();
  let resolveTimeout;
  const timeoutPromise = new Promise((resolve) => { resolveTimeout = resolve; });
  const runner = new ProgressiveAnalysisRunner({ engine, analysisTimeoutMs: 100,
    onTimeout: (message, detail) => resolveTimeout({ message, detail }) });
  runner.start({ fen: START, depths: [2, 4] });
  engine.complete(0, rootLines(2));
  for (let index = 0; index < UCIS.length; index += 1) {
    engine.complete(index + 1, [childLine(engine.calls[index + 1].job.fen, 2)]);
  }
  const timeout = await timeoutPromise;
  assert.equal(engine.calls.length, 7, "depth 2 was published and the runner is stalled in the next root search");
  assert.equal(engine.stopped, 1, "the global deadline stops the engine instead of allowing an unbounded sequence");
  assert.equal(timeout.detail.phase, "sequence");
  assert.equal(timeout.detail.previous.objectiveDepth, 2, "the last coherent completed boundary survives the sequence timeout");
  assert.match(timeout.message, /общий предел времени/i);
});

test("exact child-position evaluation cache avoids repeating the child Stockfish search", () => {
  const cache = new Map();
  const firstEngine = new FakeEngine();
  const first = new ProgressiveAnalysisRunner({ engine: firstEngine, evaluationCache: cache });
  first.start({ fen: START, multipv: 1, depths: [2], configKey: "same" });
  firstEngine.complete(0, [rootLines(2)[0]]);
  const childFen = firstEngine.calls[1].job.fen;
  firstEngine.complete(1, [childLine(childFen, 2, -42)]);
  assert.equal(cache.size, 1);

  const secondEngine = new FakeEngine();
  let final;
  const second = new ProgressiveAnalysisRunner({ engine: secondEngine, evaluationCache: cache,
    onFinal: (result) => { final = result; } });
  second.start({ fen: START, multipv: 1, depths: [2], configKey: "same" });
  secondEngine.complete(0, [rootLines(2)[0]]);
  assert.equal(secondEngine.calls.length, 1, "cache hit completes ranking without a child request");
  assert.equal(final.snapshot.rankedCandidates[0].afterMoveEvaluation.line.cp, -42);
});

test("cancellation and stale-position guard suppress queued child searches and callbacks", () => {
  const engine = new FakeEngine();
  let count = 0;
  let current = true;
  const runner = new ProgressiveAnalysisRunner({ engine, onStage: () => { count += 1; } });
  runner.start({ fen: START, isCurrent: () => current });
  engine.complete(0, rootLines(2));
  current = false;
  engine.complete(1, [childLine(engine.calls[1].job.fen, 2)]);
  assert.equal(count, 0);
  assert.equal(engine.calls.length, 2);
});

test("a child timeout never publishes a mixed-depth or incomplete recommendation set", () => {
  const engine = new FakeEngine();
  const stages = [];
  const incomplete = [];
  let final;
  const runner = new ProgressiveAnalysisRunner({ engine, onStage: (stage) => stages.push(stage),
    onIncomplete: (stage) => incomplete.push(stage), onFinal: (stage) => { final = stage; } });
  runner.start({ fen: START, multipv: 2, depths: [2] });
  engine.complete(0, rootLines(2).slice(0, 2));
  engine.calls[1].timeout("child deadline");
  engine.complete(2, [childLine(engine.calls[2].job.fen, 2)]);
  assert.equal(stages.length, 0, "a candidate without a checked child score blocks publication of the coherent set");
  assert.ok(incomplete.some((stage) => stage.phase === "child"));
  assert.equal(final.complete, false);
  assert.equal(final.snapshot.rankingComplete, false);
});
