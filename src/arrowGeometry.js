const SQUARE_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/i;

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

/** Offset only trajectories that share the same source and destination squares (promotion alternatives). */
export function arrowsInRenderOrder(candidates) {
  const list = (Array.isArray(candidates) ? candidates : []).slice();
  const groups = new Map();
  for (const candidate of list) {
    const key = String(candidate?.uci || "").slice(0, 4).toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(candidate);
  }
  const offsets = new Map();
  for (const group of groups.values()) {
    const ranked = group.slice().sort((a, b) => Number(a.recommendationRank) - Number(b.recommendationRank));
    if (ranked.length === 1) continue;
    const lanes = [0];
    for (let index = 1; index < ranked.length; index += 1) lanes.push((index % 2 ? 1 : -1) * Math.ceil(index / 2) * 0.055);
    ranked.forEach((candidate, index) => offsets.set(candidate, lanes[index]));
  }
  return list
    .map((candidate) => ({ ...candidate, arrowLaneOffset: offsets.get(candidate) || 0 }))
    .sort((a, b) => Number(b.recommendationRank) - Number(a.recommendationRank));
}
