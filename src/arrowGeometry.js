const SQUARE_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/i;
export const MAX_DISPLAYED_ARROWS = 3;

/** Return a trimmed SVG segment that remains exactly on the square-center axis. */
export function arrowSegment(uci, flipped = false, trimStart = 0.16, trimEnd = 0.20, laneOffset = 0) {
  if (typeof uci !== "string" || !SQUARE_RE.test(uci)) return null;
  const file = (square) => square.charCodeAt(0) - 97;
  const rank = (square) => Number(square[1]) - 1;
  const center = (square) => ({
    x: (flipped ? 7 - file(square) : file(square)) + 0.5,
    y: (flipped ? rank(square) : 7 - rank(square)) + 0.5
  });
  const from = center(uci.slice(0, 2));
  const to = center(uci.slice(2, 4));
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (!length) return null;
  const offsetX = -dy / length * Number(laneOffset || 0);
  const offsetY = dx / length * Number(laneOffset || 0);
  return {
    x1: from.x + dx / length * trimStart + offsetX,
    y1: from.y + dy / length * trimStart + offsetY,
    x2: to.x - dx / length * trimEnd + offsetX,
    y2: to.y - dy / length * trimEnd + offsetY
  };
}

const squareCenter = (square) => ({
  x: square.charCodeAt(0) - 97 + 0.5,
  y: 7 - (Number(square[1]) - 1) + 0.5
});

function routeFor(candidate) {
  const uci = String(candidate?.uci || "");
  if (!SQUARE_RE.test(uci)) return null;
  const from = squareCenter(uci.slice(0, 2));
  const to = squareCenter(uci.slice(2, 4));
  return { from, to };
}

function routesOverlap(first, second) {
  const ax = first.to.x - first.from.x;
  const ay = first.to.y - first.from.y;
  const bx = second.to.x - second.from.x;
  const by = second.to.y - second.from.y;
  const aLength = Math.hypot(ax, ay);
  const bLength = Math.hypot(bx, by);
  const cross = (x1, y1, x2, y2) => x1 * y2 - y1 * x2;
  const epsilon = 1e-8;
  if (Math.abs(cross(ax, ay, bx, by)) > epsilon * aLength * bLength) return false;
  if (Math.abs(cross(ax, ay, second.from.x - first.from.x, second.from.y - first.from.y)) > epsilon * aLength) return false;
  const lengthSquared = ax * ax + ay * ay;
  const firstEnd = lengthSquared;
  const secondStart = (second.from.x - first.from.x) * ax + (second.from.y - first.from.y) * ay;
  const secondEnd = (second.to.x - first.from.x) * ax + (second.to.y - first.from.y) * ay;
  return Math.min(firstEnd, Math.max(secondStart, secondEnd)) - Math.max(0, Math.min(secondStart, secondEnd)) > epsilon;
}

/** Locally offset only candidate routes whose centerlines share a non-zero segment. */
export function arrowsInRenderOrder(candidates) {
  const list = (Array.isArray(candidates) ? candidates : [])
    .filter((candidate) => Number(candidate?.recommendationRank) <= MAX_DISPLAYED_ARROWS)
    .slice(0, MAX_DISPLAYED_ARROWS);
  const offsets = new Map();
  const routes = list.map(routeFor);
  const groups = [];
  const visited = new Set();
  for (let start = 0; start < list.length; start += 1) {
    if (visited.has(start) || !routes[start]) continue;
    const group = [];
    const pending = [start];
    visited.add(start);
    while (pending.length) {
      const current = pending.pop();
      group.push(list[current]);
      for (let other = 0; other < list.length; other += 1) {
        if (visited.has(other) || !routes[other] || !routesOverlap(routes[current], routes[other])) continue;
        visited.add(other);
        pending.push(other);
      }
    }
    if (group.length > 1) groups.push(group);
  }
  for (const group of groups) {
    const ranked = group.slice().sort((a, b) => Number(a.recommendationRank) - Number(b.recommendationRank));
    const lanes = [0];
    for (let index = 1; index < ranked.length; index += 1) lanes.push((index % 2 ? 1 : -1) * Math.ceil(index / 2) * 0.055);
    ranked.forEach((candidate, index) => offsets.set(candidate, lanes[index]));
  }
  return list
    .map((candidate) => ({ ...candidate, arrowLaneOffset: offsets.get(candidate) || 0 }))
    .sort((a, b) => Number(b.recommendationRank) - Number(a.recommendationRank));
}
