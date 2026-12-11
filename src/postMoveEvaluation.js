import { Chess } from "chess.js";
import { canonicalPositionId, getTerminalPositionOutcome, isCompleteMultiPvSnapshot, isValidStockfishLine, positionAfterUci } from "./core.js";

const ENGINE_VERSION = "Stockfish 19 Full";

function freezeEvaluation(value) {
  return Object.freeze({
    ...value,
    line: value.line ? Object.freeze({ ...value.line, wdl: Array.isArray(value.line.wdl) ? Object.freeze([...value.line.wdl]) : null }) : null,
    terminalOutcome: value.terminalOutcome ? Object.freeze({ ...value.terminalOutcome }) : null,
    terminalHistoryFens: Array.isArray(value.terminalHistoryFens) ? Object.freeze([...value.terminalHistoryFens]) : null
  });
}

function validChildEvaluation(entry, resultId, resultFen, expectedTurn) {
  if (!entry || entry.resultingPositionId !== resultId || canonicalPositionId(entry.resultingFen) !== resultId ||
      (entry.moverColor != null && entry.moverColor !== expectedTurn)) return false;
  if (entry.terminalOutcome) {
    if (entry.line || entry.moverColor !== expectedTurn) return false;
    const actual = getTerminalPositionOutcome(resultFen, entry.terminalHistoryFens || []);
    return Boolean(actual && actual.type === entry.terminalOutcome.type && actual.winner === entry.terminalOutcome.winner &&
      (actual.reason || null) === (entry.terminalOutcome.reason || null));
  }
  return Boolean(entry.line && entry.line.multipv === 1 && entry.line.depth === entry.depth &&
    canonicalPositionId(entry.line.fen) === resultId && isCompleteMultiPvSnapshot([entry.line], 1, resultId, resultFen) &&
    isValidStockfishLine(resultFen, entry.line, resultId));
}

/** Return the actual terminal outcome of the current FEN, including repetition history. */
export function terminalPositionEvaluation(fen, historyFens = []) {
  try {
    const terminalOutcome = getTerminalPositionOutcome(fen, historyFens);
    if (!terminalOutcome) return null;
    return Object.freeze({
      candidate: Object.freeze({ terminalOutcome: Object.freeze({ ...terminalOutcome }) }),
      turn: new Chess(fen).turn(),
      cached: null,
      terminalOutcome: Object.freeze({ ...terminalOutcome }),
      source: "stockfish-terminal"
    });
  } catch { return null; }
}

/** Short provenance label for the score currently shown on the evaluation bar. */
export function evaluationStatusText(evaluationView, result = null, hasWdl = false) {
  if (evaluationView?.terminalOutcome) {
    const outcome = evaluationView.terminalOutcome;
    if (outcome.type === "checkmate") return "Текущая позиция · мат";
    if (outcome.type === "stalemate") return "Текущая позиция · пат";
    return "Текущая позиция · ничья";
  }
  if (evaluationView?.cached) return "Stockfish · сохранённый анализ этой позиции · глубина " + evaluationView.cached.depth;
  if (result) return (result.complete === false ? "Предварительно · " : "") +
    (hasWdl ? "WDL · Stockfish · глубина " + result.objectiveDepth : "WDL нет · шкала нейтральная");
  return "Ожидаем оценку";
}

/** Capture only an evaluated child FEN belonging to the exact hint the user played. */
export function capturePlayedMoveEvaluation(result, sourceFen, playedUci, resultingFen, config = {}) {
  if (!result || result.source !== "stockfish" || !playedUci || !Array.isArray(result.rankedCandidates) ||
      !Array.isArray(result.rootCandidates)) return null;
  try {
    const source = new Chess(sourceFen);
    const normalizedSourceFen = source.fen();
    const sourcePositionId = canonicalPositionId(normalizedSourceFen);
    const playedPosition = positionAfterUci(normalizedSourceFen, playedUci);
    const normalizedResultFen = new Chess(resultingFen).fen();
    const resultingPositionId = canonicalPositionId(normalizedResultFen);
    if (canonicalPositionId(playedPosition) !== resultingPositionId || result.positionId !== sourcePositionId ||
        JSON.stringify(config) !== result.configKey) return null;

    const recommendation = result.rankedCandidates.find((candidate) => candidate?.uci === playedUci);
    if (!recommendation) return null;
    const rootCandidate = result.rootCandidates.find((candidate) => candidate?.multipv === recommendation.multipv &&
      candidate?.uci === playedUci);
    if (!rootCandidate || rootCandidate.afterMoveEvaluation !== recommendation.afterMoveEvaluation) return null;
    const entry = recommendation.afterMoveEvaluation;
    if (!entry || entry.engineVersion !== ENGINE_VERSION || entry.uci !== playedUci ||
        entry.rootAnalysisId !== result.analysisId || entry.rootDepth !== recommendation.depth ||
        entry.configKey !== result.configKey || entry.sourcePositionId !== sourcePositionId ||
        canonicalPositionId(entry.sourceFen) !== sourcePositionId || entry.resultingPositionId !== resultingPositionId ||
        canonicalPositionId(entry.resultingFen) !== resultingPositionId || entry.depth !== recommendation.depth ||
        !validChildEvaluation(entry, resultingPositionId, normalizedResultFen, source.turn())) return null;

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
        evaluation.configKey !== JSON.stringify(config) || !validChildEvaluation(evaluation, nodePositionId, currentFen, node.move.color)) return null;
    return evaluation;
  } catch { return null; }
}

/** Preserve an exact played-line forecast when an existing history branch is replayed.
 * A fresh root snapshot may not exist yet, so null/invalid/equal-depth replacements
 * must not erase the still-valid child-position search. */
export function retainCompatiblePlayedMoveEvaluation(node, incoming, currentFen, config = {}) {
  const saved = positionEvaluationForNode(node, currentFen, config);
  const proposed = incoming
    ? positionEvaluationForNode({ ...node, postMoveEvaluation: incoming }, currentFen, config)
    : null;
  if (!saved) return proposed;
  if (!proposed || Number(proposed.depth) <= Number(saved.depth)) return saved;
  return proposed;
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
    return Object.freeze({ candidate: cached.terminalOutcome ? { terminalOutcome: cached.terminalOutcome } : cached.line,
      turn, cached, terminalOutcome: cached.terminalOutcome || null, source: "stockfish" });
  }
  return Object.freeze({ candidate: searchResult?.objectiveBest || null, turn, cached: null, source: searchResult?.source || null });
}

/** Close an interrupted search without leaving UI rows that claim a child score is still running. */
export function finalizeUnavailablePostMoveEvaluations(result) {
  if (!result || !Array.isArray(result.rankedCandidates) || !Array.isArray(result.rootCandidates)) return result;
  const finalize = (candidate) => Object.freeze({
    ...candidate,
    afterMoveStatus: candidate.afterMoveEvaluation ? "ready" : "unavailable"
  });
  const rankedCandidates = result.rankedCandidates.map((candidate) => Object.freeze({
    ...finalize(candidate)
  }));
  const rootCandidates = result.rootCandidates.map(finalize);
  return Object.freeze({
    ...result,
    rankedCandidates: Object.freeze(rankedCandidates),
    rootCandidates: Object.freeze(rootCandidates)
  });
}
