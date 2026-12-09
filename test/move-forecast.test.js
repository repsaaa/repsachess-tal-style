import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { START_FEN, canonicalPositionId, positionAfterUci } from "../src/core.js";
import { capturePlayedMoveForecast, forecastForNode } from "../src/moveForecast.js";

function makeSnapshot(fen) {
  const game = new Chess(fen);
  const moves = game.turn() === "w"
    ? [["e2e4", "e2e4 e7e5", 23, [620, 280, 100]], ["d2d4", "d2d4 d7d5", 18, [600, 300, 100]], ["g1f3", "g1f3 d7d5", 15, [580, 300, 120]]]
    : [["d7d5", "d7d5 e2e4", 23, [620, 280, 100]], ["e7e5", "e7e5 d2d4", 18, [600, 300, 100]], ["c7c5", "c7c5 d2d4", 15, [580, 300, 120]]];
  const positionId = canonicalPositionId(fen);
  const candidates = moves.map(([uci, pv, cp, wdl], index) => ({
    fen, positionId, analysisId: 7, depth: 10, multipv: index + 1, uci, pv, cp, mate: null, wdl
  }));
  return {
    source: "stockfish", positionId, objectiveDepth: 10, analysisId: 7, expectedPvs: 10,
    candidates, best: candidates[0], second: candidates[1], creative: { ...candidates[2], loss: 8 }
  };
}

function makeNode(fen, parent, uci, forecast) {
  const game = new Chess(parent.fen);
  const move = game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return { fen, parent, move, forecast };
}

for (const [label, fen, role] of [
  ["white best", START_FEN, "best"], ["white second", START_FEN, "second"], ["white creative", START_FEN, "creative"],
  ["black best", START_FEN.replace(" w ", " b "), "best"], ["black second", START_FEN.replace(" w ", " b "), "second"],
  ["black creative", START_FEN.replace(" w ", " b "), "creative"]
]) {
  test(`played ${label} keeps that PV's cp and WDL on its exact history node`, () => {
    const snapshot = makeSnapshot(fen);
    const selected = snapshot[role];
    const afterFen = positionAfterUci(fen, selected.uci);
    const forecast = capturePlayedMoveForecast(snapshot, fen, selected.uci, afterFen);
    assert.ok(forecast);
    assert.equal(forecast.sourceTurn, new Chess(fen).turn());
    assert.equal(forecast.line.cp, selected.cp);
    assert.equal(forecast.line.mate, null);
    assert.deepEqual(forecast.line.wdl, selected.wdl);

    const node = makeNode(afterFen, { fen }, selected.uci, forecast);
    assert.equal(forecastForNode(node), forecast);

    // A different search for the resulting position must not alter the edge's forecast.
    const newPositionResult = { best: { cp: selected.cp + 5, wdl: [700, 200, 100] } };
    assert.equal(newPositionResult.best.cp, selected.cp + 5);
    assert.equal(forecastForNode(node).line.cp, selected.cp);
    assert.deepEqual(forecastForNode(node).line.wdl, selected.wdl);
  });
}

test("mate forecast retains exact mate score and WDL without cp conversion", () => {
  const snapshot = makeSnapshot(START_FEN);
  const candidate = { ...snapshot.best, cp: null, mate: 3, wdl: [980, 20, 0] };
  const mateSnapshot = { ...snapshot, candidates: [candidate, ...snapshot.candidates.slice(1)], best: candidate };
  const afterFen = positionAfterUci(START_FEN, candidate.uci);
  const forecast = capturePlayedMoveForecast(mateSnapshot, START_FEN, candidate.uci, afterFen);
  assert.ok(forecast);
  assert.equal(forecast.line.cp, null);
  assert.equal(forecast.line.mate, 3);
  assert.deepEqual(forecast.line.wdl, [980, 20, 0]);
});

test("an unrecommended legal move does not inherit another move's forecast", () => {
  const snapshot = makeSnapshot(START_FEN);
  const afterFen = positionAfterUci(START_FEN, "c2c4");
  assert.equal(capturePlayedMoveForecast(snapshot, START_FEN, "c2c4", afterFen), null);
});

test("forecast is rejected for cloud, stale position, mismatched result FEN, or mismatched branch", () => {
  const snapshot = makeSnapshot(START_FEN);
  const uci = snapshot.best.uci;
  const afterFen = positionAfterUci(START_FEN, uci);
  assert.equal(capturePlayedMoveForecast({ ...snapshot, source: "lichess-cloud-eval" }, START_FEN, uci, afterFen), null);
  assert.equal(capturePlayedMoveForecast(snapshot, START_FEN.replace(" w ", " b "), uci, afterFen), null);
  assert.equal(capturePlayedMoveForecast(snapshot, START_FEN, uci, positionAfterUci(START_FEN, "d2d4")), null);

  const forecast = capturePlayedMoveForecast(snapshot, START_FEN, uci, afterFen);
  const branchNode = makeNode(positionAfterUci(START_FEN, "d2d4"), { fen: START_FEN }, "e2e4", forecast);
  assert.equal(forecastForNode(branchNode), null);
  assert.equal(forecastForNode({ ...makeNode(afterFen, { fen: START_FEN }, uci, forecast), fen: positionAfterUci(START_FEN, "d2d4") }), null);
});

test("sibling branches keep separate forecasts; a no-forecast branch stays empty", () => {
  const root = { fen: START_FEN };
  const snapshot = makeSnapshot(START_FEN);
  const bestFen = positionAfterUci(START_FEN, snapshot.best.uci);
  const bestForecast = capturePlayedMoveForecast(snapshot, START_FEN, snapshot.best.uci, bestFen);
  const hinted = makeNode(bestFen, root, snapshot.best.uci, bestForecast);
  const otherFen = positionAfterUci(START_FEN, "c2c4");
  const unhinted = makeNode(otherFen, root, "c2c4", null);
  assert.equal(forecastForNode(hinted).line.uci, "e2e4");
  assert.equal(forecastForNode(unhinted), null);
});
