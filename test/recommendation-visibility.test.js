import test from "node:test";
import assert from "node:assert/strict";
import { visibleSecondCandidate } from "../src/recommendationVisibility.js";

const winningScore = (distance) => Object.freeze({ cp: null, mate: null, wdl: null, bound: null,
  outcome: "win", terminal: true, mateDistance: distance });
const drawingScore = Object.freeze({ cp: null, mate: null, wdl: null, bound: null,
  outcome: "draw", terminal: true, mateDistance: 0 });

function rankedResult(bestScore, secondScore) {
  const best = { uci: "e2e4", comparisonScore: bestScore };
  const second = { uci: "d2d4", comparisonScore: secondScore };
  return { rankingBasis: "post-move-stockfish", best, second, rankedCandidates: [best, second] };
}

test("PV2 display keeps the runner-approved second of several forced mating moves", () => {
  const result = rankedResult(winningScore(2), winningScore(4));
  assert.equal(visibleSecondCandidate(result, 50, "unused")?.uci, "d2d4",
    "UI uses the same outcome-aware safety rule as ranking instead of requiring a cp score");
});

test("PV2 display keeps an approved terminal win and exact terminal draw pair", () => {
  assert.equal(visibleSecondCandidate(rankedResult(winningScore(1), winningScore(3)), 50, "unused")?.uci, "d2d4",
    "two forced mating alternatives remain visible even without fabricated cp/WDL");
  assert.equal(visibleSecondCandidate(rankedResult(drawingScore, drawingScore), 50, "unused")?.uci, "d2d4",
    "a proven terminal draw is treated consistently with runner ranking");
});

test("PV2 display does not revive a move rejected by runner's terminal-outcome safety rule", () => {
  assert.equal(visibleSecondCandidate(rankedResult(winningScore(1), drawingScore), 50, "unused"), null);
});
