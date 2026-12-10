import { canonicalPositionId, positionAfterUci, readPrincipalVariation } from "./core.js";

/** Render the candidate's root move followed by the exact child-search PV that
 * produced its displayed post-move score. */
export function principalVariationText(candidate, fen) {
  if (!candidate?.uci || !fen) return "";
  const evaluation = candidate.afterMoveEvaluation;
  if (candidate.afterMoveStatus && !evaluation) return "";
  let firstMove;
  try { firstMove = readPrincipalVariation(fen, candidate.uci, 1)[0]; } catch { return ""; }
  if (!firstMove) return "";
  if (evaluation?.terminalOutcome) {
    const outcome = evaluation.terminalOutcome.type === "checkmate" ? "мат" :
      evaluation.terminalOutcome.type === "stalemate" ? "пат" : "ничья";
    return firstMove + " · " + outcome;
  }
  if (evaluation?.line) {
    try {
      if (evaluation.uci !== candidate.uci || canonicalPositionId(evaluation.sourceFen) !== canonicalPositionId(fen) ||
          canonicalPositionId(positionAfterUci(fen, candidate.uci)) !== canonicalPositionId(evaluation.resultingFen) ||
          canonicalPositionId(evaluation.line.fen) !== canonicalPositionId(evaluation.resultingFen) ||
          evaluation.line.multipv !== 1 || evaluation.line.depth !== evaluation.depth) return "";
      return [firstMove, ...readPrincipalVariation(evaluation.resultingFen, evaluation.line.pv).slice(0, 3)].join(" ");
    } catch { return ""; }
  }
  return candidate.pv ? readPrincipalVariation(fen, candidate.pv).slice(0, 4).join(" ") : firstMove;
}
