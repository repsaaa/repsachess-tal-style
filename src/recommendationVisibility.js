import { isOrderedMultiPvPrefix, isValidMultiPvPrefix } from "./core.js";
import { secondCandidateIsSafe } from "./depthAnalysisRunner.js";

/** Use the same safety predicate as runner ranking for the visible PV2. */
export function visibleSecondCandidate(result, maxLoss, currentFen) {
  if (!result?.best?.uci || !result?.second?.uci) return null;

  if (result.rankingBasis === "post-move-stockfish") {
    const ranked = result.rankedCandidates;
    if (!Array.isArray(ranked) || ranked[0]?.uci !== result.best.uci || ranked[1]?.uci !== result.second.uci ||
        !result.best.comparisonScore || !result.second.comparisonScore) return null;
    return secondCandidateIsSafe(result.best.comparisonScore, result.second.comparisonScore, maxLoss)
      ? result.second : null;
  }

  const candidates = result.candidates;
  if (!Array.isArray(candidates) || candidates.length < 2 ||
      candidates[0]?.uci !== result.best.uci || candidates[1]?.uci !== result.second.uci) return null;
  const pair = candidates.slice(0, 2);
  const expectedPvs = Math.max(2, Number(result.expectedPvs) || candidates.length);
  if (!isValidMultiPvPrefix(pair, expectedPvs, result.positionId, currentFen) ||
      !isOrderedMultiPvPrefix(pair) || !secondCandidateIsSafe(result.best, result.second, maxLoss)) return null;
  return result.second;
}
