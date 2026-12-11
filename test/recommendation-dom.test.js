import test from "node:test";
import assert from "node:assert/strict";
import { recommendationDomMatchesResult } from "../src/recommendationDom.js";

const candidates = [
  { recommendationRank: 1, rootMultiPvRank: 1, uci: "e2e4" },
  { recommendationRank: 2, rootMultiPvRank: 2, uci: "d2d4" },
  { recommendationRank: 3, rootMultiPvRank: 3, uci: "g1f3" }
];
const result = { positionId: "fen-id", rankingComplete: true, rankingComparable: true, rankedCandidates: candidates };
const cards = candidates.map((candidate) => ({ rank: candidate.recommendationRank, multipvRank: candidate.rootMultiPvRank, uci: candidate.uci }));
const arrows = candidates.map((candidate) => ({ rank: candidate.recommendationRank, uci: candidate.uci }));

test("startup marker requires all visible recommendation cards and arrows to match published rank and UCI", () => {
  assert.equal(recommendationDomMatchesResult({ result, positionId: "fen-id", expectedCount: 3, cards, arrows }), true);
  assert.equal(recommendationDomMatchesResult({ result, positionId: "fen-id", expectedCount: 5, cards, arrows }), false,
    "positions with fewer legal moves use the actual expected count");
  assert.equal(recommendationDomMatchesResult({ result, positionId: "other-fen", expectedCount: 3, cards, arrows }), false);
  assert.equal(recommendationDomMatchesResult({ result, positionId: "fen-id", expectedCount: 3, cards: cards.slice(0, 2), arrows }), false);
  assert.equal(recommendationDomMatchesResult({ result, positionId: "fen-id", expectedCount: 3, cards, arrows: arrows.slice(0, 2) }), false);
  assert.equal(recommendationDomMatchesResult({ result, positionId: "fen-id", expectedCount: 3,
    cards: cards.map((card, index) => index === 1 ? { ...card, uci: "c2c4" } : card), arrows }), false);
  assert.equal(recommendationDomMatchesResult({ result, positionId: "fen-id", expectedCount: 3,
    cards, arrows: arrows.map((arrow, index) => index === 1 ? { ...arrow, uci: "c2c4" } : arrow) }), false);
  assert.equal(recommendationDomMatchesResult({ result, positionId: "fen-id", expectedCount: 3,
    cards: cards.map((card, index) => index === 0 ? { ...card, multipvRank: 2 } : card), arrows }), false);
  assert.equal(recommendationDomMatchesResult({ result: { ...result, rankingComplete: false }, positionId: "fen-id", expectedCount: 3, cards, arrows }), false);
  assert.equal(recommendationDomMatchesResult({ result: { ...result, rankingComparable: undefined }, positionId: "fen-id", expectedCount: 3, cards, arrows }), false);
});
