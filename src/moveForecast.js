import { Chess } from "chess.js";
import { canonicalPositionId, isValidMultiPvPrefix, isValidStockfishLine } from "./core.js";

function moveUci(move) {
  if (!move?.from || !move?.to) return "";
  return move.from + move.to + (move.promotion || "");
}

function sameScore(left, right) {
  return left?.cp === right?.cp && left?.mate === right?.mate &&
    JSON.stringify(left?.wdl ?? null) === JSON.stringify(right?.wdl ?? null);
}

/** Capture one recommendation line from the coherent snapshot that owns the played move. */
export function capturePlayedMoveForecast(result, sourceFen, playedUci, resultingFen) {
  if (!result || result.source === "lichess-cloud-eval" || !playedUci ||
      !Array.isArray(result.candidates) || !result.candidates.length) return null;
  try {
    const sourceGame = new Chess(sourceFen);
    const normalizedSourceFen = sourceGame.fen();
    const sourcePositionId = canonicalPositionId(normalizedSourceFen);
    const sourceTurn = sourceGame.turn();
    const resultGame = new Chess(resultingFen);
    const normalizedResultFen = resultGame.fen();
    const resultingPositionId = canonicalPositionId(normalizedResultFen);
    if (result.positionId !== sourcePositionId || !Number.isInteger(result.analysisId)) return null;
    const expectedPvs = Math.max(1, Number(result.expectedPvs) || result.candidates.length);
    if (!isValidMultiPvPrefix(result.candidates, expectedPvs, sourcePositionId, normalizedSourceFen) ||
        result.candidates.some((candidate) => candidate.analysisId !== result.analysisId)) return null;
    const played = sourceGame.move({
      from: playedUci.slice(0, 2), to: playedUci.slice(2, 4), promotion: playedUci[4]?.toLowerCase()
    });
    if (!played || canonicalPositionId(sourceGame.fen()) !== resultingPositionId) return null;

    const recommendations = [result.best, result.second, result.creative].filter(Boolean);
    for (const recommendation of recommendations) {
      if (recommendation.uci !== playedUci) continue;
      const line = result.candidates.find((candidate) => candidate.multipv === recommendation.multipv &&
        candidate.uci === recommendation.uci && candidate.pv === recommendation.pv &&
        candidate.depth === recommendation.depth && sameScore(candidate, recommendation));
      if (!line || line.depth !== result.objectiveDepth ||
          String(line.pv || "").trim().split(/\s+/)[0] !== playedUci ||
          !isValidStockfishLine(normalizedSourceFen, line, sourcePositionId)) return null;
      return Object.freeze({
        sourceFen: normalizedSourceFen,
        sourcePositionId,
        sourceTurn,
        uci: playedUci,
        resultingFen: normalizedResultFen,
        resultingPositionId,
        line: Object.freeze({ ...line, wdl: Array.isArray(line.wdl) ? Object.freeze([...line.wdl]) : null })
      });
    }
  } catch { /* Invalid, stale or non-matching suggestions do not create forecasts. */ }
  return null;
}

/** Return a forecast only when it still describes this exact history edge and FEN. */
export function forecastForNode(node) {
  const forecast = node?.forecast;
  if (!forecast || !node.parent || !node.move) return null;
  try {
    const sourcePositionId = canonicalPositionId(node.parent.fen);
    const resultingPositionId = canonicalPositionId(node.fen);
    if (forecast.sourcePositionId !== sourcePositionId || forecast.resultingPositionId !== resultingPositionId ||
        forecast.uci !== moveUci(node.move) || forecast.line?.uci !== forecast.uci ||
        forecast.line?.positionId !== sourcePositionId || canonicalPositionId(forecast.line.fen) !== sourcePositionId ||
        forecast.sourceTurn !== new Chess(node.parent.fen).turn() ||
        canonicalPositionId(forecast.resultingFen) !== resultingPositionId) return null;
    return forecast;
  } catch { return null; }
}
