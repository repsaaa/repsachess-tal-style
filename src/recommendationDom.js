/** Validate that the visible cards and board arrows are the exact published rows. */
export function recommendationDomMatchesResult({ result, positionId, expectedCount, cards, arrows }) {
  if (!result || result.positionId !== positionId || result.rankingComplete !== true ||
      result.rankingComparable !== true || !Number.isInteger(expectedCount) || expectedCount < 1) return false;
  const candidates = result.rankedCandidates;
  if (!Array.isArray(candidates) || candidates.length !== expectedCount ||
      !Array.isArray(cards) || !Array.isArray(arrows) || cards.length !== expectedCount ||
      arrows.length !== Math.min(expectedCount, 3)) return false;
  const byRank = new Map(candidates.map((candidate) => [Number(candidate.recommendationRank), candidate]));
  if (byRank.size !== expectedCount) return false;
  for (let rank = 1; rank <= expectedCount; rank += 1) {
    const candidate = byRank.get(rank);
    const card = cards.find((entry) => Number(entry.rank) === rank);
    const arrow = rank <= 3 ? arrows.find((entry) => Number(entry.rank) === rank) : null;
    if (!candidate || !card || !candidate.uci ||
        card.uci !== candidate.uci || (rank <= 3 && (!arrow || arrow.uci !== candidate.uci)) ||
        Number(card.multipvRank) !== Number(candidate.rootMultiPvRank ?? candidate.multipv)) return false;
  }
  return true;
}
