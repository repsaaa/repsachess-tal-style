import test from "node:test";
import assert from "node:assert/strict";
import { recommendationDomMatchesResult } from "../src/recommendationDom.js";

const candidates = [
  { recommendationRank: 1, rootMultiPvRank: 1, uci: "e2e4" },
  { recommendationRank: 2, rootMultiPvRank: 2, uci: "d2d4" },
  { recommendationRank: 3, rootMultiPvRank: 3, uci: "g1f3" },
  { recommendationRank: 4, rootMultiPvRank: 4, uci: "c2c4" },
  { recommendationRank: 5, rootMultiPvRank: 5, uci: "b1c3" }
];
const result = { positionId: "fen-id", rankingComplete: true, rankingComparable: true, rankedCandidates: candidates };
const threeCandidateResult = { ...result, rankedCandidates: candidates.slice(0, 3) };
const cards = candidates.map((candidate) => ({ rank: candidate.recommendationRank, multipvRank: candidate.rootMultiPvRank, uci: candidate.uci }));
const arrows = candidates.slice(0, 2).map((candidate) => ({ rank: candidate.recommendationRank, uci: candidate.uci }));
const threeCards = cards.slice(0, 3);

test("startup marker requires five visible cards and the matching first two arrows", () => {
  assert.equal(recommendationDomMatchesResult({ result, positionId: "fen-id", expectedCount: 5, cards, arrows }), true);
  assert.equal(recommendationDomMatchesResult({ result, positionId: "fen-id", expectedCount: 5, cards, arrows: [...arrows, { rank: 3, uci: "g1f3" }] }), false,
    "arrows beyond the two displayed ranks are not accepted");
  assert.equal(recommendationDomMatchesResult({ result: threeCandidateResult, positionId: "fen-id", expectedCount: 3, cards: threeCards, arrows }), true,
    "positions with fewer than five legal candidates use their actual count and show at most two arrows");
  assert.equal(recommendationDomMatchesResult({ result, positionId: "other-fen", expectedCount: 5, cards, arrows }), false);
  assert.equal(recommendationDomMatchesResult({ result, positionId: "fen-id", expectedCount: 5, cards: cards.slice(0, 4), arrows }), false);
  assert.equal(recommendationDomMatchesResult({ result, positionId: "fen-id", expectedCount: 5, cards, arrows: arrows.slice(0, 1) }), false,
    "when there are at least two cards both visible arrow records are required");
  assert.equal(recommendationDomMatchesResult({ result: threeCandidateResult, positionId: "fen-id", expectedCount: 3,
    cards: threeCards.map((card, index) => index === 1 ? { ...card, uci: "c2c4" } : card), arrows }), false);
  assert.equal(recommendationDomMatchesResult({ result: threeCandidateResult, positionId: "fen-id", expectedCount: 3,
    cards: threeCards, arrows: arrows.map((arrow, index) => index === 1 ? { ...arrow, uci: "c2c4" } : arrow) }), false);
  assert.equal(recommendationDomMatchesResult({ result: threeCandidateResult, positionId: "fen-id", expectedCount: 3,
    cards: threeCards.map((card, index) => index === 0 ? { ...card, multipvRank: 2 } : card), arrows }), false);
  assert.equal(recommendationDomMatchesResult({ result: { ...threeCandidateResult, rankingComplete: false }, positionId: "fen-id", expectedCount: 3, cards: threeCards, arrows }), false);
  assert.equal(recommendationDomMatchesResult({ result: { ...threeCandidateResult, rankingComparable: undefined }, positionId: "fen-id", expectedCount: 3, cards: threeCards, arrows }), false);
});

test("startup DOM validation accepts filtered cards while limiting board output to two arrows", () => {
  const filtered = { ...result, rankedCandidates: candidates.slice(0, 2) };
  const filteredCards = cards.slice(0, 2);
  const filteredArrows = arrows.slice(0, 2);
  assert.equal(recommendationDomMatchesResult({ result: filtered, positionId: "fen-id", expectedCount: 2,
    cards: filteredCards, arrows: filteredArrows }), true);
  assert.equal(recommendationDomMatchesResult({ result: filtered, positionId: "fen-id", expectedCount: 5,
    cards: filteredCards, arrows: filteredArrows }), false,
    "a filtered panel is checked against its actual qualifying count, not the requested MultiPV count");
});

test("one filtered recommendation produces one matching arrow", () => {
  const single = { ...result, rankedCandidates: candidates.slice(0, 1) };
  assert.equal(recommendationDomMatchesResult({ result: single, positionId: "fen-id", expectedCount: 1,
    cards: cards.slice(0, 1), arrows: arrows.slice(0, 1) }), true);
  assert.equal(recommendationDomMatchesResult({ result: single, positionId: "fen-id", expectedCount: 1,
    cards: cards.slice(0, 1), arrows: [] }), false);
});
