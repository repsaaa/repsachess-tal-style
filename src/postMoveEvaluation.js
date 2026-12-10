import { Chess } from "chess.js";
import { canonicalPositionId, isCompleteMultiPvSnapshot, isValidStockfishLine, positionAfterUci } from "./core.js";

const ENGINE_VERSION = "Stockfish 19 Full";

function freezeEvaluation(value) {
  return Object.freeze({
    ...value,
    line: Object.freeze({ ...value.line, wdl: Array.isArray(value.line?.wdl) ? Object.freeze([...value.line.wdl]) : null })
  });
}

/** Capture only an evaluated child FEN belonging to the exact hint the user played. */
export function capturePlayedMoveEvaluation(result, sourceFen, playedUci, resultingFen, config = {}) {
  if (!result || result.source !== "stockfish" || !playedUci || !Array.isArray(result.candidates)) return null;
  try {
    const source = new Chess(sourceFen);
    const normalizedSourceFen = source.fen();
    const sourcePositionId = canonicalPositionId(normalizedSourceFen);
    const playedPosition = positionAfterUci(normalizedSourceFen, playedUci);
    const normalizedResultFen = new Chess(resultingFen).fen();
    const resultingPositionId = canonicalPositionId(normalizedResultFen);
    if (canonicalPositionId(playedPosition) !== resultingPositionId || result.positionId !== sourcePositionId ||
        JSON.stringify(config) !== result.configKey) return null;

    const recommendation = [result.best, result.second, result.creative].find((candidate) => candidate?.uci === playedUci);
    if (!recommendation) return null;
    const entry = recommendation.afterMoveEvaluation;
    if (!entry || entry.engineVersion !== ENGINE_VERSION || entry.uci !== playedUci ||
        entry.rootAnalysisId !== result.analysisId || entry.rootDepth !== recommendation.depth ||
        entry.configKey !== result.configKey || entry.sourcePositionId !== sourcePositionId ||
        canonicalPositionId(entry.sourceFen) !== sourcePositionId || entry.resultingPositionId !== resultingPositionId ||
        canonicalPositionId(entry.resultingFen) !== resultingPositionId || entry.depth !== recommendation.depth ||
        !entry.line || entry.line.multipv !== 1 || entry.line.depth !== entry.depth ||
        canonicalPositionId(entry.line.fen) !== resultingPositionId ||
        !isCompleteMultiPvSnapshot([entry.line], 1, resultingPositionId, entry.resultingFen) ||
        !isValidStockfishLine(entry.resultingFen, entry.line, resultingPositionId)) return null;

    return freezeEvaluation({
      ...entry,
      sourceFen: normalizedSourceFen,
      sourcePositionId,
      sourceTurn: source.turn(),
      resultingFen: normalizedResultFen,
      resultingPositionId
    });
  } catch { return null; }
}

/** Reuse only an actual Stockfish child-position search with matching FEN and settings. */
export function positionEvaluationForNode(node, currentFen, config = {}) {
  const evaluation = node?.postMoveEvaluation;
  if (!evaluation || !node.parent || !node.move || evaluation.engineVersion !== ENGINE_VERSION) return null;
  try {
    const currentPositionId = canonicalPositionId(currentFen);
    const nodePositionId = canonicalPositionId(node.fen);
    const parentPositionId = canonicalPositionId(node.parent.fen);
    const expectedUci = node.move.from + node.move.to + (node.move.promotion || "");
    if (currentPositionId !== nodePositionId || evaluation.resultingPositionId !== nodePositionId ||
        canonicalPositionId(evaluation.resultingFen) !== nodePositionId || evaluation.sourcePositionId !== parentPositionId ||
        canonicalPositionId(evaluation.sourceFen) !== parentPositionId || evaluation.uci !== expectedUci ||
        evaluation.configKey !== JSON.stringify(config) || !evaluation.line || evaluation.line.multipv !== 1 ||
        evaluation.line.depth !== evaluation.depth || canonicalPositionId(evaluation.line.fen) !== nodePositionId ||
        !isValidStockfishLine(currentFen, evaluation.line, nodePositionId)) return null;
    return evaluation;
  } catch { return null; }
}

/** Keep the played-line forecast until a strictly deeper Stockfish search of this exact FEN/config exists. */
export function evaluationForCurrentPosition(node, currentFen, config = {}, searchResult = null) {
  let turn = "w";
  try { turn = new Chess(currentFen).turn(); } catch { /* Invalid drafts have no engine evaluation. */ }
  const cached = positionEvaluationForNode(node, currentFen, config);
  let currentPositionId = null;
  try { currentPositionId = canonicalPositionId(currentFen); } catch { /* No valid position to match. */ }
  const comparableRootSearch = cached && searchResult?.source === "stockfish" &&
    searchResult.positionId === currentPositionId && searchResult.configKey === cached.configKey &&
    Number.isInteger(searchResult.objectiveDepth) && searchResult.objectiveDepth > 0;
  if (cached && (!comparableRootSearch || cached.depth >= Number(searchResult.objectiveDepth))) {
    return Object.freeze({ candidate: cached.line, turn, cached, source: "stockfish" });
  }
  return Object.freeze({ candidate: searchResult?.objectiveBest || searchResult?.best || null, turn, cached: null, source: searchResult?.source || null });
}

/** Close an interrupted search without leaving UI rows that claim a child score is still running. */
export function finalizeUnavailablePostMoveEvaluations(result) {
  if (!result || !Array.isArray(result.candidates)) return result;
  const candidates = result.candidates.map((candidate) => Object.freeze({
    ...candidate,
    afterMoveStatus: candidate.afterMoveEvaluation ? "ready" : "unavailable"
  }));
  const find = (candidate) => candidate && candidates.find((item) =>
    item.multipv === candidate.multipv && item.uci === candidate.uci) || null;
  return Object.freeze({
    ...result,
    candidates: Object.freeze(candidates),
    best: find(result.best),
    second: find(result.second),
    creative: find(result.creative)
  });
}
