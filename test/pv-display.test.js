import test from "node:test";
import assert from "node:assert/strict";
import { START_FEN, canonicalPositionId, positionAfterUci } from "../src/core.js";
import { principalVariationText } from "../src/pvDisplay.js";

test("recommendation continuation uses the candidate move and its own child-FEN evaluation PV", () => {
  const uci = "e2e4";
  const resultingFen = positionAfterUci(START_FEN, uci);
  const candidate = {
    uci,
    pv: "e2e4 c7c5 g1f3",
    depth: 10,
    afterMoveStatus: "ready",
    afterMoveEvaluation: {
      uci,
      sourceFen: START_FEN,
      sourcePositionId: canonicalPositionId(START_FEN),
      resultingFen,
      resultingPositionId: canonicalPositionId(resultingFen),
      depth: 10,
      line: { fen: resultingFen, multipv: 1, depth: 10, uci: "e7e5", pv: "e7e5 g1f3 b8c6" }
    }
  };
  assert.equal(principalVariationText(candidate, START_FEN), "e4 e5 Nf3 Nc6");
  assert.notEqual(principalVariationText(candidate, START_FEN), "e4 c5 Nf3",
    "the root PV is not presented as if it produced the separate child-position score");
});

test("a child line from another candidate or FEN is never attached to the visible continuation", () => {
  const resultingFen = positionAfterUci(START_FEN, "e2e4");
  const candidate = {
    uci: "d2d4",
    pv: "d2d4 d7d5",
    afterMoveStatus: "ready",
    afterMoveEvaluation: {
      uci: "e2e4",
      sourceFen: START_FEN,
      sourcePositionId: canonicalPositionId(START_FEN),
      resultingFen,
      resultingPositionId: canonicalPositionId(resultingFen),
      depth: 10,
      line: { fen: resultingFen, multipv: 1, depth: 10, uci: "e7e5", pv: "e7e5" }
    }
  };
  assert.equal(principalVariationText(candidate, START_FEN), "",
    "a mismatched score/line provenance is not shown as this candidate's analysis");
});

test("terminal candidate shows only its legal move and the real terminal label", () => {
  const fen = "7k/5Q2/6K1/8/8/8/8/8 w - - 0 1";
  assert.equal(principalVariationText({ uci: "f7g7", afterMoveStatus: "ready",
    afterMoveEvaluation: { terminalOutcome: { type: "checkmate", winner: "w" } } }, fen), "Qg7# · мат");
});
