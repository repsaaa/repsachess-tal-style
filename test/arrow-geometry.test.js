import test from "node:test";
import assert from "node:assert/strict";
import { arrowSegment, arrowsInRenderOrder } from "../src/arrowGeometry.js";

function assertCollinearWithCenterAxis(uci, flipped) {
  const line = arrowSegment(uci, flipped);
  assert.ok(line);
  const [from, to] = [uci.slice(0, 2), uci.slice(2, 4)];
  const squareCenter = (square) => {
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]) - 1;
    return flipped ? { x: 7 - file + 0.5, y: rank + 0.5 } : { x: file + 0.5, y: 7 - rank + 0.5 };
  };
  const a = squareCenter(from);
  const b = squareCenter(to);
  const moveX = b.x - a.x;
  const moveY = b.y - a.y;
  const lineX = line.x2 - line.x1;
  const lineY = line.y2 - line.y1;
  assert.ok(Math.abs(moveX * lineY - moveY * lineX) < 1e-10, `${uci} stays on its square-center axis`);
  assert.ok((line.x1 - a.x) * moveX + (line.y1 - a.y) * moveY > 0, "line begins after the origin center");
  assert.ok((b.x - line.x2) * moveX + (b.y - line.y2) * moveY > 0, "line ends before the destination center");
}

test("the displayed arrow routes stay centered before and after a board flip", () => {
  for (const move of ["e2e4", "b1c3", "e1g1", "a7a8q", "h2h1n"]) {
    assertCollinearWithCenterAxis(move, false);
    assertCollinearWithCenterAxis(move, true);
  }
});

test("only two arrow geometries are calculated and blue remains the top layer", () => {
  const routes = [1, 2, 3, 4, 5].map((recommendationRank) => ({ recommendationRank, uci: "a7a8q" }));
  assert.deepEqual(arrowsInRenderOrder(routes).map(({ recommendationRank }) => recommendationRank), [2, 1]);
  assert.equal(arrowsInRenderOrder(routes).length, 2);
  assert.equal(arrowSegment("invalid", false), null);
});

test("a single eligible recommendation creates only the blue first-rank arrow", () => {
  const arrows = arrowsInRenderOrder([{ recommendationRank: 1, uci: "e2e4" }]);
  assert.deepEqual(arrows.map(({ recommendationRank, uci }) => [recommendationRank, uci]), [[1, "e2e4"]]);
});

test("only overlapping routes receive a small local lane; unrelated routes stay centered", () => {
  const ordinary = arrowsInRenderOrder([
    { recommendationRank: 1, uci: "e2e4" },
    { recommendationRank: 2, uci: "d2d4" }
  ]);
  assert.ok(ordinary.every((candidate) => candidate.arrowLaneOffset === 0));
  const promotions = arrowsInRenderOrder(["q", "r"].map((piece, index) => ({
    recommendationRank: index + 1, uci: "a7a8" + piece
  }))).sort((a, b) => a.recommendationRank - b.recommendationRank);
  const segments = promotions.map((candidate) => arrowSegment(candidate.uci, false, 0.16, 0.20, candidate.arrowLaneOffset));
  assert.equal(new Set(segments.map((segment) => `${segment.x1},${segment.y1},${segment.x2},${segment.y2}`)).size, 2,
    "coincident promotion routes get distinct local lanes");
  for (const segment of segments) {
    const dx = segment.x2 - segment.x1;
    const dy = segment.y2 - segment.y1;
    assert.ok(Math.abs(dx) < 1e-10, "local lanes stay parallel to the shared route");
  }
});

test("partially overlapping e2e4 and e2e3 arrows separate locally in either board orientation", () => {
  for (const flipped of [false, true]) {
    const [longBlue, shortGray] = arrowsInRenderOrder([
      { recommendationRank: 1, uci: "e2e4" },
      { recommendationRank: 2, uci: "e2e3" }
    ]).sort((a, b) => a.recommendationRank - b.recommendationRank);
    assert.equal(longBlue.arrowLaneOffset, 0, "the top-ranked blue arrow remains on the square-center axis");
    assert.notEqual(shortGray.arrowLaneOffset, 0, "the shorter overlapping arrow gets a local lane");

    const blueSegment = arrowSegment(longBlue.uci, flipped, 0.16, 0.20, longBlue.arrowLaneOffset);
    const orangeSegment = arrowSegment(shortGray.uci, flipped, 0.16, 0.20, shortGray.arrowLaneOffset);
    const dx = blueSegment.x2 - blueSegment.x1;
    const dy = blueSegment.y2 - blueSegment.y1;
    const separation = Math.abs(dx * (orangeSegment.y1 - blueSegment.y1) - dy * (orangeSegment.x1 - blueSegment.x1)) / Math.hypot(dx, dy);
    assert.ok(separation > 0.05 && separation < 0.06, "the shared segment is visibly separated by a small lane");
    assertCollinearWithCenterAxis(longBlue.uci, flipped);
  }
  const renderOrder = arrowsInRenderOrder([
    { recommendationRank: 1, uci: "e2e4" },
    { recommendationRank: 2, uci: "e2e3" }
  ]);
  assert.deepEqual(renderOrder.map(({ recommendationRank }) => recommendationRank), [2, 1], "blue remains rendered last");
});
